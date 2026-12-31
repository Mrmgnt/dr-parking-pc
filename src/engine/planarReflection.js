import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

/**
 * Custom Wet-Puddle / Glossy-Epoxy Planar Reflection shader for Three.js Reflector.
 * Blends real planar reflections through a procedural puddle mask + Fresnel grazing angle
 * + subtle ripple distortion, while automatically hiding during POV mirror passes and low tiers.
 */
const WetPuddleReflectorShader = {
  name: 'WetPuddleReflectorShader',
  uniforms: {
    color: { value: new THREE.Color(0x9fb6c9) },
    tDiffuse: { value: null },
    textureMatrix: { value: new THREE.Matrix4() },
    uOpacity: { value: 0.48 },
    uPuddleFreq: { value: 0.055 },
    uPuddleCoverage: { value: 0.46 },
    uRippleTime: { value: 0.0 },
  },
  vertexShader: `
    uniform mat4 textureMatrix;
    varying vec4 vUvProj;
    varying vec3 vWorldPos;
    void main() {
      vUvProj = textureMatrix * vec4(position, 1.0);
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform float uOpacity;
    uniform float uPuddleFreq;
    uniform float uPuddleCoverage;
    uniform float uRippleTime;
    varying vec4 vUvProj;
    varying vec3 vWorldPos;

    float hash21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }
    float noise2(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float a = hash21(i);
      float b = hash21(i + vec2(1.0, 0.0));
      float c = hash21(i + vec2(0.0, 1.0));
      float d = hash21(i + vec2(1.0, 1.0));
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }

    void main() {
      vec2 wp = vWorldPos.xz * uPuddleFreq;
      float n = noise2(wp) * 0.65 + noise2(wp * 2.3 + 4.1) * 0.35;
      float mask = smoothstep(1.0 - uPuddleCoverage, 1.0 - uPuddleCoverage + 0.22, n);
      if (mask < 0.02) discard;

      // Subtle water surface micro-ripple on projective UV
      vec4 proj = vUvProj;
      float rip = sin(vWorldPos.x * 3.5 + uRippleTime * 1.8) * cos(vWorldPos.z * 3.9 - uRippleTime * 1.4);
      proj.xy += rip * 0.002 * proj.w;

      vec4 refl = texture2DProj(tDiffuse, proj);
      vec3 viewDir = normalize(cameraPosition - vWorldPos);
      float fresnel = pow(1.0 - clamp(abs(viewDir.y), 0.0, 1.0), 2.4);
      float alpha = clamp(mask * uOpacity * (0.15 + 0.78 * fresnel), 0.0, 0.82);

      gl_FragColor = vec4(refl.rgb * color, alpha);
    }
  `,
};

export function createPlanarReflectionManager() {
  const reflectors = [];
  let qualityTier = 0;
  let inMirrorPass = false;
  let inPovMode = false;

  function syncVisibility() {
    for (const item of reflectors) {
      const allowedByTier = qualityTier === 0 && !inPovMode;
      item.mesh.visible = allowedByTier && !inMirrorPass && item.modeActive;
    }
  }

  /**
   * Creates a planar reflector strip (puddles on asphalt or full epoxy sheen in Mall).
   */
  function addReflectorPlane({
    width = 34,
    length = 22,
    x = 0,
    y = 0.014,
    z = 0,
    coverage = 0.46,
    opacity = 0.48,
    freq = 0.06,
    tint = 0xa8bfd4,
    texSize = 512,
    customGeometry = null,
    parent = null,
    tag = 'stage',
  } = {}) {
    const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 1024;
    texSize = Math.min(isDesktop ? 512 : 384, texSize);
    const geo = customGeometry || new THREE.PlaneGeometry(width, length);
    const shaderClone = {
      name: WetPuddleReflectorShader.name,
      uniforms: THREE.UniformsUtils.clone(WetPuddleReflectorShader.uniforms),
      vertexShader: WetPuddleReflectorShader.vertexShader,
      fragmentShader: WetPuddleReflectorShader.fragmentShader,
    };
    shaderClone.uniforms.color.value.setHex(tint);
    shaderClone.uniforms.uOpacity.value = opacity;
    shaderClone.uniforms.uPuddleCoverage.value = coverage;
    shaderClone.uniforms.uPuddleFreq.value = freq;

    const mesh = new Reflector(geo, {
      clipBias: 0.004,
      textureWidth: texSize,
      textureHeight: texSize,
      color: tint,
      shader: shaderClone,
      multisample: 0,
    });
    // Restrict internal reflection camera to Layer 3 + Layer 2 so puddles never double-render thousands of distant cables/props!
    if (mesh.camera && mesh.camera.layers) {
      mesh.camera.layers.set(3);
      mesh.camera.layers.enable(2);
    }
    // Reflector's internal virtual camera expects local plane normal = +Z (in XY plane, rotated -PI/2 around X)
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.material.transparent = true;
    mesh.material.depthWrite = false;
    mesh.renderOrder = 1;

    if (parent) parent.add(mesh);
    const entry = { mesh, tag, modeActive: true, uniforms: mesh.material.uniforms };
    reflectors.push(entry);
    syncVisibility();
    return entry;
  }

  return {
    addReflectorPlane,
    setQualityTier(tier) {
      qualityTier = tier;
      syncVisibility();
    },
    setMirrorPass(active) {
      inMirrorPass = active;
      syncVisibility();
    },
    setPovMode(active) {
      inPovMode = !!active;
      syncVisibility();
    },
    setActiveTag(activeMode) {
      for (const item of reflectors) {
        if (item.tag === 'stage') {
          item.modeActive = !['mall', 'jalanraya', 'pgc_dewi', 'cipondoh_tangcity'].includes(activeMode);
        } else {
          item.modeActive = item.tag === activeMode;
        }
      }
      syncVisibility();
    },
    update(timeSec) {
      if (qualityTier !== 0 || inPovMode) return;
      for (const item of reflectors) {
        if (item.mesh.visible && item.uniforms?.uRippleTime) {
          item.uniforms.uRippleTime.value = timeSec;
        }
      }
    },
  };
}

