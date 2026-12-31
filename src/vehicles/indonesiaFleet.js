import * as THREE from 'three';
import { createContactShadow } from '../engine/visualUpgrade.js';
import { getProjectedCarTextures, createTrafficImpostor } from './assetAtlas.js';

/**
 * Clean standalone binary glTF 2.0 (.glb) loader + prototype cache
 * supporting both the 5 Blender-optimized *-low.glb models and our new sculpted
 * angkot-low.glb, lcgc-low.glb, and scooter-rider.glb models!
 */
const glbProtoCache = new Map();
const COMPONENT_ARRAY = {
  5120: Int8Array,
  5121: Uint8Array,
  5122: Int16Array,
  5123: Uint16Array,
  5125: Uint32Array,
  5126: Float32Array,
};
const TYPE_SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function parseBinaryGLB(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('Invalid GLB header');
  const jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  let bin = null;
  const off = 20 + jsonLen;
  if (off + 8 <= buf.byteLength) {
    const binLen = dv.getUint32(off, true);
    bin = new Uint8Array(buf, off + 8, binLen);
  }

  function getAccessor(idx) {
    const acc = json.accessors[idx];
    const bv = json.bufferViews[acc.bufferView];
    const Arr = COMPONENT_ARRAY[acc.componentType];
    const itemSize = TYPE_SIZE[acc.type] || 1;
    const byteOffset = bin.byteOffset + (bv.byteOffset || 0) + (acc.byteOffset || 0);
    const count = acc.count * itemSize;
    const stride = bv.byteStride || 0;
    if (!stride || stride === itemSize * Arr.BYTES_PER_ELEMENT) {
      return { array: new Arr(bin.buffer, byteOffset, count), itemSize, normalized: !!acc.normalized };
    }
    const out = new Arr(count);
    const elemBytes = Arr.BYTES_PER_ELEMENT;
    const view = new DataView(bin.buffer, byteOffset);
    for (let i = 0; i < acc.count; i++) {
      for (let k = 0; k < itemSize; k++) {
        const b = i * stride + k * elemBytes;
        out[i * itemSize + k] =
          elemBytes === 4 ? view.getFloat32(b, true) :
          elemBytes === 2 ? view.getUint16(b, true) : view.getUint8(b);
      }
    }
    return { array: out, itemSize, normalized: !!acc.normalized };
  }

  const matCache = {};
  function getMat(idx) {
    if (idx == null) return new THREE.MeshStandardMaterial({ color: 0xcccccc });
    if (matCache[idx]) return matCache[idx];
    const m = (json.materials && json.materials[idx]) || {};
    const pbr = m.pbrMetallicRoughness || {};
    const bc = pbr.baseColorFactor || [1, 1, 1, 1];
    const params = {
      color: new THREE.Color(bc[0], bc[1], bc[2]),
      metalness: pbr.metallicFactor != null ? pbr.metallicFactor : 0.25,
      roughness: pbr.roughnessFactor != null ? pbr.roughnessFactor : 0.45,
    };
    if (m.emissiveFactor) {
      params.emissive = new THREE.Color().fromArray(m.emissiveFactor);
      params.emissiveIntensity = 1.0;
    }
    const mat = new THREE.MeshStandardMaterial({ ...params, side: THREE.DoubleSide });
    mat.name = m.name || '';
    matCache[idx] = mat;
    return mat;
  }

  function buildNode(nIdx) {
    const node = json.nodes[nIdx];
    const obj = new THREE.Group();
    obj.name = node.name || '';
    if (node.mesh != null) {
      const meshDef = json.meshes[node.mesh];
      for (const prim of meshDef.primitives || []) {
        const geo = new THREE.BufferGeometry();
      const attrs = prim.attributes || {};
      if (attrs.POSITION != null) {
        const d = getAccessor(attrs.POSITION);
        geo.setAttribute('position', new THREE.BufferAttribute(d.array, 3));
      }
      if (prim.targets && prim.targets.length > 0 && prim.targets[0].POSITION != null) {
        const basePos = geo.getAttribute('position');
        const delta = getAccessor(prim.targets[0].POSITION);
        const targetArr = new Float32Array(basePos.array.length);
        for (let mi = 0; mi < targetArr.length; mi++) {
          targetArr[mi] = basePos.array[mi] + delta.array[mi];
        }
        geo.morphAttributes.position = [new THREE.BufferAttribute(targetArr, 3)];
      }
        if (attrs.NORMAL != null) {
          const dn = getAccessor(attrs.NORMAL);
          geo.setAttribute('normal', new THREE.BufferAttribute(dn.array, 3));
        }
        if (attrs.TEXCOORD_0 != null) {
          const dt = getAccessor(attrs.TEXCOORD_0);
          geo.setAttribute('uv', new THREE.BufferAttribute(dt.array, 2));
        }
        if (attrs.COLOR_0 != null) {
          const dc = getAccessor(attrs.COLOR_0);
          if (dc.itemSize === 4) {
            const div = dc.normalized ? (dc.array instanceof Uint16Array ? 65535 : dc.array instanceof Uint8Array ? 255 : 1) : 1;
            const rgb = new Float32Array((dc.array.length / 4) * 3);
            for (let ci = 0, co = 0; ci < dc.array.length; ci += 4, co += 3) {
              rgb[co] = dc.array[ci] / div;
              rgb[co + 1] = dc.array[ci + 1] / div;
              rgb[co + 2] = dc.array[ci + 2] / div;
            }
            geo.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
          } else {
            geo.setAttribute('color', new THREE.BufferAttribute(dc.array, dc.itemSize, dc.normalized));
          }
        }
        if (prim.indices != null) {
          const di = getAccessor(prim.indices);
          geo.setIndex(new THREE.BufferAttribute(di.array, 1));
        }
        if (!geo.getAttribute('normal')) geo.computeVertexNormals();
        let mat = getMat(prim.material);
        if (attrs.COLOR_0 != null && !mat.vertexColors) {
          mat = mat.clone();
          mat.vertexColors = true;
          mat.name = ((json.materials && json.materials[prim.material]) || {}).name || '';
        }
        const mesh = new THREE.Mesh(geo, mat);
        if (geo.morphAttributes.position) mesh.updateMorphTargets();
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        obj.add(mesh);
      }
    }
    if (node.matrix) {
      const m4 = new THREE.Matrix4().fromArray(node.matrix);
      m4.decompose(obj.position, obj.quaternion, obj.scale);
    } else {
      if (node.translation) obj.position.fromArray(node.translation);
      if (node.rotation) obj.quaternion.fromArray(node.rotation);
      if (node.scale) obj.scale.fromArray(node.scale);
    }
    for (const c of node.children || []) obj.add(buildNode(c));
    return obj;
  }

  const root = new THREE.Group();
  const sceneDef = json.scenes[json.scene || 0];
  for (const n of sceneDef.nodes || []) root.add(buildNode(n));

  // Center visual bounding box to (0, 0, 0) on ground plane (fixes Alphard Z offset!)
  const bb = new THREE.Box3().setFromObject(root);
  const ctr = bb.getCenter(new THREE.Vector3());
  const wrap = new THREE.Group();
  root.position.set(root.position.x - ctr.x, root.position.y - bb.min.y, root.position.z - ctr.z);
  wrap.add(root);
  return wrap;
}

export function loadGlbPrototype(filename) {
  if (glbProtoCache.has(filename)) return glbProtoCache.get(filename);
  const p = fetch(`./models/${filename}`)
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status} loading ${filename}`);
      return r.arrayBuffer();
    })
    .then(parseBinaryGLB);
  glbProtoCache.set(filename, p);
  return p;
}

const FLEET_GLB_FILES = [
  'prius-low.glb',
  'civic2023-low.glb',
  'civic2015-low.glb',
  'alphard-low.glb',
  'angkot-low.glb',
  'lcgc-low.glb',
  'scooter-rider.glb',
  'sdd-office.glb',
];
export function preloadFleetGlbs() {
  return Promise.allSettled(FLEET_GLB_FILES.map((f) => loadGlbPrototype(f)));
}

// Shared Clearcoat automotive paint cache so identical colors share 1 GPU material!
const clearcoatPaintCache = new Map();
function getClearcoatPaint(hexStr, roughness = 0.22, metalness = 0.45) {
  const key = `${hexStr}_${roughness}_${metalness}`;
  if (clearcoatPaintCache.has(key)) return clearcoatPaintCache.get(key);
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(hexStr),
    roughness,
    metalness,
    clearcoat: 0.72,
    clearcoatRoughness: 0.18,
    envMapIntensity: 1.25,
    side: THREE.DoubleSide,
  });
  clearcoatPaintCache.set(key, mat);
  return mat;
}

const shared = {
  headMat: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.85, 1.72, 1.42), toneMapped: false, side: THREE.DoubleSide }),
  tailIdleMat: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.95, 0.06, 0.06), toneMapped: false, side: THREE.DoubleSide }),
  tailBrakeMat: new THREE.MeshBasicMaterial({ color: new THREE.Color(5.2, 0.16, 0.10), toneMapped: false, side: THREE.DoubleSide }),
  glassMat: new THREE.MeshPhysicalMaterial({
    color: 0x0b1520,
    roughness: 0.06,
    metalness: 0.38,
    clearcoat: 1.0,
    envMapIntensity: 1.45,
    side: THREE.DoubleSide,
  }),
  trimMat: new THREE.MeshStandardMaterial({ color: 0x16191f, roughness: 0.62, metalness: 0.18, side: THREE.DoubleSide }),
  alloyRimMat: new THREE.MeshStandardMaterial({ color: 0xbec5ce, roughness: 0.28, metalness: 0.78, side: THREE.DoubleSide }),
  whiteRimMat: new THREE.MeshStandardMaterial({ color: 0xf2f5f8, roughness: 0.25, metalness: 0.55, side: THREE.DoubleSide }),
};

function makeDecalTex(text, bg, fg, w = 256, h = 56) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = fg; g.font = '900 30px Arial';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 1);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const DECAL_SPECS = {
  bluebird: ['BLUE BIRD', '#0b4ea2', '#ffffff'],
  evtaxi: ['e-TAXI EV', '#0fb5ba', '#ffffff'],
  m16: ['M16 · CAWANG', '#f5c518', '#0d2e4d'],
  b02: ['B02 · CIPONDOH', '#f5c518', '#102b4e'],
  benteng: ['SI BENTENG', '#0a6ebd', '#ffffff'],
};
const liveryDecalCache = new Map();
function getLiveryDecal(key) {
  if (!DECAL_SPECS[key]) return null;
  if (liveryDecalCache.has(key)) return liveryDecalCache.get(key);
  const [text, bg, fg] = DECAL_SPECS[key];
  const mat = new THREE.MeshBasicMaterial({ map: makeDecalTex(text, bg, fg) });
  liveryDecalCache.set(key, mat);
  return mat;
}

const CAR_CONFIGS = {
  bluebird: {
    glb: 'prius-low.glb',
    bodyHex: '#0b4ea2',
    accentHex: '#ffffff',
    sideText: 'BLUE BIRD',
    decal: 'bluebird',
    roofCrown: { color: [2.1, 1.65, 0.18], y: 1.49 },
    len: 4.46, w: 1.75, h: 1.47,
  },
  evtaxi: {
    glb: 'civic2023-low.glb',
    bodyHex: '#eef5fb',
    accentHex: '#0fb5ba',
    sideText: 'EV TAXI',
    decal: 'evtaxi',
    roofCrown: { color: [0.18, 1.95, 1.90], y: 1.45 },
    len: 4.52, w: 1.79, h: 1.44,
  },
  yaris: {
    glb: 'civic2015-low.glb',
    bodyHex: '#383f4a',
    whiteRims: true,
    isHatchback: true,
    len: 4.25, w: 1.76, h: 1.46,
  },
  mpv: {
    glb: 'alphard-low.glb',
    bodyHex: '#181c22',
    len: 4.85, w: 1.84, h: 1.88,
  },
  angkot: {
    glb: 'angkot-low.glb',
    bodyHex: '#178fa3',
    accentHex: '#f2b705',
    sideText: 'M16 · CAWANG',
    isAngkot: true,
    len: 3.92, w: 1.70, h: 1.82,
  },
  lcgc: {
    glb: 'lcgc-low.glb',
    bodyHex: '#eceff4',
    isHatchback: true,
    len: 3.70, w: 1.66, h: 1.45,
  },
};

const LCGC_PALETTE = ['#f2f4f8', '#c4cbd4', '#c92626', '#e6b41e', '#26313c'];
const MPV_PALETTE = ['#15181e', '#f3f5f8', '#8c949e', '#3c4652'];
const YARIS_PALETTE = ['#383f4a', '#d62828', '#e8b923', '#dce2e8'];
const ANGKOT_PALETTE = [
  { hex: '#178fa3', decal: 'm16', num: 'M16 · CAWANG' },
  { hex: '#1c6ab0', decal: 'b02', num: 'B02 · CIPONDOH' },
  { hex: '#0e84cc', decal: 'benteng', num: 'SI BENTENG' },
];

const SCOOTER_STYLES = {
  grab_ojol: { body: '#1a1f27', jacket: '#117a3b', helmet: '#148f45', pants: '#1d222b' },
  vario_red: { body: '#c42121', jacket: '#1e293b', helmet: '#15181e', pants: '#27313f' },
  scoopy_navy: { body: '#253854', jacket: '#5c432d', helmet: '#8f2424', pants: '#212630' },
};

const PLATE_LETTERS = ['SYR', 'TZX', 'KJD', 'BFR', 'WMP', 'NRQ', 'VLA', 'HKS'];
const plateMatCache = new Map();
function getIndonesianPlateMat(seed = 0) {
  const idx = Math.abs(seed) % 16;
  if (plateMatCache.has(idx)) return plateMatCache.get(idx);
  const num = 1042 + ((idx * 379) % 8800);
  const suf = PLATE_LETTERS[idx % PLATE_LETTERS.length];
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#101317';
  g.fillRect(0, 0, 192, 64);
  g.strokeStyle = '#e8edf2';
  g.lineWidth = 4;
  g.strokeRect(4, 4, 184, 56);
  g.fillStyle = '#f5f8fc';
  g.font = '900 28px Arial';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(`B ${num} ${suf}`, 96, 26);
  g.font = '700 13px Arial';
  g.fillStyle = '#cfd6df';
  g.fillText('08 · 29', 96, 49);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.38, metalness: 0.15 });
  plateMatCache.set(idx, mat);
  return mat;
}
const sharedPlateGeo = new THREE.PlaneGeometry(0.44, 0.14);
const sharedBikePlateGeo = new THREE.PlaneGeometry(0.22, 0.085);
const sharedGrilleDarkMat = new THREE.MeshStandardMaterial({ color: 0x101318, roughness: 0.48, metalness: 0.32 });
const sharedChromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.16, metalness: 0.90 });
const sharedMirrorHousingGeo = new THREE.SphereGeometry(0.082, 10, 8);
sharedMirrorHousingGeo.scale(1.15, 0.72, 0.85);
const sharedSharkFinGeo = new THREE.ConeGeometry(0.045, 0.13, 4);
const sharedExhaustGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.14, 10);
sharedExhaustGeo.rotateX(Math.PI / 2);
const sharedEmblemGeo = new THREE.CircleGeometry(0.052, 12);

export function isScooterType(type) {
  return type === 'grab_ojol' || type === 'vario_red' || type === 'scoopy_navy';
}

/**
 * Builds a True 3D Sculpted Matic Scooter + 3D Articulated Rider from scooter-rider.glb!
 */
export function buildIndonesianScooter(type = 'grab_ojol', seed = 0) {
  const root = new THREE.Group();
  const st = SCOOTER_STYLES[type] || SCOOTER_STYLES.grab_ojol;

  const lod0 = new THREE.Group();
  const wheelNodes = [];
  let tailMeshes = [];
  let morphMeshes = [];

  // Rear Indonesian motorcycle license plate
  const bikePlate = new THREE.Mesh(sharedBikePlateGeo, getIndonesianPlateMat(seed + 5));
  bikePlate.position.set(0, 0.56, 0.81);
  bikePlate.rotation.x = -0.24;
  bikePlate.layers.enable(3);
  lod0.add(bikePlate);

  // Async mount of sculpted scooter-rider.glb (with real glTF Blendshape MorphTarget!)
  loadGlbPrototype('scooter-rider.glb')
    .then((proto) => {
      const model = proto.clone(true);
      const bodyPaint = getClearcoatPaint(st.body, 0.22, 0.38);
      const jacketMat = new THREE.MeshStandardMaterial({ color: st.jacket, roughness: 0.72 });
      const helmetMat = getClearcoatPaint(st.helmet, 0.16, 0.25);
      const pantsMat = new THREE.MeshStandardMaterial({ color: st.pants, roughness: 0.85 });

      model.traverse((o) => {
        if (o.name === 'Wheel_F' || o.name === 'Wheel_R') wheelNodes.push(o);
        if (!o.isMesh || !o.material) return;
        o.layers.enable(3); // Visible in ultra-fast Dedicated Mirror Layer 3!
        if (o.morphTargetInfluences && o.morphTargetInfluences.length > 0) {
          morphMeshes.push(o);
        }
        const mn = o.material.name || '';
        if (mn === 'BodyPaint') o.material = bodyPaint;
        else if (mn === 'Accent') o.material = jacketMat;
        else if (mn === 'CabinGlass') o.material = helmetMat;
        else if (mn === 'CrystalReverse' || mn === 'Secondary') o.material = pantsMat;
        else if (mn === 'Headlamp') o.material = shared.headMat;
        else if (mn === 'Taillamp') {
          o.material = shared.tailIdleMat;
          tailMeshes.push(o);
        }
      });
      lod0.add(model);
      lod0.userData.ready = true;
    })
    .catch(() => {});

  // LOD 1 (medium distance): lightweight 3D scooter silhouette
  const lod1 = new THREE.Group();
  const midBike = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.28, 1.12, 2, 6).rotateX(Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: st.body, roughness: 0.4 })
  );
  midBike.position.y = 0.52;
  const midRider = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.22, 0.36, 2, 6),
    new THREE.MeshStandardMaterial({ color: st.jacket, roughness: 0.7 })
  );
  midRider.position.set(0, 1.16, 0.10);
  lod1.add(midBike, midRider);
  lod1.visible = false;

  const lod2 = createTrafficImpostor(type, 0.68, 1.68, 1.9, null, st);

  const shadow = createContactShadow(0.92, 2.05, 0.018);
  lod1.traverse(o => o.layers.enable(3));
  lod2.layers.enable(3);
  root.add(lod0, lod1, lod2, shadow);

  root.userData = {
    indonesianType: type,
    isScooter: true,
    lod0,
    lod1,
    lod2,
    shadow,
    wheelNodes,
    wheelRadius: 0.25,
    setBraking(braking) {
      const m = braking ? shared.tailBrakeMat : shared.tailIdleMat;
      for (const tm of tailMeshes) tm.material = m;
    },
    setPitchMorph(weight) {
      for (const mm of morphMeshes) {
        if (mm.morphTargetInfluences) mm.morphTargetInfluences[0] = weight;
      }
    },
  };
  return root;
}

/**
 * Builds a Blender-Grade 3D Indonesian Vehicle with Clearcoat PBR Paint,
 * Real Spinning Wheels, HDR Bloom Head/Brake Lamps, and 3-Tier Distance LOD!
 */
export function buildIndonesianVehicle(type, variantIdx = 0) {
  if (isScooterType(type)) return buildIndonesianScooter(type, variantIdx);

  const base = CAR_CONFIGS[type] || CAR_CONFIGS.lcgc;
  let bodyHex = base.bodyHex;
  let sideText = base.sideText || null;
  let decalKey = base.decal || null;

  if (type === 'lcgc') bodyHex = LCGC_PALETTE[variantIdx % LCGC_PALETTE.length];
  if (type === 'mpv') bodyHex = MPV_PALETTE[variantIdx % MPV_PALETTE.length];
  if (type === 'yaris') bodyHex = YARIS_PALETTE[variantIdx % YARIS_PALETTE.length];
  if (type === 'angkot') {
    const ak = ANGKOT_PALETTE[variantIdx % ANGKOT_PALETTE.length];
    bodyHex = ak.hex;
    decalKey = ak.decal;
    sideText = ak.num;
  }

  const root = new THREE.Group();
  const { w, h, len } = base;
  const lod0 = new THREE.Group();
  const wheelNodes = [];
  const tailLedMeshes = [];

  if (base.roofCrown) {
    const crown = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.075, 0.42, 5, 12),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color().fromArray(base.roofCrown.color),
        toneMapped: false,
      })
    );
    crown.rotation.z = Math.PI / 2;
    crown.position.set(0, base.roofCrown.y, -0.08);
    crown.layers.enable(3);
    lod0.add(crown);
  }

  const decalMat = decalKey ? getLiveryDecal(decalKey) : null;
  if (decalMat) {
    const dGeo = new THREE.PlaneGeometry(1.15, 0.23);
    const dL = new THREE.Mesh(dGeo, decalMat);
    dL.position.set(-w * 0.505, 0.66, 0.05); dL.rotation.y = -Math.PI / 2;
    dL.layers.enable(3);
    const dR = new THREE.Mesh(dGeo, decalMat);
    dR.position.set(w * 0.505, 0.66, 0.05); dR.rotation.y = Math.PI / 2;
    dR.layers.enable(3);
    lod0.add(dL, dR);
  }

  // Crisp Indonesian front & rear license plates (B xxxx XXX) + chrome grille bar!
  const plateMat = getIndonesianPlateMat(variantIdx);
  const fPlate = new THREE.Mesh(sharedPlateGeo, plateMat);
  fPlate.position.set(0, 0.42, -len * 0.5 - 0.015);
  fPlate.rotation.y = Math.PI;
  fPlate.layers.enable(3);
  const rPlate = new THREE.Mesh(sharedPlateGeo, plateMat);
  rPlate.position.set(0, 0.54, len * 0.5 + 0.015);
  rPlate.layers.enable(3);
  const chromeBar = new THREE.Mesh(new THREE.BoxGeometry(w * 0.46, 0.045, 0.04), sharedChromeMat);
  chromeBar.position.set(0, 0.62, -len * 0.5 + 0.01);
  chromeBar.layers.enable(3);
  const intakeMesh = new THREE.Mesh(new THREE.BoxGeometry(w * 0.54, 0.15, 0.04), sharedGrilleDarkMat);
  intakeMesh.position.set(0, 0.36, -len * 0.5 + 0.02);
  intakeMesh.layers.enable(3);
  const emblem = new THREE.Mesh(sharedEmblemGeo, sharedChromeMat);
  emblem.position.set(0, 0.62, -len * 0.5 - 0.015);
  emblem.rotation.y = Math.PI;
  emblem.layers.enable(3);

  // 3D Sculpted Side Wing-Mirrors + Roof Shark-Fin Antenna + Chrome Exhaust Tailpipe!
  const bodyAccentMat = getClearcoatPaint(bodyHex, 0.24, 0.38);
  const mirL = new THREE.Mesh(sharedMirrorHousingGeo, bodyAccentMat);
  mirL.position.set(-w * 0.52, h * 0.65, -len * 0.16);
  mirL.layers.enable(3);
  const mirR = new THREE.Mesh(sharedMirrorHousingGeo, bodyAccentMat);
  mirR.position.set(w * 0.52, h * 0.65, -len * 0.16);
  mirR.layers.enable(3);
  const fin = new THREE.Mesh(sharedSharkFinGeo, sharedGrilleDarkMat);
  fin.position.set(0, h + 0.02, len * 0.22);
  fin.layers.enable(3);
  const exh = new THREE.Mesh(sharedExhaustGeo, sharedChromeMat);
  exh.position.set(w * 0.26, 0.24, len * 0.5 - 0.02);
  exh.layers.enable(3);

  lod0.add(fPlate, rPlate, chromeBar, intakeMesh, emblem, mirL, mirR, fin, exh);

  // Mount real sculpted .glb prototype with accurate per-material PBR mapping (DoubleSide fixes hollow/culled panels!)
  loadGlbPrototype(base.glb)
    .then((proto) => {
      const model = proto.clone(true);
      const paintMat = getClearcoatPaint(bodyHex, 0.26, 0.28);
      model.traverse((o) => {
        if (/^Wheel_/i.test(o.name || '')) wheelNodes.push(o);
        if (!o.isMesh || !o.material) return;
        o.layers.enable(3); // Visible in fast Dedicated Mirror Layer 3!
        const mn = o.material.name || '';
        if (/low_paint|paint|body|Scene_-_Root/i.test(mn)) {
          o.material = paintMat;
        } else if (/glass|window|windshield/i.test(mn)) {
          o.material = shared.glassMat;
        } else if (/low_black|darktrim|tire|rubber/i.test(mn)) {
          o.material = shared.trimMat;
        } else if (mn === 'Headlamp' || /low_light/i.test(mn)) {
          o.material = shared.headMat;
        } else if (mn === 'Taillamp' || /low_red/i.test(mn)) {
          o.material = shared.tailIdleMat;
          tailLedMeshes.push(o);
        } else if (base.whiteRims && /rim|wheel|velg/i.test(mn)) {
          o.material = shared.whiteRimMat;
        } else if (/rim|alloy/i.test(mn)) {
          o.material = shared.alloyRimMat;
        } else if (o.material.side !== THREE.DoubleSide) {
          o.material.side = THREE.DoubleSide;
        }
      });
      lod0.add(model);
      lod0.userData.ready = true;
    })
    .catch(() => {});

  // Flush sculpted glass & LED light details for monochrome single-material GLBs (e.g., alphard-low.glb, civic2015-low.glb)
  // Replaces the old floating car-taillight.glb attachment that dragged on the asphalt!
  if (base.glb === 'alphard-low.glb') {
    const rGlass = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.78, 0.54), shared.glassMat);
    rGlass.position.set(0, 1.38, len * 0.492);
    rGlass.rotation.x = -0.06;
    const fGlass = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.80, 0.62), shared.glassMat);
    fGlass.position.set(0, 1.32, -len * 0.34);
    fGlass.rotation.set(-0.42, Math.PI, 0);
    const sGlassGeo = new THREE.PlaneGeometry(len * 0.62, 0.48);
    const sGlassL = new THREE.Mesh(sGlassGeo, shared.glassMat);
    sGlassL.position.set(-w * 0.502, 1.36, 0.22);
    sGlassL.rotation.y = -Math.PI / 2;
    const sGlassR = new THREE.Mesh(sGlassGeo, shared.glassMat);
    sGlassR.position.set(w * 0.502, 1.36, 0.22);
    sGlassR.rotation.y = Math.PI / 2;
    // Flush Alphard rear taillight bar + chrome accent strip
    const tGeo = new THREE.BoxGeometry(0.46, 0.14, 0.04);
    const tL = new THREE.Mesh(tGeo, shared.tailIdleMat);
    tL.position.set(-w * 0.30, 1.02, len * 0.498);
    const tR = new THREE.Mesh(tGeo, shared.tailIdleMat);
    tR.position.set(w * 0.30, 1.02, len * 0.498);
    const tBar = new THREE.Mesh(new THREE.BoxGeometry(w * 0.72, 0.045, 0.03), sharedChromeMat);
    tBar.position.set(0, 1.06, len * 0.498);
    // Flush front headlamps
    const hGeo = new THREE.BoxGeometry(0.36, 0.12, 0.04);
    const hL = new THREE.Mesh(hGeo, shared.headMat);
    hL.position.set(-w * 0.33, 0.78, -len * 0.498);
    const hR = new THREE.Mesh(hGeo, shared.headMat);
    hR.position.set(w * 0.33, 0.78, -len * 0.498);
    // Dark lower wheel arches / tires silhouette contrast
    const tireMat = shared.trimMat;
    const wGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 14);
    wGeo.rotateZ(Math.PI / 2);
    const wheels = [];
    for (const wx of [-w * 0.44, w * 0.44]) {
      for (const wz of [-len * 0.30, len * 0.30]) {
        const wm = new THREE.Mesh(wGeo, tireMat);
        wm.position.set(wx, 0.32, wz);
        wm.layers.enable(3);
        wheels.push(wm);
        wheelNodes.push(wm);
      }
    }
    tailLedMeshes.push(tL, tR);
    [rGlass, fGlass, sGlassL, sGlassR, tL, tR, tBar, hL, hR].forEach((m) => m.layers.enable(3));
    lod0.add(rGlass, fGlass, sGlassL, sGlassR, tL, tR, tBar, hL, hR, ...wheels);
  } else if (base.glb === 'civic2015-low.glb') {
    // civic2015-low.glb has no low_red/low_light materials; add flush LED rear/front lamps
    const tGeo = new THREE.BoxGeometry(0.38, 0.11, 0.04);
    const tL = new THREE.Mesh(tGeo, shared.tailIdleMat);
    tL.position.set(-w * 0.31, 0.84, len * 0.495);
    const tR = new THREE.Mesh(tGeo, shared.tailIdleMat);
    tR.position.set(w * 0.31, 0.84, len * 0.495);
    const hGeo = new THREE.BoxGeometry(0.34, 0.10, 0.04);
    const hL = new THREE.Mesh(hGeo, shared.headMat);
    hL.position.set(-w * 0.32, 0.68, -len * 0.495);
    const hR = new THREE.Mesh(hGeo, shared.headMat);
    hR.position.set(w * 0.32, 0.68, -len * 0.495);
    tailLedMeshes.push(tL, tR);
    [tL, tR, hL, hR].forEach((m) => m.layers.enable(3));
    lod0.add(tL, tR, hL, hR);
  }

  // LOD 1: orthographic projected shell
  const views = getProjectedCarTextures(`${type}_${bodyHex}_${sideText || ''}`, {
    bodyHex,
    accentHex: base.accentHex,
    sideText,
    isHatchback: base.isHatchback,
    isAngkot: base.isAngkot,
  });
  const topMat = new THREE.MeshStandardMaterial({ color: bodyHex, roughness: 0.28, metalness: 0.4 });
  const sideMat = new THREE.MeshStandardMaterial({ map: views.sideTex, roughness: 0.3, alphaTest: 0.15 });
  const frontMat = new THREE.MeshStandardMaterial({ map: views.frontTex, roughness: 0.3 });
  const rearMat = new THREE.MeshStandardMaterial({ map: views.rearTex, roughness: 0.3 });
  const underMat = new THREE.MeshBasicMaterial({ color: 0x111317 });

  const shell = new THREE.BoxGeometry(w, h * 0.88, len, 1, 2, 1);
  const pos = shell.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) <= 0) continue;
    pos.setX(i, pos.getX(i) * 0.85);
    pos.setZ(i, pos.getZ(i) * (base.isAngkot ? 0.92 : 0.65));
  }
  shell.computeVertexNormals();
  const lod1 = new THREE.Mesh(
    shell,
    [sideMat, sideMat, topMat, underMat, rearMat, frontMat]
  );
  lod1.position.y = 0.18 + h * 0.44;
  lod1.visible = false;

  const lod2 = createTrafficImpostor(type + bodyHex, w, h, len, views);

  const shadow = createContactShadow(w + 0.55, len + 0.55, 0.018);
  lod1.traverse(o => o.layers.enable(3));
  lod2.layers.enable(3);
  root.add(lod0, lod1, lod2, shadow);

  root.userData = {
    indonesianType: type,
    halfW: w * 0.5,
    halfLen: len * 0.5,
    lod0,
    lod1,
    lod2,
    shadow,
    wheelNodes,
    wheelRadius: 0.31,
    lights: { brakeMat: shared.tailIdleMat },
    setBraking(braking) {
      const m = braking ? shared.tailBrakeMat : shared.tailIdleMat;
      for (const tm of tailLedMeshes) tm.material = m;
    },
  };
  return root;
}

const LOD_NEAR = [95, 78, 60];
const LOD_MID = [170, 145, 120];
const LOD_FAR = [280, 240, 200];

export function updateVehicleLOD(vehicleGroup, camInfo, qualityTier = 0, speed = 0, dt = 0) {
  const camX = typeof camInfo === 'number' ? camInfo : (camInfo?.x ?? 0);
  const camZ = typeof camInfo === 'number' ? 0 : (camInfo?.z ?? 0);
  const fx = camInfo?.fx ?? 1;
  const fz = camInfo?.fz ?? 0;
  const keepRear = !!camInfo?.keepRearForMirrors;

  const dx = vehicleGroup.position.x - camX;
  const dz = vehicleGroup.position.z - camZ;
  const dist = Math.hypot(dx, dz);
  const dot = dist > 0.5 ? (dx * fx + dz * fz) / dist : 1.0;
  const isBehind = dot < -0.22;

  const tIdx = Math.max(0, Math.min(2, qualityTier | 0));
  const farLimit = isBehind ? (keepRear ? 135 : 65) : LOD_FAR[tIdx];
  vehicleGroup.visible = dist <= farLimit + (vehicleGroup.visible ? 0 : -5);
  if (!vehicleGroup.visible) return;

  const ud = vehicleGroup.userData;
  if (!ud.lod0) return;
  const near = LOD_NEAR[tIdx];
  const mid = LOD_MID[tIdx];
  const full = !!ud.lod0.userData.ready && dist <= near + (ud.level === 0 ? 5 : 0);
  const distant = !full && dist > mid - (ud.level === 2 ? 6 : 0);
  ud.level = full ? 0 : distant ? 2 : 1;
  ud.lod0.visible = full;
  ud.lod1.visible = !full && !distant;
  ud.lod2.visible = distant;
  if (ud.shadow) ud.shadow.visible = !distant;
  if (distant) {
    const angle = Math.atan2(-dx, -dz) - vehicleGroup.rotation.y;
    ud.lod2.rotation.y = angle;
    ud.lod2.geometry = ud.lod2.userData.frames[Math.round(angle * 4 / Math.PI) & 7];
  }
  if (full) {
    if (ud.wheelNodes && ud.wheelNodes.length && speed > 0.02 && dt > 0) {
      const dRot = (speed * dt) / (ud.wheelRadius || 0.31);
      for (const wn of ud.wheelNodes) {
        wn.rotation.x -= dRot;
      }
    }
  }
}

export function pickIndonesianType(index, includeScooters = false) {
  const carMix = ['bluebird', 'angkot', 'yaris', 'evtaxi', 'mpv', 'lcgc', 'bluebird', 'angkot'];
  const fullMix = [
    'grab_ojol', 'bluebird', 'vario_red', 'angkot', 'scoopy_navy',
    'yaris', 'grab_ojol', 'evtaxi', 'mpv', 'lcgc', 'vario_red',
  ];
  const arr = includeScooters ? fullMix : carMix;
  return arr[index % arr.length];
}
