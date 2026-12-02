// Procedural sound effects (Web Audio API) — no audio files needed.

export class SoundFX {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = false;
    this.volume = 0.5;
    this.recent = [];
    this.noiseBuffer = null;
  }

  ensure() {
    if (this.ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 1.5;
    this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return true;
  }

  setEnabled(on) {
    this.enabled = on;
    if (on && this.ensure() && this.ctx.state === 'suspended') this.ctx.resume();
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  /** Rate limiting so dense plasmas do not become noise. */
  allow(type, maxPerSec) {
    const now = performance.now();
    this.recent = this.recent.filter((r) => now - r.t < 1000);
    if (this.recent.filter((r) => r.type === type).length >= maxPerSec) return false;
    if (this.recent.length > 24) return false;
    this.recent.push({ type, t: now });
    return true;
  }

  tone(freq, dur, { type = 'sine', gain = 0.2, to = null, delay = 0 } = {}) {
    const c = this.ctx, t0 = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(this.master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  noise(dur, { gain = 0.3, filter = 'lowpass', freq = 800, q = 0.7, to = null } = {}) {
    const c = this.ctx, t0 = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = c.createBiquadFilter();
    f.type = filter; f.frequency.setValueAtTime(freq, t0); f.Q.value = q;
    if (to) f.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t0); src.stop(t0 + dur + 0.05);
  }

  play(type, intensity = 1) {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    const k = Math.min(1.5, Math.max(0.2, intensity));
    switch (type) {
      case 'fusion':
        if (!this.allow(type, 4)) return;
        this.tone(320, 0.6, { to: 980, gain: 0.12 * k, type: 'triangle' });
        this.tone(640, 0.5, { to: 1500, gain: 0.05 * k, delay: 0.04 });
        this.noise(0.4, { gain: 0.05 * k, filter: 'bandpass', freq: 2500, to: 6000, q: 2 });
        break;
      case 'fission':
        if (!this.allow(type, 3)) return;
        this.tone(90, 1.2, { to: 35, gain: 0.35 * k });
        this.noise(1.3, { gain: 0.32 * k, freq: 2200, to: 120 });
        break;
      case 'alpha': case 'decay': case 'beta': case 'betaplus': case 'neutron':
        if (!this.allow('click', 12)) return;
        this.noise(0.012, { gain: 0.35, filter: 'highpass', freq: 3000 });
        break;
      case 'gamma':
        if (!this.allow(type, 6)) return;
        this.tone(1900, 0.12, { gain: 0.05, to: 2400 });
        break;
      case 'capture':
        if (!this.allow(type, 6)) return;
        this.tone(520, 0.18, { gain: 0.08, to: 260, type: 'square' });
        break;
      case 'annihilation':
        if (!this.allow(type, 4)) return;
        this.tone(1022, 0.2, { gain: 0.05 });
        break;
      case 'collision':
        if (!this.allow(type, 8)) return;
        this.noise(0.03, { gain: 0.05 * k, filter: 'bandpass', freq: 1400, q: 3 });
        break;
      case 'ui':
        if (!this.allow(type, 10)) return;
        this.tone(880, 0.06, { gain: 0.04 });
        break;
      // ---- Chemistry Workshop demonstrations (4.1): soft, short and rate-limited
      case 'snap': // a bond breaking
        if (!this.allow(type, 10)) return;
        this.noise(0.05, { gain: 0.12 * k, filter: 'bandpass', freq: 2600, q: 4 });
        this.tone(420, 0.08, { gain: 0.04 * k, to: 260, type: 'triangle' });
        break;
      case 'chime': // a bond forming / a product made
        if (!this.allow(type, 6)) return;
        this.tone(660, 0.35, { gain: 0.045 * k, type: 'sine' });
        this.tone(990, 0.3, { gain: 0.03 * k, delay: 0.05 });
        break;
      case 'whoosh': // energy released
        if (!this.allow(type, 2)) return;
        this.noise(0.9, { gain: 0.1 * k, filter: 'bandpass', freq: 500, to: 2400, q: 1.2 });
        this.tone(180, 0.8, { gain: 0.05 * k, to: 320, type: 'triangle' });
        break;
      case 'hum': // energy absorbed
        if (!this.allow(type, 2)) return;
        this.tone(140, 1.0, { gain: 0.06 * k, to: 90, type: 'sine' });
        this.noise(0.8, { gain: 0.05 * k, filter: 'lowpass', freq: 1800, to: 300 });
        break;
      case 'zap': // spark / lightning
        if (!this.allow(type, 3)) return;
        this.noise(0.25, { gain: 0.16 * k, filter: 'highpass', freq: 1800, to: 600 });
        break;
      case 'blip': // electron hop, ATP
        if (!this.allow(type, 8)) return;
        this.tone(1250, 0.07, { gain: 0.03 * k, to: 1700 });
        break;
      case 'drip':
        if (!this.allow(type, 4)) return;
        this.tone(900, 0.12, { gain: 0.05 * k, to: 450 });
        break;
      case 'pop':
        if (!this.allow(type, 8)) return;
        this.tone(520, 0.07, { gain: 0.04 * k, to: 760, type: 'triangle' });
        break;
      case 'stage':
        if (!this.allow(type, 2)) return;
        this.tone(740, 0.12, { gain: 0.025 });
        break;
      case 'activate':
        if (!this.allow(type, 2)) return;
        this.tone(220, 0.7, { gain: 0.05 * k, to: 440, type: 'sawtooth' });
        break;
      default: break;
    }
  }
}
