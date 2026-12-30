import * as THREE from 'three';
import { heightCanvasToNormalCanvas, registerDynamicEmissive } from './visualUpgrade.js';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

const imagePromiseCache = new Map();
export function loadImageCached(url) {
  if (imagePromiseCache.has(url)) return imagePromiseCache.get(url);
  const p = new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = url;
  });
  imagePromiseCache.set(url, p);
  return p;
}

/**
 * Flood-fill background matting from image borders to remove neutral grey asphalt / sky
 * around vehicle & motorcycle photos while keeping the subject solid.
 */
export function cutoutSubjectFromRoad(img, w = 192, h = 192, tolerance = 44) {
  const c = makeCanvas(w, h);
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0, w, h);
  const imgData = g.getImageData(0, 0, w, h);
  const d = imgData.data;

  // Sample average border background color (mostly asphalt grey)
  const samples = [];
  for (let x = 0; x < w; x += 6) {
    samples.push((0 * w + x) * 4, ((h - 1) * w + x) * 4);
  }
  for (let y = 0; y < h; y += 6) {
    samples.push((y * w + 0) * 4, (y * w + (w - 1)) * 4);
  }

  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let qHead = 0, qTail = 0;

  function isRoadLike(idx) {
    const r = d[idx], gr = d[idx + 1], b = d[idx + 2];
    const maxC = Math.max(r, gr, b);
    const minC = Math.min(r, gr, b);
    const sat = maxC - minC;
    // Asphalt/concrete road has low color saturation and medium brightness
    if (sat < 26 && maxC > 48 && maxC < 205) return true;
    // Compare to nearest border sample
    for (let i = 0; i < samples.length; i += 3) {
      const s = samples[i];
      const dist = Math.abs(r - d[s]) + Math.abs(gr - d[s + 1]) + Math.abs(b - d[s + 2]);
      if (dist < tolerance && sat < 34) return true;
    }
    return false;
  }

  // Seed flood-fill along outer border, protecting central silhouette core
  const pushIfBg = (x, y) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const p = y * w + x;
    if (visited[p]) return;
    // Keep inner subject core safe from accidental bleed
    const nx = Math.abs(x / w - 0.5) * 2;
    const ny = Math.abs(y / h - 0.52) * 2;
    if (nx < 0.36 && ny < 0.54) return;
    if (isRoadLike(p * 4)) {
      visited[p] = 1;
      queue[qTail++] = p;
    }
  };

  for (let x = 0; x < w; x++) { pushIfBg(x, 0); pushIfBg(x, h - 1); }
  for (let y = 0; y < h; y++) { pushIfBg(0, y); pushIfBg(w - 1, y); }

  while (qHead < qTail) {
    const p = queue[qHead++];
    const x = p % w;
    const y = (p / w) | 0;
    d[p * 4 + 3] = 0;
    pushIfBg(x + 1, y);
    pushIfBg(x - 1, y);
    pushIfBg(x, y + 1);
    pushIfBg(x, y - 1);
  }

  // Soft 1px alpha feather on cutout boundary
  const alphaCopy = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) alphaCopy[i] = d[i * 4 + 3];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      if (alphaCopy[p] > 0) {
        const neighbors =
          (alphaCopy[p - 1] === 0 ? 1 : 0) +
          (alphaCopy[p + 1] === 0 ? 1 : 0) +
          (alphaCopy[p - w] === 0 ? 1 : 0) +
          (alphaCopy[p + w] === 0 ? 1 : 0);
        if (neighbors >= 2) d[p * 4 + 3] = 150;
      }
    }
  }

  g.putImageData(imgData, 0, 0);
  return c;
}

/**
 * Computes a smooth depth field d(u,v) in [0..1] + height canvas + night emissive canvas
 * from an RGBA canvas using geometric shape priors + luminance/saturation depth cues.
 */
export function computeDepthAndEmissiveMaps(rgbaCanvas, prior = 'facade') {
  const w = rgbaCanvas.width;
  const h = rgbaCanvas.height;
  const src = rgbaCanvas.getContext('2d').getImageData(0, 0, w, h).data;

  const depthFloat = new Float32Array(w * h);
  const heightCanvas = makeCanvas(w, h);
  const emissiveCanvas = makeCanvas(w, h);
  const hCtx = heightCanvas.getContext('2d');
  const eCtx = emissiveCanvas.getContext('2d');
  const hImg = hCtx.createImageData(w, h);
  const eImg = eCtx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const v = y / Math.max(1, h - 1);
    for (let x = 0; x < w; x++) {
      const u = x / Math.max(1, w - 1);
      const p = y * w + x;
      const idx = p * 4;
      const r = src[idx] / 255;
      const g = src[idx + 1] / 255;
      const b = src[idx + 2] / 255;
      const a = src[idx + 3] / 255;

      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const sat = Math.max(r, g, b) - Math.min(r, g, b);

      let shapePrior = 0.5;
      if (prior === 'facade') {
        // Awning / signboard band (upper-mid) & pillars protrude; dark glass recesses
        const awning = Math.exp(-Math.pow((v - 0.36) / 0.14, 2)) * 0.32;
        const groundAwning = Math.exp(-Math.pow((v - 0.68) / 0.10, 2)) * 0.22;
        const darkGlassRecess = lum < 0.24 ? -0.24 : 0.08;
        shapePrior = 0.46 + awning + groundAwning + darkGlassRecess;
      } else {
        // Vehicle / scooter convex 3D cushion dome: center bulges out, edges taper to 0
        const dx = (u - 0.5) * 2;
        const dy = (v - 0.54) * 2;
        const r2 = Math.min(1.0, dx * dx + dy * dy);
        shapePrior = Math.sqrt(Math.max(0, 1.0 - r2)) * 0.85;
      }

      const dVal = a < 0.05 ? 0 : Math.max(0, Math.min(1, 0.52 * shapePrior + 0.30 * lum + 0.18 * sat));
      depthFloat[p] = dVal;

      const hv = Math.round(dVal * 255);
      hImg.data[idx] = hv;
      hImg.data[idx + 1] = hv;
      hImg.data[idx + 2] = hv;
      hImg.data[idx + 3] = 255;

      // Night emissive extraction: bright signage / lit windows / headlamps glow!
      const isLitSign = lum > 0.62 && (sat > 0.22 || (v > 0.22 && v < 0.78));
      const em = isLitSign && a > 0.5 ? Math.min(1, (lum - 0.5) * 1.8) : 0;
      eImg.data[idx] = Math.round(src[idx] * em);
      eImg.data[idx + 1] = Math.round(src[idx + 1] * em);
      eImg.data[idx + 2] = Math.round(src[idx + 2] * em);
      eImg.data[idx + 3] = 255;
    }
  }

  // Smooth 3x3 box-blur on depthFloat so vertex grid displacement is organic, not jagged
  const blurred = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0, cnt = 0;
      for (let ky = -1; ky <= 1; ky++) {
        for (let kx = -1; kx <= 1; kx++) {
          const sx = Math.max(0, Math.min(w - 1, x + kx));
          const sy = Math.max(0, Math.min(h - 1, y + ky));
          sum += depthFloat[sy * w + sx];
          cnt++;
        }
      }
      blurred[y * w + x] = sum / cnt;
    }
  }

  hCtx.putImageData(hImg, 0, 0);
  eCtx.putImageData(eImg, 0, 0);
  const normalCanvas = heightCanvasToNormalCanvas(heightCanvas, 2.4);

  return { depthGrid: blurred, gridW: w, gridH: h, heightCanvas, normalCanvas, emissiveCanvas };
}

/**
 * Enhances a MeshStandardMaterial with a view-dependent Parallax Relief UV shift shader
 * so flat/displaced photo meshes exhibit realistic 3D micro-relief as the camera moves past.
 */
export function attachParallaxReliefShader(material, heightTex, parallaxScale = 0.028) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uHeightMap = { value: heightTex };
    shader.uniforms.uParallaxScale = { value: parallaxScale };

    shader.fragmentShader =
      `uniform sampler2D uHeightMap;\nuniform float uParallaxScale;\n` +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
        #ifdef USE_MAP
          vec3 viewDirV = normalize( vViewPosition );
          float hSample = texture2D( uHeightMap, vMapUv ).r - 0.45;
          vec2 reliefUv = vMapUv + viewDirV.xy * ( hSample * uParallaxScale );
          vec4 sampledDiffuseColor = texture2D( map, clamp(reliefUv, 0.002, 0.998) );
          diffuseColor *= sampledDiffuseColor;
        #endif
        `
      );
  };
  material.customProgramCacheKey = () => 'depth-relief-v1';
  return material;
}

/**
 * Displaces vertices of a subdivided PlaneGeometry(width, height, segX, segY)
 * using the computed depthGrid d(u,v) so the photo physically pops out in 3D!
 */
export function displaceGridByDepth(planeGeo, depthGrid, gridW, gridH, maxDepth = 0.45) {
  const pos = planeGeo.attributes.position;
  const uv = planeGeo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const u = uv.getX(i);
    const v = 1.0 - uv.getY(i);
    // Taper displacement near outer border so mesh seals cleanly onto backing box
    const edgeFade =
      Math.min(1, Math.min(u, 1 - u) * 9) *
      Math.min(1, Math.min(v, 1 - v) * 9);
    const gx = Math.max(0, Math.min(gridW - 1, Math.round(u * (gridW - 1))));
    const gy = Math.max(0, Math.min(gridH - 1, Math.round(v * (gridH - 1))));
    const d = depthGrid[gy * gridW + gx];
    pos.setZ(i, (d - 0.32) * maxDepth * edgeFade);
  }
  pos.needsUpdate = true;
  planeGeo.computeVertexNormals();
  return planeGeo;
}

/**
 * Builds a ready-to-place 3D Depth-Relief Facade / Prop Mesh from a photo URL!
 * Returns a Group immediately with placeholder geometry that upgrades seamlessly once loaded.
 */
const reliefMaps = new Map();

export function createPhotoReliefFacade({
  url,
  width = 16,
  height = 8,
  depth = 7,
  relief = 0.65,
  segX = 28,
  segY = 16,
  bodyColor = 0xc8c4bc,
  prior = 'facade',
  emissiveBoost = 0.9,
  skipBacking = false,
}) {
  const grp = new THREE.Group();

  if (!skipBacking) {
    const boxMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.86 });
    const backing = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), boxMat);
    backing.position.set(0, height * 0.5, -depth * 0.5 - relief * 0.32);
    backing.castShadow = true;
    backing.receiveShadow = true;
    grp.add(backing);
  }

  // Subdivided front relief grid mesh
  const gridGeo = new THREE.PlaneGeometry(width, height, segX, segY);
  const frontMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0.08,
    emissive: 0xffffff,
    emissiveIntensity: 0.08,
  });
  registerDynamicEmissive(frontMat, emissiveBoost);

  const reliefMesh = new THREE.Mesh(gridGeo, frontMat);
  reliefMesh.position.set(0, height * 0.5, 0.03);
  reliefMesh.castShadow = true;
  reliefMesh.receiveShadow = true;
  grp.add(reliefMesh);

  loadImageCached(url)
    .then((img) => {
      const key = prior + ":" + url;
      if (!reliefMaps.has(key)) {
        const c = makeCanvas(256, 160);
        c.getContext('2d').drawImage(img, 0, 0, 256, 160);
        const maps = computeDepthAndEmissiveMaps(c, prior);

        const colorTex = new THREE.Texture(img);
        colorTex.colorSpace = THREE.SRGBColorSpace;
        colorTex.anisotropy = 4;
        colorTex.needsUpdate = true;

        const normalTex = new THREE.CanvasTexture(maps.normalCanvas);
        const heightTex = new THREE.CanvasTexture(maps.heightCanvas);
        const emissiveTex = new THREE.CanvasTexture(maps.emissiveCanvas);
        emissiveTex.colorSpace = THREE.SRGBColorSpace;
        reliefMaps.set(key, { maps, colorTex, normalTex, heightTex, emissiveTex });
      }
      const { maps, colorTex, normalTex, heightTex, emissiveTex } = reliefMaps.get(key);

      displaceGridByDepth(gridGeo, maps.depthGrid, maps.gridW, maps.gridH, relief);
      frontMat.map = colorTex;
      frontMat.normalMap = normalTex;
      frontMat.normalScale.set(0.32, 0.32);
      frontMat.emissiveMap = emissiveTex;
      attachParallaxReliefShader(frontMat, heightTex, 0.012);
      frontMat.needsUpdate = true;
    })
    .catch(() => {});

  return grp;
}

