import * as THREE from 'three';

/**
 * Spatial Chunk Streamer + GPU Instancing helpers for ~800-950m semi-realistic
 * Indonesian urban roads so browser & mobile draw calls stay ultra-low.
 */
export function createChunkStreamer(chunkSize = 140, forwardRadius = 350, rearRadius = 135) {
  const chunks = new Map();

  function getChunk(x) {
    const key = Math.floor(x / chunkSize);
    if (!chunks.has(key)) {
      const grp = new THREE.Group();
      grp.userData.centerX = (key + 0.5) * chunkSize;
      chunks.set(key, grp);
    }
    return chunks.get(key);
  }

  function attachAll(parent) {
    for (const grp of chunks.values()) {
      parent.add(grp);
    }
  }

  function update(camInfo, qualityTier = 0) {
    const camX = typeof camInfo === 'number' ? camInfo : (camInfo?.x ?? 0);
    const fx = typeof camInfo === 'number' ? 1 : (camInfo?.fx ?? 1);
    const scale = qualityTier === 0 ? 1.0 : qualityTier === 1 ? 0.82 : 0.68;
    const fwdR = forwardRadius * scale;
    const backR = rearRadius * scale;

    for (const grp of chunks.values()) {
      const dx = grp.userData.centerX - camX;
      const isAhead = dx * fx >= -chunkSize * 0.45;
      grp.visible = Math.abs(dx) <= (isAhead ? fwdR : backR);
    }
  }

  return { getChunk, attachAll, update };
}

/**
 * Builds a single-draw-call InstancedMesh from an array of { x, y, z, rx, ry, rz, sx, sy, sz } transforms.
 */
export function buildInstancedMeshes(geometry, material, transforms, { castShadow = false, receiveShadow = true } = {}) {
  if (!transforms.length) return null;
  const inst = new THREE.InstancedMesh(geometry, material, transforms.length);
  const dummy = new THREE.Object3D();
  transforms.forEach((t, i) => {
    dummy.position.set(t.x || 0, t.y || 0, t.z || 0);
    dummy.rotation.set(t.rx || 0, t.ry || 0, t.rz || 0);
    dummy.scale.set(t.sx ?? 1, t.sy ?? 1, t.sz ?? 1);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  });
  inst.instanceMatrix.needsUpdate = true;
  inst.castShadow = castShadow;
  inst.receiveShadow = receiveShadow;
  return inst;
}

/**
 * Creates realistic Jakarta overhead utility poles + drooping black fiber cable bundles
 * strictly following the perpendicular normal (nx, nz) of any curved road z = centerZFn(x)
 * and skipping driveway openings so poles/cables NEVER cut into roadways or gates!
 */
export function buildInstancedUtilityPolesAndCables(parent, xs, latOrZ, centerZFn = null, skipGaps = []) {
  const validXs = xs.filter((x) => !skipGaps.some(([g0, g1]) => x >= g0 - 2 && x <= g1 + 2));
  if (!validXs.length) return;

  const poleCoords = validXs.map((x) => {
    if (!centerZFn) return { x, z: latOrZ };
    const zc = centerZFn(x);
    const dz = centerZFn(x + 0.5) - centerZFn(x - 0.5);
    const invL = 1.0 / Math.hypot(1.0, dz);
    return {
      x: x + (-dz * invL) * latOrZ,
      z: zc + (1.0 * invL) * latOrZ,
    };
  });

  const poleMat = new THREE.MeshStandardMaterial({ color: 0x4c5057, roughness: 0.75, metalness: 0.35 });
  const poleGeo = new THREE.CylinderGeometry(0.10, 0.14, 7.4, 7);
  const poleTransforms = poleCoords.map((p) => ({ x: p.x, y: 3.7, z: p.z }));
  const poles = buildInstancedMeshes(poleGeo, poleMat, poleTransforms, { castShadow: false });
  if (poles) parent.add(poles);

  const pts = [];
  for (let i = 0; i < poleCoords.length - 1; i++) {
    const p0 = poleCoords[i], p1 = poleCoords[i + 1];
    // Don't string cables across huge driveway skips (>45m)
    if (Math.hypot(p1.x - p0.x, p1.z - p0.z) > 48) continue;
    for (const hOff of [6.8, 6.45, 6.15]) {
      const segs = 5;
      for (let s = 0; s < segs; s++) {
        const t0 = s / segs, t1 = (s + 1) / segs;
        const sag0 = Math.sin(t0 * Math.PI) * 0.44;
        const sag1 = Math.sin(t1 * Math.PI) * 0.44;
        pts.push(
          new THREE.Vector3(p0.x + (p1.x - p0.x) * t0, hOff - sag0, p0.z + (p1.z - p0.z) * t0),
          new THREE.Vector3(p0.x + (p1.x - p0.x) * t1, hOff - sag1, p0.z + (p1.z - p0.z) * t1)
        );
      }
    }
  }
  if (pts.length) {
    const cableGeo = new THREE.BufferGeometry().setFromPoints(pts);
    const cableMat = new THREE.LineBasicMaterial({ color: 0x17191d });
    parent.add(new THREE.LineSegments(cableGeo, cableMat));
  }
}

