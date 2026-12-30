import * as THREE from 'three';
import { buildInstancedMeshes } from '../engine/lodSystem.js';

/**
 * Curved Road Ribbon & Corridor Engine:
 * Builds smooth multi-segment curved PBR roads, curved green bike lanes,
 * curved kanstin hitam-putih medians/curbs, and fast corridor boundary checks
 * from a differentiable centerline curve z = centerZ(x).
 */
export function buildCurvedRibbonGeometry(x0, x1, segs, centerZFn, latOffset, width, tileLengthM = null, yOffset = 0, uTiles = 1) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  const halfW = width * 0.5;
  const vDiv = tileLengthM || Math.max(1, width);
  let arcLen = 0;
  let prevX = x0, prevZ = centerZFn(x0);

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const x = x0 + (x1 - x0) * t;
    const zc = centerZFn(x);
    if (i > 0) arcLen += Math.hypot(x - prevX, zc - prevZ);
    prevX = x; prevZ = zc;

    const eps = 0.5;
    const dz = (centerZFn(x + eps) - centerZFn(x - eps)) / (2 * eps);
    const invL = 1.0 / Math.hypot(1.0, dz);
    const nx = -dz * invL;
    const nz = 1.0 * invL;

    const l0 = latOffset - halfW;
    const l1 = latOffset + halfW;

    positions.push(x + nx * l0, yOffset, zc + nz * l0);
    positions.push(x + nx * l1, yOffset, zc + nz * l1);
    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(0, arcLen / vDiv, uTiles, arcLen / vDiv);

    if (i < segs) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function splitIntervals(x0, x1, gaps = []) {
  const sorted = [...gaps].sort((a, b) => a[0] - b[0]);
  const spans = [];
  let cur = x0;
  for (const [g0, g1] of sorted) {
    if (g0 > cur + 1.0) spans.push([cur, Math.min(x1, g0)]);
    cur = Math.max(cur, g1);
  }
  if (cur < x1 - 1.0) spans.push([cur, x1]);
  return spans;
}

/**
 * Builds a curved XY-plane ribbon geometry (normal = +Z) specifically formatted for
 * Three.js Reflector (which rotates -PI/2 around X) so wet reflections stay 100% locked
 * inside the curved asphalt roadway and NEVER spill onto sidewalks!
 */
export function buildCurvedReflectorXYGeometry(x0, x1, segs, centerZFn, width) {
  const geo = buildCurvedRibbonGeometry(x0, x1, segs, centerZFn, 0, width, width, 0, 1);
  // Rotate +PI/2 around X so when Reflector applies rotation.x = -PI/2, it lands flat in XZ with +Z local normal!
  geo.rotateX(Math.PI / 2);
  return geo;
}

/**
 * Builds the complete Urban Roadside Cross-Section on both sides of a curved Indonesian arterial,
 * cleanly SPLITTING around driveway openings (`leftGaps` / `rightGaps`) so sidewalks and concrete
 * aprons NEVER block entrances or bury target parking boxes (SPBU, Gerbang SDD, Mall @ Alsut)!
 */
export function buildUrbanSidewalkAndForecourts({
  parent,
  x0,
  x1,
  segs = 160,
  centerZFn,
  curbLat = 9.8,
  leftGaps = [],
  rightGaps = [],
  pbr,
}) {
  const swMat = new THREE.MeshStandardMaterial({
    map: pbr?.sidewalkMap || null,
    normalMap: pbr?.sidewalkNormal || null,
    roughness: 0.86,
  });
  const apronMat = new THREE.MeshStandardMaterial({
    map: pbr?.concreteMap ? pbr.concreteMap.clone() : null,
    normalMap: pbr?.concreteNormal ? pbr.concreteNormal.clone() : null,
    color: 0xb0aba2,
    roughness: 0.92,
  });
  if (apronMat.map) { apronMat.map.repeat.set(1, 1); apronMat.map.needsUpdate = true; }
  if (apronMat.normalMap) { apronMat.normalMap.repeat.set(1, 1); apronMat.normalMap.needsUpdate = true; }

  const totalLen = Math.max(1, x1 - x0);
  for (const side of [-1, 1]) {
    const gaps = side < 0 ? leftGaps : rightGaps;
    const spans = splitIntervals(x0, x1, gaps);
    for (const [s0, s1] of spans) {
      const subSegs = Math.max(4, Math.round((segs * (s1 - s0)) / totalLen));
      const swGeo = buildCurvedRibbonGeometry(s0, s1, subSegs, centerZFn, side * (curbLat + 2.0), 3.4, 3.4, 0.14, 1);
      const swMesh = new THREE.Mesh(swGeo, swMat);
      swMesh.receiveShadow = true;
      swMesh.layers.enable(3);
      parent.add(swMesh);

      const apGeo = buildCurvedRibbonGeometry(s0, s1, subSegs, centerZFn, side * (curbLat + 11.0), 15.0, 7.5, 0.04, 2);
      const apMesh = new THREE.Mesh(apGeo, apronMat);
      apMesh.receiveShadow = true;
      apMesh.layers.enable(3);
      parent.add(apMesh);
    }
  }

  // 3. Instanced Cast-Iron Curb Storm-Drain Grates + Painted Directional Lane Arrows
  const grateTransforms = [];
  const arrowTransforms = [];
  for (let x = x0 + 18; x <= x1 - 18; x += 36) {
    const zc = centerZFn(x);
    const dz = centerZFn(x + 0.5) - centerZFn(x - 0.5);
    const yaw = -Math.atan2(dz, 1.0);
    const invL = 1.0 / Math.hypot(1.0, dz);
    const nx = -dz * invL, nz = 1.0 * invL;

    for (const side of [-1, 1]) {
      const lat = side * (curbLat - 0.55);
      grateTransforms.push({ x: x + nx * lat, y: 0.019, z: zc + nz * lat, rx: -Math.PI / 2, rz: yaw });
    }
    // Forward lane directional arrows on asphalt
    for (const lat of [-2.4, -5.4, 2.4, 5.4]) {
      arrowTransforms.push({
        x: x + 12 + nx * lat,
        y: 0.019,
        z: zc + nz * lat,
        rx: -Math.PI / 2,
        rz: lat < 0 ? yaw : yaw + Math.PI,
      });
    }
  }

  const grateMat = new THREE.MeshStandardMaterial({ color: 0x1e2126, roughness: 0.65, metalness: 0.6 });
  const grates = buildInstancedMeshes(new THREE.PlaneGeometry(0.95, 0.52), grateMat, grateTransforms);
  if (grates) { grates.layers.enable(3); parent.add(grates); }

  // Crisp painted white directional arrow texture
  const ac = document.createElement('canvas'); ac.width = 128; ac.height = 64;
  const ag = ac.getContext('2d');
  ag.fillStyle = 'rgba(238,242,246,0.72)';
  ag.fillRect(10, 25, 68, 14);
  ag.beginPath(); ag.moveTo(74, 8); ag.lineTo(118, 32); ag.lineTo(74, 56); ag.closePath(); ag.fill();
  const arrowTex = new THREE.CanvasTexture(ac); arrowTex.colorSpace = THREE.SRGBColorSpace;
  const arrows = buildInstancedMeshes(
    new THREE.PlaneGeometry(3.4, 1.4),
    new THREE.MeshBasicMaterial({ map: arrowTex, transparent: true, depthWrite: false }),
    arrowTransforms,
    { receiveShadow: false }
  );
  if (arrows) { arrows.layers.enable(3); parent.add(arrows); }
}

/**
 * Places instanced 3D curb blocks (kanstin hitam-putih) smoothly following z = centerZ(x),
 * automatically skipping any [gapStart, gapEnd] U-turn or driveway openings!
 */
export function buildCurvedInstancedCurb({
  x0,
  x1,
  centerZFn,
  latOffset,
  blockLen = 2.4,
  curbWidth = 0.85,
  curbHeight = 0.30,
  gaps = [],
  material,
}) {
  const transforms = [];
  for (let x = x0 + blockLen * 0.5; x <= x1 - blockLen * 0.5; x += blockLen) {
    let inGap = false;
    for (const [g0, g1] of gaps) {
      if (x >= g0 && x <= g1) { inGap = true; break; }
    }
    if (inGap) continue;

    const zc = centerZFn(x);
    const dz = (centerZFn(x + 0.5) - centerZFn(x - 0.5));
    const yaw = -Math.atan2(dz, 1.0);
    const invL = 1.0 / Math.hypot(1.0, dz);
    const nx = -dz * invL;
    const nz = 1.0 * invL;

    transforms.push({
      x: x + nx * latOffset,
      y: curbHeight * 0.5,
      z: zc + nz * latOffset,
      ry: yaw,
    });
  }

  return buildInstancedMeshes(
    new THREE.BoxGeometry(blockLen * 1.02, curbHeight, curbWidth),
    material,
    transforms,
    { castShadow: true, receiveShadow: true }
  );
}

/**
 * Places instanced dashed lane markings along z = centerZ(x) + latOffset.
 */
export function buildCurvedInstancedDashes({
  x0,
  x1,
  centerZFn,
  latOffsets = [],
  spacing = 9.5,
  dashLen = 3.8,
  dashWidth = 0.16,
  color = 0xf2f5f8,
}) {
  const transforms = [];
  for (let x = x0 + 4; x <= x1 - 4; x += spacing) {
    const zc = centerZFn(x);
    const dz = (centerZFn(x + 0.5) - centerZFn(x - 0.5));
    const yaw = -Math.atan2(dz, 1.0);
    const invL = 1.0 / Math.hypot(1.0, dz);
    const nx = -dz * invL;
    const nz = 1.0 * invL;

    for (const lat of latOffsets) {
      transforms.push({
        x: x + nx * lat,
        y: 0.018,
        z: zc + nz * lat,
        rx: -Math.PI / 2,
        rz: yaw,
      });
    }
  }
  return buildInstancedMeshes(
    new THREE.PlaneGeometry(dashLen, dashWidth),
    new THREE.MeshBasicMaterial({ color }),
    transforms,
    { receiveShadow: false }
  );
}

/**
 * Builds an Indonesian 3D Steel Pedestrian Overpass Bridge (JPO — Jembatan Penyeberangan Orang)
 * spanning across the roadway at (x, centerZ(x)).
 */
export function buildIndonesianJPO(x, centerZ, spanWidth = 22) {
  const grp = new THREE.Group();
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x1e6b52, roughness: 0.45, metalness: 0.55 });
  const deckMat = new THREE.MeshStandardMaterial({ color: 0x8d939c, roughness: 0.85 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xd9e2ec, roughness: 0.4, metalness: 0.3 });

  // Main walkway deck at clear height 5.3m
  const deck = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.35, spanWidth), deckMat);
  deck.position.set(0, 5.35, 0);
  deck.castShadow = true;

  // Translucent curved canopy roof
  const roof = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.18, spanWidth + 0.4), roofMat);
  roof.position.set(0, 7.65, 0);
  roof.castShadow = true;

  // Side safety truss railings
  const railL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.35, spanWidth), steelMat);
  railL.position.set(-1.5, 6.1, 0);
  const railR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.35, spanWidth), steelMat);
  railR.position.set(1.5, 6.1, 0);

  // Support columns & stairs on both sidewalks
  for (const side of [-1, 1]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 5.4, 10), steelMat);
    col.position.set(0, 2.7, side * (spanWidth * 0.5 - 0.6));
    col.castShadow = true;
    const stair = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.28, 1.4), steelMat);
    stair.position.set(-3.4, 2.7, side * (spanWidth * 0.5 + 0.7));
    stair.rotation.z = 0.62;
    stair.castShadow = true;
    grp.add(col, stair);
  }

  grp.add(deck, roof, railL, railR);
  grp.position.set(x, 0, centerZ);
  return grp;
}

/**
 * Builds a massive concrete Tollway Overpass Bridge (e.g. Tol Jakarta-Tangerang / Kunciran)
 * crossing overhead with concrete piers, box girders, and highway barriers.
 */
export function buildTollOverpassBridge(x, centerZ, clearSpan = 26) {
  const grp = new THREE.Group();
  const concMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.88 });
  const darkConc = new THREE.MeshStandardMaterial({ color: 0x70757b, roughness: 0.92 });

  const deck = new THREE.Mesh(new THREE.BoxGeometry(18.5, 1.45, clearSpan + 28), concMat);
  deck.position.set(0, 6.8, 0);
  deck.castShadow = true;
  deck.receiveShadow = true;

  const parapetL = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.1, clearSpan + 28), darkConc);
  parapetL.position.set(-9.0, 7.9, 0);
  const parapetR = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.1, clearSpan + 28), darkConc);
  parapetR.position.set(9.0, 7.9, 0);

  for (const side of [-1, 1]) {
    for (const px of [-5.5, 5.5]) {
      const pier = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, 6.2, 12), darkConc);
      pier.position.set(px, 3.1, side * (clearSpan * 0.5 + 2.5));
      pier.castShadow = true;
      grp.add(pier);
    }
  }
  grp.add(deck, parapetL, parapetR);
  grp.position.set(x, 0, centerZ);
  return grp;
}

