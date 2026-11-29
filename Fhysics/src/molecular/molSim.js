// Molecular physics engine (Molecular, Chemistry and Sandbox modes). Independent of the nuclear
// simulation: its own particles, units, integrator and settings.
//
// Model (simplified, illustrative — see README "Molecular model"):
//  • Velocity-Verlet integration with a fixed sub-step (1/480 s) and a per-frame work budget.
//  • Bonds: harmonic springs (stiffness ∝ bond order) around covalent-radius rest lengths.
//  • Bond angles: Urey–Bradley 1–3 springs toward VSEPR angles (see molecule.js).
//  • Non-bonded atoms: Lennard-Jones-style repulsion + (adjustable) attraction, softened at short range.
//  • Ions: softened Coulomb interaction.
//  • Collisions between molecules: momentum-conserving contact impulses with a coefficient of
//    restitution (1 = elastic). Energy lost in inelastic contacts is tallied as heat.
//  • Langevin thermal bath → Brownian motion at the chosen temperature (kB = 1 sim energy unit / K).
//  • Spatial hashing (counting-sort grid, half-shell neighbour search) keeps pair search ~O(N).
// Safeguards: force and speed caps, minimum interaction distance, non-finite repair, atom limits.

import { buildTopology, centerOfMass, comKE } from './molecule.js';

export const SUBSTEP = 1 / 480;
export const KB = 1; // sim energy units per (illustrative) kelvin
// Stiffness: high enough that thermal motion at ~300 K* only bends angles by a few degrees, low enough
// that H–H (the fastest pair) still has ~25 sub-steps per vibration period (ω·h ≈ 0.4, stable for Verlet).
const K_BOND = 20000; // per bond order
const K_IONIC = 8000;
const K_LATTICE = 20000;
const K_ANGLE = 20000; // H–O–H at 300 K*: ~9° rms bending
const EPS_R = 60; // molecular contact repulsion
const EPS_A = 25; // molecular attraction at strength 1
export const EPS_LJ = 285; // argon-like Lennard-Jones particles (states-of-matter demos)
const K_COULOMB = 2000;
const COULOMB_CUTOFF = 12;
const F_MAX = 2e5; // per-pair force cap
const V_MAX = 600; // Å/s speed cap
const WORK_BUDGET = 70000; // atom-substeps per frame before the simulation slows down instead of stuttering
const FRAME_BUDGET_MS = 12; // measured physics time per frame
const GRAVITY = 20;
const HISTORY_INTERVAL = 0.1;
const HISTORY_MAX = 900;
const CONTACT_MAP_MAX = 20000;

export const MOL_DEFAULTS = {
  temperature: 300, // illustrative K
  thermostat: true, // Langevin bath (Brownian motion)
  friction: 0.4, // bath coupling γ (1/s)
  attraction: 1, // intermolecular attraction scale
  restitution: 1, // contact elasticity
  gravity: false,
  coulomb: 1,
  bondStiffness: 1,
};

function gauss() {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// half-shell neighbour offsets (13) — each unordered cell pair is visited once
const HALF = [];
for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
  if (dz > 0 || (dz === 0 && dy > 0) || (dz === 0 && dy === 0 && dx > 0)) HALF.push([dx, dy, dz]);
}

export class MolSim {
  constructor() {
    this.settings = { ...MOL_DEFAULTS };
    this.limits = { maxAtoms: 1600, maxMolecules: 500 };
    this.molecules = [];
    this._atoms = [];
    this.box = { x: 16, y: 12, z: 12 };
    this.partition = null; // { x: 0 } — impermeable wall for the diffusion demo
    this.ramp = null; // { from, to, t0, dur } temperature ramp
    this.events = []; // visual events (collision sparks) for the renderer
    this.logs = [];
    this.collisionLog = []; // finished collisions with energy transfer
    this.contacts = new Map();
    this.grid = { cell: 0, order: new Int32Array(0), start: new Int32Array(0), count: new Int32Array(0), cellOf: new Int32Array(0) };
    this.contactList = [];
    this.reset();
  }

  /** Flat list of all atoms (rebuilt on demand after the scene changed). */
  get atoms() { if (this.dirty) this.rebuild(); return this._atoms; }

  reset() {
    this.molecules.length = 0;
    this._atoms.length = 0;
    this.time = 0;
    this.partition = null;
    this.ramp = null;
    this.events.length = 0;
    this.collisionLog.length = 0;
    this.contacts.clear();
    this.counters = { collisions: 0, wallHits: 0, launched: 0, repairs: 0 };
    this.energy = { KE: 0, PE: 0, heat: 0 };
    this.history = [];
    this.historyT = 0;
    this.pressureAcc = { impulse: 0, t: 0 };
    this.pressure = 0;
    this.lagging = false;
    this.dirty = true;
    this.forcesStale = true;
    this.lastSubSteps = 0;
    this.version = (this.version || 0) + 1;
  }

  log(text, type = 'info') { this.logs.push({ t: this.time, text, type }); }

  // ---------------------------------------------------------------- scene
  rebuild() {
    this.dirty = false;
    const list = this._atoms;
    list.length = 0;
    this.ions = [];
    this.maxRv = 1;
    this.hasLJ = false;
    for (const m of this.molecules) {
      if (m.dirty) buildTopology(m);
      for (const a of m.atoms) {
        list.push(a);
        if (a.charge) this.ions.push(a);
        if (a.rv > this.maxRv) this.maxRv = a.rv;
        if (m.kind === 'lj') this.hasLJ = true;
      }
    }
    this.dirty = false;
    this.forcesStale = true;
    this.version++;
  }

  markDirty() { this.dirty = true; this.version++; }

  atomCount() { let n = 0; for (const m of this.molecules) n += m.atoms.length; return n; }

  canAdd(nAtoms, nMolecules = 1) {
    return this.atomCount() + nAtoms <= this.limits.maxAtoms && this.molecules.length + nMolecules <= this.limits.maxMolecules;
  }

  /** Add a molecule; `pos` puts its centre of mass there, `vel` sets a common velocity. Returns false when over a limit. */
  addMolecule(mol, { pos = null, vel = null, thermal = false } = {}) {
    if (!this.canAdd(mol.atoms.length)) return false;
    if (pos) {
      const c = centerOfMass(mol.atoms);
      for (const a of mol.atoms) { a.x += pos[0] - c[0]; a.y += pos[1] - c[1]; a.z += pos[2] - c[2]; }
    }
    for (const a of mol.atoms) {
      a.mol = mol;
      if (vel) { a.vx = vel[0]; a.vy = vel[1]; a.vz = vel[2]; }
      if (thermal && !mol.frozen) {
        const s = Math.sqrt((KB * this.settings.temperature) / a.m);
        a.vx += gauss() * s; a.vy += gauss() * s; a.vz += gauss() * s;
      }
      this.clampToBox(a);
    }
    mol.dirty = true;
    this.molecules.push(mol);
    this.markDirty();
    return true;
  }

  removeMolecule(mol) {
    const i = this.molecules.indexOf(mol);
    if (i >= 0) { this.molecules.splice(i, 1); this.markDirty(); }
    for (const k of [...this.contacts.keys()]) if (k.startsWith(`${mol.id}:`) || k.endsWith(`:${mol.id}`)) this.contacts.delete(k);
  }

  clear() { const keep = { settings: this.settings, box: this.box, limits: this.limits }; this.reset(); Object.assign(this, keep); }

  findAtom(id) { for (const m of this.molecules) for (const a of m.atoms) if (a.id === id) return a; return null; }
  findMolecule(id) { return this.molecules.find((m) => m.id === id) || null; }

  clampToBox(a) {
    const b = this.box, r = Math.min(0.5, a.rv * 0.3);
    a.x = Math.max(-b.x + r, Math.min(b.x - r, a.x));
    a.y = Math.max(-b.y + r, Math.min(b.y - r, a.y));
    a.z = Math.max(-b.z + r, Math.min(b.z - r, a.z));
  }

  setBox(x, y, z) {
    this.box = { x: Math.max(4, Math.min(60, x)), y: Math.max(4, Math.min(60, y)), z: Math.max(4, Math.min(60, z)) };
    for (const m of this.molecules) for (const a of m.atoms) this.clampToBox(a);
    this.forcesStale = true;
    this.version++;
  }

  volume() { return 8 * this.box.x * this.box.y * this.box.z; }

  targetTemperature() {
    const r = this.ramp;
    if (!r) return this.settings.temperature;
    const k = Math.min(1, Math.max(0, (this.time - r.t0) / r.dur));
    return r.from + (r.to - r.from) * k;
  }

  // ---------------------------------------------------------------- integration
  /** Advance by `dt` simulated seconds (split into fixed sub-steps within a work budget). */
  advance(dt) {
    if (this.dirty) this.rebuild();
    const n = this.atoms.length;
    if (!n || !(dt > 0)) { this.lastSubSteps = 0; if (dt > 0) { this.time += dt; this.sampleHistory(); } return; }
    let steps = Math.ceil(dt / SUBSTEP - 1e-9);
    // adaptive budget: limit both the atom-steps and the measured time per frame (~12 ms of physics),
    // so dense scenes slow down gracefully instead of freezing the page
    const byWork = Math.floor(WORK_BUDGET / n);
    const byTime = this.msPerStep > 0 ? Math.floor(FRAME_BUDGET_MS / this.msPerStep) : 48;
    const maxSteps = Math.max(1, Math.min(48, byWork, byTime));
    this.lagging = steps > maxSteps;
    if (steps > maxSteps) steps = maxSteps; // run slower than requested rather than unstable
    const h = SUBSTEP;
    const t0 = performance.now();
    if (this.forcesStale) this.computeForces();
    for (let s = 0; s < steps; s++) this.substep(h);
    const per = (performance.now() - t0) / steps;
    this.msPerStep = this.msPerStep > 0 ? this.msPerStep * 0.8 + per * 0.2 : per;
    this.lastSubSteps = steps;
    if (this.ramp && this.time >= this.ramp.t0 + this.ramp.dur) { this.settings.temperature = this.ramp.to; this.ramp = null; }
    this.sampleHistory();
  }

  substep(h) {
    const atoms = this.atoms;
    const half = 0.5 * h;
    for (const a of atoms) {
      if (a.kin || a.mol.frozen) continue;
      const im = 1 / a.m;
      a.vx += a.fx * im * half; a.vy += a.fy * im * half; a.vz += a.fz * im * half;
      a.x += a.vx * h; a.y += a.vy * h; a.z += a.vz * h;
    }
    this.limitStretch();
    this.walls(h);
    this.computeForces();
    const set = this.settings;
    const T = this.targetTemperature();
    const bath = set.thermostat && T >= 0;
    const c1 = Math.exp(-set.friction * h), c2 = Math.sqrt(Math.max(0, 1 - c1 * c1));
    let ke = 0;
    for (const a of atoms) {
      if (a.kin || a.mol.frozen) continue;
      const im = 1 / a.m;
      a.vx += a.fx * im * half; a.vy += a.fy * im * half; a.vz += a.fz * im * half;
      if (bath) {
        const s = c2 * Math.sqrt((KB * T) / a.m);
        a.vx = a.vx * c1 + s * gauss(); a.vy = a.vy * c1 + s * gauss(); a.vz = a.vz * c1 + s * gauss();
      }
      const v2 = a.vx * a.vx + a.vy * a.vy + a.vz * a.vz;
      if (v2 > V_MAX * V_MAX) { const k = V_MAX / Math.sqrt(v2); a.vx *= k; a.vy *= k; a.vz *= k; }
      ke += 0.5 * a.m * (a.vx * a.vx + a.vy * a.vy + a.vz * a.vz);
    }
    this.contactImpulses();
    this.repair();
    this.energy.KE = ke;
    this.time += h;
    this.pressureAcc.t += h;
  }

  /** Bonds may stretch (vibrate) but never fly apart: hard limit at 1.8× the rest length. */
  limitStretch() {
    for (const m of this.molecules) {
      if (m.frozen) continue;
      for (const b of m.bonds) {
        const a = b.a, c = b.b;
        const dx = c.x - a.x, dy = c.y - a.y, dz = c.z - a.z;
        const d = Math.hypot(dx, dy, dz);
        const max = b.r0 * 1.8;
        if (d <= max || !(d > 0)) continue;
        const wa = a.kin ? 0 : 1 / a.m, wc = c.kin ? 0 : 1 / c.m, w = wa + wc;
        if (!w) continue;
        const corr = (d - max) / d / w;
        a.x += dx * corr * wa; a.y += dy * corr * wa; a.z += dz * corr * wa;
        c.x -= dx * corr * wc; c.y -= dy * corr * wc; c.z -= dz * corr * wc;
        // remove the separating velocity along the bond (momentum-conserving)
        const nx = dx / d, ny = dy / d, nz = dz / d;
        const vrel = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny + (c.vz - a.vz) * nz;
        if (vrel > 0) {
          const j = vrel / w;
          a.vx += nx * j * wa; a.vy += ny * j * wa; a.vz += nz * j * wa;
          c.vx -= nx * j * wc; c.vy -= ny * j * wc; c.vz -= nz * j * wc;
        }
      }
    }
  }

  walls() {
    const b = this.box, part = this.partition;
    let imp = 0, hits = 0;
    for (const a of this.atoms) {
      if (a.kin || a.mol.frozen) continue;
      const r = Math.min(0.5, a.rv * 0.3);
      if (a.x < -b.x + r) { a.x = -b.x + r; if (a.vx < 0) { imp += -2 * a.m * a.vx; a.vx = -a.vx; hits++; } }
      else if (a.x > b.x - r) { a.x = b.x - r; if (a.vx > 0) { imp += 2 * a.m * a.vx; a.vx = -a.vx; hits++; } }
      if (a.y < -b.y + r) { a.y = -b.y + r; if (a.vy < 0) { imp += -2 * a.m * a.vy; a.vy = -a.vy; hits++; } }
      else if (a.y > b.y - r) { a.y = b.y - r; if (a.vy > 0) { imp += 2 * a.m * a.vy; a.vy = -a.vy; hits++; } }
      if (a.z < -b.z + r) { a.z = -b.z + r; if (a.vz < 0) { imp += -2 * a.m * a.vz; a.vz = -a.vz; hits++; } }
      else if (a.z > b.z - r) { a.z = b.z - r; if (a.vz > 0) { imp += 2 * a.m * a.vz; a.vz = -a.vz; hits++; } }
      if (part && a.side) {
        if (a.side < 0 && a.x > part.x - r) { a.x = part.x - r; if (a.vx > 0) a.vx = -a.vx; }
        else if (a.side > 0 && a.x < part.x + r) { a.x = part.x + r; if (a.vx < 0) a.vx = -a.vx; }
      }
    }
    this.pressureAcc.impulse += imp;
    this.counters.wallHits += hits;
  }

  // ---------------------------------------------------------------- forces
  buildGrid(cut) {
    const atoms = this.atoms, n = atoms.length, b = this.box;
    const cell = Math.max(cut, 1);
    const nx = Math.max(1, Math.ceil((2 * b.x) / cell)), ny = Math.max(1, Math.ceil((2 * b.y) / cell)), nz = Math.max(1, Math.ceil((2 * b.z) / cell));
    const nc = nx * ny * nz;
    const g = this.grid;
    if (g.count.length < nc) { g.count = new Int32Array(nc); g.start = new Int32Array(nc + 1); }
    if (g.cellOf.length < n) { g.cellOf = new Int32Array(n * 2); g.order = new Int32Array(n * 2); }
    g.count.fill(0, 0, nc);
    for (let i = 0; i < n; i++) {
      const a = atoms[i];
      const cx = Math.min(nx - 1, Math.max(0, Math.floor((a.x + b.x) / cell)));
      const cy = Math.min(ny - 1, Math.max(0, Math.floor((a.y + b.y) / cell)));
      const cz = Math.min(nz - 1, Math.max(0, Math.floor((a.z + b.z) / cell)));
      const c = cx + nx * (cy + ny * cz);
      g.cellOf[i] = c;
      g.count[c]++;
    }
    g.start[0] = 0;
    for (let c = 0; c < nc; c++) g.start[c + 1] = g.start[c] + g.count[c];
    const fill = g.count; // reuse as cursor
    for (let c = 0; c < nc; c++) fill[c] = g.start[c];
    for (let i = 0; i < n; i++) g.order[fill[g.cellOf[i]]++] = i;
    g.nx = nx; g.ny = ny; g.nz = nz; g.nc = nc; g.cell = cell;
  }

  computeForces() {
    if (this.dirty) this.rebuild();
    const atoms = this.atoms, set = this.settings;
    let pe = 0;
    const gy = set.gravity ? -GRAVITY : 0;
    for (const a of atoms) { a.fx = 0; a.fy = gy * a.m; a.fz = 0; }
    // bonds
    for (const m of this.molecules) {
      if (m.frozen) continue;
      for (const b of m.bonds) {
        const a = b.a, c = b.b;
        const dx = c.x - a.x, dy = c.y - a.y, dz = c.z - a.z;
        const d = Math.hypot(dx, dy, dz) || 1e-6;
        const k = (b.type === 'ionic' ? K_IONIC : b.type === 'lattice' ? K_LATTICE : K_BOND * b.order) * set.bondStiffness;
        const ext = d - b.r0;
        pe += 0.5 * k * ext * ext;
        let f = (k * ext) / d;
        if (f * d > F_MAX) f = F_MAX / d; else if (f * d < -F_MAX) f = -F_MAX / d;
        a.fx += dx * f; a.fy += dy * f; a.fz += dz * f;
        c.fx -= dx * f; c.fy -= dy * f; c.fz -= dz * f;
      }
      for (const g of m.angles) {
        const a = g.a, c = g.c;
        const dx = c.x - a.x, dy = c.y - a.y, dz = c.z - a.z;
        const d = Math.hypot(dx, dy, dz) || 1e-6;
        const ext = d - g.d0;
        const k = K_ANGLE * set.bondStiffness;
        pe += 0.5 * k * ext * ext;
        let f = (k * ext) / d;
        if (f * d > F_MAX) f = F_MAX / d; else if (f * d < -F_MAX) f = -F_MAX / d;
        a.fx += dx * f; a.fy += dy * f; a.fz += dz * f;
        c.fx -= dx * f; c.fy -= dy * f; c.fz -= dz * f;
      }
    }
    // non-bonded pairs through the spatial grid (molecular attraction is weak: 1.5σ captures >90% of the well)
    const cutK = this.hasLJ ? 2.5 : 1.5;
    const cut = cutK * 0.9 * 2 * this.maxRv;
    this.buildGrid(cut);
    const g = this.grid, order = g.order, start = g.start;
    const nx = g.nx, ny = g.ny, nz = g.nz;
    const epsA = EPS_A * set.attraction;
    const contacts = this.contactList;
    contacts.length = 0;
    const pair = (a, c) => {
      if (a.kin || c.kin) return;
      const sameMol = a.mol === c.mol;
      if (sameMol && (a.mol.frozen || a.excl.has(c.id))) return;
      if (a.mol.frozen && c.mol.frozen) return;
      const dx = c.x - a.x, dy = c.y - a.y, dz = c.z - a.z;
      const r2 = dx * dx + dy * dy + dz * dz;
      const sum = a.rv + c.rv;
      const sigma = 0.9 * sum;
      const lj = a.mol.kind === 'lj' && c.mol.kind === 'lj';
      const rc = sigma * (lj ? 2.5 : 1.5);
      if (r2 > rc * rc) return;
      const r = Math.sqrt(r2) || 1e-6;
      const er = lj ? EPS_LJ : EPS_R;
      const ea = sameMol || a.mol.repulsiveOnly || c.mol.repulsiveOnly ? 0 : lj ? EPS_LJ : epsA;
      const reff = r > 0.7 * sigma ? r : 0.7 * sigma; // softened core: bounded force
      const q2 = (sigma * sigma) / (reff * reff);
      const s6 = q2 * q2 * q2, s12 = s6 * s6;
      pe += er * s12 - 2 * ea * s6;
      let f = (12 * er * s12 - 12 * ea * s6) / reff; // −dU/dr
      if (f > F_MAX) f = F_MAX; else if (f < -F_MAX) f = -F_MAX;
      const fx = (dx / r) * f, fy = (dy / r) * f, fz = (dz / r) * f;
      a.fx -= fx; a.fy -= fy; a.fz -= fz;
      c.fx += fx; c.fy += fy; c.fz += fz;
      if (!sameMol) {
        const touch = lj ? sigma : 0.7 * sum;
        if (r < touch) contacts.push(a, c, r, touch, lj ? 1 : 0);
      }
    };
    for (let cz = 0; cz < nz; cz++) for (let cy = 0; cy < ny; cy++) for (let cx = 0; cx < nx; cx++) {
      const c = cx + nx * (cy + ny * cz);
      const s0 = start[c], s1 = start[c + 1];
      for (let p = s0; p < s1; p++) {
        const a = atoms[order[p]];
        for (let q = p + 1; q < s1; q++) pair(a, atoms[order[q]]);
        for (const [ox, oy, oz] of HALF) {
          const x2 = cx + ox, y2 = cy + oy, z2 = cz + oz;
          if (x2 < 0 || y2 < 0 || z2 < 0 || x2 >= nx || y2 >= ny || z2 >= nz) continue;
          const c2 = x2 + nx * (y2 + ny * z2);
          for (let q = start[c2], e = start[c2 + 1]; q < e; q++) pair(a, atoms[order[q]]);
        }
      }
    }
    // ions: softened Coulomb (few particles, direct sum)
    const ions = this.ions;
    if (ions.length > 1 && set.coulomb > 0) {
      const k = K_COULOMB * set.coulomb;
      for (let i = 0; i < ions.length; i++) {
        const a = ions[i];
        for (let j = i + 1; j < ions.length; j++) {
          const c = ions[j];
          if (a.kin || c.kin || (a.mol === c.mol && (a.mol.frozen || a.excl.has(c.id)))) continue;
          const dx = c.x - a.x, dy = c.y - a.y, dz = c.z - a.z;
          const r2 = dx * dx + dy * dy + dz * dz;
          if (r2 > COULOMB_CUTOFF * COULOMB_CUTOFF) continue;
          const s2 = r2 + 0.25, inv = 1 / Math.sqrt(s2);
          pe += k * a.charge * c.charge * inv;
          let f = k * a.charge * c.charge * inv * inv * inv; // repulsive if > 0
          f = Math.max(-F_MAX, Math.min(F_MAX, f * Math.sqrt(r2))) / (Math.sqrt(r2) || 1);
          a.fx -= dx * f; a.fy -= dy * f; a.fz -= dz * f;
          c.fx += dx * f; c.fy += dy * f; c.fz += dz * f;
        }
      }
    }
    this.energy.PE = isFinite(pe) ? pe : 0;
    this.forcesStale = false;
  }

  /** Contact impulses between atoms of different molecules (restitution e) + collision bookkeeping. */
  contactImpulses() {
    const list = this.contactList;
    const e = this.settings.restitution;
    const touching = new Set();
    for (let i = 0; i < list.length; i += 5) {
      const a = list[i], c = list[i + 1], r = list[i + 2], touch = list[i + 3], lj = list[i + 4];
      const nx = (c.x - a.x) / r, ny = (c.y - a.y) / r, nz = (c.z - a.z) / r;
      const wa = a.mol.frozen ? 0 : 1 / a.m, wc = c.mol.frozen ? 0 : 1 / c.m, w = wa + wc;
      if (!w || !isFinite(nx)) continue;
      const vrel = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny + (c.vz - a.vz) * nz;
      const key = a.mol.id < c.mol.id ? `${a.mol.id}:${c.mol.id}` : `${c.mol.id}:${a.mol.id}`;
      touching.add(key);
      if (!this.contacts.has(key)) this.beginContact(key, a, c, -vrel);
      if (!lj && vrel < 0) {
        const j = (-(1 + e) * vrel) / w;
        a.vx -= nx * j * wa; a.vy -= ny * j * wa; a.vz -= nz * j * wa;
        c.vx += nx * j * wc; c.vy += ny * j * wc; c.vz += nz * j * wc;
        if (e < 1) this.energy.heat += 0.5 * (1 - e * e) * vrel * vrel / w;
        // separate overlapping cores (split by inverse mass, capped)
        const over = Math.min(0.05, (touch * 0.85 - r) * 0.5);
        if (over > 0) {
          a.x -= nx * over * wa / w * 2; a.y -= ny * over * wa / w * 2; a.z -= nz * over * wa / w * 2;
          c.x += nx * over * wc / w * 2; c.y += ny * over * wc / w * 2; c.z += nz * over * wc / w * 2;
        }
      }
      const ct = this.contacts.get(key);
      if (ct) ct.last = this.time;
    }
    if (this.contacts.size) {
      for (const [key, ct] of this.contacts) {
        if (touching.has(key) || this.time - ct.last < 0.08) continue;
        this.endContact(key, ct);
      }
    }
  }

  beginContact(key, a, c, relSpeed) {
    this.counters.collisions++;
    if (this.contacts.size >= CONTACT_MAP_MAX) return;
    const A = a.mol, B = c.mol;
    const ct = { A, B, t0: this.time, last: this.time, keA: comKE(A.atoms), keB: comKE(B.atoms), rel: relSpeed };
    this.contacts.set(key, ct);
    if (A.kind !== 'lj' || B.kind !== 'lj') {
      if (relSpeed > 8 && this.events.length < 40) {
        this.events.push({ type: relSpeed > 40 ? 'impact' : 'bump', x: (a.x + c.x) / 2, y: (a.y + c.y) / 2, z: (a.z + c.z) / 2, rel: relSpeed, launched: A.launched || B.launched });
      }
    }
  }

  endContact(key, ct) {
    this.contacts.delete(key);
    const { A, B } = ct;
    if (A.kind === 'lj' && B.kind === 'lj' && !A.launched && !B.launched) return; // not logged: thousands per second in liquids
    if (!this.molecules.includes(A) || !this.molecules.includes(B)) return;
    const keA = comKE(A.atoms), keB = comKE(B.atoms);
    this.collisionLog.push({
      t: ct.t0, a: A.name, b: B.name, aId: A.id, bId: B.id, rel: ct.rel, launchedA: !!A.launched, launchedB: !!B.launched,
      e: this.settings.restitution,
      dA: keA - ct.keA, dB: keB - ct.keB, before: ct.keA + ct.keB, after: keA + keB,
    });
    if (this.collisionLog.length > 60) this.collisionLog.shift();
  }

  /** Non-finite values are repaired (never passed to the renderer). */
  repair() {
    for (const m of this.molecules) {
      let bad = false;
      for (const a of m.atoms) {
        if (!isFinite(a.x + a.y + a.z + a.vx + a.vy + a.vz)) { bad = true; break; }
      }
      if (!bad) continue;
      const ok = m.atoms.filter((a) => isFinite(a.x + a.y + a.z));
      const c = ok.length ? centerOfMass(ok) : [0, 0, 0];
      let i = 0;
      for (const a of m.atoms) {
        if (!isFinite(a.x + a.y + a.z)) { a.x = c[0] + (i % 3) * 0.6; a.y = c[1] + ((i / 3) | 0) * 0.6; a.z = c[2]; i++; }
        a.vx = 0; a.vy = 0; a.vz = 0; a.fx = 0; a.fy = 0; a.fz = 0;
        this.clampToBox(a);
      }
      this.counters.repairs++;
      if (this.counters.repairs < 5) this.log(`Numerical safeguard: ${m.name} had invalid coordinates and was reset.`, 'warn');
    }
  }

  // ---------------------------------------------------------------- measurements
  /** Illustrative temperature from the kinetic energy of the mobile atoms (equipartition, 3 dof per atom). */
  temperature() {
    let n = 0, ke = 0;
    for (const a of this.atoms) { if (a.kin || a.mol.frozen) continue; n++; ke += 0.5 * a.m * (a.vx * a.vx + a.vy * a.vy + a.vz * a.vz); }
    return n ? (2 * ke) / (3 * n * KB) : 0;
  }

  mobileMolecules() { return this.molecules.filter((m) => !m.frozen).length; }

  /** Ideal-gas pressure for comparison: P = N kT / V (N = molecules). */
  idealPressure() { return (this.mobileMolecules() * KB * this.temperature()) / this.volume(); }

  sampleHistory() {
    const acc = this.pressureAcc;
    if (acc.t >= 0.25) {
      const b = this.box;
      const area = 8 * (b.x * b.y + b.y * b.z + b.x * b.z);
      const p = acc.impulse / (area * acc.t);
      this.pressure = this.pressure ? this.pressure * 0.6 + p * 0.4 : p;
      acc.impulse = 0; acc.t = 0;
    }
    if (this.time - this.historyT < HISTORY_INTERVAL && this.history.length) return;
    this.historyT = this.time;
    const KE = this.energy.KE, PE = this.energy.PE;
    this.history.push({ t: this.time, T: this.temperature(), P: this.pressure, KE, PE, E: KE + PE, coll: this.counters.collisions });
    if (this.history.length > HISTORY_MAX) this.history.shift();
  }

  /** Mean number of neighbours within 1.35σ — a simple structural order parameter (solid ≈ 12, gas ≈ 0). */
  coordination() {
    const atoms = this.atoms.filter((a) => a.mol.kind === 'lj');
    if (atoms.length < 2) return 0;
    let total = 0;
    const n = Math.min(atoms.length, 300);
    const step = atoms.length / n;
    for (let k = 0; k < n; k++) {
      const a = atoms[Math.floor(k * step)];
      let c = 0;
      for (const b of atoms) {
        if (b === a) continue;
        const r = 1.35 * 0.9 * (a.rv + b.rv);
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
        if (dx * dx + dy * dy + dz * dz < r * r) c++;
      }
      total += c;
    }
    return total / n;
  }

  totalMomentum() {
    let px = 0, py = 0, pz = 0;
    for (const a of this.atoms) { if (a.mol.frozen) continue; px += a.m * a.vx; py += a.m * a.vy; pz += a.m * a.vz; }
    return [px, py, pz];
  }
}
