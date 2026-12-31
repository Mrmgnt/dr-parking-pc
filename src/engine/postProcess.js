import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

/**
 * Fast Single-Pass Cinematic Depth-of-Field + Color Grading ShaderPass:
 * - Subtle optical far-horizon Depth of Field blur (Point 10: Depth of Field!)
 * - Split-toning (warm sunlit highlights + atmospheric cool shadows)
 * - Contrast, Saturation & Lens Vignette
 */
const ColorGradingShader = {
  name: 'ColorGradingShader',
  uniforms: {
    tDiffuse: { value: null },
    uContrast: { value: 1.06 },
    uSaturation: { value: 1.10 },
    uHighlightTint: { value: new THREE.Vector3(1.03, 1.01, 0.97) },
    uShadowTint: { value: new THREE.Vector3(0.95, 0.98, 1.04) },
    uVignette: { value: 0.22 },
    uExposureLift: { value: 1.0 },
    uDofAmount: { value: 1.0 },
    uTexelSize: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uContrast;
    uniform float uSaturation;
    uniform vec3 uHighlightTint;
    uniform vec3 uShadowTint;
    uniform float uVignette;
    uniform float uExposureLift;
    uniform float uDofAmount;
    uniform vec2 uTexelSize;
    varying vec2 vUv;

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = tex.rgb;

      // Subtle tilt-shift / horizon optical Depth of Field on distant upper-horizon band
      if (uDofAmount > 0.01) {
        float horizonBand = smoothstep(0.56, 0.90, vUv.y) * uDofAmount;
        if (horizonBand > 0.01) {
          vec2 r = uTexelSize * (1.8 * horizonBand);
          vec3 blur = (
            texture2D(tDiffuse, vUv + vec2( r.x,  0.0)).rgb +
            texture2D(tDiffuse, vUv + vec2(-r.x,  0.0)).rgb +
            texture2D(tDiffuse, vUv + vec2( 0.0,  r.y)).rgb +
            texture2D(tDiffuse, vUv + vec2( 0.0, -r.y)).rgb
          ) * 0.25;
          col = mix(col, blur, horizonBand * 0.55);
        }
      }

      col *= uExposureLift;

      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 splitTint = mix(uShadowTint, uHighlightTint, smoothstep(0.12, 0.82, lum));
      col *= splitTint;
      col = mix(vec3(lum), col, uSaturation);
      col = max(vec3(0.0), (col - 0.18) * uContrast + 0.18 + 0.003);

      vec2 d = vUv - 0.5;
      float vig = 1.0 - dot(d, d) * uVignette;
      col *= clamp(vig, 0.65, 1.0);

      gl_FragColor = vec4(col, tex.a);
    }
  `,
};

export const TIME_PRESETS = {
  siang: {
    id: 'siang',
    label: '☀ SIANG',
    skyTop: 0x7a99b5,
    skyMid: 0xb5c6d4,
    skyHorizon: 0xe3e6e8,
    skyGround: 0x676b66,
    sunColor: 0xf7f2ea,
    sunIntensity: 1.95,
    sunOffset: [24, 36, 14],
    hemiSky: 0xdce6f0,
    hemiGround: 0x646a5c,
    hemiIntensity: 1.05,
    fogColor: 0xd4dce2,
    exposure: 1.05,
    bloomStrength: 0.24,
    bloomRadius: 0.48,
    bloomThreshold: 0.92,
    contrast: 1.04,
    saturation: 1.08,
    highlightTint: [1.03, 1.01, 0.98],
    shadowTint: [0.96, 0.98, 1.04],
    vignette: 0.20,
    volumetricMult: 0.12,
    windowEmissive: 0.18,
  },
  sore: {
    id: 'sore',
    label: '🌇 SORE',
    skyTop: 0x2c4b7d,
    skyMid: 0xc27b5c,
    skyHorizon: 0xf7b267,
    skyGround: 0x4d433c,
    sunColor: 0xffcc91,
    sunIntensity: 2.25,
    sunOffset: [12, 16, 40],
    hemiSky: 0xffe9d6,
    hemiGround: 0x4d473e,
    hemiIntensity: 1.14,
    fogColor: 0xd99e73,
    exposure: 1.05,
    bloomStrength: 0.34,
    bloomRadius: 0.56,
    bloomThreshold: 0.88,
    contrast: 1.05,
    saturation: 1.10,
    highlightTint: [1.035, 1.0, 0.965],
    shadowTint: [0.98, 1.0, 1.035],
    vignette: 0.28,
    volumetricMult: 0.52,
    windowEmissive: 0.72,
  },
  malam: {
    id: 'malam',
    label: '🌙 MALAM',
    skyTop: 0x091121,
    skyMid: 0x13223d,
    skyHorizon: 0x263854,
    skyGround: 0x0e131a,
    sunColor: 0x8fb3ff,
    sunIntensity: 0.48,
    sunOffset: [-22, 30, -18],
    hemiSky: 0x3b5887,
    hemiGround: 0x1c222b,
    hemiIntensity: 0.74,
    fogColor: 0x18253a,
    exposure: 1.00,
    bloomStrength: 0.46,
    bloomRadius: 0.62,
    bloomThreshold: 0.85,
    contrast: 1.05,
    saturation: 1.06,
    highlightTint: [1.02, 1.02, 1.06],
    shadowTint: [0.90, 0.95, 1.10],
    vignette: 0.34,
    volumetricMult: 0.88,
    windowEmissive: 1.40,
  },
};

const PRESET_ORDER = ['sore', 'malam', 'siang'];

export function createPostProcessPipeline({ renderer, scene, camera, onPresetChange }) {
  const w = window.innerWidth;
  const h = window.innerHeight;

  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5))),
    0.28,
    0.35,
    0.92
  );
  composer.addPass(bloomPass);

  const gradePass = new ShaderPass(ColorGradingShader);
  composer.addPass(gradePass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  let currentTier = 0;
  let currentPresetId = 'sore';

  function applyPreset(id) {
    const p = TIME_PRESETS[id] || TIME_PRESETS.sore;
    currentPresetId = p.id;
    renderer.toneMappingExposure = p.exposure;

    bloomPass.strength = p.bloomStrength;
    bloomPass.radius = p.bloomRadius;
    bloomPass.threshold = p.bloomThreshold;

    gradePass.uniforms.uContrast.value = p.contrast;
    gradePass.uniforms.uSaturation.value = p.saturation;
    gradePass.uniforms.uHighlightTint.value.fromArray(p.highlightTint);
    gradePass.uniforms.uShadowTint.value.fromArray(p.shadowTint);
    gradePass.uniforms.uVignette.value = p.vignette;

    if (onPresetChange) onPresetChange(p);
    return p;
  }

  function setSize(width, height, pixelRatio) {
    // Low renders directly: release full-size off-screen targets while inactive.
    if (currentTier === 2) {
      composer.setSize(32, 32);
      return;
    }
    composer.setPixelRatio(pixelRatio);
    composer.setSize(width, height);
    const w = Math.max(1, Math.round(width * pixelRatio));
    const h = Math.max(1, Math.round(height * pixelRatio));
    // Composer resizes every pass; resize actual bloom targets afterwards.
    const scale = currentTier === 0 ? 0.75 : 0.5;
    bloomPass.setSize(Math.ceil(w * scale), Math.ceil(h * scale));
    gradePass.uniforms.uTexelSize.value.set(1 / w, 1 / h);
  }

  let dofEnabled = true;
  function setQualityTier(tier) {
    currentTier = tier;
    bloomPass.enabled = tier < 2;
    gradePass.uniforms.uDofAmount.value = dofEnabled && tier === 0 ? 1.0 : 0.0;
  }

  function setDofEnabled(on) {
    dofEnabled = !!on;
    gradePass.uniforms.uDofAmount.value = dofEnabled && currentTier === 0 ? 1.0 : 0.0;
  }

  // Initialize default preset (Sore / Golden Hour)
  applyPreset('sore');

  return {
    composer,
    bloomPass,
    gradePass,
    applyPreset,
    cyclePreset() {
      const idx = (PRESET_ORDER.indexOf(currentPresetId) + 1) % PRESET_ORDER.length;
      return applyPreset(PRESET_ORDER[idx]);
    },
    getPreset() {
      return TIME_PRESETS[currentPresetId];
    },
    setSize,
    setQualityTier,
    setDofEnabled,
    isDofEnabled() { return dofEnabled; },
    render() {
      if (currentTier === 2) renderer.render(scene, camera);
      else composer.render();
    },
  };
}

