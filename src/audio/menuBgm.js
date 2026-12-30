/**
 * Chill Sunset-Drive Synth & Electric-Piano Background Music (BGM) — Car simulator by MagnetDev
 *
 * Zero external audio download: pure Web Audio warm Rhodes chords + mellow bassline + soft hi-hat pulse.
 *  - Starts automatically on the user's first gesture in the Start Menu (when enabled)
 *  - Ducks smoothly to a subtle 24% car-radio level during active driving so engine RPM & 53 street voices stay crystal clear
 *  - Persists ON/OFF state in localStorage (`drParkingBgm.v1`)
 */

const LS_BGM_KEY = 'drParkingBgm.v1';

// Warm Maj7 / m7 sunset-drive chord progression (Fmaj7 -> Em7 -> Dm7 -> Cmaj7)
const CHORDS = [
  { bass: 87.31, notes: [261.63, 329.63, 349.23, 440.00] }, // Fmaj7
  { bass: 82.41, notes: [246.94, 293.66, 329.63, 392.00] }, // Em7
  { bass: 73.42, notes: [220.00, 261.63, 293.66, 349.23] }, // Dm7
  { bass: 65.41, notes: [196.00, 246.94, 261.63, 329.63] }, // Cmaj7
];

export function createMenuBgmController({ getAudioContext } = {}) {
  let enabled = true;
  try {
    const saved = localStorage.getItem(LS_BGM_KEY);
    if (saved === '0') enabled = false;
  } catch (e) {}

  let masterGain = null;
  let stepTimer = null;
  let stepIdx = 0;
  let modeGainTarget = 0.085; // full menu warmth; ducks to 0.022 during active driving

  function ensureGraph() {
    const ac = getAudioContext ? getAudioContext() : null;
    if (!ac) return null;
    if (ac.state === 'suspended') {
      const p = ac.resume();
      if (p && p.catch) p.catch(() => {});
    }
    if (!masterGain) {
      masterGain = ac.createGain();
      masterGain.gain.value = enabled ? modeGainTarget : 0;
      const lpf = ac.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = 1650;
      lpf.Q.value = 0.7;
      masterGain.connect(lpf);
      lpf.connect(ac.destination);
    }
    return ac;
  }

  function triggerStep() {
    if (!enabled) return;
    const ac = ensureGraph();
    if (!ac || ac.state !== 'running') return;

    const now = ac.currentTime;
    const beatInBar = stepIdx % 8; // eighth-note steps at ~86 BPM (0.35s per step)
    const chord = CHORDS[Math.floor(stepIdx / 8) % CHORDS.length];
    stepIdx++;

    // 1. Warm Electric-Piano Pad Chord on beat 0 & gentle syncopated stab on beat 5
    if (beatInBar === 0 || beatInBar === 5) {
      const dur = beatInBar === 0 ? 1.55 : 0.75;
      const vel = beatInBar === 0 ? 0.24 : 0.13;
      chord.notes.forEach((freq, ni) => {
        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.type = ni % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(vel / chord.notes.length, now + 0.035);
        g.gain.exponentialRampToValueAtTime(0.0008, now + dur);
        osc.connect(g);
        g.connect(masterGain);
        osc.start(now);
        osc.stop(now + dur + 0.04);
      });
    }

    // 2. Smooth Sub-Bass groove on steps 0, 3, 4, 6
    if (beatInBar === 0 || beatInBar === 3 || beatInBar === 4 || beatInBar === 6) {
      const bOsc = ac.createOscillator();
      const bGain = ac.createGain();
      bOsc.type = 'triangle';
      const f = beatInBar === 6 ? chord.bass * 1.5 : chord.bass;
      bOsc.frequency.setValueAtTime(f, now);
      bGain.gain.setValueAtTime(0.0001, now);
      bGain.gain.linearRampToValueAtTime(0.32, now + 0.02);
      bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.31);
      bOsc.connect(bGain);
      bGain.connect(masterGain);
      bOsc.start(now);
      bOsc.stop(now + 0.33);
    }

    // 3. Gentle melodic bell arpeggio note on step 2 & 7
    if (beatInBar === 2 || beatInBar === 7) {
      const mOsc = ac.createOscillator();
      const mGain = ac.createGain();
      mOsc.type = 'sine';
      const note = chord.notes[(stepIdx + beatInBar) % chord.notes.length] * 2;
      mOsc.frequency.setValueAtTime(note, now);
      mGain.gain.setValueAtTime(0.0001, now);
      mGain.gain.linearRampToValueAtTime(0.075, now + 0.015);
      mGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.42);
      mOsc.connect(mGain);
      mGain.connect(masterGain);
      mOsc.start(now);
      mOsc.stop(now + 0.45);
    }
  }

  function startLoopIfNeeded() {
    ensureGraph();
    if (!stepTimer) {
      triggerStep();
      stepTimer = setInterval(triggerStep, 350);
    }
  }

  function applyGain() {
    const ac = getAudioContext ? getAudioContext() : null;
    if (ac && masterGain) {
      masterGain.gain.setTargetAtTime(enabled ? modeGainTarget : 0, ac.currentTime, 0.12);
    }
  }

  function setGameState(gameState) {
    // Full warm BGM in menu/pause/win/fail; gentle ducked background cruise in play/countdown/crashing
    const inMenu = gameState === 'menu' || gameState === 'pause' || gameState === 'win' || gameState === 'fail';
    modeGainTarget = inMenu ? 0.088 : 0.022;
    applyGain();
  }

  function toggle() {
    enabled = !enabled;
    try { localStorage.setItem(LS_BGM_KEY, enabled ? '1' : '0'); } catch (e) {}
    if (enabled) startLoopIfNeeded();
    applyGain();
    return enabled;
  }

  function unlockOnGesture() {
    if (enabled) startLoopIfNeeded();
    applyGain();
  }

  return {
    isEnabled: () => enabled,
    toggle,
    setGameState,
    unlockOnGesture,
  };
}
