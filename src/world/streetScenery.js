import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildInstancedMeshes } from '../engine/lodSystem.js';

function seededRng(seed) {
  let s = (seed * 2654435761) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

let _leafClusterMat = null;
function getOrganicLeafMaterial() {
  if (_leafClusterMat) return _leafClusterMat;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 256, 256);

  const rand = seededRng(7721);
  for (let i = 0; i < 420; i++) {
    const ang = rand() * Math.PI * 2;
    const rad = Math.pow(rand(), 0.62) * 104;
    const cx = 128 + Math.cos(ang) * rad;
    const cy = 128 + Math.sin(ang) * rad;
    const distNorm = rad / 108;
    const rot = ang + (rand() - 0.5) * 1.4;
    const lw = 11 + rand() * 13;
    const lh = 5.5 + rand() * 6.5;

    const sunBoost = Math.max(0, (128 - cy) / 128) * 32 + distNorm * 22;
    const r = Math.round(32 + sunBoost * 0.65 + rand() * 18);
    const gr = Math.round(78 + sunBoost * 1.15 + rand() * 28);
    const b = Math.round(24 + sunBoost * 0.35 + rand() * 12);

    g.save();
    g.translate(cx, cy);
    g.rotate(rot);
    g.fillStyle = `rgb(${r},${gr},${b})`;
    g.beginPath();
    g.ellipse(0, 0, lw, lh, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  _leafClusterMat = new THREE.MeshStandardMaterial({
    map: tex,
    alphaTest: 0.38,
    roughness: 0.86,
    side: THREE.DoubleSide,
  });
  return _leafClusterMat;
}

let _palmFrondMat = null;
function getPalmFrondMaterial() {
  if (_palmFrondMat) return _palmFrondMat;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 128, 256);

  g.strokeStyle = '#3c6e24';
  g.lineWidth = 5;
  g.beginPath(); g.moveTo(64, 250); g.lineTo(64, 10); g.stroke();

  for (let y = 18; y < 244; y += 9) {
    const t = y / 256;
    const span = Math.sin(t * Math.PI) * 54 + 6;
    g.strokeStyle = y % 18 === 0 ? '#46822b' : '#35691f';
    g.lineWidth = 4.2;
    g.beginPath(); g.moveTo(64, y); g.lineTo(64 - span, y - 14); g.stroke();
    g.beginPath(); g.moveTo(64, y); g.lineTo(64 + span, y - 14); g.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  _palmFrondMat = new THREE.MeshStandardMaterial({
    map: tex,
    alphaTest: 0.34,
    roughness: 0.82,
    side: THREE.DoubleSide,
  });
  return _palmFrondMat;
}

const sharedBarkMat = new THREE.MeshStandardMaterial({ color: 0x56412f, roughness: 0.95 });

function xfGeo(geo, x, y, z, rx = 0, ry = 0, rz = 0, s = 1) {
  const g = geo.clone();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
  m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s, s));
  g.applyMatrix4(m);
  return g;
}

// Pre-merged single prototype geometries for Tropical Tree (trunk + canopy) & Palm Tree (trunk + crown)!
// Replaces 1,000+ individual tree meshes with ONLY 2-4 GPU DRAW CALLS across the entire 900m route!
let _tropProtos = null;
function getTropicalTreeProtos() {
  if (_tropProtos) return _tropProtos;
  const rand = seededRng(515);
  const trunkParts = [xfGeo(new THREE.CylinderGeometry(0.15, 0.27, 2.4, 7), 0, 1.2, 0)];
  for (let b = 0; b < 3; b++) {
    const ba = (b / 3) * Math.PI * 2 + 0.3;
    trunkParts.push(
      xfGeo(
        new THREE.CylinderGeometry(0.08, 0.13, 1.45, 5),
        Math.cos(ba) * 0.42,
        2.55,
        Math.sin(ba) * 0.42,
        Math.sin(ba) * 0.52,
        0,
        -Math.cos(ba) * 0.52
      )
    );
  }
  const leafParts = [];
  const cardBase = new THREE.PlaneGeometry(2.35, 2.15);
  const clusters = [
    [0, 3.55, 0, 1.25],
    [-0.95, 3.05, 0.45, 1.05],
    [0.92, 3.10, -0.42, 1.05],
    [0.35, 3.15, 0.92, 1.02],
    [-0.40, 3.18, -0.88, 1.00],
    [0.05, 4.25, 0.08, 1.08],
  ];
  for (const [cx, cy, cz, cs] of clusters) {
    leafParts.push(xfGeo(cardBase, cx, cy, cz, 0, rand() * Math.PI, 0, cs));
    leafParts.push(xfGeo(cardBase, cx, cy, cz, 0, rand() * Math.PI + Math.PI / 2, 0, cs));
    leafParts.push(xfGeo(cardBase, cx, cy, cz, 0.85, 0, rand() * Math.PI, cs));
  }
  _tropProtos = {
    trunkGeo: mergeGeometries(trunkParts, false),
    canopyGeo: mergeGeometries(leafParts, false),
  };
  return _tropProtos;
}

let _palmProtos = null;
function getPalmTreeProtos() {
  if (_palmProtos) return _palmProtos;
  const trunkGeo = xfGeo(new THREE.CylinderGeometry(0.13, 0.23, 5.0, 7), 0, 2.5, 0);
  const frondBase = new THREE.PlaneGeometry(0.95, 2.85, 1, 4);
  const pos = frondBase.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vy = pos.getY(i) / 2.85 + 0.5;
    pos.setZ(i, -Math.pow(vy, 2.1) * 0.72);
  }
  frondBase.computeVertexNormals();

  const frondParts = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const pitch = i < 5 ? 0.85 : 1.18;
    const g = frondBase.clone();
    const e = new THREE.Euler(pitch, -a + Math.PI / 2, 0, 'YXZ');
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(Math.cos(a) * 0.85, 4.88, Math.sin(a) * 0.85),
      new THREE.Quaternion().setFromEuler(e),
      new THREE.Vector3(1, 1, 1)
    );
    g.applyMatrix4(m);
    frondParts.push(g);
  }
  _palmProtos = {
    trunkGeo,
    crownGeo: mergeGeometries(frondParts, false),
  };
  return _palmProtos;
}

/**
 * Single 2-mesh Tropical Tree (for individual hero trees like SDD entrance).
 */
export function buildOrganicTropicalTree(x, y, z, scale = 1.0, seed = 1) {
  const protos = getTropicalTreeProtos();
  const grp = new THREE.Group();
  const trunk = new THREE.Mesh(protos.trunkGeo, sharedBarkMat);
  trunk.castShadow = true;
  const canopy = new THREE.Mesh(protos.canopyGeo, getOrganicLeafMaterial());
  canopy.castShadow = true;
  grp.add(trunk, canopy);
  grp.position.set(x, y, z);
  grp.scale.setScalar(scale);
  grp.rotation.y = (seed * 1.7) % (Math.PI * 2);
  return grp;
}

/**
 * Batch-renders ANY number of organic tropical shade trees in ONLY 2 GPU DRAW CALLS!
 */
export function buildGlobalInstancedTropicalTrees(parent, items) {
  if (!items.length) return;
  const protos = getTropicalTreeProtos();
  const transforms = items.map((it, i) => ({
    x: it.x,
    y: it.y ?? 0.14,
    z: it.z,
    ry: (i * 2.17) % (Math.PI * 2),
    sx: it.scale ?? 1,
    sy: it.scale ?? 1,
    sz: it.scale ?? 1,
  }));
  const trunks = buildInstancedMeshes(protos.trunkGeo, sharedBarkMat, transforms, { castShadow: true });
  const canopies = buildInstancedMeshes(protos.canopyGeo, getOrganicLeafMaterial(), transforms, { castShadow: true, receiveShadow: false });
  if (trunks) parent.add(trunks);
  if (canopies) parent.add(canopies);
}

/**
 * Batch-renders ANY number of feathered royal palm trees in ONLY 2 GPU DRAW CALLS!
 */
export function buildGlobalInstancedPalmTrees(parent, items) {
  if (!items.length) return;
  const protos = getPalmTreeProtos();
  const transforms = items.map((it, i) => ({
    x: it.x,
    y: it.y ?? 0.14,
    z: it.z,
    ry: (i * 1.83) % (Math.PI * 2),
    sx: it.scale ?? 1,
    sy: it.scale ?? 1,
    sz: it.scale ?? 1,
  }));
  const trunks = buildInstancedMeshes(protos.trunkGeo, sharedBarkMat, transforms, { castShadow: true });
  const crowns = buildInstancedMeshes(protos.crownGeo, getPalmFrondMaterial(), transforms, { castShadow: true, receiveShadow: false });
  if (trunks) parent.add(trunks);
  if (crowns) parent.add(crowns);
}

export function buildRoadsideStreetClutter({
  parent,
  x0,
  x1,
  centerZFn,
  curbLat = 9.8,
  leftGaps = [],
  withMedianHedge = false,
}) {
  const sc = document.createElement('canvas'); sc.width = 128; sc.height = 128;
  const sg = sc.getContext('2d');
  sg.clearRect(0, 0, 128, 128);
  sg.fillStyle = '#d32323';
  sg.beginPath(); sg.arc(64, 64, 58, 0, Math.PI * 2); sg.fill();
  sg.fillStyle = '#144fa3';
  sg.beginPath(); sg.arc(64, 64, 44, 0, Math.PI * 2); sg.fill();
  sg.strokeStyle = '#d32323'; sg.lineWidth = 13;
  sg.beginPath(); sg.moveTo(28, 28); sg.lineTo(100, 100); sg.stroke();
  const dishubTex = new THREE.CanvasTexture(sc); dishubTex.colorSpace = THREE.SRGBColorSpace;

  const poleTransforms = [];
  const signTransforms = [];
  const plnBoxTransforms = [];
  const hedgeTransforms = [];

  const inLeftGap = (x) => leftGaps.some(([g0, g1]) => x >= g0 - 2 && x <= g1 + 2);

  for (let x = x0 + 28; x <= x1 - 28; x += 52) {
    const zc = centerZFn(x);
    const dz = centerZFn(x + 0.5) - centerZFn(x - 0.5);
    const yaw = -Math.atan2(dz, 1.0);
    const invL = 1.0 / Math.hypot(1.0, dz);
    const nx = -dz * invL, nz = 1.0 * invL;

    for (const side of [-1, 1]) {
      if (side < 0 && inLeftGap(x)) continue;
      const lat = side * (curbLat + 0.65);
      poleTransforms.push({ x: x + nx * lat, y: 1.35, z: zc + nz * lat });
      signTransforms.push({
        x: x + nx * lat,
        y: 2.65,
        z: zc + nz * lat,
        ry: side < 0 ? yaw + Math.PI / 2 : yaw - Math.PI / 2,
      });
    }

    if (!inLeftGap(x + 20)) {
      const zc2 = centerZFn(x + 20);
      const dz2 = centerZFn(x + 20.5) - centerZFn(x + 19.5);
      const invL2 = 1.0 / Math.hypot(1.0, dz2);
      const plnLat = -(curbLat + 3.1);
      plnBoxTransforms.push({
        x: x + 20 + (-dz2 * invL2) * plnLat,
        y: 0.78,
        z: zc2 + (1.0 * invL2) * plnLat,
        ry: -Math.atan2(dz2, 1.0),
      });
    }
  }

  if (withMedianHedge) {
    for (let x = x0 + 10; x <= x1 - 10; x += 4.2) {
      if (Math.abs(x - -36) < 16 || Math.abs(x - 160) < 16) continue;
      const zc = centerZFn(x);
      const dz = centerZFn(x + 0.5) - centerZFn(x - 0.5);
      hedgeTransforms.push({ x, y: 0.52, z: zc, ry: -Math.atan2(dz, 1.0) });
    }
  }

  const poleMat = new THREE.MeshStandardMaterial({ color: 0x6b727c, metalness: 0.6, roughness: 0.4 });
  const poles = buildInstancedMeshes(new THREE.CylinderGeometry(0.04, 0.04, 2.7, 6), poleMat, poleTransforms);
  const signs = buildInstancedMeshes(
    new THREE.PlaneGeometry(0.68, 0.68),
    new THREE.MeshBasicMaterial({ map: dishubTex, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide }),
    signTransforms,
    { receiveShadow: false }
  );
  const plnBoxes = buildInstancedMeshes(
    new THREE.BoxGeometry(0.95, 1.35, 0.58),
    new THREE.MeshStandardMaterial({ color: 0x7c828a, roughness: 0.65, metalness: 0.3 }),
    plnBoxTransforms
  );
  if (poles) parent.add(poles);
  if (signs) parent.add(signs);
  if (plnBoxes) parent.add(plnBoxes);

  if (hedgeTransforms.length) {
    const hedges = buildInstancedMeshes(
      new THREE.BoxGeometry(4.3, 0.55, 0.92),
      new THREE.MeshStandardMaterial({ color: 0x2d6924, roughness: 0.92 }),
      hedgeTransforms
    );
    if (hedges) parent.add(hedges);
  }
}
