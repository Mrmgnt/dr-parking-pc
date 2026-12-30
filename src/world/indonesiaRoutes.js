import * as THREE from 'three';
import {
  createWheelStopper,
  createContactShadow,
  registerDynamicEmissive,
} from '../engine/visualUpgrade.js';
import { createPhotoReliefFacade } from '../engine/depthReliefMaterial.js';
import {
  createChunkStreamer,
  buildInstancedUtilityPolesAndCables,
} from '../engine/lodSystem.js';
import {
  buildCurvedRibbonGeometry,
  buildCurvedReflectorXYGeometry,
  buildCurvedInstancedCurb,
  buildCurvedInstancedDashes,
  buildUrbanSidewalkAndForecourts,
  buildIndonesianJPO,
} from './roadRibbon.js';
import {
  buildLayeredIndonesianRukoRow,
  buildIndonesianResidentialHouse,
  buildGlobalInstancedParkedScooters,
  buildDistantUrbanSkyline,
} from './indonesianArchitecture.js';
import {
  buildOrganicTropicalTree,
  buildGlobalInstancedTropicalTrees,
  buildGlobalInstancedPalmTrees,
  buildRoadsideStreetClutter,
} from './streetScenery.js';
import {
  buildIndonesianVehicle,
  pickIndonesianType,
  updateVehicleLOD,
  preloadFleetGlbs,
} from '../vehicles/indonesiaFleet.js';
import { createIdmTrafficSimulation } from '../physics/idmTraffic.js';

export function dewiCenterZ(x) {
  const t = Math.max(0, Math.min(1, (305 - x) / 670));
  const env = t * t * (3 - 2 * t);
  return env * (14.5 * Math.sin(2.05 * Math.PI * t) + 16.0 * t);
}
export function dewiSlope(x) {
  return dewiCenterZ(x + 0.5) - dewiCenterZ(x - 0.5);
}

/**
 * Projects world point (px, pz) perpendicularly onto curved centerline z = centerZFn(x)
 * via 2 Newton steps, returning { sX, perp } where `perp` is the true signed perpendicular
 * distance (negative = left/-Z side, positive = right/+Z side).
 * Eliminates invisible wall drift on tight curves!
 */
export function signedPerpDistance(px, pz, centerZFn, slopeFn) {
  let x = px;
  for (let k = 0; k < 2; k++) {
    const zc = centerZFn(x);
    const s = slopeFn(x);
    const f = (x - px) + (zc - pz) * s;
    const df = 1 + s * s;
    x -= f / df;
  }
  const zc = centerZFn(x);
  const s = slopeFn(x);
  const invL = 1.0 / Math.hypot(1.0, s);
  const nx = -s * invL;
  const nz = 1.0 * invL;
  return { sX: x, perp: (px - x) * nx + (pz - zc) * nz };
}

function enableMirrorLayer(obj) {
  if (!obj) return obj;
  obj.traverse((o) => {
    if (o.isMesh) o.layers.enable(3);
  });
  return obj;
}

function buildParkingEntryChevrons(xCenter, zEdge, labelText) {
  const g = new THREE.Group();
  const c = document.createElement('canvas');
  c.width = 512; c.height = 192;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 192);
  ctx.fillStyle = 'rgba(47, 224, 92, 0.88)';
  ctx.fillRect(14, 16, 484, 18);
  ctx.fillRect(14, 158, 484, 18);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 54px Arial';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(labelText, 256, 98);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(11.5, 4.2),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })
  );
  m.rotation.x = -Math.PI / 2;
  m.position.set(xCenter, 0.022, zEdge);
  m.layers.enable(3);
  g.add(m);
  return g;
}

export function tangcityCenterZ(x) {
  const t = Math.max(0, Math.min(1, (325 - x) / 735));
  const env = t * t * (3 - 2 * t);
  return env * (14.5 * Math.sin(2.7 * Math.PI * t) - 11.0 * t);
}
export function tangcitySlope(x) {
  return tangcityCenterZ(x + 0.5) - tangcityCenterZ(x - 0.5);
}

function curvePoint(x, latOffset, centerZFn) {
  const zc = centerZFn(x);
  const dz = centerZFn(x + 0.5) - centerZFn(x - 0.5);
  const roadYaw = -Math.atan2(dz, 1.0);
  const invL = 1.0 / Math.hypot(1.0, dz);
  const nx = -dz * invL;
  const nz = 1.0 * invL;
  return { x: x + nx * latOffset, z: zc + nz * latOffset, roadYaw, nx, nz };
}

function placeOnCurve(obj, x, latOffset, centerZFn, faceRoad = true) {
  const p = curvePoint(x, latOffset, centerZFn);
  obj.position.set(p.x, obj.position.y || 0, p.z);
  obj.rotation.y = faceRoad ? (latOffset < 0 ? p.roadYaw : p.roadYaw + Math.PI) : p.roadYaw;
  return obj;
}

/**
 * Walks along x0..x1 and emits x coordinates whose true offset-curve points at `latOffset`
 * are separated by at least `minWorldSpacing` meters — completely eliminating building
 * overlap on tight inner curves!
 */
function sampleCurvatureSafeXs(x0, x1, latOffset, centerZFn, minWorldSpacing, skipZones = []) {
  const out = [];
  let lastPt = null;
  for (let x = x0; x <= x1; x += 1.0) {
    if (skipZones.some(([s0, s1]) => x >= s0 && x <= s1)) continue;
    const pt = curvePoint(x, latOffset, centerZFn);
    if (!lastPt || Math.hypot(pt.x - lastPt.x, pt.z - lastPt.z) >= minWorldSpacing) {
      out.push(x);
      lastPt = pt;
    }
  }
  return out;
}

function makeSignTexture(lines, bg = '#0e5c3a', fg = '#ffffff', w = 512, h = 192) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = fg; g.lineWidth = 7; g.strokeRect(8, 8, w - 16, h - 16);
  g.fillStyle = fg;
  g.textAlign = 'left'; g.textBaseline = 'middle';
  const step = (h - 24) / lines.length;
  lines.forEach((line, i) => {
    g.font = i === 0 ? '900 30px Arial' : '700 23px Arial';
    g.fillText(line, 26, 16 + step * (i + 0.5), w - 52);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeRoadStencilTex(text) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 512, 128);
  g.fillStyle = 'rgba(236, 240, 245, 0.74)';
  g.font = '800 52px Arial';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Smooth flared Bellmouth Alley-to-Boulevard Transition Mesh (x: -222 .. -204 on Cipondoh -> KH Hasyim Ashari)
 * so the 9.6m concrete residential alley flares naturally into the 21.2m arterial boulevard with stop line!
 */
function buildBellmouthTransition(x0, x1, segs, centerZFn, wStart, wEnd, material) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const smooth = t * t * (3 - 2 * t);
    const halfW = (wStart + (wEnd - wStart) * smooth) * 0.5;
    const x = x0 + (x1 - x0) * t;
    const pL = curvePoint(x, -halfW, centerZFn);
    const pR = curvePoint(x, halfW, centerZFn);
    positions.push(pL.x, 0.009, pL.z, pR.x, 0.009, pR.z);
    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(0, t * 3, 2, t * 3);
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
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  return mesh;
}

function buildMallTangcityAtrium() {
  const grp = new THREE.Group();
  const travertine = new THREE.MeshStandardMaterial({ color: 0xdcd2c0, roughness: 0.72 });
  const atriumGlass = new THREE.MeshPhysicalMaterial({
    color: 0x223e54,
    roughness: 0.08,
    metalness: 0.45,
    clearcoat: 1.0,
    emissive: 0xffc978,
    emissiveIntensity: 0.18,
  });
  registerDynamicEmissive(atriumGlass, 1.1);
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0x2c323b, roughness: 0.35, metalness: 0.7 });

  const wingL = new THREE.Mesh(new THREE.BoxGeometry(18, 17, 14), travertine);
  wingL.position.set(-17, 8.5, -7); wingL.castShadow = true;
  const wingR = new THREE.Mesh(new THREE.BoxGeometry(18, 17, 14), travertine);
  wingR.position.set(17, 8.5, -7); wingR.castShadow = true;

  const atrium = new THREE.Mesh(new THREE.CylinderGeometry(10.5, 10.5, 18.5, 22), atriumGlass);
  atrium.position.set(0, 9.25, -5.5);
  atrium.scale.z = 0.55;
  atrium.castShadow = true;

  const canopy = new THREE.Mesh(new THREE.BoxGeometry(22, 0.45, 5.5), canopyMat);
  canopy.position.set(0, 4.8, 2.2); canopy.castShadow = true;
  for (const cx of [-8.5, 8.5]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 4.8, 8), canopyMat);
    col.position.set(cx, 2.4, 4.2);
    grp.add(col);
  }

  const sign = new THREE.Mesh(
    new THREE.BoxGeometry(22, 2.5, 0.32),
    new THREE.MeshStandardMaterial({
      map: makeSignTexture(['TANGCITY MALL', 'CIKOKOL · LOBBY & PARKIR UTAMA'], '#163c6e', '#ffdf9e', 512, 128),
      emissive: 0x1d4b8a,
      emissiveIntensity: 0.55,
    })
  );
  sign.position.set(0, 16.4, 0.4);
  const wing = glazedFront(18, 17, 4, 8, '#ab5137');
  wing.position.set(-17, 8.5, 0.04);
  const other = wing.clone();
  other.position.x = 17;
  const lobby = glazedFront(17, 14.8, 4, 9, '#285064', true);
  lobby.position.set(0, 7.4, 0.33);
  const entry = new THREE.Mesh(new THREE.PlaneGeometry(13, 1.2),
    new THREE.MeshStandardMaterial({ map: makeSignTexture(['P   TANGCITY MALL   |   LOBI'], '#193d50', '#ffedbc', 512, 68) }));
  entry.position.set(0, 5.14, 5);
  const fins = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 9.8, 0.55),
    new THREE.MeshStandardMaterial({ color: 0xc98446, roughness: 0.48 }), 24);
  for (let i = 0; i < fins.count; i++) {
    const side = i < 12 ? -1 : 1;
    fins.setMatrixAt(i, new THREE.Matrix4().makeTranslation(side * (6 + (i % 12) * 0.55), 10.4, 0.43));
  }
  grp.add(fins);
  const shade = createContactShadow(49, 10, 0.016);
  grp.add(wingL, wingR, atrium, canopy, sign, wing, other, lobby, entry, shade);
  return grp;
}

function buildPertaminaStation(pbr) {
  const grp = new THREE.Group();
  const redMat = new THREE.MeshStandardMaterial({
    color: 0xc41e24,
    roughness: 0.35,
    emissive: 0x991116,
    emissiveIntensity: 0.14,
  });
  registerDynamicEmissive(redMat, 0.85);
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf0f2f5, roughness: 0.55 });
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0xd5dae0, roughness: 0.6 });

  // Flush concrete forecourt at y=0.008 so driveway meets road seamlessly!
  const court = new THREE.Mesh(
    new THREE.PlaneGeometry(34, 22),
    new THREE.MeshStandardMaterial({
      map: pbr?.concreteMap || null,
      color: 0xaba69e,
      roughness: 0.88,
    })
  );
  court.rotation.x = -Math.PI / 2;
  court.position.set(0, 0.008, 2.0);
  court.receiveShadow = true;
  grp.add(court);

  const roofRed = new THREE.Mesh(new THREE.BoxGeometry(18, 0.75, 9.5), redMat);
  roofRed.position.set(0, 5.2, 0); roofRed.castShadow = true;
  const roofStripe = new THREE.Mesh(new THREE.BoxGeometry(18.1, 0.22, 9.6), whiteMat);
  roofStripe.position.set(0, 4.8, 0);
  grp.add(roofRed, roofStripe);

  for (const [px, pz] of [[-6, -3], [6, -3], [-6, 3], [6, 3]]) {
    const pil = new THREE.Mesh(new THREE.BoxGeometry(0.75, 4.8, 0.75), pillarMat);
    pil.position.set(px, 2.4, pz); pil.castShadow = true;
    const pump = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.75, 0.55), redMat);
    pump.position.set(px * 0.5, 0.9, pz);
    grp.add(pil, pump);
  }

  const totemTop = new THREE.Mesh(new THREE.BoxGeometry(2.0, 2.2, 0.55), whiteMat);
  totemTop.position.set(11.5, 6.4, 5.2);
  const totemBody = new THREE.Mesh(new THREE.BoxGeometry(2.0, 5.3, 0.55), redMat);
  totemBody.position.set(11.5, 2.65, 5.2);
  grp.add(totemTop, totemBody);

  const hedge = new THREE.Mesh(
    new THREE.BoxGeometry(14, 0.95, 1.2),
    new THREE.MeshStandardMaterial({ color: 0x2f5f23, roughness: 0.95 })
  );
  hedge.position.set(4.5, 0.48, 6.2);
  const umbrella = new THREE.Mesh(
    new THREE.ConeGeometry(1.35, 0.65, 10),
    new THREE.MeshStandardMaterial({ color: 0xd9262e, roughness: 0.7 })
  );
  umbrella.position.set(11.2, 2.15, 6.6);
  const cart = new THREE.Mesh(
    new THREE.BoxGeometry(1.4, 1.1, 0.75),
    new THREE.MeshStandardMaterial({ color: 0xe8ecf0, roughness: 0.7 })
  );
  cart.position.set(11.2, 0.55, 6.6);
  grp.add(hedge, umbrella, cart);

  const backdrop = createPhotoReliefFacade({
    url: './textures/refs/spbu_pertamina.jpg',
    width: 22, height: 7.5, depth: 6, relief: 0.5,
  });
  backdrop.position.set(0, 0, -5.8);
  grp.add(backdrop);
  return grp;
}

// One baked facade per building, including recessed frames and contact shading.
function glazedFront(width, height, floors, bays, trim, lobby = false) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d');
  const w = c.width / bays, h = c.height / floors;
  ctx.fillStyle = '#cbc9bf';
  ctx.fillRect(0, 0, 512, 256);
  for (let row = 0; row < floors; row++) {
    const y = row * h;
    const glass = ctx.createLinearGradient(0, y, 0, y + h);
    glass.addColorStop(0, '#142835');
    glass.addColorStop(0.38, '#7594a2');
    glass.addColorStop(0.7, '#374e57');
    glass.addColorStop(1, '#192c34');
    ctx.fillStyle = trim;
    ctx.fillRect(0, y, 512, h * 0.12);
    for (let i = 0; i < bays; i++) {
      ctx.fillStyle = '#223038';
      ctx.fillRect(i*w+2, y+h*0.22, w-4, h*0.71);
      ctx.fillStyle = glass;
      ctx.fillRect(i*w+4, y+h*0.22+2, w-8, h*0.71-4);
      ctx.fillStyle = (i+row*3)%7 === 0 ? '#f6ca8266' : '#16243144';
      ctx.fillRect(i*w+4, y+h*0.24, w/2-4, h*0.66);
      ctx.fillStyle = '#bcc6c7';
      ctx.fillRect(i*w+w/2, y+h*0.22, 1.5, h*0.71);
    }
  }
  if (lobby) {
    // Bake shop lighting, sliding doors and safety strips into the lowest floor.
    ctx.fillStyle = '#1e303a';
    ctx.fillRect(0, 186, 512, 70);
    const interior = ctx.createLinearGradient(0, 190, 0, 256);
    interior.addColorStop(0, '#334d53');
    interior.addColorStop(0.42, '#af9068');
    interior.addColorStop(0.8, '#4a4140');
    interior.addColorStop(1, '#99836e');
    for (let i = 0; i < 16; i++) {
      const x = i * 32;
      ctx.fillStyle = interior;
      ctx.fillRect(x + 1, 191, 29, 64);
      ctx.fillStyle = '#fff2c7';
      ctx.fillRect(x + 5, 197, 21, 2);
      ctx.fillStyle = '#d7ecf5a0';
      ctx.fillRect(x + 1, 228, 29, 2);
      ctx.fillRect(x + 1, 232, 29, 1);
      ctx.fillStyle = '#bac7c9';
      ctx.fillRect(x, 191, 1, 64);
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(width, height),
    new THREE.MeshStandardMaterial({ map, roughness: 0.48, emissiveMap: map, emissive: 0x343434 }));
}

function buildSddGateDestination(x, z, pbr) {
  const grp = new THREE.Group();
  const pavMat = new THREE.MeshStandardMaterial({
    map: pbr?.pavingMap || null,
    normalMap: pbr?.pavingNormal || null,
    normalScale: new THREE.Vector2(0.26, 0.26),
    color: pbr?.pavingMap ? 0xffffff : 0x6b6965,
    roughness: 0.86,
  });
  // Flush at y = 0.008 so core.js's target box lines (y=0.025) & green targetFill (y=0.03) render 100% visible!
  const driveway = new THREE.Mesh(new THREE.PlaneGeometry(34, 22), pavMat);
  driveway.rotation.x = -Math.PI / 2;
  driveway.position.set(0, 0.008, -3.5);
  driveway.receiveShadow = true;
  driveway.layers.enable(3);
  grp.add(driveway);

  const office = new THREE.Mesh(new THREE.BoxGeometry(29, 11.5, 9),
    new THREE.MeshStandardMaterial({ color: 0xaaa99f, roughness: 0.88 }));
  office.position.set(0, 5.75, -18.7);
  const windows = glazedFront(29, 11.5, 3, 12, '#32506b');
  windows.position.set(0, 5.75, -14.18);
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(14, 0.32, 3.8),
    new THREE.MeshStandardMaterial({ color: 0x485762 }));
  canopy.position.set(0, 3.65, -12.4);
  const nameplate = new THREE.Mesh(new THREE.PlaneGeometry(11, 1.05),
    new THREE.MeshStandardMaterial({ map: makeSignTexture(['PT SWADHARMA DUTA DATA'], '#193859', '#ffffff', 512, 64) }));
  nameplate.position.set(0, 4.12, -10.46);
  const fence = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 2.05, 0.09), canopy.material, 44);
  for (let i = 0; i < fence.count; i++) {
    const side = i < 22 ? -1 : 1;
    fence.setMatrixAt(i, new THREE.Matrix4().makeTranslation(side * 14.35, 1.03, -13.8 + (i % 22) * 0.56));
  }
  grp.add(fence);
  const shade = createContactShadow(35, 7, 0.016);
  shade.position.z = -14;
  grp.add(office, windows, canopy, nameplate, shade);

  const wallMat = new THREE.MeshStandardMaterial({ color: 0xe6e8ec, roughness: 0.82 });
  const postL = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.5, 1.1), wallMat);
  postL.position.set(-7.5, 1.25, 2.2); postL.castShadow = true;
  const postR = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.7, 2.2), wallMat);
  postR.position.set(7.8, 1.35, 1.8); postR.castShadow = true;
  const security = glazedFront(2.4, 2.2, 1, 2, '#305577');
  security.position.set(7.8, 1.55, 2.92);
  const side = security.clone();
  side.rotation.y = -Math.PI / 2;
  side.scale.x = 0.91;
  side.position.set(6.58, 1.55, 1.8);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.2, 3), canopy.material);
  roof.position.set(7.8, 2.8, 1.8);
  grp.add(postL, postR, security, side, roof);

  const sddTex = makeSignTexture(['← SDD', 'NO. 262'], '#0d5bb5', '#ffffff', 256, 112);
  const sddSign = new THREE.Mesh(
    new THREE.BoxGeometry(1.45, 0.62, 0.08),
    new THREE.MeshStandardMaterial({ map: sddTex, roughness: 0.4 })
  );
  sddSign.position.set(5.8, 1.05, 3.1);
  sddSign.rotation.y = -0.32;
  grp.add(sddSign);

  const booth = new THREE.Mesh(
    new THREE.BoxGeometry(0.95, 2.15, 0.95),
    new THREE.MeshStandardMaterial({ color: 0xb82e2a, roughness: 0.6 })
  );
  booth.position.set(9.8, 1.08, 2.4);
  const boothBase = new THREE.Mesh(
    new THREE.BoxGeometry(1.0, 0.65, 1.0),
    new THREE.MeshStandardMaterial({ color: 0x4b87b8, roughness: 0.6 })
  );
  boothBase.position.set(9.8, 0.33, 2.4);
  grp.add(booth, boothBase);

  const bollardMat = new THREE.MeshStandardMaterial({ color: 0xf2b705, roughness: 0.5 });
  for (const bx of [8.5, 9.6, 10.7]) {
    const bol = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.72, 8), bollardMat);
    bol.position.set(bx, 0.36, 3.35);
    grp.add(bol);
  }

  grp.add(buildOrganicTropicalTree(-8.4, 0, 3.1, 1.65, 262));
  grp.add(buildOrganicTropicalTree(8.2, 0, 3.2, 1.75, 263));
  grp.add(createWheelStopper(0, 0, -10.8, 0));

  grp.position.set(x, 0, z);
  return grp;
}

function buildWarungKelapaCipondoh() {
  const grp = new THREE.Group();
  const warung = createPhotoReliefFacade({
    url: './textures/refs/warung_kelapa.jpg',
    width: 11.5, height: 4.8, depth: 5.5, relief: 0.55, bodyColor: 0x8f9690,
  });
  grp.add(warung);

  const zincAwning = new THREE.Mesh(
    new THREE.BoxGeometry(11.8, 0.10, 2.2),
    new THREE.MeshStandardMaterial({ color: 0x7d848d, roughness: 0.5, metalness: 0.55 })
  );
  zincAwning.position.set(0, 3.15, 1.05);
  zincAwning.rotation.x = 0.22;
  grp.add(zincAwning);

  const cage = new THREE.Mesh(
    new THREE.BoxGeometry(2.1, 0.85, 0.95),
    new THREE.MeshStandardMaterial({ color: 0x3b9c4e, roughness: 0.55 })
  );
  cage.position.set(-3.2, 0.42, 0.95);
  const tins = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, 0.45, 0.36),
    new THREE.MeshStandardMaterial({ color: 0xc92828, roughness: 0.45 })
  );
  tins.position.set(-3.3, 0.98, 0.38);
  grp.add(cage, tins);
  return grp;
}

const startDewiX = -352;
const startDewiYaw = -Math.PI / 2 - Math.atan2(dewiSlope(startDewiX), 1.0);
const startTangcityX = -386;
const startTangcityYaw = -Math.PI / 2 - Math.atan2(tangcitySlope(startTangcityX), 1.0);

export const INDONESIA_ROUTE_MODES = {
  pgc_dewi: {
    label: 'PGC → DEWI SARTIKA',
    title: 'PGC Cililitan → Jl. Dewi Sartika (Berkelok) → PT Swadharma Duta Data',
    start: { x: startDewiX, z: dewiCenterZ(startDewiX) - 4.2, a: startDewiYaw },
    target: { x: 342, z: -17.2, w: 3.3, l: 5.7, a: 0, angleTol: 8, allowReverse: true },
    parked: [
      { x: 334.5, z: -17.2, a: 0 },
      { x: 338.2, z: -17.2, a: Math.PI },
      { x: 345.8, z: -17.2, a: 0 },
    ],
    rects: [],
    lines: [
      { x: 340.1, z: -17.2, len: 5.7, a: 0 },
      { x: 343.9, z: -17.2, len: 5.7, a: 0 },
    ],
    objective: 'Keluar PGC Cililitan & Skybridge TransJakarta, ikuti lengkungan Jl. Dewi Sartika (SPBU Pertamina, JPO, ruko Indomaret/Padang, RSUD Budhi Asih), lalu belok kiri masuk gerbang "← SDD" No. 262.',
  },

  cipondoh_tangcity: {
    label: 'CIPONDOH → TANGCITY',
    title: 'Cipondoh Makmur → KH Hasyim Ashari → Cikokol → Tangcity Mall',
    start: { x: startTangcityX, z: tangcityCenterZ(startTangcityX) - 2.0, a: startTangcityYaw },
    target: { x: 368, z: -17.5, w: 3.4, l: 5.8, a: 0, angleTol: 8, allowReverse: true },
    parked: [
      { x: 360.2, z: -17.5, a: 0 },
      { x: 364.0, z: -17.5, a: Math.PI },
      { x: 371.8, z: -17.5, a: 0 },
    ],
    rects: [],
    lines: [
      { x: 366.1, z: -17.5, len: 5.8, a: 0 },
      { x: 369.9, z: -17.5, len: 5.8, a: 0 },
    ],
    objective: 'Keluar gang Cipondoh Makmur, ikuti Jl. KH Hasyim Ashari menuju Cikokol, lalu masuk parkir Tangcity Mall.',
  },
};

export function buildPgcDewiSartika(pbr, managers = {}) {
  preloadFleetGlbs();
  const grp = new THREE.Group();
  grp.visible = false;
  const streamer = createChunkStreamer(140, 480, 180);

  const DEWI_LEFT_DRIVEWAYS = [
    [-184, -146], // SPBU Pertamina wide entrance/exit
    [325, 359],   // PT Swadharma Duta Data ("<- SDD" No. 262) gate & herringbone courtyard!
  ];

  const grassMat = new THREE.MeshStandardMaterial({
    map: pbr?.grassMap ? pbr.grassMap.clone() : null,
    normalMap: pbr?.grassNormal || null,
    roughness: 0.96,
  });
  if (grassMat.map) { grassMat.map.repeat.set(60, 26); grassMat.map.needsUpdate = true; }
  const bigGround = new THREE.Mesh(new THREE.PlaneGeometry(1040, 300), grassMat);
  bigGround.rotation.x = -Math.PI / 2;
  bigGround.position.set(15, -0.04, 8);
  bigGround.receiveShadow = true;
  bigGround.layers.enable(3);
  grp.add(bigGround);

  // Distant Urban Skyline Backdrop (1 single merged mesh sealing outer horizon!)
  buildDistantUrbanSkyline(grp, -370, 405, dewiCenterZ);

  // Curved Gutter-AO PBR Asphalt Road
  const aspMat = new THREE.MeshStandardMaterial({
    map: pbr?.corridorRoadMap || pbr?.asphaltMap || null,
    normalMap: pbr?.corridorRoadNormal || pbr?.asphaltNormal || null,
    normalScale: new THREE.Vector2(0.2, 0.2),
    roughnessMap: pbr?.corridorRoadRough || pbr?.asphaltRough || null,
    roughness: 0.85,
  });
  const roadMesh = new THREE.Mesh(
    buildCurvedRibbonGeometry(-375, 410, 185, dewiCenterZ, 0, 19.4, 8.0, 0.005, 1),
    aspMat
  );
  roadMesh.receiveShadow = true;
  roadMesh.layers.enable(3); // Visible in ultra-fast Dedicated Mirror Layer 3!
  grp.add(roadMesh);

  // Split Urban Tactile Sidewalks + Forecourts (cleanly open at SPBU & SDD Gate!)
  buildUrbanSidewalkAndForecourts({
    parent: grp,
    x0: -372,
    x1: 405,
    segs: 180,
    centerZFn: dewiCenterZ,
    curbLat: 9.8,
    leftGaps: DEWI_LEFT_DRIVEWAYS,
    pbr,
  });

  if (pbr?.bikeLaneMap) {
    const bikeMat = new THREE.MeshStandardMaterial({
      map: pbr.bikeLaneMap,
      normalMap: pbr.corridorRoadNormal || pbr.asphaltNormal,
      roughness: 0.82,
    });
    const bikeL = new THREE.Mesh(buildCurvedRibbonGeometry(-372, 405, 180, dewiCenterZ, -7.9, 2.2, 6.0, 0.014, 1), bikeMat);
    bikeL.receiveShadow = true; bikeL.layers.enable(3);
    const bikeR = new THREE.Mesh(buildCurvedRibbonGeometry(-372, 405, 180, dewiCenterZ, 7.9, 2.2, 6.0, 0.014, 1), bikeMat);
    bikeR.receiveShadow = true; bikeR.layers.enable(3);
    grp.add(bikeL, bikeR);
  }

  const dashes = buildCurvedInstancedDashes({
    x0: -368, x1: 402, centerZFn: dewiCenterZ, latOffsets: [-3.9, 3.9],
  });
  if (dashes) { dashes.layers.enable(3); grp.add(dashes); }

  const kanstinMat = new THREE.MeshStandardMaterial({
    map: pbr?.kanstinMap || null,
    normalMap: pbr?.kanstinNormal || null,
    roughness: 0.82,
  });
  const medianCurb = buildCurvedInstancedCurb({
    x0: -368, x1: 402, centerZFn: dewiCenterZ, latOffset: 0,
    curbWidth: 0.78, gaps: [[-134, -112], [122, 144]], material: kanstinMat,
  });
  const leftCurb = buildCurvedInstancedCurb({
    x0: -368, x1: 402, centerZFn: dewiCenterZ, latOffset: -9.8,
    curbWidth: 1.15, gaps: DEWI_LEFT_DRIVEWAYS, material: kanstinMat,
  });
  const rightCurb = buildCurvedInstancedCurb({
    x0: -368, x1: 402, centerZFn: dewiCenterZ, latOffset: 9.8,
    curbWidth: 1.15, material: kanstinMat,
  });
  if (medianCurb) { medianCurb.layers.enable(3); grp.add(medianCurb); }
  if (leftCurb) { leftCurb.layers.enable(3); grp.add(leftCurb); }
  if (rightCurb) { rightCurb.layers.enable(3); grp.add(rightCurb); }

  // Curve-locked Utility Poles + Drooping Black Fiber Cables (NEVER cuts across curved road!)
  buildRoadsideStreetClutter({
    parent: grp, x0: -360, x1: 395, centerZFn: dewiCenterZ,
    curbLat: 9.8, leftGaps: DEWI_LEFT_DRIVEWAYS, withMedianHedge: false,
  });
  const poleXs = [];
  for (let px = -355; px <= 390; px += 30) poleXs.push(px);
  buildInstancedUtilityPolesAndCables(grp, poleXs, -12.9, dewiCenterZ, DEWI_LEFT_DRIVEWAYS);
  buildInstancedUtilityPolesAndCables(grp, poleXs, 12.9, dewiCenterZ, []);

  // Curved Ribbon Planar Reflector (100% locked inside curved asphalt, NEVER spills onto sidewalks!)
  if (managers.planar) {
    managers.planar.addReflectorPlane({
      customGeometry: buildCurvedReflectorXYGeometry(-340, 395, 140, dewiCenterZ, 18.2),
      x: 0, y: 0.017, z: 0,
      coverage: 0.42, opacity: 0.45, parent: grp, tag: 'pgc_dewi',
    });
  }

  const stencilMat = new THREE.MeshBasicMaterial({
    map: makeRoadStencilTex('Jl. Dewi Sartika'),
    transparent: true,
    depthWrite: false,
  });
  for (const sx of [-245, -20, 225]) {
    const p = curvePoint(sx, -4.2, dewiCenterZ);
    const st = new THREE.Mesh(new THREE.PlaneGeometry(14, 3.4), stencilMat);
    st.rotation.x = -Math.PI / 2;
    st.position.set(p.x, 0.020, p.z);
    st.rotation.z = p.roadYaw;
    grp.add(st);
  }

  // ---- LANDMARK 1: PGC Cililitan + TransJakarta Skybridge ----
  const pgc = enableMirrorLayer(createPhotoReliefFacade({
    url: './textures/landmarks/pgc_haltrans.jpg',
    width: 38, height: 16.5, depth: 12, relief: 0.68, bodyColor: 0x386b4e,
  }));
  placeOnCurve(pgc, -346, -17.2, dewiCenterZ);
  const tjSkybridge = enableMirrorLayer(buildIndonesianJPO(-324, dewiCenterZ(-324), 24));
  tjSkybridge.rotation.y = -Math.atan2(dewiSlope(-324), 1.0);
  streamer.getChunk(-340).add(pgc, tjSkybridge);

  // ---- LANDMARK 2: SPBU Pertamina + Green Dishub Highway Gantry ----
  const spbu = enableMirrorLayer(buildPertaminaStation(pbr));
  placeOnCurve(spbu, -165, -19.2, dewiCenterZ);
  streamer.getChunk(-165).add(spbu);

  const dishubBoard = new THREE.Mesh(
    new THREE.BoxGeometry(5.0, 2.3, 0.14),
    new THREE.MeshStandardMaterial({
      map: makeSignTexture(
        ['↑ Halim PerdanaKusuma · Pinang Ranti', '→ TMP Kalibata · Duren Tiga · Ps. Minggu'],
        '#0e6b45', '#ffffff', 512, 192
      ),
      roughness: 0.45,
    })
  );
  dishubBoard.position.y = 5.4;
  placeOnCurve(dishubBoard, -140, -7.8, dewiCenterZ, false);
  dishubBoard.rotation.y += Math.PI / 2;
  streamer.getChunk(-140).add(dishubBoard);

  // ---- LANDMARK 3: 3D JPO Dewi Sartika + Pelican Crossing ----
  const jpoDewi = enableMirrorLayer(buildIndonesianJPO(-55, dewiCenterZ(-55), 23.5));
  jpoDewi.rotation.y = -Math.atan2(dewiSlope(-55), 1.0);
  streamer.getChunk(-55).add(jpoDewi);

  // ---- LANDMARK 4: RSUD Budhi Asih 9-Story Tower + Green Angkot Shelter ----
  const rsud = enableMirrorLayer(createPhotoReliefFacade({
    url: './textures/refs/rsud_budhiasih.jpg',
    width: 38, height: 24, depth: 14, relief: 0.75, bodyColor: 0xc8d0d8,
  }));
  placeOnCurve(rsud, 94, -18.0, dewiCenterZ);
  const shelter = enableMirrorLayer(new THREE.Mesh(
    new THREE.BoxGeometry(11, 2.8, 2.2),
    new THREE.MeshStandardMaterial({ color: 0x246b45, roughness: 0.6 })
  ));
  shelter.position.y = 1.4;
  placeOnCurve(shelter, 94, -11.4, dewiCenterZ, false);
  streamer.getChunk(94).add(rsud, shelter);

  // ---- LANDMARK 5: Curvature-Safe 2-Bay Baked Ruko Streetwall + Global Instanced Parked Bikes! ----
  const parkedBikeTransforms = [];
  const leftSkip = [[-370, -320], [-194, -138], [68, 120], [318, 368]];
  const leftXs = sampleCurvatureSafeXs(-316, 392, -17.6, dewiCenterZ, 20.5, leftSkip);
  leftXs.forEach((rx, idx) => {
    const url = idx % 2 === 0 ? './textures/landmarks/ruko_kuliner_padang.jpg' : './textures/refs/ruko_dewisartika.jpg';
    const rL = enableMirrorLayer(buildLayeredIndonesianRukoRow({ url, width: 18.8, height: 10.6 + (idx % 2) * 1.3, seed: idx + 1 }));
    placeOnCurve(rL, rx, -17.6, dewiCenterZ);
    streamer.getChunk(rx).add(rL);

    for (let b = -1; b <= 1; b++) {
      const bp = curvePoint(rx + b * 2.2, -14.0, dewiCenterZ);
      parkedBikeTransforms.push({ x: bp.x, y: 0.05, z: bp.z, ry: bp.roadYaw + 0.25 });
    }
  });

  const rightXs = sampleCurvatureSafeXs(-345, 392, 17.6, dewiCenterZ, 20.5, []);
  rightXs.forEach((rx, idx) => {
    const url = idx % 2 === 0 ? './textures/refs/ruko_dewisartika.jpg' : './textures/landmarks/ruko_kuliner_padang.jpg';
    const rR = enableMirrorLayer(buildLayeredIndonesianRukoRow({ url, width: 18.8, height: 10.2 + (idx % 3) * 1.0, seed: idx + 30 }));
    placeOnCurve(rR, rx, 17.6, dewiCenterZ);
    streamer.getChunk(rx).add(rR);

    for (let b = -1; b <= 1; b++) {
      const bp = curvePoint(rx + b * 2.2, 14.0, dewiCenterZ);
      parkedBikeTransforms.push({ x: bp.x, y: 0.05, z: bp.z, ry: bp.roadYaw + Math.PI + 0.25 });
    }
  });
  buildGlobalInstancedParkedScooters(grp, parkedBikeTransforms);

  // Global Instanced Shade Trees (strictly along perpendicular normal nx,nz — only 2 draw calls total!)
  const treeItems = [];
  const pjuCones = [];
  for (let tx = -315; tx <= 315; tx += 26) {
    const pLampL = curvePoint(tx, -8.8, dewiCenterZ);
    const pLampR = curvePoint(tx + 13, 8.8, dewiCenterZ);
    pjuCones.push({ x: pLampL.x, y: 6.2, z: pLampL.z, radius: 3.3, height: 6.2 });
    pjuCones.push({ x: pLampR.x, y: 6.2, z: pLampR.z, radius: 3.3, height: 6.2 });

    const inSkipL = DEWI_LEFT_DRIVEWAYS.some(([g0, g1]) => tx >= g0 - 6 && tx <= g1 + 6) || Math.abs(tx - 94) < 22;
    if (!inSkipL) {
      const pTL = curvePoint(tx, -12.1, dewiCenterZ);
      treeItems.push({ x: pTL.x, y: 0.14, z: pTL.z, scale: 1.06 });
    }
    const pTR = curvePoint(tx + 13, 12.1, dewiCenterZ);
    treeItems.push({ x: pTR.x, y: 0.14, z: pTR.z, scale: 1.04 });
  }
  buildGlobalInstancedTropicalTrees(grp, treeItems);
  if (managers.volumetric) {
    const cones = managers.volumetric.createInstancedStreetCones(pjuCones, { color: 0xffe0a3, maxOpacity: 0.30 });
    if (cones) grp.add(cones);
  }

  // ---- LANDMARK 6: Gerbang PT Swadharma Duta Data No. 262 ("<- SDD" Finish at x = 342) ----
  const sddDest = enableMirrorLayer(buildSddGateDestination(342, -12.6, pbr));
  streamer.getChunk(342).add(sddDest, buildParkingEntryChevrons(342, -9.2, '↙ MASUK SDD 262'));
  streamer.attachAll(grp);

  // ---- Blender-Grade GLB + Clearcoat Smooth IDM Traffic ----
  const idmConfigs = [];
  const eastLanes = [-2.4, -5.2, -7.7];
  for (let i = 0; i < 22; i++) {
    const isBikeSlot = i % 3 === 2;
    const type = isBikeSlot
      ? ['grab_ojol', 'vario_red', 'scoopy_navy'][i % 3]
      : pickIndonesianType(i, false);
    const lat = type === 'angkot' ? -5.6 : eastLanes[i % 3];
    const x = -340 + i * 33;
    const mesh = buildIndonesianVehicle(type, i);
    grp.add(mesh);
    idmConfigs.push({ type, mesh, dir: 1, laneIdx: i % 3, latOffset: lat, x });
  }
  const westLanes = [2.4, 5.2, 7.7];
  for (let i = 0; i < 16; i++) {
    const type = pickIndonesianType(i + 3, true);
    const lat = westLanes[i % 3];
    const x = -340 + i * 44;
    const mesh = buildIndonesianVehicle(type, i + 10);
    grp.add(mesh);
    idmConfigs.push({ type, mesh, dir: -1, laneIdx: i % 3, latOffset: lat, x });
  }

  const idmSim = createIdmTrafficSimulation({
    minX: -368,
    maxX: 402,
    lanes: eastLanes,
    roadCenterZ: dewiCenterZ,
    roadSlope: dewiSlope,
    ngetemZones: [
      { x: 4, dir: 1, duration: 4.5 },
      { x: 94, dir: 1, duration: 5.2 },
      { x: -123, slowdown: true, radius: 22, maxV: 5.4 },
    ],
    vehicles: idmConfigs,
  });
  idmSim.step(0.016, null);

  return {
    group: grp,
    step(dt, playerState, camInfo, qualityTier = 0) {
      idmSim.step(dt, playerState);
      streamer.update(camInfo, qualityTier);
      for (const ag of idmSim.agents) {
        updateVehicleLOD(ag.mesh, camInfo, qualityTier, ag.v, dt);
      }
    },
    checkCorridorCollision(outline) {
      for (let i = 0; i < outline.length; i++) {
        const px = outline[i][0];
        const pz = outline[i][1];
        if (px < -370 || px > 404) return 'ujung jalan';
        const { sX, perp } = signedPerpDistance(px, pz, dewiCenterZ, dewiSlope);
        if (perp > 9.35) return 'trotoar seberang';
        const inUturn = (sX > -134 && sX < -112) || (sX > 122 && sX < 144);
        if (!inUturn && Math.abs(perp) < 0.36) return 'median kanstin';
        if (sX >= 325 && sX <= 359) {
          if (perp < -14.4 && Math.abs(px - 342) >= 14.25) return 'pagar kantor';
          if (perp < -22.2) return 'gedung PT Swadharma Duta Data';
        } else if (sX >= -184 && sX <= -146) {
          if (perp < -21.5) return 'area SPBU Pertamina';
        } else if (perp < -9.35) {
          return 'trotoar kiri';
        }
      }
      return null;
    },
    getVehicleBoxesNear(px, pz) {
      const out = [];
      for (const ag of idmSim.agents) {
        if (!ag.mesh) continue;
        const ax = ag.mesh.position.x;
        const az = ag.mesh.position.z;
        if (Math.abs(ax - px) > 9.5 || Math.abs(az - pz) > 7.0) continue;
        out.push({
          x: ax,
          z: az,
          hw: Math.max(0.28, ag.prof.halfW - 0.06),
          hd: Math.max(0.75, ag.prof.len * 0.5 - 0.06),
          a: ag.mesh.rotation.y,
          label: ag.prof.isScooter ? 'motor / ojol' : `kendaraan (${ag.type})`,
        });
      }
      return out;
    },
  };
}

export function buildCipondohTangcity(pbr, managers = {}) {
  preloadFleetGlbs();
  const grp = new THREE.Group();
  grp.visible = false;
  const streamer = createChunkStreamer(140, 480, 180);

  const TANGCITY_LEFT_DRIVEWAYS = [
    [348, 388], // Tangcity Mall Main Atrium Parking Driveway!
  ];

  const grassMat = new THREE.MeshStandardMaterial({
    map: pbr?.grassMap ? pbr.grassMap.clone() : null,
    normalMap: pbr?.grassNormal || null,
    roughness: 0.96,
  });
  if (grassMat.map) { grassMat.map.repeat.set(60, 26); grassMat.map.needsUpdate = true; }
  const bigGround = new THREE.Mesh(new THREE.PlaneGeometry(1060, 300), grassMat);
  bigGround.rotation.x = -Math.PI / 2;
  bigGround.position.set(10, -0.04, -5);
  bigGround.receiveShadow = true;
  bigGround.layers.enable(3);
  grp.add(bigGround);

  buildDistantUrbanSkyline(grp, -395, 405, tangcityCenterZ);

  // ---- ZONE 1: Curved Gang Perumahan Cipondoh Makmur + Flared Bellmouth Exit (-402 .. -204) ----
  const concMat = new THREE.MeshStandardMaterial({
    map: pbr?.concreteMap ? pbr.concreteMap.clone() : null,
    normalMap: pbr?.concreteNormal ? pbr.concreteNormal.clone() : null,
    roughness: 0.90,
  });
  const alleyMesh = new THREE.Mesh(
    buildCurvedRibbonGeometry(-402, -220, 56, tangcityCenterZ, 0, 9.6, 5.0, 0.008, 2),
    concMat
  );
  alleyMesh.receiveShadow = true;
  alleyMesh.layers.enable(3);
  const bellmouth = buildBellmouthTransition(-221, -203, 14, tangcityCenterZ, 9.6, 21.2, concMat);
  bellmouth.layers.enable(3);
  const alleyShouldersL = new THREE.Mesh(
    buildCurvedRibbonGeometry(-402, -210, 56, tangcityCenterZ, -10.8, 13.0, 6.5, 0.03, 2),
    concMat
  );
  alleyShouldersL.layers.enable(3);
  const alleyShouldersR = new THREE.Mesh(
    buildCurvedRibbonGeometry(-402, -210, 56, tangcityCenterZ, 10.8, 13.0, 6.5, 0.03, 2),
    concMat
  );
  alleyShouldersR.layers.enable(3);
  grp.add(alleyMesh, bellmouth, alleyShouldersL, alleyShouldersR);

  // White Stop Line at Alley Mouth (-212)
  const stopPt = curvePoint(-212, -2.4, tangcityCenterZ);
  const stopLine = new THREE.Mesh(
    new THREE.PlaneGeometry(0.45, 4.2),
    new THREE.MeshBasicMaterial({ color: 0xf2f5f8 })
  );
  stopLine.rotation.x = -Math.PI / 2;
  stopLine.position.set(stopPt.x, 0.020, stopPt.z);
  stopLine.rotation.z = stopPt.roadYaw;
  stopLine.layers.enable(3);
  grp.add(stopLine);

  // Gapura "CIPONDOH MAKMUR"
  const gapura = new THREE.Group();
  const gapRed = new THREE.MeshStandardMaterial({ color: 0xb82824, roughness: 0.6 });
  const gpL = new THREE.Mesh(new THREE.BoxGeometry(0.9, 4.6, 0.9), gapRed); gpL.position.set(0, 2.3, -5.2);
  const gpR = new THREE.Mesh(new THREE.BoxGeometry(0.9, 4.6, 0.9), gapRed); gpR.position.set(0, 2.3, 5.2);
  const gpBeam = new THREE.Mesh(
    new THREE.BoxGeometry(0.6, 1.1, 11.4),
    new THREE.MeshStandardMaterial({
      map: makeSignTexture(['KEL. CIPONDOH MAKMUR', 'KOTA TANGERANG'], '#a61c1c', '#ffffff', 512, 112),
    })
  );
  gpBeam.position.set(0, 4.5, 0);
  gapura.add(gpL, gpR, gpBeam);
  enableMirrorLayer(gapura);
  placeOnCurve(gapura, -218, 0, tangcityCenterZ, false);
  streamer.getChunk(-218).add(gapura);

  // Warung "AHA Agen Kelapa Muda & Ijo" + Curvature-Safe Single-Mesh Baked Houses!
  const warung1 = enableMirrorLayer(buildWarungKelapaCipondoh());
  placeOnCurve(warung1, -352, -6.6, tangcityCenterZ);
  streamer.getChunk(-352).add(warung1);

  const alleyTrees = [];
  const houseXsL = sampleCurvatureSafeXs(-392, -228, -8.5, tangcityCenterZ, 15.8, [[-364, -340]]);
  houseXsL.forEach((hx, i) => {
    const hL = enableMirrorLayer(buildIndonesianResidentialHouse({ width: 11.8, depth: 8.8, twoStory: i % 3 === 0, seed: hx + 500 }));
    placeOnCurve(hL, hx, -8.5, tangcityCenterZ);
    streamer.getChunk(hx).add(hL);
    const tp = curvePoint(hx + 5, -6.1, tangcityCenterZ);
    alleyTrees.push({ x: tp.x, y: 0.05, z: tp.z, scale: 0.86 });
  });

  const houseXsR = sampleCurvatureSafeXs(-390, -228, 8.5, tangcityCenterZ, 15.8, []);
  houseXsR.forEach((hx, i) => {
    const hR = enableMirrorLayer(buildIndonesianResidentialHouse({ width: 11.8, depth: 8.8, twoStory: (i + 1) % 3 === 0, seed: hx + 900 }));
    placeOnCurve(hR, hx, 8.5, tangcityCenterZ);
    streamer.getChunk(hx).add(hR);
  });

  // Curve-locked overhead utility poles along Gang Cipondoh Makmur!
  const alleyPoleXs = [];
  for (let px = -392; px <= -222; px += 24) alleyPoleXs.push(px);
  buildInstancedUtilityPolesAndCables(grp, alleyPoleXs, -4.9, tangcityCenterZ, []);

  // ---- ZONE 2 & 4: Gutter-AO Arterial Jl. KH Hasyim Ashari -> Boulevard Cikokol ----
  const aspMat = new THREE.MeshStandardMaterial({
    map: pbr?.corridorRoadMap || pbr?.asphaltMap || null,
    normalMap: pbr?.corridorRoadNormal || pbr?.asphaltNormal || null,
    normalScale: new THREE.Vector2(0.2, 0.2),
    roughnessMap: pbr?.corridorRoadRough || pbr?.asphaltRough || null,
    roughness: 0.84,
  });
  const blvdMesh = new THREE.Mesh(
    buildCurvedRibbonGeometry(-206, 408, 165, tangcityCenterZ, 0, 21.2, 8.0, 0.005, 1),
    aspMat
  );
  blvdMesh.receiveShadow = true;
  blvdMesh.layers.enable(3);
  grp.add(blvdMesh);

  // Split Urban Tactile Sidewalks + Forecourts (cleanly open at Tangcity Mall parking plaza!)
  buildUrbanSidewalkAndForecourts({
    parent: grp,
    x0: -204,
    x1: 405,
    segs: 160,
    centerZFn: tangcityCenterZ,
    curbLat: 10.6,
    leftGaps: TANGCITY_LEFT_DRIVEWAYS,
    pbr,
  });
  buildRoadsideStreetClutter({
    parent: grp,
    x0: -198,
    x1: 398,
    centerZFn: tangcityCenterZ,
    curbLat: 10.6,
    leftGaps: TANGCITY_LEFT_DRIVEWAYS,
    withMedianHedge: true,
  });

  const pinangPoles = [];
  for (let px = -198; px <= -52; px += 28) pinangPoles.push(px);
  buildInstancedUtilityPolesAndCables(grp, pinangPoles, -13.6, tangcityCenterZ, []);

  const blvdDashes = buildCurvedInstancedDashes({
    x0: -202, x1: 402, centerZFn: tangcityCenterZ, latOffsets: [-5.2, 5.2],
  });
  if (blvdDashes) { blvdDashes.layers.enable(3); grp.add(blvdDashes); }

  const kanstinMat = new THREE.MeshStandardMaterial({
    map: pbr?.kanstinMap || null,
    normalMap: pbr?.kanstinNormal || null,
    roughness: 0.82,
  });
  const tangcityMedian = buildCurvedInstancedCurb({
    x0: -196, x1: 402, centerZFn: tangcityCenterZ, latOffset: 0,
    curbWidth: 1.3, gaps: [[-48, -24], [148, 172]], material: kanstinMat,
  });
  const tangcityLeftCurb = buildCurvedInstancedCurb({
    x0: -202, x1: 402, centerZFn: tangcityCenterZ, latOffset: -10.6,
    curbWidth: 1.15, gaps: TANGCITY_LEFT_DRIVEWAYS, material: kanstinMat,
  });
  const tangcityRightCurb = buildCurvedInstancedCurb({
    x0: -202, x1: 402, centerZFn: tangcityCenterZ, latOffset: 10.6,
    curbWidth: 1.15, material: kanstinMat,
  });
  if (tangcityMedian) { tangcityMedian.layers.enable(3); grp.add(tangcityMedian); }
  if (tangcityLeftCurb) { tangcityLeftCurb.layers.enable(3); grp.add(tangcityLeftCurb); }
  if (tangcityRightCurb) { tangcityRightCurb.layers.enable(3); grp.add(tangcityRightCurb); }

  // Curvature-safe 2-bay Baked Ruko Rows along Jl. KH Hasyim Ashari / Pinang (-192 .. -58)
  const tangcityBikes = [];
  const pinangXsL = sampleCurvatureSafeXs(-192, -62, -18.2, tangcityCenterZ, 20.5, []);
  pinangXsL.forEach((rx, idx) => {
    const rL = enableMirrorLayer(buildLayeredIndonesianRukoRow({
      url: idx % 2 === 0 ? './textures/landmarks/ruko_kuliner_padang.jpg' : './textures/refs/ruko_dewisartika.jpg',
      width: 18.8, height: 10.5, seed: idx + 50,
    }));
    placeOnCurve(rL, rx, -18.2, tangcityCenterZ);
    streamer.getChunk(rx).add(rL);
    for (let b = -1; b <= 1; b++) {
      const bp = curvePoint(rx + b * 2.2, -14.8, tangcityCenterZ);
      tangcityBikes.push({ x: bp.x, y: 0.05, z: bp.z, ry: bp.roadYaw + 0.25 });
    }
  });
  const pinangXsR = sampleCurvatureSafeXs(-192, -62, 18.2, tangcityCenterZ, 20.5, []);
  pinangXsR.forEach((rx, idx) => {
    const rR = enableMirrorLayer(buildLayeredIndonesianRukoRow({
      url: idx % 2 === 0 ? './textures/refs/ruko_dewisartika.jpg' : './textures/landmarks/ruko_kuliner_padang.jpg',
      width: 18.8, height: 10.2, seed: idx + 70,
    }));
    placeOnCurve(rR, rx, 18.2, tangcityCenterZ);
    streamer.getChunk(rx).add(rR);
  });

  // Compressed Cikokol shopping corridor. Keep median crossings clear.
  for (const side of [-1, 1]) {
    const shops = sampleCurvatureSafeXs(-37, side < 0 ? 321 : 384, side * 19,
      tangcityCenterZ, 22, [[-48, -24], [135, 185]]);
    shops.forEach((x, i) => {
      const row = enableMirrorLayer(buildLayeredIndonesianRukoRow({
        url: i % 2 ? './textures/refs/ruko_dewisartika.jpg' : './textures/landmarks/ruko_kuliner_padang.jpg',
        width: 19, height: 9.2 + (i % 3) * 1.4, seed: 90 + i + side * 21,
      }));
      placeOnCurve(row, x, side * 19, tangcityCenterZ);
      streamer.getChunk(x).add(row);
    });
  }
  for (const [x, lines] of [[-32, ['CIKOKOL', 'TANGERANG KOTA']], [158, ['TANGCITY MALL', 'PARKIR KIRI']], [330, ['P  MASUK', 'TANGCITY MALL']]]) {
    const sign = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 4, 6),
      new THREE.MeshStandardMaterial({ color: 0x767e84 }));
    pole.position.y = 2;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 1.65),
      new THREE.MeshStandardMaterial({ map: makeSignTexture(lines, '#14543e', '#ffffff', 320, 120) }));
    board.rotation.y = -Math.PI / 2;
    board.position.set(0, 4, 1.6);
    sign.add(pole, board);
    placeOnCurve(sign, x, -11.8, tangcityCenterZ);
    streamer.getChunk(x).add(sign);
  }

  // Global Instanced Royal Palms + Tropical Alley Trees (only 4 draw calls total!)
  const palmItems = [];
  const tangcityCones = [];
  for (let px = -12; px <= 338; px += 20) {
    if (Math.abs(px - 160) > 15 && Math.abs(px + 36) > 12) {
      const pm = curvePoint(px, 0, tangcityCenterZ);
      palmItems.push({ x: pm.x, y: 0.25, z: pm.z, scale: 1.22 });
    }
    const pL = curvePoint(px + 6, -12.8, tangcityCenterZ);
    const pR = curvePoint(px + 6, 12.8, tangcityCenterZ);
    palmItems.push({ x: pL.x, y: 0.14, z: pL.z, scale: 1.12 });
    palmItems.push({ x: pR.x, y: 0.14, z: pR.z, scale: 1.12 });

    const cL = curvePoint(px, -9.8, tangcityCenterZ);
    const cR = curvePoint(px, 9.8, tangcityCenterZ);
    tangcityCones.push({ x: cL.x, y: 6.4, z: cL.z, radius: 3.4, height: 6.4 });
    tangcityCones.push({ x: cR.x, y: 6.4, z: cR.z, radius: 3.4, height: 6.4 });
  }
  buildGlobalInstancedTropicalTrees(grp, alleyTrees);
  buildGlobalInstancedPalmTrees(grp, palmItems);

  if (managers.volumetric) {
    const cones = managers.volumetric.createInstancedStreetCones(tangcityCones, { color: 0xffe4ad, maxOpacity: 0.28 });
    if (cones) grp.add(cones);
  }

  // Curved Ribbon Planar Reflector locked inside Cikokol asphalt!
  if (managers.planar) {
    managers.planar.addReflectorPlane({
      customGeometry: buildCurvedReflectorXYGeometry(-195, 395, 130, tangcityCenterZ, 20.0),
      x: 0, y: 0.017, z: 0,
      coverage: 0.38, opacity: 0.43, parent: grp, tag: 'cipondoh_tangcity',
    });
  }

  // ---- ZONE 5: Tangcity Mall Flush Parking Courtyard (y=0.008 so target box is 100% clear!) ----
  const lotMat = new THREE.MeshStandardMaterial({
    map: pbr?.asphaltMap || null, normalMap: pbr?.asphaltNormal || null,
    normalScale: new THREE.Vector2(0.16, 0.16), roughness: 0.86,
  });
  const mallLot = new THREE.Mesh(new THREE.PlaneGeometry(46, 18), lotMat);
  mallLot.rotation.x = -Math.PI / 2;
  mallLot.position.set(368, 0.008, -16.8);
  mallLot.receiveShadow = true;
  mallLot.layers.enable(3);
  grp.add(mallLot, createWheelStopper(368, 0, -20.8, 0));

  for (let mb = 0; mb < 6; mb++) {
    tangcityBikes.push({ x: 350 + mb * 1.15, y: 0.02, z: -14.2, ry: 0.2 });
  }
  buildGlobalInstancedParkedScooters(grp, tangcityBikes);

  const mallAtrium = enableMirrorLayer(buildMallTangcityAtrium());
  mallAtrium.position.set(368, 0, -24.5);
  streamer.getChunk(368).add(mallAtrium, buildParkingEntryChevrons(368, -9.8, '↙ PARKIR TANGCITY'));

  streamer.attachAll(grp);

  // ---- Blender-Grade GLB + Clearcoat Smooth IDM Traffic ----
  const idmConfigs = [];
  const eastLanes = [-2.8, -6.2, -8.8];
  for (let i = 0; i < 20; i++) {
    const type = pickIndonesianType(i + 1, true);
    const lat = eastLanes[i % 3];
    const x = -195 + i * 29;
    const mesh = buildIndonesianVehicle(type, i + 1);
    grp.add(mesh);
    idmConfigs.push({ type, mesh, dir: 1, laneIdx: i % 3, latOffset: lat, x });
  }
  const westLanes = [2.8, 6.2, 8.8];
  for (let i = 0; i < 14; i++) {
    const type = pickIndonesianType(i + 5, true);
    const lat = westLanes[i % 3];
    const x = -190 + i * 40;
    const mesh = buildIndonesianVehicle(type, i + 2);
    grp.add(mesh);
    idmConfigs.push({ type, mesh, dir: -1, laneIdx: i % 3, latOffset: lat, x });
  }

  const idmSim = createIdmTrafficSimulation({
    minX: -200,
    maxX: 402,
    lanes: eastLanes,
    roadCenterZ: tangcityCenterZ,
    roadSlope: tangcitySlope,
    ngetemZones: [
      { x: -125, dir: 1, duration: 4.5 },
      { x: 160, slowdown: true, radius: 24, maxV: 6.2 },
    ],
    vehicles: idmConfigs,
  });
  idmSim.step(0.016, null);

  return {
    group: grp,
    step(dt, playerState, camInfo, qualityTier = 0) {
      idmSim.step(dt, playerState);
      streamer.update(camInfo, qualityTier);
      for (const ag of idmSim.agents) {
        updateVehicleLOD(ag.mesh, camInfo, qualityTier, ag.v, dt);
      }
    },
    checkCorridorCollision(outline) {
      for (let i = 0; i < outline.length; i++) {
        const px = outline[i][0];
        const pz = outline[i][1];
        if (px < -398 || px > 404) return 'ujung jalan';
        const { sX, perp } = signedPerpDistance(px, pz, tangcityCenterZ, tangcitySlope);
        if (sX < -220) {
          if (Math.abs(perp) > 4.65) return 'pagar rumah gang Cipondoh';
        } else if (sX < -204) {
          // Smooth bellmouth flare collision boundary along true perpendicular normal!
          const t = (sX - -220) / 16;
          const smooth = t * t * (3 - 2 * t);
          const maxLat = 4.65 + smooth * 5.55;
          if (Math.abs(perp) > maxLat) return 'tikungan mulut gang';
        } else {
          if (perp > 10.15) return 'trotoar boulevard';
          const inUturn = (sX > -48 && sX < -24) || (sX > 148 && sX < 172);
          if (!inUturn && Math.abs(perp) < 0.56) return 'median boulevard';
          if (sX >= 348 && sX <= 388) {
            if (Math.abs(Math.abs(px - 368) - 8.5) < 0.36 && Math.abs(pz + 20.3) < 0.36) return 'pilar lobi';
            if (px >= 349.6 && px <= 356.3 && Math.abs(pz + 14.2) < 1) return 'parkir motor';
            if (perp < -22.6) return 'fasad Tangcity Mall';
          } else if (perp < -10.15) {
            return 'trotoar kiri';
          }
        }
      }
      return null;
    },
    getVehicleBoxesNear(px, pz) {
      const out = [];
      for (const ag of idmSim.agents) {
        if (!ag.mesh) continue;
        const ax = ag.mesh.position.x;
        const az = ag.mesh.position.z;
        if (Math.abs(ax - px) > 9.5 || Math.abs(az - pz) > 7.0) continue;
        out.push({
          x: ax,
          z: az,
          hw: Math.max(0.28, ag.prof.halfW - 0.06),
          hd: Math.max(0.75, ag.prof.len * 0.5 - 0.06),
          a: ag.mesh.rotation.y,
          label: ag.prof.isScooter ? 'motor / ojol' : `kendaraan (${ag.type})`,
        });
      }
      return out;
    },
  };
}
