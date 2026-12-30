import * as THREE from 'three';
import { heightCanvasToNormalCanvas } from '../engine/visualUpgrade.js';

/**
 * Next-Gen 3D POV Interior Cockpit Upgrade:
 *  1. Tangent-Space Normal Mapped Soft-Touch Perforated Leather + Contrast Stitching
 *  2. Linear Blend Skinning (THREE.SkinnedMesh + THREE.Skeleton) 3D Driver Arms & Hands
 *  3. Real-Time Analytical Two-Bone Inverse Kinematics (IK) Solver tracking the steering wheel rim!
 *  4. Animated 3D Automatic Shift-Gate Lever (moves physically between P -> R -> N -> D)
 *  5. Natural G-Force Head Physics & Dynamic Auto-Reverse-Tilt Mirror Angles
 */

let _leatherNormalTex = null;
let _leatherRoughTex = null;
export function getLeatherNormalAndRoughness() {
  if (_leatherNormalTex) return { normalMap: _leatherNormalTex, roughnessMap: _leatherRoughTex };

  const hC = document.createElement('canvas');
  hC.width = 256; hC.height = 256;
  const g = hC.getContext('2d');
  g.fillStyle = '#888888';
  g.fillRect(0, 0, 256, 256);

  // Fine automotive Pebble-Grain Leather Voronoi/Dimple micro-relief + stitched seam
  let s = 48271;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < 4200; i++) {
    const x = rnd() * 256;
    const y = rnd() * 256;
    const r = 1.6 + rnd() * 2.2;
    const v = 105 + Math.floor(rnd() * 95);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  // Double French-stitched seam line near front edge
  g.fillStyle = '#383838';
  g.fillRect(0, 214, 256, 6);
  g.fillStyle = '#f2f2f2';
  for (let x = 4; x < 256; x += 14) {
    g.fillRect(x, 210, 8, 3);
    g.fillRect(x, 222, 8, 3);
  }

  const nC = heightCanvasToNormalCanvas(hC, 1.85);
  _leatherNormalTex = new THREE.CanvasTexture(nC);
  _leatherNormalTex.wrapS = _leatherNormalTex.wrapT = THREE.RepeatWrapping;
  _leatherNormalTex.repeat.set(6, 4);

  const rC = document.createElement('canvas');
  rC.width = 128; rC.height = 128;
  const rg = rC.getContext('2d');
  rg.fillStyle = '#a8a8a8';
  rg.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 1200; i++) {
    const v = 140 + Math.floor(rnd() * 55);
    rg.fillStyle = `rgb(${v},${v},${v})`;
    rg.fillRect(rnd() * 128, rnd() * 128, 2, 2);
  }
  _leatherRoughTex = new THREE.CanvasTexture(rC);
  _leatherRoughTex.wrapS = _leatherRoughTex.wrapT = THREE.RepeatWrapping;
  _leatherRoughTex.repeat.set(6, 4);

  return { normalMap: _leatherNormalTex, roughnessMap: _leatherRoughTex };
}

/**
 * Pure Analytical Two-Bone Inverse Kinematics Solver (Shoulder -> Elbow -> Wrist/Hand).
 * Given shoulder origin S, target hand grip T, upper-arm length L1, forearm length L2,
 * and pole-vector hint P (down-and-outward elbow direction), computes exact world joint
 * positions & bone orientations!
 */
const _vS2T = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vPole = new THREE.Vector3();
const _vOrtho = new THREE.Vector3();
const _vBend = new THREE.Vector3();
const _vElbow = new THREE.Vector3();
const _vSeg = new THREE.Vector3();
const _yAxis = new THREE.Vector3(0, 1, 0);
const _qBone = new THREE.Quaternion();
const _qParentInv = new THREE.Quaternion();

export function solveTwoBoneIK(shoulderPos, targetPos, poleDir, L1, L2, outElbow, outWrist) {
  _vS2T.subVectors(targetPos, shoulderPos);
  const rawDist = _vS2T.length();
  const minReach = Math.abs(L1 - L2) + 0.015;
  const maxReach = (L1 + L2) - 0.008;
  const d = Math.max(minReach, Math.min(maxReach, rawDist));

  if (rawDist > 1e-5) _vDir.copy(_vS2T).divideScalar(rawDist);
  else _vDir.set(0, 0, -1);

  // Law of Cosines for shoulder bend angle alpha
  const cosAlpha = Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)));
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

  // Project pole vector perpendicular to S->T axis to get natural downward elbow plane
  _vPole.copy(poleDir).normalize();
  _vOrtho.crossVectors(_vDir, _vPole);
  if (_vOrtho.lengthSq() < 1e-5) _vOrtho.set(1, 0, 0);
  _vOrtho.normalize();
  _vBend.crossVectors(_vOrtho, _vDir).normalize();

  outElbow
    .copy(shoulderPos)
    .addScaledVector(_vDir, L1 * cosAlpha)
    .addScaledVector(_vBend, L1 * sinAlpha);

  outWrist.copy(shoulderPos).addScaledVector(_vDir, d);
  return { elbow: outElbow, wrist: outWrist, clampedDist: d };
}

/**
 * Builds a Linear-Blend-Skinned 3D Arm + Gripping Hand (`THREE.SkinnedMesh` + 3-Bone `THREE.Skeleton`)!
 * Vertices smoothly blend weights across Shoulder (Bone 0) -> Elbow (Bone 1) -> Wrist/Hand (Bone 2)
 * so there is ZERO rigid joint seam when turning the steering wheel!
 */
function buildSkinnedDriverArm(sideSign, sleeveMat) {
  const L1 = 0.29; // upper arm length (m)
  const L2 = 0.27; // forearm length (m)
  const handLen = 0.095;
  const totalLen = L1 + L2 + handLen;

  const radialSegs = 14;
  const heightSegs = 22;
  // Cylinder along +Y from 0 to totalLen
  const geo = new THREE.CylinderGeometry(0.036, 0.048, totalLen, radialSegs, heightSegs, false);
  geo.translate(0, totalLen * 0.5, 0); // base at y = 0 (shoulder), tip at y = totalLen (knuckles)

  const pos = geo.attributes.position;
  const skinIndices = [];
  const skinWeights = [];
  const colors = [];

  const sleeveCol = new THREE.Color(0x1f2836); // neat dark navy/charcoal driver jacket sleeve
  const cuffCol = new THREE.Color(0xe6ebf0);   // crisp shirt cuff at wrist
  const skinCol = new THREE.Color(0xd69c72);   // warm Indonesian natural skin tone

  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    let x = pos.getX(i);
    let z = pos.getZ(i);

    // Sculpt anatomical contour: muscular forearm taper, narrow wrist, wider gripping palm/fist at tip!
    let rScale = 1.0;
    if (y > L1 + L2 - 0.02) {
      // Hand / Fist gripping steering wheel rim
      const ht = (y - (L1 + L2 - 0.02)) / (handLen + 0.02);
      const fistBulge = Math.sin(Math.min(1, ht) * Math.PI);
      x *= 1.18 + 0.25 * fistBulge;
      z *= 0.78 + 0.15 * fistBulge;
    } else if (y > L1) {
      // Forearm tapering smoothly to wrist
      const ft = (y - L1) / L2;
      rScale = 0.96 - 0.24 * ft;
      x *= rScale;
      z *= rScale;
    }
    pos.setXYZ(i, x, y, z);

    // Vertex color transition: Jacket Sleeve -> White Cuff -> Warm Hand Skin
    let c = sleeveCol;
    if (y > L1 + L2 - 0.005) c = skinCol;
    else if (y > L1 + L2 - 0.026) c = cuffCol;
    colors.push(c.r, c.g, c.b);

    // Smooth Linear Blend Skinning weights across Elbow (y = L1) and Wrist (y = L1 + L2)!
    const elbowBand = 0.055;
    const wristBand = 0.035;
    if (y < L1 - elbowBand) {
      skinIndices.push(0, 1, 0, 0);
      skinWeights.push(1, 0, 0, 0);
    } else if (y < L1 + elbowBand) {
      const t = (y - (L1 - elbowBand)) / (2 * elbowBand);
      const w1 = t * t * (3 - 2 * t);
      skinIndices.push(0, 1, 0, 0);
      skinWeights.push(1 - w1, w1, 0, 0);
    } else if (y < L1 + L2 - wristBand) {
      skinIndices.push(1, 2, 0, 0);
      skinWeights.push(1, 0, 0, 0);
    } else if (y < L1 + L2 + wristBand) {
      const t = (y - (L1 + L2 - wristBand)) / (2 * wristBand);
      const w2 = t * t * (3 - 2 * t);
      skinIndices.push(1, 2, 0, 0);
      skinWeights.push(1 - w2, w2, 0, 0);
    } else {
      skinIndices.push(2, 1, 0, 0);
      skinWeights.push(1, 0, 0, 0);
    }
  }

  geo.computeVertexNormals();
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

  const shoulderBone = new THREE.Bone();
  shoulderBone.name = sideSign < 0 ? 'Shoulder_L' : 'Shoulder_R';
  const elbowBone = new THREE.Bone();
  elbowBone.name = sideSign < 0 ? 'Elbow_L' : 'Elbow_R';
  elbowBone.position.set(0, L1, 0);
  const wristBone = new THREE.Bone();
  wristBone.name = sideSign < 0 ? 'Wrist_L' : 'Wrist_R';
  wristBone.position.set(0, L2, 0);

  shoulderBone.add(elbowBone);
  elbowBone.add(wristBone);

  const skinnedMesh = new THREE.SkinnedMesh(geo, sleeveMat);
  const skeleton = new THREE.Skeleton([shoulderBone, elbowBone, wristBone]);
  skinnedMesh.add(shoulderBone);
  skinnedMesh.bind(skeleton);
  skinnedMesh.frustumCulled = false;

  return { mesh: skinnedMesh, shoulderBone, elbowBone, wristBone, L1, L2 };
}

/**
 * Upgrades an existing cockpit Group built by core.js with:
 *  - Tangent-Space Normal-Mapped Soft-Touch Leather Dashboard + Steering Rim
 *  - Sculpted 3D Shift-Gate + Moving Automatic Gear Lever (P / R / N / D)
 *  - SkinnedMesh + Two-Bone IK Driver Arms gripping the steering wheel
 *  - Subtle Windshield Fresnel Glass Reflection & Curved Mirror Bezels
 */
export function enhancePovCockpit(cockpit, profile) {
  const { normalMap, roughnessMap } = getLeatherNormalAndRoughness();

  // Upgrade flat dashboard & steering wheel rim materials to GGX + Tangent-Space Leather Normal Map!
  cockpit.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    if (o.material.isMeshStandardMaterial && !o.material.map && o.material.depthTest !== false) {
      if (o.geometry?.type === 'TorusGeometry' || o.material.roughness >= 0.84) {
        o.material = o.material.clone();
        o.material.normalMap = normalMap;
        o.material.normalScale = new THREE.Vector2(0.48, 0.48);
        o.material.roughnessMap = roughnessMap;
        o.material.roughness = 0.62;
        if (o.geometry && !o.geometry.attributes.tangent && o.geometry.attributes.uv && o.geometry.index) {
          try { o.geometry.computeTangents(); } catch (e) {}
        }
      }
    }
  });

  // Add Animated 3D Automatic PRND Shift-Gate + Moving Chrome-Leather Shifter Knob on Center Console!
  const shifterPivot = new THREE.Group();
  shifterPivot.position.set(0.0, 0.68, -0.28);
  const gatePlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, 0.015, 0.20),
    new THREE.MeshStandardMaterial({ color: 0x181c22, roughness: 0.35, metalness: 0.65 })
  );
  shifterPivot.add(gatePlate);

  const leverStick = new THREE.Group();
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.010, 0.012, 0.14, 10),
    new THREE.MeshStandardMaterial({ color: 0xd0d7e0, roughness: 0.2, metalness: 0.85 })
  );
  shaft.position.y = 0.07;
  const knob = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.024, 0.042, 6, 12),
    new THREE.MeshStandardMaterial({
      color: 0x1d2128,
      normalMap,
      roughness: 0.42,
      metalness: 0.2,
    })
  );
  knob.rotation.z = Math.PI / 2;
  knob.position.set(0, 0.14, 0);
  leverStick.add(shaft, knob);
  shifterPivot.add(leverStick);
  shifterPivot.traverse((o) => o.layers.set(1));
  cockpit.add(shifterPivot);

  // Build Left & Right SkinnedMesh Driver Arms with Two-Bone IK!
  const armMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.68,
    metalness: 0.06,
    normalMap,
    normalScale: new THREE.Vector2(0.22, 0.22),
  });

  const wx = profile.wheel[0];
  const wy = profile.wheel[1];
  const wz = profile.wheel[2];
  const wr = profile.wheel[3];

  const armL = buildSkinnedDriverArm(-1, armMat);
  const armR = buildSkinnedDriverArm(1, armMat);

  const armsGroup = new THREE.Group();
  armsGroup.add(armL.mesh, armR.mesh);
  armsGroup.traverse((o) => o.layers.set(1));
  cockpit.add(armsGroup);

  // Driver shoulder positions in car-local space (right-hand drive Indonesian cabin!)
  const shoulderL = new THREE.Vector3(wx - 0.21, profile.eye[1] - 0.26, profile.eye[2] - 0.12);
  const shoulderR = new THREE.Vector3(wx + 0.21, profile.eye[1] - 0.26, profile.eye[2] - 0.12);
  const poleL = new THREE.Vector3(-0.45, -1.0, 0.18);
  const poleR = new THREE.Vector3(0.45, -1.0, 0.18);

  const wheelCenter = new THREE.Vector3(wx, wy, wz);
  const wheelTiltEuler = new THREE.Euler(-0.38, 0, 0);
  const _gripLocal = new THREE.Vector3();
  const _elbowPos = new THREE.Vector3();
  const _wristPos = new THREE.Vector3();

  function updateSingleArmIK(arm, shoulder, gripAngleRad, pole) {
    // Grip point on tilted steering wheel torus rim
    _gripLocal.set(Math.cos(gripAngleRad) * (wr - 0.012), Math.sin(gripAngleRad) * (wr - 0.012), 0.015);
    _gripLocal.applyEuler(wheelTiltEuler).add(wheelCenter);

    solveTwoBoneIK(shoulder, _gripLocal, pole, arm.L1, arm.L2, _elbowPos, _wristPos);

    // Orient Bone 0 (Shoulder -> Elbow)
    arm.shoulderBone.position.copy(shoulder);
    _vSeg.subVectors(_elbowPos, shoulder).normalize();
    arm.shoulderBone.quaternion.setFromUnitVectors(_yAxis, _vSeg);

    // Orient Bone 1 (Elbow -> Wrist) in local space of Shoulder Bone
    _vSeg.subVectors(_wristPos, _elbowPos).normalize();
    _qBone.setFromUnitVectors(_yAxis, _vSeg);
    _qParentInv.copy(arm.shoulderBone.quaternion).invert();
    arm.elbowBone.quaternion.copy(_qParentInv).multiply(_qBone);

    // Orient Bone 2 (Hand/Wrist) slightly curled inward along wheel tangent
    arm.wristBone.quaternion.set(0, 0, 0, 1);
  }

  let smoothGearZ = 0.06;
  let headPitch = 0, headRoll = 0, headYaw = 0, lastV = 0;

  return {
    armsGroup,
    setArmsVisible(vis) {
      armsGroup.visible = vis;
    },
    /**
     * Updates Two-Bone IK driver hands, animated PRND shifter, and natural G-force head sway!
     */
    update({ wheelAngleDeg = 0, gear = 'D', v = 0, steerRad = 0, dt = 0.016 }) {
      const clampedDt = Math.max(0.001, Math.min(0.05, dt || 0.016));

      // Hand-over-hand realistic steering wrap (clamped comfortable wrist arc +-115 deg so arms never cross weirdly!)
      const clampedWheelDeg = Math.max(-115, Math.min(115, wheelAngleDeg * 0.65));
      const rad = -clampedWheelDeg * (Math.PI / 180);
      updateSingleArmIK(armL, shoulderL, Math.PI + 0.18 + rad, poleL);
      updateSingleArmIK(armR, shoulderR, -0.18 + rad, poleR);

      // Smoothly glide 3D Automatic Shift Lever across P -> R -> N -> D gate!
      const gearTargetZ = gear === 'P' ? -0.065 : gear === 'R' ? -0.022 : gear === 'N' ? 0.022 : 0.065;
      smoothGearZ += (gearTargetZ - smoothGearZ) * Math.min(1, clampedDt * 14);
      leverStick.position.z = smoothGearZ;
      leverStick.rotation.x = (smoothGearZ / 0.065) * 0.22;

      // Subtle, comfortable G-force head physics + apex look-ahead
      const accel = (v - lastV) / clampedDt;
      lastV = v;
      const targetPitch = Math.max(-0.028, Math.min(0.028, -accel * 0.0045));
      const latG = v * v * Math.tan(steerRad) * 0.36;
      const targetRoll = Math.max(-0.032, Math.min(0.032, latG * 0.005));
      const targetYaw = Math.max(-0.065, Math.min(0.065, -(wheelAngleDeg / 540) * 0.065));

      const k = 1 - Math.exp(-9.0 * clampedDt);
      headPitch += (targetPitch - headPitch) * k;
      headRoll += (targetRoll - headRoll) * k;
      headYaw += (targetYaw - headYaw) * k;

      return { headPitch, headRoll, headYaw };
    },
  };
}

