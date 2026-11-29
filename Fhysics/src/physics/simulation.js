// Nucleus Engine — physics simulation core.
//
// Units are simulation units (length "u", time "s", mass in atomic mass units).
// Ordinary collisions conserve momentum exactly (impulse-based, restitution e).
// Electrostatic forces use a softened Coulomb law (Plummer softening) between ions.
// Nuclear reactions are chosen from predefined educational tables; their Q-values are
// real (tabulated or SEMF estimates) but the on-screen product speeds are compressed.

import {
  makeAtom, makeNeutron, makeRadiation, refreshAtom, isRadiation, cloneBody,
  RADIATION_STYLE, getNextId, setNextId, NUCLEON_R,
} from './bodies.js';
import { SpatialGrid } from './spatialGrid.js';
import { rng, gauss, randomDir, getRngState, setRngState } from './random.js';
import { decayQ, decayQInfo, pickMode, fissionFragments, bindingDiff, clamp } from './nuclear.js';
import { findFusion, FISSION, NEUTRON_SPECIAL, SLOW_NEUTRON_SPEED } from '../data/reactions.js';
import { nuclideLabel } from '../data/elements.js';

export const BOX = 24; // half-size of the simulation box

export const DEFAULT_SETTINGS = {
  speed: 1,
  dt: 1 / 120,
  gravity: false,
  temperature: 20,
  thermalBath: false,
  confinement: 0,
  movementSpeed: 1,
  density: 1,
  electroStrength: 1,
  showField: false,
  fieldOpacity: 0.6,
  trailLength: 24,
  fxIntensity: 1,
  restitution: 1,
  naturalDecay: true,
  decayAccel: 1,
  reflectNeutrons: true,
  slowMo: true,
  sound: false,
  volume: 0.5,
  showClouds: true,
  showElectrons: true,
  // v2 display settings
  colorMode: 'natural', // 'natural' | 'speed' | 'energy'
  vectorScope: 'off', // 'off' | 'selected' | 'all'
  showVelocity: true,
  showForce: true,
  ribbonTrails: true,
  bloom: 1,
  autoResolution: true,
  // v3 display settings (never change the physics)
  quantumMode: false, // orbital (s/p/d/f) probability clouds instead of the shell model
  orbitalFilter: 'all', // 'all' | 's' | 'p' | 'd' | 'f' | a subshell such as '3d'
  cloudChamber: false, // persistent condensation tracks of charged particles
  trackPersistence: 8, // seconds a cloud-chamber track stays visible
  labels: 'off', // 'off' | 'element' | 'isotope'
  visualScale: 1, // drawn size of nuclei / particles (collision radii are unchanged)
  autoFrame: true, // move the camera so newly spawned atoms are visible
  shadows: true,
  fixedStep: false, // deterministic, frame-rate-independent stepping (fixed dt per step)
};

/** Settings that describe how the scene is displayed rather than the physics (kept across presets). */
export const DISPLAY_KEYS = [
  'speed', 'sound', 'volume', 'density', 'fxIntensity', 'slowMo', 'showClouds', 'showElectrons', 'showField',
  'fieldOpacity', 'movementSpeed', 'dt', 'colorMode', 'vectorScope', 'showVelocity', 'showForce', 'ribbonTrails',
  'bloom', 'autoResolution', 'quantumMode', 'orbitalFilter', 'trackPersistence', 'labels', 'visualScale',
  'autoFrame', 'shadows', 'fixedStep',
];

const MAX_STEPS_PER_FRAME = 24;

// Tunable model constants (illustrative).
export const K_COULOMB = 40; // electrostatic strength
export const SOFTENING = 1.2; // Plummer softening length
const COULOMB_CUTOFF = 22;
const TUNNEL_BARRIER = 40; // residual barrier per Z1*Z2 used in the tunnelling probability
const PENETRATE_V = 40; // relative speed at which neutral atoms' electron clouds interpenetrate
const IONIZE_V = 24; // relative speed at which an impact can knock out an electron
const MAX_CORRECTION = 0.25; // max positional overlap correction per pair per step (prevents energy injection)
export const NUCLEAR_RANGE = 0.45; // extra reach of the strong force for fusion checks
const GRAVITY = 9.8;
const MAX_NEUTRONS = 220;
const HISTORY_INTERVAL = 0.25;
const HISTORY_MAX = 240;

const rand = rng; // seeded — see random.js

/** Illustrative mapping from MeV to on-screen kinetic energy (compressed). */
function visualEnergy(qMeV, S) { return 30 * Math.pow(Math.max(qMeV, 0.05), 0.6) * S * S; }

export class Simulation {
  constructor() {
    this.settings = { ...DEFAULT_SETTINGS };
    this.limits = { maxAtoms: 300, maxFree: 600 };
    this.bodies = [];
    this.grid = new SpatialGrid(4);
    this.events = []; // visual / audio events drained by the controller
    this.logs = []; // text log entries drained by the controller
    this.reset();
  }

  reset() {
    this.bodies.length = 0;
    this.time = 0;
    this.counters = { fusion: 0, fission: 0, decay: 0, alpha: 0, beta: 0, gamma: 0, neutronEmission: 0, capture: 0, collisions: 0, ionizations: 0 };
    this.energy = { releasedMeV: 0, heat: 0 };
    this.history = [];
    this.historyT = 0;
    this.reactions = []; // structured reaction history (immutable records)
    this.reactionSeq = 0;
    this.capWarnT = -10;
    this.pending = [];
    this.lastSubSteps = 0;
    this.stepCount = 0; // number of physics steps taken (index for deterministic replay)
    this.acc = 0; // time accumulator for fixed-step mode
  }

  // ---------------------------------------------------------------- spawning
  atomCount() { let n = 0; for (const b of this.bodies) if (b.kind === 'atom' && !b.dead) n++; return n; }

  canAddAtoms(k = 1) { return this.atomCount() + k <= this.limits.maxAtoms; }

  warnCap(what) {
    if (this.time - this.capWarnT > 3 || this.time < this.capWarnT) {
      this.capWarnT = this.time;
      this.log(`${what} limit reached — extra particles suppressed to keep the simulation stable.`, 'warn');
    }
  }

  findFreeSpot(r, center = null, spread = BOX * 0.65) {
    for (let tries = 0; tries < 60; tries++) {
      const d = randomDir();
      const s = Math.cbrt(rand()) * spread;
      const x = clamp((center ? center[0] : 0) + d[0] * s, -BOX + r, BOX - r);
      const y = clamp((center ? center[1] : 0) + d[1] * s, -BOX + r, BOX - r);
      const z = clamp((center ? center[2] : 0) + d[2] * s, -BOX + r, BOX - r);
      let ok = true;
      for (const b of this.bodies) {
        if (b.kind !== 'atom' || b.dead) continue;
        const dx = b.x - x, dy = b.y - y, dz = b.z - z;
        const min = b.rA + r + 0.3;
        if (dx * dx + dy * dy + dz * dz < min * min) { ok = false; break; }
      }
      if (ok) return [x, y, z];
    }
    return null;
  }

  thermalVelocity(m) {
    const S = this.settings.movementSpeed;
    const sigma = Math.sqrt(Math.max(this.settings.temperature, 0) / Math.max(m, 0.5)) * S;
    return [gauss() * sigma, gauss() * sigma, gauss() * sigma];
  }

  /** Spawn an atom. Returns the body, or null if the scene is full / no space. */
  spawnAtom(Z, A, opts = {}) {
    if (!this.canAddAtoms(1)) { this.warnCap('Atom'); return null; }
    const e = opts.ionized ? 0 : Z;
    const b = makeAtom(Z, A - Z, opts.electrons ?? e, !!opts.isomer);
    let pos = opts.pos;
    if (pos) {
      pos = [clamp(pos[0], -BOX + b.rA, BOX - b.rA), clamp(pos[1], -BOX + b.rA, BOX - b.rA), clamp(pos[2], -BOX + b.rA, BOX - b.rA)];
    } else {
      pos = this.findFreeSpot(b.rA, opts.center || null, opts.spread);
      if (!pos) { this.log('No free space to place the atom.', 'warn'); return null; }
    }
    b.x = pos[0]; b.y = pos[1]; b.z = pos[2];
    const v = opts.vel || (opts.atRest ? [0, 0, 0] : this.thermalVelocity(b.m));
    b.vx = v[0]; b.vy = v[1]; b.vz = v[2];
    this.bodies.push(b);
    return b;
  }

  spawnNeutron(pos, vel) {
    let nCount = 0;
    for (const b of this.bodies) if (b.kind === 'neutron' && !b.dead) nCount++;
    if (nCount >= MAX_NEUTRONS) { this.warnCap('Free neutron'); return null; }
    const b = makeNeutron();
    b.x = pos[0]; b.y = pos[1]; b.z = pos[2];
    b.vx = vel[0]; b.vy = vel[1]; b.vz = vel[2];
    this.bodies.push(b);
    return b;
  }

  spawnRadiation(kind, pos, dir, speedScale = 1) {
    let count = 0, oldest = null;
    for (const b of this.bodies) {
      if (!b.dead && isRadiation(b)) {
        count++;
        if (!oldest || b.age / b.life > oldest.age / oldest.life) oldest = b;
      }
    }
    if (count >= this.limits.maxFree && oldest) oldest.dead = true;
    const b = makeRadiation(kind);
    const sp = RADIATION_STYLE[kind].speed * speedScale * this.settings.movementSpeed;
    b.x = pos[0]; b.y = pos[1]; b.z = pos[2];
    b.vx = dir[0] * sp; b.vy = dir[1] * sp; b.vz = dir[2] * sp;
    this.bodies.push(b);
    return b;
  }

  /** Fire a projectile at a target body (or the box centre). */
  fireProjectile(type, target, fromDir = null) {
    const tp = target ? [target.x, target.y, target.z] : [0, 0, 0];
    const dir = fromDir || randomDir();
    const dist = 12;
    const start = [clamp(tp[0] + dir[0] * dist, -BOX + 1, BOX - 1), clamp(tp[1] + dir[1] * dist, -BOX + 1, BOX - 1), clamp(tp[2] + dir[2] * dist, -BOX + 1, BOX - 1)];
    let ax = tp[0] - start[0], ay = tp[1] - start[1], az = tp[2] - start[2];
    const len = Math.hypot(ax, ay, az) || 1;
    ax /= len; ay /= len; az /= len;
    const S = this.settings.movementSpeed;
    const tv = target ? [target.vx, target.vy, target.vz] : [0, 0, 0];
    const mk = (speed) => [ax * speed * S + tv[0], ay * speed * S + tv[1], az * speed * S + tv[2]];
    let b = null;
    switch (type) {
      case 'slowNeutron': b = this.spawnNeutron(start, mk(4.5)); break;
      case 'fastNeutron': b = this.spawnNeutron(start, mk(18)); break;
      case 'proton': b = this.spawnAtom(1, 1, { ionized: true, pos: start, vel: mk(16) }); break;
      case 'deuteron': b = this.spawnAtom(1, 2, { ionized: true, pos: start, vel: mk(14) }); break;
      case 'alpha': b = this.spawnAtom(2, 4, { ionized: true, pos: start, vel: mk(12) }); break;
      default: break;
    }
    if (b) {
      b.noReact = 0;
      this.event('launch', start, { color: [0.6, 0.8, 1], magnitude: 0.3 });
    }
    return b;
  }

  removeBody(id) {
    const b = this.bodies.find((x) => x.id === id);
    if (b) b.dead = true;
    this.cleanup();
  }

  clear() { this.bodies.length = 0; }

  // ---------------------------------------------------------------- events & log
  event(type, pos, extra = {}) {
    this.events.push({ type, x: pos[0], y: pos[1], z: pos[2], time: this.time, ...extra });
  }

  log(text, type = 'info') { this.logs.push({ t: this.time, text, type }); }

  /** Append a structured entry to the reaction history (shown in the Reactions tab, saved with experiments). */
  record(type, title, equation, q, qSource, note, pos, demo = false) {
    this.reactions.push(Object.freeze({
      id: ++this.reactionSeq, t: this.time, type, title, equation, q, qSource, note: note || '',
      x: pos[0], y: pos[1], z: pos[2], demo,
    }));
    if (this.reactions.length > 600) this.reactions.shift();
  }

  // ---------------------------------------------------------------- time stepping
  /** Advance by a real-time interval. Returns the simulated time actually advanced. */
  //
  // Two stepping modes, both reproducible:
  //  - default: the frame's time is split into ≤16 equal sub-steps (smooth at any speed). The exact
  //    step sizes are reported to `onStep`, so a recorded run can be replayed bit for bit.
  //  - fixedStep: every step is exactly settings.dt (time accumulator). Results then do not depend
  //    on the frame rate at all; motion can look steppy at very low simulation speeds.
  advance(realDt, timeScale = 1, onStep = null) {
    const s = this.settings;
    const simDt = realDt * s.speed * timeScale;
    if (simDt <= 0) return 0;
    let n = 0, total = 0;
    if (s.fixedStep) {
      this.acc += simDt;
      while (this.acc >= s.dt - 1e-12 && n < MAX_STEPS_PER_FRAME) {
        if (onStep) onStep(s.dt);
        this.stepFixed(s.dt);
        this.acc -= s.dt; total += s.dt; n++;
      }
      if (n >= MAX_STEPS_PER_FRAME) this.acc = Math.min(this.acc, s.dt); // drop the backlog instead of spiralling
    } else {
      n = Math.min(Math.max(Math.ceil(simDt / s.dt), 1), 16);
      const sub = Math.min(simDt / n, 1 / 30);
      for (let i = 0; i < n; i++) { if (onStep) onStep(sub); this.stepFixed(sub); }
      total = sub * n;
    }
    this.lastSubSteps = n;
    return total;
  }

  stepFixed(dt) {
    this.stepCount++;
    this.time += dt;
    const s = this.settings;
    const bodies = this.bodies;

    // --- forces on atoms
    for (const b of bodies) { b.fx = 0; b.fy = s.gravity && b.m > 0 && b.kind !== 'gamma' && b.kind !== 'neutrino' ? -GRAVITY * b.m : 0; b.fz = 0; }
    this.applyCoulomb();
    // Illustrative plasma confinement: a central restoring force on charged particles only
    // (like a magnetic bottle or a star's gravity). Neutral atoms and neutrons escape it.
    if (s.confinement > 0) {
      const kc = s.confinement;
      for (const b of bodies) {
        if (b.kind !== 'atom' || b.q === 0 || b.dead || b.demoWith > 0) continue;
        b.fx -= kc * b.x; b.fy -= kc * b.y; b.fz -= kc * b.z;
      }
    }

    // --- thermostat (Langevin) keeps an illustrative temperature
    const S = s.movementSpeed;
    if (s.thermalBath) {
      const gamma = 0.8;
      const kT = Math.max(s.temperature, 0) * S * S;
      for (const b of bodies) {
        if (b.kind !== 'atom' || b.dragged || b.dead || b.demoWith > 0) continue;
        const damp = 1 - gamma * dt;
        const kick = Math.sqrt(2 * gamma * kT * dt / b.m);
        b.vx = b.vx * damp + kick * gauss();
        b.vy = b.vy * damp + kick * gauss();
        b.vz = b.vz * damp + kick * gauss();
      }
    }

    // --- integrate (semi-implicit Euler, velocity clamped for stability)
    const maxAtomV = 70 * S, maxNeutronV = 32 * S;
    for (const b of bodies) {
      if (b.dead) continue;
      b.age += dt;
      if (b.excite > 0) b.excite = Math.max(0, b.excite - dt * 1.2);
      if (b.dragged) continue;
      if (b.kind === 'atom' || b.kind === 'neutron') {
        b.vx += (b.fx / b.m) * dt; b.vy += (b.fy / b.m) * dt; b.vz += (b.fz / b.m) * dt;
        const v2 = b.vx * b.vx + b.vy * b.vy + b.vz * b.vz;
        const vmax = b.kind === 'atom' ? maxAtomV : maxNeutronV;
        if (v2 > vmax * vmax) { const f = vmax / Math.sqrt(v2); b.vx *= f; b.vy *= f; b.vz *= f; }
      }
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
    }

    this.applyWalls();
    this.grid.build(bodies);
    this.collideAtoms(dt);
    this.collideNeutrons(dt);
    this.processPending();
    this.processDecays(dt);
    this.processRadiation();
    this.cleanup();
    this.sampleTrails(dt);
    this.sampleHistory(dt);
  }

  applyCoulomb() {
    const s = this.settings;
    if (s.electroStrength <= 0) return;
    const k = K_COULOMB * s.electroStrength;
    const charged = [];
    for (const b of this.bodies) if (b.kind === 'atom' && !b.dead && b.q !== 0) charged.push(b);
    const soft2 = SOFTENING * SOFTENING, cut2 = COULOMB_CUTOFF * COULOMB_CUTOFF;
    for (let i = 0; i < charged.length; i++) {
      const a = charged[i];
      for (let j = i + 1; j < charged.length; j++) {
        const b = charged[j];
        // demo showcase pairs feel only each other (illustrative guided approach, see controller.launchPair)
        if ((a.demoWith > 0 && a.demoWith !== b.id) || (b.demoWith > 0 && b.demoWith !== a.id)) continue;
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
        const r2 = dx * dx + dy * dy + dz * dz;
        if (r2 > cut2) continue;
        const inv = 1 / Math.pow(r2 + soft2, 1.5);
        const f = k * a.q * b.q * inv; // positive = repulsive
        a.fx -= f * dx; a.fy -= f * dy; a.fz -= f * dz;
        b.fx += f * dx; b.fy += f * dy; b.fz += f * dz;
      }
    }
  }

  applyWalls() {
    const reflectN = this.settings.reflectNeutrons;
    for (const b of this.bodies) {
      if (b.dead) continue;
      if (isRadiation(b)) {
        if (Math.abs(b.x) > BOX || Math.abs(b.y) > BOX || Math.abs(b.z) > BOX) b.dead = true;
        continue;
      }
      if (b.kind === 'neutron' && !reflectN) {
        if (Math.abs(b.x) > BOX || Math.abs(b.y) > BOX || Math.abs(b.z) > BOX) b.dead = true;
        continue;
      }
      const r = b.kind === 'atom' ? b.rA : NUCLEON_R;
      const lim = BOX - r;
      if (b.x < -lim) { b.x = -lim; if (b.vx < 0) b.vx = -b.vx; }
      else if (b.x > lim) { b.x = lim; if (b.vx > 0) b.vx = -b.vx; }
      if (b.y < -lim) {
        b.y = -lim;
        if (b.vy < 0) {
          // under gravity the floor absorbs a little energy, and slow contacts come to rest
          if (this.settings.gravity) b.vy = b.vy > -0.6 ? 0 : -b.vy * 0.85;
          else b.vy = -b.vy;
        }
      } else if (b.y > lim) { b.y = lim; if (b.vy > 0) b.vy = -b.vy; }
      if (b.z < -lim) { b.z = -lim; if (b.vz < 0) b.vz = -b.vz; }
      else if (b.z > lim) { b.z = lim; if (b.vz > 0) b.vz = -b.vz; }
    }
  }

  // ---------------------------------------------------------------- collisions
  collideAtoms() {
    const e = clamp(this.settings.restitution, 0, 1);
    const grid = this.grid;
    const t = this.time;
    grid.forEachPair((a, b) => {
      if (a.dead || b.dead) return;
      let dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      const reach = Math.max(a.rA + b.rA, a.rN + b.rN + NUCLEAR_RANGE);
      if (d2 > reach * reach) return;
      let d = Math.sqrt(d2);
      if (d < 1e-6) { dx = 1e-3; dy = 0; dz = 0; d = 1e-3; }
      const nx = dx / d, ny = dy / d, nz = dz / d;
      const rvx = b.vx - a.vx, rvy = b.vy - a.vy, rvz = b.vz - a.vz;
      const vn = rvx * nx + rvy * ny + rvz * nz;
      const mu = (a.m * b.m) / (a.m + b.m);
      const vrel2 = rvx * rvx + rvy * rvy + rvz * rvz;
      const ecm = 0.5 * mu * vrel2;

      // Impact ionisation: violent collisions knock electrons off.
      if (vn < 0 && vrel2 > IONIZE_V * IONIZE_V && (a.e > 0 || b.e > 0) && d < a.rA + b.rA && rand() < 0.5) {
        for (const x of [a, b]) {
          if (x.e > 0) {
            x.e -= 1; refreshAtom(x);
            this.spawnRadiation('electron', [x.x, x.y, x.z], randomDir(), 0.25);
          }
        }
        this.counters.ionizations++;
        this.event('ionize', [(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2], { color: [0.55, 0.8, 1], magnitude: 0.25 });
      }

      const atomic = a.e > 0 && b.e > 0 && vrel2 < PENETRATE_V * PENETRATE_V;
      const contact = atomic ? a.rA + b.rA : a.rN + b.rN;
      // Fusion is checked within the (short) range of the strong force, slightly beyond contact.
      const fusionRange = atomic ? 0 : contact + NUCLEAR_RANGE;
      if (d >= contact && d >= fusionRange) return;

      // Nuclear contact: attempt fusion from the reaction table.
      if (!atomic && vn < 0 && t >= a.noReact && t >= b.noReact && !a.dragged && !b.dragged) {
        const channels = findFusion(a.Z, a.A, b.Z, b.A);
        if (channels) {
          // Reaction-library demos pair two reactants explicitly: their reaction is guaranteed on contact.
          const forced = a.demoWith === b.id || b.demoWith === a.id;
          const barrier = TUNNEL_BARRIER * a.Z * b.Z;
          const P = forced ? 1 : channels[0].sigma * Math.exp(-Math.sqrt(barrier / Math.max(ecm, 0.01)));
          if (rand() < P) {
            const r = rand();
            let acc = 0, ch = channels[channels.length - 1];
            for (const c of channels) { acc += c.p; if (r <= acc) { ch = c; break; } }
            const extraAtoms = ch.products.filter((p) => p[0] > 0).length - 2;
            if (extraAtoms <= 0 || this.canAddAtoms(extraAtoms)) {
              a.dead = b.dead = true;
              this.pending.push({ type: 'fusion', a, b, ch, forced });
              return;
            }
            this.warnCap('Atom');
          }
        }
      }
      if (d >= contact) return;

      // Ordinary collision: impulse along the normal (momentum conserved exactly).
      if (vn < 0) {
        // resting contacts (tiny approach speed) get no bounce, so stacks settle instead of jittering
        const eff = -vn < 0.6 ? 0 : e;
        const j = (-(1 + eff) * vn) / (1 / a.m + 1 / b.m);
        a.vx -= (j / a.m) * nx; a.vy -= (j / a.m) * ny; a.vz -= (j / a.m) * nz;
        b.vx += (j / b.m) * nx; b.vy += (j / b.m) * ny; b.vz += (j / b.m) * nz;
        const lost = (1 - eff * eff) * 0.5 * mu * vn * vn;
        this.energy.heat += lost;
        this.counters.collisions++;
        if (-vn > 8 && rand() < 0.6) {
          const r = atomic ? a.rA : a.rN;
          this.event('collision', [a.x + nx * r, a.y + ny * r, a.z + nz * r], { color: atomic ? [0.6, 0.85, 1] : [1, 0.75, 0.45], magnitude: Math.min(1, -vn / 40), normal: [nx, ny, nz] });
        }
      }
      // Positional correction: separate overlapping bodies (inverse-mass weighted).
      const overlap = Math.min(contact - d, MAX_CORRECTION);
      if (overlap > 0) {
        const wa = a.dragged ? 0 : 1 / a.m, wb = b.dragged ? 0 : 1 / b.m;
        const wsum = wa + wb;
        if (wsum > 0) {
          const corr = overlap / wsum;
          a.x -= nx * corr * wa; a.y -= ny * corr * wa; a.z -= nz * corr * wa;
          b.x += nx * corr * wb; b.y += ny * corr * wb; b.z += nz * corr * wb;
        }
      }
    });
  }

  collideNeutrons(dt) {
    const t = this.time;
    for (const n of this.bodies) {
      if (n.kind !== 'neutron' || n.dead || n.age < 0.02) continue;
      // swept test along this step's motion to avoid tunnelling through small nuclei
      const x0 = n.x - n.vx * dt, y0 = n.y - n.vy * dt, z0 = n.z - n.vz * dt;
      const sx = n.x - x0, sy = n.y - y0, sz = n.z - z0;
      const segLen2 = sx * sx + sy * sy + sz * sz;
      let best = null, bestT = Infinity;
      this.grid.forEachNear(n.x, n.y, n.z, (a) => {
        if (a.dead) return;
        if (n.lastHit === a.id && t - n.lastHitT < 0.12) return;
        const R = a.rN + NUCLEON_R;
        const fx = x0 - a.x, fy = y0 - a.y, fz = z0 - a.z;
        let tt = 0;
        if (segLen2 > 1e-12) tt = clamp(-(fx * sx + fy * sy + fz * sz) / segLen2, 0, 1);
        const cx = fx + sx * tt, cy = fy + sy * tt, cz = fz + sz * tt;
        if (cx * cx + cy * cy + cz * cz < R * R && tt < bestT) { bestT = tt; best = a; }
      });
      if (best) this.neutronHit(n, best);
    }
  }

  neutronHit(n, a) {
    const t = this.time;
    const rvx = n.vx - a.vx, rvy = n.vy - a.vy, rvz = n.vz - a.vz;
    const speed = Math.hypot(rvx, rvy, rvz) / this.settings.movementSpeed;
    const slow = speed < SLOW_NEUTRON_SPEED;
    const key = `${a.Z}-${a.A}`;
    const forced = n.demoWith === a.id; // reaction-library demo: guaranteed on contact
    const canReact = forced || (t >= a.noReact && !a.dragged && !a.isomer);

    if (canReact) {
      const fis = FISSION[key];
      if (fis) {
        const prob = forced ? 1 : slow ? fis.probSlow : fis.probFast;
        if (rand() < prob) {
          if (this.canAddAtoms(1)) { this.fission(n, a, fis, forced); return; }
          this.warnCap('Atom');
        }
      }
      const sp = NEUTRON_SPECIAL[key];
      if (sp && (forced || rand() < sp.prob * (slow ? 1 : 0.4))) {
        if (sp.type === 'capture') { this.capture(n, a, sp.note, forced); return; }
        if (this.canAddAtoms(sp.products.length - 1)) { this.neutronReaction(n, a, sp, forced); return; }
      }
      if (!sp) {
        let pc = 0.03 * clamp(SLOW_NEUTRON_SPEED / Math.max(speed, 0.1), 0.3, 4); // "1/v" law
        if ((key === '92-238' || key === '90-232') && slow) pc = 0.35; // breeding captures
        if (a.Z > 1 && (forced || rand() < pc)) { this.capture(n, a, '', forced); return; }
      }
    }

    // Elastic scattering (neutron moderation): exact two-body elastic collision.
    let nx = n.x - a.x, ny = n.y - a.y, nz = n.z - a.z;
    const d = Math.hypot(nx, ny, nz) || 1;
    nx /= d; ny /= d; nz /= d;
    const vn = rvx * nx + rvy * ny + rvz * nz;
    if (vn < 0) {
      const j = (-2 * vn) / (1 / n.m + 1 / a.m);
      n.vx += (j / n.m) * nx; n.vy += (j / n.m) * ny; n.vz += (j / n.m) * nz;
      a.vx -= (j / a.m) * nx; a.vy -= (j / a.m) * ny; a.vz -= (j / a.m) * nz;
      this.counters.collisions++;
      if (rand() < 0.35) this.event('scatter', [a.x + nx * a.rN, a.y + ny * a.rN, a.z + nz * a.rN], { color: [0.45, 0.65, 1], magnitude: Math.min(1, speed / 25), normal: [nx, ny, nz] });
    }
    const R = a.rN + NUCLEON_R + 0.02;
    n.x = a.x + nx * R; n.y = a.y + ny * R; n.z = a.z + nz * R;
    n.lastHit = a.id; n.lastHitT = t;
  }

  // ---------------------------------------------------------------- reactions
  /** Give massive products velocities so that their total kinetic energy (in the CM frame) is E
   *  and their total momentum equals P = M * cmV (momentum conservation). */
  distribute(products, E, cmV, weights = null) {
    let px = 0, py = 0, pz = 0, M = 0;
    products.forEach((b, i) => {
      const d = randomDir();
      const w = weights ? weights[i] : 1;
      const s = Math.sqrt(w / b.m);
      b.vx = d[0] * s; b.vy = d[1] * s; b.vz = d[2] * s;
      px += b.m * b.vx; py += b.m * b.vy; pz += b.m * b.vz; M += b.m;
    });
    let ke = 0;
    for (const b of products) {
      b.vx -= px / M; b.vy -= py / M; b.vz -= pz / M;
      ke += 0.5 * b.m * (b.vx * b.vx + b.vy * b.vy + b.vz * b.vz);
    }
    const f = ke > 0 ? Math.sqrt(E / ke) : 0;
    for (const b of products) {
      b.vx = b.vx * f + cmV[0]; b.vy = b.vy * f + cmV[1]; b.vz = b.vz * f + cmV[2];
    }
  }

  /** Place products around a point, offset along their velocity so they do not overlap. */
  placeProducts(products, cx, cy, cz) {
    for (const b of products) {
      const v = Math.hypot(b.vx - 0, b.vy, b.vz) || 1;
      const off = (b.rA || b.rN || 0.3) + 0.15;
      b.x = clamp(cx + (b.vx / v) * off, -BOX + 0.5, BOX - 0.5);
      b.y = clamp(cy + (b.vy / v) * off, -BOX + 0.5, BOX - 0.5);
      b.z = clamp(cz + (b.vz / v) * off, -BOX + 0.5, BOX - 0.5);
      b.noReact = this.time + 0.25;
      b.excite = 1;
    }
  }

  /** Distribute a pool of electrons over atom products (∝ Z, capped at Z). Leftovers fly off. */
  shareElectrons(atoms, total, cx, cy, cz) {
    const zSum = atoms.reduce((s, b) => s + b.Z, 0) || 1;
    let left = total;
    for (const b of atoms) {
      const k = Math.min(b.Z, Math.round((total * b.Z) / zSum), left);
      b.e = k; left -= k;
    }
    for (const b of atoms) {
      if (left <= 0) break;
      const k = Math.min(b.Z - b.e, left);
      b.e += k; left -= k;
    }
    for (const b of atoms) refreshAtom(b);
    for (let i = 0; i < left; i++) this.spawnRadiation('electron', [cx, cy, cz], randomDir(), 0.2);
  }

  emitExtras(extras, cx, cy, cz) {
    for (const x of extras) {
      if (x === 'g') { this.spawnRadiation('gamma', [cx, cy, cz], randomDir()); this.counters.gamma++; }
      else if (x === 'e+') { this.spawnRadiation('positron', [cx, cy, cz], randomDir()); }
      else if (x === 'e-') { this.spawnRadiation('electron', [cx, cy, cz], randomDir()); }
      else if (x === 'nu') { this.spawnRadiation('neutrino', [cx, cy, cz], randomDir()); }
    }
  }

  processPending() {
    const list = this.pending;
    this.pending = [];
    for (const r of list) if (r.type === 'fusion') this.fusion(r.a, r.b, r.ch, r.forced);
  }

  fusion(a, b, ch, forced = false) {
    const S = this.settings.movementSpeed;
    const M = a.m + b.m;
    const cmV = [(a.m * a.vx + b.m * b.vx) / M, (a.m * a.vy + b.m * b.vy) / M, (a.m * a.vz + b.m * b.vz) / M];
    const cx = (a.x * a.m + b.x * b.m) / M, cy = (a.y * a.m + b.y * b.m) / M, cz = (a.z * a.m + b.z * b.m) / M;
    const products = ch.products.map(([z, A]) => (z === 0 ? makeNeutron() : makeAtom(z, A - z, 0)));
    // kinetic energy in the CM frame after the reaction = kinetic before + Q (illustratively compressed)
    const relE = 0.5 * ((a.m * b.m) / M) * ((a.vx - b.vx) ** 2 + (a.vy - b.vy) ** 2 + (a.vz - b.vz) ** 2);
    const E = Math.max(relE * 0.3 + visualEnergy(Math.max(ch.q, 0.05), S), 1);
    this.distribute(products, E, cmV);
    this.placeProducts(products, cx, cy, cz);
    const atoms = products.filter((p) => p.kind === 'atom');
    this.shareElectrons(atoms, a.e + b.e, cx, cy, cz);
    for (const p of products) this.bodies.push(p);
    this.emitExtras(ch.extras, cx, cy, cz);
    this.counters.fusion++;
    if (ch.q > 0) this.energy.releasedMeV += ch.q;
    const lhs = `${nuclideLabel(a.Z, a.A)} + ${nuclideLabel(b.Z, b.A)}`;
    const rhs = ch.products.map(([z, A]) => nuclideLabel(z, A)).concat(ch.extras.map((x) => ({ g: 'γ', 'e+': 'e⁺', 'e-': 'e⁻', nu: 'ν' })[x])).join(' + ');
    this.log(`Fusion: ${lhs} → ${rhs}  (Q = ${ch.q.toFixed(2)} MeV, tabulated). ${ch.note}${forced ? ' [demo: reaction guaranteed on contact]' : ''}`, 'fusion');
    this.record('fusion', 'Fusion', `${lhs} → ${rhs}`, ch.q, 'tabulated', ch.note, [cx, cy, cz], forced);
    this.event('fusion', [cx, cy, cz], { color: [1, 0.66, 0.2], magnitude: clamp(0.4 + ch.q / 20, 0.4, 1.4), q: ch.q });
  }

  fission(n, a, fis, forced = false) {
    const S = this.settings.movementSpeed;
    const ch = fis.channels[Math.floor(rand() * fis.channels.length)];
    const M = a.m + 1;
    const cmV = [(a.m * a.vx + n.vx) / M, (a.m * a.vy + n.vy) / M, (a.m * a.vz + n.vz) / M];
    const cx = a.x, cy = a.y, cz = a.z;
    const label = `${nuclideLabel(a.Z, a.A)}`;
    const frags = ch.products.map(([z, A]) => makeAtom(z, A - z, 0));
    this.distribute(frags, visualEnergy(ch.q, S), cmV);
    this.placeProducts(frags, cx, cy, cz);
    this.shareElectrons(frags, a.e, cx, cy, cz);
    n.dead = true; a.dead = true;
    for (const f of frags) this.bodies.push(f);
    for (let i = 0; i < ch.neutrons; i++) {
      const d = randomDir();
      const sp = (14 + rand() * 6) * S;
      const nn = this.spawnNeutron([cx + d[0] * a.rN, cy + d[1] * a.rN, cz + d[2] * a.rN], [d[0] * sp + cmV[0], d[1] * sp + cmV[1], d[2] * sp + cmV[2]]);
      if (nn) nn.noReact = this.time + 0.1;
    }
    for (let i = 0; i < 2; i++) { this.spawnRadiation('gamma', [cx, cy, cz], randomDir()); this.counters.gamma++; }
    this.counters.fission++;
    this.energy.releasedMeV += ch.q;
    const rhs = ch.products.map(([z, A]) => nuclideLabel(z, A)).join(' + ');
    this.log(`Fission: n + ${label} → ${rhs} + ${ch.neutrons}n + γ  (Q ≈ ${ch.q.toFixed(0)} MeV, SEMF estimate)${forced ? ' [demo]' : ''}`, 'fission');
    this.record('fission', 'Neutron-induced fission', `n + ${label} → ${rhs} + ${ch.neutrons}n + γ`, ch.q, 'SEMF estimate', fis.label, [cx, cy, cz], forced);
    this.event('fission', [cx, cy, cz], { color: [1, 0.35, 0.95], magnitude: 1.6, q: ch.q });
  }

  capture(n, a, note = '', forced = false) {
    const qc = bindingDiff([[a.Z, a.N + 1]], [[a.Z, a.N]]);
    const from = nuclideLabel(a.Z, a.A);
    const M = a.m + 1;
    a.vx = (a.m * a.vx + n.vx) / M; a.vy = (a.m * a.vy + n.vy) / M; a.vz = (a.m * a.vz + n.vz) / M;
    a.N += 1;
    refreshAtom(a);
    a.demoWith = 0;
    a.excite = 1;
    a.noReact = this.time + 0.2;
    n.dead = true;
    this.spawnRadiation('gamma', [a.x, a.y, a.z], randomDir());
    this.counters.capture++; this.counters.gamma++;
    if (qc > 0) this.energy.releasedMeV += qc;
    this.log(`Neutron capture: n + ${from} → ${nuclideLabel(a.Z, a.A)} + γ  (Q ≈ ${qc.toFixed(2)} MeV). ${note}`, 'capture');
    this.record('capture', 'Neutron capture', `n + ${from} → ${nuclideLabel(a.Z, a.A)} + γ`, qc, 'binding energies', note, [a.x, a.y, a.z], forced);
    this.event('capture', [a.x, a.y, a.z], { color: [0.6, 0.55, 1], magnitude: 0.5 });
  }

  neutronReaction(n, a, sp, forced = false) {
    const S = this.settings.movementSpeed;
    const M = a.m + 1;
    const cmV = [(a.m * a.vx + n.vx) / M, (a.m * a.vy + n.vy) / M, (a.m * a.vz + n.vz) / M];
    const cx = a.x, cy = a.y, cz = a.z;
    const products = sp.products.map(([z, A]) => makeAtom(z, A - z, 0));
    this.distribute(products, visualEnergy(sp.q, S), cmV);
    this.placeProducts(products, cx, cy, cz);
    this.shareElectrons(products, a.e, cx, cy, cz);
    const from = nuclideLabel(a.Z, a.A);
    n.dead = true; a.dead = true;
    for (const p of products) this.bodies.push(p);
    this.energy.releasedMeV += sp.q;
    this.counters.capture++;
    const eq = `n + ${from} → ${sp.products.map(([z, A]) => nuclideLabel(z, A)).join(' + ')}`;
    this.log(`Neutron reaction: ${eq}  (Q = ${sp.q} MeV). ${sp.note}`, 'capture');
    this.record('capture', 'Neutron reaction', eq, sp.q, 'tabulated', sp.note, [cx, cy, cz], forced);
    this.event('capture', [cx, cy, cz], { color: [0.6, 0.55, 1], magnitude: 0.7 });
  }

  // ---------------------------------------------------------------- radioactive decay
  processDecays(dt) {
    const s = this.settings;
    if (!s.naturalDecay) return;
    const k = Math.LN2 * dt * s.decayAccel;
    const n = this.bodies.length;
    for (let i = 0; i < n; i++) {
      const b = this.bodies[i];
      if (b.dead || b.dragged || b.demoWith) continue; // demo reactants are protected until they react
      if (b.kind === 'atom') {
        if (b.info.stable || !isFinite(b.ill)) continue;
        if (rand() < k / b.ill) this.decay(b);
      } else if (b.kind === 'neutron') {
        if (rand() < k / b.ill) this.neutronDecay(b);
      }
    }
  }

  neutronDecay(nb) {
    if (!this.canAddAtoms(1)) return;
    nb.dead = true;
    const p = makeAtom(1, 0, 0);
    p.x = nb.x; p.y = nb.y; p.z = nb.z; p.vx = nb.vx; p.vy = nb.vy; p.vz = nb.vz;
    p.excite = 1;
    this.bodies.push(p);
    const d = randomDir();
    this.spawnRadiation('electron', [p.x, p.y, p.z], d);
    this.spawnRadiation('neutrino', [p.x, p.y, p.z], [-d[0], -d[1], -d[2]]);
    this.counters.decay++; this.counters.beta++;
    this.energy.releasedMeV += 0.782;
    this.log('Free neutron decay: n → p + e⁻ + ν̄ₑ  (Q = 0.782 MeV). Free neutrons live ~15 minutes.', 'decay');
    this.record('decay', 'Free neutron β⁻ decay', 'n → p + e⁻ + ν̄ₑ', 0.782, 'tabulated', 'Free neutrons live about 15 minutes.', [p.x, p.y, p.z]);
    this.event('beta', [p.x, p.y, p.z], { color: [0.25, 0.9, 1], magnitude: 0.4 });
  }

  /** Trigger the decay of an atom (natural or forced). Returns true if something happened. */
  decay(b, forcedMode = null) {
    if (b.kind !== 'atom' || b.info.stable) return false;
    let mode = forcedMode || pickMode(b.info.modes);
    const S = this.settings.movementSpeed;
    const from = nuclideLabel(b.Z, b.A, b.isomer);
    const parentSource = b.info.source;
    const pos = [b.x, b.y, b.z];
    const cmV = [b.vx, b.vy, b.vz];
    const gammaAfter = !!b.info.gamma && mode !== 'it';
    if (mode === 'ec' && b.e === 0) mode = decayQ('b+', b.Z, b.N) > 0 ? 'b+' : null; // a bare nucleus has no electron to capture
    if (!mode) return false;
    const qi = decayQInfo(mode, b.Z, b.N, b.isomer);
    let q = qi.q;
    let qSrc = qi.source;
    let text = '';
    let ev = 'decay', color = [1, 0.9, 0.3];

    switch (mode) {
      case 'a': {
        if (b.A < 6 || !this.canAddAtoms(1)) return false;
        b.Z -= 2; b.N -= 2;
        const alpha = makeAtom(2, 2, 0);
        alpha.x = b.x; alpha.y = b.y; alpha.z = b.z;
        q = q > 0 ? q : 4.5;
        refreshAtom(b);
        this.distribute([b, alpha], visualEnergy(q, S), cmV);
        this.placeProducts([alpha], b.x, b.y, b.z);
        alpha.noReact = this.time + 0.6;
        this.bodies.push(alpha);
        this.releaseExcessElectrons(b);
        this.counters.alpha++;
        text = `α decay: ${from} → ${nuclideLabel(b.Z, b.A)} + α (⁴He²⁺)`;
        ev = 'alpha'; color = [1, 0.88, 0.3];
        break;
      }
      case 'b-': {
        b.Z += 1; b.N -= 1;
        const d = randomDir();
        this.spawnRadiation('electron', pos, d);
        this.spawnRadiation('neutrino', pos, [-d[0], -d[1], -d[2]]);
        this.counters.beta++;
        text = `β⁻ decay: ${from} → ${nuclideLabel(b.Z, b.A)} + e⁻ + ν̄ₑ  (a neutron turned into a proton)`;
        ev = 'beta'; color = [0.25, 0.9, 1];
        break;
      }
      case 'b+': {
        b.Z -= 1; b.N += 1;
        const d = randomDir();
        this.spawnRadiation('positron', pos, d);
        this.spawnRadiation('neutrino', pos, [-d[0], -d[1], -d[2]]);
        this.counters.beta++;
        text = `β⁺ decay: ${from} → ${nuclideLabel(b.Z, b.A)} + e⁺ + νₑ  (a proton turned into a neutron)`;
        ev = 'betaplus'; color = [1, 0.4, 0.85];
        break;
      }
      case 'ec': {
        b.Z -= 1; b.N += 1; b.e -= 1;
        this.spawnRadiation('neutrino', pos, randomDir());
        this.spawnRadiation('gamma', pos, randomDir(), 0.8);
        text = `Electron capture: ${from} + e⁻ → ${nuclideLabel(b.Z, b.A)} + νₑ (+ X-ray)`;
        ev = 'beta'; color = [0.5, 0.7, 1];
        break;
      }
      case 'it': {
        b.isomer = false;
        text = `γ emission: ${from} → ${nuclideLabel(b.Z, b.A)} + γ  (nucleus drops to its ground state)`;
        ev = 'gamma'; color = [0.55, 1, 0.35];
        break;
      }
      case 'n': {
        b.N -= 1;
        refreshAtom(b);
        const d = randomDir();
        const sp = 12 * S;
        this.spawnNeutron([b.x + d[0] * (b.rN + 0.3), b.y + d[1] * (b.rN + 0.3), b.z + d[2] * (b.rN + 0.3)], [b.vx + d[0] * sp, b.vy + d[1] * sp, b.vz + d[2] * sp]);
        this.counters.neutronEmission++;
        text = `Neutron emission: ${from} → ${nuclideLabel(b.Z, b.A)} + n`;
        ev = 'neutron'; color = [0.45, 0.65, 1];
        break;
      }
      case 'p': {
        if (!this.canAddAtoms(1)) return false;
        b.Z -= 1;
        refreshAtom(b);
        const pr = makeAtom(1, 0, 0);
        pr.x = b.x; pr.y = b.y; pr.z = b.z;
        this.distribute([b, pr], visualEnergy(Math.max(q, 0.5), S), cmV);
        this.placeProducts([pr], b.x, b.y, b.z);
        this.bodies.push(pr);
        this.releaseExcessElectrons(b);
        text = `Proton emission: ${from} → ${nuclideLabel(b.Z, b.A)} + p`;
        ev = 'alpha'; color = [1, 0.45, 0.4];
        break;
      }
      case '2a': {
        if (!this.canAddAtoms(1)) return false;
        b.Z = 2; b.N = 2;
        const other = makeAtom(2, 2, 0);
        const eTot = b.e;
        refreshAtom(b);
        this.distribute([b, other], visualEnergy(Math.max(q, 0.1), S), cmV);
        this.placeProducts([b, other], pos[0], pos[1], pos[2]);
        this.shareElectrons([b, other], eTot, pos[0], pos[1], pos[2]);
        this.bodies.push(other);
        this.counters.alpha++;
        text = `${from} breaks apart into two α particles (⁴He) — it is unbound.`;
        ev = 'alpha'; color = [1, 0.88, 0.3];
        break;
      }
      case 'sf': {
        if (!this.canAddAtoms(1)) return false;
        const nn = 3 + (rand() < 0.5 ? 1 : 0);
        const [[z1, n1], [z2, n2]] = fissionFragments(b.Z, b.N, nn);
        q = bindingDiff([[z1, n1], [z2, n2]], [[b.Z, b.N]]);
        qSrc = 'SEMF estimate';
        const eTot = b.e;
        b.Z = z1; b.N = n1;
        const f2 = makeAtom(z2, n2, 0);
        refreshAtom(b);
        this.distribute([b, f2], visualEnergy(Math.max(q, 50), S), cmV);
        this.placeProducts([b, f2], pos[0], pos[1], pos[2]);
        this.shareElectrons([b, f2], eTot, pos[0], pos[1], pos[2]);
        this.bodies.push(f2);
        for (let i = 0; i < nn; i++) {
          const d = randomDir();
          const sp = (14 + rand() * 6) * S;
          this.spawnNeutron([pos[0] + d[0], pos[1] + d[1], pos[2] + d[2]], [d[0] * sp, d[1] * sp, d[2] * sp]);
        }
        this.counters.fission++;
        text = `Spontaneous fission: ${from} → ${nuclideLabel(z1, z1 + n1)} + ${nuclideLabel(z2, z2 + n2)} + ${nn}n`;
        ev = 'fission'; color = [1, 0.35, 0.95];
        break;
      }
      default: return false;
    }

    if (mode !== 'a' && mode !== 'p' && mode !== '2a' && mode !== 'sf' && mode !== 'n') refreshAtom(b);
    b.excite = 1;
    b.noReact = this.time + 0.2;
    // gamma de-excitation after the decay (flagged in the isotope table, e.g. ⁶⁰Co → 2 γ)
    if (mode === 'it' || gammaAfter) {
      this.spawnRadiation('gamma', [b.x, b.y, b.z], randomDir());
      this.counters.gamma++;
      if (mode !== 'it') { this.spawnRadiation('gamma', [b.x, b.y, b.z], randomDir()); this.counters.gamma++; }
      if (mode !== 'it') text += ' + γ';
    }
    this.counters.decay++;
    if (q > 0) this.energy.releasedMeV += q;
    const qtxt = q > 0 ? `  (Q ≈ ${q.toFixed(q < 1 ? 3 : 2)} MeV, ${qSrc})` : '';
    this.log(text + qtxt, 'decay');
    const ci = text.indexOf(': ');
    let equation = ci > 0 ? text.slice(ci + 2).split('  (')[0] : `${from} → ⁴He + ⁴He`;
    if (gammaAfter && mode !== 'it' && !equation.endsWith('γ')) equation += ' + γ';
    this.record('decay', ci > 0 ? text.slice(0, ci) : 'Breakup into two α', equation, q, qSrc, parentSource === 'data' ? '' : 'Decay mode estimated from the valley of stability.', [b.x, b.y, b.z]);
    this.event(ev, [b.x, b.y, b.z], { color, magnitude: mode === 'sf' ? 1.4 : 0.55 });
    return true;
  }

  releaseExcessElectrons(b) {
    if (b.e > b.Z) {
      const extra = b.e - b.Z;
      b.e = b.Z;
      refreshAtom(b);
      for (let i = 0; i < extra; i++) this.spawnRadiation('electron', [b.x, b.y, b.z], randomDir(), 0.2);
    }
  }

  /** Force-decay an atom from the inspector (ignores the clock). */
  forceDecay(b) {
    if (!b || b.kind !== 'atom' || b.info.stable) return false;
    return this.decay(b);
  }

  // ---------------------------------------------------------------- radiation lifetime
  processRadiation() {
    for (const b of this.bodies) {
      if (b.dead || !isRadiation(b)) continue;
      if (b.age >= b.life) {
        b.dead = true;
        if (b.kind === 'positron') {
          // e⁺ + e⁻ → 2γ (511 keV each), back to back
          const d = randomDir();
          this.spawnRadiation('gamma', [b.x, b.y, b.z], d);
          this.spawnRadiation('gamma', [b.x, b.y, b.z], [-d[0], -d[1], -d[2]]);
          this.counters.gamma += 2;
          // consume one free electron if available (charge & lepton number balance)
          const freeE = this.bodies.find((x) => x.kind === 'electron' && !x.dead);
          if (freeE) freeE.dead = true;
          this.event('annihilation', [b.x, b.y, b.z], { color: [1, 1, 1], magnitude: 0.45 });
        }
      }
    }
  }

  cleanup() {
    let w = 0, paired = false;
    const arr = this.bodies;
    for (let i = 0; i < arr.length; i++) if (!arr[i].dead) { arr[w++] = arr[i]; if (arr[i].demoWith > 0) paired = true; }
    arr.length = w;
    if (paired) { // a demo partner that no longer exists releases the survivor back to normal physics
      const ids = new Set(arr.map((b) => b.id));
      for (const b of arr) if (b.demoWith > 0 && !ids.has(b.demoWith)) b.demoWith = 0;
    }
  }

  // ---------------------------------------------------------------- trails & history
  sampleTrails(dt) {
    const len = Math.round(this.settings.trailLength);
    for (const b of this.bodies) {
      if (len <= 1) { b.trailCount = 0; continue; }
      const rad = b.kind !== 'atom';
      const interval = rad ? 1 / 90 : 1 / 30;
      b.trailT += dt;
      if (b.trailT < interval) continue;
      b.trailT = 0;
      if (!b.trail || b.trail.length !== len * 3) { b.trail = new Float32Array(len * 3); b.trailHead = 0; b.trailCount = 0; }
      const i = b.trailHead * 3;
      b.trail[i] = b.x; b.trail[i + 1] = b.y; b.trail[i + 2] = b.z;
      b.trailHead = (b.trailHead + 1) % len;
      b.trailCount = Math.min(b.trailCount + 1, len);
    }
  }

  sampleHistory(dt) {
    this.historyT += dt;
    if (this.historyT < HISTORY_INTERVAL) return;
    this.historyT = 0;
    const st = this.stats();
    this.history.push({
      t: this.time, atoms: st.atoms, neutrons: st.freeNeutrons, radiation: st.radiation, electrons: st.electrons,
      kinetic: st.kinetic, released: this.energy.releasedMeV,
    });
    if (this.history.length > HISTORY_MAX) this.history.shift();
  }

  stats() {
    let atoms = 0, protons = 0, neutrons = 0, electrons = 0, freeNeutrons = 0, radiation = 0, kinetic = 0, ions = 0, positrons = 0;
    for (const b of this.bodies) {
      if (b.dead) continue;
      if (b.kind === 'atom') {
        atoms++; protons += b.Z; neutrons += b.N; electrons += b.e;
        if (b.q !== 0) ions++;
        kinetic += 0.5 * b.m * (b.vx * b.vx + b.vy * b.vy + b.vz * b.vz);
      } else if (b.kind === 'neutron') {
        freeNeutrons++; neutrons++;
        kinetic += 0.5 * (b.vx * b.vx + b.vy * b.vy + b.vz * b.vz);
      } else {
        radiation++;
        if (b.kind === 'electron') electrons++;
        if (b.kind === 'positron') positrons++;
      }
    }
    return { atoms, protons, neutrons, electrons, freeNeutrons, radiation, kinetic, ions, positrons };
  }

  // ---------------------------------------------------------------- snapshots
  snapshot() {
    return {
      bodies: this.bodies.map(cloneBody),
      time: this.time,
      counters: { ...this.counters },
      energy: { ...this.energy },
      history: this.history.map((h) => ({ ...h })),
      reactions: this.reactions.slice(),
      reactionSeq: this.reactionSeq,
      nextId: getNextId(),
      rngState: getRngState(),
      stepCount: this.stepCount,
      acc: this.acc,
      historyT: this.historyT,
    };
  }

  restore(snap) {
    this.bodies = snap.bodies.map(cloneBody);
    this.time = snap.time;
    this.counters = { ...snap.counters };
    this.energy = { ...snap.energy };
    this.history = snap.history.map((h) => ({ ...h }));
    this.reactions = (snap.reactions || []).slice();
    this.reactionSeq = snap.reactionSeq || this.reactions.length;
    this.pending = [];
    // every body is replaced, so ids and the random state can be restored exactly (deterministic replay)
    setNextId(snap.nextId);
    if (snap.rngState !== undefined) setRngState(snap.rngState);
    this.stepCount = snap.stepCount || 0;
    this.acc = snap.acc || 0;
    if (snap.historyT !== undefined) this.historyT = snap.historyT;
  }
}
