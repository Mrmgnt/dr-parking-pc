import * as THREE from 'three';
import {
  createContactShadow,
  registerDynamicEmissive,
} from '../engine/visualUpgrade.js';
import { createPhotoReliefFacade } from '../engine/depthReliefMaterial.js';
import { buildInstancedMeshes } from '../engine/lodSystem.js';
import {
  buildLayeredIndonesianRukoRow,
  buildIndonesianResidentialHouse,
  buildGlobalInstancedParkedScooters,
  loadTangerangPbrMaterial,
  loadV3PbrMaterial,
} from './indonesianArchitecture.js';
import {
  buildOrganicTropicalTree,
  buildGlobalInstancedTropicalTrees,
  buildGlobalInstancedPalmTrees,
} from './streetScenery.js';
import {
  buildIndonesianVehicle,
  pickIndonesianType,
  updateVehicleLOD,
  preloadFleetGlbs,
  loadGlbPrototype,
} from '../vehicles/indonesiaFleet.js';
import { IDM_PROFILES, computeIdmAcceleration } from '../physics/idmTraffic.js';

/**
 * Unified Seamless Closed-Loop Indonesian City v9.0 (~2,460 m perimeter, rich S-curves & authentic Google Maps sequence)
 *
 * Exact Google Maps Route Continuity around closed arc-length `s` (0 .. LOOP_LEN, Counter-Clockwise, Left Lane `perp < 0`):
 *  - Sector 1: Mall PGC Cililitan + Direct Open Gate into 3-Story PGC Mall Parking Garage (-35, 20.25)
 *  - Sector 2: Jl. Dewi Sartika / Mayjen Sutoyo Winding Corridor -> SPBU Pertamina -> JPO -> RSUD Budhi Asih -> PT Swadharma Duta Data (No. 262)
 *  - Sector 3: Direct Connector after SDD -> Gang Perumahan Cipondoh Makmur (5 Winding Residential Turns, Warung Kelapa AHA, Pos Satpam & Gapura)
 *  - Sector 4: Jl. KH Hasyim Ashari / Cikokol -> Kantong Parkir Paralel -> Jl. Jend. Sudirman -> Plaza Tangcity Mall (Serong 45° & Lobby Utama)
 *  - Sector 5: Jalan Raya Arteri 3-Jalur Berkelok (3 Overhead Lane-Change Gates + Teluk Parkir) -> Bundaran Taman Kota Stage 11 -> Back to Mall PGC!
 */

const RAW_LOOP_POINTS = [
  // Sector 1: Mall PGC Cililitan Frontage (straight west gate connector along x=-48)
  [-48, -32],
  [-48, 16],
  [-48, 64],
  // Sector 2: Jl. Dewi Sartika Flowing S-Curves -> PT Swadharma Duta Data (SDD 262)
  [-14, 134],
  [66, 182],
  [160, 156],
  [254, 192],
  [350, 168],
  [444, 186],
  // Sector 3: Connector after SDD -> Gang Perumahan Cipondoh Makmur (Gentle Neighborhood Bends, >95m leg separation!)
  [526, 144],
  [572, 64],
  [548, -24],
  [576, -114],
  [534, -202],
  [452, -264],
  // Sector 4: Exit Cipondoh -> Jl. KH Hasyim Ashari / Cikokol -> Plaza Tangcity Mall
  [352, -252],
  [250, -284],
  [146, -256],
  [40, -288],
  [-68, -268],
  // Sector 5: Wide Flowing Jalan Raya Arteri 3-Jalur (R >= 42m everywhere!) -> Bundaran Stage 11 -> Sweeping Return to PGC!
  [-172, -280],
  [-258, -228],
  [-284, -142],
  [-230, -84],
  [-142, -92],
  [-72, -74],
];

const LOOP_CURVE = new THREE.CatmullRomCurve3(
  RAW_LOOP_POINTS.map(([x, z]) => new THREE.Vector3(x, 0, z)),
  true,
  'catmullrom',
  0.45
);
LOOP_CURVE.arcLengthDivisions = 2500;

export const LOOP_LEN = LOOP_CURVE.getLength();
const SAMPLE_COUNT = 1250;
const DS = LOOP_LEN / SAMPLE_COUNT;
const LOOP_TABLE = [];

(function buildLoopLookupTable() {
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const u = i / SAMPLE_COUNT;
    const p = LOOP_CURVE.getPointAt(u);
    const t = LOOP_CURVE.getTangentAt(u);
    const tl = Math.hypot(t.x, t.z) || 1;
    const tx = t.x / tl;
    const tz = t.z / tl;
    const rx = -tz;
    const rz = tx;
    const yaw = Math.atan2(-tx, -tz);
    LOOP_TABLE.push({ s: i * DS, x: p.x, z: p.z, tx, tz, rx, rz, yaw });
  }
})();

export function wrapLoopS(s) {
  const m = s % LOOP_LEN;
  return m < 0 ? m + LOOP_LEN : m;
}

export function loopDeltaS(fromS, toS) {
  let d = wrapLoopS(toS) - wrapLoopS(fromS);
  if (d > LOOP_LEN * 0.5) d -= LOOP_LEN;
  if (d < -LOOP_LEN * 0.5) d += LOOP_LEN;
  return d;
}

export function sampleLoop(s) {
  const ws = wrapLoopS(s);
  const fIdx = ws / DS;
  const i0 = Math.floor(fIdx) % SAMPLE_COUNT;
  const i1 = (i0 + 1) % SAMPLE_COUNT;
  const frac = fIdx - Math.floor(fIdx);
  const A = LOOP_TABLE[i0];
  const B = LOOP_TABLE[i1];
  const tx = A.tx + (B.tx - A.tx) * frac;
  const tz = A.tz + (B.tz - A.tz) * frac;
  const tl = Math.hypot(tx, tz) || 1;
  const ntx = tx / tl;
  const ntz = tz / tl;
  return {
    s: ws,
    x: A.x + (B.x - A.x) * frac,
    z: A.z + (B.z - A.z) * frac,
    tx: ntx,
    tz: ntz,
    rx: -ntz,
    rz: ntx,
    yaw: Math.atan2(-ntx, -ntz),
  };
}

export function loopPointAt(s, perp = 0) {
  const p = sampleLoop(s);
  return {
    x: p.x + p.rx * perp,
    z: p.z + p.rz * perp,
    yaw: p.yaw,
    tx: p.tx,
    tz: p.tz,
    rx: p.rx,
    rz: p.rz,
  };
}

export function projectToLoop(px, pz) {
  let bestIdx = 0;
  let bestD2 = Infinity;
  const stride = 6;
  for (let i = 0; i < SAMPLE_COUNT; i += stride) {
    const p = LOOP_TABLE[i];
    const dx = px - p.x;
    const dz = pz - p.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestIdx = i;
    }
  }
  let fineIdx = bestIdx;
  for (let off = -stride; off <= stride; off++) {
    const idx = (bestIdx + off + SAMPLE_COUNT) % SAMPLE_COUNT;
    const p = LOOP_TABLE[idx];
    const dx = px - p.x;
    const dz = pz - p.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      fineIdx = idx;
    }
  }
  const A = LOOP_TABLE[fineIdx];
  const B = LOOP_TABLE[(fineIdx + 1) % SAMPLE_COUNT];
  const vx = B.x - A.x;
  const vz = B.z - A.z;
  const segL2 = vx * vx + vz * vz || 1;
  let t = ((px - A.x) * vx + (pz - A.z) * vz) / segL2;
  if (t < 0) {
    const Prev = LOOP_TABLE[(fineIdx - 1 + SAMPLE_COUNT) % SAMPLE_COUNT];
    const pvx = A.x - Prev.x;
    const pvz = A.z - Prev.z;
    const pL2 = pvx * pvx + pvz * pvz || 1;
    const pt = Math.max(0, Math.min(1, ((px - Prev.x) * pvx + (pz - Prev.z) * pvz) / pL2));
    const s = wrapLoopS((fineIdx - 1 + pt) * DS);
    const sp = sampleLoop(s);
    const perp = (px - sp.x) * sp.rx + (pz - sp.z) * sp.rz;
    return { s, perp, road: sp };
  }
  t = Math.min(1, t);
  const s = wrapLoopS((fineIdx + t) * DS);
  const sp = sampleLoop(s);
  const perp = (px - sp.x) * sp.rx + (pz - sp.z) * sp.rz;
  return { s, perp, road: sp };
}

// Monotonic arc-length `s` landmarks along the exact Google Maps route order!
const S_PGC_GATE = projectToLoop(-48, 20.25).s;
const S_SPBU = projectToLoop(26, 160).s;
const S_JPO = projectToLoop(112, 168).s;
const S_RSUD = projectToLoop(254, 192).s;
const S_SDD = projectToLoop(396, 176).s;               // PT Swadharma Duta Data No. 262 + Seri 90° Courtyard

// Right after SDD -> Connector curves into Gang Perumahan Cipondoh Makmur!
const ALLEY_S_START = projectToLoop(548, 104).s;
const ALLEY_S_END = projectToLoop(412, -258).s;
const ALLEY_TAPER = 26;

const S_CIPONDOH_SPAWN = wrapLoopS(ALLEY_S_START + 68);
const S_WARUNG_KELAPA = wrapLoopS(ALLEY_S_START + 185);
const S_GAPURA_CIPONDOH = wrapLoopS(ALLEY_S_END - 18);

// KH Hasyim Ashari / Cikokol -> Tangcity Mall
const S_PARALEL = projectToLoop(198, -270).s;          // Cikokol Ruko Curbside Paralel & Traffic Pocket
const S_TANGCITY = projectToLoop(-14, -278).s;         // Plaza Tangcity Mall + Serong 45° Courtyard

// Jalan Raya Arteri 3-Jalur Berkelok -> Bundaran Stage 11 -> Back to Mall PGC
const S_HWY_START = projectToLoop(-140, -276).s;
const S_HWY_G1 = wrapLoopS(S_HWY_START + 62);          // Gate 1: TENGAH
const S_HWY_G2 = wrapLoopS(S_HWY_START + 132);         // Gate 2: KANAN
const S_HWY_G3 = wrapLoopS(S_HWY_START + 202);         // Gate 3: KIRI
const S_HWY_PARK = wrapLoopS(S_HWY_START + 266);       // Teluk Parkir Jalan Raya (on broad smooth curve!)
const S_STAGE11 = projectToLoop(-142, -92).s;          // Bundaran Taman Kota Stage 11 (110m clear before HWY_PARK!)

// Pre-alley & post-alley median U-turn anchors so busy arterial traffic turns around smoothly without clogging the narrow gang!
const S_UTURN_PRE_ALLEY = wrapLoopS(ALLEY_S_START - 34);
const S_UTURN_POST_ALLEY = wrapLoopS(ALLEY_S_END + 34);

export function roadHalfWidthAtS(s) {
  const ws = wrapLoopS(s);
  if (ws <= ALLEY_S_START - ALLEY_TAPER || ws >= ALLEY_S_END + ALLEY_TAPER) return 10.2;
  if (ws >= ALLEY_S_START + ALLEY_TAPER && ws <= ALLEY_S_END - ALLEY_TAPER) return 5.4;
  if (ws < ALLEY_S_START + ALLEY_TAPER) {
    const u = (ws - (ALLEY_S_START - ALLEY_TAPER)) / (2 * ALLEY_TAPER);
    const sm = u * u * (3 - 2 * u);
    return 10.2 + (5.4 - 10.2) * sm;
  }
  const u = (ws - (ALLEY_S_END - ALLEY_TAPER)) / (2 * ALLEY_TAPER);
  const sm = u * u * (3 - 2 * u);
  return 5.4 + (10.2 - 5.4) * sm;
}

export function isInAlleySector(s) {
  const ws = wrapLoopS(s);
  return ws >= ALLEY_S_START - 8 && ws <= ALLEY_S_END + 8;
}

/**
 * Live District / Road / Parking Area Name Resolver for Top-Left HUD (#stageLabel) — Point 5!
 */
export function getDistrictNameAt(px, pz, py = 0) {
  // 1. Inside 3-Story PGC Mall Parking Garage
  if (px > -35.2 && px < 33.5 && pz > -24.5 && pz < 24.5) {
    const lvl = py > 5.1 ? 3 : py > 1.7 ? 2 : 1;
    return `PARKIR MALL PGC · L${lvl}`;
  }
  const { s, perp } = projectToLoop(px, pz);

  // 2. Inside specific off-street parking courtyards & pockets
  if (perp < -10.4) {
    if (Math.abs(loopDeltaS(s, S_SDD)) <= 24) return 'PT SWADHARMA DUTA DATA';
    if (Math.abs(loopDeltaS(s, S_SPBU)) <= 20) return 'SPBU DEWI SARTIKA';
    if (Math.abs(loopDeltaS(s, S_TANGCITY)) <= 27) return 'PARKIR TANGCITY MALL';
    if (Math.abs(loopDeltaS(s, S_PARALEL)) <= 22) return 'PARKIR RUKO CIKOKOL';
    if (Math.abs(loopDeltaS(s, S_HWY_PARK)) <= 24) return 'PARKIR JALAN RAYA';
    if (Math.abs(loopDeltaS(s, S_STAGE11)) <= 25) return 'BUNDARAN TAMAN KOTA';
  }

  // 3. Live street & neighborhood names around the entire closed loop
  if (s < 115 || s > LOOP_LEN - 35) return 'SIMPANG MALL PGC';
  if (Math.abs(loopDeltaS(s, S_SDD)) <= 42) return 'JL. DEWI SARTIKA · SDD';
  if (s < ALLEY_S_START - 22) return 'JL. DEWI SARTIKA';
  if (s <= ALLEY_S_END + 16) return 'GANG CIPONDOH MAKMUR';
  if (s < S_TANGCITY - 45) return 'JL. KH HASYIM ASHARI';
  if (s < S_HWY_START - 12) return 'TANGCITY · CIKOKOL';
  if (s < S_STAGE11 - 36) return 'JALAN RAYA ARTERI';
  return 'BUNDARAN CAWANG · PGC';
}

// Left-side open driveway pockets: [centerS, halfSpan, maxPerpDepth, label]
const LEFT_POCKETS = [
  [S_PGC_GATE, 10, 18.0, 'akses Gedung Parkir Mall PGC'],
  [S_SPBU, 19, 22.5, 'area SPBU Pertamina'],
  [S_SDD, 23, 31.5, 'halaman PT Swadharma Duta Data'],
  [S_PARALEL, 21, 15.8, 'kantong parkir paralel Cikokol'],
  [S_TANGCITY, 26, 26.0, 'plaza parkir Tangcity Mall'],
  [S_HWY_PARK, 22, 16.5, 'teluk parkir Jalan Raya'],
  [S_STAGE11, 24, 24.5, 'bundaran latihan Stage 11'],
];

function isLeftGapAtS(s, margin = 0) {
  return LEFT_POCKETS.some(([cS, hSpan]) => Math.abs(loopDeltaS(s, cS)) <= hSpan + margin);
}

// Median U-turn openings: [centerS, halfSpan]
const MEDIAN_GAPS = [
  [S_PGC_GATE, 12],
  [S_JPO, 12],
  [S_SDD, 15],
  [S_UTURN_PRE_ALLEY, 13],
  [S_UTURN_POST_ALLEY, 13],
  [S_TANGCITY, 16],
  [S_STAGE11, 15],
];

function isMedianGapAtS(s) {
  if (isInAlleySector(s)) return true;
  return MEDIAN_GAPS.some(([cS, hSpan]) => Math.abs(loopDeltaS(s, cS)) <= hSpan);
}

function enableMirrorLayer(obj) {
  if (!obj) return obj;
  obj.traverse((o) => {
    if (o.isMesh) o.layers.enable(3);
  });
  return obj;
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

/**
 * Recreates the iconic corporate SDD) white fascia emblem from sdd_ref.jpeg!
 */
function makeSddCorporateLogoTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#143878';
  g.fillRect(0, 0, 512, 128);
  g.strokeStyle = '#606b78';
  g.lineWidth = 5;
  g.strokeRect(3, 3, 506, 122);
  // Bold dark-navy SDD letters + dynamic blue swoosh arc ')'
  g.fillStyle = '#ffffff';
  g.font = '900 74px Arial';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('SDD', 228, 66);
  g.strokeStyle = '#0e6cc4';
  g.lineWidth = 13;
  g.lineCap = 'round';
  g.beginPath();
  g.arc(312, 64, 36, -0.82, 0.82);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildEntryChevronSign(s, perp, labelText) {
  const pt = loopPointAt(s, perp);
  const c = document.createElement('canvas');
  c.width = 512; c.height = 160;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(16, 28, 42, 0.58)';
  ctx.fillRect(8, 12, 496, 136);
  ctx.fillStyle = 'rgba(47, 224, 92, 0.92)';
  ctx.fillRect(8, 12, 496, 16);
  ctx.fillRect(8, 132, 496, 16);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 44px Arial';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(labelText, 256, 82);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(10.8, 3.4),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })
  );
  m.rotation.order = 'YXZ';
  m.rotation.y = pt.yaw;
  m.rotation.x = -Math.PI / 2;
  m.position.set(pt.x, 0.024, pt.z);
  m.layers.enable(3);
  return m;
}

function placeOnLoop(obj, s, perp, faceRoad = true) {
  const pt = loopPointAt(s, perp);
  obj.position.set(pt.x, obj.position.y || 0, pt.z);
  if (faceRoad) {
    const dirX = perp < 0 ? pt.rx : -pt.rx;
    const dirZ = perp < 0 ? pt.rz : -pt.rz;
    obj.rotation.y = Math.atan2(dirX, dirZ);
  } else {
    obj.rotation.y = Math.atan2(pt.tx, pt.tz);
  }
  return obj;
}

function createLoopChunkStreamer(chunkArc = 120, fwdRange = 480, rearRange = 185) {
  const numChunks = Math.ceil(LOOP_LEN / chunkArc);
  const chunks = [];
  const frustum = new THREE.Frustum(), vp = new THREE.Matrix4();
  for (let i = 0; i < numChunks; i++) {
    const g = new THREE.Group();
    g.userData.centerS = (i + 0.5) * (LOOP_LEN / numChunks);
    const center = sampleLoop(g.userData.centerS);
    // Half the road arc plus allowance for setbacks, roofs and later-loaded models.
    g.userData.bound = new THREE.Sphere(new THREE.Vector3(center.x, 10, center.z), chunkArc / 2 + 85);
    chunks.push(g);
  }
  return {
    getChunk(s) {
      const ws = wrapLoopS(s);
      const idx = Math.min(numChunks - 1, Math.floor((ws / LOOP_LEN) * numChunks));
      return chunks[idx];
    },
    attachAll(parent) {
      for (const c of chunks) parent.add(c);
    },
    update(camInfo, qualityTier = 0) {
      const cx = camInfo?.x ?? -48;
      const cz = camInfo?.z ?? 0;
      const proj = projectToLoop(cx, cz);
      const camFwdDot = (camInfo?.fx ?? 0) * proj.road.tx + (camInfo?.fz ?? 1) * proj.road.tz;
      const dirSign = camFwdDot >= -0.1 ? 1 : -1;
      const scale = qualityTier === 0 ? 1.0 : qualityTier === 1 ? 0.88 : 0.76;
      const maxF = fwdRange * scale;
      const maxB = rearRange * scale;
      const view = !camInfo?.keepRearForMirrors && camInfo?.camera;
      if (view) {
        view.updateMatrixWorld();
        frustum.setFromProjectionMatrix(vp.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse));
      }
      for (const c of chunks) {
        const ds = loopDeltaS(proj.s, c.userData.centerS) * dirSign;
        c.visible = ds >= -maxB && ds <= maxF && (!view || frustum.intersectsSphere(c.userData.bound));
      }
    },
  };
}

/**
 * Builds continuous smooth spline-following road or sidewalk ribbon (ZERO boxy staircase seams!)
 */
function buildLoopRoadSegment(s0, s1, segs, latFn0, latFn1, y, material, tileM = 8) {
  const pos = [];
  const norm = [];
  const uv = [];
  const idx = [];
  for (let i = 0; i <= segs; i++) {
    const s = s0 + ((s1 - s0) * i) / segs;
    const hw = roadHalfWidthAtS(s);
    const off0 = typeof latFn0 === 'function' ? latFn0(s, hw) : hw * latFn0;
    const off1 = typeof latFn1 === 'function' ? latFn1(s, hw) : hw * latFn1;
    const p0 = loopPointAt(s, off0);
    const p1 = loopPointAt(s, off1);
    pos.push(p0.x, y, p0.z, p1.x, y, p1.z);
    norm.push(0, 1, 0, 0, 1, 0);
    const v = (s - s0) / tileM;
    uv.push(0, v, 1, v);
    if (i < segs) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const m = new THREE.Mesh(geo, material);
  m.receiveShadow = true;
  m.layers.enable(3);
  return m;
}

/**
 * Builds smooth 3D extruded curb/sidewalk vertical skirt along continuous ribbon intervals
 */
function buildSidewalkSkirtSegment(s0, s1, segs, latFn, yTop, yBot, material, faceInward = true) {
  const pos = [];
  const norm = [];
  const uv = [];
  const idx = [];
  for (let i = 0; i <= segs; i++) {
    const s = s0 + ((s1 - s0) * i) / segs;
    const hw = roadHalfWidthAtS(s);
    const off = latFn(s, hw);
    const p = loopPointAt(s, off);
    const nx = faceInward ? p.rx : -p.rx;
    const nz = faceInward ? p.rz : -p.rz;
    pos.push(p.x, yBot, p.z, p.x, yTop, p.z);
    norm.push(nx, 0.15, nz, nx, 0.15, nz);
    const u = (s - s0) / 4.0;
    uv.push(u, 0, u, 1);
    if (i < segs) {
      const a = i * 2;
      if (faceInward) idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      else idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const m = new THREE.Mesh(geo, material);
  m.receiveShadow = true;
  m.layers.enable(3);
  return m;
}

function buildCourtyardSlab(sCenter, sSpan, depthOut, material, y = 0.009, tileScale = 4) {
  const segs = 14;
  const pos = [];
  const norm = [];
  const uv = [];
  const idx = [];
  for (let i = 0; i <= segs; i++) {
    const s = sCenter - sSpan * 0.5 + (sSpan * i) / segs;
    const hw = roadHalfWidthAtS(s);
    const pIn = loopPointAt(s, -hw + 0.25);
    const pOut = loopPointAt(s, -depthOut);
    pos.push(pIn.x, y, pIn.z, pOut.x, y, pOut.z);
    norm.push(0, 1, 0, 0, 1, 0);
    uv.push(0, (i / segs) * tileScale, 3.2, (i / segs) * tileScale);
    if (i < segs) {
      const a = i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const m = new THREE.Mesh(geo, material);
  m.receiveShadow = true;
  m.layers.enable(3);
  return m;
}

/**
 * Non-blocky Architectural Office / Commercial Neighbor Building (chamfered pilasters, cornice ledges, rooftop penthouse & photoreal PBR)
 */
function buildSculptedCommercialBuilding({
  facadeFolder,
  width = 19.0,
  height = 13.8,
  depth = 10.5,
  tint = 0xffffff,
  v3Facade = false,
  emissiveIntensity = null,
  nightEmissive = null,
}) {
  const g = new THREE.Group();
  const facadeMat = v3Facade
    ? loadV3PbrMaterial(facadeFolder, 1, 1, {
        roughness: 0.65,
        tint,
        hasEmissive: true,
        emissiveIntensity: emissiveIntensity ?? 0.85,
        nightEmissive: nightEmissive ?? 1.4,
      })
    : loadTangerangPbrMaterial(facadeFolder, 1, 1, {
        roughness: 0.72,
        tint,
        hasEmissive: true,
        emissiveIntensity: emissiveIntensity ?? 0.26,
        nightEmissive: nightEmissive ?? 1.2,
      });
  const sideMat = loadTangerangPbrMaterial('concrete_wall', 2, 2, { roughness: 0.88, tint: 0xdce0e5 });
  const roofMat = loadTangerangPbrMaterial('roof_metal', 3, 2, { roughness: 0.55, metalness: 0.55 });
  const trimMat = v3Facade
    ? loadV3PbrMaterial('building_edge_trim', 2, 1, { roughness: 0.70, metalness: 0.05 })
    : new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.42, metalness: 0.35 });

  // Main multi-material architectural mass (front PBR facade, concrete sides/back, metal roof)
  const core = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, depth),
    [sideMat, sideMat, roofMat, sideMat, facadeMat, sideMat]
  );
  core.position.set(0, height * 0.5, -depth * 0.5);
  core.castShadow = true;
  core.receiveShadow = true;
  g.add(core);

  // Architectural depth: corner pilasters, vertical louver fins, spandrel ledges, stepped parapet & rooftop details
  for (const px of [-width * 0.5, 0, width * 0.5]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, height + 0.55, 10), trimMat);
    col.position.set(px, (height + 0.55) * 0.5, 0.14);
    g.add(col);
  }
  const finCount = Math.max(3, Math.floor(width / 4.2));
  const finGeo = new THREE.BoxGeometry(0.22, height * 0.72, 0.42);
  for (let i = 1; i < finCount; i++) {
    const fx = -width * 0.5 + (width * i) / finCount;
    if (Math.abs(fx) < 0.8) continue;
    const fin = new THREE.Mesh(finGeo, trimMat);
    fin.position.set(fx, height * 0.54, 0.18);
    g.add(fin);
  }
  for (const ly of [3.7, height * 0.55, height + 0.18, height + 0.88]) {
    const extraW = ly > height ? 0.75 : 0.55;
    const ledge = new THREE.Mesh(new THREE.BoxGeometry(width + extraW, ly > height ? 0.42 : 0.32, 0.72), trimMat);
    ledge.position.set(0, ly, 0.16);
    g.add(ledge);
  }
  // Recessed stepped rooftop parapet crown + HVAC penthouse + Indonesian water tank (toren) & antenna
  const parapet = new THREE.Mesh(new THREE.BoxGeometry(width + 0.4, 0.75, depth + 0.4), trimMat);
  parapet.position.set(0, height + 0.5, -depth * 0.5);
  const canopy = new THREE.Mesh(
    new THREE.BoxGeometry(width * 0.72, 0.28, 2.2),
    trimMat
  );
  canopy.position.set(0, 3.65, 1.05);
  const postGeo = new THREE.CylinderGeometry(0.11, 0.12, 3.65, 8);
  for (const cx of [-width * 0.31, width * 0.31]) {
    const post = new THREE.Mesh(postGeo, trimMat);
    post.position.set(cx, 1.82, 1.92);
    g.add(post);
  }
  const hvac = new THREE.Mesh(new THREE.BoxGeometry(width * 0.34, 1.75, depth * 0.38), sideMat);
  hvac.position.set(width * 0.16, height + 1.2, -depth * 0.45);
  const tankMat = new THREE.MeshStandardMaterial({ color: 0x1a68b5, roughness: 0.45, metalness: 0.12 });
  const toren = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 1.55, 10), tankMat);
  toren.position.set(-width * 0.24, height + 1.55, -depth * 0.38);
  // Exterior AC condenser units along side wall for authentic Jakarta street detail
  const acMat = new THREE.MeshStandardMaterial({ color: 0xe2e6eb, roughness: 0.6, metalness: 0.15 });
  const acGeo = new THREE.BoxGeometry(0.45, 0.62, 0.88);
  for (let ai = 0; ai < 2; ai++) {
    const ac = new THREE.Mesh(acGeo, acMat);
    ac.position.set(width * 0.5 + 0.22, 4.8 + ai * 3.4, -depth * 0.26);
    g.add(ac);
  }
  g.add(parapet, canopy, hvac, toren);

  return enableMirrorLayer(g);
}

/**
 * Crisp 2-Stripe Black & White Indonesian Concrete Curb (Kanstin) Texture (1 repeat per 2.65m block — ZERO thin zebra aliasing!)
 */
function createCleanKanstinMaterial(normalMap = null) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d');
  // Half white, half charcoal black with subtle weathered concrete joints
  g.fillStyle = '#eceff3';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#1f2329';
  g.fillRect(128, 0, 128, 128);
  g.fillStyle = 'rgba(0,0,0,0.22)';
  g.fillRect(0, 0, 6, 128);
  g.fillRect(125, 0, 6, 128);
  for (let i = 0; i < 650; i++) {
    g.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.07)';
    g.fillRect(Math.random() * 256, Math.random() * 128, 3, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return new THREE.MeshStandardMaterial({
    map: tex,
    normalMap,
    roughness: 0.80,
  });
}

function sddBay(offset, yaw) {
  const p = loopPointAt(S_SDD, -23);
  return { x: p.x + offset * p.tx, z: p.z + offset * p.tz, a: p.yaw + yaw, y: 0 };
}

function makeBayTransform(s, perp, relYaw = 0) {
  const p = loopPointAt(s, perp);
  return { x: p.x, z: p.z, a: p.yaw + relYaw, y: 0 };
}

// ============================================================================
// PERMANENT PARKED CARS ACROSS ALL PARKING LOTS IN THE CITY (Point 3)
// Never hidden, never removed when switching modes or in Free Roam!
// Every mode's TARGET bay is purposefully kept clear so players can park in any lot at any time!
// ============================================================================
const PERMANENT_PARKED_SPECS = [
  // 1. PT Swadharma Duta Data (No. 262) Forecourt — black MPVs & executive cars flanking central driveway (like sdd_ref.jpeg!)
  //    (Target bay is at S_SDD, perp=-17.5 -> kept 100% open!)
  { ...sddBay(-10.8, -Math.PI / 2), type: 'mpv', variant: 0 },
  { ...sddBay(-7.2, -Math.PI / 2), type: 'mpv', variant: 0 },
  { ...sddBay(-3.6, Math.PI / 2), type: 'yaris', variant: 0 },
  { ...sddBay(3.6, -Math.PI / 2), type: 'mpv', variant: 3 },
  { ...sddBay(7.2, Math.PI / 2), type: 'bluebird', variant: 1 },
  { ...sddBay(10.8, -Math.PI / 2), type: 'lcgc', variant: 1 },

  // 2. SPBU Pertamina Dewi Sartika Forecourt
  { ...makeBayTransform(S_SPBU - 5.2, -15.8, 0), type: 'lcgc', variant: 2 },
  { ...makeBayTransform(S_SPBU + 6.4, -15.8, 0), type: 'angkot', variant: 0 },

  // 3. Cikokol Ruko Curbside Paralel Bays (Target bay is at S_PARALEL, perp=-12.4 -> kept open!)
  { ...makeBayTransform(S_PARALEL - 13.4, -12.4, 0), type: 'mpv', variant: 1 },
  { ...makeBayTransform(S_PARALEL - 6.6, -12.4, 0), type: 'yaris', variant: 2 },
  { ...makeBayTransform(S_PARALEL + 6.6, -12.4, 0), type: 'lcgc', variant: 0 },
  { ...makeBayTransform(S_PARALEL + 13.4, -12.4, 0), type: 'evtaxi', variant: 1 },

  // 4. Tangcity Mall Plaza (Serong 45° bays — Target bay at S_TANGCITY, perp=-18.0 -> kept open!)
  { ...makeBayTransform(S_TANGCITY - 15.6, -18.0, -Math.PI / 4), type: 'mpv', variant: 2 },
  { ...makeBayTransform(S_TANGCITY - 11.7, -18.0, -Math.PI / 4), type: 'yaris', variant: 1 },
  { ...makeBayTransform(S_TANGCITY - 7.8, -18.0, -Math.PI / 4), type: 'lcgc', variant: 3 },
  { ...makeBayTransform(S_TANGCITY - 3.9, -18.0, -Math.PI / 4), type: 'evtaxi', variant: 0 },
  { ...makeBayTransform(S_TANGCITY + 3.9, -18.0, -Math.PI / 4), type: 'mpv', variant: 0 },
  { ...makeBayTransform(S_TANGCITY + 7.8, -18.0, -Math.PI / 4), type: 'bluebird', variant: 2 },
  { ...makeBayTransform(S_TANGCITY + 11.7, -18.0, -Math.PI / 4), type: 'lcgc', variant: 4 },

  // 5. Jalan Raya Turnout Bay (Target bay at S_HWY_PARK, perp=-13.2 -> kept open!)
  { ...makeBayTransform(S_HWY_PARK - 15.2, -13.2, 0), type: 'bluebird', variant: 0 },
  { ...makeBayTransform(S_HWY_PARK - 8.2, -13.2, 0), type: 'mpv', variant: 1 },
  { ...makeBayTransform(S_HWY_PARK + 8.2, -13.2, 0), type: 'angkot', variant: 1 },

  // 6. Bundaran Taman Kota Stage 11 Courtyard (Target bay at S_STAGE11 + 12, perp=-18.2 -> kept open!)
  { ...makeBayTransform(S_STAGE11 - 12.5, -18.2, -Math.PI / 2), type: 'lcgc', variant: 0 },
  { ...makeBayTransform(S_STAGE11 + 8.2, -18.2, -Math.PI / 2), type: 'yaris', variant: 3 },
  { ...makeBayTransform(S_STAGE11 + 15.8, -18.2, Math.PI / 2), type: 'mpv', variant: 2 },

  // 7. Gedung Parkir Mall PGC 3 Lantai (L1 y=0, L2 y=3.4, L3 y=6.8 — Target bay at (-6, -11.2, y=6.8) -> kept open!)
  { x: -21, z: -20.5, a: 0, y: 0, type: 'mpv', variant: 1 },
  { x: -17, z: -20.5, a: Math.PI, y: 0, type: 'lcgc', variant: 2 },
  { x: -13, z: -20.5, a: 0, y: 0, type: 'yaris', variant: 0 },
  { x: -9, z: -20.5, a: Math.PI, y: 0, type: 'evtaxi', variant: 0 },
  { x: -21, z: -3.2, a: 0, y: 3.4, type: 'lcgc', variant: 1 },
  { x: -17, z: -3.2, a: Math.PI, y: 3.4, type: 'mpv', variant: 0 },
  { x: -13, z: -3.2, a: 0, y: 3.4, type: 'yaris', variant: 1 },
  { x: -9, z: -3.2, a: Math.PI, y: 3.4, type: 'bluebird', variant: 0 },
  { x: -10, z: -11.2, a: 0, y: 6.8, type: 'mpv', variant: 3 },
  { x: -14, z: -11.2, a: Math.PI, y: 6.8, type: 'yaris', variant: 2 },
  { x: -18, z: -11.2, a: 0, y: 6.8, type: 'lcgc', variant: 0 },
  { x: -22, z: -11.2, a: Math.PI, y: 6.8, type: 'evtaxi', variant: 2 },
];

function buildUnifiedModesTable() {
  const frStart = makeBayTransform(8, -4.8, 0);

  // PGC -> DEWI SARTIKA -> SDD No. 262
  const dewiStart = makeBayTransform(44, -4.8, 0);
  const sddTarget = sddBay(0, -Math.PI / 2);
  const seriStart = makeBayTransform(S_SDD - 15, -5.2, 0);
  const seriLines = [-12.6, -9.0, -5.4, -1.8, 1.8, 5.4, 9.0, 12.6].map((ds) => {
    const lp = sddBay(ds, -Math.PI / 2);
    return { x: lp.x, z: lp.z, len: 5.5, a: lp.a };
  });

  // CIPONDOH -> TANGCITY MALL (Serong 45° Plaza)
  const cipStart = makeBayTransform(S_CIPONDOH_SPAWN, -2.35, 0);
  const tangTarget = makeBayTransform(S_TANGCITY, -18.0, -Math.PI / 4);
  const serongStart = makeBayTransform(S_TANGCITY - 18, -5.5, 0);
  const serongLines = [-13.65, -9.75, -5.85, -1.95, 1.95, 5.85, 9.75, 13.65].map((ds) => {
    const lp = makeBayTransform(S_TANGCITY + ds, -18.0, -Math.PI / 4);
    return { x: lp.x, z: lp.z, len: 5.6, a: lp.a };
  });

  // PARALEL & TRAFFIC (Cikokol Ruko Curbside Pocket)
  const parStart = makeBayTransform(S_PARALEL - 16, -6.2, 0);
  const parTarget = makeBayTransform(S_PARALEL, -12.4, 0);
  const parLines = [-3.4, 3.4].map((ds) => {
    const lp = makeBayTransform(S_PARALEL + ds, -12.4, Math.PI / 2);
    return { x: lp.x, z: lp.z, len: 2.7, a: lp.a };
  });
  const trfStart = makeBayTransform(S_PARALEL - 28, -5.0, 0);

  // STAGE 11 (Bundaran Taman Kota)
  const stgStart = makeBayTransform(S_STAGE11 - 19, -5.4, 0);
  const stgTarget = makeBayTransform(S_STAGE11 + 12, -18.2, -Math.PI / 2);

  // JALAN RAYA 3 JALUR
  const hwyStart = makeBayTransform(S_HWY_START, -8.0, 0);
  const hwyTarget = makeBayTransform(S_HWY_PARK, -13.2, 0);

  // Note: `parked: []` because ALL 37 parked vehicles across all parking lots are permanently mounted & collided in `unifiedCity`!
  return {
    freeroam: {
      label: 'SIMPANG MALL PGC',
      title: 'Free Roam · Jelajah 1 Kota Tanpa Ujung (~2,5 km)',
      start: frStart,
      target: { x: frStart.x, z: frStart.z, w: 3.2, l: 5.6, a: frStart.a, angleTol: 8, allowReverse: true },
      parked: [],
      rects: [],
      lines: [],
      isFreeRoam: true,
      objective: 'Mode Bebas (Free Roam): Jelajahi 1 kota penuh belokan sesuai rute (Mall PGC + Parkir 3 Lantai → Jl. Dewi Sartika → PT Swadharma Duta Data → sambung Gang Cipondoh Makmur → Cikokol → Tangcity Mall → Jalan Raya). Klakson pakai SPACE!',
    },
    pgc_dewi: {
      label: 'JL. DEWI SARTIKA',
      title: 'Mall PGC Cililitan → Jl. Dewi Sartika → PT Swadharma Duta Data No. 262',
      start: dewiStart,
      target: { x: sddTarget.x, z: sddTarget.z, w: 3.3, l: 5.7, a: sddTarget.a, angleTol: 8, allowReverse: true },
      parked: [],
      rects: [],
      lines: seriLines,
      objective: 'Keluar Simpang Mall PGC, susuri tikungan Jl. Dewi Sartika (SPBU Pertamina, JPO, RSUD Budhi Asih), lalu belok kiri masuk gerbang biru "← SDD" PT Swadharma Duta Data No. 262. Berhenti, masuk P.',
    },
    cipondoh_tangcity: {
      label: 'GANG CIPONDOH MAKMUR',
      title: 'Gang Cipondoh Makmur → KH Hasyim Ashari → Tangcity Mall',
      start: cipStart,
      target: { x: tangTarget.x, z: tangTarget.z, w: 3.3, l: 5.7, a: tangTarget.a, angleTol: 8, allowReverse: true },
      parked: [],
      rects: [],
      lines: serongLines,
      objective: 'Susuri jalan komplek Cipondoh Makmur (lewati polisi tidur, Warung Kelapa AHA & Gapura Pos Satpam), keluar ke Jl. KH Hasyim Ashari / Cikokol, lalu parkir di Plaza Tangcity Mall. Berhenti, masuk P.',
    },
    mall: {
      label: 'PARKIR MALL PGC · L1',
      title: 'Gedung Parkir Mall PGC · 3 Tingkat',
      start: { x: -42.5, z: 20.25, a: -Math.PI / 2, y: 0 },
      target: { x: -6, z: -11.2, w: 3.2, l: 5.6, a: 0, angleTol: 6, allowReverse: true, y: 6.8 },
      parked: [],
      rects: [],
      lines: [
        { x: -23, z: -20.5, len: 5.6, a: 0 }, { x: -19, z: -20.5, len: 5.6, a: 0 }, { x: -15, z: -20.5, len: 5.6, a: 0 }, { x: -11, z: -20.5, len: 5.6, a: 0 }, { x: -7, z: -20.5, len: 5.6, a: 0 },
        { x: -23, z: -3.2, len: 5.6, a: 0, y: 3.425 }, { x: -19, z: -3.2, len: 5.6, a: 0, y: 3.425 }, { x: -15, z: -3.2, len: 5.6, a: 0, y: 3.425 }, { x: -11, z: -3.2, len: 5.6, a: 0, y: 3.425 }, { x: -7, z: -3.2, len: 5.6, a: 0, y: 3.425 },
        { x: -24, z: -11.2, len: 5.6, a: 0, y: 6.825 }, { x: -20, z: -11.2, len: 5.6, a: 0, y: 6.825 }, { x: -16, z: -11.2, len: 5.6, a: 0, y: 6.825 }, { x: -12, z: -11.2, len: 5.6, a: 0, y: 6.825 }, { x: -8, z: -11.2, len: 5.6, a: 0, y: 6.825 }, { x: -4, z: -11.2, len: 5.6, a: 0, y: 6.825 },
      ],
      objective: 'Masuk dari jalan raya PGC ke gerbang L1 Gedung Parkir Mall PGC, naik ramp spiral A ke L2, lanjut ramp B ke L3, lalu parkir di kotak target L3. Berhenti, masuk P.',
    },
    paralel: {
      label: 'PARKIR RUKO CIKOKOL',
      title: 'Parkir Paralel · Tepi Ruko Cikokol',
      start: parStart,
      target: { x: parTarget.x, z: parTarget.z, w: 2.8, l: 6.8, a: parTarget.a, angleTol: 6, allowReverse: true },
      parked: [],
      rects: [],
      lines: parLines,
      objective: 'Paralel di tepi ruko Cikokol: maju sejajar mobil depan, nyalakan sein kiri (Z), lalu mundur masuk rapi ke celah paralel di antara mobil terparkir. Berhenti, masuk P.',
    },
    seri: {
      label: 'PT SWADHARMA DUTA DATA',
      title: 'Parkir Seri 90° · Pelataran PT Swadharma Duta Data',
      start: seriStart,
      target: { x: sddTarget.x, z: sddTarget.z, w: 3.2, l: 5.5, a: sddTarget.a, angleTol: 6, allowReverse: true },
      parked: [],
      rects: [],
      lines: seriLines,
      objective: 'Seri 90° di pelataran paving PT Swadharma Duta Data: masuk lewat pos satpam & parkir tegak lurus di kotak kosong di antara MPV hitam. Berhenti, masuk P.',
    },
    serong: {
      label: 'PARKIR TANGCITY MALL',
      title: 'Parkir Serong 45° · Plaza Tangcity Mall',
      start: serongStart,
      target: { x: tangTarget.x, z: tangTarget.z, w: 3.2, l: 5.5, a: tangTarget.a, angleTol: 7, allowReverse: false },
      parked: [],
      rects: [],
      lines: serongLines,
      objective: 'Serong 45° di Plaza Tangcity Mall: belok masuk pelataran drop-off mall dan arahkan hidung mobil sejajar kotak miring 45°. Berhenti, masuk P.',
    },
    stage: {
      label: 'BUNDARAN TAMAN KOTA',
      title: 'Stage 11 · Parkir Keliling Pulau Taman Kota',
      start: stgStart,
      target: { x: stgTarget.x, z: stgTarget.z, w: 3.2, l: 5.6, a: stgTarget.a, angleTol: 6, allowReverse: true },
      parked: [],
      rects: [],
      lines: [
        { ...makeBayTransform(S_STAGE11 + 10.1, -18.2, -Math.PI / 2), len: 5.6 },
        { ...makeBayTransform(S_STAGE11 + 13.9, -18.2, -Math.PI / 2), len: 5.6 },
      ],
      objective: 'Putari pulau bundar pohon beringin di plaza taman kota tanpa menyentuh kanstin, lalu parkir rapi di kotak target. Berhenti, masuk P.',
    },
    traffic: {
      label: 'JL. KH HASYIM ASHARI',
      title: 'Parkir di Tengah Arus Lalu Lintas Ramai',
      start: trfStart,
      target: { x: parTarget.x, z: parTarget.z, w: 2.9, l: 6.8, a: parTarget.a, angleTol: 6, allowReverse: true },
      parked: [],
      rects: [],
      lines: parLines,
      objective: 'Jaga jarak di tengah arus ramai, wajib nyalakan sein kiri (Z) sebelum melambat agar tidak diklakson motor/mobil belakang, lalu parkir paralel. Berhenti, masuk P.',
    },
    jalanraya: {
      label: 'JALAN RAYA ARTERI',
      title: 'Jalan Raya Ramai 3 Jalur · Pindah Jalur + Parkir',
      start: hwyStart,
      target: { x: hwyTarget.x, z: hwyTarget.z, w: 3.0, l: 7.0, a: hwyTarget.a, angleTol: 6, allowReverse: true },
      parked: [],
      rects: [],
      lines: [],
      hwySteps: [
        { s: S_HWY_G1, perp: -5.2, short: 'TENGAH', label: 'Pindah ke lajur TENGAH melewati gerbang 1' },
        { s: S_HWY_G2, perp: -2.4, short: 'KANAN', label: 'Sein kanan (X), pindah ke lajur KANAN melewati gerbang 2' },
        { s: S_HWY_G3, perp: -8.0, short: 'KIRI', label: 'Sein kiri (Z), pindah balik ke lajur KIRI melewati gerbang 3' },
      ],
      objective: 'Susuri jalan raya ramai 3 lajur berkelok: lewati gerbang checkpoint TENGAH → KANAN → KIRI (nyalakan sein Z/X dulu), lalu masuk teluk parkir kiri. Berhenti, masuk P.',
    },
  };
}

export const UNIFIED_CITY_MODES = buildUnifiedModesTable();

export function buildUnifiedLoopCity(pbr, managers = {}) {
  preloadFleetGlbs();
  const grp = new THREE.Group();
  const streamer = createLoopChunkStreamer(120, 480, 185);

  // 1. Expansive Urban Grass/Earth Ground Plane (Layer 3 mirror-enabled)
  const grassMat = loadV3PbrMaterial('grass_ground', 140, 140, {
    roughness: 0.95,
    metalness: 0.0,
    normalScale: 0.9,
    envMapIntensity: 0.2,
  });
  const worldGround = new THREE.Mesh(new THREE.PlaneGeometry(1750, 1450), grassMat);
  worldGround.rotation.x = -Math.PI / 2;
  worldGround.position.set(150, -0.05, -25);
  worldGround.receiveShadow = true;
  worldGround.layers.enable(3);
  grp.add(worldGround);

  // 2. Photoreal Streak-Free Weathered Jakarta Asphalt + Yellow Tactile Sidewalk
  const aspMat = pbr?.corridorRoadMap
    ? new THREE.MeshStandardMaterial({
        map: pbr.corridorRoadMap,
        normalMap: pbr.corridorRoadNormal || pbr.asphaltNormal || null,
        normalScale: new THREE.Vector2(0.7, 0.7),
        roughnessMap: pbr.corridorRoadRough || null,
        roughness: 0.94,
        metalness: 0.0,
        envMapIntensity: 0.22,
      })
    : loadV3PbrMaterial('road_raya_tangerang', 1, 1, {
        roughness: 0.96,
        metalness: 0.0,
        normalScale: 0.75,
        envMapIntensity: 0.22,
      });
  const lotAspMat = loadV3PbrMaterial('road_asphalt_fixed', 1, 1, {
    roughness: 0.96,
    metalness: 0.0,
    normalScale: 0.65,
    envMapIntensity: 0.22,
  });
  const komplekRoadMat = loadV3PbrMaterial('road_komplek_fixed', 1, 1, {
    roughness: 0.96,
    metalness: 0.0,
    normalScale: 0.75,
    envMapIntensity: 0.22,
  });
  const pavMat = loadTangerangPbrMaterial('sidewalk_paving', 2, 1, {
    roughness: 0.86,
    normalScale: 0.5,
  });

  // Main Closed-Loop Roadway Ribbons (Arterial Asphalt + Cipondoh Komplek Paving Road with Speed Bumps)
  grp.add(
    buildLoopRoadSegment(0, ALLEY_S_START, 260, -1, 1, 0.006, aspMat, 14.0),
    buildLoopRoadSegment(ALLEY_S_START, ALLEY_S_END, 125, -1, 1, 0.008, komplekRoadMat, 11.0),
    buildLoopRoadSegment(ALLEY_S_END, LOOP_LEN, 280, -1, 1, 0.006, aspMat, 14.0)
  );

  // Green Jakarta/Tangerang Bike Lanes along arterial sections
  if (pbr?.bikeLaneMap) {
    const bikeMat = new THREE.MeshStandardMaterial({
      map: pbr.bikeLaneMap,
      normalMap: pbr.corridorRoadNormal || pbr.asphaltNormal,
      roughness: 0.82,
    });
    for (const [sA, sB, segs] of [[0, ALLEY_S_START - 26, 200], [ALLEY_S_END + 26, LOOP_LEN, 230]]) {
      grp.add(
        buildLoopRoadSegment(sA, sB, segs, -0.94, -0.75, 0.013, bikeMat, 6.0),
        buildLoopRoadSegment(sA, sB, segs, 0.75, 0.94, 0.013, bikeMat, 6.0)
      );
    }
  }

  // 3. Smooth Continuous Spline-Extruded Tactile Sidewalks + Crisp 1:1 Black/White Kanstin Curbs (Point 8 — ZERO blocky staircases!)
  const swMat = pbr?.sidewalkMap
    ? new THREE.MeshStandardMaterial({
        map: pbr.sidewalkMap,
        normalMap: pbr.sidewalkNormal || null,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: 0.90,
        metalness: 0.0,
      })
    : loadV3PbrMaterial('sidewalk_curb', 1, 1, { roughness: 0.90, metalness: 0.0, normalScale: 0.75 });
  const kanstinMat = createCleanKanstinMaterial(pbr?.kanstinNormal || null);

  // Outer right sidewalk: 100% continuous smooth ribbon around the entire 2.46 km loop!
  const rightInFn = (s, hw) => hw + (isInAlleySector(s) ? 0.35 : 0.85);
  const rightOutFn = (s, hw) => hw + (isInAlleySector(s) ? 3.55 : 4.45);
  grp.add(
    buildLoopRoadSegment(0, LOOP_LEN, 540, rightInFn, rightOutFn, 0.12, swMat, 6.0),
    buildSidewalkSkirtSegment(0, LOOP_LEN, 540, rightInFn, 0.12, 0.0, kanstinMat, false)
  );

  // Inner left sidewalk: continuous smooth ribbons cleanly split around the 7 open left driveway pockets!
  const sortedPockets = [...LEFT_POCKETS].sort((a, b) => a[0] - b[0]);
  const leftInFn = (s, hw) => -(hw + (isInAlleySector(s) ? 0.35 : 0.85));
  const leftOutFn = (s, hw) => -(hw + (isInAlleySector(s) ? 3.55 : 4.45));
  let curSwStart = 0;
  for (const [pCenter, pHalf] of sortedPockets) {
    const gapStart = Math.max(0, pCenter - pHalf - 1.5);
    if (gapStart - curSwStart > 4.0) {
      const segs = Math.max(6, Math.ceil((gapStart - curSwStart) / 4.2));
      grp.add(
        buildLoopRoadSegment(curSwStart, gapStart, segs, leftOutFn, leftInFn, 0.12, swMat, 6.0),
        buildSidewalkSkirtSegment(curSwStart, gapStart, segs, leftInFn, 0.12, 0.0, kanstinMat, true)
      );
    }
    curSwStart = Math.min(LOOP_LEN, pCenter + pHalf + 1.5);
  }
  if (LOOP_LEN - curSwStart > 4.0) {
    const segs = Math.max(6, Math.ceil((LOOP_LEN - curSwStart) / 4.2));
    grp.add(
      buildLoopRoadSegment(curSwStart, LOOP_LEN, segs, leftOutFn, leftInFn, 0.12, swMat, 6.0),
      buildSidewalkSkirtSegment(curSwStart, LOOP_LEN, segs, leftInFn, 0.12, 0.0, kanstinMat, true)
    );
  }

  // Median Kanstin + Planted Median Bushes (`median_taman`) + Crisp Lane Dashes
  const curbTransforms = [];
  const dashTransforms = [];
  const medianBushTransforms = [];

  for (let s = 1.5; s < LOOP_LEN; s += 2.62) {
    const hw = roadHalfWidthAtS(s);
    const inAlley = isInAlleySector(s);

    if (!isMedianGapAtS(s)) {
      const pm = loopPointAt(s, 0);
      const ry = Math.atan2(pm.tx, pm.tz);
      curbTransforms.push({ x: pm.x, y: 0.14, z: pm.z, ry });
      if (Math.round(s / 2.62) % 2 === 0) {
        medianBushTransforms.push({ x: pm.x, y: 0.34, z: pm.z, ry });
      }
    }
    if (!inAlley && !isLeftGapAtS(s, 0.9)) {
      const pL = loopPointAt(s, -hw - 0.44);
      curbTransforms.push({ x: pL.x, y: 0.13, z: pL.z, ry: Math.atan2(pL.tx, pL.tz) });
    }
    if (!inAlley) {
      const pR = loopPointAt(s, hw + 0.44);
      curbTransforms.push({ x: pR.x, y: 0.13, z: pR.z, ry: Math.atan2(pR.tx, pR.tz) });
    }
  }

  for (let s = 4; s < LOOP_LEN; s += 9.5) {
    const inAlley = isInAlleySector(s);
    const lats = inAlley ? [0] : [-6.6, -3.4, 3.4, 6.6];
    for (const lat of lats) {
      const pd = loopPointAt(s, lat);
      dashTransforms.push({ x: pd.x, y: 0.017, z: pd.z, ry: Math.atan2(pd.tx, pd.tz) });
    }
  }

  const curbInst = buildInstancedMeshes(new THREE.BoxGeometry(0.84, 0.28, 2.62), kanstinMat, curbTransforms, { castShadow: true });
  if (curbInst) { curbInst.layers.enable(3); grp.add(curbInst); }

  const medianGreenMat = loadTangerangPbrMaterial('median_taman', 1, 1, { roughness: 0.92 });
  const bushInst = buildInstancedMeshes(new THREE.CapsuleGeometry(0.24, 1.85, 4, 8).rotateX(Math.PI / 2), medianGreenMat, medianBushTransforms, { castShadow: false });
  if (bushInst) { bushInst.layers.enable(3); grp.add(bushInst); }

  const dashInst = buildInstancedMeshes(
    new THREE.BoxGeometry(0.16, 0.02, 3.6),
    new THREE.MeshBasicMaterial({ color: 0xf2f5f8 }),
    dashTransforms,
    { receiveShadow: false }
  );
  if (dashInst) { dashInst.layers.enable(3); grp.add(dashInst); }

  // 4. Mall PGC Cililitan Frontage + Open Apron into 3-Story PGC Mall Garage
  const pgcApron = new THREE.Mesh(new THREE.PlaneGeometry(18, 13), lotAspMat);
  pgcApron.rotation.x = -Math.PI / 2;
  pgcApron.position.set(-39.5, 0.01, 20.25);
  pgcApron.receiveShadow = true;
  pgcApron.layers.enable(3);
  grp.add(pgcApron, buildEntryChevronSign(S_PGC_GATE, -9.8, '↙ GEDUNG PARKIR MALL PGC'));

  // Sculpted Mall PGC Complex across from the 3-Story Parking Gate (`mall_facade` PBR + Halte TransJakarta relief)
  const pgcMallComplex = new THREE.Group();
  const pgcWing = buildSculptedCommercialBuilding({
    facadeFolder: 'mall_facade',
    width: 44,
    height: 16.5,
    depth: 13,
  });
  const pgcSign = new THREE.Mesh(
    new THREE.BoxGeometry(26, 2.2, 0.36),
    new THREE.MeshStandardMaterial({
      map: makeSignTexture(['PUSAT GROSIR CILILITAN · PGC', 'HALTE TRANSJAKARTA & AKSES PARKIR'], '#a6191e', '#ffffff', 512, 112),
      emissive: 0x7a1015,
      emissiveIntensity: 0.45,
    })
  );
  pgcSign.position.set(0, 15.2, 0.55);
  pgcMallComplex.add(pgcWing, pgcSign);
  enableMirrorLayer(pgcMallComplex);
  placeOnLoop(pgcMallComplex, wrapLoopS(S_PGC_GATE + 24), 19.2);
  streamer.getChunk(S_PGC_GATE + 24).add(pgcMallComplex);

  // 5. Landmarks & Pocket Courtyards along the Google Maps Route!

  // (A) SPBU Pertamina Dewi Sartika (s = S_SPBU)
  grp.add(buildCourtyardSlab(S_SPBU, 38, 23.0, lotAspMat));
  const spbuCanopy = new THREE.Group();
  const redMat = new THREE.MeshStandardMaterial({ color: 0xc41e24, roughness: 0.32, emissive: 0x991116, emissiveIntensity: 0.18 });
  registerDynamicEmissive(redMat, 0.9);
  const roofRed = new THREE.Mesh(new THREE.BoxGeometry(18.5, 0.72, 9.2), redMat);
  roofRed.position.y = 5.1;
  spbuCanopy.add(roofRed);
  for (const [px, pz] of [[-6.2, -2.8], [6.2, -2.8], [-6.2, 2.8], [6.2, 2.8]]) {
    const pil = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.36, 4.9, 12), new THREE.MeshStandardMaterial({ color: 0xe2e6ec }));
    pil.position.set(px, 2.45, pz);
    spbuCanopy.add(pil);
  }
  const spbuBack = createPhotoReliefFacade({ url: './textures/refs/spbu_pertamina.jpg', width: 22, height: 7.2, depth: 5.5, relief: 0.52 });
  spbuBack.position.set(0, 0, -5.8);
  spbuCanopy.add(spbuBack);
  enableMirrorLayer(spbuCanopy);
  placeOnLoop(spbuCanopy, S_SPBU, -17.0);
  streamer.getChunk(S_SPBU).add(spbuCanopy);

  // (B) JPO Dewi Sartika Pedestrian Overpass (s = S_JPO) + RSUD Budhi Asih (s = S_RSUD)
  const jpoGrp = new THREE.Group();
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x2c5e8a, roughness: 0.42, metalness: 0.55 });
  const deckBeam = new THREE.Mesh(new THREE.BoxGeometry(25.5, 0.55, 2.8), steelMat);
  deckBeam.position.y = 5.8;
  const roofArch = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.55, 25.2, 14, 1, false, 0, Math.PI), new THREE.MeshStandardMaterial({ color: 0xd8e2ec, roughness: 0.35, side: THREE.DoubleSide }));
  roofArch.rotation.z = Math.PI / 2;
  roofArch.position.y = 7.45;
  for (const sx of [-12.2, 12.2]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 6.2, 12), steelMat);
    leg.position.set(sx, 3.1, 0);
    jpoGrp.add(leg);
  }
  const jpoSign = new THREE.Mesh(
    new THREE.PlaneGeometry(9.5, 1.35),
    new THREE.MeshStandardMaterial({ map: makeSignTexture(['JL. DEWI SARTIKA · CAWANG', 'MENUJU SDD 262 & CIPONDOH'], '#0e5c3a', '#ffffff', 512, 96), side: THREE.DoubleSide })
  );
  jpoSign.position.set(0, 6.55, 1.48);
  jpoGrp.add(deckBeam, roofArch, jpoSign);
  enableMirrorLayer(jpoGrp);
  const jpoPt = loopPointAt(S_JPO, 0);
  jpoGrp.position.set(jpoPt.x, 0, jpoPt.z);
  jpoGrp.rotation.y = jpoPt.yaw;
  streamer.getChunk(S_JPO).add(jpoGrp);

  function frontage(group, title, w, h, accent, z=0.6, vertical=false) {
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.78, 1.9),
      new THREE.MeshStandardMaterial({map: makeSignTexture([title], accent, '#ffffff', 768, 96)}));
    sign.position.set(0,h-0.8,z+0.12);
    group.add(sign);
    const trim = new THREE.MeshStandardMaterial({color:accent});
    for (let i=1;i<=4;i++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(vertical ? 0.48 : w,vertical ? h-3 : 0.26,0.28),trim);
      bar.position.set(vertical ? (i-2.5)*w/4 : 0,vertical ? (h-3)/2 : i*(h-3)/5,z);
      group.add(bar);
    }
  }
  function streetLandmark(title,s,perp,w,h,accent,vertical) {
    const g = buildSculptedCommercialBuilding({facadeFolder:'glass_curtain',width:w,height:h,depth:11});
    frontage(g,title,w,h,accent,0.6,vertical);
    placeOnLoop(g,s,perp);
    streamer.getChunk(s).add(g);
    return g;
  }
  // v3 Photorealistic Corridor Landmarks (1 tile = 1 full facade, emissive bloom + building_edge_trim parapet)
  const astraBldg = buildSculptedCommercialBuilding({
    facadeFolder: 'astra_motor_facade',
    v3Facade: true,
    width: 26,
    height: 16,
    depth: 11,
    emissiveIntensity: 0.85,
    nightEmissive: 1.35,
  });
  placeOnLoop(astraBldg, S_RSUD, -23);
  streamer.getChunk(S_RSUD).add(astraBldg);

  const binawanBldg = buildSculptedCommercialBuilding({
    facadeFolder: 'binawan_facade',
    v3Facade: true,
    width: 28,
    height: 19,
    depth: 12,
    emissiveIntensity: 0.85,
    nightEmissive: 1.35,
  });
  placeOnLoop(binawanBldg, S_RSUD - 52, 25);
  streamer.getChunk(S_RSUD - 52).add(binawanBldg);

  streetLandmark('BINAWAN TRAINING CENTER', S_RSUD - 78, 28, 17, 21, '#45596b', true);

  const rsud = buildSculptedCommercialBuilding({
    facadeFolder: 'rs_budi_asih_facade',
    v3Facade: true,
    width: 30,
    height: 22,
    depth: 13,
    emissiveIntensity: 0.90,
    nightEmissive: 1.40,
  });
  const wallFenceMat = loadV3PbrMaterial('wall_fence', 2, 1, { roughness: 0.80, metalness: 0.10 });
  const rsudFence = new THREE.Mesh(new THREE.BoxGeometry(30, 1.8, 0.35), wallFenceMat);
  rsudFence.position.set(0, 0.9, 2.2);
  rsud.add(rsudFence);
  placeOnLoop(rsud, S_RSUD, 19.0);
  streamer.getChunk(S_RSUD).add(rsud);

  // ============================================================================
  // (C) AUTHENTIC PT SWADHARMA DUTA DATA (NO. 262) — Recreated from sdd_ref.jpeg & MAP-LAYOUT.md! (Points 7 & 8)
  //     - Sculpted sdd-office.glb + photoreal office_facade & reflective glass_curtain PBR
  //     - Bold white SDD) top emblem + cantilevered tie-rod glass canopy + herringbone paving courtyard
  //     - White guardhouse (Pos Satpam 262), blue "← SDD" arrow sign, red phone booth & yellow/black bollards
  //     - Left neighbor (neighbor_left_facade), right neighbor (neighbor_right_facade), across street (across_street_facade)!
  // ============================================================================
  grp.add(
    buildCourtyardSlab(S_SDD, 46, 31.5, pavMat, 0.01, 5.5),
    buildEntryChevronSign(S_SDD + 14, -9.8, '↙ PT SWADHARMA DUTA DATA · 262')
  );

  const sddCompound = new THREE.Group();
  const sddGlassMat = loadTangerangPbrMaterial('office_facade', 2, 2, {
    roughness: 0.20,
    metalness: 0.45,
    hasEmissive: true,
    emissiveIntensity: 0.24,
    nightEmissive: 1.15,
  });
  const sddSideMat = loadTangerangPbrMaterial('concrete_wall', 2, 2, { roughness: 0.85, tint: 0xd8dde4 });
  const sddAlumMat = new THREE.MeshStandardMaterial({ color: 0x2c323b, roughness: 0.34, metalness: 0.58 });
  const sddCanopyGlass = new THREE.MeshPhysicalMaterial({
    color: 0x9ec6e2,
    roughness: 0.12,
    metalness: 0.25,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.84,
  });

  loadGlbPrototype('sdd-office.glb')
    .then((proto) => {
      const sddMesh = proto.clone(true);
      sddMesh.traverse((o) => {
        if (!o.isMesh || !o.material) return;
        o.layers.enable(3);
        const mn = o.material.name || '';
        if (mn === 'BlueCurtainGlass') o.material = sddGlassMat;
        else if (mn === 'ConcreteSide') o.material = sddSideMat;
        else if (mn === 'CharcoalAlum') o.material = sddAlumMat;
        else if (mn === 'FrostedCanopy') o.material = sddCanopyGlass;
      });
      sddCompound.add(sddMesh);
    })
    .catch(() => {});

  // Corporate SDD) swoosh crown logo sign + entrance lobby nameplate
  const sddCrownLogo = new THREE.Mesh(
    new THREE.PlaneGeometry(7.9, 1.42),
    new THREE.MeshStandardMaterial({
      map: makeSddCorporateLogoTexture(),
      roughness: 0.3,
      emissive: 0xffffff,
      emissiveIntensity: 0.18,
    })
  );
  sddCrownLogo.position.set(0, 15.65, 4.44);
  const sddDoorPlaque = new THREE.Mesh(
    new THREE.PlaneGeometry(6.8, 0.78),
    new THREE.MeshStandardMaterial({
      map: makeSignTexture(['PT SWADHARMA DUTA DATA · JL. DEWI SARTIKA NO. 262'], '#102f54', '#ffffff', 512, 64),
      roughness: 0.35,
    })
  );
  sddDoorPlaque.position.set(0, 3.35, 5.58);

  // Potted lobby dracaena/palm planters flanking the ground entrance (like sdd_ref.jpeg)
  for (const px of [-4.1, 4.1]) {
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.32, 0.65, 12), sddAlumMat);
    pot.position.set(px, 0.45, 4.9);
    sddCompound.add(pot, buildOrganicTropicalTree(px, 0.75, 4.9, 0.45, Math.abs(px * 10)));
  }

  // White Security Guardhouse (Pos Satpam No. 262) + Wide Open Gate Pillars + Blue "← SDD)" Sign + Red Booth + Bollards!
  const postWhite = new THREE.MeshStandardMaterial({ color: 0xedeff4, roughness: 0.78 });
  const guardHouse = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.75, 2.4), postWhite);
  guardHouse.position.set(14.8, 1.38, 12.6);
  const guardRoof = new THREE.Mesh(new THREE.ConeGeometry(2.05, 0.75, 4), sddAlumMat);
  guardRoof.rotation.y = Math.PI / 4;
  guardRoof.position.set(14.8, 3.12, 12.6);
  const guardWin = new THREE.Mesh(new THREE.BoxGeometry(2.48, 0.95, 1.6), sddGlassMat);
  guardWin.position.set(14.8, 1.65, 12.6);
  const gPostL = new THREE.Mesh(new THREE.BoxGeometry(1.05, 2.55, 1.05), postWhite);
  gPostL.position.set(-15.5, 1.28, 12.6);

  // Iconic Blue Arrow Sign "← SDD)" & Red Street Booth + Yellow-Black Bollards from Dewi Sartika photo!
  const blueArrowSign = new THREE.Mesh(
    new THREE.BoxGeometry(1.75, 0.62, 0.10),
    new THREE.MeshStandardMaterial({ map: makeSignTexture(['◄ SDD )', 'NO. 262'], '#0b5cab', '#ffffff', 256, 96) })
  );
  blueArrowSign.position.set(13.6, 1.15, 14.2);
  const signLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.1, 8), sddAlumMat);
  signLeg.position.set(13.6, 0.55, 14.2);

  const redBooth = new THREE.Mesh(
    new THREE.BoxGeometry(1.05, 2.25, 1.05),
    new THREE.MeshStandardMaterial({ color: 0xc62828, roughness: 0.45 })
  );
  redBooth.position.set(17.4, 1.12, 13.8);
  for (const bx of [16.2, 17.4, 18.6]) {
    const bol = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.07, 0.72, 10),
      new THREE.MeshStandardMaterial({ color: 0xf5b700, roughness: 0.4 })
    );
    bol.position.set(bx, 0.36, 14.8);
    sddCompound.add(bol);
  }

  sddCompound.add(sddCrownLogo, sddDoorPlaque, guardHouse, guardRoof, guardWin, gPostL, blueArrowSign, signLeg, redBooth);
  // Leave the central approach open from the curb to the mission bay.
  for (const side of [-1, 1]) {
    const fence = new THREE.Mesh(new THREE.BoxGeometry(9,0.72,0.35), sddSideMat);
    fence.position.set(side * 11,0.36,24);
    sddCompound.add(fence, buildOrganicTropicalTree(side * 16,0,22,0.9,side+3));
  }
  enableMirrorLayer(sddCompound);
  placeOnLoop(sddCompound, S_SDD, -37);
  streamer.getChunk(S_SDD).add(sddCompound);

  // Flanking Neighbors & Across-Street Commercial Buildings around SDD (per MAP-LAYOUT.md!)
  const sddLeftNeighbor = buildSculptedCommercialBuilding({ facadeFolder: 'neighbor_left_facade', width: 19.5, height: 14.2, depth: 11 });
  placeOnLoop(sddLeftNeighbor, wrapLoopS(S_SDD - 34), -19.2);
  streamer.getChunk(S_SDD - 34).add(sddLeftNeighbor);

  const sddRightNeighbor = buildSculptedCommercialBuilding({ facadeFolder: 'neighbor_right_facade', width: 19.5, height: 14.5, depth: 11 });
  placeOnLoop(sddRightNeighbor, wrapLoopS(S_SDD + 34), -19.2);
  streamer.getChunk(S_SDD + 34).add(sddRightNeighbor);

  const azkoBldg = buildSculptedCommercialBuilding({
    facadeFolder: 'azko_facade',
    v3Facade: true,
    width: 24,
    height: 17,
    depth: 11,
    emissiveIntensity: 0.90,
    nightEmissive: 1.45,
  });
  placeOnLoop(azkoBldg, S_SDD, 26);
  streamer.getChunk(S_SDD).add(azkoBldg);

  // (D) Gang Perumahan Cipondoh Makmur (Directly connected after SDD!)
  //     Houses set back cleanly at perp = +-11.2m -> fence at +-7.2m (1.8m clear outside +-5.4m road!)
  const warung = enableMirrorLayer(createPhotoReliefFacade({
    url: './textures/refs/warung_kelapa.jpg',
    width: 11.2, height: 4.6, depth: 5.2, relief: 0.52, bodyColor: 0x8f9690,
  }));
  placeOnLoop(warung, S_WARUNG_KELAPA, -11.0);
  streamer.getChunk(S_WARUNG_KELAPA).add(warung);

  // Cipondoh Makmur Gate Arch (Gapura) + Security Post (Pos Satpam Komplek per MAP-LAYOUT-TANGERANG.md)
  const gapura = new THREE.Group();
  const gapRed = new THREE.MeshStandardMaterial({ color: 0xb82824, roughness: 0.55 });
  const gapWall = loadTangerangPbrMaterial('concrete_wall', 1, 1, { roughness: 0.85 });
  const gpL = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.52, 5.0, 12), gapRed); gpL.position.set(-6.4, 2.5, 0);
  const gpR = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.52, 5.0, 12), gapRed); gpR.position.set(6.4, 2.5, 0);
  const gpBeam = new THREE.Mesh(
    new THREE.BoxGeometry(13.8, 1.15, 0.62),
    new THREE.MeshStandardMaterial({ map: makeSignTexture(['PERUMAHAN CIPONDOH MAKMUR', 'KOTA TANGERANG · BANTEN'], '#a61c1c', '#ffffff', 512, 112) })
  );
  gpBeam.position.set(0, 4.85, 0);
  const posKomplek = new THREE.Mesh(new THREE.BoxGeometry(2.3, 2.6, 2.3), gapWall);
  posKomplek.position.set(-8.2, 1.3, 0);
  const posRoof = new THREE.Mesh(new THREE.ConeGeometry(1.95, 0.8, 4), gapRed);
  posRoof.rotation.y = Math.PI / 4;
  posRoof.position.set(-8.2, 3.0, 0);
  gapura.add(gpL, gpR, gpBeam, posKomplek, posRoof);
  enableMirrorLayer(gapura);
  const gapPt = loopPointAt(S_GAPURA_CIPONDOH, 0);
  gapura.position.set(gapPt.x, 0, gapPt.z);
  gapura.rotation.y = gapPt.yaw;
  streamer.getChunk(S_GAPURA_CIPONDOH).add(gapura);

  const allTrees = [];
  const allPalms = [];
  const allParkedBikes = [];

  for (const side of [-1, 1]) {
    let lastPt = null;
    for (let s = ALLEY_S_START + 18; s <= ALLEY_S_END - 22; s += 3) {
      if (side < 0 && Math.abs(s - S_WARUNG_KELAPA) < 14) continue;
      const lat = side * 11.2;
      const cand = loopPointAt(s, lat);
      if (!lastPt || Math.hypot(cand.x - lastPt.x, cand.z - lastPt.z) >= 15.6) {
        const house = buildIndonesianResidentialHouse({
          width: 11.2,
          twoStory: Math.round(s) % 2 === 0,
          seed: Math.round(s + side * 77),
        });
        placeOnLoop(house, s, lat);
        streamer.getChunk(s).add(house);
        lastPt = cand;
        const tp = loopPointAt(s + 5, side * 6.7);
        allTrees.push({ x: tp.x, y: 0.04, z: tp.z, scale: 0.86 });
      }
    }
  }

  // (E) Cikokol Paralel Pocket (s = S_PARALEL) & Photoreal Tangcity Mall Complex (s = S_TANGCITY)
  grp.add(
    buildCourtyardSlab(S_PARALEL, 42, 15.8, lotAspMat),
    buildEntryChevronSign(S_PARALEL, -10.2, '↙ KANTONG PARKIR RUKO CIKOKOL'),
    buildCourtyardSlab(S_TANGCITY, 52, 26.0, lotAspMat),
    buildEntryChevronSign(S_TANGCITY, -10.2, '↙ PLAZA TANGCITY MALL · SERONG 45°')
  );

  const tangAtrium = new THREE.Group();
  const tcFacadeMat = loadTangerangPbrMaterial('tangcity_mall_facade', 2, 1, {
    roughness: 0.52,
    hasEmissive: true,
    emissiveIntensity: 0.35,
    nightEmissive: 1.35,
  });
  const tcEntranceMat = loadTangerangPbrMaterial('tangcity_glass_entrance', 1, 1, {
    roughness: 0.18,
    metalness: 0.30,
    hasEmissive: true,
    emissiveIntensity: 0.40,
    nightEmissive: 1.4,
  });
  const tcSideMat = loadTangerangPbrMaterial('concrete_wall', 2, 2, { roughness: 0.85, tint: 0xe8e2d5 });
  const glassAtriumMat = new THREE.MeshPhysicalMaterial({
    color: 0x1e4262,
    roughness: 0.08,
    metalness: 0.48,
    clearcoat: 1.0,
    emissive: 0xffc978,
    emissiveIntensity: 0.22,
  });
  registerDynamicEmissive(glassAtriumMat, 1.2);

  // Curved multi-tiered Mall wings + Oval Glass Atrium Rotunda + Grand Drop-Off Canopy (non-blocky!)
  const wL = new THREE.Mesh(new THREE.BoxGeometry(20, 17.5, 12), [tcSideMat, tcSideMat, tcSideMat, tcSideMat, tcFacadeMat, tcSideMat]);
  wL.position.set(-18, 8.75, -5.5);
  wL.rotation.y = 0.08;
  const wR = new THREE.Mesh(new THREE.BoxGeometry(20, 17.5, 12), [tcSideMat, tcSideMat, tcSideMat, tcSideMat, tcFacadeMat, tcSideMat]);
  wR.position.set(18, 8.75, -5.5);
  wR.rotation.y = -0.08;
  const entrancePortal = new THREE.Mesh(new THREE.BoxGeometry(15.5, 8.5, 3.2), [tcSideMat, tcSideMat, tcSideMat, tcSideMat, tcEntranceMat, tcSideMat]);
  entrancePortal.position.set(0, 4.25, -1.2);
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(9.8, 10.4, 19.2, 28), glassAtriumMat);
  cyl.position.set(0, 9.6, -4.5);
  cyl.scale.z = 0.58;
  const domeRing = new THREE.Mesh(new THREE.TorusGeometry(9.9, 0.38, 10, 28), sddAlumMat);
  domeRing.rotation.x = Math.PI / 2;
  domeRing.scale.y = 0.58;
  domeRing.position.set(0, 19.2, -4.5);
  const dropCanopy = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 16.5, 16, 1, false, 0, Math.PI * 0.5), sddCanopyGlass);
  dropCanopy.rotation.z = Math.PI / 2;
  dropCanopy.position.set(0, 4.4, 0.6);

  const tcSign = new THREE.Mesh(
    new THREE.BoxGeometry(24, 2.4, 0.4),
    new THREE.MeshStandardMaterial({
      map: makeSignTexture(['TANGCITY MALL · TANGERANG', 'GRAND LOBBY & PARKIR UTAMA'], '#163c6e', '#ffdf9e', 512, 112),
      emissive: 0x1d4b8a,
      emissiveIntensity: 0.55,
    })
  );
  tcSign.position.set(0, 17.6, 0.8);
  tangAtrium.add(wL, wR, entrancePortal, cyl, domeRing, dropCanopy, tcSign, createContactShadow(54, 12, 0.016));
  enableMirrorLayer(tangAtrium);
  placeOnLoop(tangAtrium, S_TANGCITY, -27.2);
  streamer.getChunk(S_TANGCITY).add(tangAtrium);

  // Across from Tangcity Mall: sculpted commercial office row
  const tangAcross = buildSculptedCommercialBuilding({ facadeFolder: 'across_street_facade', width: 26, height: 15.2, depth: 12 });
  placeOnLoop(tangAcross, S_TANGCITY, 19.6);
  streamer.getChunk(S_TANGCITY).add(tangAcross);

  // (F) Jalan Raya 3 Overhead Lane-Change Gates + Turnout Bay + Bundaran Stage 11
  grp.add(
    buildCourtyardSlab(S_HWY_PARK, 44, 16.5, lotAspMat),
    buildEntryChevronSign(S_HWY_PARK, -10.2, '↙ TELUK PARKIR JALAN RAYA'),
    buildCourtyardSlab(S_STAGE11, 48, 24.5, pavMat),
    buildEntryChevronSign(S_STAGE11, -10.2, '↙ BUNDARAN TAMAN KOTA · STAGE 11')
  );

  const hwyGates = [];
  [
    { s: S_HWY_G1, perp: -5.2, text: 'TENGAH' },
    { s: S_HWY_G2, perp: -2.4, text: 'KANAN' },
    { s: S_HWY_G3, perp: -8.0, text: 'KIRI' },
  ].forEach((gd, gi) => {
    const g = new THREE.Group();
    const pMat = new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.5, metalness: 0.6 });
    const pL = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.12, 4.6, 8), pMat); pL.position.set(-2.1, 2.3, 0);
    const pR = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.12, 4.6, 8), pMat); pR.position.set(2.1, 2.3, 0);
    const barMat = new THREE.MeshStandardMaterial({ color: 0x2fe05c, emissive: 0x1d9e42, emissiveIntensity: 0.8 });
    const bar = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.28, 0.18), barMat); bar.position.y = 4.55;
    const board = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 1.15),
      new THREE.MeshStandardMaterial({ map: makeSignTexture([`JALUR ${gd.text}`, `CHECKPOINT ${gi + 1}/3`], '#1450a0', '#ffffff', 384, 136), side: THREE.DoubleSide })
    );
    board.position.set(0, 3.75, 0);
    const veilMat = new THREE.MeshBasicMaterial({ color: 0x2fe05c, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide });
    const veil = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 4.3), veilMat); veil.position.y = 2.15;
    g.add(pL, pR, bar, board, veil);
    enableMirrorLayer(g);
    const pt = loopPointAt(gd.s, gd.perp);
    g.position.set(pt.x, 0, pt.z);
    g.rotation.y = pt.yaw;
    grp.add(g);
    hwyGates.push({ group: g, s: gd.s, perp: gd.perp, barMat, veilMat });
  });

  const stageIslandPt = loopPointAt(S_STAGE11 - 2, -16.2);
  const islandGrp = new THREE.Group();
  const islBase = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.75, 0.55, 36), kanstinMat);
  islBase.position.y = 0.275;
  const islTop = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.3, 0.16, 36), grassMat);
  islTop.position.y = 0.58;
  islandGrp.add(islBase, islTop, buildOrganicTropicalTree(0, 0.62, 0, 1.15, 11));
  enableMirrorLayer(islandGrp);
  islandGrp.position.set(stageIslandPt.x, 0, stageIslandPt.z);
  streamer.getChunk(S_STAGE11).add(islandGrp);

  // 6. Populate Arterial Streetwall with Varied Sculpted Rukos & Photoreal Tangerang Commercial Facades!
  const rukoUrls = [
    './textures/tangerang/shophouse_ruko/basecolor.jpg',
    './textures/landmarks/ruko_kuliner_padang.jpg',
    './textures/refs/ruko_dewisartika.jpg',
    './textures/tangerang/across_street_facade/basecolor.jpg',
  ];
  const neighborFolders = ['neighbor_left_facade', 'neighbor_right_facade', 'across_street_facade'];

  for (const side of [-1, 1]) {
    let lastRukoPt = null;
    let rIdx = 0;
    for (let s = 30; s < LOOP_LEN - 25; s += 4) {
      if (isInAlleySector(s)) continue;
      const testPt = loopPointAt(s, side * 19.0);
      // Keep PGC 3-Story Mall garage footprint clear!
      if (testPt.x > -40 && testPt.x < 38 && testPt.z > -30 && testPt.z < 30) continue;
      if (side < 0 && isLeftGapAtS(s, 15)) continue;
      // Skip spots already occupied by custom hero landmarks
      if (side < 0 && (Math.abs(loopDeltaS(s,S_RSUD)) < 26 || Math.abs(loopDeltaS(s, S_SDD)) < 48)) continue;
      if (side > 0 && (
        Math.abs(loopDeltaS(s, S_RSUD - 65)) < 28 ||
        Math.abs(loopDeltaS(s, S_RSUD)) < 26 ||
        Math.abs(loopDeltaS(s, S_PGC_GATE + 24)) < 30 ||
        Math.abs(loopDeltaS(s, S_SDD)) < 20 ||
        Math.abs(loopDeltaS(s, S_TANGCITY)) < 24
      )) continue;

      if (!lastRukoPt || Math.hypot(testPt.x - lastRukoPt.x, testPt.z - lastRukoPt.z) >= 22.8) {
        // Strict Global Roadway Clearance Guard: verify this building footprint never intrudes near ANY road segment!
        const rChk = projectToLoop(testPt.x, testPt.z);
        if (Math.abs(rChk.perp) < roadHalfWidthAtS(rChk.s) + 7.2) continue;

        let bldg;
        if (rIdx % 4 === 3) {
          bldg = buildSculptedCommercialBuilding({
            facadeFolder: neighborFolders[(rIdx + (side > 0 ? 1 : 0)) % neighborFolders.length],
            width: 18.8,
            height: 12.2 + (rIdx % 3) * 1.6,
            depth: 10.2,
          });
        } else {
          bldg = buildLayeredIndonesianRukoRow({
            url: rukoUrls[(rIdx + (side > 0 ? 1 : 0)) % rukoUrls.length],
            width: 18.6,
            height: 9.8 + (rIdx % 3) * 1.1,
            seed: rIdx * 7 + (side > 0 ? 3 : 1),
          });
        }
        placeOnLoop(bldg, s, side * 19.4);
        streamer.getChunk(s).add(bldg);
        lastRukoPt = testPt;
        rIdx++;

        const bp = loopPointAt(s, side * 14.8);
        allParkedBikes.push({ x: bp.x, y: 0.14, z: bp.z, ry: bp.yaw + 0.3 });

        if (rIdx % 2 === 0) {
          const tp = loopPointAt(s + 9, side * 12.8);
          if (s > ALLEY_S_END && s < S_HWY_START + 80) allPalms.push({ x: tp.x, y: 0.12, z: tp.z, scale: 1.12 });
          else allTrees.push({ x: tp.x, y: 0.12, z: tp.z, scale: 1.05 });
        }
      }
    }
  }

  buildGlobalInstancedTropicalTrees(grp, allTrees);
  buildGlobalInstancedPalmTrees(grp, allPalms);
  buildGlobalInstancedParkedScooters(grp, allParkedBikes);

  // ============================================================================
  // 7. MOUNT PERMANENT PARKED CARS ACROSS EVERY PARKING LOT (Point 3 — With Global Road-Lane Clearance Guard!)
  // ============================================================================
  const permanentParked = [];
  PERMANENT_PARKED_SPECS.forEach((pk, idx) => {
    const inMallGarage = (pk.y || 0) > 0.2 || (pk.x > -35.2 && pk.x < 33.5 && pk.z > -24.5 && pk.z < 24.5);
    if (!inMallGarage) {
      // Never allow an outdoor parked car to sit on any active roadway lane!
      const chk = projectToLoop(pk.x, pk.z);
      if (Math.abs(chk.perp) < roadHalfWidthAtS(chk.s) + 1.6) return;
    }
    const prof = IDM_PROFILES[pk.type] || IDM_PROFILES.mpv;
    const mesh = buildIndonesianVehicle(pk.type, pk.variant ?? idx);
    mesh.position.set(pk.x, pk.y || 0, pk.z);
    mesh.rotation.y = pk.a;
    if (inMallGarage) {
      grp.add(mesh);
    } else {
      const prj = projectToLoop(pk.x, pk.z);
      streamer.getChunk(prj.s).add(mesh);
    }
    permanentParked.push({
      x: pk.x,
      y: pk.y || 0,
      z: pk.z,
      a: pk.a,
      hw: Math.max(0.78, prof.halfW - 0.04),
      hd: Math.max(1.75, prof.len * 0.5 - 0.05),
      mesh,
      type: pk.type,
    });
  });

  streamer.attachAll(grp);

  // ============================================================================
  // 8. REALISTIC INDONESIAN TRAFFIC + DYNAMIC CONGESTION ("MACET") ZONES + ZERO ALLEY LANE-JUMP BUG!
  // ============================================================================
  const trafficAgents = [];
  const arterialFwdLanes = [-5.2, -7.85, -3.85, -6.55];
  const arterialRevLanes = [5.2, 7.85, 3.85];

  // 3 Authentic Indonesian Periodic Traffic Jam ("Macet") Hotspots along the loop!
  const CONGESTION_ZONES = [
    { id: 'dewi_jpo', label: 'Macet JPO Dewi Sartika', sStart: wrapLoopS(S_SPBU - 12), sEnd: wrapLoopS(S_JPO + 44), phase: 0.0, crawlV: 2.1 },
    { id: 'sdd_gate', label: 'Padat Gerbang SDD 262', sStart: wrapLoopS(S_SDD - 52), sEnd: wrapLoopS(S_SDD + 18), phase: 2.1, crawlV: 2.3 },
    { id: 'tangcity_lobby', label: 'Macet Lobby Tangcity', sStart: wrapLoopS(S_PARALEL - 10), sEnd: wrapLoopS(S_TANGCITY + 30), phase: 4.2, crawlV: 1.9 },
  ];

  function isSInArc(s, sA, sB) {
    if (sA <= sB) return s >= sA && s <= sB;
    return s >= sA || s <= sB;
  }

  function getActiveCongestionZones() {
    return CONGESTION_ZONES.map(cz => {
      const count = trafficAgents.filter(ag => ag.v < 5 && isSInArc(ag.s, cz.sStart, cz.sEnd)).length;
      return { ...cz, severity: count >= 8 ? 2 : count >= 4 ? 1 : 0 };
    });
  }

  const arterialArc = LOOP_LEN - (ALLEY_S_END - ALLEY_S_START + 76);
  function mapArterialFractionToS(frac) {
    const d = (frac % 1) * arterialArc;
    return wrapLoopS(S_UTURN_POST_ALLEY + 10 + d);
  }

  // IMPORTANT FIX FOR ALLEY MOTORCYCLE BUG:
  // - Full-loop vehicles (`arterialOnly = false`) ALWAYS have `homeLat = -2.35` (or `+2.35`), matching the Cipondoh alley lane 1:1 -> ZERO sudden lateral lane jumps at the mouth of the alley!
  // - Multi-lane arterial vehicles (`arterialOnly = true`, outer lanes -3.85..-7.85) stay strictly on wide arterials; if player is watching the alley entrance, they yield calmly at the pre-alley turn pocket instead of swerving into the alley or teleporting in front of the camera!
  const FULL_LOOP_FWD = 14;
  const ARTERIAL_FWD = 28;
  const FULL_LOOP_REV = 8;
  const ARTERIAL_REV = 14;

  for (let i = 0; i < FULL_LOOP_FWD + ARTERIAL_FWD; i++) {
    const isFullLoop = i < FULL_LOOP_FWD;
    const type = pickIndonesianType(i, true);
    const prof = IDM_PROFILES[type] || IDM_PROFILES.lcgc;
    const mesh = buildIndonesianVehicle(type, i);
    grp.add(mesh);
    const homeLat = isFullLoop
      ? (prof.isScooter && i % 2 === 1 ? -2.65 : -2.30)
      : arterialFwdLanes[i % arterialFwdLanes.length];
    const initS = isFullLoop
      ? ((i + 0.25) / FULL_LOOP_FWD) * LOOP_LEN
      : i - FULL_LOOP_FWD < 12 ? wrapLoopS(S_SDD - 52 + (i - FULL_LOOP_FWD) * 4)
      : mapArterialFractionToS((i - FULL_LOOP_FWD) / ARTERIAL_FWD);
    trafficAgents.push({
      id: i,
      type,
      prof,
      mesh,
      dir: 1,
      arterialOnly: !isFullLoop,
      homeLat,
      lat: homeLat,
      s: initS,
      v: prof.v0 * 0.72,
      v0: prof.v0 * (0.88 + (i % 6) * 0.045),
      accelSmooth: 0,
      waitBehindPlayerSec: 0,
      knockX: 0,
      knockZ: 0,
      knockVX: 0,
      knockVZ: 0,
      knockYaw: 0,
      knockYawVel: 0,
      stunTimer: 0,
    });
  }

  for (let i = 0; i < FULL_LOOP_REV + ARTERIAL_REV; i++) {
    const isFullLoop = i < FULL_LOOP_REV;
    const type = pickIndonesianType(i + 5, true);
    const prof = IDM_PROFILES[type] || IDM_PROFILES.lcgc;
    const mesh = buildIndonesianVehicle(type, i + 70);
    grp.add(mesh);
    const homeLat = isFullLoop
      ? 2.35
      : arterialRevLanes[i % arterialRevLanes.length];
    const initS = isFullLoop
      ? ((i + 0.4) / FULL_LOOP_REV) * LOOP_LEN
      : mapArterialFractionToS(((i - FULL_LOOP_REV) + 0.5) / ARTERIAL_REV);
    trafficAgents.push({
      id: 100 + i,
      type,
      prof,
      mesh,
      dir: -1,
      arterialOnly: !isFullLoop,
      homeLat,
      lat: homeLat,
      s: initS,
      v: prof.v0 * 0.72,
      v0: prof.v0 * (0.88 + (i % 5) * 0.045),
      accelSmooth: 0,
      waitBehindPlayerSec: 0,
      knockX: 0,
      knockZ: 0,
      knockVX: 0,
      knockVZ: 0,
      knockYaw: 0,
      knockYawVel: 0,
      stunTimer: 0,
    });
  }

  function syncAgentWorldPose(ag) {
    const pt = loopPointAt(ag.s, ag.lat);
    ag.mesh.position.set(pt.x + ag.knockX, 0, pt.z + ag.knockZ);
    const baseYaw = ag.dir > 0 ? pt.yaw : pt.yaw + Math.PI;
    ag.mesh.rotation.y = baseYaw + ag.knockYaw;
  }

  /**
   * Guarantees ZERO NPC cars/scooters within `minRadius` meters of the player on any spawn/respawn! (Point 1)
   */
  function clearSpawnZone(px, pz, minRadius = 32) {
    const proj = projectToLoop(px, pz);
    let shiftIdx = 0;
    for (const ag of trafficAgents) {
      ag.knockX = 0; ag.knockZ = 0; ag.knockVX = 0; ag.knockVZ = 0;
      ag.knockYaw = 0; ag.knockYawVel = 0; ag.stunTimer = 0;
      ag.waitBehindPlayerSec = 0;

      const pt = loopPointAt(ag.s, ag.lat);
      const dist = Math.hypot(pt.x - px, pt.z - pz);
      const dsAbs = Math.abs(loopDeltaS(proj.s, ag.s));
      if (dist < minRadius || dsAbs < minRadius) {
        shiftIdx++;
        let safeS = wrapLoopS(proj.s + ag.dir * (minRadius + 24 + shiftIdx * 11.5));
        if (ag.arterialOnly && safeS >= S_UTURN_PRE_ALLEY - 6 && safeS <= S_UTURN_POST_ALLEY + 6) {
          safeS = wrapLoopS(S_UTURN_POST_ALLEY + 22 + shiftIdx * 9.5);
        }
        ag.s = safeS;
        ag.v = ag.v0 * 0.65;
      }
      syncAgentWorldPose(ag);
    }
  }

  // Latest traffic interaction snapshot with Passing-Driver Spatial Stereo Pan & POV info!
  const interactionReport = {
    nearestDist: Infinity,
    nearestIsScooter: false,
    nearestType: 'lcgc',
    nearestPan: 0,          // -1.0 left of player .. +1.0 right of player
    nearestZone: 'sekitar', // 'kiri' | 'kanan' | 'belakang' | 'depan'
    nearestAgentId: -1,
    passingByDist: Infinity,
    passingByPan: 0,
    passingByIsScooter: false,
    passingByType: 'grab_ojol',
    passingByAgentId: -1,
    urgentBrakeBehind: false,
    urgentAgentId: -1,
    urgentIsScooter: false,
    urgentPan: 0,
    blockedImpatient: false,
    blockedAgentId: -1,
    blockedIsScooter: false,
    blockedWaitSec: 0,
    blockedPan: 0,
    playerSlowMoving: false,
    playerWrongWay: false,
    wrongWayDist: Infinity,
    wrongWayPan: 0,
    wrongWayIsScooter: false,
    wrongWayType: 'lcgc',
    nearCollisionTtc: Infinity,
    nearCollisionDist: Infinity,
    nearCollisionPan: 0,
    nearCollisionIsScooter: false,
    nearCollisionType: 'lcgc',
    scooterSqueezing: false,
    scooterSqueezePan: 0,
    scooterSqueezeDist: Infinity,
    scooterSqueezeType: 'grab_ojol',
    playerPerp: -4.8,
    playerInParkingLot: false,
    playerLateralVel: 0,
    inTrafficJam: false,
    aheadClearForPlayer: true,
    nearbySlowCount: 0,
    crossedRed: false,
    waitingAtRedLight: false,
  };

  // ============================================================================
  // 4 INDONESIAN APILL TRAFFIC LIGHT INTERSECTIONS (Randomized Red/Yellow/Green)
  // ============================================================================
  const tlPoleMat = new THREE.MeshStandardMaterial({ color: 0x353b42, roughness: 0.55, metalness: 0.55 });
  const tlBandMat = new THREE.MeshStandardMaterial({ color: 0xf2b705, roughness: 0.6 });
  const tlBoxMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.72, metalness: 0.25 });
  const tlStripeMat = new THREE.MeshStandardMaterial({ color: 0xf2f4f7, roughness: 0.88, polygonOffset: true, polygonOffsetFactor: -3 });

  const TL_RED_ON = new THREE.Color(4.2, 0.14, 0.08);
  const TL_RED_OFF = new THREE.Color(0x280c0a);
  const TL_YEL_ON = new THREE.Color(3.8, 2.35, 0.1);
  const TL_YEL_OFF = new THREE.Color(0x2a2008);
  const TL_GRN_ON = new THREE.Color(0.14, 3.6, 0.48);
  const TL_GRN_OFF = new THREE.Color(0x0b2514);

  function buildApiHead(redMat, yelMat, grnMat) {
    const head = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.44, 1.24, 0.34), tlBoxMat);
    head.add(box);
    const mats = [redMat, yelMat, grnMat];
    for (let i = 0; i < 3; i++) {
      const ly = 0.38 - i * 0.38;
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.135, 14), mats[i]);
      lens.position.set(0, ly, 0.175);
      head.add(lens);
      const visor = new THREE.Mesh(
        new THREE.CylinderGeometry(0.15, 0.15, 0.18, 12, 1, true, -Math.PI * 0.5, Math.PI),
        tlBoxMat
      );
      visor.rotation.x = Math.PI * 0.5;
      visor.rotation.z = Math.PI * 0.5;
      visor.position.set(0, ly + 0.02, 0.25);
      head.add(visor);
    }
    return head;
  }

  function createTrafficLightIntersection(id, name, sAnchor) {
    const hw = roadHalfWidthAtS(sAnchor);
    const redMat = new THREE.MeshBasicMaterial({ color: TL_GRN_OFF.clone(), toneMapped: false });
    const yelMat = new THREE.MeshBasicMaterial({ color: TL_YEL_OFF.clone(), toneMapped: false });
    const grnMat = new THREE.MeshBasicMaterial({ color: TL_GRN_ON.clone(), toneMapped: false });

    const tlGroup = new THREE.Group();
    for (const dir of [1, -1]) {
      const poleLat = dir > 0 ? -(hw + 0.55) : (hw + 0.55);
      const gantry = new THREE.Group();

      // Main vertical pole + yellow/black reflective safety band
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 5.9, 10), tlPoleMat);
      pole.position.y = 2.95;
      gantry.add(pole);
      for (const by of [0.55, 1.05]) {
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.22, 10), tlBandMat);
        band.position.y = by;
        gantry.add(band);
      }

      // Cantilever arm extending over the traffic lanes
      const armLen = Math.min(5.8, hw * 0.58);
      const armDir = dir > 0 ? 1 : -1;
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.095, armLen, 8), tlPoleMat);
      arm.rotation.z = Math.PI * 0.5;
      arm.position.set(armDir * armLen * 0.5, 5.55, 0);
      gantry.add(arm);

      // Overhead signal head + secondary lower pole head facing oncoming traffic
      // Facing dir=+1 traffic (moving -Z in local placeOnLoop frame) means lenses point +Z (default head front)
      // Facing dir=-1 traffic (moving +Z in local frame) means rotate head by PI around Y
      const faceYaw = dir > 0 ? 0 : Math.PI;
      const overheadHead = buildApiHead(redMat, yelMat, grnMat);
      overheadHead.position.set(armDir * (armLen - 0.8), 5.35, 0);
      overheadHead.rotation.y = faceYaw;
      gantry.add(overheadHead);

      const sideHead = buildApiHead(redMat, yelMat, grnMat);
      sideHead.position.set(armDir * 0.36, 3.65, 0);
      sideHead.rotation.y = faceYaw;
      gantry.add(sideHead);

      placeOnLoop(gantry, sAnchor, poleLat);
      tlGroup.add(gantry);
    }

    // Crisp white stop lines (both directions) & zebra crossing at sAnchor
    const stopLinePlus = new THREE.Mesh(new THREE.PlaneGeometry(hw - 0.7, 0.58), tlStripeMat);
    stopLinePlus.rotation.x = -Math.PI * 0.5;
    placeOnLoop(stopLinePlus, wrapLoopS(sAnchor - 3.2), -(hw * 0.5 + 0.15));
    stopLinePlus.position.y = 0.032;
    tlGroup.add(stopLinePlus);

    const stopLineMinus = new THREE.Mesh(new THREE.PlaneGeometry(hw - 0.7, 0.58), tlStripeMat);
    stopLineMinus.rotation.x = -Math.PI * 0.5;
    placeOnLoop(stopLineMinus, wrapLoopS(sAnchor + 3.2), hw * 0.5 + 0.15);
    stopLineMinus.position.y = 0.032;
    tlGroup.add(stopLineMinus);

    const zebraCount = Math.max(6, Math.floor((hw * 2 - 1.2) / 1.35));
    for (let zi = 0; zi < zebraCount; zi++) {
      const zLat = -(hw - 1.0) + (zi / (zebraCount - 1)) * (hw * 2 - 2.0);
      if (Math.abs(zLat) < 0.55) continue;
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 2.75), tlStripeMat);
      bar.rotation.x = -Math.PI * 0.5;
      placeOnLoop(bar, sAnchor, zLat);
      bar.position.y = 0.03;
      tlGroup.add(bar);
    }

    // Enable Layer 3 so traffic lights are visible in POV rear/side mirrors
    tlGroup.traverse((obj) => { if (obj.isMesh) obj.layers.enable(3); });
    streamer.getChunk(sAnchor).add(tlGroup);

    const initRed = Math.random() < 0.5;
    const tl = {
      id,
      name,
      s: sAnchor,
      stopSPlus: wrapLoopS(sAnchor - 3.4),
      stopSMinus: wrapLoopS(sAnchor + 3.4),
      state: initRed ? 'red' : 'green',
      lastVisualState: '',
      timer: 7 + Math.random() * 6,
      greenDur: 13 + Math.random() * 7,
      yellowDur: 2.5,
      redDur: 9 + Math.random() * 5,
      playerApproachSeeded: false,
      lastPlayerGapPlus: null,
      lastPlayerGapMinus: null,
      redMat,
      yelMat,
      grnMat,
    };
    return tl;
  }

  const trafficLights = [
    createTrafficLightIntersection('tl_jpo', 'Simpang JPO Dewi Sartika', wrapLoopS(S_JPO - 18)),
    createTrafficLightIntersection('tl_rsud', 'Simpang RSUD Budhi Asih', wrapLoopS(S_RSUD + 14)),
    createTrafficLightIntersection('tl_cikokol', 'Simpang Cikokol Hasyim Ashari', wrapLoopS(S_PARALEL - 38)),
    createTrafficLightIntersection('tl_arteri', 'Simpang Jalan Raya Arteri', wrapLoopS(S_HWY_START + 22)),
  ];

  function syncTrafficLightVisuals(tl) {
    if (tl.lastVisualState === tl.state) return;
    tl.lastVisualState = tl.state;
    tl.redMat.color.copy(tl.state === 'red' ? TL_RED_ON : TL_RED_OFF);
    tl.yelMat.color.copy(tl.state === 'yellow' ? TL_YEL_ON : TL_YEL_OFF);
    tl.grnMat.color.copy(tl.state === 'green' ? TL_GRN_ON : TL_GRN_OFF);
  }
  trafficLights.forEach(syncTrafficLightVisuals);

  function stepTrafficLights(cdt, playerProj, inParkingLot) {
    interactionReport.crossedRed = false;
    interactionReport.waitingAtRedLight = false;

    for (const tl of trafficLights) {
      tl.timer -= cdt;
      if (tl.timer <= 0) {
        if (tl.state === 'green') {
          tl.state = 'yellow';
          tl.timer = tl.yellowDur;
        } else if (tl.state === 'yellow') {
          tl.state = 'red';
          tl.redDur = 9 + Math.random() * 5;
          tl.timer = tl.redDur;
        } else {
          tl.state = 'green';
          tl.greenDur = 13 + Math.random() * 7;
          tl.timer = tl.greenDur;
        }
      }

      if (playerProj && !inParkingLot) {
        const onPlusSide = playerProj.perp < 0;
        const dAhead = onPlusSide
          ? loopDeltaS(playerProj.s, tl.stopSPlus)
          : -loopDeltaS(playerProj.s, tl.stopSMinus);

        // Randomize Red vs Green as player approaches a fresh traffic light (55m..105m away)
        if (dAhead > 55 && dAhead < 105 && !tl.playerApproachSeeded) {
          tl.playerApproachSeeded = true;
          if (Math.random() < 0.52) {
            tl.state = 'red';
            tl.timer = 7.5 + Math.random() * 5.5;
          } else {
            tl.state = 'green';
            tl.timer = 11 + Math.random() * 7;
          }
        } else if (dAhead < -30 || dAhead > 140) {
          tl.playerApproachSeeded = false;
        }

        if (tl.state === 'red' && dAhead > -1.5 && dAhead < 32) {
          interactionReport.waitingAtRedLight = true;
        }

        const prevGap = onPlusSide ? tl.lastPlayerGapPlus : tl.lastPlayerGapMinus;
        if (tl.state === 'red' && prevGap !== null && prevGap > 0 && prevGap < 4.5 && dAhead <= 0 && dAhead > -4.5) {
          interactionReport.crossedRed = true;
        }
        if (onPlusSide) {
          tl.lastPlayerGapPlus = dAhead;
          tl.lastPlayerGapMinus = null;
        } else {
          tl.lastPlayerGapMinus = dAhead;
          tl.lastPlayerGapPlus = null;
        }
      } else {
        tl.lastPlayerGapPlus = null;
        tl.lastPlayerGapMinus = null;
      }

      syncTrafficLightVisuals(tl);
    }
  }
  function stepClosedLoopTraffic(dt, playerState, tSec = 0) {
    const cdt = Math.min(0.05, Math.max(0, dt));
    if (cdt <= 0) return;

    let playerProj = null;
    let playerAlongFwd = 0;
    let playerLatVel = 0;
    let pFwdX = 0, pFwdZ = -1, pRightX = 1, pRightZ = 0;
    let isPlayerWrongWay = false;
    let inParkingLot = false;
    if (playerState && (playerState.y || 0) < 0.7) {
      playerProj = projectToLoop(playerState.x, playerState.z);
      pFwdX = -Math.sin(playerState.a || 0);
      pFwdZ = -Math.cos(playerState.a || 0);
      pRightX = Math.cos(playerState.a || 0);
      pRightZ = -Math.sin(playerState.a || 0);
      playerAlongFwd = (playerState.v || 0) * (pFwdX * playerProj.road.tx + pFwdZ * playerProj.road.tz);
      playerLatVel = (playerState.v || 0) * (pFwdX * playerProj.road.rx + pFwdZ * playerProj.road.rz);
      const hwHere = roadHalfWidthAtS(playerProj.s);
      inParkingLot = Math.abs(playerProj.perp) > hwHere;
      if (Math.abs(playerProj.perp) < hwHere + 0.5) {
        if ((playerProj.perp > 0.85 && playerAlongFwd > 1.8) ||
            (playerProj.perp < -0.85 && playerAlongFwd < -1.8 && (playerState.v || 0) > 1.5)) {
          isPlayerWrongWay = true;
        }
      }
    } else if (playerState && (playerState.y || 0) >= 0.7) {
      inParkingLot = true;
    }

    interactionReport.nearestDist = Infinity;
    interactionReport.passingByDist = Infinity;
    interactionReport.urgentBrakeBehind = false;
    interactionReport.blockedImpatient = false;
    interactionReport.playerWrongWay = isPlayerWrongWay;
    interactionReport.wrongWayDist = Infinity;
    interactionReport.nearCollisionTtc = Infinity;
    interactionReport.nearCollisionDist = Infinity;
    interactionReport.scooterSqueezing = false;
    interactionReport.scooterSqueezeDist = Infinity;
    interactionReport.playerPerp = playerProj ? playerProj.perp : -4.8;
    interactionReport.playerInParkingLot = inParkingLot;
    stepTrafficLights(cdt, playerProj, inParkingLot);
    interactionReport.blockedWaitSec = 0;
    interactionReport.playerLateralVel = playerLatVel;
    let nearbySlowCount = 0;
    let aheadClearForPlayer = true;

    for (const ag of trafficAgents) {
      // Decay crash knockback & smoothly return struck vehicle to exact default lane + forward heading!
      const hasKnock =
        ag.stunTimer > 0 ||
        Math.abs(ag.knockVX) > 0.004 ||
        Math.abs(ag.knockVZ) > 0.004 ||
        Math.abs(ag.knockYawVel) > 0.004 ||
        Math.abs(ag.knockX) > 0.004 ||
        Math.abs(ag.knockZ) > 0.004 ||
        Math.abs(ag.knockYaw) > 0.004;
      if (hasKnock) {
        ag.stunTimer = Math.max(0, ag.stunTimer - cdt);
        ag.knockX += ag.knockVX * cdt;
        ag.knockZ += ag.knockVZ * cdt;
        ag.knockYaw += ag.knockYawVel * cdt;
        while (ag.knockYaw > Math.PI) ag.knockYaw -= Math.PI * 2;
        while (ag.knockYaw < -Math.PI) ag.knockYaw += Math.PI * 2;
        const damp = Math.exp(-5.0 * cdt);
        ag.knockVX *= damp;
        ag.knockVZ *= damp;
        ag.knockYawVel *= damp;
        if (Math.abs(ag.knockVX) < 0.005) ag.knockVX = 0;
        if (Math.abs(ag.knockVZ) < 0.005) ag.knockVZ = 0;
        if (Math.abs(ag.knockYawVel) < 0.005) ag.knockYawVel = 0;

        if (ag.stunTimer > 0) {
          ag.v = Math.max(0, ag.v - 9.0 * cdt);
          syncAgentWorldPose(ag);
          continue;
        }

        const rec = Math.exp(-4.6 * cdt);
        ag.knockX *= rec;
        ag.knockZ *= rec;
        ag.knockYaw *= rec;
        if (Math.abs(ag.knockX) < 0.01) ag.knockX = 0;
        if (Math.abs(ag.knockZ) < 0.01) ag.knockZ = 0;
        if (Math.abs(ag.knockYaw) < 0.01) ag.knockYaw = 0;
      }

      // Arterial-only multi-lane vehicles NEVER enter the narrow Cipondoh alley and NEVER jump lanes or teleport near the player!
      // - When far out of sight (> 135m from player AND destination > 135m from player), they portal-wrap across the alley cleanly.
      // - When player is near the alley entrance (<= 135m), they calmly decelerate & hold at the pre-alley turn line instead of swerving into the alley!
      let bestGap = Infinity;
      let leaderV = ag.v0;
      let followingPlayer = false;

      if (ag.arterialOnly) {
        const dToPlayer = playerState ? Math.hypot(ag.mesh.position.x - playerState.x, ag.mesh.position.z - playerState.z) : 999;
        if (ag.dir > 0) {
          const distToGate = loopDeltaS(ag.s, S_UTURN_PRE_ALLEY);
          if (distToGate > -18 && distToGate < 32) {
            const dstS = wrapLoopS(S_UTURN_POST_ALLEY + 14 + (ag.id % 8) * 10.5);
            const dstPt = loopPointAt(dstS, ag.homeLat);
            const dstToPlayer = playerState ? Math.hypot(dstPt.x - playerState.x, dstPt.z - playerState.z) : 999;
            if (dToPlayer > 135 && dstToPlayer > 135 && distToGate <= 2) {
              ag.s = dstS;
            }
          }
        } else {
          const distToGate = -loopDeltaS(ag.s, S_UTURN_POST_ALLEY);
          if (distToGate > -18 && distToGate < 32) {
            const dstS = wrapLoopS(S_UTURN_PRE_ALLEY - 14 - (ag.id % 8) * 10.5);
            const dstPt = loopPointAt(dstS, ag.homeLat);
            const dstToPlayer = playerState ? Math.hypot(dstPt.x - playerState.x, dstPt.z - playerState.z) : 999;
            if (dToPlayer > 135 && dstToPlayer > 135 && distToGate <= 2) {
              ag.s = dstS;
            }
          }
        }
      }

      const inAlley = isInAlleySector(ag.s);
      // Full-loop vehicles already have homeLat ~ +-2.35 so targetLat shift is <= 0.3m (zero abrupt lane swerving!)
      const targetLat = inAlley ? (ag.dir > 0 ? -2.35 : 2.35) : ag.homeLat;
      ag.lat += (targetLat - ag.lat) * Math.min(1, cdt * 2.2);
      if (ag.dir > 0) ag.lat = Math.min(-1.3, ag.lat);
      else ag.lat = Math.max(1.3, ag.lat);

      const latTol = inAlley ? 2.1 : (ag.prof.isScooter ? 1.18 : 1.85);

      for (const other of trafficAgents) {
        if (other === ag || other.dir !== ag.dir) continue;
        if (Math.abs(other.lat - ag.lat) > latTol) continue;
        const ds = loopDeltaS(ag.s, other.s) * ag.dir;
        if (ds > 0 && ds < 130) {
          const gap = ds - (ag.prof.len * 0.5 + other.prof.len * 0.5);
          if (gap < bestGap) {
            bestGap = gap;
            leaderV = other.v;
          }
        }
      }

      let relPan = 0;
      if (playerProj) {
        const dxW = ag.mesh.position.x - playerState.x;
        const dzW = ag.mesh.position.z - playerState.z;
        const dPlayerWorld = Math.hypot(dxW, dzW);
        const across = dxW * pRightX + dzW * pRightZ;
        const along = dxW * pFwdX + dzW * pFwdZ;
        relPan = Math.max(-0.92, Math.min(0.92, across / Math.max(2.2, dPlayerWorld)));

        if (dPlayerWorld < interactionReport.nearestDist) {
          interactionReport.nearestDist = dPlayerWorld;
          interactionReport.nearestIsScooter = !!ag.prof.isScooter;
          interactionReport.nearestType = ag.type;
          interactionReport.nearestPan = relPan;
          interactionReport.nearestAgentId = ag.id;
          interactionReport.nearestZone =
            Math.abs(across) > Math.abs(along) * 0.65
              ? (across < 0 ? 'kiri' : 'kanan')
              : (along < 0 ? 'belakang' : 'depan');
        }

        // Track active passing vehicle right alongside/overtaking the player (< 14.5m) for authentic passing-driver POV voice!
        if (dPlayerWorld < 14.5 && ag.v > 1.2 && dPlayerWorld < interactionReport.passingByDist) {
          interactionReport.passingByDist = dPlayerWorld;
          interactionReport.passingByPan = relPan;
          interactionReport.passingByIsScooter = !!ag.prof.isScooter;
          interactionReport.passingByType = ag.type;
          interactionReport.passingByAgentId = ag.id;
        }

        // Track oncoming vehicle facing a wrong-way (lawan arah) player (< 22m ahead)!
        if (isPlayerWrongWay && dPlayerWorld < 22 && along > -2.5 && dPlayerWorld < interactionReport.wrongWayDist) {
          interactionReport.wrongWayDist = dPlayerWorld;
          interactionReport.wrongWayPan = relPan;
          interactionReport.wrongWayIsScooter = !!ag.prof.isScooter;
          interactionReport.wrongWayType = ag.type;
        }

        // Track motorcycle lane-filtering / squeezing right beside player's doors (< 2.25m lateral, < 4.2m longitudinal)!
        if (ag.prof.isScooter && Math.abs(across) < 2.25 && Math.abs(along) < 4.2 && ag.v > 2.0) {
          if (dPlayerWorld < interactionReport.scooterSqueezeDist) {
            interactionReport.scooterSqueezing = true;
            interactionReport.scooterSqueezeDist = dPlayerWorld;
            interactionReport.scooterSqueezePan = relPan;
            interactionReport.scooterSqueezeType = ag.type;
          }
        }

        // Track imminent near-collision Time-To-Collision (TTC) when player is closing rapidly toward an NPC ahead!
        if (!inParkingLot && dPlayerWorld < 18 && ag.v > 1) {
          const road = sampleLoop(ag.s);
          const vx = road.tx * ag.v * ag.dir - pFwdX * playerState.v;
          const vz = road.tz * ag.v * ag.dir - pFwdZ * playerState.v;
          const closing = -Math.sign(along) * (vx * pFwdX + vz * pFwdZ);
          if (closing > 1.5) {
            const ttc = (Math.abs(along) - ag.prof.len / 2 - 2.25) / closing;
            const lateral = across + ttc * (vx * pRightX + vz * pRightZ);
            if (ttc > 0 && ttc < 1.45 && Math.abs(lateral) < (ag.prof.isScooter ? 1.15 : 1.65) && ttc < interactionReport.nearCollisionTtc) {
              interactionReport.threatBehind = along < 0;
              interactionReport.threatOncoming = (road.tx * pFwdX + road.tz * pFwdZ) * ag.dir < -0.6;
              interactionReport.nearCollisionTtc = ttc;
              interactionReport.nearCollisionDist = dPlayerWorld;
              interactionReport.nearCollisionPan = relPan;
              interactionReport.nearCollisionIsScooter = !!ag.prof.isScooter;
              interactionReport.nearCollisionType = ag.type;
            }
          }
        }

        if (dPlayerWorld < 28 && ag.v < 3.4) nearbySlowCount++;
        if (along > 1.8 && along < 15.5 && Math.abs(across) < 2.2 && ag.v < 2.6) {
          aheadClearForPlayer = false;
        }

        // Check BOTH current `ag.lat` AND `targetLat` + direct 2D world bumper corridor so NPC motorcycles/cars NEVER rear-end or clip into a stopped player!
        const inSameLaneCorridor =
          Math.abs(playerProj.perp - ag.lat) < 2.32 ||
          Math.abs(playerProj.perp - targetLat) < 2.32;
        if (inSameLaneCorridor) {
          const dsP = loopDeltaS(ag.s, playerProj.s) * ag.dir;
          if (dsP > 0 && dsP < 85) {
            const gapP = dsP - (ag.prof.len * 0.5 + 2.55);
            if (gapP < bestGap) {
              bestGap = gapP;
              leaderV = Math.max(0, playerAlongFwd * ag.dir);
              followingPlayer = true;
            }
          }
        }
        // Direct 2D World-Space Nose-to-Player Bumper Shield (works even when player is angled across lanes or reversing!)
        if (dPlayerWorld < 12.0) {
          const agYaw = ag.mesh.rotation.y;
          const agFx = -Math.sin(agYaw);
          const agFz = -Math.cos(agYaw);
          const agRx = Math.cos(agYaw);
          const agRz = -Math.sin(agYaw);
          const toPx = playerState.x - ag.mesh.position.x;
          const toPz = playerState.z - ag.mesh.position.z;
          const fwdDist = toPx * agFx + toPz * agFz;
          const sideDist = Math.abs(toPx * agRx + toPz * agRz);
          if (fwdDist > 0.2 && sideDist < (ag.prof.halfW + 1.28)) {
            const worldGap = fwdDist - (ag.prof.len * 0.5 + 2.55);
            if (worldGap < bestGap) {
              bestGap = worldGap;
              leaderV = Math.max(0, (pFwdX * agFx + pFwdZ * agFz) * (playerState.v || 0));
              followingPlayer = true;
            }
          }
        }
      }

      // Obey all 4 randomized APILL traffic lights (both directions queue cleanly on Red, drive on Green!)
      for (const tl of trafficLights) {
        if (tl.state === 'green') continue;
        const stopS = ag.dir > 0 ? tl.stopSPlus : tl.stopSMinus;
        const sigGap = loopDeltaS(ag.s, stopS) * ag.dir - ag.prof.len * 0.5;
        const mustStop = tl.state === 'red' ? (sigGap > -0.4 && sigGap < 52) : (sigGap > 7.5 && sigGap < 48);
        if (mustStop && sigGap < bestGap) {
          bestGap = Math.max(0, sigGap);
          leaderV = 0;
        }
      }
      const localV0 = inAlley ? Math.min(ag.v0, 6.2) : ag.v0;
      const rawAcc = computeIdmAcceleration(ag.v, Math.max(0.2, localV0), bestGap, ag.v - leaderV, ag.prof);
      ag.accelSmooth += (rawAcc - ag.accelSmooth) * Math.min(1, cdt * (rawAcc < ag.accelSmooth ? 10 : 6));
      ag.v = Math.max(0, ag.v + ag.accelSmooth * cdt);
      // Hard anti-overlap stop shield: stop cleanly with 0.8–1.8m visible bumper gap, NEVER clipping into player or leader!
      if (bestGap < 0.85) {
        ag.v = 0;
      } else if (bestGap < 2.3) {
        ag.v = Math.min(ag.v, Math.max(0, leaderV * 0.55));
      }
      ag.s = wrapLoopS(ag.s + ag.dir * ag.v * cdt);

      if (followingPlayer && bestGap < 15.5) {
        if (rawAcc < -2.2 && bestGap < 13.5 && ag.v > 1.4 && !interactionReport.urgentBrakeBehind) {
          interactionReport.urgentBrakeBehind = true;
          interactionReport.urgentAgentId = ag.id;
          interactionReport.urgentIsScooter = !!ag.prof.isScooter;
          interactionReport.urgentPan = relPan;
        }
        if (ag.v < 2.2 && bestGap < 9.5) {
          ag.waitBehindPlayerSec += cdt;
          if (ag.waitBehindPlayerSec > 1.45 && ag.waitBehindPlayerSec > interactionReport.blockedWaitSec) {
            interactionReport.blockedImpatient = true;
            interactionReport.blockedAgentId = ag.id;
            interactionReport.blockedIsScooter = !!ag.prof.isScooter;
            interactionReport.blockedWaitSec = ag.waitBehindPlayerSec;
            interactionReport.blockedPan = relPan;
            interactionReport.playerSlowMoving = Math.abs(playerState?.v || 0) > 0.65;
          }
        } else {
          ag.waitBehindPlayerSec = Math.max(0, ag.waitBehindPlayerSec - cdt * 1.5);
        }
      } else {
        ag.waitBehindPlayerSec = Math.max(0, ag.waitBehindPlayerSec - cdt * 2.0);
      }

      syncAgentWorldPose(ag);
      if (ag.mesh.userData.setBraking) ag.mesh.userData.setBraking(ag.accelSmooth < -0.55 || ag.v < 0.2);
      if (ag.mesh.userData.setPitchMorph) {
        ag.mesh.userData.setPitchMorph(Math.max(0, Math.min(1, -ag.accelSmooth * 0.35)));
      }
    }
    interactionReport.nearbySlowCount = nearbySlowCount;
    interactionReport.aheadClearForPlayer = aheadClearForPlayer;
    interactionReport.inTrafficJam = nearbySlowCount >= 4;
  }

  stepClosedLoopTraffic(0.016, null, 0);

  return {
    group: grp,
    loopLength: LOOP_LEN,
    stageIsland: { x: stageIslandPt.x, z: stageIslandPt.z, r: 3.72, s: S_STAGE11 },
    hwyGates,
    agents: trafficAgents,
    permanentParked,
    clearSpawnZone,
    getDistrictNameAt,
    getActiveCongestionZones,
    getTrafficInteractionReport() {
      return interactionReport;
    },
    applyImpactToNearestAgent(px, pz, impVX, impVZ, yawSpin = 0, agentId = null) {
      let bestAg = null;
      let bestD = 7.2;
      for (const ag of trafficAgents) {
        if (!ag.mesh) continue;
        const d = Math.hypot(ag.mesh.position.x - px, ag.mesh.position.z - pz);
        if (ag.id === agentId || (agentId == null && d < bestD)) {
          bestD = d;
          bestAg = ag;
        }
      }
      if (bestAg) {
        const massScale = bestAg.prof.isScooter ? 1.45 : 0.88;
        const dx = bestAg.mesh.position.x - px, dz = bestAg.mesh.position.z - pz;
        const d = Math.hypot(dx,dz) || 1;
        bestAg.knockX += dx/d * 1.2;
        bestAg.knockZ += dz/d * 1.2;
        bestAg.knockVX += (dx/d * 4.5 + impVX * 0.28) * massScale;
        bestAg.knockVZ += (dz/d * 4.5 + impVZ * 0.28) * massScale;
        bestAg.knockYawVel = Math.max(-2.6, Math.min(2.6, bestAg.knockYawVel + yawSpin * massScale));
        bestAg.stunTimer = 1.05;
        syncAgentWorldPose(bestAg);
        return bestAg;
      }
      return null;
    },
    step(dt, playerState, camInfo, qualityTier = 0, activeMode = 'freeroam', hwyStepIdx = 0, tSec = 0) {
      stepClosedLoopTraffic(dt, playerState, tSec);
      streamer.update(camInfo, qualityTier);
      for (const ag of trafficAgents) {
        updateVehicleLOD(ag.mesh, camInfo, qualityTier, ag.v, dt);
      }
      for (const pk of permanentParked) {
        updateVehicleLOD(pk.mesh, camInfo, qualityTier, 0, 0);
      }
      const showGates = activeMode === 'jalanraya';
      hwyGates.forEach((gt, gi) => {
        gt.group.visible = showGates;
        if (showGates) {
          const active = gi === hwyStepIdx;
          const done = gi < hwyStepIdx;
          gt.veilMat.opacity = active ? 0.16 + 0.08 * Math.sin(tSec * 5) : (done ? 0.04 : 0.08);
          gt.barMat.emissiveIntensity = active ? 1.1 + 0.45 * Math.sin(tSec * 5) : (done ? 0.25 : 0.55);
        }
      });
    },
    checkCorridorCollision(outline) {
      for (let i = 0; i < outline.length; i++) {
        const px = outline[i][0];
        const pz = outline[i][1];
        if (px > -35.2 && px < 33.5 && pz > -24.5 && pz < 24.5) continue;
        if (px >= -49.5 && px <= -34.8 && pz >= 14.2 && pz <= 26.3) continue;

        const { s, perp } = projectToLoop(px, pz);
        const hw = roadHalfWidthAtS(s);

        if (perp > hw + 0.16) {
          return isInAlleySector(s) ? 'pagar rumah gang Cipondoh' : 'trotoar seberang';
        }
        if (!isMedianGapAtS(s) && Math.abs(perp) < 0.34) {
          return 'median kanstin';
        }
        if (Math.hypot(px - stageIslandPt.x, pz - stageIslandPt.z) < 3.68) {
          return 'pulau bundar taman';
        }
        let allowedLeft = -(hw + 0.16);
        let pocketLabel = isInAlleySector(s) ? 'pagar rumah gang Cipondoh' : 'trotoar kiri';
        for (const [cS, hSpan, depth, lbl] of LEFT_POCKETS) {
          if (Math.abs(loopDeltaS(s, cS)) <= hSpan) {
            allowedLeft = -depth;
            pocketLabel = `pembatas ${lbl}`;
            break;
          }
        }
        if (perp < allowedLeft) {
          return pocketLabel;
        }
      }
      return null;
    },
    getParkedBoxesNear(px, pz, py = 0) {
      const out = [];
      for (const pk of permanentParked) {
        if (Math.abs(pk.y - py) > 1.65) continue;
        if (Math.abs(pk.x - px) > 9.5 || Math.abs(pk.z - pz) > 9.5) continue;
        out.push({
          x: pk.x,
          z: pk.z,
          hw: pk.hw,
          hd: pk.hd,
          a: pk.a,
          label: 'mobil terparkir',
        });
      }
      return out;
    },
    getVehicleBoxesNear(px, pz) {
      const out = [];
      for (const ag of trafficAgents) {
        if (!ag.mesh) continue;
        const ax = ag.mesh.position.x;
        const az = ag.mesh.position.z;
        if (Math.abs(ax - px) > 9.5 || Math.abs(az - pz) > 9.5) continue;
        out.push({
          x: ax,
          z: az,
          speed: ag.v,
          agentId: ag.id,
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
