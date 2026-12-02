// Choreographed demonstrations (4.1): the shared engine behind the Reaction Laboratory and the
// Interactive Demonstrations of the Chemistry Workshop.
//
// A demonstration is a scripted sequence of stages. Its atoms are kinematic (the physics engine does
// not move them): every tick the demonstration places them. Ticks have a fixed length in
// demonstration time and all randomness comes from a seeded generator, so the state at any moment is
// a pure function of (seed, options, recorded inputs, time). That is what makes Restart, Previous /
// Next stage and saving a demonstration half-way exact: seek(T) rebuilds the scene and replays the
// ticks silently up to T.
//
// Everything here is an illustration: the stages, paths, timings and speeds are chosen to explain,
// not computed from quantum chemistry. Equations, atom counts and ΔH values are real data.

import { MOLECULE_BY_ID } from '../data/molecules.js';
import { makeAtom, makeMolecule, addAtom, addBond, buildTopology, moleculeFromDef, centerOfMass } from './molecule.js';
import { symbolOf, elementCounts, hillOrder } from './chem.js';

export const TICK = 1 / 60; // demonstration seconds per tick
const MAX_SEEK_TICKS = 60 * 60 * 10; // 10 min of demonstration time

// ---------------------------------------------------------------- random numbers & easing
export function makeRng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const clamp01 = (k) => (k < 0 ? 0 : k > 1 ? 1 : k);
export const smooth = (k) => { k = clamp01(k); return k * k * (3 - 2 * k); };
export const smoother = (k) => { k = clamp01(k); return k * k * k * (k * (k * 6 - 15) + 10); };
export const lerp = (a, b, k) => a + (b - a) * k;
export const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
export const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const len3 = (a) => Math.hypot(a[0], a[1], a[2]);
export function norm3(a) { const l = len3(a); return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0]; }
export function cross3(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
export function randUnit(rnd) { const z = rnd() * 2 - 1, t = rnd() * Math.PI * 2, r = Math.sqrt(1 - z * z); return [r * Math.cos(t), r * Math.sin(t), z]; }

// ---------------------------------------------------------------- 3×3 rotation matrices (row-major arrays)
export const I3 = () => [1, 0, 0, 0, 1, 0, 0, 0, 1];
export function axisAngle(axis, ang) {
  const [x, y, z] = norm3(axis);
  const c = Math.cos(ang), s = Math.sin(ang), C = 1 - c;
  return [c + x * x * C, x * y * C - z * s, x * z * C + y * s, y * x * C + z * s, c + y * y * C, y * z * C - x * s, z * x * C - y * s, z * y * C + x * s, c + z * z * C];
}
export function mul3(a, b) {
  const o = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
  return o;
}
export function apply3(m, v) { return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]]; }
/** Rotation taking unit vector u onto unit vector v. */
export function fromTo(u, v) {
  u = norm3(u); v = norm3(v);
  const d = u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  if (d > 0.99999) return I3();
  if (d < -0.99999) { const ax = Math.abs(u[0]) < 0.9 ? cross3(u, [1, 0, 0]) : cross3(u, [0, 1, 0]); return axisAngle(ax, Math.PI); }
  return axisAngle(cross3(u, v), Math.acos(Math.max(-1, Math.min(1, d))));
}
export function randomRot(rnd) { return axisAngle(randUnit(rnd), rnd() * Math.PI * 2); }
/** Keep a matrix that accumulates many small rotations orthonormal (Gram–Schmidt on the rows). */
export function orthonormalize(m) {
  const r0 = norm3([m[0], m[1], m[2]]);
  let r1 = [m[3], m[4], m[5]];
  const d = r0[0] * r1[0] + r0[1] * r1[1] + r0[2] * r1[2];
  r1 = norm3([r1[0] - r0[0] * d, r1[1] - r0[1] * d, r1[2] - r0[2] * d]);
  const r2 = cross3(r0, r1);
  return [...r0, ...r1, ...r2];
}

// ---------------------------------------------------------------- molecule templates
const TEMPLATES = new Map();
/** Library geometry (centred on its centre of mass), built once by the arranger and then reused. */
export function template(id) {
  let t = TEMPLATES.get(id);
  if (t) return t;
  const def = MOLECULE_BY_ID[id];
  if (!def) throw new Error(`Unknown molecule "${id}"`);
  const m = moleculeFromDef(def);
  const c = centerOfMass(m.atoms);
  const idx = new Map(m.atoms.map((a, i) => [a, i]));
  t = {
    id, name: def.name, formula: def.formula,
    atoms: m.atoms.map((a) => ({ Z: a.Z, charge: a.charge, p: [a.x - c[0], a.y - c[1], a.z - c[2]] })),
    bonds: m.bonds.map((b) => ({ i: idx.get(b.a), j: idx.get(b.b), order: b.order, type: b.type })),
  };
  TEMPLATES.set(id, t);
  return t;
}

/** A fresh molecule from a template, its atoms at `c + R·local`, kinematic (placed by the demo). */
export function instantiate(id, c = [0, 0, 0], R = I3(), { kin = true } = {}) {
  const t = template(id);
  const mol = makeMolecule(t.name);
  mol.libId = id;
  for (const a of t.atoms) {
    const p = add3(c, apply3(R, a.p));
    const atom = addAtom(mol, makeAtom(a.Z, p[0], p[1], p[2], a.charge));
    atom.kin = kin;
  }
  for (const b of t.bonds) addBond(mol, mol.atoms[b.i], mol.atoms[b.j], b.order, b.type);
  buildTopology(mol);
  mol.demo = true;
  return mol;
}

/** A rigid body: a molecule whose atoms follow a centre and an orientation. */
export class Body {
  constructor(mol, c, R) {
    this.mol = mol;
    const t = template(mol.libId);
    this.local = t.atoms.map((a) => a.p.slice());
    this.c = c.slice();
    this.R = R;
    this.v = [0, 0, 0];
    this.spin = [0, 1, 0];
    this.spinRate = 0;
    this.prev = null;
  }
  place(h = TICK) {
    const atoms = this.mol.atoms;
    for (let i = 0; i < atoms.length && i < this.local.length; i++) {
      const a = atoms[i];
      const p = add3(this.c, apply3(this.R, this.local[i]));
      setAtom(a, p, h);
    }
  }
  /** Small random tumble (Brownian-looking rotation). */
  tumble(h, rnd, rate = 0.8) {
    if (rnd() < 0.05) this.spin = randUnit(rnd);
    this.R = mul3(axisAngle(this.spin, rate * h * (0.6 + rnd() * 0.8)), this.R);
    if (rnd() < 0.02) this.R = orthonormalize(this.R);
  }
}

/** Set a kinematic atom's position; its displayed velocity follows from the movement (finite difference). */
export function setAtom(a, p, h = TICK) {
  if (!Number.isFinite(p[0] + p[1] + p[2])) return;
  if (h > 0 && a.px !== undefined) {
    const k = 1 / h;
    a.vx = Math.max(-80, Math.min(80, (p[0] - a.x) * k));
    a.vy = Math.max(-80, Math.min(80, (p[1] - a.y) * k));
    a.vz = Math.max(-80, Math.min(80, (p[2] - a.z) * k));
  }
  a.x = p[0]; a.y = p[1]; a.z = p[2];
  a.px = 1;
}

/** Element table of a list of atoms: [{ Z, symbol, n }] in Hill order. */
export function countsTable(atoms) {
  const counts = elementCounts(atoms.map((a) => a.Z));
  return hillOrder(counts).map((Z) => ({ Z, symbol: symbolOf(Z), n: counts.get(Z) }));
}

/**
 * Atom bookkeeping for the conservation display: `groups` maps a column name to a list of atoms.
 * Returns { columns, rows: [{ symbol, counts[], total }], total } — the total per element never changes.
 */
export function tallyGroups(columns, groups) {
  const all = new Map();
  columns.forEach((col, ci) => {
    for (const a of groups[ci]) {
      const sym = symbolOf(a.Z);
      if (!all.has(sym)) all.set(sym, { symbol: sym, Z: a.Z, counts: columns.map(() => 0), total: 0 });
      const r = all.get(sym);
      r.counts[ci]++;
      r.total++;
    }
  });
  const rows = [...all.values()].sort((a, b) => (a.Z === 6 ? -1 : b.Z === 6 ? 1 : a.Z === 1 ? -1 : b.Z === 1 ? 1 : a.symbol.localeCompare(b.symbol)));
  return { columns, rows, total: rows.reduce((s, r) => s + r.total, 0) };
}

// ---------------------------------------------------------------- base class
export class Choreo {
  /**
   * @param lab  the MolLab that owns the scene
   * @param opts { seed, options } — `options` are the demonstration's environmental controls
   */
  constructor(lab, { seed, options } = {}) {
    this.lab = lab;
    this.sim = lab.sim;
    this.seed = Number.isInteger(seed) ? seed >>> 0 : (Math.random() * 2 ** 31) >>> 0;
    // only the demonstration's own options, each with the type of its default (options may come from a file)
    const def = this.defaultOptions();
    this.options = { ...def };
    for (const [k, v] of Object.entries(options || {})) {
      if (!(k in def) || typeof v !== typeof def[k]) continue;
      if (typeof v === 'number' && !Number.isFinite(v)) continue;
      this.options[k] = v;
    }
    this.inputs = []; // user inputs recorded with their demonstration time, replayed by seek()
    this.events = [];
    this.silent = false;
    this.T = 0;
    this.acc = 0;
    this.finished = false;
    this.mols = new Set(); // molecules this demonstration owns
    this.stageSeen = 0;
  }

  // ---- to be provided by subclasses
  get kind() { return 'demo'; }
  get id() { return ''; }
  get title() { return ''; }
  get stages() { return []; }
  defaultOptions() { return {}; }
  build() {}
  tick() {}
  idle() {}
  onFinish() {}
  /** Camera goal { target, dist, az, el } for the automatic camera. */
  cameraAt() { return { target: [0, 0, 0], dist: 30, az: 0.4 + this.T * 0.05, el: 0.35 }; }

  // ---- timeline
  get duration() { return this.stages.reduce((s, st) => s + st.dur, 0); }
  stageStart(i) { let t = 0; for (let k = 0; k < i; k++) t += this.stages[k].dur; return t; }
  stageIndexAt(T) {
    let t = 0;
    const st = this.stages;
    for (let i = 0; i < st.length; i++) { t += st[i].dur; if (T < t - 1e-9) return i; }
    return st.length - 1;
  }
  get stageIndex() { return this.stageIndexAt(this.T); }
  get stage() { return this.stages[this.stageIndex]; }
  /** Local progress 0…1 inside the current stage. */
  get stageK() { const i = this.stageIndex; return clamp01((this.T - this.stageStart(i)) / this.stages[i].dur); }
  get progress() { return this.duration > 0 ? clamp01(this.T / this.duration) : 0; }
  /** Slow-motion factor of the current stage (and of the environmental controls). */
  rate() { const s = this.stage; return (s && s.rate) || 1; }

  emit(ev) { if (!this.silent) this.events.push(ev); }

  own(mol) { this.mols.add(mol); mol.demo = true; return mol; }
  addMol(mol) { if (this.sim.addMolecule(mol)) { this.own(mol); return true; } return false; }
  dropMol(mol) { this.sim.removeMolecule(mol); this.mols.delete(mol); }

  start() {
    this.rnd = makeRng(this.seed);
    this.build();
    this.sim.markDirty();
  }

  /** Advance by `dt` simulated seconds (scaled by the stage's slow-motion rate). */
  update(dt) {
    if (!(dt > 0)) return;
    if (this.finished) { this.idle(dt); return; }
    this.acc += dt * this.rate();
    let n = 0;
    while (this.acc >= TICK && n < 240) {
      this.acc -= TICK;
      this.step();
      n++;
      if (this.finished) { this.acc = 0; break; }
    }
  }

  step() {
    const T0 = this.T;
    this.T += TICK;
    // each input belongs to exactly one tick: (T0, T]
    for (const inp of this.inputs) if (inp.T > T0 + 1e-9 && inp.T <= this.T + 1e-9) this.applyInput(inp);
    this.tick(TICK);
    const si = this.stageIndexAt(this.T);
    if (si !== this.stageSeen) { this.stageSeen = si; this.emit({ type: 'stage', index: si }); }
    if (this.T >= this.duration - 1e-9) { this.T = this.duration; this.finished = true; this.onFinish(); this.emit({ type: 'finished' }); }
  }

  /** Record a user input (e.g. "add a drop") at the current time; seek() replays it. */
  input(inp) {
    const rec = { ...inp, T: this.T + TICK };
    this.inputs.push(rec);
    return rec;
  }
  applyInput() {}

  /** Rebuild the demonstration and silently replay it up to demonstration time T. */
  seek(T) {
    T = Math.max(0, Math.min(this.duration, T));
    for (const m of [...this.mols]) this.sim.removeMolecule(m);
    this.mols.clear();
    this.inputs = this.inputs.filter((i) => i.T <= T + 1e-9);
    this.T = 0; this.acc = 0; this.finished = false; this.stageSeen = 0;
    this.resetState();
    this.start();
    this.silent = true;
    let n = 0;
    while (this.T < T - 1e-9 && !this.finished && n++ < MAX_SEEK_TICKS) this.step();
    this.silent = false;
    this.events.length = 0;
    this.sim.markDirty();
  }
  resetState() {}

  restart() { this.inputs = []; this.seek(0); }
  goStage(i) { i = Math.max(0, Math.min(this.stages.length - 1, i)); this.seek(this.stageStart(i)); }
  nextStage() { const i = this.stageIndex; if (i < this.stages.length - 1) this.goStage(i + 1); else this.seek(this.duration); }
  prevStage() {
    const i = this.stageIndex;
    // within the first second of a stage, "previous" goes to the stage before; otherwise to the stage start
    if (this.T - this.stageStart(i) > 1 || i === 0) this.goStage(i); else this.goStage(i - 1);
  }
  setOption(k, v) { this.options = { ...this.options, [k]: v }; }

  /** State for saving: enough to rebuild the demonstration exactly. */
  saveState() { return { kind: this.kind, id: this.id, T: this.T, seed: this.seed, options: { ...this.options }, inputs: this.inputs.map((i) => ({ ...i })) }; }

  // ---- read-outs for the UI
  tally() { return { columns: [], rows: [], total: 0 }; }
  species() {
    const by = new Map();
    for (const m of this.mols) {
      if (!this.sim.molecules.includes(m)) continue;
      const k = m.libId || m.name;
      if (!by.has(k)) by.set(k, { key: k, name: m.name, mols: [] });
      by.get(k).mols.push(m);
    }
    return [...by.values()];
  }
  readouts() { return []; }
}
