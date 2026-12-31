import * as THREE from 'three';

/**
 * Lightweight fake-volumetric light cones & light shafts using an additive
 * Fresnel + axial-falloff GLSL shader (zero raymarching cost, 60 FPS on mobile).
 */
export function createVolumetricConeMaterial({
  color = 0xfff0cc,
  opacity = 0.22,
} = {}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
    },
    vertexShader: `
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        mat3 nMat = mat3(modelMatrix * instanceMatrix);
        vNormalW = normalize(nMat * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        // Soft edge falloff so polygon silhouette never shows
        float fresnel = pow(clamp(abs(dot(normalize(vNormalW), viewDir)), 0.0, 1.0), 1.75);
        // Axial fade from lamp apex (vUv.y=1) down to ground (vUv.y=0)
        float axial = smoothstep(0.0, 0.28, vUv.y) * pow(vUv.y, 0.65);
        float a = fresnel * axial * uOpacity * (1.0 - smoothstep(30.0, 75.0, distance(cameraPosition, vWorldPos)));
        if (a < 0.003) discard;
        gl_FragColor = vec4(uColor * a * 1.35, a);
      }
    `,
  });
}

// Non-instanced version for player car headlight beams
function createSingleConeMaterial(color = 0xfff4d8, opacity = 0.24) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
    },
    vertexShader: `
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(clamp(abs(dot(normalize(vNormalW), viewDir)), 0.0, 1.0), 1.7);
        float axial = smoothstep(0.0, 0.35, vUv.y) * (0.35 + 0.65 * vUv.y);
        float a = fresnel * axial * uOpacity;
        if (a < 0.003) discard;
        gl_FragColor = vec4(uColor * a * 1.4, a);
      }
    `,
  });
}

export function createVolumetricLightManager() {
  const registeredMaterials = [];
  const groups = [];
  let tier = 0, mirror = false;
  function sync() {
    for (const g of groups) g.visible = !mirror && tier < 2 && (!g.isInstancedMesh || (tier === 0 && baseMultiplier > 0.1));
  }
  let baseMultiplier = 0.14; // default 'siang' subtle shaft; ramps up in 'sore' & 'malam'

  function registerMat(mat, maxOpacity) {
    mat.userData.maxOpacity = maxOpacity;
    mat.uniforms.uOpacity.value = maxOpacity * baseMultiplier;
    registeredMaterials.push(mat);
  }

  /**
   * Attaches dual volumetric headlight beams + emissive lenses to the player car.
   */
  function attachCarHeadlightBeams(carGroup) {
    const grp = new THREE.Group();
    const len = 8.2;
    // Open-ended cone pointing forward (-Z); apex near lamp, wide mouth forward
    const coneGeo = new THREE.CylinderGeometry(0.11, 1.18, len, 18, 1, true);
    coneGeo.rotateX(Math.PI / 2); // top (+Y, r=0.11) goes to +Z, bottom (-Y, r=1.18) goes to -Z
    // Flip UV.y so apex (+Z, near bumper) has vUv.y=1 and far end (-Z) has vUv.y=0
    const mat = createSingleConeMaterial(0xfff4d6, 0.42);
    registerMat(mat, 0.42);

    const beamL = new THREE.Mesh(coneGeo, mat);
    beamL.position.set(-0.62, 0.62, -2.1 - len * 0.5);
    beamL.rotation.x = -0.055; // slight downward tilt onto asphalt
    const beamR = new THREE.Mesh(coneGeo, mat);
    beamR.position.set(0.62, 0.62, -2.1 - len * 0.5);
    beamR.rotation.x = -0.055;

    // Bright HDR headlamp bulbs so selective UnrealBloomPass catches them!
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    bulbMat.color.setRGB(1.8, 1.72, 1.5);
    const bulbGeo = new THREE.SphereGeometry(0.085, 10, 8);
    const bL = new THREE.Mesh(bulbGeo, bulbMat); bL.position.set(-0.62, 0.68, -2.12);
    const bR = new THREE.Mesh(bulbGeo, bulbMat); bR.position.set(0.62, 0.68, -2.12);

    grp.add(beamL, beamR, bL, bR);
    // Keep on layer 0 only (not layer 2) so mirrors don't waste fill-rate
    carGroup.add(grp);
    groups.push(grp);
    return grp;
  }

  /**
   * Single-draw-call InstancedMesh for dozens of PJU streetlamp volumetric cones!
   * Each item in `cones`: { x, y, z, radius, height }
   */
  function createInstancedStreetCones(cones, { color = 0xffdfa0, maxOpacity = 0.28 } = {}) {
    if (!cones.length) return null;
    const unitGeo = new THREE.CylinderGeometry(0.14, 1.0, 1.0, 16, 1, true);
    const mat = createVolumetricConeMaterial({ color, opacity: maxOpacity });
    registerMat(mat, maxOpacity);

    const inst = new THREE.InstancedMesh(unitGeo, mat, cones.length);
    const dummy = new THREE.Object3D();
    cones.forEach((c, i) => {
      const h = c.height || 5.8;
      const r = c.radius || 2.6;
      dummy.position.set(c.x, (c.y ?? h) - h * 0.5, c.z);
      dummy.scale.set(r, h, r);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    groups.push(inst);
    sync();
    return inst;
  }

  return {
    attachCarHeadlightBeams,
    createInstancedStreetCones,
    setQualityTier(value) { tier = value; sync(); },
    setMirrorPass(active) {
      mirror = active; sync();
    },
    setPresetMultiplier(mult) {
      baseMultiplier = mult;
      sync();
      for (const m of registeredMaterials) {
        m.uniforms.uOpacity.value = m.userData.maxOpacity * baseMultiplier;
      }
    },
  };
}

