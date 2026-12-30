import * as THREE from 'three';
import { createContactShadow } from '../engine/visualUpgrade.js';
import { getProjectedCarTextures } from './assetAtlas.js';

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
    const mat = new THREE.MeshStandardMaterial(params);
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

// Shared Clearcoat automotive paint cache so identical colors share 1 GPU material!
const clearcoatPaintCache = new Map();
function getClearcoatPaint(hexStr, roughness = 0.22, metalness = 0.45) {
  const key = `${hexStr}_${roughness}_${metalness}`;
  if (clearcoatPaintCache.has(key)) return clearcoatPaintCache.get(key);
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(hexStr),
    roughness,
    metalness,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.25,
  });
  clearcoatPaintCache.set(key, mat);
  return mat;
}

const shared = {
  headMat: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.85, 1.72, 1.42), toneMapped: false }),
  tailIdleMat: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 0.08, 0.08), toneMapped: false }),
  tailBrakeMat: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 0.18, 0.12), toneMapped: false }),
  glassMat: new THREE.MeshPhysicalMaterial({
    color: 0x101c29,
    roughness: 0.06,
    metalness: 0.35,
    clearcoat: 1.0,
    envMapIntensity: 1.4,
  }),
  whiteRimMat: new THREE.MeshStandardMaterial({ color: 0xf2f5f8, roughness: 0.25, metalness: 0.55 }),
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
  grab_ojol: { body: '#181c22', jacket: '#17a84f', helmet: '#16b454', pants: '#22262e' },
  vario_red: { body: '#c82323', jacket: '#eef2f7', helmet: '#1b1e24', pants: '#1f242c' },
  scoopy_navy: { body: '#273a56', jacket: '#253966', helmet: '#edf1f7', pants: '#6e5239' },
};

export function isScooterType(type) {
  return type === 'grab_ojol' || type === 'vario_red' || type === 'scoopy_navy';
}

/**
 * Builds a True 3D Sculpted Matic Scooter + 3D Articulated Rider from scooter-rider.glb!
 */
export function buildIndonesianScooter(type = 'grab_ojol') {
  const root = new THREE.Group();
  const st = SCOOTER_STYLES[type] || SCOOTER_STYLES.grab_ojol;

  const lod0 = new THREE.Group();
  const wheelNodes = [];
  let tailMeshes = [];
  let morphMeshes = [];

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
    })
    .catch(() => {});

  // LOD 1 (medium distance 42-96m): lightweight 3D scooter silhouette
  const lod1 = new THREE.Group();
  const midBike = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.78, 1.68),
    new THREE.MeshStandardMaterial({ color: st.body, roughness: 0.4 })
  );
  midBike.position.y = 0.52;
  const midRider = new THREE.Mesh(
    new THREE.BoxGeometry(0.44, 0.76, 0.48),
    new THREE.MeshStandardMaterial({ color: st.jacket, roughness: 0.7 })
  );
  midRider.position.set(0, 1.16, 0.10);
  lod1.add(midBike, midRider);
  lod1.visible = false;

  // LOD 2 (far distance 96-195m): single box proxy
  const lod2 = new THREE.Mesh(
    new THREE.BoxGeometry(0.52, 1.36, 1.62),
    new THREE.MeshBasicMaterial({ color: st.jacket })
  );
  lod2.position.y = 0.70;
  lod2.visible = false;

  const shadow = createContactShadow(0.92, 2.05, 0.018);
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
  if (isScooterType(type)) return buildIndonesianScooter(type);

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
    const dR = new THREE.Mesh(dGeo, decalMat);
    dR.position.set(w * 0.505, 0.66, 0.05); dR.rotation.y = Math.PI / 2;
    lod0.add(dL, dR);
  }

  // Mount real sculpted .glb prototype + Multi-Lens 3D Taillight/Headlight Cluster (ZERO blocky lamp boxes!)
  loadGlbPrototype(base.glb)
    .then((proto) => {
      const model = proto.clone(true);
      const paintMat = getClearcoatPaint(bodyHex, 0.18, 0.48);
      model.traverse((o) => {
        if (/^Wheel_/i.test(o.name || '')) wheelNodes.push(o);
        if (!o.isMesh || !o.material) return;
        o.layers.enable(3); // Visible in fast Dedicated Mirror Layer 3!
        const mn = o.material.name || '';
        if (/low_paint|paint|body|Scene_-_Root/i.test(mn)) {
          o.material = paintMat;
        } else if (/glass|window|windshield/i.test(mn)) {
          o.material = shared.glassMat;
        } else if (mn === 'Headlamp') {
          o.material = shared.headMat;
        } else if (mn === 'Taillamp' || /low_red/i.test(mn)) {
          o.material = shared.tailIdleMat;
          tailLedMeshes.push(o);
        } else if (base.whiteRims && /rim|wheel|velg/i.test(mn)) {
          o.material = shared.whiteRimMat;
        }
      });
      lod0.add(model);
    })
    .catch(() => {});

  // For Blender low-poly models without built-in multi-lens sculpted clusters, attach car-taillight.glb!
  if (base.glb !== 'angkot-low.glb' && base.glb !== 'lcgc-low.glb') {
    loadGlbPrototype('car-taillight.glb')
      .then((lampProto) => {
        const lamps = lampProto.clone(true);
        lamps.scale.set(w / 1.76, 1.0, len / 4.42);
        lamps.traverse((o) => {
          if (!o.isMesh || !o.material) return;
          o.layers.enable(3);
          const mn = o.material.name || '';
          if (mn === 'Headlamp') o.material = shared.headMat;
          else if (mn === 'Taillamp') {
            o.material = shared.tailIdleMat;
            tailLedMeshes.push(o);
          }
        });
        lod0.add(lamps);
      })
      .catch(() => {});
  }

  // LOD 1 (42 - 100m): Fast 1-mesh orthographic projected box
  const views = getProjectedCarTextures(`${type}_${bodyHex}_${sideText || ''}`, {
    bodyHex,
    accentHex: base.accentHex,
    sideText,
    isHatchback: base.isHatchback,
    isAngkot: base.isAngkot,
  });
  const topMat = new THREE.MeshStandardMaterial({ color: bodyHex, roughness: 0.28, metalness: 0.4 });
  const sideMat = new THREE.MeshStandardMaterial({ map: views.sideTex, roughness: 0.3, transparent: true, alphaTest: 0.15 });
  const frontMat = new THREE.MeshStandardMaterial({ map: views.frontTex, roughness: 0.3 });
  const rearMat = new THREE.MeshStandardMaterial({ map: views.rearTex, roughness: 0.3 });
  const underMat = new THREE.MeshBasicMaterial({ color: 0x111317 });

  const lod1 = new THREE.Mesh(
    new THREE.BoxGeometry(w, h * 0.88, len),
    [sideMat, sideMat, topMat, underMat, rearMat, frontMat]
  );
  lod1.position.y = 0.18 + h * 0.44;
  lod1.visible = false;

  // LOD 2 (100 - 205m): Minimal distant silhouette
  const lod2 = new THREE.Mesh(
    new THREE.BoxGeometry(w * 0.95, h * 0.82, len * 0.95),
    new THREE.MeshBasicMaterial({ color: bodyHex })
  );
  lod2.position.y = 0.22 + h * 0.41;
  lod2.visible = false;

  const shadow = createContactShadow(w + 0.55, len + 0.55, 0.018);
  root.add(lod0, lod1, lod2, shadow);

  root.userData = {
    indonesianType: type,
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

/**
 * Gaze-Aware Vehicle LOD:
 * - In front of the player's view: keeps the sculpted 3D .glb mesh (lod0) visible all the way
 *   to 225m so vehicles NEVER pop into boxes in front of your eyes! (Only disables wheel-spin
 *   math and contact shadow past 70m to save CPU/fill-rate.)
 * - Behind the camera ("saat tidak dilihat"): simplifies early (28m) and culls at 58m
 *   (or 98m when POV rear-view mirrors are active so mirrors always see full 3D .glb cars!).
 */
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

  // Rear culling when out of view (respecting 95m POV mirror far plane when POV is active)
  if (isBehind) {
    const rearCull = keepRear ? 98 : 56;
    if (dist > rearCull) {
      vehicleGroup.visible = false;
      return;
    }
  }

  const tierScale = qualityTier === 0 ? 1.0 : qualityTier === 1 ? 0.78 : 0.58;
  const glbLimit = (isBehind ? (keepRear ? 88 : 26) : 225) * tierScale;
  const spinAndShadowLimit = (isBehind ? (keepRear ? 55 : 18) : 78) * tierScale;
  const farCull = (isBehind ? (keepRear ? 98 : 56) : 285) * tierScale;

  if (dist > farCull) {
    vehicleGroup.visible = false;
    return;
  }

  vehicleGroup.visible = true;
  const ud = vehicleGroup.userData;
  if (!ud.lod0) return;

  if (dist <= glbLimit) {
    // Keep true curved .glb model visible! Zero box pop-in!
    ud.lod0.visible = true;
    ud.lod1.visible = false;
    ud.lod2.visible = false;
    const detailActive = dist <= spinAndShadowLimit;
    if (ud.shadow) ud.shadow.visible = detailActive;
    if (detailActive && ud.wheelNodes && ud.wheelNodes.length && speed > 0.02 && dt > 0) {
      const dRot = (speed * dt) / (ud.wheelRadius || 0.31);
      for (const wn of ud.wheelNodes) {
        wn.rotation.x -= dRot;
      }
    }
  } else {
    // Extreme fog distance (>225m ahead or >26m behind out-of-view): lightweight proxy
    ud.lod0.visible = false;
    ud.lod1.visible = dist <= glbLimit + 35;
    ud.lod2.visible = !ud.lod1.visible;
    if (ud.shadow) ud.shadow.visible = false;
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
