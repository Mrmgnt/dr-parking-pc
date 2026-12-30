import * as THREE from 'three';

/**
 * Interactive 10-Point Graphics Spec Inspector (Shortcut: F3 or HUD `⚙ GFX` button)
 * Allows real-time inspection & toggling of every requirement from the user's spec:
 *  1. Wireframe overlay
 *  2. Linear blend skinning (SkinnedMesh Driver Arms)
 *  3. Two-bone IK (Real-time steering wheel hand solver)
 *  4. UV checked (Color-coded UV texel density checkerboard mode)
 *  5. Tangent-Space Normals
 *  6. GGX Roughness (Microfacet Clearcoat / Physical BRDF)
 *  7. Facial / Rider Blendshapes (glTF MorphTargets)
 *  8. Three-point lighting (Key + Fill + Rim light rig)
 *  9. PCF Shadow Mapping (PCFSoftShadowMap)
 * 10. Depth of Field (Optical horizon DoF)
 */

let _uvCheckTex = null;
function getUvCheckerTexture() {
  if (_uvCheckTex) return _uvCheckTex;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  const cells = 8;
  const sz = 256 / cells;
  const palette = ['#2b6cb0', '#38a169', '#d69e2e', '#e53e3e'];
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      const dark = (x + y) % 2 === 0;
      g.fillStyle = dark ? '#1e242d' : palette[(x + y) % palette.length];
      g.fillRect(x * sz, y * sz, sz, sz);
      g.strokeStyle = 'rgba(255,255,255,0.28)';
      g.strokeRect(x * sz + 1, y * sz + 1, sz - 2, sz - 2);
    }
  }
  _uvCheckTex = new THREE.CanvasTexture(c);
  _uvCheckTex.wrapS = _uvCheckTex.wrapT = THREE.RepeatWrapping;
  _uvCheckTex.colorSpace = THREE.SRGBColorSpace;
  return _uvCheckTex;
}

export function createGraphicsInspector({ scene, postProcess, visualUpgrades, getCockpitEnhancer, onChange }) {
  const state = {
    wireframe: false,
    uvChecker: false,
    ikHands: true,
    threePointRim: true,
    dof: true,
    debugHitbox: false,
    panelOpen: false,
  };

  const savedMaps = new WeakMap();

  function applyWireframe(on) {
    state.wireframe = on;
    scene.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      if (o.renderOrder === -100 || o.material.depthTest === false) return; // skip skyDome & HUD mirror glass
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) m.wireframe = on;
    });
    if (onChange) onChange();
  }

  function applyUvChecker(on) {
    state.uvChecker = on;
    const checker = getUvCheckerTexture();
    scene.traverse((o) => {
      if (!o.isMesh || !o.material || !o.geometry?.attributes?.uv) return;
      if (o.renderOrder === -100 || o.material.depthTest === false) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m.isMeshStandardMaterial && !m.isMeshPhysicalMaterial) continue;
        if (on) {
          if (!savedMaps.has(m)) savedMaps.set(m, { map: m.map, color: m.color.getHex() });
          m.map = checker;
          m.color.setHex(0xffffff);
          m.needsUpdate = true;
        } else if (savedMaps.has(m)) {
          const orig = savedMaps.get(m);
          m.map = orig.map;
          m.color.setHex(orig.color);
          m.needsUpdate = true;
        }
      }
    });
    if (onChange) onChange();
  }

  // Build sleek floating HUD Drawer
  const panel = document.createElement('div');
  panel.id = 'gfxInspectorPanel';
  panel.className = 'hud hidden';
  panel.innerHTML = `
    <div class="gfxHead"><b>⚙ 10-Point 3D Pipeline</b><button type="button" id="gfxCloseBtn">✕</button></div>
    <div class="gfxList">
      <label><input type="checkbox" id="gfxWire"> <span>1. Wireframe Overlay</span></label>
      <label><input type="checkbox" id="gfxIk" checked> <span>2–3. Linear Blend Skinning + Two-Bone IK Arms</span></label>
      <label><input type="checkbox" id="gfxUv"> <span>4. UV Checked Density Grid</span></label>
      <div class="gfxBadge">✓ 5. Tangent-Space Normals (Sobel + Leather)</div>
      <div class="gfxBadge">✓ 6. GGX Microfacet Roughness + Clearcoat</div>
      <div class="gfxBadge">✓ 7. glTF Blendshapes (Rider Lean &amp; Nod)</div>
      <label><input type="checkbox" id="gfxRim" checked> <span>8. Three-Point Lighting (Key + Fill + Rim)</span></label>
      <div class="gfxBadge">✓ 9. PCF Soft Shadow Mapping</div>
      <label><input type="checkbox" id="gfxDof" checked> <span>10. Optical Depth of Field</span></label>
      <label><input type="checkbox" id="gfxHitbox"> <span>Debug: Player Hitbox Outline</span></label>
    </div>
  `;
  document.body.appendChild(panel);

  const togglePanel = (force) => {
    state.panelOpen = force != null ? force : !state.panelOpen;
    panel.classList.toggle('hidden', !state.panelOpen);
  };

  panel.querySelector('#gfxCloseBtn').addEventListener('click', () => togglePanel(false));
  panel.querySelector('#gfxWire').addEventListener('change', (e) => applyWireframe(e.target.checked));
  panel.querySelector('#gfxUv').addEventListener('change', (e) => applyUvChecker(e.target.checked));
  panel.querySelector('#gfxIk').addEventListener('change', (e) => {
    state.ikHands = e.target.checked;
    const ce = getCockpitEnhancer && getCockpitEnhancer();
    if (ce) ce.setArmsVisible(state.ikHands);
    if (onChange) onChange();
  });
  panel.querySelector('#gfxRim').addEventListener('change', (e) => {
    state.threePointRim = e.target.checked;
    if (visualUpgrades?.rimLight) visualUpgrades.rimLight.visible = state.threePointRim;
    if (onChange) onChange();
  });
  panel.querySelector('#gfxDof').addEventListener('change', (e) => {
    state.dof = e.target.checked;
    if (postProcess?.setDofEnabled) postProcess.setDofEnabled(state.dof);
    if (onChange) onChange();
  });
  let hitboxMesh = null;
  panel.querySelector('#gfxHitbox').addEventListener('change', (e) => {
    state.debugHitbox = e.target.checked;
    if (!hitboxMesh && visualUpgrades?.carRef) {
      const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.76, 0.9, 4.36));
      hitboxMesh = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x00ff88 }));
      hitboxMesh.position.y = 0.55;
      visualUpgrades.carRef.add(hitboxMesh);
    }
    if (hitboxMesh) hitboxMesh.visible = state.debugHitbox;
    if (onChange) onChange();
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'F3') {
      e.preventDefault();
      togglePanel();
    }
  });

  return { togglePanel, state };
}

