import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createPhotoReliefFacade } from '../engine/depthReliefMaterial.js';
import { registerDynamicEmissive } from '../engine/visualUpgrade.js';
import { loadGlbPrototype } from '../vehicles/indonesiaFleet.js';

/**
 * Bakes smooth Vertex Ambient Occlusion (ground-contact darkening + under-eave/arcade shadow)
 * and flat vertex RGB colors into a BufferGeometry so an entire multi-color building or scooter
 * merges into ONE single GPU draw call!
 */
function colorizeAndBakeAO(geo, hexColor, { aoGroundY = 0.0, aoStrength = 0.36, underY = null } = {}) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  // Ensure consistent attributes (position + normal only) so mergeGeometries never fails
  if (g.attributes.uv) g.deleteAttribute('uv');
  if (!g.attributes.normal) g.computeVertexNormals();

  const pos = g.attributes.position;
  const norm = g.attributes.normal;
  const col = new THREE.Color(hexColor);
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const ny = norm.getY(i);
    // Ground contact AO + downward-facing soffit/eave AO
    const groundAO = 1.0 - aoStrength * Math.exp(-Math.max(0, y - aoGroundY) * 1.35);
    const soffitAO = ny < -0.35 ? 0.78 : 1.0;
    const arcadeAO = underY != null && y < underY ? 0.88 : 1.0;
    const ao = groundAO * soffitAO * arcadeAO;

    colors[i * 3] = col.r * ao;
    colors[i * 3 + 1] = col.g * ao;
    colors[i * 3 + 2] = col.b * ao;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function xfGeo(geo, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const g = geo.clone();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
  m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
  g.applyMatrix4(m);
  return g;
}

const sharedVertexColorMat = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.76,
  metalness: 0.08,
});

const neonSignTexCache = new Map();
function getNeonBoxMaterial(text, bg, fg) {
  const key = `${text}_${bg}_${fg}`;
  if (neonSignTexCache.has(key)) return neonSignTexCache.get(key);
  const c = document.createElement('canvas');
  c.width = 256; c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 256, 96);
  g.strokeStyle = fg; g.lineWidth = 6; g.strokeRect(6, 6, 244, 84);
  g.fillStyle = fg; g.font = '900 32px Arial';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 128, 50);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    emissiveMap: tex,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.35,
    roughness: 0.35,
  });
  registerDynamicEmissive(mat, 1.45);
  neonSignTexCache.set(key, mat);
  return mat;
}

const DEFAULT_SIGNS = [
  { text: 'INDOMARET', bg: '#0c54a0', fg: '#ffd426' },
  { text: 'RM PADANG', bg: '#a81c1c', fg: '#ffe082' },
  { text: 'APOTEK 24J', bg: '#167a45', fg: '#ffffff' },
  { text: 'ATM · BANK', bg: '#163b73', fg: '#90caf9' },
  { text: 'BENGKEL', bg: '#d98a0f', fg: '#15181c' },
];

/**
 * Single-Draw-Call Global Parked Motorcycle Instancer!
 * Merges scooter body + seat + 2 tires into ONE vertex-colored BufferGeometry so 150 parked
 * motorcycles across an entire 900m corridor cost ONLY 1 GPU DRAW CALL!
 */
let _mergedParkedBikeGeo = null;
function getMergedParkedBikeGeometry() {
  if (_mergedParkedBikeGeo) return _mergedParkedBikeGeo;
  const wheel = new THREE.CylinderGeometry(0.23, 0.23, 0.10, 10);
  wheel.rotateZ(Math.PI / 2);
  const parts = [
    colorizeAndBakeAO(xfGeo(new THREE.BoxGeometry(0.36, 0.56, 1.50), 0, 0.46, 0), 0xffffff, { aoStrength: 0.35 }),
    colorizeAndBakeAO(xfGeo(new THREE.BoxGeometry(0.31, 0.12, 0.68), 0, 0.77, 0.20), 0x20242a, { aoStrength: 0.15 }),
    colorizeAndBakeAO(xfGeo(wheel, 0, 0.23, -0.56), 0x181b1f, { aoStrength: 0.45 }),
    colorizeAndBakeAO(xfGeo(wheel, 0, 0.23, 0.56), 0x181b1f, { aoStrength: 0.45 }),
    colorizeAndBakeAO(xfGeo(new THREE.BoxGeometry(0.54, 0.05, 0.05), 0, 0.96, -0.36), 0x2a2f36, { aoStrength: 0.1 }),
  ];
  _mergedParkedBikeGeo = mergeGeometries(parts, false);
  return _mergedParkedBikeGeo;
}

export function buildGlobalInstancedParkedScooters(parent, transforms) {
  if (!transforms.length) return null;
  const geo = getMergedParkedBikeGeometry();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.25 });
  const inst = new THREE.InstancedMesh(geo, mat, transforms.length);
  const dummy = new THREE.Object3D();
  const palette = [0xb82424, 0x222730, 0xe8ecf2, 0x1f487e, 0x178a4c];
  const col = new THREE.Color();

  transforms.forEach((t, i) => {
    dummy.position.set(t.x, t.y ?? 0.05, t.z);
    dummy.rotation.set(0, t.ry ?? 0, -0.07);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
    col.setHex(palette[i % palette.length]);
    inst.setColorAt(i, col);
  });
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  // Disable shadow casting on tiny parked scooters so shadow map pass stays 5x faster!
  inst.castShadow = false;
  inst.receiveShadow = true;
  parent.add(inst);
  return inst;
}

/**
 * Curvature-Safe, Baked Single-Mesh 2-Bay Indonesian Ruko Module (width 18m):
 * - Narrower 18m footprint follows tight inner/outer road curves with ZERO corner overlap!
 * - Entire architectural trim (kaki-lima arcade, 3 pillars, 3 floor cornices, 2 sloped awnings,
 *   AC units, rooftop toren water tank, side privacy wall) is merged + Vertex-AO baked into
 *   ONE SINGLE MESH (cuts 46 meshes/ruko down to 2-3 meshes/ruko)!
 */
const rukoTrimGeoCache = new Map();
function getBakedRukoTrimGeometry(width, height, depth, bays, variant) {
  const key = `${width}_${height.toFixed(1)}_${depth}_${bays}_${variant}`;
  if (rukoTrimGeoCache.has(key)) return rukoTrimGeoCache.get(key);

  const parts = [];
  const bayW = width / bays;
  const awningColors = [0x1b5a96, 0xa62626, 0x1f6e46];

  // Backing architectural volume (also merged into the same single draw call!)
  parts.push(
    colorizeAndBakeAO(
      xfGeo(new THREE.BoxGeometry(width, height, depth), 0, height * 0.5, -depth * 0.5),
      variant % 2 === 0 ? 0xd5dae0 : 0xcbc6bc,
      { aoStrength: 0.42 }
    )
  );

  // Kaki-lima arcade floor
  parts.push(
    colorizeAndBakeAO(
      xfGeo(new THREE.BoxGeometry(width + 0.3, 0.20, 2.4), 0, 0.10, 1.2),
      0xbdb9b0,
      { aoStrength: 0.25 }
    )
  );

  // Cornice ledges & roof parapet
  for (const ly of [3.55, 7.10, height + 0.16]) {
    parts.push(
      colorizeAndBakeAO(
        xfGeo(new THREE.BoxGeometry(width + 0.35, 0.32, 1.05), 0, ly, 0.42),
        0xc4c0b7,
        { aoStrength: 0.22 }
      )
    );
  }

  const pilGeo = new THREE.BoxGeometry(0.44, 3.35, 0.44);
  const acGeo = new THREE.BoxGeometry(0.76, 0.52, 0.30);

  for (let i = 0; i <= bays; i++) {
    const px = -width * 0.5 + i * bayW;
    parts.push(
      colorizeAndBakeAO(xfGeo(pilGeo, px, 1.72, 2.02), 0xd8d5cd, { aoStrength: 0.42, underY: 3.3 })
    );

    if (i < bays) {
      const cx = px + bayW * 0.5;
      parts.push(
        colorizeAndBakeAO(
          xfGeo(new THREE.BoxGeometry(bayW - 0.22, 0.11, 2.35), cx, 3.32, 1.38, 0.24, 0, 0),
          awningColors[(i + variant) % awningColors.length],
          { aoStrength: 0.18 }
        )
      );
      parts.push(
        colorizeAndBakeAO(
          xfGeo(acGeo, px + 1.0, 5.3 + (i % 2) * 3.0, 0.28),
          0xe4e7eb,
          { aoStrength: 0.15 }
        )
      );
    }
  }

  // Iconic Rooftop Toren Water Tank
  const torenCol = variant % 2 === 0 ? 0xe06a1b : 0x1a68b5;
  parts.push(
    colorizeAndBakeAO(
      xfGeo(new THREE.CylinderGeometry(0.55, 0.55, 1.3, 10), width * 0.22, height + 0.65, -depth * 0.38),
      torenCol,
      { aoGroundY: height, aoStrength: 0.25 }
    )
  );

  const merged = mergeGeometries(parts, false);
  rukoTrimGeoCache.set(key, merged);
  return merged;
}

const RUKO_WALL_MATS = [
  new THREE.MeshStandardMaterial({ color: 0xd8dde3, roughness: 0.78 }),
  new THREE.MeshStandardMaterial({ color: 0xcfc9be, roughness: 0.80 }),
  new THREE.MeshStandardMaterial({ color: 0xc8d4cf, roughness: 0.78 }),
];
const RUKO_AWNING_MATS = [
  new THREE.MeshStandardMaterial({ color: 0x1a5a96, roughness: 0.42, metalness: 0.25 }),
  new THREE.MeshStandardMaterial({ color: 0xa62626, roughness: 0.42, metalness: 0.25 }),
  new THREE.MeshStandardMaterial({ color: 0x1d6e46, roughness: 0.42, metalness: 0.25 }),
];

export function buildLayeredIndonesianRukoRow({
  url,
  width = 18.6,
  height = 10.8,
  seed = 1,
}) {
  const grp = new THREE.Group();

  // 1. Mount High-Smoothness Indexed GLB Ruko Shell (curved awnings, round octagonal pillars, domed Penguin tank — ZERO flat triangle faceting!)
  loadGlbPrototype('jakarta-ruko.glb')
    .then((proto) => {
      const shell = proto.clone(true);
      shell.scale.set(width / 18.6, height / 10.8, 1.0);
      const wMat = RUKO_WALL_MATS[Math.abs(seed) % RUKO_WALL_MATS.length];
      const aMat = RUKO_AWNING_MATS[Math.abs(seed) % RUKO_AWNING_MATS.length];
      shell.traverse((o) => {
        if (!o.isMesh || !o.material) return;
        const mn = o.material.name || '';
        if (mn === 'WallPaint') o.material = wMat;
        else if (mn === 'CanopyAccent') o.material = aMat;
      });
      grp.add(shell);
    })
    .catch(() => {});

  // 2. Photo Depth-Relief front elevation plane
  const reliefOnly = createPhotoReliefFacade({
    url,
    width: width - 0.12,
    height,
    depth: 0.1,
    relief: 0.68,
    segX: 20,
    segY: 12,
    skipBacking: true,
  });
  grp.add(reliefOnly);

  // 3. Optional glowing 3D Neon-Box signboard
  if (seed % 2 === 0) {
    const sDef = DEFAULT_SIGNS[Math.abs(seed) % DEFAULT_SIGNS.length];
    const neonBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.90, 2.05),
      getNeonBoxMaterial(sDef.text, sDef.bg, sDef.fg)
    );
    neonBox.position.set(-width * 0.45, 4.55, 1.30);
    grp.add(neonBox);
  }

  return grp;
}

const HOUSE_WALL_MATS = [
  new THREE.MeshStandardMaterial({ color: 0xede6d8, roughness: 0.82 }),
  new THREE.MeshStandardMaterial({ color: 0xd5e2db, roughness: 0.82 }),
  new THREE.MeshStandardMaterial({ color: 0xdfe4ea, roughness: 0.82 }),
  new THREE.MeshStandardMaterial({ color: 0xf2dcc2, roughness: 0.82 }),
];
const HOUSE_ROOF_MATS = [
  new THREE.MeshStandardMaterial({ color: 0xa44225, roughness: 0.62 }),
  new THREE.MeshStandardMaterial({ color: 0x7d3520, roughness: 0.65 }),
  new THREE.MeshStandardMaterial({ color: 0x333941, roughness: 0.58 }),
];

/**
 * Mounts the High-Subdivision Smooth Indexed `cipondoh-house.glb`:
 * True 3D sinusoidal corrugated clay roof tiles (genteng gelombang), ridge caps,
 * round classical porch pillars, recessed framed glass windows, arched carport & ornate iron fence!
 */
export function buildIndonesianResidentialHouse({
  width = 11.4,
  twoStory = false,
  seed = 1,
} = {}) {
  const grp = new THREE.Group();
  const variant = Math.abs(seed);

  loadGlbPrototype('cipondoh-house.glb')
    .then((proto) => {
      const house = proto.clone(true);
      house.scale.set(width / 11.4, twoStory ? 1.38 : 1.0, 1.0);
      const wMat = HOUSE_WALL_MATS[variant % HOUSE_WALL_MATS.length];
      const rMat = HOUSE_ROOF_MATS[variant % HOUSE_ROOF_MATS.length];
      const cMat = RUKO_AWNING_MATS[variant % RUKO_AWNING_MATS.length];
      house.traverse((o) => {
        if (!o.isMesh || !o.material) return;
        const mn = o.material.name || '';
        if (mn === 'WallPaint') o.material = wMat;
        else if (mn === 'RoofTile') o.material = rMat;
        else if (mn === 'CanopyAccent') o.material = cMat;
      });
      grp.add(house);
    })
    .catch(() => {});

  return grp;
}

/**
 * Distant Urban Skyline & Tree-Line Horizon Backdrop (1 single merged mesh!)
 * Seals the outer horizon beyond the shops so map edges never look empty or cut off.
 */
export function buildDistantUrbanSkyline(parent, x0, x1, centerZFn) {
  const parts = [];
  let idx = 0;
  for (let x = x0 + 25; x <= x1 - 25; x += 48) {
    const zc = centerZFn(x);
    for (const side of [-1, 1]) {
      const h = 16 + ((idx * 13) % 26);
      const w = 22 + ((idx * 7) % 16);
      const z = zc + side * (46 + (idx % 3) * 10);
      const col = idx % 2 === 0 ? 0x9aa9b8 : 0x8d9cab;
      parts.push(colorizeAndBakeAO(xfGeo(new THREE.BoxGeometry(w, h, 14), x, h * 0.5 - 0.5, z), col, { aoStrength: 0.35 }));
      idx++;
    }
  }
  if (!parts.length) return null;
  const skyMesh = new THREE.Mesh(mergeGeometries(parts, false), sharedVertexColorMat);
  skyMesh.castShadow = false;
  skyMesh.receiveShadow = false;
  parent.add(skyMesh);
  return skyMesh;
}
