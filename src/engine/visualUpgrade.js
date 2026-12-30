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
 * Generates procedural 512x512 PBR texture pairs (albedo + bump + roughness)
 * so ground, curbs, and buildings react naturally to sunlight and envMap.
 */
export function createIndonesianPBRTextures() {
  const rand = seededRng(20261230);

  // 1. Aspal Indonesia (agregat halus, tambalan samar, jejak ban)
  const aspC = makeCanvas(512, 512);
  const aspB = makeCanvas(512, 512);
  const aspR = makeCanvas(512, 512);
  const ag = aspC.getContext('2d');
  const bg = aspB.getContext('2d');
  const rg = aspR.getContext('2d');

  ag.fillStyle = '#36393e';
  ag.fillRect(0, 0, 512, 512);
  bg.fillStyle = '#808080';
  bg.fillRect(0, 0, 512, 512);
  rg.fillStyle = '#dcdcdc';
  rg.fillRect(0, 0, 512, 512);

  // Tambalan aspal halus (karakter jalan Jakarta)
  for (let i = 0; i < 6; i++) {
    const px = rand() * 400;
    const py = rand() * 400;
    const pw = 60 + rand() * 140;
    const ph = 50 + rand() * 120;
    const shade = 44 + Math.floor(rand() * 16);
    ag.fillStyle = `rgba(${shade},${shade + 2},${shade + 5},0.35)`;
    ag.fillRect(px, py, pw, ph);
    rg.fillStyle = 'rgba(180,180,180,0.35)';
    rg.fillRect(px, py, pw, ph);
  }
  // Agregat butiran aspal
  for (let i = 0; i < 24000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const v = 38 + Math.floor(rand() * 46);
    const sz = rand() < 0.7 ? 2 : 3;
    ag.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    ag.fillRect(x, y, sz, sz);
    const bv = 90 + Math.floor(rand() * 80);
    bg.fillStyle = `rgb(${bv},${bv},${bv})`;
    bg.fillRect(x, y, sz, sz);
  }
  // Jejak ban tipis
  ag.fillStyle = 'rgba(20,22,25,0.12)';
  ag.fillRect(110, 0, 58, 512);
  ag.fillRect(344, 0, 58, 512);
  rg.fillStyle = 'rgba(165,165,165,0.28)';
  rg.fillRect(110, 0, 58, 512);
  rg.fillRect(344, 0, 58, 512);

  // 2. Rumput tropis lebih natural
  const grC = makeCanvas(512, 512);
  const grB = makeCanvas(512, 512);
  const gg = grC.getContext('2d');
  const gbg = grB.getContext('2d');
  gg.fillStyle = '#4f7d2d';
  gg.fillRect(0, 0, 512, 512);
  gbg.fillStyle = '#787878';
  gbg.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 240; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 14 + rand() * 34;
    const gVal = 100 + Math.floor(rand() * 46);
    gg.fillStyle = `rgba(${Math.floor(gVal * 0.56)},${gVal},${Math.floor(gVal * 0.3)},0.25)`;
    gg.beginPath();
    gg.arc(x, y, r, 0, Math.PI * 2);
    gg.fill();
  }
  for (let i = 0; i < 16000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const h = 4 + rand() * 8;
    const tilt = (rand() - 0.5) * 4;
    const gv = 95 + Math.floor(rand() * 75);
    gg.strokeStyle = `rgba(${Math.floor(gv * 0.52)},${gv},${Math.floor(gv * 0.28)},0.55)`;
    gg.lineWidth = 1.2;
    gg.beginPath();
    gg.moveTo(x, y);
    gg.lineTo(x + tilt, y - h);
    gg.stroke();
    const bv = 100 + Math.floor(rand() * 100);
    gbg.fillStyle = `rgb(${bv},${bv},${bv})`;
    gbg.fillRect(x, y - h * 0.5, 2, 3);
  }

  // 3. Kanstin beton hitam-putih khas Indonesia
  const ktC = makeCanvas(256, 64);
  const ktg = ktC.getContext('2d');
  for (let x = 0; x < 256; x += 64) {
    ktg.fillStyle = (x / 64) % 2 === 0 ? '#e8e7e1' : '#1f2226';
    ktg.fillRect(x, 0, 64, 64);
    // sedikit noda hujan/debu di bagian bawah
    const grad = ktg.createLinearGradient(0, 32, 0, 64);
    grad.addColorStop(0, 'rgba(60,55,48,0)');
    grad.addColorStop(1, 'rgba(60,55,48,0.42)');
    ktg.fillStyle = grad;
    ktg.fillRect(x, 32, 64, 32);
  }

  // 4. Beton / trotoar dengan expansion joint
  const stC = makeCanvas(512, 256);
  const stB = makeCanvas(512, 256);
  const sg = stC.getContext('2d');
  const sbg = stB.getContext('2d');
  sg.fillStyle = '#9a968e';
  sg.fillRect(0, 0, 512, 256);
  sbg.fillStyle = '#888888';
  sbg.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 6500; i++) {
    const x = rand() * 512;
    const y = rand() * 256;
    const v = 132 + Math.floor(rand() * 44);
    sg.fillStyle = `rgb(${v},${v - 3},${v - 8})`;
    sg.fillRect(x, y, 2, 2);
  }
  sg.strokeStyle = 'rgba(60,58,54,0.55)';
  sg.lineWidth = 3;
  sbg.strokeStyle = '#303030';
  sbg.lineWidth = 3;
  for (let x = 0; x <= 512; x += 64) {
    sg.beginPath(); sg.moveTo(x, 0); sg.lineTo(x, 256); sg.stroke();
    sbg.beginPath(); sbg.moveTo(x, 0); sbg.lineTo(x, 256); sbg.stroke();
  }
  for (let y = 0; y <= 256; y += 64) {
    sg.beginPath(); sg.moveTo(0, y); sg.lineTo(512, y); sg.stroke();
    sbg.beginPath(); sbg.moveTo(0, y); sbg.lineTo(512, y); sbg.stroke();
  }

  return {
    asphaltMap: configureTex(aspC, 10, 7, true),
    asphaltBump: configureTex(aspB, 10, 7, false),
    asphaltRough: configureTex(aspR, 10, 7, false),
    grassMap: configureTex(grC, 14, 10, true),
    grassBump: configureTex(grB, 14, 10, false),
    kanstinMap: configureTex(ktC, 12, 1, true),
    concreteMap: configureTex(stC, 8, 1, true),
    concreteBump: configureTex(stB, 8, 1, false),
  };
}

/**
 * Adds a procedural tropical sky dome + PMREM environment map so car bodies,
 * chrome, rims, and windows catch realistic sky/horizon reflections.
 */
export function setupSkyAndEnvironment(renderer, scene, sunDir = new THREE.Vector3(24, 36, 14)) {
  const skyGeo = new THREE.SphereGeometry(320, 32, 20);
  const sunNorm = sunDir.clone().normalize();
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x3a7ec4) },
      midColor: { value: new THREE.Color(0x8ec1e6) },
      horizonColor: { value: new THREE.Color(0xf2e3c9) },
      groundColor: { value: new THREE.Color(0x6d7564) },
      sunDir: { value: sunNorm },
      sunColor: { value: new THREE.Color(0xfff4d6) },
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
      void main() {
        float h = vWorldDir.y;
        vec3 col;
        if (h >= 0.0) {
          float t1 = smoothstep(0.0, 0.28, h);
          float t2 = smoothstep(0.22, 0.85, h);
          col = mix(horizonColor, midColor, t1);
          col = mix(col, topColor, t2);
        } else {
          col = mix(horizonColor, groundColor, smoothstep(0.0, -0.35, h));
        }
        float sunAmt = max(dot(normalize(vWorldDir), normalize(sunDir)), 0.0);
        col += sunColor * pow(sunAmt, 14.0) * 0.28;
        col += sunColor * pow(sunAmt, 220.0) * 0.9;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.renderOrder = -100;
  skyDome.frustumCulled = false;
  skyDome.layers.enable(2); // visible in mirrors too!
  scene.add(skyDome);

  // Build lightweight PMREM environment map once from sky dome
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(20, 24, 16), skyMat.clone()));
  const envRT = pmrem.fromScene(envScene, 0.035);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.65;
  pmrem.dispose();

  return { skyDome, envRT };
}

/**
 * Radial soft contact shadow mesh placed right under a car so it feels
 * firmly grounded even under Mall roofs or low shadow quality tiers.
 */
let _contactShadowTex = null;
export function getContactShadowTexture() {
  if (_contactShadowTex) return _contactShadowTex;
  const c = makeCanvas(256, 256);
  const g = c.getContext('2d');
  g.clearRect(0, 0, 256, 256);
  const grad = g.createRadialGradient(128, 128, 22, 128, 128, 124);
  grad.addColorStop(0, 'rgba(0,0,0,0.62)');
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

/**
 * Attaches universal exterior brake, reverse, and turn-signal light decals
 * to the player car group (works on GLB models too, not just fallback box).
 */
export function createExteriorCarLights(carGroup) {
  const grp = new THREE.Group();
  grp.position.set(0, 0, 0);

  const brakeMat = new THREE.MeshBasicMaterial({
    color: 0xff1f1f,
    transparent: true,
    opacity: 0.15,
    depthWrite: false,
    toneMapped: false,
  });
  const reverseMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    toneMapped: false,
  });
  const sigMatL = new THREE.MeshBasicMaterial({
    color: 0xffa812,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    toneMapped: false,
  });
  const sigMatR = new THREE.MeshBasicMaterial({
    color: 0xffa812,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    toneMapped: false,
  });

  // Soft ground light pools behind the car
  const poolGeo = new THREE.PlaneGeometry(0.95, 1.45);
  poolGeo.rotateX(-Math.PI / 2);

  const brakePoolL = new THREE.Mesh(poolGeo, brakeMat);
  brakePoolL.position.set(-0.62, 0.03, 2.72);
  const brakePoolR = new THREE.Mesh(poolGeo, brakeMat);
  brakePoolR.position.set(0.62, 0.03, 2.72);

  const revPoolGeo = new THREE.PlaneGeometry(1.5, 2.2);
  revPoolGeo.rotateX(-Math.PI / 2);
  const revPool = new THREE.Mesh(revPoolGeo, reverseMat);
  revPool.position.set(0, 0.032, 3.15);

  const sigGeo = new THREE.SphereGeometry(0.09, 10, 8);
  const sigFL = new THREE.Mesh(sigGeo, sigMatL); sigFL.position.set(-0.82, 0.72, -2.02);
  const sigRL = new THREE.Mesh(sigGeo, sigMatL); sigRL.position.set(-0.82, 0.86, 2.08);
  const sigFR = new THREE.Mesh(sigGeo, sigMatR); sigFR.position.set(0.82, 0.72, -2.02);
  const sigRR = new THREE.Mesh(sigGeo, sigMatR); sigRR.position.set(0.82, 0.86, 2.08);

  grp.add(brakePoolL, brakePoolR, revPool, sigFL, sigRL, sigFR, sigRR);
  grp.traverse((o) => { o.layers.set(2); });
  carGroup.add(grp);

  return {
    update({ braking, reversing, sigLeft, sigRight }) {
      brakeMat.opacity = braking ? 0.58 : 0.06;
      reverseMat.opacity = reversing ? 0.42 : 0.0;
      sigMatL.opacity = sigLeft ? 0.95 : 0.0;
      sigMatR.opacity = sigRight ? 0.95 : 0.0;
    },
  };
}

/**
 * Adds a yellow-black rubber wheel stopper at the end of a parking bay.
 */
let _stopperMat = null;
export function createWheelStopper(x, y, z, ry = 0) {
  if (!_stopperMat) {
    const c = makeCanvas(128, 32);
    const g = c.getContext('2d');
    g.fillStyle = '#202226';
    g.fillRect(0, 0, 128, 32);
    g.fillStyle = '#f2b705';
    g.fillRect(10, 0, 22, 32);
    g.fillRect(53, 0, 22, 32);
    g.fillRect(96, 0, 22, 32);
    _stopperMat = new THREE.MeshStandardMaterial({
      map: configureTex(c, 1, 1, true),
      roughness: 0.82,
    });
  }
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.14, 0.22), _stopperMat);
  mesh.position.set(x, y + 0.07, z);
  mesh.rotation.y = ry;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Upgraded layered tropical tree (replaces plain 3-sphere blob).
 */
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

  const greens = [0x356924, 0x3f7b29, 0x4c8d30, 0x2f5e20];
  const puffs = [
    [0, 2.95, 0, 1.35],
    [-0.75, 2.55, 0.35, 0.95],
    [0.72, 2.6, -0.32, 0.92],
    [0.15, 2.75, 0.72, 0.88],
    [-0.25, 2.8, -0.68, 0.86],
    [0.1, 3.65, 0.05, 0.92],
  ];
  puffs.forEach(([px, py, pz, r], idx) => {
    const m = new THREE.MeshStandardMaterial({
      color: greens[idx % greens.length],
      roughness: 0.92,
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

/**
 * Applies the full Phase 2 visual upgrade onto the existing Three.js renderer & scene.
 */
export function applyVisualUpgrades(ctx) {
  const { renderer, scene, sun, asphaltMat, groundMat, stoneMat, grassStrips, islandParts, islandTree, parkingBoxes } = ctx;
  const pbr = createIndonesianPBRTextures();

  // Soft shadows & subtle normalBias
  sun.shadow.normalBias = 0.04;
  sun.shadow.bias = -0.0004;

  // Sky dome + PMREM reflections
  const sky = setupSkyAndEnvironment(renderer, scene, sun.position.clone());

  // Swap flat textures to PBR texture sets
  if (asphaltMat) {
    asphaltMat.map = pbr.asphaltMap;
    asphaltMat.bumpMap = pbr.asphaltBump;
    asphaltMat.bumpScale = 0.03;
    asphaltMat.roughnessMap = pbr.asphaltRough;
    asphaltMat.roughness = 0.92;
    asphaltMat.needsUpdate = true;
  }
  if (groundMat) {
    groundMat.map = pbr.grassMap;
    groundMat.bumpMap = pbr.grassBump;
    groundMat.bumpScale = 0.05;
    groundMat.roughness = 0.98;
    groundMat.needsUpdate = true;
  }
  if (stoneMat) {
    stoneMat.map = pbr.concreteMap;
    stoneMat.bumpMap = pbr.concreteBump;
    stoneMat.bumpScale = 0.04;
    stoneMat.needsUpdate = true;
  }
  if (Array.isArray(grassStrips)) {
    grassStrips.forEach((gs) => {
      if (gs && gs.material) {
        gs.material.map = pbr.grassMap;
        gs.material.bumpMap = pbr.grassBump;
        gs.material.bumpScale = 0.04;
        gs.material.needsUpdate = true;
      }
    });
  }
  if (Array.isArray(islandParts)) {
    // islandRing -> kanstin hitam-putih Indonesia!
    const ring = islandParts[2];
    if (ring && ring.material) {
      ring.material.map = pbr.kanstinMap;
      ring.material.needsUpdate = true;
    }
    const side = islandParts[0];
    if (side && side.material) {
      side.material.map = pbr.concreteMap;
      side.material.bumpMap = pbr.concreteBump;
      side.material.bumpScale = 0.04;
      side.material.needsUpdate = true;
    }
    const top = islandParts[1];
    if (top && top.material) {
      top.material.map = pbr.grassMap;
      top.material.needsUpdate = true;
    }
  }
  // Replace simple sphere-blob tree on island with layered tropical tree
  if (islandTree) {
    islandTree.clear();
    islandTree.add(buildTropicalTree(0.8, 0.98, 0.8, 1.05, 7));
  }
  // Add soft contact shadow directly on the player car
  if (ctx.car) {
    ctx.car.add(createContactShadow(2.55, 5.2, 0.02));
  }

  return { pbr, sky };
}

