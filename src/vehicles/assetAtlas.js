import * as THREE from 'three';
import {
  loadImageCached,
  cutoutSubjectFromRoad,
  computeDepthAndEmissiveMaps,
  displaceGridByDepth,
  attachParallaxReliefShader,
} from '../engine/depthReliefMaterial.js';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/**
 * Multi-View Vehicle & Motorcycle Texture Synthesizer:
 * - Takes real user-uploaded reference photos (Vario front, Scooter rear, Scoopy side,
 *   Grab ojol side, Yaris grey hatchback) with background automatically matted out,
 * - Synthesizes complementary Front, Side, and Rear orthographic views so every vehicle
 *   can be wrapped around a 3D contoured low-poly cage / cross-relief mesh!
 */

function paintCarOrthographicViews({
  bodyHex = '#3a424d',
  accentHex = null,
  roofSign = null,
  sideText = null,
  isHatchback = false,
  isAngkot = false,
  rimColor = '#d8dee6',
  plateText = 'B 1842 TZK',
}) {
  // Side View (256 x 128)
  const sideC = makeCanvas(256, 128);
  const sg = sideC.getContext('2d');
  sg.clearRect(0, 0, 256, 128);

  // Lower body & cabin silhouette
  sg.fillStyle = bodyHex;
  sg.beginPath();
  sg.moveTo(14, 96);
  sg.lineTo(14, 64);
  sg.lineTo(58, 56);
  sg.lineTo(isAngkot ? 72 : 88, 22);
  sg.lineTo(isAngkot ? 236 : isHatchback ? 214 : 196, 22);
  sg.lineTo(242, 56);
  sg.lineTo(244, 96);
  sg.closePath();
  sg.fill();

  // Metallic highlight gradient along waist line
  const grad = sg.createLinearGradient(0, 22, 0, 98);
  grad.addColorStop(0, 'rgba(255,255,255,0.24)');
  grad.addColorStop(0.46, 'rgba(255,255,255,0.05)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.12)');
  grad.addColorStop(1, 'rgba(0,0,0,0.32)');
  sg.fillStyle = grad;
  sg.fill();

  // Cabin windows with sky reflection gradient
  const winGrad = sg.createLinearGradient(0, 26, 0, 56);
  winGrad.addColorStop(0, '#162433');
  winGrad.addColorStop(0.55, '#2b4761');
  winGrad.addColorStop(1, '#101820');
  sg.fillStyle = winGrad;
  sg.beginPath();
  sg.moveTo(66, 54);
  sg.lineTo(92, 27);
  sg.lineTo(isAngkot ? 230 : 190, 27);
  sg.lineTo(222, 54);
  sg.closePath();
  sg.fill();

  // B-pillar & door seams
  sg.strokeStyle = 'rgba(15,18,22,0.75)';
  sg.lineWidth = 3;
  sg.beginPath(); sg.moveTo(138, 27); sg.lineTo(138, 92); sg.stroke();
  if (isAngkot) {
    sg.beginPath(); sg.moveTo(186, 27); sg.lineTo(186, 92); sg.stroke();
  }

  // Accent stripe / livery
  if (accentHex) {
    sg.fillStyle = accentHex;
    sg.fillRect(18, 72, 222, 11);
  }
  if (sideText) {
    sg.fillStyle = '#ffffff';
    sg.font = '900 14px Arial';
    sg.textAlign = 'center';
    sg.fillText(sideText, 134, 71);
  }

  // Headlight & taillight wrap corners
  sg.fillStyle = '#fff5d6'; sg.fillRect(14, 62, 14, 10);
  sg.fillStyle = '#e52424'; sg.fillRect(232, 58, 12, 13);

  // Wheel arches & realistic multi-spoke rims (like the grey Yaris reference!)
  for (const wx of [58, 198]) {
    sg.fillStyle = '#0d0f12';
    sg.beginPath(); sg.arc(wx, 94, 24, 0, Math.PI * 2); sg.fill();
    sg.fillStyle = '#1d2024';
    sg.beginPath(); sg.arc(wx, 94, 21, 0, Math.PI * 2); sg.fill();
    sg.fillStyle = rimColor;
    sg.beginPath(); sg.arc(wx, 94, 13, 0, Math.PI * 2); sg.fill();
    sg.strokeStyle = '#333840';
    sg.lineWidth = 1.6;
    for (let a = 0; a < 6; a++) {
      const ang = (a * Math.PI) / 3;
      sg.beginPath();
      sg.moveTo(wx, 94);
      sg.lineTo(wx + Math.cos(ang) * 12, 94 + Math.sin(ang) * 12);
      sg.stroke();
    }
  }

  // Front View (128 x 128)
  const frontC = makeCanvas(128, 128);
  const fg = frontC.getContext('2d');
  fg.fillStyle = bodyHex;
  fg.fillRect(8, 20, 112, 94);
  fg.fillStyle = winGrad;
  fg.fillRect(16, 26, 96, 32);
  // Grille
  fg.fillStyle = '#15181d';
  fg.fillRect(30, 74, 68, 26);
  // Projector headlamps
  fg.fillStyle = '#fff6dc';
  fg.fillRect(12, 66, 22, 14);
  fg.fillRect(94, 66, 22, 14);
  // Indonesian black-white license plate
  fg.fillStyle = '#121417'; fg.fillRect(42, 94, 44, 13);
  fg.fillStyle = '#f2f4f7'; fg.font = '700 8px Arial'; fg.textAlign = 'center';
  fg.fillText(plateText, 64, 103);
  if (roofSign) {
    fg.fillStyle = roofSign.bg; fg.fillRect(38, 6, 52, 14);
    fg.fillStyle = roofSign.fg; fg.font = '900 10px Arial';
    fg.fillText(roofSign.text, 64, 16);
  }

  // Rear View (128 x 128)
  const rearC = makeCanvas(128, 128);
  const rg = rearC.getContext('2d');
  rg.fillStyle = bodyHex;
  rg.fillRect(8, 20, 112, 94);
  rg.fillStyle = winGrad;
  rg.fillRect(18, 26, 92, 30);
  // Red LED tail lamps
  rg.fillStyle = '#e01b1b';
  rg.fillRect(10, 64, 26, 14);
  rg.fillRect(92, 64, 26, 14);
  rg.fillStyle = '#ffd599';
  rg.fillRect(12, 74, 12, 5);
  rg.fillRect(104, 74, 12, 5);
  rg.fillStyle = '#121417'; rg.fillRect(42, 82, 44, 13);
  rg.fillStyle = '#f2f4f7'; rg.font = '700 8px Arial'; rg.textAlign = 'center';
  rg.fillText(plateText, 64, 91);

  return {
    sideTex: toSRGBTex(sideC),
    frontTex: toSRGBTex(frontC),
    rearTex: toSRGBTex(rearC),
  };
}

function toSRGBTex(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const carTextureCache = new Map();
export function getProjectedCarTextures(key, opts) {
  if (carTextureCache.has(key)) return carTextureCache.get(key);
  const bundle = paintCarOrthographicViews(opts);

  // If this is the grey Yaris hatchback, overlay details sampled from user's car_yaris.png!
  if (key === 'yaris') {
    loadImageCached('./textures/refs/car_yaris.png')
      .then((img) => {
        const cut = cutoutSubjectFromRoad(img, 160, 112, 40);
        const fg = bundle.frontTex.image.getContext('2d');
        fg.drawImage(cut, 6, 18, 116, 92);
        bundle.frontTex.needsUpdate = true;
      })
      .catch(() => {});
  }

  carTextureCache.set(key, bundle);
  return bundle;
}

/**
 * Synthesizes a 3D Cross-Relief Motorcycle Mesh (Front/Rear Depth-Relief Grid +
 * Side Silhouette Profile + Contact Shadow + Emissive Taillight) from the user's
 * real Vario, Scoopy, Rear Rider, and Grab Ojol photos!
 */
const scooterProtoCache = new Map();

function drawFallbackScooterFront(g, bodyColor, jacketColor, helmetColor) {
  g.clearRect(0, 0, 128, 192);
  // Tire
  g.fillStyle = '#181a1e'; g.fillRect(54, 134, 20, 52);
  // Fairing
  g.fillStyle = bodyColor;
  g.beginPath(); g.moveTo(36, 86); g.lineTo(92, 86); g.lineTo(78, 144); g.lineTo(50, 144); g.closePath(); g.fill();
  // Headlamp
  g.fillStyle = '#fff6d6'; g.fillRect(46, 106, 36, 14);
  // Rider torso & jacket
  g.fillStyle = jacketColor; g.fillRect(34, 42, 60, 48);
  // Helmet
  g.fillStyle = helmetColor;
  g.beginPath(); g.arc(64, 28, 18, 0, Math.PI * 2); g.fill();
}

function drawFallbackScooterSide(g, bodyColor, jacketColor, helmetColor) {
  g.clearRect(0, 0, 192, 160);
  // Wheels
  g.fillStyle = '#171a1f';
  g.beginPath(); g.arc(44, 126, 24, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(148, 126, 24, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#9aa2ac';
  g.beginPath(); g.arc(44, 126, 13, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(148, 126, 13, 0, Math.PI * 2); g.fill();
  // Scooter body (-Z forward corresponds to left side of texture)
  g.fillStyle = bodyColor;
  g.beginPath();
  g.moveTo(36, 114); g.lineTo(56, 66); g.lineTo(74, 66); g.lineTo(84, 104);
  g.lineTo(156, 92); g.lineTo(160, 114); g.closePath();
  g.fill();
  // Seat
  g.fillStyle = '#1f2328'; g.fillRect(92, 82, 58, 12);
  // Rider
  g.fillStyle = '#252a32'; g.fillRect(78, 84, 28, 30);
  g.fillStyle = jacketColor; g.fillRect(84, 42, 42, 44);
  g.fillStyle = helmetColor;
  g.beginPath(); g.arc(98, 26, 16, 0, Math.PI * 2); g.fill();
}

export const SCOOTER_PROFILES = {
  vario_red: {
    frontUrl: './textures/refs/scooter_vario_front.jpg',
    rearUrl: './textures/refs/scooter_rear.png',
    sideUrl: './textures/refs/scooter_scoopy_side.jpg',
    bodyColor: '#c92a2a',
    jacketColor: '#eceff4',
    helmetColor: '#22262c',
  },
  grab_ojol: {
    frontUrl: './textures/refs/scooter_vario_front.jpg',
    rearUrl: './textures/refs/scooter_rear.png',
    sideUrl: './textures/refs/scooter_grab_side.jpg',
    bodyColor: '#1d2126',
    jacketColor: '#1da851',
    helmetColor: '#18b255',
  },
  scoopy_navy: {
    frontUrl: './textures/refs/scooter_vario_front.jpg',
    rearUrl: './textures/refs/scooter_rear.png',
    sideUrl: './textures/refs/scooter_scoopy_side.jpg',
    bodyColor: '#2c3d55',
    jacketColor: '#283c66',
    helmetColor: '#e9eef5',
  },
};

export function getScooterMaterials(variantKey = 'grab_ojol') {
  if (scooterProtoCache.has(variantKey)) return scooterProtoCache.get(variantKey);
  const prof = SCOOTER_PROFILES[variantKey] || SCOOTER_PROFILES.grab_ojol;

  const frontC = makeCanvas(128, 192);
  const rearC = makeCanvas(128, 192);
  const sideC = makeCanvas(192, 160);

  drawFallbackScooterFront(frontC.getContext('2d'), prof.bodyColor, prof.jacketColor, prof.helmetColor);
  drawFallbackScooterFront(rearC.getContext('2d'), '#1f2328', prof.jacketColor, prof.helmetColor);
  drawFallbackScooterSide(sideC.getContext('2d'), prof.bodyColor, prof.jacketColor, prof.helmetColor);

  const frontMat = new THREE.MeshStandardMaterial({
    map: toSRGBTex(frontC),
    transparent: true,
    alphaTest: 0.25,
    roughness: 0.62,
    side: THREE.DoubleSide,
  });
  const rearMat = new THREE.MeshStandardMaterial({
    map: toSRGBTex(rearC),
    transparent: true,
    alphaTest: 0.25,
    roughness: 0.62,
    side: THREE.DoubleSide,
  });
  const sideMat = new THREE.MeshStandardMaterial({
    map: toSRGBTex(sideC),
    transparent: true,
    alphaTest: 0.25,
    roughness: 0.62,
    side: THREE.DoubleSide,
  });

  const entry = {
    frontMat,
    rearMat,
    sideMat,
    frontGeo: new THREE.PlaneGeometry(0.76, 1.48, 10, 14),
    rearGeo: new THREE.PlaneGeometry(0.76, 1.48, 10, 14),
    sideGeo: new THREE.PlaneGeometry(1.82, 1.48, 14, 12),
  };

  // Load real photos asynchronously, cutout road background, compute depth relief & normals!
  loadImageCached(prof.frontUrl).then((img) => {
    const cut = cutoutSubjectFromRoad(img, 128, 192, 42);
    if (variantKey === 'grab_ojol') {
      // Tint white jersey toward iconic green Grab jacket on regenerated front view
      const g = cut.getContext('2d');
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = 'rgba(20, 175, 82, 0.34)';
      g.fillRect(20, 8, 88, 84);
      g.globalCompositeOperation = 'source-over';
    }
    const maps = computeDepthAndEmissiveMaps(cut, 'scooter');
    displaceGridByDepth(entry.frontGeo, maps.depthGrid, maps.gridW, maps.gridH, 0.26);
    frontMat.map = toSRGBTex(cut);
    frontMat.normalMap = new THREE.CanvasTexture(maps.normalCanvas);
    attachParallaxReliefShader(frontMat, new THREE.CanvasTexture(maps.heightCanvas), 0.03);
    frontMat.needsUpdate = true;
  }).catch(() => {});

  loadImageCached(prof.rearUrl).then((img) => {
    const cut = cutoutSubjectFromRoad(img, 128, 192, 42);
    if (variantKey === 'grab_ojol') {
      const g = cut.getContext('2d');
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = 'rgba(20, 180, 85, 0.42)';
      g.fillRect(22, 6, 84, 92);
      g.globalCompositeOperation = 'source-over';
    }
    const maps = computeDepthAndEmissiveMaps(cut, 'scooter');
    displaceGridByDepth(entry.rearGeo, maps.depthGrid, maps.gridW, maps.gridH, 0.26);
    rearMat.map = toSRGBTex(cut);
    rearMat.normalMap = new THREE.CanvasTexture(maps.normalCanvas);
    attachParallaxReliefShader(rearMat, new THREE.CanvasTexture(maps.heightCanvas), 0.03);
    rearMat.needsUpdate = true;
  }).catch(() => {});

  loadImageCached(prof.sideUrl).then((img) => {
    const cut = cutoutSubjectFromRoad(img, 192, 160, 44);
    const maps = computeDepthAndEmissiveMaps(cut, 'scooter');
    displaceGridByDepth(entry.sideGeo, maps.depthGrid, maps.gridW, maps.gridH, 0.22);
    sideMat.map = toSRGBTex(cut);
    sideMat.normalMap = new THREE.CanvasTexture(maps.normalCanvas);
    attachParallaxReliefShader(sideMat, new THREE.CanvasTexture(maps.heightCanvas), 0.025);
    sideMat.needsUpdate = true;
  }).catch(() => {});

  scooterProtoCache.set(variantKey, entry);
  return entry;
}

// Eight azimuths in a 512x128 atlas. Share UV geometry and material across identical vehicles.
const impostors = new Map();
export function createTrafficImpostor(key, width, height, length, views, rider) {
  if (!impostors.has(key)) {
    const atlas = makeCanvas(512, 128);
    const ctx = atlas.getContext('2d');
    const side = rider ? makeCanvas(192, 160) : views.sideTex.image;
    const front = rider ? makeCanvas(128, 192) : views.frontTex.image;
    const rear = rider ? makeCanvas(128, 192) : views.rearTex.image;
    if (rider) {
      drawFallbackScooterSide(side.getContext('2d'), rider.body, rider.jacket, rider.helmet);
      drawFallbackScooterFront(front.getContext('2d'), rider.body, rider.jacket, rider.helmet);
      const back = rear.getContext('2d');
      back.drawImage(front, 0, 0);
      back.fillStyle = '#b62417';
      back.fillRect(46, 106, 36, 14);
    }
    const frames = [];
    for (let i = 0; i < 8; i++) {
      const x = i % 4, y = Math.floor(i / 4);
      const sin = Math.sin(i * Math.PI / 4), cos = Math.cos(i * Math.PI / 4);
      const span = length * Math.abs(sin) + width * Math.abs(cos);
      const endWidth = 124 * width * Math.abs(cos) / span;
      ctx.save();
      ctx.translate(x * 128 + 2, y * 64 + 2);
      if (sin > 0) { ctx.translate(124, 0); ctx.scale(-1, 1); }
      const left = cos < 0 ? endWidth : 0;
      if (124 - endWidth > 1) ctx.drawImage(side, left, 0, 124 - endWidth, 60);
      if (endWidth > 1) ctx.drawImage(cos < 0 ? front : rear, left ? 0 : 124 - endWidth, 0, endWidth, 60);
      ctx.restore();
      const geo = new THREE.PlaneGeometry(span * 1.08, height * 1.22);
      const uv = geo.attributes.uv;
      for (let j = 0; j < uv.count; j++) uv.setXY(j, (x + uv.getX(j)) / 4, (1 - y + uv.getY(j)) / 2);
      frames.push(geo);
    }
    const material = new THREE.MeshLambertMaterial({ map: toSRGBTex(atlas), alphaTest: 0.35 });
    impostors.set(key, { frames, material });
  }
  const { frames, material } = impostors.get(key);
  const mesh = new THREE.Mesh(frames[0], material);
  mesh.position.y = height / 2;
  mesh.userData.frames = frames;
  mesh.visible = false;
  return mesh;
}
