import * as THREE from 'three';

function seededRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function configureTex(canvas, rx = 1, ry = 1, isColor = true) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Converts a grayscale height canvas into a true tangent-space normalMap canvas
 * using a wrap-around 3x3 Sobel operator so PBR surfaces catch directional sun & specular.
 */
export function heightCanvasToNormalCanvas(heightCanvas, strength = 2.2) {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const src = heightCanvas.getContext('2d').getImageData(0, 0, w, h).data;
  const outCanvas = makeCanvas(w, h);
  const outCtx = outCanvas.getContext('2d');
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  const sample = (x, y) => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dX = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dY = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -dX * strength;
      let ny = -dY * strength;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen; ny *= invLen; nz *= invLen;

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

/**
 * Generates full procedural 512x512 PBR texture sets (map + normalMap + roughnessMap),
 * including Jakarta's green bike lane (Jl. Dewi Sartika) and herringbone paving (PT SDD No. 262).
 */
export function createIndonesianPBRTextures() {
  const rand = seededRng(20261230);

  // 1. Aspal Indonesia (albedo + height->normalMap + roughnessMap with damp patches)
  const aspC = makeCanvas(512, 512);
  const aspH = makeCanvas(512, 512);
  const aspR = makeCanvas(512, 512);
  const ag = aspC.getContext('2d');
  const hg = aspH.getContext('2d');
  const rg = aspR.getContext('2d');

  ag.fillStyle = '#34373c'; ag.fillRect(0, 0, 512, 512);
  hg.fillStyle = '#808080'; hg.fillRect(0, 0, 512, 512);
  rg.fillStyle = '#d8d8d8'; rg.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 7; i++) {
    const px = rand() * 390, py = rand() * 390;
    const pw = 65 + rand() * 145, ph = 55 + rand() * 125;
    const shade = 40 + Math.floor(rand() * 16);
    ag.fillStyle = `rgba(${shade},${shade + 2},${shade + 5},0.36)`;
    ag.fillRect(px, py, pw, ph);
    // Low roughness patch = glossy damp asphalt
    rg.fillStyle = i % 2 === 0 ? 'rgba(65,65,65,0.55)' : 'rgba(175,175,175,0.35)';
    rg.fillRect(px, py, pw, ph);
  }
  for (let i = 0; i < 20000; i++) {
    const x = rand() * 512, y = rand() * 512;
    const v = 36 + Math.floor(rand() * 48);
    const sz = rand() < 0.72 ? 2 : 3;
    ag.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    ag.fillRect(x, y, sz, sz);
    const hv = 75 + Math.floor(rand() * 110);
    hg.fillStyle = `rgb(${hv},${hv},${hv})`;
    hg.fillRect(x, y, sz, sz);
  }
  ag.fillStyle = 'rgba(20,22,25,0.14)';
  ag.fillRect(108, 0, 62, 512);
  ag.fillRect(342, 0, 62, 512);
  rg.fillStyle = 'rgba(115,115,115,0.38)';
  rg.fillRect(108, 0, 62, 512);
  rg.fillRect(342, 0, 62, 512);
  const aspN = heightCanvasToNormalCanvas(aspH, 2.0);

  // 2. Jalur Sepeda Hijau khas Jl. Dewi Sartika (1,1 repeat sehingga skala meter diatur langsung oleh UV ribbon!)
  const bikeC = makeCanvas(256, 512);
  const bkg = bikeC.getContext('2d');
  bkg.drawImage(aspC, 0, 0, 256, 512);
  bkg.fillStyle = 'rgba(64, 128, 90, 0.82)';
  bkg.fillRect(22, 0, 212, 512);
  // Subtle curb-side dirt / gutter AO along outer edge
  const bAo = bkg.createLinearGradient(0, 0, 48, 0);
  bAo.addColorStop(0, 'rgba(18,16,14,0.48)');
  bAo.addColorStop(1, 'rgba(18,16,14,0)');
  bkg.fillStyle = bAo;
  bkg.fillRect(0, 0, 48, 512);
  // Crisp white dashed border lines (2 dashes per 6m tile => realistic 1.5m dash / 1.5m gap!)
  bkg.fillStyle = 'rgba(242, 245, 247, 0.92)';
  for (const y of [24, 280]) {
    bkg.fillRect(10, y, 14, 148);
    bkg.fillRect(232, y, 14, 148);
  }
  // White bicycle lane symbol stencil
  bkg.strokeStyle = 'rgba(242,245,247,0.75)';
  bkg.lineWidth = 5;
  bkg.beginPath(); bkg.arc(128, 175, 24, 0, Math.PI * 2); bkg.stroke();
  bkg.beginPath(); bkg.arc(128, 255, 24, 0, Math.PI * 2); bkg.stroke();
  bkg.beginPath(); bkg.moveTo(128, 175); bkg.lineTo(114, 215); bkg.lineTo(128, 255); bkg.stroke();

  // 2b. Aspal Jalan Raya Lebar ber-Gutter AO (kotoran gelap di tepi kanstin & median + kilau jalur roda!)
  const roadC = makeCanvas(512, 512);
  const roadR = makeCanvas(512, 512);
  const rdg = roadC.getContext('2d');
  const rdr = roadR.getContext('2d');
  rdg.drawImage(aspC, 0, 0);
  rdr.drawImage(aspR, 0, 0);
  // Left curb, center median, and right curb gutter AO darkening
  for (const [gx0, gx1, a0, a1] of [
    [0, 52, 0.55, 0],
    [228, 256, 0, 0.48],
    [256, 284, 0.48, 0],
    [460, 512, 0, 0.55],
  ]) {
    const gGrad = rdg.createLinearGradient(gx0, 0, gx1, 0);
    gGrad.addColorStop(0, `rgba(16,15,13,${a0})`);
    gGrad.addColorStop(1, `rgba(16,15,13,${a1})`);
    rdg.fillStyle = gGrad;
    rdg.fillRect(gx0, 0, gx1 - gx0, 512);
  }
  // Soft subtle atmospheric tire wear (no hard vertical stripe streaks!)
  rdr.fillStyle = 'rgba(130,130,130,0.18)';
  for (const tx of [82, 128, 172, 336, 382, 426]) {
    const wg = rdg.createLinearGradient(tx - 16, 0, tx + 36, 0);
    wg.addColorStop(0, 'rgba(22,24,27,0)');
    wg.addColorStop(0.5, 'rgba(22,24,27,0.06)');
    wg.addColorStop(1, 'rgba(22,24,27,0)');
    rdg.fillStyle = wg;
    rdg.fillRect(tx - 16, 0, 52, 512);
  }

  // 2c. Trotoar Paving Kota DKI / Tangerang + Ubin Pemandu Kuning (Tactile Guiding Block!)
  const swC = makeCanvas(256, 256);
  const swH = makeCanvas(256, 256);
  const swg = swC.getContext('2d');
  const swh = swH.getContext('2d');
  swg.fillStyle = '#8b8780'; swg.fillRect(0, 0, 256, 256);
  swh.fillStyle = '#404040'; swh.fillRect(0, 0, 256, 256);
  // Colored red-terracotta & grey concrete sidewalk tiles
  for (let ty = 0; ty < 256; ty += 32) {
    for (let tx = 0; tx < 256; tx += 32) {
      const isBorder = tx < 32 || tx >= 224;
      const baseV = 132 + Math.floor(rand() * 20);
      swg.fillStyle = isBorder
        ? `rgb(${baseV - 14},${baseV - 16},${baseV - 18})`
        : `rgb(${baseV + 16},${baseV - 12},${baseV - 16})`; // warm terracotta-grey Jakarta sidewalk
      swg.fillRect(tx + 2, ty + 2, 28, 28);
      swh.fillStyle = '#cfcfcf';
      swh.fillRect(tx + 2, ty + 2, 28, 28);
    }
  }
  // Yellow tactile guiding block strip down center of sidewalk!
  swg.fillStyle = '#e5b517';
  swg.fillRect(108, 0, 40, 256);
  swg.strokeStyle = 'rgba(120,88,6,0.65)';
  swg.lineWidth = 2;
  for (let ty = 0; ty < 256; ty += 32) {
    swg.strokeRect(109, ty + 1, 38, 30);
    for (const rx of [117, 125, 133, 141]) {
      swg.fillStyle = '#ffd23f';
      swg.fillRect(rx, ty + 5, 3, 22);
      swh.fillStyle = '#ffffff';
      swh.fillRect(rx, ty + 5, 3, 22);
    }
  }
  const swN = heightCanvasToNormalCanvas(swH, 2.5);

  // 3. Herringbone Paving Block (exact PT Swadharma Duta Data No. 262 gate driveway!)
  const pavC = makeCanvas(256, 256);
  const pavH = makeCanvas(256, 256);
  const pg = pavC.getContext('2d');
  const phg = pavH.getContext('2d');
  pg.fillStyle = '#5c5a57'; pg.fillRect(0, 0, 256, 256);
  phg.fillStyle = '#383838'; phg.fillRect(0, 0, 256, 256);
  const bw = 32, bh = 16;
  for (let row = -2; row < 18; row++) {
    for (let col = -2; col < 18; col++) {
      // Each pair occupies two cells; only paint the starting cells.
      const phase = (col - row + 20) % 4;
      if (phase === 1 || phase === 2) continue;
      const horiz = phase === 0;
      const x = col * bh;
      const y = row * bh;
      const shade = 104 + Math.floor(rand() * 28);
      pg.fillStyle = `rgb(${shade},${shade - 2},${shade - 5})`;
      phg.fillStyle = '#d4d4d4';
      if (horiz) {
        pg.fillRect(x + 1, y + 1, bw - 2, bh - 2);
        phg.fillRect(x + 2, y + 2, bw - 4, bh - 4);
      } else {
        pg.fillRect(x + 1, y + 1, bh - 2, bw - 2);
        phg.fillRect(x + 2, y + 2, bh - 4, bw - 4);
      }
    }
  }
  const pavN = heightCanvasToNormalCanvas(pavH, 1.1);

  // 4. Rumput Tropis
  const grC = makeCanvas(512, 512);
  const grH = makeCanvas(512, 512);
  const gg = grC.getContext('2d');
  const ghg = grH.getContext('2d');
  gg.fillStyle = '#4c7a2b'; gg.fillRect(0, 0, 512, 512);
  ghg.fillStyle = '#787878'; ghg.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 220; i++) {
    const x = rand() * 512, y = rand() * 512, r = 14 + rand() * 34;
    const gVal = 96 + Math.floor(rand() * 48);
    gg.fillStyle = `rgba(${Math.floor(gVal * 0.55)},${gVal},${Math.floor(gVal * 0.3)},0.26)`;
    gg.beginPath(); gg.arc(x, y, r, 0, Math.PI * 2); gg.fill();
  }
  for (let i = 0; i < 14000; i++) {
    const x = rand() * 512, y = rand() * 512, h = 4 + rand() * 8;
    const tilt = (rand() - 0.5) * 4;
    const gv = 94 + Math.floor(rand() * 76);
    gg.strokeStyle = `rgba(${Math.floor(gv * 0.52)},${gv},${Math.floor(gv * 0.28)},0.55)`;
    gg.lineWidth = 1.2;
    gg.beginPath(); gg.moveTo(x, y); gg.lineTo(x + tilt, y - h); gg.stroke();
    const hv = 95 + Math.floor(rand() * 110);
    ghg.fillStyle = `rgb(${hv},${hv},${hv})`;
    ghg.fillRect(x, y - h * 0.5, 2, 3);
  }
  const grN = heightCanvasToNormalCanvas(grH, 1.8);

  // 5. Kanstin beton hitam-putih khas Jakarta + Normal Map sambungan
  const ktC = makeCanvas(256, 64);
  const ktH = makeCanvas(256, 64);
  const ktg = ktC.getContext('2d');
  const kth = ktH.getContext('2d');
  kth.fillStyle = '#c8c8c8'; kth.fillRect(0, 0, 256, 64);
  for (let x = 0; x < 256; x += 64) {
    ktg.fillStyle = (x / 64) % 2 === 0 ? '#e6e5df' : '#1c1f24';
    ktg.fillRect(x, 0, 64, 64);
    const grad = ktg.createLinearGradient(0, 30, 0, 64);
    grad.addColorStop(0, 'rgba(60,55,48,0)');
    grad.addColorStop(1, 'rgba(55,50,42,0.46)');
    ktg.fillStyle = grad;
    ktg.fillRect(x, 30, 64, 34);
    // Grout seam between curb blocks
    kth.fillStyle = '#303030';
    kth.fillRect(x, 0, 3, 64);
  }
  const ktN = heightCanvasToNormalCanvas(ktH, 2.5);

  // 6. Beton / trotoar dengan expansion joint
  const stC = makeCanvas(512, 256);
  const stH = makeCanvas(512, 256);
  const sg = stC.getContext('2d');
  const shg = stH.getContext('2d');
  sg.fillStyle = '#99958d'; sg.fillRect(0, 0, 512, 256);
  shg.fillStyle = '#b4b4b4'; shg.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 6500; i++) {
    const x = rand() * 512, y = rand() * 256;
    const v = 132 + Math.floor(rand() * 44);
    sg.fillStyle = `rgb(${v},${v - 3},${v - 8})`;
    sg.fillRect(x, y, 2, 2);
    shg.fillStyle = `rgb(${v},${v},${v})`;
    shg.fillRect(x, y, 2, 2);
  }
  sg.strokeStyle = 'rgba(58,56,52,0.58)'; sg.lineWidth = 3;
  shg.strokeStyle = '#282828'; shg.lineWidth = 3;
  for (let x = 0; x <= 512; x += 64) {
    sg.beginPath(); sg.moveTo(x, 0); sg.lineTo(x, 256); sg.stroke();
    shg.beginPath(); shg.moveTo(x, 0); shg.lineTo(x, 256); shg.stroke();
  }
  for (let y = 0; y <= 256; y += 64) {
    sg.beginPath(); sg.moveTo(0, y); sg.lineTo(512, y); sg.stroke();
    shg.beginPath(); shg.moveTo(0, y); shg.lineTo(512, y); shg.stroke();
  }
  const stN = heightCanvasToNormalCanvas(stH, 2.2);

  return {
    asphaltMap: configureTex(aspC, 10, 7, true),
    asphaltNormal: configureTex(aspN, 10, 7, false),
    asphaltRough: configureTex(aspR, 10, 7, false),
    corridorRoadMap: configureTex(roadC, 1, 1, true),
    corridorRoadNormal: configureTex(aspN, 1, 1, false),
    corridorRoadRough: configureTex(roadR, 1, 1, false),
    bikeLaneMap: configureTex(bikeC, 1, 1, true),
    sidewalkMap: configureTex(swC, 1, 1, true),
    sidewalkNormal: configureTex(swN, 1, 1, false),
    pavingMap: configureTex(pavC, 14, 9, true),
    pavingNormal: configureTex(pavN, 14, 9, false),
    grassMap: configureTex(grC, 14, 10, true),
    grassNormal: configureTex(grN, 14, 10, false),
    kanstinMap: configureTex(ktC, 12, 1, true),
    kanstinNormal: configureTex(ktN, 12, 1, false),
    concreteMap: configureTex(stC, 8, 1, true),
    concreteNormal: configureTex(stN, 8, 1, false),
  };
}

export function setupSkyAndEnvironment(renderer, scene, sunDir = new THREE.Vector3(12, 16, 40), onSkyLoaded = null) {
  const skyGeo = new THREE.SphereGeometry(360, 32, 20);
  const sunNorm = sunDir.clone().normalize();
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x2c4b7d) },
      midColor: { value: new THREE.Color(0xc27b5c) },
      horizonColor: { value: new THREE.Color(0xf7b267) },
      groundColor: { value: new THREE.Color(0x4d433c) },
      sunDir: { value: sunNorm },
      sunColor: { value: new THREE.Color(0xffcc91) },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 groundColor;
      uniform vec3 sunDir;
      uniform vec3 sunColor;
      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }
      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise2(p);
          p = p * 2.05 + vec2(1.7, 9.2);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float h = d.y;
        vec3 col;
        if (h >= 0.0) {
          float t1 = smoothstep(0.0, 0.24, h);
          float t2 = smoothstep(0.20, 0.88, h);
          col = mix(horizonColor, midColor, t1);
          col = mix(col, topColor, t2);

          // Realistic soft tropical overcast/cumulus FBM clouds (no flat cartoon shapes!)
          vec2 cloudUv = d.xz / (h + 0.22) * 1.45;
          float c1 = fbm(cloudUv + vec2(2.3, -1.1));
          float c2 = fbm(cloudUv * 2.1 - vec2(0.8, 3.4));
          float cloudMask = smoothstep(0.40, 0.78, c1 * 0.72 + c2 * 0.28);
          float horizonFade = smoothstep(0.02, 0.22, h);
          vec3 cloudLit = mix(vec3(0.88, 0.90, 0.92), sunColor * 1.02, 0.22);
          vec3 cloudShade = mix(midColor, vec3(0.62, 0.66, 0.72), 0.55);
          vec3 cloudCol = mix(cloudShade, cloudLit, smoothstep(0.35, 0.82, c2));
          col = mix(col, cloudCol, cloudMask * horizonFade * 0.72);
        } else {
          col = mix(horizonColor, groundColor, smoothstep(0.0, -0.35, h));
        }
        float sunAmt = max(dot(d, normalize(sunDir)), 0.0);
        col += sunColor * pow(sunAmt, 10.0) * 0.22;
        col += sunColor * pow(sunAmt, 180.0) * 0.55;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.renderOrder = -100;
  skyDome.frustumCulled = false;
  skyDome.layers.enable(2);
  skyDome.layers.enable(3);
  scene.add(skyDome);

  // Keep realistic procedural FBM-cloud HDR sky dome active (skip flat cartoon equirect PNGs)
  const SKY_URLS = {};
  const skyTexCache = {};
  const pmremCache = {};
  const texLoader = new THREE.TextureLoader();
  let activePresetId = 'sore';
  let procEnvRT = null;

  function buildProceduralEnvMap() {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(20, 24, 16), skyMat.clone()));
    const nextRT = pmrem.fromScene(envScene, 0.035);
    if (procEnvRT) procEnvRT.dispose();
    procEnvRT = nextRT;
    scene.environment = procEnvRT.texture;
    scene.environmentIntensity = activePresetId === 'malam' ? 0.58 : 0.78;
    pmrem.dispose();
  }

  function applyEquirectForPreset(presetId) {
    const tex = skyTexCache[presetId];
    if (!tex) return false;
    if (!pmremCache[presetId]) {
      const pmrem = new THREE.PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();
      pmremCache[presetId] = pmrem.fromEquirectangular(tex);
      pmrem.dispose();
    }
    skyDome.visible = false;
    scene.background = tex;
    scene.backgroundIntensity = presetId === 'sore' ? 1.05 : 1.0;
    scene.environment = pmremCache[presetId].texture;
    scene.environmentIntensity = presetId === 'sore' ? 0.88 : 0.82;
    if (onSkyLoaded) onSkyLoaded();
    return true;
  }

  function ensureSkyLoaded(presetId) {
    const url = SKY_URLS[presetId];
    if (!url || skyTexCache[presetId] !== undefined) return;
    skyTexCache[presetId] = null; // mark loading
    texLoader.load(
      url,
      (tex) => {
        tex.mapping = THREE.EquirectangularReflectionMapping;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.magFilter = THREE.LinearFilter;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.needsUpdate = true;
        skyTexCache[presetId] = tex;
        if (activePresetId === presetId) {
          applyEquirectForPreset(presetId);
        }
      },
      undefined,
      () => {
        delete skyTexCache[presetId];
      }
    );
  }

  function applyPresetSky(presetId, fogColorHex) {
    activePresetId = presetId || 'sore';
    if (SKY_URLS[activePresetId]) {
      if (applyEquirectForPreset(activePresetId)) return;
      ensureSkyLoaded(activePresetId);
    }
    // Procedural fallback (instant before PNG loads, and primary for 'malam')
    skyDome.visible = true;
    scene.background = new THREE.Color(fogColorHex ?? 0x18253a);
    buildProceduralEnvMap();
  }

  // Preload sore immediately (default) and siang in background
  ensureSkyLoaded('sore');
  ensureSkyLoaded('siang');
  buildProceduralEnvMap();

  return { skyDome, skyMat, rebuildEnvMap: buildProceduralEnvMap, applyPresetSky };
}

let _contactShadowTex = null;
export function getContactShadowTexture() {
  if (_contactShadowTex) return _contactShadowTex;
  const c = makeCanvas(256, 256);
  const g = c.getContext('2d');
  g.clearRect(0, 0, 256, 256);
  const grad = g.createRadialGradient(128, 128, 22, 128, 128, 124);
  grad.addColorStop(0, 'rgba(0,0,0,0.65)');
  grad.addColorStop(0.58, 'rgba(0,0,0,0.34)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  _contactShadowTex = new THREE.CanvasTexture(c);
  return _contactShadowTex;
}

export function createContactShadow(w = 2.6, l = 5.4, yOffset = 0.018) {
  const geo = new THREE.PlaneGeometry(w, l);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: getContactShadowTexture(),
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = yOffset;
  mesh.layers.enable(2);
  return mesh;
}

export function createExteriorCarLights(carGroup) {
  const grp = new THREE.Group();

  // HDR RGB (>1.0) so selective UnrealBloomPass makes brake/reverse/turn lamps glow!
  const brakeMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(5.4, 0.16, 0.12),
    transparent: true,
    opacity: 0.15,
    depthWrite: false,
    toneMapped: false,
  });
  const reverseMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.1, 2.1, 2.2),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    toneMapped: false,
  });
  const sigMatL = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.4, 1.35, 0.12),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    toneMapped: false,
  });
  const sigMatR = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.4, 1.35, 0.12),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    toneMapped: false,
  });

  // Keep bright lenses separate from the soft reflected pools.
  const brakeSpill = brakeMat.clone();
  const reverseSpill = reverseMat.clone();
  const spill = makeCanvas(64, 64);
  const ctx = spill.getContext('2d');
  const falloff = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  falloff.addColorStop(0, '#fff');
  falloff.addColorStop(1, '#ffffff00');
  ctx.fillStyle = falloff;
  ctx.fillRect(0, 0, 64, 64);
  brakeSpill.map = reverseSpill.map = new THREE.CanvasTexture(spill);
  const poolGeo = new THREE.PlaneGeometry(0.95, 1.45);
  poolGeo.rotateX(-Math.PI / 2);
  const brakePoolL = new THREE.Mesh(poolGeo, brakeSpill); brakePoolL.position.set(-0.62, 0.03, 2.72);
  const brakePoolR = new THREE.Mesh(poolGeo, brakeSpill); brakePoolR.position.set(0.62, 0.03, 2.72);

  // Sculpted 3D Multi-Segment LED Ruby Light-Bars + Smoked Capsule Bezels (ZERO blocky rectangles!)
  const bezelMat = new THREE.MeshStandardMaterial({ color: 0x111317, roughness: 0.25, metalness: 0.65 });
  const bezelGeo = new THREE.CapsuleGeometry(0.058, 0.22, 5, 12);
  bezelGeo.rotateZ(Math.PI / 2);
  const bezelL = new THREE.Mesh(bezelGeo, bezelMat); bezelL.position.set(-0.62, 0.84, 2.12); bezelL.rotation.y = 0.18;
  const bezelR = new THREE.Mesh(bezelGeo, bezelMat); bezelR.position.set(0.62, 0.84, 2.12); bezelR.rotation.y = -0.18;

  const ledTubeGeo = new THREE.CapsuleGeometry(0.026, 0.20, 5, 12);
  ledTubeGeo.rotateZ(Math.PI / 2);
  const brakeLensL = new THREE.Mesh(ledTubeGeo, brakeMat); brakeLensL.position.set(-0.62, 0.85, 2.15); brakeLensL.rotation.y = 0.18;
  const brakeLensR = new THREE.Mesh(ledTubeGeo, brakeMat); brakeLensR.position.set(0.62, 0.85, 2.15); brakeLensR.rotation.y = -0.18;

  // Crystal White Reverse Lamp Bars
  const revLensGeo = new THREE.CapsuleGeometry(0.018, 0.09, 4, 10);
  revLensGeo.rotateZ(Math.PI / 2);
  const revLensL = new THREE.Mesh(revLensGeo, reverseMat); revLensL.position.set(-0.56, 0.81, 2.155);
  const revLensR = new THREE.Mesh(revLensGeo, reverseMat); revLensR.position.set(0.56, 0.81, 2.155);

  const revPoolGeo = new THREE.PlaneGeometry(1.5, 2.2);
  revPoolGeo.rotateX(-Math.PI / 2);
  const revPool = new THREE.Mesh(revPoolGeo, reverseSpill); revPool.position.set(0, 0.032, 3.15);

  const sigGeo = new THREE.CapsuleGeometry(0.020, 0.08, 4, 10);
  sigGeo.rotateZ(Math.PI / 2);
  const sigFL = new THREE.Mesh(sigGeo, sigMatL); sigFL.position.set(-0.74, 0.72, -2.04); sigFL.rotation.y = -0.22;
  const sigRL = new THREE.Mesh(sigGeo, sigMatL); sigRL.position.set(-0.70, 0.82, 2.14); sigRL.rotation.y = 0.22;
  const sigFR = new THREE.Mesh(sigGeo, sigMatR); sigFR.position.set(0.74, 0.72, -2.04); sigFR.rotation.y = 0.22;
  const sigRR = new THREE.Mesh(sigGeo, sigMatR); sigRR.position.set(0.70, 0.82, 2.14); sigRR.rotation.y = -0.22;

  grp.add(
    brakePoolL, brakePoolR,
    bezelL, bezelR, brakeLensL, brakeLensR,
    revLensL, revLensR, revPool,
    sigFL, sigRL, sigFR, sigRR
  );
  grp.traverse((o) => { o.layers.set(2); });
  carGroup.add(grp);

  return {
    update({ braking, reversing, sigLeft, sigRight }) {
      brakeSpill.opacity = braking ? 0.32 : 0;
      reverseSpill.opacity = reversing ? 0.24 : 0;
      brakeMat.opacity = braking ? 0.75 : 0.12;
      reverseMat.opacity = reversing ? 0.55 : 0.0;
      sigMatL.opacity = sigLeft ? 0.95 : 0.0;
      sigMatR.opacity = sigRight ? 0.95 : 0.0;
    },
  };
}

let _stopperMat = null;
export function createWheelStopper(x, y, z, ry = 0) {
  if (!_stopperMat) {
    const c = makeCanvas(128, 32);
    const g = c.getContext('2d');
    g.fillStyle = '#202226'; g.fillRect(0, 0, 128, 32);
    g.fillStyle = '#f2b705';
    g.fillRect(10, 0, 22, 32);
    g.fillRect(53, 0, 22, 32);
    g.fillRect(96, 0, 22, 32);
    _stopperMat = new THREE.MeshStandardMaterial({
      map: configureTex(c, 1, 1, true),
      roughness: 0.78,
    });
  }
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.14, 0.22), _stopperMat);
  mesh.position.set(x, y + 0.07, z);
  mesh.rotation.y = ry;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function buildTropicalTree(x, y, z, scale = 1, seed = 1) {
  const rand = seededRng(seed * 9176);
  const g = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c422c, roughness: 0.96 });
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14 * scale, 0.24 * scale, 2.2 * scale, 8),
    trunkMat
  );
  trunk.position.y = 1.1 * scale;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  g.add(trunk);

  const greens = [0x316422, 0x3b7627, 0x48882e, 0x2a571c];
  const puffs = [
    [0, 2.95, 0, 1.38],
    [-0.75, 2.55, 0.35, 0.96],
    [0.72, 2.6, -0.32, 0.94],
    [0.15, 2.75, 0.72, 0.88],
    [-0.25, 2.8, -0.68, 0.86],
    [0.1, 3.68, 0.05, 0.95],
  ];
  puffs.forEach(([px, py, pz, r], idx) => {
    const m = new THREE.MeshStandardMaterial({
      color: greens[idx % greens.length],
      roughness: 0.9,
      flatShading: true,
    });
    const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(r * scale, 1), m);
    puff.position.set(
      (px + (rand() - 0.5) * 0.14) * scale,
      (py + (rand() - 0.5) * 0.12) * scale,
      (pz + (rand() - 0.5) * 0.14) * scale
    );
    puff.scale.y = 0.78 + rand() * 0.18;
    puff.castShadow = true;
    puff.receiveShadow = true;
    g.add(puff);
  });

  g.position.set(x, y, z);
  return g;
}

// Registry of window/sign materials that glow stronger at dusk & night
const dynamicEmissiveMats = [];
export function registerDynamicEmissive(mat, baseIntensity = 1.0) {
  mat.userData.baseEmissive = baseIntensity;
  dynamicEmissiveMats.push(mat);
  return mat;
}

export function applyVisualUpgrades(ctx) {
  const { renderer, scene, sun, asphaltMat, groundMat, stoneMat, grassStrips, islandParts, islandTree, car } = ctx;
  const pbr = createIndonesianPBRTextures();

  // Upgrade to smooth PCFSoftShadowMap (Point 9: PCF Shadow Mapping!)
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  sun.shadow.normalBias = 0.035;
  sun.shadow.bias = -0.00035;

  // Point 8: Cinematic Three-Point Lighting Rig (Key = Sun, Fill = Hemisphere + Sky Bounce, Back/Rim = Dedicated Rim Light!)
  const rimLight = new THREE.DirectionalLight(0xd2e6ff, 0.82);
  rimLight.position.set(-26, 22, -24);
  rimLight.castShadow = false;
  scene.add(rimLight);
  scene.add(rimLight.target);

  const sky = setupSkyAndEnvironment(renderer, scene, sun.position.clone(), ctx.onSkyLoaded || null);
  sky.skyDome.layers.enable(3); // Visible in ultra-fast Dedicated Mirror Layer 3!
  let sunOffset = [12, 16, 40];

  let hemiLight = null;
  scene.traverse((o) => {
    if (o.isHemisphereLight && !hemiLight) hemiLight = o;
  });

  if (asphaltMat) {
    asphaltMat.map = pbr.asphaltMap;
    asphaltMat.normalMap = pbr.asphaltNormal;
    asphaltMat.normalScale.set(0.55, 0.55);
    asphaltMat.roughnessMap = pbr.asphaltRough;
    asphaltMat.roughness = 0.88;
    asphaltMat.needsUpdate = true;
  }
  if (groundMat) {
    groundMat.map = pbr.grassMap;
    groundMat.normalMap = pbr.grassNormal;
    groundMat.normalScale.set(0.45, 0.45);
    groundMat.roughness = 0.96;
    groundMat.needsUpdate = true;
  }
  if (stoneMat) {
    stoneMat.map = pbr.concreteMap;
    stoneMat.normalMap = pbr.concreteNormal;
    stoneMat.normalScale.set(0.5, 0.5);
    stoneMat.needsUpdate = true;
  }
  if (Array.isArray(grassStrips)) {
    grassStrips.forEach((gs) => {
      if (gs?.material) {
        gs.material.map = pbr.grassMap;
        gs.material.normalMap = pbr.grassNormal;
        gs.material.needsUpdate = true;
      }
    });
  }
  if (Array.isArray(islandParts)) {
    const [side, top, ring] = islandParts;
    if (ring?.material) {
      ring.material.map = pbr.kanstinMap;
      ring.material.normalMap = pbr.kanstinNormal;
      ring.material.needsUpdate = true;
    }
    if (side?.material) {
      side.material.map = pbr.concreteMap;
      side.material.normalMap = pbr.concreteNormal;
      side.material.needsUpdate = true;
    }
    if (top?.material) {
      top.material.map = pbr.grassMap;
      top.material.needsUpdate = true;
    }
  }
  if (islandTree) {
    islandTree.clear();
    islandTree.add(buildTropicalTree(0.8, 0.98, 0.8, 1.05, 7));
  }
  if (ctx.car) {
    ctx.car.add(createContactShadow(2.55, 5.2, 0.02));
  }

  function applyTimePresetToScene(p) {
    sky.skyMat.uniforms.topColor.value.setHex(p.skyTop);
    sky.skyMat.uniforms.midColor.value.setHex(p.skyMid);
    sky.skyMat.uniforms.horizonColor.value.setHex(p.skyHorizon);
    sky.skyMat.uniforms.groundColor.value.setHex(p.skyGround);
    sky.skyMat.uniforms.sunColor.value.setHex(p.sunColor);
    sunOffset = p.sunOffset;
    sky.skyMat.uniforms.sunDir.value.set(sunOffset[0], sunOffset[1], sunOffset[2]).normalize();

    sun.color.setHex(p.sunColor);
    sun.intensity = p.sunIntensity;
    if (hemiLight) {
      hemiLight.color.setHex(p.hemiSky);
      hemiLight.groundColor.setHex(p.hemiGround);
      hemiLight.intensity = p.hemiIntensity;
    }
    if (scene.fog) scene.fog.color.setHex(p.fogColor);
    sky.applyPresetSky(p.id, p.fogColor);

    for (const mat of dynamicEmissiveMats) {
      mat.emissiveIntensity = (mat.userData.baseEmissive || 1.0) * p.windowEmissive;
    }
  }

  return {
    pbr,
    sky,
    rimLight,
    carRef: ctx.car || null,
    applyTimePresetToScene,
    getSunOffset() {
      return sunOffset;
    },
    syncRimLight(carX, carZ) {
      rimLight.position.set(carX - sunOffset[0] * 0.9, 19, carZ - sunOffset[2] * 0.9);
      rimLight.target.position.set(carX, 0.8, carZ);
    },
  };
}
