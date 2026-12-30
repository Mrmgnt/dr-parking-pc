/**
 * Intelligent Driver Model (IDM — Treiber, Hennecke & Helbing, 2000)
 * Pure longitudinal & multi-class Indonesian urban traffic simulator:
 *
 *   a_IDM = a * [ 1 - (v / v0)^delta - (s*(v, dv) / s)^2 ]
 *   s*(v, dv) = s0 + max(0, v * T + (v * dv) / (2 * sqrt(a * b)))
 *
 * Features:
 * - Distinct desired speeds (v0), headways (T), minimum gaps (s0), and lengths per vehicle class
 * - Periodic Angkot "ngetem" (curbside passenger stops) triggering natural congestion waves
 * - Motorcycle lane-filtering along Jakarta's green bike lanes when car lanes slow down
 * - Player-as-leader detection so traffic smoothly brakes behind the player
 */

export const IDM_PROFILES = {
  angkot:      { v0: 8.4,  a: 1.35, b: 2.1, s0: 1.8, T: 1.45, len: 3.95, halfW: 0.85, canNgetem: true },
  bluebird:    { v0: 10.8, a: 1.75, b: 2.4, s0: 2.0, T: 1.30, len: 4.38, halfW: 0.88 },
  evtaxi:      { v0: 11.4, a: 2.05, b: 2.5, s0: 2.0, T: 1.25, len: 4.42, halfW: 0.89 },
  yaris:       { v0: 11.8, a: 1.95, b: 2.5, s0: 2.1, T: 1.25, len: 3.95, halfW: 0.86 },
  lcgc:        { v0: 9.8,  a: 1.55, b: 2.2, s0: 1.9, T: 1.35, len: 3.68, halfW: 0.83 },
  mpv:         { v0: 10.5, a: 1.65, b: 2.3, s0: 2.2, T: 1.40, len: 4.48, halfW: 0.89 },
  grab_ojol:   { v0: 12.8, a: 2.65, b: 3.2, s0: 1.05, T: 0.78, len: 1.85, halfW: 0.38, isScooter: true },
  vario_red:   { v0: 13.4, a: 2.75, b: 3.3, s0: 1.00, T: 0.74, len: 1.85, halfW: 0.38, isScooter: true },
  scoopy_navy: { v0: 10.6, a: 2.25, b: 2.9, s0: 1.15, T: 0.88, len: 1.82, halfW: 0.38, isScooter: true },
};

/**
 * Computes exact IDM longitudinal acceleration (m/s^2).
 * @param {number} v Current speed (m/s, >= 0)
 * @param {number} v0 Desired free-flow speed (m/s, > 0)
 * @param {number} s Net bumper-to-bumper gap to leader (m). Pass Infinity if no leader.
 * @param {number} dv Approaching rate v - v_leader (m/s).
 * @param {object} p Profile parameters { a, b, s0, T, delta=4 }
 */
export function computeIdmAcceleration(v, v0, s, dv, p) {
  const a = p.a ?? 1.8;
  const b = p.b ?? 2.4;
  const s0 = p.s0 ?? 2.0;
  const T = p.T ?? 1.3;
  const delta = p.delta ?? 4;

  const effV0 = Math.max(0.5, v0);
  const freeTerm = 1.0 - Math.pow(Math.max(0, v) / effV0, delta);

  if (!Number.isFinite(s) || s > 180) {
    return a * freeTerm;
  }

  const safeGap = Math.max(0.12, s);
  const sStar = s0 + Math.max(0, v * T + (v * dv) / (2.0 * Math.sqrt(a * b)));
  const interactionTerm = Math.pow(sStar / safeGap, 2);

  // Clamp extreme emergency deceleration so numerical integration stays rock-steady
  return Math.max(-8.5, a * (freeTerm - interactionTerm));
}

function deterministicJitter(idx) {
  const x = Math.sin((idx + 1) * 12.9898) * 43758.5453;
  return x - Math.floor(x); // [0..1)
}

/**
 * Creates a multi-lane IDM traffic simulation along a curved road centerline zCenter(x).
 */
export function createIdmTrafficSimulation({
  minX = -380,
  maxX = 380,
  roadCenterZ = () => 0,
  roadSlope = () => 0,
  lanes = [],
  ngetemZones = [],
  vehicles = [],
}) {
  // Agent list
  const agents = vehicles.map((cfg, idx) => {
    const baseProf = IDM_PROFILES[cfg.type] || IDM_PROFILES.lcgc;
    const jit = 0.88 + deterministicJitter(idx) * 0.26; // +-13% personality speed difference!
    return {
      id: idx,
      type: cfg.type,
      mesh: cfg.mesh,
      dir: cfg.dir, // +1 eastbound (+X), -1 westbound (-X)
      laneIdx: cfg.laneIdx,
      homeLat: cfg.latOffset, // LOCKED home lane offset so dir=-1 NEVER crosses into dir=+1 lanes!
      latOffset: cfg.latOffset,
      targetLat: cfg.latOffset,
      x: cfg.x,
      v: (cfg.initialSpeed ?? baseProf.v0 * 0.7) * jit,
      v0: baseProf.v0 * jit,
      accelSmooth: 0,
      prof: baseProf,
      braking: false,
      ngetemTimer: 0,
      ngetemCooldown: 4 + (idx % 5) * 3,
    };
  });

  function step(dt, playerState = null) {
    const clampedDt = Math.min(0.05, Math.max(0, dt));
    if (clampedDt <= 0) return;

    // 1. Update angkot ngetem timers & bottleneck triggers
    for (const ag of agents) {
      if (ag.ngetemTimer > 0) {
        ag.ngetemTimer -= clampedDt;
        if (ag.ngetemTimer <= 0) {
          ag.ngetemTimer = 0;
          ag.ngetemCooldown = 16;
        }
      } else if (ag.prof.canNgetem) {
        ag.ngetemCooldown = Math.max(0, ag.ngetemCooldown - clampedDt);
        if (ag.ngetemCooldown <= 0) {
          for (const nz of ngetemZones) {
            if (nz.dir === ag.dir && Math.abs(ag.x - nz.x) < 6.0) {
              ag.ngetemTimer = nz.duration || 4.8;
              break;
            }
          }
        }
      }
    }

    // 2. Non-wrapping open-corridor leader search + smoothed acceleration (zero phantom wrap-around braking!)
    const roadSpan = maxX - minX;

    for (const ag of agents) {
      let bestGap = Infinity;
      let leaderV = ag.v0;
      const latTol = ag.prof.isScooter ? 0.95 : 1.65;

      for (const other of agents) {
        if (other === ag || other.dir !== ag.dir) continue;
        if (Math.abs(other.latOffset - ag.latOffset) > latTol) continue;

        const dx = (other.x - ag.x) * ag.dir;
        // Only consider leaders actually ahead in the corridor (no wrap-around phantom stops!)
        if (dx <= 0 || dx > 160) continue;
        const netGap = dx - (ag.prof.len * 0.5 + other.prof.len * 0.5);
        if (netGap < bestGap) {
          bestGap = netGap;
          leaderV = other.v;
        }
      }

      if (playerState) {
        const pLat = playerState.z - roadCenterZ(playerState.x);
        if (Math.abs(pLat - ag.latOffset) < 1.85) {
          const dxP = (playerState.x - ag.x) * ag.dir;
          if (dxP > 0 && dxP < 95) {
            const pSpeedAlong = Math.max(0, (playerState.v || 0) * (-Math.sin(playerState.a || 0)) * ag.dir);
            const netGapP = dxP - (ag.prof.len * 0.5 + 2.35);
            if (netGapP < bestGap) {
              bestGap = netGapP;
              leaderV = pSpeedAlong;
            }
          }
        }
      }

      let localV0 = ag.v0;
      for (const nz of ngetemZones) {
        if (nz.slowdown && Math.abs(ag.x - nz.x) < (nz.radius || 22)) {
          localV0 = Math.min(localV0, nz.maxV || 5.2);
        }
      }

      let rawAccel;
      if (ag.ngetemTimer > 0) {
        rawAccel = -2.2;
      } else {
        const dv = ag.v - leaderV;
        rawAccel = computeIdmAcceleration(ag.v, localV0, bestGap, dv, ag.prof);
      }

      // Exponential jerk-limiter so vehicles accelerate & brake smoothly like real automatic cars!
      const smoothRate = rawAccel < ag.accelSmooth ? 11.0 : 6.5;
      ag.accelSmooth += (rawAccel - ag.accelSmooth) * Math.min(1, clampedDt * smoothRate);

      if (ag.prof.isScooter && bestGap < 7.5 && leaderV < 3.8) {
        const bikeEdge = ag.dir > 0 ? -7.7 : 7.7;
        ag.targetLat = bikeEdge;
      } else if (ag.prof.isScooter && bestGap > 18) {
        ag.targetLat = ag.homeLat;
      }

      // Strictly clamp lateral sign to travel direction: dir=+1 ALWAYS < -0.9, dir=-1 ALWAYS > +0.9!
      if (ag.dir > 0) ag.targetLat = Math.min(-1.2, ag.targetLat);
      else ag.targetLat = Math.max(1.2, ag.targetLat);

      ag.latOffset += (ag.targetLat - ag.latOffset) * Math.min(1, clampedDt * 2.5);
      if (ag.dir > 0) ag.latOffset = Math.min(-1.2, ag.latOffset);
      else ag.latOffset = Math.max(1.2, ag.latOffset);

      ag.v = Math.max(0, ag.v + ag.accelSmooth * clampedDt);
      ag.x += ag.dir * ag.v * clampedDt;

      // Safe respawn at entry end in its OWN homeLat (fixes wrong-way lane bug!)
      if (ag.x > maxX || ag.x < minX) {
        ag.x = ag.x > maxX ? ag.x - roadSpan : ag.x + roadSpan;
        ag.accelSmooth = 0;
        ag.latOffset = ag.homeLat;
        ag.targetLat = ag.homeLat;
      }

      ag.braking = ag.accelSmooth < -0.55 || (ag.v < 0.25 && (bestGap < 4.5 || ag.ngetemTimer > 0));

      // Sync 3D mesh pose along curved road using true perpendicular normal (nx, nz) + blendshape nod!
      if (ag.mesh) {
        const cz = roadCenterZ(ag.x);
        const slope = roadSlope(ag.x);
        const roadYaw = -Math.atan2(slope, 1.0);
        const invL = 1.0 / Math.hypot(1.0, slope);
        const nx = -slope * invL;
        const nz = 1.0 * invL;

        ag.mesh.position.set(ag.x + nx * ag.latOffset, 0, cz + nz * ag.latOffset);
        ag.mesh.rotation.y = (ag.dir > 0 ? roadYaw - Math.PI / 2 : roadYaw + Math.PI / 2);
        if (ag.mesh.userData.setBraking) {
          ag.mesh.userData.setBraking(ag.braking);
        }
        if (ag.mesh.userData.setPitchMorph) {
          ag.mesh.userData.setPitchMorph(Math.max(0, Math.min(1, -ag.accelSmooth * 0.35)));
        }
      }
    }
  }

  return { agents, step };
}

