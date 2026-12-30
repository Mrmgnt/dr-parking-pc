import * as THREE from 'three';
import { createContactShadow } from '../engine/visualUpgrade.js';

/**
 * Shared geometries & materials for Indonesian NPC vehicle fleet so dozens
 * of vehicles on screen stay lightweight on mobile GPUs.
 */
const shared = {
  wheelGeo: new THREE.CylinderGeometry(0.32, 0.32, 0.24, 14),
  rimGeo: new THREE.CylinderGeometry(0.18, 0.18, 0.25, 10),
  tireMat: new THREE.MeshStandardMaterial({ color: 0x1a1d21, roughness: 0.92 }),
  rimMat: new THREE.MeshStandardMaterial({ color: 0xbec5cc, roughness: 0.35, metalness: 0.72 }),
  glassMat: new THREE.MeshStandardMaterial({ color: 0x182633, roughness: 0.12, metalness: 0.55 }),
  headMat: new THREE.MeshStandardMaterial({ color: 0xfff6dc, emissive: 0xfff0c2, emissiveIntensity: 0.65, roughness: 0.2 }),
  tailMat: new THREE.MeshStandardMaterial({ color: 0xcc1f1f, emissive: 0xff2626, emissiveIntensity: 0.55, roughness: 0.25 }),
  plateMat: new THREE.MeshStandardMaterial({ color: 0x181a1d, roughness: 0.6 }),
  sigOff: new THREE.MeshStandardMaterial({ color: 0x4d3a10, roughness: 0.5 }),
  sigOn: new THREE.MeshStandardMaterial({ color: 0xffa812, emissive: 0xffa000, emissiveIntensity: 1.4, roughness: 0.3 }),
};
shared.wheelGeo.rotateZ(Math.PI / 2);
shared.rimGeo.rotateZ(Math.PI / 2);

function makeTextTex(text, bg, fg, w = 256, h = 64, font = '900 34px Arial') {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.fillStyle = fg;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const texCache = {
  bluebirdCrown: makeTextTex('TAXI', '#f5c518', '#0a3a82', 128, 48, '900 28px Arial'),
  bluebirdDoor: makeTextTex('BLUE BIRD', '#0b4ea2', '#ffffff', 256, 48, '900 30px Arial'),
  evCrown: makeTextTex('EV TAXI', '#16b3b0', '#ffffff', 160, 48, '900 24px Arial'),
  evStripe: makeTextTex('ELECTRIC', '#ffffff', '#0a8f8c', 256, 40, '800 24px Arial'),
  angkotSign: makeTextTex('M16 · CWG', '#f4f6f8', '#0f5c8a', 192, 48, '900 26px Arial'),
  angkotSign2: makeTextTex('T07 · CPD', '#f4f6f8', '#a32424', 192, 48, '900 26px Arial'),
};

function addWheels(g, halfW, frontZ, rearZ) {
  const coords = [
    [-halfW, 0.32, frontZ],
    [halfW, 0.32, frontZ],
    [-halfW, 0.32, rearZ],
    [halfW, 0.32, rearZ],
  ];
  for (const [x, y, z] of coords) {
    const t = new THREE.Mesh(shared.wheelGeo, shared.tireMat);
    t.position.set(x, y, z);
    t.castShadow = true;
    const r = new THREE.Mesh(shared.rimGeo, shared.rimMat);
    r.position.set(x, y, z);
    g.add(t, r);
  }
}

function addLampsAndSignals(g, hw, frontZ, rearZ, y = 0.68) {
  const hlGeo = new THREE.BoxGeometry(0.32, 0.14, 0.08);
  const h1 = new THREE.Mesh(hlGeo, shared.headMat); h1.position.set(-hw + 0.28, y, frontZ);
  const h2 = new THREE.Mesh(hlGeo, shared.headMat); h2.position.set(hw - 0.28, y, frontZ);
  const t1 = new THREE.Mesh(hlGeo, shared.tailMat); t1.position.set(-hw + 0.28, y + 0.05, rearZ);
  const t2 = new THREE.Mesh(hlGeo, shared.tailMat); t2.position.set(hw - 0.28, y + 0.05, rearZ);
  const pF = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.04), shared.plateMat);
  pF.position.set(0, y - 0.22, frontZ);
  const pR = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.04), shared.plateMat);
  pR.position.set(0, y - 0.18, rearZ);

  const sGeo = new THREE.BoxGeometry(0.14, 0.1, 0.1);
  const sigL = new THREE.Mesh(sGeo, shared.sigOff.clone());
  sigL.position.set(-hw + 0.08, y, frontZ - 0.02);
  const sigR = new THREE.Mesh(sGeo, shared.sigOff.clone());
  sigR.position.set(hw - 0.08, y, frontZ - 0.02);

  g.add(h1, h2, t1, t2, pF, pR, sigL, sigR);
  return { sigL, sigR, brakeMat: t1.material };
}

export const INDONESIA_VEHICLE_TYPES = [
  'bluebird',
  'evtaxi',
  'angkot',
  'lcgc',
  'mpv',
];

const LCGC_COLORS = [0xf2f4f7, 0xbcc3cc, 0xc62828, 0xe8b923, 0x263238];
const MPV_COLORS = [0xe8eaed, 0x455a64, 0x1b2631, 0x7f8c8d, 0x8d1b24];
const ANGKOT_COLORS = [0x1596a8, 0x1f6fb2, 0xb8332a];

/**
 * Builds an Indonesian stylized low-poly vehicle mesh matching the game's
 * heading convention (nose points toward -Z).
 */
export function buildIndonesianVehicle(type, variantIdx = 0) {
  const g = new THREE.Group();
  let lamps;

  if (type === 'bluebird') {
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x0b4ea2, roughness: 0.28, metalness: 0.45 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x093b7a, roughness: 0.4, metalness: 0.3 });
    const lower = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.56, 4.35), bodyMat);
    lower.position.y = 0.56; lower.castShadow = true; lower.receiveShadow = true;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.58, 2.15), bodyMat);
    cabin.position.set(0, 1.12, 0.12); cabin.castShadow = true;
    const glass = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.44, 1.92), shared.glassMat);
    glass.position.set(0, 1.12, 0.12);
    // Mahkota taksi kuning di atap
    const crown = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 0.18, 0.22),
      new THREE.MeshStandardMaterial({
        map: texCache.bluebirdCrown,
        emissive: 0x4a3b00,
        emissiveIntensity: 0.5,
        roughness: 0.35,
      })
    );
    crown.position.set(0, 1.49, -0.05);
    // Strip putih samping
    const doorMat = new THREE.MeshStandardMaterial({ map: texCache.bluebirdDoor, roughness: 0.4 });
    const stripeL = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.26), doorMat);
    stripeL.position.set(-0.875, 0.62, 0.1); stripeL.rotation.y = -Math.PI / 2;
    const stripeR = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.26), doorMat);
    stripeR.position.set(0.875, 0.62, 0.1); stripeR.rotation.y = Math.PI / 2;
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.16, 4.42), trimMat);
    bumper.position.y = 0.32;
    g.add(lower, cabin, glass, crown, stripeL, stripeR, bumper);
    addWheels(g, 0.85, -1.32, 1.32);
    lamps = addLampsAndSignals(g, 0.87, -2.18, 2.18, 0.64);
  } else if (type === 'evtaxi') {
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xf4f7fb, roughness: 0.22, metalness: 0.35 });
    const cyanMat = new THREE.MeshStandardMaterial({ color: 0x10a8b5, roughness: 0.28, metalness: 0.4 });
    const lower = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.6, 4.38), bodyMat);
    lower.position.y = 0.58; lower.castShadow = true; lower.receiveShadow = true;
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.18, 4.42), cyanMat);
    skirt.position.y = 0.34;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.62, 2.38), bodyMat);
    cabin.position.set(0, 1.18, 0.18); cabin.castShadow = true;
    const glass = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.46, 2.14), shared.glassMat);
    glass.position.set(0, 1.18, 0.18);
    const crown = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.14, 0.2),
      new THREE.MeshStandardMaterial({
        map: texCache.evCrown,
        emissive: 0x0b5759,
        emissiveIntensity: 0.6,
        roughness: 0.28,
      })
    );
    crown.position.set(0, 1.56, -0.05);
    const evMat = new THREE.MeshStandardMaterial({ map: texCache.evStripe, roughness: 0.3 });
    const sL = new THREE.Mesh(new THREE.PlaneGeometry(1.45, 0.22), evMat);
    sL.position.set(-0.895, 0.62, 0.1); sL.rotation.y = -Math.PI / 2;
    const sR = new THREE.Mesh(new THREE.PlaneGeometry(1.45, 0.22), evMat);
    sR.position.set(0.895, 0.62, 0.1); sR.rotation.y = Math.PI / 2;
    g.add(lower, skirt, cabin, glass, crown, sL, sR);
    addWheels(g, 0.87, -1.36, 1.36);
    lamps = addLampsAndSignals(g, 0.89, -2.2, 2.2, 0.68);
  } else if (type === 'angkot') {
    const col = ANGKOT_COLORS[variantIdx % ANGKOT_COLORS.length];
    const bodyMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.42, metalness: 0.18 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xe6e8eb, roughness: 0.55 });
    const lower = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.72, 3.85), bodyMat);
    lower.position.y = 0.64; lower.castShadow = true; lower.receiveShadow = true;
    const upper = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.82, 3.65), bodyMat);
    upper.position.set(0, 1.38, 0.05); upper.castShadow = true;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.1, 3.68), roofMat);
    roof.position.set(0, 1.82, 0.05);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.52, 3.35), shared.glassMat);
    glass.position.set(0, 1.36, 0.05);
    const signTex = variantIdx % 2 === 0 ? texCache.angkotSign : texCache.angkotSign2;
    const signF = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 0.22),
      new THREE.MeshBasicMaterial({ map: signTex })
    );
    signF.position.set(0, 1.7, -1.78); signF.rotation.y = Math.PI;
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(1.72, 0.12, 3.88),
      new THREE.MeshStandardMaterial({ color: 0xf2b705, roughness: 0.5 })
    );
    stripe.position.y = 0.74;
    g.add(lower, upper, roof, glass, signF, stripe);
    addWheels(g, 0.82, -1.16, 1.16);
    lamps = addLampsAndSignals(g, 0.85, -1.93, 1.93, 0.66);
  } else if (type === 'mpv') {
    const col = MPV_COLORS[variantIdx % MPV_COLORS.length];
    const bodyMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.3, metalness: 0.42 });
    const lower = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.62, 4.48), bodyMat);
    lower.position.y = 0.6; lower.castShadow = true; lower.receiveShadow = true;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.68, 2.95), bodyMat);
    cabin.position.set(0, 1.24, 0.42); cabin.castShadow = true;
    const glass = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.5, 2.7), shared.glassMat);
    glass.position.set(0, 1.24, 0.42);
    g.add(lower, cabin, glass);
    addWheels(g, 0.87, -1.36, 1.38);
    lamps = addLampsAndSignals(g, 0.89, -2.25, 2.25, 0.7);
  } else {
    // lcgc (ala Ayla / Calya / Agya)
    const col = LCGC_COLORS[variantIdx % LCGC_COLORS.length];
    const bodyMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.3, metalness: 0.38 });
    const lower = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.56, 3.68), bodyMat);
    lower.position.y = 0.56; lower.castShadow = true; lower.receiveShadow = true;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.6, 2.25), bodyMat);
    cabin.position.set(0, 1.12, 0.32); cabin.castShadow = true;
    const glass = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.44, 2.02), shared.glassMat);
    glass.position.set(0, 1.12, 0.32);
    g.add(lower, cabin, glass);
    addWheels(g, 0.81, -1.16, 1.14);
    lamps = addLampsAndSignals(g, 0.83, -1.85, 1.85, 0.62);
  }

  // Contact shadow so every NPC/parked car feels grounded on asphalt
  g.add(createContactShadow(2.3, 4.9, 0.02));
  g.userData.indonesianType = type;
  g.userData.lights = lamps;
  return g;
}

/**
 * Picks a realistic Indonesian traffic vehicle type by slot index.
 */
export function pickIndonesianType(index) {
  const mix = ['bluebird', 'angkot', 'lcgc', 'evtaxi', 'mpv', 'bluebird', 'lcgc', 'angkot'];
  return mix[index % mix.length];
}

