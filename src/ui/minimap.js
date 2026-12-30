/**
 * Lightweight 2D Tactical GPS Minimap (Top-Left HUD) — Dr Parking ID v9.5
 *
 * Features:
 *  - Zero WebGL draw-call overhead: pre-samples the 2.4 km closed-loop spline once into 220 2D points
 *  - Heading-Up rotating radar (click/tap minimap to toggle Heading-Up vs North-Up!)
 *  - Live Traffic Congestion ("MACET" / "PADAT") color-coded road arcs
 *  - Live surrounding NPC cars (sky-blue) & motorcycles/ojol (amber)
 *  - Target parking pin (`P`) with edge-clamped directional indicator when far away
 *  - Rotating `U` (Utara/North) compass badge
 */

export function createMinimapController({
  sampleLoop,
  loopLength,
  isInAlleySector,
} = {}) {
  const canvas = document.getElementById('minimapCanvas');
  const wrap = document.getElementById('minimapWrap');
  const trafficBadge = document.getElementById('minimapTraffic');
  const modeHint = document.getElementById('minimapOrient');
  if (!canvas || !wrap || !sampleLoop || !loopLength) return null;

  const ctx = canvas.getContext('2d');
  const SAMPLES = 220;
  const roadPts = [];
  for (let i = 0; i < SAMPLES; i++) {
    const s = (i / SAMPLES) * loopLength;
    const p = sampleLoop(s);
    roadPts.push({ s, x: p.x, z: p.z, alley: isInAlleySector ? isInAlleySector(s) : false });
  }

  let headingUp = true;
  wrap.addEventListener('click', () => {
    headingUp = !headingUp;
    if (modeHint) modeHint.textContent = headingUp ? 'HEAD-UP' : 'UTARA';
  });

  function isSInArc(s, sA, sB) {
    if (sA <= sB) return s >= sA && s <= sB;
    return s >= sA || s <= sB;
  }

  let frameSkip = 0;
  let lastBadgeKey = '';

  function update({
    carState,
    unifiedCity = null,
    target = null,
    showTarget = false,
    visible = true,
    tSec = 0,
  }) {
    wrap.classList.toggle('hidden', !visible);
    if (!visible || !carState) return;

    // Render at ~30 Hz (every 2nd visual frame) so CPU usage is < 0.06ms/frame!
    if ((frameSkip++ & 1) === 1) return;

    const W = canvas.width;
    const H = canvas.height;
    const cx = W * 0.5;
    const cy = H * 0.56;
    const scale = W / 260; // 260m diameter radar window (~130m ahead)

    ctx.clearRect(0, 0, W, H);

    // Circular radar dark backdrop
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, W * 0.5, W * 0.48, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(13, 18, 25, 0.86)';
    ctx.fill();
    ctx.clip();

    // Subtle range ring
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.13)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, 65 * scale, 0, Math.PI * 2);
    ctx.stroke();

    // Transform world (wx, wz) -> minimap pixel (mx, my)
    // In core.js, yaw=0 faces North (-Z), +X is East.
    // For Heading-Up: player forward (-sin a, -cos a) maps to UP (0, -1), right (cos a, -sin a) maps to RIGHT (+1, 0)!
    const cosA = Math.cos(carState.a || 0);
    const sinA = Math.sin(carState.a || 0);
    function toRadar(wx, wz) {
      const dx = wx - carState.x;
      const dz = wz - carState.z;
      if (!headingUp) {
        return [cx + dx * scale, W * 0.5 + dz * scale];
      }
      const rx = dx * cosA - dz * sinA;
      const fy = -dx * sinA - dz * cosA;
      return [cx + rx * scale, cy - fy * scale];
    }

    // 1. PGC 3-Story Mall Garage Footprint (-35..33, -24..24)
    const mallCorners = [[-35, -24], [33, -24], [33, 24], [-35, 24]].map(([x, z]) => toRadar(x, z));
    ctx.fillStyle = 'rgba(56, 82, 112, 0.45)';
    ctx.strokeStyle = 'rgba(125, 175, 225, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    mallCorners.forEach(([mx, my], idx) => (idx === 0 ? ctx.moveTo(mx, my) : ctx.lineTo(mx, my)));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 2. Closed-Loop Roadway (Arterial wide band + narrower Cipondoh alley band)
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < SAMPLES; i++) {
      const A = roadPts[i];
      const B = roadPts[(i + 1) % SAMPLES];
      const [ax, ay] = toRadar(A.x, A.z);
      const [bx, by] = toRadar(B.x, B.z);
      if ((ax < -30 && bx < -30) || (ax > W + 30 && bx > W + 30) || (ay < -30 && by < -30) || (ay > H + 30 && by > H + 30)) {
        continue;
      }
      ctx.strokeStyle = A.alley ? '#64748b' : '#3b495c';
      ctx.lineWidth = (A.alley ? 5.2 : 9.2) * (W / 160);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }

    // Center road lane guideline
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.24)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i <= SAMPLES; i++) {
      const P = roadPts[i % SAMPLES];
      const [px, py] = toRadar(P.x, P.z);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // 3. Live Traffic Congestion ("MACET" / "PADAT") Overlay Arcs
    let activeZones = [];
    if (unifiedCity && unifiedCity.getActiveCongestionZones) {
      activeZones = unifiedCity.getActiveCongestionZones(tSec).filter((z) => z.severity > 0);
      for (const cz of activeZones) {
        ctx.strokeStyle = cz.severity === 2 ? 'rgba(239, 68, 68, 0.85)' : 'rgba(245, 158, 11, 0.78)';
        ctx.lineWidth = 4.6 * (W / 160);
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < SAMPLES; i++) {
          const P = roadPts[i];
          if (isSInArc(P.s, cz.sStart, cz.sEnd)) {
            const [px, py] = toRadar(P.x, P.z);
            if (!started) { ctx.moveTo(px, py); started = true; }
            else ctx.lineTo(px, py);
          } else {
            started = false;
          }
        }
        ctx.stroke();
      }
    }

    // 4. Surrounding Active Traffic Vehicles (Cars & Scooters)
    if (unifiedCity && unifiedCity.agents) {
      for (const ag of unifiedCity.agents) {
        if (!ag.mesh) continue;
        const wx = ag.mesh.position.x;
        const wz = ag.mesh.position.z;
        if (Math.abs(wx - carState.x) > 135 || Math.abs(wz - carState.z) > 135) continue;
        const [mx, my] = toRadar(wx, wz);
        ctx.fillStyle = ag.prof.isScooter ? '#fbbf24' : '#7dd3fc';
        ctx.beginPath();
        ctx.arc(mx, my, ag.prof.isScooter ? 1.9 : 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 5. Target Parking Pin (`P`) — clamped to radar rim if outside range so player always sees direction!
    if (showTarget && target) {
      let [tx, ty] = toRadar(target.x, target.z);
      const rCx = cx;
      const rCy = W * 0.5;
      const maxR = W * 0.41;
      const dR = Math.hypot(tx - rCx, ty - rCy);
      const clamped = dR > maxR;
      if (clamped) {
        tx = rCx + ((tx - rCx) / dR) * maxR;
        ty = rCy + ((ty - rCy) / dR) * maxR;
      }
      ctx.fillStyle = '#2fe05c';
      ctx.beginPath();
      ctx.arc(tx, ty, clamped ? 5.5 : 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#07170d';
      ctx.font = '900 9px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('P', tx, ty + 0.5);
    }

    // 6. Player Vehicle Arrow
    const [px, py] = headingUp ? [cx, cy] : toRadar(carState.x, carState.z);
    ctx.save();
    ctx.translate(px, py);
    if (!headingUp) ctx.rotate(-(carState.a || 0));
    ctx.fillStyle = '#ff7a1f';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -7.5);
    ctx.lineTo(5.4, 5.8);
    ctx.lineTo(0, 3.2);
    ctx.lineTo(-5.4, 5.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 7. North Compass Indicator (`U` = Utara) on outer rim
    const nAng = headingUp ? (carState.a || 0) - Math.PI / 2 : -Math.PI / 2;
    const nR = W * 0.41;
    const nx = cx + Math.cos(nAng) * nR;
    const ny = W * 0.5 + Math.sin(nAng) * nR;
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(nx, ny, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f87171';
    ctx.font = '900 9px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('U', nx, ny + 0.5);

    ctx.restore();

    // Outer crisp bezel ring
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, W * 0.5, W * 0.475, 0, Math.PI * 2);
    ctx.stroke();

    // Update live traffic density badge only on change
    if (trafficBadge && unifiedCity && unifiedCity.getTrafficInteractionReport) {
      const rep = unifiedCity.getTrafficInteractionReport();
      const statusKey = rep.inTrafficJam ? 'macet' : (rep.nearbySlowCount >= 2 ? 'padat' : 'lancar');
      if (statusKey !== lastBadgeKey) {
        lastBadgeKey = statusKey;
        trafficBadge.className = 'mmBadge ' + statusKey;
        trafficBadge.textContent =
          statusKey === 'macet' ? 'Lalu lintas: MACET' :
          statusKey === 'padat' ? 'Lalu lintas: PADAT' : 'Lalu lintas: LANCAR';
      }
    }
  }

  return { update };
}
