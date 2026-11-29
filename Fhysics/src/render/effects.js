// Visual effects: expanding energy shockwaves, flash rings and reaction lights.
import * as THREE from 'three';

const WAVE_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const WAVE_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying vec3 vN;
varying vec3 vV;
void main() {
  // Clamp before pow(): where the sphere faces the camera, rounding can push |dot| a hair above 1,
  // and pow() of a negative base is NaN. A single NaN pixel in the HDR target is smeared over the
  // whole screen by the bloom blur chain, showing up as a black block around the reaction.
  float facing = clamp(abs(dot(vN, vV)), 0.0, 1.0);
  float rim = pow(1.0 - facing, 3.5);
  gl_FragColor = vec4(uColor * 1.5, rim * uOpacity);
  #include <colorspace_fragment>
}`;

// Durations / sizes per event type (scaled by magnitude and the effects-intensity setting).
const STYLE = {
  fusion: { wave: true, ring: true, light: true, radius: 4.5, dur: 1.1, flash: 4.5 },
  fission: { wave: true, ring: true, light: true, radius: 7, dur: 1.6, flash: 7 },
  alpha: { wave: true, ring: false, light: false, radius: 3.5, dur: 0.8, flash: 2.2 },
  beta: { wave: false, ring: true, light: false, radius: 2.5, dur: 0.6, flash: 1.6 },
  betaplus: { wave: false, ring: true, light: false, radius: 2.5, dur: 0.6, flash: 1.6 },
  gamma: { wave: true, ring: false, light: false, radius: 3, dur: 0.7, flash: 2 },
  decay: { wave: true, ring: false, light: false, radius: 3, dur: 0.7, flash: 2 },
  neutron: { wave: false, ring: true, light: false, radius: 2.5, dur: 0.6, flash: 1.6 },
  capture: { wave: true, ring: false, light: false, radius: 3, dur: 0.7, flash: 2.4 },
  annihilation: { wave: false, ring: true, light: false, radius: 1.8, dur: 0.4, flash: 1.6 },
  ionize: { wave: false, ring: false, light: false, radius: 1, dur: 0.3, flash: 1 },
  collision: { wave: false, ring: true, light: false, radius: 0.9, dur: 0.3, flash: 1.1, sparks: 14 },
  scatter: { wave: false, ring: false, light: false, radius: 0.6, dur: 0.2, flash: 0.7, sparks: 5 },
  launch: { wave: false, ring: true, light: false, radius: 1.2, dur: 0.4, flash: 1 },
  // molecular modes (4.0)
  chemExo: { wave: true, ring: true, light: false, radius: 5, dur: 1.2, flash: 5, sparks: 30 },
  chemEndo: { wave: true, ring: true, light: false, radius: 4, dur: 1.4, flash: 3 },
  bondBreak: { wave: false, ring: false, light: false, radius: 0.5, dur: 0.25, flash: 1.2, sparks: 6 },
  bondForm: { wave: false, ring: true, light: false, radius: 0.6, dur: 0.3, flash: 1.0 },
  bump: { wave: false, ring: true, light: false, radius: 0.8, dur: 0.3, flash: 0.8, sparks: 4 },
  impact: { wave: false, ring: true, light: false, radius: 1.6, dur: 0.5, flash: 2.2, sparks: 16 },
};
// Radial spark bursts and camera shake for the big reactions.
const BURST = { fusion: 36, fission: 90, alpha: 14, decay: 10, capture: 12, annihilation: 10 };
const SHAKE = { fission: 0.35, fusion: 0.12 };
const MAX_SPARKS = 1600;

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.active = [];
    this.flashes = [];
    this.wavePool = [];
    this.ringPool = [];
    this.lights = [];
    const sphere = new THREE.SphereGeometry(1, 40, 24);
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color(1, 1, 1) }, uOpacity: { value: 0 } },
        vertexShader: WAVE_VERT, fragmentShader: WAVE_FRAG,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      });
      const m = new THREE.Mesh(sphere, mat);
      m.visible = false; m.frustumCulled = false;
      scene.add(m);
      this.wavePool.push(m);
    }
    const ring = new THREE.RingGeometry(0.93, 1, 72);
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const m = new THREE.Mesh(ring, mat);
      m.visible = false;
      scene.add(m);
      this.ringPool.push(m);
    }
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 40, 1.6);
      l.visible = false;
      scene.add(l);
      this.lights.push(l);
    }
    this.intensity = 1;
    this.sparks = [];
    this.shake = 0;
  }

  /** Emit `n` sparks. With a collision normal they spray sideways (a contact "splash"), else radially. */
  emitSparks(ev, n, speed) {
    const room = MAX_SPARKS - this.sparks.length;
    n = Math.min(n, room);
    const nrm = ev.normal;
    for (let i = 0; i < n; i++) {
      let dx = Math.random() * 2 - 1, dy = Math.random() * 2 - 1, dz = Math.random() * 2 - 1;
      if (nrm) { // remove most of the normal component → ring-shaped splash around the contact point
        const d = dx * nrm[0] + dy * nrm[1] + dz * nrm[2];
        dx -= nrm[0] * d * 0.85; dy -= nrm[1] * d * 0.85; dz -= nrm[2] * d * 0.85;
      }
      const l = Math.hypot(dx, dy, dz) || 1;
      const s = speed * (0.35 + Math.random() * 0.9);
      const life = 0.25 + Math.random() * 0.55;
      this.sparks.push({ x: ev.x, y: ev.y, z: ev.z, vx: (dx / l) * s, vy: (dy / l) * s, vz: (dz / l) * s, age: 0, life, r: ev.color[0], g: ev.color[1], b: ev.color[2] });
    }
  }

  spawn(ev) {
    const st = STYLE[ev.type];
    if (!st) return;
    const k = this.intensity;
    if (k <= 0.01) return;
    const mag = ev.magnitude ?? 1;
    const nSparks = Math.round(((st.sparks || 0) * mag + (BURST[ev.type] || 0)) * Math.min(1.5, k));
    if (nSparks > 0) this.emitSparks(ev, nSparks, (st.sparks ? 7 : 12) * (0.6 + mag));
    if (SHAKE[ev.type] && k > 0.3) this.shake = Math.max(this.shake, SHAKE[ev.type] * Math.min(1.5, k));
    const color = new THREE.Color(ev.color[0], ev.color[1], ev.color[2]);
    const pos = new THREE.Vector3(ev.x, ev.y, ev.z);
    const fx = { t: 0, dur: st.dur * (0.7 + 0.3 * k), pos, color, radius: st.radius * mag * (0.6 + 0.4 * k), flash: st.flash * mag * k, k };
    if (st.wave) fx.wave = this.take(this.wavePool);
    if (st.ring) fx.ring = this.take(this.ringPool);
    if (st.light) fx.light = this.take(this.lights);
    if (fx.wave) { fx.wave.visible = true; fx.wave.position.copy(pos); fx.wave.material.uniforms.uColor.value.copy(color); }
    if (fx.ring) { fx.ring.visible = true; fx.ring.position.copy(pos); fx.ring.material.color.copy(color); }
    if (fx.light) { fx.light.visible = true; fx.light.position.copy(pos); fx.light.color.copy(color); }
    this.active.push(fx);
  }

  take(pool) {
    const free = pool.find((m) => !m.userData.busy);
    if (free) { free.userData.busy = true; return free; }
    return null;
  }

  release(obj) { if (obj) { obj.userData.busy = false; obj.visible = false; if (obj.isLight) obj.intensity = 0; } }

  update(dt, camera) {
    this.flashes.length = 0;
    this.shake = Math.max(0, this.shake - dt * 1.2);
    // sparks: hot white core cooling to the event colour, with drag
    const drag = Math.exp(-dt * 3.5);
    let w = 0;
    for (const s of this.sparks) {
      s.age += dt;
      if (s.age >= s.life) continue;
      s.vx *= drag; s.vy *= drag; s.vz *= drag;
      s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      const f = 1 - s.age / s.life;
      const hot = f * f;
      this.flashes.push({ x: s.x, y: s.y, z: s.z, size: 0.35 + 0.35 * f, color: { r: s.r + (1 - s.r) * hot, g: s.g + (1 - s.g) * hot, b: s.b + (1 - s.b) * hot }, alpha: f * 0.95 });
      this.sparks[w++] = s;
    }
    this.sparks.length = w;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const fx = this.active[i];
      fx.t += dt;
      const p = Math.min(1, fx.t / fx.dur);
      const ease = 1 - Math.pow(1 - p, 3);
      if (fx.wave) {
        const r = 0.3 + fx.radius * ease;
        fx.wave.scale.setScalar(r);
        fx.wave.material.uniforms.uOpacity.value = (1 - p) * 0.7 * Math.min(1, fx.k);
      }
      if (fx.ring) {
        const r = 0.3 + fx.radius * 1.25 * ease;
        fx.ring.scale.setScalar(r);
        fx.ring.quaternion.copy(camera.quaternion);
        fx.ring.material.opacity = (1 - p) * (1 - p) * 0.6 * Math.min(1, fx.k);
      }
      if (fx.light) fx.light.intensity = (1 - p) * (1 - p) * 220 * fx.k;
      if (p < 0.6) {
        const fp = p / 0.6;
        this.flashes.push({ x: fx.pos.x, y: fx.pos.y, z: fx.pos.z, size: fx.flash * (0.6 + fp), color: fx.color, alpha: (1 - fp) * 0.9 });
      }
      if (p >= 1) {
        this.release(fx.wave); this.release(fx.ring); this.release(fx.light);
        this.active.splice(i, 1);
      }
    }
  }

  clear() {
    for (const fx of this.active) { this.release(fx.wave); this.release(fx.ring); this.release(fx.light); }
    this.active.length = 0;
    this.flashes.length = 0;
    this.sparks.length = 0;
    this.shake = 0;
  }
}
