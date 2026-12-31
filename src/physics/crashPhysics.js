import * as THREE from 'three';

/**
 * 4-Tier Speed & RPM Crash Physics Controller — Dr Parking ID v9.2
 *
 * Distinct Speed-Based Crash Variations (matching sfx-part2.zip):
 *  - 'light'   (< 18 km/jam)  : 01_crash_pelan / 05_crash_gesek_bodi — short elastic bumper bounce (~0.25s), subtle dip
 *  - 'medium'  (18–42 km/jam) : 02_crash_sedang — fender crunch rebound (~0.46s), 18°–36° yaw kick, sparks burst
 *  - 'heavy'   (42–68 km/jam) : 03_crash_kenceng — hard smash (~0.74s), 45°–85° yaw spinout, suspension hop, smoke + sparks
 *  - 'extreme' (> 68 km/jam)  : 04_crash_kenceng_banget + 06_crash_kaca_pecah — massive double-impact (~0.96s), 95°–160° spinout
 *
 * In Free Roam (`recoverToPlay: true`), hitting ANY obstacle (trotoar, kanstin, pembatas, mobil parkir, atau NPC)
 * plays the physical crash & rebound and IMMEDIATELY resumes live driving from the exact post-crash pose (NO game over!).
 */
export function createCrashPhysicsController(scene) {
  const fxGroup = new THREE.Group();
  fxGroup.visible = false;
  if (scene) scene.add(fxGroup);

  const sparkGeo = new THREE.BoxGeometry(0.08, 0.08, 0.24);
  const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffb838, toneMapped: false });
  const smokeGeo = new THREE.SphereGeometry(0.28, 8, 6);
  const smokeMat = new THREE.MeshStandardMaterial({
    color: 0xd8dde4,
    roughness: 0.95,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });

  const particles = [];
  for (let i = 0; i < 26; i++) {
    const isSmoke = i >= 16;
    const mesh = new THREE.Mesh(isSmoke ? smokeGeo : sparkGeo, isSmoke ? smokeMat.clone() : sparkMat);
    mesh.visible = false;
    mesh.layers.enable(3);
    fxGroup.add(mesh);
    particles.push({ mesh, isSmoke, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.6 });
  }

  const state = {
    active: false,
    recoverToPlay: false,
    tier: 'light', // 'light' | 'medium' | 'heavy' | 'extreme'
    isGlancing: false,
    timer: 0,
    duration: 0.5,
    hazardRemain: 0,
    reason: '',
    intensity: 0,
    vx: 0,
    vz: 0,
    yawVel: 0,
    joltPitch: 0,
    joltRoll: 0,
    joltY: 0,
    phase: 0,
    shakeMag: 0,
    impactSpeedKmh: 0,
    impactRpm: 800,
  };

  function classifyCrashTier(speedKmh) {
    if (speedKmh < 18) return 'light';
    if (speedKmh < 42) return 'medium';
    if (speedKmh < 68) return 'heavy';
    return 'extreme';
  }

  function computeCrashIntensity(speedMps, rpm, redlineRpm = 7000) {
    const sAbs = Math.abs(speedMps || 0);
    const rpmNorm = Math.max(0, Math.min(1.15, ((rpm || 800) - 700) / Math.max(1500, redlineRpm - 700)));
    const speedFactor = 0.25 + Math.min(2.35, sAbs * 0.135);
    const rpmFactor = 0.68 + 0.95 * rpmNorm;
    return Math.min(3.2, speedFactor * rpmFactor);
  }

  function triggerCrash({
    carState,
    agentId = null,
    impactV = carState.v,
    safePose = null,
    rpm = 1500,
    redline = 7000,
    steerRad = 0,
    reason = 'obstacle',
    unifiedCity = null,
    recoverToPlay = false,
  }) {
    const vSigned = impactV || 0;
    const speedKmh = Math.round(Math.abs(vSigned) * 3.6);
    const tier = classifyCrashTier(speedKmh);
    const dirSign = vSigned >= 0 ? 1 : -1;
    const intensity = computeCrashIntensity(vSigned, rpm, redline);
    const isGlancing = Math.abs(steerRad) > 0.22 && speedKmh < 38;

    const fwdX = -Math.sin(carState.a) * dirSign;
    const fwdZ = -Math.cos(carState.a) * dirSign;
    const rightX = Math.cos(carState.a);
    const rightZ = -Math.sin(carState.a);

    if (safePose) {
      carState.x = safePose.x;
      carState.z = safePose.z;
      carState.a = safePose.a;
    }

    let reboundSpeed, latDeflect, yawRate, duration, sparkCount, allowSmoke;
    const sideSign = Math.abs(steerRad) > 0.03
      ? Math.sign(steerRad)
      : ((Math.round((carState.x + carState.z) * 11) % 2 === 0) ? 1 : -1);

    if (tier === 'light') {
      reboundSpeed = 1.3 + intensity * 1.3;
      latDeflect = sideSign * (0.25 + intensity * 0.35);
      yawRate = sideSign * (0.30 + intensity * 0.50) * dirSign;
      duration = 0.24 + intensity * 0.08;
      sparkCount = 6;
      allowSmoke = false;
      state.hazardRemain = 0.6;
    } else if (tier === 'medium') {
      reboundSpeed = 2.4 + intensity * 2.3;
      latDeflect = sideSign * (0.75 + intensity * 0.90);
      yawRate = sideSign * (1.15 + intensity * 1.35) * dirSign;
      duration = 0.45 + intensity * 0.11;
      sparkCount = 12;
      allowSmoke = true;
      state.hazardRemain = 1.8;
    } else if (tier === 'heavy') {
      reboundSpeed = 3.6 + intensity * 3.1;
      latDeflect = sideSign * (1.30 + intensity * 1.45);
      yawRate = sideSign * (2.10 + intensity * 2.05) * dirSign;
      duration = 0.68 + intensity * 0.12;
      sparkCount = 15;
      allowSmoke = true;
      state.hazardRemain = 2.8;
    } else {
      // 'extreme' (> 68 km/jam): massive kinetic slide, double-jolt & dramatic spinout!
      reboundSpeed = 4.8 + intensity * 3.8;
      latDeflect = sideSign * (1.85 + intensity * 1.85);
      yawRate = sideSign * (2.95 + intensity * 2.45) * dirSign;
      duration = Math.min(1.12, 0.82 + intensity * 0.12);
      sparkCount = 16;
      allowSmoke = true;
      state.hazardRemain = 3.6;
    }

    state.active = true;
    state.recoverToPlay = !!recoverToPlay;
    state.tier = tier;
    state.isGlancing = isGlancing;
    state.reason = reason;
    state.intensity = intensity;
    state.duration = duration;
    state.timer = duration;
    state.vx = -fwdX * reboundSpeed + rightX * latDeflect;
    state.vz = -fwdZ * reboundSpeed + rightZ * latDeflect;
    state.yawVel = yawRate;
    state.phase = 0;
    state.shakeMag =
      tier === 'light' ? 0.08 :
      tier === 'medium' ? 0.26 :
      tier === 'heavy' ? 0.56 : 0.92;
    state.impactSpeedKmh = speedKmh;
    state.impactRpm = Math.round(rpm);

    if (agentId != null && unifiedCity && unifiedCity.applyImpactToNearestAgent) {
      const noseX = carState.x + fwdX * 2.1;
      const noseZ = carState.z + fwdZ * 2.1;
      unifiedCity.applyImpactToNearestAgent(
        carState.x,
        carState.z,
        fwdX * (2.4 + intensity * 5.4) + rightX * latDeflect * 0.5,
        fwdZ * (2.4 + intensity * 5.4) + rightZ * latDeflect * 0.5,
        -state.yawVel * 0.88, agentId
      );
    }

    fxGroup.visible = true;
    const hitX = carState.x + fwdX * 2.02;
    const hitY = (carState.y || 0) + 0.48;
    const hitZ = carState.z + fwdZ * 2.02;
    particles.forEach((p, idx) => {
      if (!p.isSmoke && idx >= sparkCount) {
        p.life = 0;
        p.mesh.visible = false;
        return;
      }
      if (p.isSmoke && !allowSmoke) {
        p.life = 0;
        p.mesh.visible = false;
        return;
      }
      const ang = (idx / particles.length) * Math.PI * 2 + (idx % 3) * 0.4;
      const spd = (p.isSmoke ? 1.45 : 4.2) * (0.45 + intensity * 0.58);
      p.mesh.position.set(hitX, hitY + (p.isSmoke ? 0.15 : 0), hitZ);
      p.vx = Math.cos(ang) * spd - fwdX * spd * 0.45;
      p.vy = (p.isSmoke ? 1.25 : 2.6) + (idx % 4) * 0.52 * intensity;
      p.vz = Math.sin(ang) * spd - fwdZ * spd * 0.45;
      p.maxLife = p.isSmoke ? (0.50 + intensity * 0.25) : (0.28 + intensity * 0.17);
      p.life = p.maxLife;
      p.mesh.scale.setScalar(p.isSmoke ? 0.62 : (0.68 + intensity * 0.36));
      if (p.isSmoke) p.mesh.material.opacity = 0.56;
      p.mesh.visible = true;
    });

    return state;
  }

  function step(dt, carState, collisionCheckFn = null) {
    const cdt = Math.min(0.05, Math.max(0, dt));
    if (state.hazardRemain > 0) state.hazardRemain = Math.max(0, state.hazardRemain - cdt);

    let anyAlive = false;
    if (fxGroup.visible) {
      for (const p of particles) {
        if (p.life <= 0) continue;
        p.life -= cdt;
        if (p.life <= 0) {
          p.mesh.visible = false;
          continue;
        }
        anyAlive = true;
        p.mesh.position.x += p.vx * cdt;
        p.mesh.position.y += p.vy * cdt;
        p.mesh.position.z += p.vz * cdt;
        if (p.isSmoke) {
          p.vy *= Math.exp(-1.5 * cdt);
          const u = 1 - p.life / p.maxLife;
          p.mesh.scale.setScalar(0.62 + u * 1.7);
          p.mesh.material.opacity = 0.52 * (1 - u);
        } else {
          p.vy -= 11.5 * cdt;
          if (p.mesh.position.y < (carState.y || 0) + 0.04) {
            p.mesh.position.y = (carState.y || 0) + 0.04;
            p.vy = Math.abs(p.vy) * 0.42;
          }
          p.mesh.lookAt(
            p.mesh.position.x + p.vx,
            p.mesh.position.y + p.vy,
            p.mesh.position.z + p.vz
          );
        }
      }
      if (!anyAlive) fxGroup.visible = false;
    }

    if (!state.active) return null;

    state.timer -= cdt;
    state.phase += cdt;

    const candX = carState.x + state.vx * cdt;
    const candZ = carState.z + state.vz * cdt;
    const candA = carState.a + state.yawVel * cdt;

    if (!collisionCheckFn || !collisionCheckFn(candX, candZ, candA)) {
      carState.x = candX;
      carState.z = candZ;
      carState.a = candA;
    } else if (!collisionCheckFn(candX, candZ, carState.a)) {
      carState.x = candX;
      carState.z = candZ;
      state.yawVel *= -0.35;
    } else {
      state.vx *= -0.35;
      state.vz *= -0.35;
      state.yawVel *= 0.4;
    }

    const damp = Math.exp(-4.5 * cdt);
    state.vx *= damp;
    state.vz *= damp;
    state.yawVel *= Math.exp(-3.9 * cdt);

    const env = Math.exp(-4.3 * state.phase);
    const osc = Math.cos(state.phase * 21.0);
    const hop = Math.abs(Math.sin(state.phase * 14.0));
    const jScale =
      state.tier === 'light' ? 0.45 :
      state.tier === 'medium' ? 0.85 :
      state.tier === 'heavy' ? 1.15 : 1.42;
    state.joltPitch = env * osc * (0.06 + state.intensity * 0.08) * jScale;
    state.joltRoll = env * Math.sin(state.phase * 17.5) * (0.05 + state.intensity * 0.09) * jScale;
    state.joltY = env * hop * Math.min(0.45, (0.05 + state.intensity * 0.11) * jScale);
    state.shakeMag *= Math.exp(-5.0 * cdt);

    if (state.timer <= 0) {
      state.active = false;
      state.joltPitch = 0;
      state.joltRoll = 0;
      state.joltY = 0;
      state.shakeMag = 0;
      return state.recoverToPlay ? 'resume_play' : 'open_fail';
    }
    return null;
  }

  function reset() {
    state.active = false;
    state.recoverToPlay = false;
    state.timer = 0;
    state.hazardRemain = 0;
    state.vx = 0;
    state.vz = 0;
    state.yawVel = 0;
    state.joltPitch = 0;
    state.joltRoll = 0;
    state.joltY = 0;
    state.shakeMag = 0;
    fxGroup.visible = false;
    for (const p of particles) {
      p.life = 0;
      p.mesh.visible = false;
    }
  }

  return {
    state,
    classifyCrashTier,
    computeCrashIntensity,
    triggerCrash,
    step,
    reset,
  };
}
