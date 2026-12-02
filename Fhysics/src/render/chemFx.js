// Particle effects of the Chemistry Workshop demonstrations (4.1): energy flowing in, photons,
// electrons hopping between atoms, sparks where a bond snaps, a glint where one forms, bubbles, drops,
// ATP tokens, vapour. Deliberately small and specific — no generic explosion.
//
// Reliability (as in molRenderer.js): every value written to a GPU buffer is checked with isFinite,
// colours are clamped to [0, 1] and the shader clamps its output, so nothing can reach the HDR target
// or the bloom chain as NaN / Infinity.

import * as THREE from 'three';

const MAX = 2600;
const MAX_SEG = 600;

const VERT = /* glsl */ `
attribute float aSize;
attribute float aShape;
attribute vec4 aColor;
uniform float uScale;
varying vec4 vColor;
varying float vShape;
void main() {
  vColor = aColor;
  vShape = aShape;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uScale / max(-mv.z, 0.05), 1.0, 220.0);
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = /* glsl */ `
varying vec4 vColor;
varying float vShape;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = clamp(length(c) * 2.0, 0.0, 1.0);
  if (d >= 1.0) discard;
  float disc = (1.0 - d) * (1.0 - d);
  float ring = smoothstep(0.55, 0.78, d) * (1.0 - smoothstep(0.84, 1.0, d)) + 0.15 * disc;
  float a = mix(disc, ring, clamp(vShape, 0.0, 1.0));
  gl_FragColor = vec4(clamp(vColor.rgb, 0.0, 1.0), clamp(vColor.a * a, 0.0, 1.0));
  #include <colorspace_fragment>
}`;

const ok3 = (p) => Array.isArray(p) && p.length === 3 && Number.isFinite(p[0] + p[1] + p[2]);
const c01 = (v) => (v > 0 ? (v < 1 ? v : 1) : 0);
const rnd = (a, b) => a + Math.random() * (b - a);
function randDir() { const z = Math.random() * 2 - 1, t = Math.random() * 6.2832, r = Math.sqrt(1 - z * z); return [r * Math.cos(t), r * Math.sin(t), z]; }
function perp(d) { const a = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]; const x = [d[1] * a[2] - d[2] * a[1], d[2] * a[0] - d[0] * a[2], d[0] * a[1] - d[1] * a[0]]; const l = Math.hypot(...x) || 1; return x.map((v) => v / l); }
const atomPos = (a) => (a && Number.isFinite(a.x + a.y + a.z) ? [a.x, a.y, a.z] : null);

export class ChemFx {
  constructor(host) {
    this.host = host;
    this.parts = [];
    this.bolts = [];
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(MAX * 3); this.col = new Float32Array(MAX * 4); this.size = new Float32Array(MAX); this.shape = new Float32Array(MAX);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aShape', new THREE.BufferAttribute(this.shape, 1).setUsage(THREE.DynamicDrawUsage));
    this.uniforms = { uScale: { value: 500 } };
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 8;
    const lg = new THREE.BufferGeometry();
    this.lpos = new Float32Array(MAX_SEG * 6); this.lcol = new Float32Array(MAX_SEG * 6);
    lg.setAttribute('position', new THREE.BufferAttribute(this.lpos, 3).setUsage(THREE.DynamicDrawUsage));
    lg.setAttribute('color', new THREE.BufferAttribute(this.lcol, 3).setUsage(THREE.DynamicDrawUsage));
    this.lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 8;
    host.scene.add(this.points, this.lines);
    this.points.visible = false;
    this.lines.visible = false;
  }

  add(p) { if (this.parts.length < MAX && ok3(p.p)) this.parts.push({ age: 0, v: [0, 0, 0], shape: 0, drag: 0, rise: 0, ...p }); }

  /** Travelling particle from `from` to `to` (points or live atoms) with an arc / wave. */
  travel(from, to, { dur = 0.7, size = 0.45, col, wave = 0, arc = 1.2, fromAtom = null, toAtom = null, trail = false, onArrive = null } = {}) {
    const f = from || atomPos(fromAtom), t = to || atomPos(toAtom);
    if (!ok3(f) || !ok3(t)) return;
    const d = [t[0] - f[0], t[1] - f[1], t[2] - f[2]];
    const l = Math.hypot(...d) || 1;
    const side = perp(d.map((x) => x / l));
    this.add({ p: f.slice(), life: dur, size, col, path: { from: f, to: t, fromAtom, toAtom, arc: arc * (Math.random() < 0.5 ? -1 : 1), side, wave }, trail: trail ? [] : null, onArrive });
  }

  /** `k` scales the number and brightness of particles (demo "effect intensity" × the global setting). */
  spawn(ev, k = 1) {
    if (!(k > 0.01)) return;
    const n = (x) => Math.max(1, Math.round(x * Math.min(2, k)));
    const col = Array.isArray(ev.color) ? ev.color : [0.6, 0.9, 1];
    const at = ev.at;
    switch (ev.type) {
      case 'snap': {
        if (!ok3(at)) return;
        const dir = ok3(ev.dir) ? ev.dir : randDir();
        for (let i = 0; i < n(12); i++) {
          let d = randDir();
          const dd = d[0] * dir[0] + d[1] * dir[1] + d[2] * dir[2];
          d = [d[0] + dir[0] * dd * 1.5, d[1] + dir[1] * dd * 1.5, d[2] + dir[2] * dd * 1.5];
          const s = rnd(2.5, 6);
          const l = Math.hypot(...d) || 1;
          this.add({ p: at.slice(), v: d.map((x) => (x / l) * s), life: rnd(0.3, 0.6), size: 0.32, col, drag: 4, hot: true });
        }
        this.add({ p: at.slice(), life: 0.25, size: 1.2, col, alpha: 0.7 });
        break;
      }
      case 'form': {
        if (!ok3(at)) return;
        this.add({ p: at.slice(), life: 0.5, size: 1.6, col, alpha: 0.55, grow: 0.8 });
        for (let i = 0; i < n(8); i++) { const d = randDir(); this.add({ p: at.slice(), v: d.map((x) => x * 1.6), life: rnd(0.5, 0.8), size: 0.25, col, drag: 2 }); }
        break;
      }
      case 'contact': if (ok3(at)) this.add({ p: at.slice(), life: 0.5, size: 3.5, col, alpha: 0.22, shape: 1, grow: 2.5 }); break;
      case 'energyIn': case 'current':
        this.travel(ev.from, ev.to, { dur: rnd(0.5, 0.8), size: 0.42, col, arc: ev.type === 'current' ? 0.4 : 1.4, trail: ev.type === 'current' });
        break;
      case 'photon': this.travel(ev.from, ev.to, { dur: rnd(0.55, 0.85), size: 0.42, col, arc: 0, wave: 0.35, trail: true }); break;
      case 'electron':
        this.travel(ev.from, ev.to, { dur: 0.75, size: 0.5, col, arc: 0.8, fromAtom: ev.fromAtom, toAtom: ev.toAtom, trail: true });
        break;
      case 'release': {
        if (!ok3(at)) return;
        const R = ev.radius || 4;
        this.add({ p: at.slice(), life: 0.9, size: R * 1.3, col, alpha: 0.35, grow: 0.6 });
        for (let i = 0; i < n(ev.count || 30); i++) {
          const d = randDir();
          const s = rnd(0.6, 1.2) * R;
          this.add({ p: [at[0] + d[0] * 0.8, at[1] + d[1] * 0.8, at[2] + d[2] * 0.8], v: d.map((x) => x * s), life: rnd(0.9, 1.6), size: rnd(0.3, 0.55), col, drag: 1.4, rise: 0.6 });
        }
        break;
      }
      case 'absorb': {
        if (!ok3(at)) return;
        const R = (ev.radius || 4) * 1.6;
        for (let i = 0; i < n(ev.count || 30); i++) {
          const d = randDir();
          const from = [at[0] + d[0] * R, at[1] + d[1] * R, at[2] + d[2] * R];
          this.travel(from, at, { dur: rnd(0.9, 1.5), size: 0.4, col, arc: 0.6 });
        }
        break;
      }
      case 'bolt': if (ok3(ev.from) && ok3(ev.to)) { this.bolts.push({ from: ev.from, to: ev.to, age: 0, life: 0.45, col }); this.add({ p: ev.to.slice(), life: 0.4, size: 5, col, alpha: 0.5 }); } break;
      case 'spark': {
        if (!ok3(at)) return;
        this.add({ p: at.slice(), life: 0.35, size: 2.2, col, alpha: 0.8 });
        for (let i = 0; i < n(16); i++) { const d = randDir(); this.add({ p: at.slice(), v: d.map((x) => x * rnd(3, 7)), life: rnd(0.2, 0.45), size: 0.22, col, drag: 3, hot: true }); }
        break;
      }
      case 'bubble': if (ok3(at)) this.add({ p: at.slice(), v: [0, rnd(1.8, 2.6), 0], life: rnd(1.6, 2.4), size: rnd(0.5, 0.8), col, shape: 1, wobble: Math.random() * 6, alpha: 0.75 }); break;
      case 'mist': if (ok3(at)) for (let i = 0; i < n(3); i++) this.add({ p: [at[0] + rnd(-0.4, 0.4), at[1], at[2] + rnd(-0.4, 0.4)], v: [rnd(-0.3, 0.3), rnd(0.8, 1.4), rnd(-0.3, 0.3)], life: rnd(1, 1.6), size: rnd(0.9, 1.4), col, alpha: 0.18 }); break;
      case 'drop':
        this.travel(ev.from, ev.to, { dur: 0.45, size: 0.7, col, arc: 0, onArrive: (p) => { for (let i = 0; i < 8; i++) { const d = randDir(); this.add({ p: p.slice(), v: [d[0] * 2, Math.abs(d[1]) * 2.5, d[2] * 2], life: 0.4, size: 0.22, col, drag: 2 }); } this.add({ p: p.slice(), life: 0.6, size: 2.5, col, alpha: 0.3, shape: 1, grow: 2 }); } });
        break;
      case 'atp': {
        if (!ok3(at)) return;
        for (let i = 0; i < Math.min(40, n(ev.count || 2)); i++) { const d = randDir(); this.add({ p: [at[0] + d[0] * 0.8, at[1] + d[1] * 0.8, at[2] + d[2] * 0.8], v: [d[0] * 1.5, 1.2 + Math.abs(d[1]), d[2] * 1.5], life: rnd(1.4, 2.1), size: 0.55, col, drag: 1.2, shape: 0.6 }); }
        break;
      }
      case 'complete': if (ok3(at)) { this.add({ p: at.slice(), life: 0.9, size: 6, col, alpha: 0.25, shape: 1, grow: 1.5 }); } break;
      default: break;
    }
  }

  clear() { this.parts.length = 0; this.bolts.length = 0; }

  update(dt, visible) {
    this.points.visible = visible && this.parts.length > 0;
    this.lines.visible = visible && (this.bolts.length > 0 || this.parts.some((p) => p.trail && p.trail.length > 1));
    if (!visible) return;
    if (this.host.dynamic) this.uniforms.uScale.value = this.host.dynamic.pointsUniforms.uScale.value;
    let w = 0, i = 0, si = 0;
    const P = this.pos, C = this.col, S = this.size, H = this.shape, LP = this.lpos, LC = this.lcol;
    for (const p of this.parts) {
      p.age += dt;
      if (p.age >= p.life) { if (p.onArrive && p.path) p.onArrive(p.p); continue; }
      const k = p.age / p.life;
      if (p.path) {
        const pa = p.path;
        const f = atomPos(pa.fromAtom) || pa.from, t = atomPos(pa.toAtom) || pa.to;
        const e = k * k * (3 - 2 * k);
        const bump = Math.sin(Math.PI * e) * pa.arc;
        const wav = pa.wave ? Math.sin(k * 26) * pa.wave : 0;
        p.p = [0, 1, 2].map((j) => f[j] + (t[j] - f[j]) * e + pa.side[j] * (bump + wav));
        if (p.trail) { p.trail.push(p.p.slice()); if (p.trail.length > 10) p.trail.shift(); }
      } else {
        const dr = Math.exp(-(p.drag || 0) * dt);
        p.v = [p.v[0] * dr, p.v[1] * dr + (p.rise || 0) * dt, p.v[2] * dr];
        if (p.wobble !== undefined) { p.v[0] = Math.sin(p.age * 5 + p.wobble) * 0.4; p.v[2] = Math.cos(p.age * 4 + p.wobble) * 0.4; }
        p.p = [p.p[0] + p.v[0] * dt, p.p[1] + p.v[1] * dt, p.p[2] + p.v[2] * dt];
      }
      if (!ok3(p.p)) continue;
      this.parts[w++] = p;
      if (i >= MAX) continue;
      const fade = p.path ? Math.min(1, (1 - k) * 4) * Math.min(1, k * 6 + 0.3) : (1 - k) * (1 - k * 0.3);
      const hot = p.hot ? (1 - k) * (1 - k) : 0;
      P[i * 3] = p.p[0]; P[i * 3 + 1] = p.p[1]; P[i * 3 + 2] = p.p[2];
      C[i * 4] = c01(p.col[0] + (1 - p.col[0]) * hot); C[i * 4 + 1] = c01(p.col[1] + (1 - p.col[1]) * hot); C[i * 4 + 2] = c01(p.col[2] + (1 - p.col[2]) * hot);
      C[i * 4 + 3] = c01(fade * (p.alpha ?? 0.95));
      S[i] = p.size * (1 + (p.grow || 0) * k);
      H[i] = p.shape || 0;
      i++;
      if (p.trail && p.trail.length > 1) {
        for (let j = 1; j < p.trail.length && si < MAX_SEG; j++) {
          const a = p.trail[j - 1], b = p.trail[j], f = (j / p.trail.length) * fade * 0.7;
          LP.set([a[0], a[1], a[2], b[0], b[1], b[2]], si * 6);
          LC.set([p.col[0] * f, p.col[1] * f, p.col[2] * f, p.col[0] * f, p.col[1] * f, p.col[2] * f].map(c01), si * 6);
          si++;
        }
      }
    }
    this.parts.length = w;
    // lightning: a fresh jagged path every frame while it lasts
    this.bolts = this.bolts.filter((b) => {
      b.age += dt;
      if (b.age >= b.life) return false;
      const fade = 1 - b.age / b.life;
      let prev = b.from;
      const N = 12;
      for (let j = 1; j <= N && si < MAX_SEG; j++) {
        const e = j / N;
        const q = j === N ? b.to : [0, 1, 2].map((x) => b.from[x] + (b.to[x] - b.from[x]) * e + (Math.random() - 0.5) * 1.6 * Math.sin(Math.PI * e));
        LP.set([prev[0], prev[1], prev[2], q[0], q[1], q[2]], si * 6);
        LC.set([b.col[0], b.col[1], b.col[2], b.col[0], b.col[1], b.col[2]].map((c) => c01(c * fade)), si * 6);
        si++;
        prev = q;
      }
      return true;
    });
    const g = this.points.geometry;
    g.setDrawRange(0, i);
    g.attributes.position.needsUpdate = true; g.attributes.aColor.needsUpdate = true; g.attributes.aSize.needsUpdate = true; g.attributes.aShape.needsUpdate = true;
    const lg = this.lines.geometry;
    lg.setDrawRange(0, si * 2);
    lg.attributes.position.needsUpdate = true; lg.attributes.color.needsUpdate = true;
    this.lines.visible = visible && si > 0;
    this.points.visible = visible && i > 0;
    this.count = i;
  }

  dispose() {
    for (const o of [this.points, this.lines]) { this.host.scene.remove(o); o.geometry.dispose(); o.material.dispose(); }
  }
}
