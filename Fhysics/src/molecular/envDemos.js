// Interactive Demonstrations (4.1): seven predefined chemistry scenes with their own environments —
// photosynthesis in a chloroplast, respiration in a cell, neutralisation, dissolution, precipitation
// and crystallisation in a beaker, and evaporation from a liquid surface.
//
// Every one is a simplified, choreographed representation (labelled as such in the interface): the
// molecules are real library structures and every atom is accounted for, but paths, rates and the
// order of events are chosen to explain the chemistry, not computed from it. Equations and ΔH values
// are textbook data. Like the Reaction Laboratory, all randomness is seeded and time advances in fixed
// ticks, so any moment can be replayed exactly (Restart, Previous / Next stage, save & load).

import { MOLECULE_BY_ID } from '../data/molecules.js';
import { makeMolecule, addBond, buildTopology } from './molecule.js';
import {
  Choreo, TICK, template, instantiate, setAtom, tallyGroups, smooth, smoother, clamp01, lerp, lerp3, add3, sub3, scale3,
  norm3, len3, cross3, apply3, mul3, axisAngle, fromTo, randomRot, randUnit, orthonormalize, I3,
} from './choreo.js';

const GOLD = [1, 0.82, 0.35], CYAN = [0.4, 1, 1], GREEN = [0.5, 1, 0.6], WHITE = [0.9, 0.95, 1], WARM = [1, 0.55, 0.25], BLUE = [0.45, 0.7, 1];

// ---------------------------------------------------------------- base class
class EnvDemo extends Choreo {
  constructor(lab, opts) {
    super(lab, opts);
    this.env = { type: this.def.env, params: {}, links: [], labels: [], center: [0, 0, 0] };
    this.hideChamber = true;
    this.resetState();
  }
  get def() { return this.constructor.def; }
  get kind() { return 'env'; }
  get id() { return this.def.id; }
  get title() { return this.def.title; }
  get stages() { return this.def.stages; }
  get equation() { return this.def.equation; }
  get box() { return this.def.box; }
  defaultOptions() { return Object.fromEntries((this.constructor.def.controls || []).map((c) => [c.key, c.def])); }

  resetState() {
    this.bodies = [];
    this.home = new Map();
    this.moves = new Map();
    this.queue = [];
    this.anims = [];
    this.flash = new Map();
    this.env.links = [];
    this.env.params = {};
    this.count = {};
  }

  gauss() { const u = Math.max(1e-9, this.rnd()), v = this.rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185307 * v); }

  // ---- rigid bodies and atom homes
  body(local, c, R = I3(), extra = {}) {
    const b = { local, c: c.slice(), R, v: [0, 0, 0], spin: randUnit(this.rnd), spinRate: 0.6, goal: null, k: 5, vmax: 6, brown: null, region: null, follow: null, slots: new Array(local.length).fill(null), ...extra };
    this.bodies.push(b);
    return b;
  }
  /** A library molecule as a rigid body. Returns { mol, body } (mol is null when over the particle limit). */
  molBody(id, c, { R = randomRot(this.rnd), role = 'r', name = null, brown = null, region = null } = {}) {
    const mol = instantiate(id, c, R);
    if (name) mol.name = name;
    mol.role = role;
    if (!this.addMol(mol)) return { mol: null, body: null };
    const b = this.body(template(id).atoms.map((a) => a.p), c, R, { brown, region });
    mol.atoms.forEach((a, i) => this.attach(a, b, i));
    b.mol = mol;
    return { mol, body: b };
  }
  attach(a, b, slot, dur = 0, arc = 0) {
    const old = this.home.get(a);
    if (old && old.body.slots[old.slot] === a) old.body.slots[old.slot] = null;
    this.home.set(a, { body: b, slot });
    b.slots[slot] = a;
    if (dur > 0) {
      const from = [a.x, a.y, a.z];
      const arcV = arc ? scale3(norm3(cross3(sub3(this.posOf(b, slot), from), [0, 1, 0.3])), arc) : null;
      this.moves.set(a, { from, t0: this.T, dur, arc: arcV });
    } else this.moves.delete(a);
  }
  posOf(b, i) { return add3(b.c, apply3(b.R, b.local[i])); }

  // ---- molecules (what the renderer, the inspector and the conservation table see)
  newMol(name, atoms, bonds, { role = 'p', libId = null, vis = 1, visDur = 0.6, color = GREEN } = {}) {
    const m = makeMolecule(name);
    m.libId = libId;
    m.role = role;
    for (const a of atoms) { a.mol = m; m.atoms.push(a); }
    for (const [x, y, order, type] of bonds) {
      const bd = addBond(m, x, y, order, type);
      if (bd && vis < 1) { bd.vis = vis; this.anims.push({ bond: bd, kind: 'vis', t0: this.T, dur: visDur, color }); }
    }
    buildTopology(m);
    this.sim.molecules.push(m);
    this.own(m);
    this.sim.markDirty();
    return m;
  }
  /** Molecule from a library template using the given atom objects (template order). */
  tplMol(id, atoms, opts = {}) {
    const t = template(id);
    atoms.forEach((a, k) => { a.charge = t.atoms[k].charge; });
    const bonds = t.bonds.map((b) => [atoms[b.i], atoms[b.j], b.order, b.type]);
    return this.newMol(opts.name || t.name, atoms, bonds, { libId: id, ...opts });
  }
  single(a, id, role) { const t = template(id); a.charge = t.atoms[0].charge; return this.newMol(t.name, [a], [], { role, libId: id }); }
  drop(m) { if (m) this.dropMol(m); }

  // ---- scheduling and animations
  at(t, fn) { this.queue.push({ t, fn }); this.queue.sort((p, q) => p.t - q.t); }
  glowBonds(bonds, dur, color = WARM) { for (const bd of bonds) this.anims.push({ bond: bd, kind: 'glow', t0: this.T, dur, color }); }
  flashAtoms(atoms, color = GREEN, dur = 1.2) { for (const a of atoms) this.flash.set(a, { t0: this.T, dur, color }); }

  // ---- per tick
  tick(h) {
    while (this.queue.length && this.queue[0].t <= this.T + 1e-9) this.queue.shift().fn();
    this.behave(h);
    this.stepBodies(h);
    this.animate();
    this.placeAtoms(h);
    this.updateEnv();
  }
  behave() {}
  updateEnv() {}

  stepBodies(h) {
    for (const b of this.bodies) {
      if (b.follow) {
        const f = b.follow;
        const target = add3(f.body.c, f.offset);
        const k = 1 - Math.exp(-h * 6);
        b.c = lerp3(b.c, target, k);
        if (f.R) b.R = f.R;
      } else if (b.goal) {
        const d = sub3(b.goal, b.c);
        for (let i = 0; i < 3; i++) b.v[i] += (b.k * d[i] - 2 * Math.sqrt(b.k) * b.v[i]) * h;
        const sp = len3(b.v);
        if (sp > b.vmax) b.v = scale3(b.v, b.vmax / sp);
        b.c = add3(b.c, scale3(b.v, h));
      } else if (b.brown) {
        const { sigma, gamma } = b.brown;
        for (let i = 0; i < 3; i++) { b.v[i] += this.gauss() * sigma * Math.sqrt(h); b.v[i] *= Math.exp(-gamma * h); }
        if (b.drift) for (let i = 0; i < 3; i++) b.v[i] += b.drift[i] * h;
        b.c = add3(b.c, scale3(b.v, h));
      }
      if (b.region) b.region(b);
      if (b.spinRate > 0 && !b.follow && !b.fixedR) {
        if (this.rnd() < 0.03) b.spin = randUnit(this.rnd);
        b.R = mul3(axisAngle(b.spin, b.spinRate * h), b.R);
        if (this.rnd() < 0.02) b.R = orthonormalize(b.R);
      }
    }
  }

  animate() {
    const T = this.T;
    this.anims = this.anims.filter((an) => {
      const k = clamp01((T - an.t0) / an.dur);
      if (an.kind === 'vis') { an.bond.vis = smooth(k); an.bond.glow = 0.9 * (1 - k * 0.6); an.bond.glowColor = an.color; if (k >= 1) { an.bond.vis = 1; an.bond.glow = 0; } }
      else { an.bond.glow = smooth(k); an.bond.glowColor = an.color; }
      return k < 1;
    });
  }

  placeAtoms(h) {
    const T = this.T;
    for (const [a, hm] of this.home) {
      let p = this.posOf(hm.body, hm.slot);
      const mv = this.moves.get(a);
      if (mv) {
        const k = (T - mv.t0) / mv.dur;
        if (k >= 1) this.moves.delete(a);
        else {
          const e = smoother(k);
          p = lerp3(mv.from, p, e);
          if (mv.arc) p = add3(p, scale3(mv.arc, Math.sin(Math.PI * e)));
        }
      }
      setAtom(a, p, h);
      const fl = this.flash.get(a);
      let g = a.hl || 0, c = a.hlColor || CYAN;
      if (fl) {
        const k = (T - fl.t0) / fl.dur;
        if (k >= 1) this.flash.delete(a);
        else { const fg = 1 - k; if (fg > g) { g = fg; c = fl.color; } }
      }
      a.glow = g; a.glowColor = c;
    }
  }

  // ---- shared read-outs
  tally() {
    const cols = this.def.tally;
    const groups = cols.map(() => []);
    for (const m of this.mols) {
      if (!this.sim.molecules.includes(m)) continue;
      const i = cols.findIndex((c) => c.roles.includes(m.role));
      if (i >= 0) groups[i].push(...m.atoms);
    }
    return tallyGroups(cols.map((c) => c.label), groups);
  }
  blocked() { return null; }
  cameraAt() {
    const cam = this.def.camera || {};
    const T = this.T;
    const st = this.stage;
    const d = (st && st.dist) || cam.dist || 34;
    return { target: (st && st.target) || cam.target || [0, 0, 0], dist: d, el: (st && st.el) ?? cam.el ?? 0.3, az: (cam.az ?? 0.5) + T * (cam.spin ?? 0.03) };
  }
}

// ---------------------------------------------------------------- helpers
const WATER_DIPOLE = () => { const t = template('h2o'); const o = t.atoms[0].p, h1 = t.atoms[1].p, h2 = t.atoms[2].p; return norm3(sub3(lerp3(h1, h2, 0.5), o)); };

/** Keep a body inside a vertical cylinder (beaker) between y0 and y1. */
function cylinder(R, y0, y1) {
  return (b) => {
    const r = Math.hypot(b.c[0], b.c[2]);
    if (r > R) { const k = R / r; b.c[0] *= k; b.c[2] *= k; const vr = (b.v[0] * b.c[0] + b.v[2] * b.c[2]) / (R || 1); if (vr > 0) { b.v[0] -= 2 * vr * b.c[0] / R; b.v[2] -= 2 * vr * b.c[2] / R; } }
    const top = typeof y1 === 'function' ? y1() : y1;
    if (b.c[1] < y0) { b.c[1] = y0; b.v[1] = Math.abs(b.v[1]); }
    if (b.c[1] > top) { b.c[1] = top; b.v[1] = -Math.abs(b.v[1]); }
  };
}
/** Keep a body inside an axis-aligned ellipsoid (centre, radii). */
function ellipsoid(c0, rad) {
  return (b) => {
    const q = [(b.c[0] - c0[0]) / rad[0], (b.c[1] - c0[1]) / rad[1], (b.c[2] - c0[2]) / rad[2]];
    const l = len3(q);
    if (l > 1) { for (let i = 0; i < 3; i++) { b.c[i] = c0[i] + (q[i] / l) * rad[i]; b.v[i] *= -0.5; } }
  };
}
function boxRegion(lo, hi) {
  return (b) => { for (let i = 0; i < 3; i++) { if (b.c[i] < lo[i]) { b.c[i] = lo[i]; b.v[i] = Math.abs(b.v[i]); } if (b.c[i] > hi[i]) { b.c[i] = hi[i]; b.v[i] = -Math.abs(b.v[i]); } } };
}
/** Orientation of a water molecule whose oxygen (cation) or hydrogens (anion) face `toward`. */
function waterFacing(dir, cation, spin) {
  const R = fromTo(WATER_DIPOLE(), cation ? scale3(dir, -1) : dir);
  return mul3(axisAngle(dir, spin), R);
}

// ================================================================ 1. Photosynthesis
const CHLORO_C = [0, -1.5, 0], CHLORO_R = [15.5, 8.5, 10];
const GRANA = [[-8, -3.6, 1], [0, -4.6, -2], [8, -3.6, 1.5]];
const SUN = [10, 15, 8];
const ASSEMBLY = [0, 2, -1];

class Photosynthesis extends EnvDemo {
  static def = {
    id: 'photosynthesis', title: 'Photosynthesis in a chloroplast', short: 'Photosynthesis', icon: '🌿', env: 'chloroplast',
    blurb: 'Light splits water, oxygen bubbles away and CO₂ is built into glucose.',
    box: { x: 18, y: 12, z: 12 },
    equation: '6 CO₂ + 12 H₂O → C₆H₁₂O₆ + 6 O₂ + 6 H₂O',
    equations: ['6 CO₂ + 12 H₂O → C₆H₁₂O₆ + 6 O₂ + 6 H₂O', 'net: 6 CO₂ + 6 H₂O → C₆H₁₂O₆ + 6 O₂'],
    dH: 2803, dHNote: 'per mole of glucose; supplied as absorbed light',
    about: 'Plants, algae and some bacteria turn light energy into chemical energy. The light-dependent reactions in the thylakoid membranes split water and release O₂; the Calvin cycle in the stroma builds CO₂ into sugar.',
    simplified: 'Simplified: real photosynthesis runs through dozens of enzyme-controlled steps (photosystems II and I, ATP synthase, Rubisco and the Calvin cycle). The hydrogen is carried as NADPH, shown here as single H atoms; carbon is added one CO₂ at a time.',
    camera: { dist: 40, el: 0.32, spin: 0.025 },
    controls: [
      { key: 'light', label: 'Light intensity', min: 0, max: 2, step: 0.05, def: 1, fmt: (v) => `${Math.round(v * 100)}%`, hint: 'Brighter light speeds up the light-dependent stages. With no light they stop.' },
      { key: 'temp', label: 'Leaf temperature', min: 5, max: 45, step: 1, def: 25, fmt: (v) => `${v.toFixed(0)} °C`, hint: 'The Calvin-cycle enzymes work best around 25–30 °C (illustrative curve).' },
    ],
    tally: [{ label: 'CO₂ + H₂O', roles: ['r'] }, { label: 'In transit', roles: ['x'] }, { label: 'Glucose + O₂ + H₂O', roles: ['p'] }],
    stages: [
      { id: 'light', title: 'Sunlight reaches the chloroplast', dur: 4, dist: 42, el: 0.38,
        text: 'Light (yellow) falls on the stacked thylakoids (grana), which are packed with chlorophyll. Chlorophyll absorbs red and blue light and reflects green — which is why leaves look green. CO₂ diffuses in from the air.' },
      { id: 'split', title: 'Light splits water', dur: 5, rate: 0.7, dist: 32, el: 0.3,
        text: 'At the thylakoid membrane the absorbed light energy is used to split water. Electrons (cyan) are passed along an electron-transport chain; the hydrogen is stored for later (as NADPH); and the oxygen atoms from two water molecules join to form O₂.' },
      { id: 'oxygen', title: 'Oxygen is released', dur: 3.5, dist: 38, el: 0.4,
        text: 'The O₂ is a by-product: it diffuses out of the chloroplast and the leaf. Almost all the oxygen in the air was released by photosynthesis — and every one of these O atoms came from water, not from CO₂.' },
      { id: 'calvin', title: 'Carbon fixation (Calvin cycle)', dur: 7, rate: 0.75, dist: 26, el: 0.28, target: ASSEMBLY,
        text: 'In the stroma, CO₂ molecules are fixed one at a time. Their carbon and one oxygen are built into a sugar using the stored hydrogen and energy; the other oxygen leaves as water. Six turns of the cycle make one glucose molecule.' },
      { id: 'store', title: 'Energy stored in glucose', dur: 4, dist: 30, el: 0.34, target: ASSEMBLY,
        text: 'Glucose (C₆H₁₂O₆) now holds the light energy as chemical energy: about 2 803 kJ per mole. The plant uses it to grow, and respiration (next demonstration) releases it again.' },
    ],
  };

  rate() {
    const s = this.stage;
    let k = s.rate || 1;
    if (s.id === 'light' || s.id === 'split') k *= Math.max(0, Math.min(2, this.options.light));
    if (s.id === 'calvin') { const t = this.options.temp; k *= Math.max(0.15, Math.exp(-(((t - 28) / 13) ** 2))); }
    return k;
  }
  blocked() {
    const id = this.stage.id;
    if ((id === 'light' || id === 'split') && !(this.options.light > 0)) return 'No light — the light-dependent reactions have stopped. Turn the light up.';
    return null;
  }

  build() {
    const rnd = this.rnd;
    this.env.center = CHLORO_C;
    const stroma = ellipsoid(CHLORO_C, scale3(CHLORO_R, 0.82));
    this.stroma = stroma;
    this.waters = [];
    for (let i = 0; i < 12; i++) {
      const g = GRANA[i % 3];
      const ang = rnd() * 6.283, r = 3.6 + rnd() * 2;
      const c = add3(g, [Math.cos(ang) * r, 1.5 + rnd() * 3, Math.sin(ang) * r * 0.8]);
      const w = this.molBody('h2o', c, { brown: { sigma: 1.3, gamma: 1.6 }, region: stroma });
      if (w.body) { w.body.g = i % 3; this.waters.push(w); }
    }
    this.co2 = [];
    for (let k = 0; k < 6; k++) {
      const c = [-12 + k * 4.8 + rnd(), 9.5 + rnd() * 1.5, -5 + rnd() * 10];
      const w = this.molBody('co2', c, { brown: { sigma: 1.1, gamma: 1.4 }, region: boxRegion([-17, -10, -11], [17, 11, 11]) });
      if (w.body) { w.body.drift = [0, -1.6, 0]; this.co2.push(w); }
    }
    // hydrogen pools above each granum (stand-in for NADPH): 8 slots on a ring
    this.pools = GRANA.map((g) => this.body(Array.from({ length: 8 }, (_, i) => [Math.cos(i * 0.785) * 1.7, (i % 2) * 0.4, Math.sin(i * 0.785) * 1.7]), add3(g, [0, 3.3, 0]), I3(), { spin: [0, 1, 0], spinRate: 0.8 }));
    this.poolAtoms = [[], [], []];
    this.o2 = [];
    this.count = { o2: 0, fixed: 0, photons: 0 };
    // stage events
    const st = (id) => this.stageStart(this.stages.findIndex((s) => s.id === id));
    this.at(st('light') + 2.5, () => { for (const w of this.co2) { w.body.drift = null; } });
    const tS = st('split');
    this.at(tS, () => this.gatherWater());
    for (let p = 0; p < 6; p++) this.at(tS + 1.4 + p * 0.5, () => this.splitPair(p));
    const tO = st('oxygen');
    this.at(tO, () => { for (const o of this.o2) { o.body.goal = [o.body.c[0] * 0.6, 10.5, o.body.c[2] * 0.6 + (this.rnd() - 0.5) * 4]; o.body.vmax = 3.5; o.body.k = 2.2; o.body.region = null; } });
    this.at(tO + 2.8, () => { for (const o of this.o2) { o.body.goal = null; o.body.brown = { sigma: 0.8, gamma: 1.2 }; o.body.region = boxRegion([-17, 8.5, -11], [17, 11.5, 11]); } });
    const tC = st('calvin');
    this.at(tC, () => this.startCalvin());
    for (let k = 0; k < 6; k++) this.at(tC + 0.6 + k * 1.0, () => this.prepareFix(k));
    for (let k = 0; k < 6; k++) this.at(tC + 1.0 + k * 1.0, () => this.fixCarbon(k));
  }

  gatherWater() {
    this.waters.forEach((w, i) => {
      const g = GRANA[w.body.g];
      const ang = (Math.floor(i / 3) / 4) * 6.283 + w.body.g;
      w.body.goal = add3(g, [Math.cos(ang) * 2.4, 1.6, Math.sin(ang) * 2.4]);
      w.body.k = 3; w.body.vmax = 4;
    });
  }

  splitPair(p) {
    const A = this.waters[2 * p], B = this.waters[2 * p + 1];
    if (!A || !B || !A.mol || !B.mol) return;
    this.glowBonds([...A.mol.bonds, ...B.mol.bonds], 0.45, WARM);
    this.at(this.T + 0.45, () => {
      const g = p % 3;
      const oA = A.mol.atoms[0], oB = B.mol.atoms[0];
      const Hs = [A.mol.atoms[1], A.mol.atoms[2], B.mol.atoms[1], B.mol.atoms[2]];
      for (const m of [A.mol, B.mol]) for (const bd of m.bonds) this.emit({ type: 'snap', at: [(bd.a.x + bd.b.x) / 2, (bd.a.y + bd.b.y) / 2, (bd.a.z + bd.b.z) / 2], color: WARM });
      this.drop(A.mol); this.drop(B.mol);
      A.mol = null; B.mol = null;
      // O + O → O₂
      const mid = scale3(add3([oA.x, oA.y, oA.z], [oB.x, oB.y, oB.z]), 0.5);
      const tpl = template('o2');
      const ob = this.body(tpl.atoms.map((a) => a.p), add3(mid, [0, 0.8, 0]), randomRot(this.rnd), { brown: { sigma: 0.6, gamma: 2 }, region: this.stroma });
      const o2 = this.tplMol('o2', [oA, oB], { role: 'p', vis: 0, visDur: 0.6, color: GREEN });
      this.attach(oA, ob, 0, 0.6, 0.4); this.attach(oB, ob, 1, 0.6, 0.4);
      this.o2.push({ mol: o2, body: ob });
      this.flashAtoms([oA, oB], GREEN, 1.4);
      // hydrogen to the pool above the granum
      for (const hAtom of Hs) {
        const slot = this.poolAtoms[g].length % 8;
        this.poolAtoms[g].push(hAtom);
        const m = this.newMol('H (carried as NADPH)', [hAtom], [], { role: 'x', libId: null });
        m.carrier = true;
        this.attach(hAtom, this.pools[g], slot, 0.8, 0.6);
        this.flashAtoms([hAtom], CYAN, 1);
      }
      this.emit({ type: 'form', at: mid, color: GREEN });
      this.emit({ type: 'electron', from: add3(GRANA[g], [0, 1.4, 0]), to: add3(GRANA[(g + 1) % 3], [0, 1.4, 0]), color: CYAN });
      this.emit({ type: 'sound', sound: 'pop' });
    });
  }

  startCalvin() {
    const tpl = template('glucose');
    this.glucoseBody = this.body(tpl.atoms.map((a) => a.p), ASSEMBLY, randomRot(this.rnd), { spin: [0, 1, 0], spinRate: 0.25, fixedR: false });
    this.co2.forEach((w, k) => {
      const ang = (k / 6) * 6.283;
      w.body.goal = add3(ASSEMBLY, [Math.cos(ang) * 6.5, -1 + (k % 2) * 2, Math.sin(ang) * 5]);
      w.body.k = 2.5; w.body.vmax = 4; w.body.brown = null;
    });
    // the carriers fly to the stroma
    this.pools.forEach((p, i) => { p.goal = add3(ASSEMBLY, [(i - 1) * 6, 4.5, 3]); p.k = 2; p.vmax = 4; });
  }

  prepareFix(k) {
    const w = this.co2[k];
    if (!w || !w.mol) return;
    const gl = this.glucoseBody;
    w.body.goal = add3(this.posOf(gl, k), scale3(norm3(sub3(this.posOf(gl, k), ASSEMBLY)), 2.2));
    w.body.k = 6; w.body.vmax = 6;
    this.glowBonds(w.mol.bonds, 0.4, GOLD);
  }

  takeH() {
    for (let g = 0; g < 3; g++) { const a = this.poolAtoms[g].shift(); if (a) return a; }
    return null;
  }

  fixCarbon(k) {
    const w = this.co2[k];
    if (!w || !w.mol) return;
    const [C, Oa, Ob] = w.mol.atoms;
    for (const bd of w.mol.bonds) this.emit({ type: 'snap', at: [(bd.a.x + bd.b.x) / 2, (bd.a.y + bd.b.y) / 2, (bd.a.z + bd.b.z) / 2], color: GOLD });
    this.drop(w.mol); w.mol = null;
    const H = [this.takeH(), this.takeH(), this.takeH(), this.takeH()];
    for (const h of H) if (h && h.mol) this.drop(h.mol);
    // glucose: carbon k, oxygen 6+k and hydrogens 12+2k, 13+2k (bonds appear when both partners are there)
    const gl = this.glucoseBody;
    const idx = [[C, k], [Oa, 6 + k], [H[0], 12 + 2 * k], [H[1], 13 + 2 * k]].filter(([a]) => a);
    for (const [a, slot] of idx) this.attach(a, gl, slot, 0.8, 0.5);
    const tpl = template('glucose');
    if (!this.glucose) {
      this.glucoseSlots = new Map();
      this.glucose = this.newMol('Glucose (forming)', [], [], { role: 'x', libId: null });
    }
    const m = this.glucose;
    for (const [a, slot] of idx) { a.mol = m; m.atoms.push(a); this.glucoseSlots.set(slot, a); a.charge = 0; }
    for (const b of tpl.bonds) {
      const x = this.glucoseSlots.get(b.i), y = this.glucoseSlots.get(b.j);
      if (!x || !y || m.bonds.some((q) => (q.a === x && q.b === y) || (q.a === y && q.b === x))) continue;
      const bd = addBond(m, x, y, b.order, b.type);
      if (bd) { bd.vis = 0; this.anims.push({ bond: bd, kind: 'vis', t0: this.T + 0.4, dur: 0.6, color: GOLD }); }
    }
    buildTopology(m);
    this.sim.markDirty();
    this.count.fixed = k + 1;
    if (k === 5) {
      m.name = 'Glucose'; m.libId = 'glucose'; m.role = 'p';
      // the atom list in template order, so the molecule matches the library entry
      m.atoms = tpl.atoms.map((_, i) => this.glucoseSlots.get(i)).filter(Boolean);
      buildTopology(m);
    }
    // the second oxygen and two more hydrogens make water
    const wt = template('h2o');
    const H2 = [H[2], H[3]].filter(Boolean);
    const wb = this.body(wt.atoms.map((a) => a.p), add3([Ob.x, Ob.y, Ob.z], [0, -1.5, 0]), randomRot(this.rnd), { brown: { sigma: 0.9, gamma: 1.4 }, region: this.stroma });
    if (H2.length === 2) wb.mol = this.tplMol('h2o', [Ob, ...H2], { role: 'p', vis: 0, visDur: 0.7, color: GREEN });
    else for (const a of [Ob, ...H2]) this.newMol(a.Z === 8 ? 'O' : 'H', [a], [], { role: 'x' }); // (only if a particle limit cut the scene short)
    [Ob, ...H2].forEach((a, i) => this.attach(a, wb, i, 0.8, 0.4));
    this.flashAtoms([C, Oa], GOLD, 1.4);
    this.emit({ type: 'form', at: this.posOf(gl, k), color: GOLD });
    this.emit({ type: 'sound', sound: 'chime' });
  }

  behave(h) {
    const T = this.T, id = this.stage.id;
    const light = Math.max(0, Math.min(2, this.options.light));
    // photons: cosmetic only (Math.random), never part of the replayed state
    if (!this.silent && (id === 'light' || id === 'split') && light > 0 && Math.random() < h * 9 * light) {
      const g = GRANA[(Math.random() * 3) | 0];
      this.emit({ type: 'photon', from: add3(SUN, [(Math.random() - 0.5) * 6, 0, (Math.random() - 0.5) * 6]), to: add3(g, [(Math.random() - 0.5) * 3, 1.2, (Math.random() - 0.5) * 3]), color: [1, 0.92, 0.45] });
      this.count.photons++;
    }
    if (id === 'store' && this.glucose) for (const a of this.glucose.atoms) { a.hl = 0.35 + 0.25 * Math.sin(T * 3); a.hlColor = GOLD; }
    this.count.o2 = this.o2.filter((o) => o.body.c[1] > 7.5).length;
  }

  updateEnv() {
    const P = this.env.params, id = this.stage.id;
    const light = Math.max(0, Math.min(2, this.options.light));
    P.light = light * (id === 'light' || id === 'split' ? 1 : 0.55);
    P.grana = GRANA; P.sun = SUN; P.shell = { c: CHLORO_C, r: CHLORO_R };
    P.absorb = (id === 'light' || id === 'split') ? light : 0.2 * light;
    P.cycle = id === 'calvin' ? 1 : id === 'store' ? 0.3 : 0;
    P.assembly = ASSEMBLY;
    this.env.labels = [
      { at: add3(GRANA[0], [0, -2.2, 0]), text: 'Thylakoids (granum)' },
      { at: [0, 7.6, 0], text: 'Chloroplast membrane' },
      { at: add3(ASSEMBLY, [0, -3.8, 0]), text: id === 'calvin' || id === 'store' ? 'Calvin cycle (stroma)' : 'Stroma' },
    ];
  }

  readouts() {
    return [
      { label: 'Light absorbed', value: `${Math.round(Math.max(0, Math.min(2, this.options.light)) * 100)}%` },
      { label: 'O₂ released', value: `${this.count.o2} / 6` },
      { label: 'CO₂ fixed into sugar', value: `${this.count.fixed} / 6` },
    ];
  }
}

// ================================================================ 2. Cellular respiration
const MITO = [5, -2.5, 0];
const CELL_R = [16, 10.5, 11];
const ETC_PTS = [[1.5, -2.5, 1.6], [4, -1.2, 1.6], [6.5, -3.6, 1.6], [8.6, -2, 1.6]];

class Respiration extends EnvDemo {
  static def = {
    id: 'respiration', title: 'Cellular respiration', short: 'Respiration', icon: '🫁', env: 'cell',
    blurb: 'Glucose is broken down step by step; oxygen becomes water and the energy is stored as ATP.',
    box: { x: 18, y: 12, z: 12 },
    equation: 'C₆H₁₂O₆ + 6 O₂ + 6 H₂O → 6 CO₂ + 12 H₂O',
    equations: ['C₆H₁₂O₆ + 6 O₂ + 6 H₂O → 6 CO₂ + 12 H₂O', 'net: C₆H₁₂O₆ + 6 O₂ → 6 CO₂ + 6 H₂O'],
    dH: -2803, dHNote: 'per mole of glucose; about a third is captured as ATP',
    about: 'Every living cell releases energy from food. Glycolysis in the cytoplasm splits glucose; the Krebs cycle in the mitochondria releases its carbon as CO₂; the electron-transport chain passes electrons to oxygen, which becomes water, and uses the energy to make ATP.',
    simplified: 'Simplified: glycolysis really makes two pyruvate ions plus NADH, the Krebs cycle has eight enzyme steps, and the hydrogen is carried by NADH and FADH₂ (shown as single H atoms). "About 30 ATP" is the modern textbook estimate.',
    camera: { dist: 40, el: 0.3, spin: 0.025 },
    controls: [
      { key: 'oxygen', label: 'Oxygen supply', min: 0, max: 1.5, step: 0.05, def: 1, fmt: (v) => `${Math.round(v * 100)}%`, hint: 'Without oxygen the electron-transport chain stops (cells then switch to fermentation, which makes far less ATP).' },
    ],
    tally: [{ label: 'Glucose + O₂ + H₂O', roles: ['r'] }, { label: 'Being processed', roles: ['x'] }, { label: 'CO₂ + H₂O', roles: ['p'] }],
    stages: [
      { id: 'enter', title: 'Glucose and oxygen enter the cell', dur: 4, dist: 44, el: 0.34,
        text: 'Glucose passes through the cell membrane via a transport protein (the ring on the left); oxygen simply diffuses in. Inside, the cytoplasm also contains water.' },
      { id: 'glycolysis', title: 'Glycolysis: glucose splits', dur: 4.5, rate: 0.7, dist: 28, el: 0.28, target: [-6, 1, 0],
        text: 'In the cytoplasm the six-carbon glucose is split into two three-carbon pieces (really two pyruvate ions). This releases a little energy: 2 ATP (gold). It needs no oxygen.' },
      { id: 'mito', title: 'Into the mitochondrion', dur: 3, dist: 34, el: 0.3, target: MITO,
        text: 'The three-carbon pieces move into a mitochondrion — the cell\'s "power station", with a folded inner membrane (the cristae).' },
      { id: 'krebs', title: 'Krebs cycle: carbon leaves as CO₂', dur: 6, rate: 0.75, dist: 26, el: 0.26, target: MITO,
        text: 'In the Krebs cycle the carbon skeleton is taken apart one carbon at a time. Each carbon leaves as CO₂, with one oxygen from the sugar and one from water. The hydrogen is collected by carrier molecules (NADH, FADH₂).' },
      { id: 'etc', title: 'Electron transport: oxygen becomes water', dur: 5, rate: 0.8, dist: 24, el: 0.24, target: MITO,
        text: 'The carriers hand their electrons (cyan) along a chain of proteins in the inner membrane. At the end, oxygen accepts the electrons and hydrogen: every O₂ becomes two H₂O. The energy released drives ATP synthase, which makes most of the ATP.' },
      { id: 'atp', title: 'Energy captured as ATP', dur: 4, dist: 36, el: 0.32,
        text: 'In total about 30 ATP per glucose. ATP is the cell\'s energy currency: muscles, nerves and growth all run on it. The CO₂ leaves the cell — you breathe it out.' },
    ],
  };

  rate() {
    const s = this.stage;
    let k = s.rate || 1;
    if (s.id === 'etc') k *= Math.max(0, Math.min(1.5, this.options.oxygen));
    return k;
  }
  blocked() {
    if (this.stage.id === 'etc' && !(this.options.oxygen > 0)) return 'No oxygen — the electron-transport chain has stopped, so no water forms and almost no ATP is made.';
    return null;
  }

  build() {
    const rnd = this.rnd;
    const cyto = ellipsoid([0, 0, 0], scale3(CELL_R, 0.86));
    this.cyto = cyto;
    this.mitoRegion = boxRegion(add3(MITO, [-3.6, -1.4, -1.2]), add3(MITO, [3.6, 1.4, 1.2]));
    this.count = { atp: 0, co2: 0, water: 0 };
    const g = this.molBody('glucose', [-17, 2, 0], { R: randomRot(rnd) });
    this.glu = g;
    g.body.spinRate = 0.4;
    this.o2 = [];
    for (let k = 0; k < 6; k++) {
      const c = [14 + rnd() * 2.5, 6 + (k % 3) * 1.6, -6 + k * 2.4];
      const o = this.molBody('o2', c, { brown: { sigma: 1, gamma: 1.3 }, region: boxRegion([-17, -11, -11], [17.5, 11, 11]) });
      if (o.body) { o.body.drift = [-2.2, -0.6, 0]; this.o2.push(o); }
    }
    this.w = [];
    for (let k = 0; k < 6; k++) {
      const c = [-4 + rnd() * 10, -5 + rnd() * 9, -5 + rnd() * 10];
      const o = this.molBody('h2o', c, { brown: { sigma: 1.1, gamma: 1.4 }, region: cyto });
      if (o.body) this.w.push(o);
    }
    this.pool = this.body(Array.from({ length: 24 }, (_, i) => [Math.cos(i * 0.785) * (1.2 + Math.floor(i / 8) * 0.6), Math.floor(i / 8) * 0.5 - 0.5, Math.sin(i * 0.785) * (1.2 + Math.floor(i / 8) * 0.6)]), add3(MITO, [-1, 2.8, -2.2]), I3(), { spin: [0, 1, 0], spinRate: 0.9 });
    this.poolAtoms = [];
    this.waterOut = [];
    const st = (id) => this.stageStart(this.stages.findIndex((s) => s.id === id));
    g.body.goal = [-6, 1, 0]; g.body.k = 1.2; g.body.vmax = 4;
    this.at(2.5, () => { for (const o of this.o2) { o.body.drift = null; o.body.region = cyto; } });
    const tG = st('glycolysis');
    this.at(tG + 0.6, () => { const m = this.glu.mol; this.glowBonds(m.bonds.filter((b) => this.isSplitBond(m, b)), 0.6, WARM); });
    this.at(tG + 1.3, () => this.glycolysis());
    const tM = st('mito');
    this.at(tM, () => {
      this.frags.forEach((f, i) => { f.body.goal = add3(MITO, [i ? 1.8 : -1.8, 0, 0]); f.body.k = 2; f.body.vmax = 3.5; f.body.brown = null; });
      this.o2.forEach((o, i) => { o.body.goal = add3(ETC_PTS[i % 4], [0, 2.2, 0.6 + (i % 2) * 1.2]); o.body.k = 1.6; o.body.vmax = 3; o.body.brown = null; o.body.region = null; });
      this.w.forEach((o, i) => { o.body.goal = add3(MITO, [-3 + i * 1.2, -2.4, -1.6]); o.body.k = 1.6; o.body.vmax = 3; o.body.brown = null; o.body.region = null; });
    });
    const tK = st('krebs');
    for (let k = 0; k < 6; k++) this.at(tK + 0.5 + k * 0.85, () => this.releaseCarbon(k));
    const tE = st('etc');
    for (let k = 0; k < 6; k++) this.at(tE + 0.5 + k * 0.7, () => this.reduceOxygen(k));
  }

  isSplitBond(m, b) {
    // glucose template: C3–C4 (indices 2–3) and the ring O5–C1 (10–0); the ring O stays with C5 (index 4)
    const i = m.atoms.indexOf(b.a), j = m.atoms.indexOf(b.b);
    return (i === 2 && j === 3) || (i === 3 && j === 2) || (i === 10 && j === 0) || (i === 0 && j === 10);
  }

  glycolysis() {
    const m = this.glu.mol;
    if (!m) return;
    this.gluAtoms = m.atoms.slice(); // template order
    const A = new Set([0, 1, 2, 6, 7, 8, 12, 13, 14, 19, 20, 21]);
    const keep = m.bonds.filter((b) => !this.isSplitBond(m, b));
    const atomsA = this.gluAtoms.filter((_, i) => A.has(i)), atomsB = this.gluAtoms.filter((_, i) => !A.has(i));
    for (const b of m.bonds.filter((x) => this.isSplitBond(m, x))) this.emit({ type: 'snap', at: [(b.a.x + b.b.x) / 2, (b.a.y + b.b.y) / 2, (b.a.z + b.b.z) / 2], color: WARM });
    this.drop(m); this.glu.mol = null;
    const sa = new Set(atomsA);
    const mk = (atoms, name) => {
      const set = new Set(atoms);
      const mol = this.newMol(name, atoms, keep.filter((b) => set.has(b.a) && set.has(b.b)).map((b) => [b.a, b.b, b.order, b.type]), { role: 'x' });
      const c = atoms.reduce((s, a) => add3(s, [a.x, a.y, a.z]), [0, 0, 0]).map((v) => v / atoms.length);
      const body = this.body(atoms.map((a) => sub3([a.x, a.y, a.z], c)), c, I3(), { brown: null });
      atoms.forEach((a, i) => this.attach(a, body, i));
      const away = sa.has(atoms[0]) ? -1 : 1;
      body.goal = add3(c, [away * 2.2, 0.8, away * 0.6]); body.k = 3; body.vmax = 3;
      body.spinRate = 0.5;
      return { mol, body };
    };
    this.frags = [mk(atomsA, '3-carbon fragment (≈ pyruvate)'), mk(atomsB, '3-carbon fragment (≈ pyruvate)')];
    this.count.atp += 2;
    this.emit({ type: 'atp', at: this.frags[0].body.c, count: 2, color: GOLD });
    this.emit({ type: 'sound', sound: 'pop' });
  }

  releaseCarbon(k) {
    const G = this.gluAtoms;
    if (!G) return;
    const C = G[k], Og = G[6 + k];
    const water = this.w[k];
    if (!water || !water.mol) return;
    const Ow = water.mol.atoms[0];
    const Hw = water.mol.atoms.slice(1);
    // hydrogens on this carbon and its oxygen go to the carriers
    const frag = this.frags.find((f) => f.mol && f.mol.atoms.includes(C));
    if (!frag) return;
    const fm = frag.mol;
    const Hc = fm.bonds.filter((b) => (b.a === C && b.b.Z === 1) || (b.b === C && b.a.Z === 1) || (b.a === Og && b.b.Z === 1) || (b.b === Og && b.a.Z === 1)).map((b) => (b.a.Z === 1 ? b.a : b.b));
    const leaving = new Set([C, Og, ...Hc]);
    for (const b of fm.bonds) if (leaving.has(b.a) !== leaving.has(b.b) || (leaving.has(b.a) && leaving.has(b.b))) this.emit({ type: 'snap', at: [(b.a.x + b.b.x) / 2, (b.a.y + b.b.y) / 2, (b.a.z + b.b.z) / 2], color: WARM });
    // the rest of the fragment stays together
    const rest = fm.atoms.filter((a) => !leaving.has(a));
    const keepB = fm.bonds.filter((b) => !leaving.has(b.a) && !leaving.has(b.b));
    this.drop(fm);
    frag.mol = rest.length ? this.newMol(fm.name, rest, keepB.map((b) => [b.a, b.b, b.order, b.type]), { role: 'x' }) : null;
    this.drop(water.mol); water.mol = null;
    // CO₂: carbon + its own oxygen + the oxygen of a water molecule
    const tpl = template('co2');
    const cb = this.body(tpl.atoms.map((a) => a.p), [C.x, C.y + 0.8, C.z], randomRot(this.rnd), { brown: null });
    const co2 = this.tplMol('co2', [C, Og, Ow], { role: 'p', vis: 0, visDur: 0.6, color: GREEN });
    [C, Og, Ow].forEach((a, i) => this.attach(a, cb, i, 0.7, 0.5));
    cb.goal = [-14 + k * 1.2, 7.5 - (k % 2) * 1.5, -8 + k * 3]; cb.k = 0.9; cb.vmax = 3.2;
    cb.mol = co2;
    for (const hAtom of [...Hc, ...Hw]) {
      const m = this.newMol('H (carried as NADH)', [hAtom], [], { role: 'x' });
      m.carrier = true;
      this.attach(hAtom, this.pool, this.poolAtoms.length % 24, 0.8, 0.6);
      this.poolAtoms.push(hAtom);
    }
    this.flashAtoms([C, Og, Ow], GREEN, 1.3);
    this.count.co2 = k + 1;
    if (k % 3 === 2) { this.count.atp += 1; this.emit({ type: 'atp', at: [C.x, C.y, C.z], count: 1, color: GOLD }); }
    this.emit({ type: 'form', at: [C.x, C.y, C.z], color: GREEN });
  }

  reduceOxygen(k) {
    const o = this.o2[k];
    if (!o || !o.mol || this.poolAtoms.length < 4) return;
    const [O1, O2] = o.mol.atoms;
    this.emit({ type: 'snap', at: [(O1.x + O2.x) / 2, (O1.y + O2.y) / 2, (O1.z + O2.z) / 2], color: CYAN });
    this.drop(o.mol); o.mol = null;
    const H = this.poolAtoms.splice(0, 4);
    for (const hAtom of H) this.drop(hAtom.mol);
    const wt = template('h2o');
    [[O1, H[0], H[1]], [O2, H[2], H[3]]].forEach((atoms, i) => {
      const b = this.body(wt.atoms.map((a) => a.p), [atoms[0].x, atoms[0].y - 0.5, atoms[0].z + (i ? 0.8 : -0.8)], randomRot(this.rnd), { brown: null });
      const w = this.tplMol('h2o', atoms, { role: 'p', vis: 0, visDur: 0.6, color: CYAN });
      atoms.forEach((a, j) => this.attach(a, b, j, 0.7, 0.5));
      b.goal = add3(MITO, [-9 + this.rnd() * 6, -5 + this.rnd() * 3, -6 + this.rnd() * 12]); b.k = 0.8; b.vmax = 2.6;
      b.mol = w;
      this.waterOut.push(b);
    });
    this.count.water += 2;
    // the chain from carriers to oxygen (cosmetic), and the ATP made
    for (let i = 0; i < 3; i++) this.emit({ type: 'electron', from: add3(ETC_PTS[i], [0, 0, 0]), to: add3(ETC_PTS[i + 1], [0, 0, 0]), color: CYAN, delay: i * 0.15 });
    // about 30 ATP per glucose in total (modern textbook estimate); most come from this stage
    const before = this.count.atp;
    this.count.atp = k === 5 ? 30 : Math.min(30, before + 4);
    this.emit({ type: 'atp', at: add3(MITO, [2.5, -1, 1.5]), count: Math.max(1, this.count.atp - before), color: GOLD });
    this.flashAtoms([O1, O2, ...H], CYAN, 1.3);
    this.emit({ type: 'sound', sound: 'chime' });
  }

  behave() {
    if (this.glu.mol && this.stage.id === 'enter') for (const a of this.glu.mol.atoms) { a.hl = 0.3; a.hlColor = GOLD; }
    if (this.glu.mol && this.stage.id !== 'enter') for (const a of this.glu.mol.atoms) a.hl = 0;
  }

  updateEnv() {
    const P = this.env.params, id = this.stage.id;
    P.mito = MITO; P.cell = CELL_R;
    P.etc = id === 'etc' ? Math.max(0, Math.min(1.5, this.options.oxygen)) : id === 'atp' ? 0.3 : 0.08;
    P.transporter = [-15.2, 2, 0];
    P.krebs = id === 'krebs' ? 1 : 0;
    this.env.labels = [
      { at: add3(MITO, [0, 3.6, 0]), text: 'Mitochondrion' },
      { at: [-13, -6, 0], text: 'Cytoplasm' },
      { at: [-15.2, 4.6, 0], text: 'Glucose transporter' },
    ];
  }

  readouts() {
    return [
      { label: 'ATP made (approx.)', value: `${this.count.atp}` },
      { label: 'CO₂ released', value: `${this.count.co2} / 6` },
      { label: 'Water formed', value: `${this.count.water} / 12` },
    ];
  }
}

// ================================================================ shared beaker set-up
const BEAKER = { R: 10, bottom: -10 };

/** Illustrative universal-indicator colour for a pH value. */
export function indicatorColor(pH, kind = 'universal') {
  if (kind === 'phenolphthalein') return pH < 8.2 ? [0.82, 0.9, 1] : lerp3([1, 0.55, 0.85], [0.95, 0.2, 0.7], clamp01((pH - 8.2) / 3));
  const stops = [[1, [0.95, 0.15, 0.15]], [3, [1, 0.5, 0.15]], [5, [1, 0.85, 0.2]], [7, [0.3, 0.85, 0.3]], [9, [0.2, 0.55, 0.95]], [11, [0.35, 0.3, 0.85]], [13, [0.55, 0.2, 0.75]]];
  if (pH <= stops[0][0]) return stops[0][1];
  for (let i = 0; i < stops.length - 1; i++) {
    const [a, ca] = stops[i], [b, cb] = stops[i + 1];
    if (pH <= b) return lerp3(ca, cb, (pH - a) / (b - a));
  }
  return stops[stops.length - 1][1];
}

// ================================================================ 3. Neutralisation
class Neutralisation extends EnvDemo {
  static def = {
    id: 'neutralisation', title: 'Neutralisation: acid + base', short: 'Neutralisation', icon: '🧪', env: 'beaker',
    blurb: 'Drops of base meet the acid: H₃O⁺ + OH⁻ → 2 H₂O, and the indicator changes colour.',
    box: { x: 13, y: 12, z: 13 },
    equation: 'H₃O⁺ + OH⁻ → 2 H₂O',
    equations: ['HCl(aq) + NaOH(aq) → NaCl(aq) + H₂O(l)', 'ionic: H₃O⁺ + OH⁻ → 2 H₂O', 'Na⁺ and Cl⁻ are spectator ions'],
    dH: -57, dHNote: 'per mole of water formed (strong acid + strong base)',
    about: 'An acid in water gives hydronium ions (H₃O⁺); a base gives hydroxide ions (OH⁻). When they meet, a proton jumps from H₃O⁺ to OH⁻ and two water molecules form. The sodium and chloride ions take no part: they stay dissolved as salt.',
    simplified: 'Simplified: real solutions contain about 10²² ions per drop, and the protons hop between water molecules extremely fast (the Grotthuss mechanism). The pH and colour follow the ion counts on a compressed, illustrative scale; most solvent water molecules are left out.',
    camera: { dist: 40, el: 0.3, spin: 0.03, target: [0, -2, 0] },
    controls: [
      { key: 'auto', label: 'Add base automatically', type: 'toggle', def: true, hint: 'Off: add drops yourself with the button.' },
      { key: 'indicator', label: 'Indicator', type: 'select', def: 'universal', options: [['universal', 'Universal indicator'], ['phenolphthalein', 'Phenolphthalein']] },
    ],
    actions: [{ key: 'drop', label: '💧 Add a drop of NaOH' }],
    tally: [{ label: 'H₃O⁺ / OH⁻ ions', roles: ['r'] }, { label: 'Na⁺ / Cl⁻ (spectators)', roles: ['s'] }, { label: 'Water', roles: ['p', 'w'] }],
    stages: [
      { id: 'acid', title: 'An acid solution', dur: 3, dist: 38, el: 0.34, target: [0, -3, 0],
        text: 'Hydrochloric acid: in water, HCl gives H₃O⁺ (hydronium) and Cl⁻ ions. Many H₃O⁺ ions mean a low pH — the indicator shows red.' },
      { id: 'base', title: 'Adding the base, drop by drop', dur: 10, dist: 34, el: 0.3, target: [0, -3, 0],
        text: 'Each drop of sodium hydroxide adds Na⁺ and OH⁻ ions. Opposite charges attract: when an OH⁻ meets an H₃O⁺, a proton (H⁺) jumps across and two water molecules form. Watch the pH rise as H₃O⁺ is used up.' },
      { id: 'neutral', title: 'Neutral: a salt solution', dur: 4, dist: 36, el: 0.34, target: [0, -3, 0],
        text: 'Every H₃O⁺ has reacted: pH 7, the indicator is green. What remains is water with dissolved Na⁺ and Cl⁻ — a solution of sodium chloride (table salt). The spectator ions never changed.' },
      { id: 'excess', title: 'Too much base', dur: 5, dist: 36, el: 0.34, target: [0, -3, 0],
        text: 'Two more drops: now there is nothing left for OH⁻ to react with, so OH⁻ ions build up and the pH jumps high — the indicator turns blue/purple. Near the end point a single drop changes the pH a lot.' },
    ],
  };

  build() {
    const rnd = this.rnd;
    this.level = 3;
    const liquid = cylinder(BEAKER.R - 1, BEAKER.bottom + 0.8, () => this.level - 0.8);
    this.liquid = liquid;
    const rand = () => { const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 8; return [Math.cos(a) * r, BEAKER.bottom + 1.5 + rnd() * (this.level - BEAKER.bottom - 3), Math.sin(a) * r]; };
    this.h3o = []; this.oh = []; this.spect = [];
    for (let i = 0; i < 8; i++) {
      const a = this.molBody('h3o', rand(), { brown: { sigma: 1.6, gamma: 1.2 }, region: liquid, role: 'r' });
      if (a.body) this.h3o.push(a);
      const c = this.molBody('cl-ion', rand(), { brown: { sigma: 1.4, gamma: 1.2 }, region: liquid, role: 's' });
      if (c.body) this.spect.push(c);
    }
    for (let i = 0; i < 12; i++) this.molBody('h2o', rand(), { brown: { sigma: 1.4, gamma: 1.2 }, region: liquid, role: 'w', name: 'Water (solvent)' });
    this.count = { drops: 0, formed: 0 };
    this.pending = [];
    if (this.options.auto) {
      const tB = this.stageStart(1), tX = this.stageStart(3);
      for (let i = 0; i < 8; i++) this.at(tB + 0.6 + i * 1.05, () => this.drop1());
      for (let i = 0; i < 2; i++) this.at(tX + 0.4 + i * 0.9, () => this.drop1());
    }
  }
  applyInput(inp) { if (inp.type === 'drop') this.drop1(); }
  action(key) { if (key === 'drop') this.input({ type: 'drop' }); }

  drop1() {
    const rnd = this.rnd;
    const x = (rnd() - 0.5) * 1.5, z = (rnd() - 0.5) * 1.5;
    const na = this.molBody('na-ion', [x - 0.8, this.level + 5.5, z], { role: 's' });
    const oh = this.molBody('oh', [x + 0.8, this.level + 5.5, z], { role: 'r' });
    if (!na.body || !oh.body) return;
    for (const w of [na, oh]) { w.body.goal = [w.body.c[0] * 3, this.level - 2.5, w.body.c[2] * 3 + (rnd() - 0.5) * 4]; w.body.k = 4; w.body.vmax = 9; }
    this.at(this.T + 0.9, () => { for (const w of [na, oh]) { w.body.goal = null; w.body.brown = { sigma: 1.6, gamma: 1.2 }; w.body.region = this.liquid; } });
    this.spect.push(na); this.oh.push(oh);
    this.count.drops++;
    this.emit({ type: 'drop', from: [x, this.level + 7.5, z], to: [x, this.level, z], color: [0.75, 0.85, 1] });
  }

  behave(h) {
    // opposite charges attract (illustrative): every free OH⁻ heads for the nearest free H₃O⁺
    for (const oh of this.oh) {
      if (!oh.mol || oh.busy || oh.body.goal) continue;
      let best = null, bd = Infinity;
      for (const a of this.h3o) { if (!a.mol || a.busy) continue; const d = len3(sub3(a.body.c, oh.body.c)); if (d < bd) { bd = d; best = a; } }
      if (!best) { oh.body.drift = null; continue; }
      const dir = norm3(sub3(best.body.c, oh.body.c));
      oh.body.drift = scale3(dir, 5);
      best.body.drift = scale3(dir, -2.5);
      if (bd < 2.6) this.transfer(best, oh);
    }
    for (const a of this.h3o) if (a.mol && !this.oh.some((o) => o.mol && !o.busy)) a.body.drift = null;
    // highlights: the reacting ions glow softly
    for (const a of this.h3o) if (a.mol) for (const at of a.mol.atoms) { at.hl = 0.22; at.hlColor = [1, 0.45, 0.4]; }
    for (const o of this.oh) if (o.mol) for (const at of o.mol.atoms) { at.hl = 0.22; at.hlColor = [0.5, 0.65, 1]; }
    // fewer ions in a bigger volume as drops are added (level rises a little)
    this.level = 3 + this.count.drops * 0.12;
  }

  transfer(acid, base) {
    acid.busy = true; base.busy = true;
    base.body.drift = null; acid.body.drift = null;
    const Oa = acid.mol.atoms[0];
    const Ob = base.mol.atoms[0];
    // the hydrogen of H₃O⁺ closest to the hydroxide oxygen jumps
    const Hs = acid.mol.atoms.slice(1);
    Hs.sort((p, q) => len3(sub3([p.x, p.y, p.z], [Ob.x, Ob.y, Ob.z])) - len3(sub3([q.x, q.y, q.z], [Ob.x, Ob.y, Ob.z])));
    const jump = Hs[0];
    const bond = acid.mol.bonds.find((b) => b.a === jump || b.b === jump);
    if (bond) this.glowBonds([bond], 0.35, [1, 1, 0.6]);
    this.at(this.T + 0.35, () => {
      if (!acid.mol || !base.mol) return;
      this.emit({ type: 'snap', at: [jump.x, jump.y, jump.z], color: [1, 1, 0.6] });
      const Hb = base.mol.atoms[1];
      this.drop(acid.mol); this.drop(base.mol);
      acid.mol = null; base.mol = null;
      const wt = template('h2o');
      const mk = (atoms, near) => {
        const b = this.body(wt.atoms.map((a) => a.p), near, randomRot(this.rnd), { brown: { sigma: 1.4, gamma: 1.2 }, region: this.liquid });
        this.tplMol('h2o', atoms, { role: 'p', vis: 0, visDur: 0.5, color: [0.6, 1, 0.7] });
        atoms.forEach((a, j) => this.attach(a, b, j, 0.45, 0.25));
        const away = norm3(sub3(near, add3([Oa.x, Oa.y, Oa.z], [Ob.x, Ob.y, Ob.z]).map((v) => v / 2)));
        b.v = scale3(away, 2.5);
      };
      mk([Oa, Hs[1], Hs[2]], [Oa.x, Oa.y, Oa.z]);
      mk([Ob, Hb, jump], [Ob.x, Ob.y, Ob.z]);
      this.flashAtoms([Oa, Ob, jump, Hb, Hs[1], Hs[2]], [0.6, 1, 0.7], 1);
      this.count.formed += 2;
      this.emit({ type: 'form', at: [Ob.x, Ob.y, Ob.z], color: [0.6, 1, 0.7] });
      this.emit({ type: 'sound', sound: 'pop' });
    });
  }

  pH() {
    const nH = this.h3o.filter((a) => a.mol).length, nOH = this.oh.filter((o) => o.mol).length;
    // illustrative scale: 8 H₃O⁺ in the beaker ≙ 0.1 mol/L (pH 1)
    if (nH > nOH) return -Math.log10(0.1 * (nH - nOH) / 8);
    if (nOH > nH) return 14 + Math.log10(0.1 * (nOH - nH) / 8);
    return 7;
  }

  updateEnv() {
    const P = this.env.params;
    const pH = this.pH();
    P.level = this.level; P.R = BEAKER.R; P.bottom = BEAKER.bottom;
    P.color = indicatorColor(pH, this.options.indicator);
    P.opacity = 0.2;
    P.burette = 1;
    P.pH = pH;
    this.env.labels = [{ at: [0, this.level + 8.5, 0], text: 'Burette: NaOH solution' }, { at: [BEAKER.R + 0.5, BEAKER.bottom + 1, 0], text: `pH ≈ ${pH.toFixed(1)}` }];
  }

  readouts() {
    const pH = this.pH();
    return [
      { label: 'pH (illustrative)', value: pH.toFixed(1), color: indicatorColor(pH, this.options.indicator) },
      { label: 'Drops of NaOH added', value: `${this.count.drops}` },
      { label: 'H₃O⁺ left · OH⁻ free', value: `${this.h3o.filter((a) => a.mol).length} · ${this.oh.filter((o) => o.mol).length}` },
      { label: 'Water molecules formed', value: `${this.count.formed}` },
    ];
  }
}

// ================================================================ rock-salt lattice helpers
const NACL_D = 2.82; // Na–Cl distance in the crystal, Å
const AGCL_D = 2.77;
function latticeKey(i, j, k) { return `${i},${j},${k}`; }
function neighborsOf([i, j, k]) { return [[i + 1, j, k], [i - 1, j, k], [i, j + 1, k], [i, j - 1, k], [i, j, k + 1], [i, j, k - 1]]; }

// ================================================================ 4. Dissolution
class Dissolution extends EnvDemo {
  static def = {
    id: 'dissolution', title: 'Dissolving salt in water', short: 'Dissolution', icon: '🧂', env: 'beaker',
    blurb: 'Water molecules pull ions off a salt crystal one by one and surround them.',
    box: { x: 13, y: 12, z: 13 },
    equation: 'NaCl(s) → Na⁺(aq) + Cl⁻(aq)',
    equations: ['NaCl(s) → Na⁺(aq) + Cl⁻(aq)'],
    dH: 3.9, dHNote: 'per mole: the lattice and hydration energies almost cancel',
    about: 'Salt is an ionic lattice. Water molecules are polar: their oxygen side is slightly negative and their hydrogen side slightly positive. They turn their oxygen towards Na⁺ and their hydrogens towards Cl⁻, and pull ions off the corners and edges of the crystal, where each ion has the fewest neighbours holding it.',
    simplified: 'Simplified: only a few water molecules are drawn (a real crystal is surrounded by countless more), and each dissolved ion keeps a small hydration shell of three waters for a while. Dissolving is a physical change — no covalent bonds break.',
    camera: { dist: 36, el: 0.34, spin: 0.03, target: [0, -5, 0] },
    controls: [
      { key: 'temp', label: 'Water temperature', min: 5, max: 90, step: 1, def: 25, fmt: (v) => `${v.toFixed(0)} °C`, hint: 'Warmer water dissolves the crystal faster (faster molecules). NaCl\'s solubility itself hardly changes with temperature.' },
      { key: 'stir', label: 'Stirring', type: 'toggle', def: false, hint: 'Stirring carries dissolved ions away, so fresh water reaches the crystal.' },
    ],
    tally: [{ label: 'In the crystal', roles: ['c'] }, { label: 'Dissolved ions', roles: ['d'] }, { label: 'Water', roles: ['w'] }],
    stages: [
      { id: 'crystal', title: 'A salt crystal in water', dur: 3, dist: 30, el: 0.32, target: [0, -7, 0],
        text: 'A small crystal of sodium chloride: Na⁺ (purple) and Cl⁻ (green) ions in a cube-shaped lattice. Each ion is held by its oppositely charged neighbours (gold lines).' },
      { id: 'attack', title: 'Water surrounds the edge ions', dur: 5, dist: 24, el: 0.28, target: [0, -7, 0],
        text: 'Water molecules turn towards the crystal: oxygen (red, slightly negative) towards Na⁺, hydrogen (white, slightly positive) towards Cl⁻. Ions on corners and edges have the fewest neighbours, so they are pulled off first.' },
      { id: 'dissolve', title: 'Ions break away (hydration)', dur: 12, dist: 30, el: 0.3, target: [0, -5, 0],
        text: 'An ion leaves the lattice wrapped in a shell of water molecules — it is now hydrated, written Na⁺(aq) or Cl⁻(aq). The attraction to the water almost exactly makes up for the lattice it left behind.' },
      { id: 'solution', title: 'Dissolved: a salt solution', dur: 5, dist: 36, el: 0.34, target: [0, -3, 0],
        text: 'The ions spread evenly through the water. The solution looks completely clear: the ions are far too small to see. Evaporating the water would bring the crystal back.' },
    ],
  };

  rate() { return (this.stage.rate || 1); }
  speed() { const t = this.options.temp; return (0.55 + t / 55) * (this.options.stir ? 1.5 : 1); }

  build() {
    const rnd = this.rnd;
    this.level = 6;
    const liquid = cylinder(BEAKER.R - 1, BEAKER.bottom + 0.8, () => this.level - 0.8);
    this.liquid = liquid;
    this.sites = new Map();
    this.ions = [];
    const base = [0, BEAKER.bottom + 1.6, 0];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) for (let k = 0; k < 3; k++) {
      const cation = (i + j + k) % 2 === 0;
      const c = add3(base, [(i - 1) * NACL_D, j * NACL_D, (k - 1) * NACL_D]);
      const ion = this.molBody(cation ? 'na-ion' : 'cl-ion', c, { R: I3(), role: 'c' });
      if (!ion.body) continue;
      ion.body.spinRate = 0;
      ion.site = [i, j, k]; ion.cation = cation; ion.inCrystal = true;
      this.sites.set(latticeKey(i, j, k), ion);
      this.ions.push(ion);
    }
    this.waters = [];
    for (let n = 0; n < 30; n++) {
      const a = rnd() * 6.283, r = 3 + Math.sqrt(rnd()) * 5.5;
      const c = [Math.cos(a) * r, BEAKER.bottom + 2 + rnd() * (this.level - BEAKER.bottom - 3), Math.sin(a) * r];
      const w = this.molBody('h2o', c, { brown: { sigma: 1.5, gamma: 1.2 }, region: liquid, role: 'w' });
      if (w.body) this.waters.push(w);
    }
    this.count = { dissolved: 0 };
    this.nextT = this.stageStart(1) + 1;
  }

  neighbourCount(ion) { return neighborsOf(ion.site).filter((s) => { const o = this.sites.get(latticeKey(...s)); return o && o.inCrystal; }).length; }

  behave() {
    const T = this.T;
    if (T >= this.nextT && this.stage.id !== 'crystal') {
      this.nextT = T + 0.95 / this.speed();
      const cands = this.ions.filter((i) => i.inCrystal && !i.leaving);
      if (cands.length) {
        cands.sort((p, q) => this.neighbourCount(p) - this.neighbourCount(q) || q.body.c[1] - p.body.c[1] || p.mol.id - q.mol.id);
        this.loosen(cands[0]);
      }
    }
    // stirring: a slow swirl
    for (const b of this.bodies) {
      if (!b.brown || b.follow) continue;
      if (this.options.stir) { const r = Math.hypot(b.c[0], b.c[2]) || 1; b.drift = [-b.c[2] / r * 2.2, 0, b.c[0] / r * 2.2]; } else b.drift = null;
    }
    // links between neighbouring ions still in the crystal
    const links = [];
    for (const ion of this.ions) {
      if (!ion.inCrystal) continue;
      for (const s of neighborsOf(ion.site)) {
        const o = this.sites.get(latticeKey(...s));
        if (o && o.inCrystal && o.mol.id > ion.mol.id) links.push({ a: ion.mol.atoms[0], b: o.mol.atoms[0], color: GOLD, glow: ion.leaving || o.leaving ? 1 : 0.35 });
      }
    }
    this.env.links = links;
  }

  loosen(ion) {
    ion.leaving = true;
    const out = norm3(add3(sub3(ion.body.c, [0, BEAKER.bottom + 2.4, 0]), [0, 0.6, 0]));
    // the three nearest free waters form the hydration shell
    const free = this.waters.filter((w) => !w.shell && w.body.brown);
    free.sort((p, q) => len3(sub3(p.body.c, ion.body.c)) - len3(sub3(q.body.c, ion.body.c)));
    const shell = free.slice(0, 3);
    const dirs = [out, norm3(add3(out, [0.9, 0.6, 0])), norm3(add3(out, [-0.6, 0.5, 0.9]))];
    shell.forEach((w, i) => {
      w.shell = ion;
      const d = dirs[i];
      const dist = ion.cation ? 2.55 : 3.0;
      w.body.brown = null;
      w.body.follow = { body: ion.body, offset: scale3(d, dist), R: waterFacing(d, ion.cation, i * 2) };
    });
    ion.shell = shell;
    this.flashAtoms(ion.mol.atoms, ion.cation ? [0.8, 0.6, 1] : GREEN, 1.6);
    this.at(this.T + 0.7 / this.speed(), () => {
      ion.inCrystal = false;
      ion.mol.role = 'd';
      for (const s of neighborsOf(ion.site)) {
        const o = this.sites.get(latticeKey(...s));
        if (o && o.inCrystal) this.emit({ type: 'snap', at: scale3(add3(ion.body.c, o.body.c), 0.5), color: GOLD });
      }
      ion.body.goal = add3(ion.body.c, scale3(out, 4.5));
      ion.body.k = 2.5; ion.body.vmax = 3;
      this.count.dissolved++;
      this.emit({ type: 'sound', sound: 'pop' });
      this.at(this.T + 1.6, () => { ion.body.goal = null; ion.body.brown = { sigma: 1.2, gamma: 1.2 }; ion.body.region = this.liquid; });
      this.at(this.T + 7, () => { for (const w of ion.shell || []) { w.shell = null; w.body.follow = null; w.body.brown = { sigma: 1.5, gamma: 1.2 }; } ion.shell = null; });
    });
  }

  updateEnv() {
    const P = this.env.params;
    P.level = this.level; P.R = BEAKER.R; P.bottom = BEAKER.bottom;
    P.color = [0.55, 0.78, 1]; P.opacity = 0.14;
    P.stir = this.options.stir ? 1 : 0;
    P.heat = clamp01((this.options.temp - 25) / 65);
    this.env.labels = [{ at: [0, BEAKER.bottom - 0.8, 0], text: 'NaCl crystal' }];
  }

  readouts() {
    return [
      { label: 'Ions dissolved', value: `${this.count.dissolved} / ${this.ions.length}` },
      { label: 'Water temperature', value: `${this.options.temp.toFixed(0)} °C` },
      { label: 'Dissolving speed (illustrative)', value: `${this.speed().toFixed(2)}×` },
    ];
  }
}

// ================================================================ 5. Precipitation
class Precipitation extends EnvDemo {
  static def = {
    id: 'precipitation', title: 'Precipitation: silver chloride', short: 'Precipitation', icon: '🌫', env: 'beaker',
    blurb: 'Two clear solutions mix and Ag⁺ + Cl⁻ come together as a cloudy white solid.',
    box: { x: 13, y: 12, z: 13 },
    equation: 'Ag⁺(aq) + Cl⁻(aq) → AgCl(s)',
    equations: ['AgNO₃(aq) + NaCl(aq) → AgCl(s) + NaNO₃(aq)', 'ionic: Ag⁺(aq) + Cl⁻(aq) → AgCl(s)', 'Na⁺ and NO₃⁻ are spectator ions'],
    dH: -65.5, dHNote: 'per mole of AgCl precipitated',
    about: 'Silver nitrate and sodium chloride both dissolve well in water. Mixed together, silver ions and chloride ions meet — and silver chloride hardly dissolves at all, so it comes out of solution as tiny solid particles: a precipitate. The liquid turns milky white.',
    simplified: 'Simplified: a real precipitate forms trillions of tiny crystals at once; here a handful of ions builds one small cluster. Solvent water molecules are mostly left out.',
    camera: { dist: 38, el: 0.3, spin: 0.03, target: [0, -3, 0] },
    controls: [
      { key: 'pairs', label: 'Concentration', min: 3, max: 6, step: 1, def: 6, fmt: (v) => `${v} ion pairs each`, hint: 'Rebuilds the demonstration with more or fewer ions.', rebuild: true },
      { key: 'stir', label: 'Stir while mixing', type: 'toggle', def: true },
    ],
    tally: [{ label: 'Ag⁺ / Cl⁻ in solution', roles: ['r'] }, { label: 'Spectator ions', roles: ['s'] }, { label: 'AgCl solid', roles: ['p'] }],
    stages: [
      { id: 'two', title: 'Two clear solutions', dur: 3, dist: 38, el: 0.32, target: [0, -3, 0],
        text: 'Left: silver nitrate solution (Ag⁺ and NO₃⁻ ions). Right: sodium chloride solution (Na⁺ and Cl⁻). Both are clear and colourless — every ion is surrounded by water.' },
      { id: 'mix', title: 'Pouring them together', dur: 4, dist: 36, el: 0.3, target: [0, -3, 0],
        text: 'The divider is removed and the solutions mix. For a moment the four kinds of ions move about freely.' },
      { id: 'pair', title: 'Ag⁺ meets Cl⁻', dur: 5, dist: 30, el: 0.28, target: [0, -3, 0],
        text: 'When a silver ion meets a chloride ion they stick together: silver chloride is insoluble, so water cannot pull them apart again. Na⁺ and NO₃⁻ do not react — they are spectator ions.' },
      { id: 'grow', title: 'A solid forms', dur: 6, dist: 26, el: 0.26, target: [0, -2, 0],
        text: 'The ion pairs gather into a tiny crystal of silver chloride (the same rock-salt pattern as table salt). Billions of such particles scatter light, so the liquid turns cloudy white.' },
      { id: 'settle', title: 'The precipitate settles', dur: 6, dist: 34, el: 0.3, target: [0, -6, 0],
        text: 'The solid is denser than water, so it slowly sinks to the bottom and the liquid above clears. Filtering would separate it; the sodium nitrate stays dissolved.' },
    ],
  };

  build() {
    const rnd = this.rnd;
    const n = Math.round(this.options.pairs);
    this.level = 4;
    this.divider = true;
    const left = cylinder(BEAKER.R - 1, BEAKER.bottom + 0.8, () => this.level - 0.8);
    const sideRegion = (side) => (b) => { left(b); if (this.divider) { if (side < 0 && b.c[0] > -0.7) { b.c[0] = -0.7; b.v[0] = -Math.abs(b.v[0]); } if (side > 0 && b.c[0] < 0.7) { b.c[0] = 0.7; b.v[0] = Math.abs(b.v[0]); } } };
    this.liquid = left;
    const rand = (side) => { const r = Math.sqrt(rnd()) * 7.5, a = (rnd() - 0.5) * Math.PI * 0.9; return [side * (1.5 + Math.abs(Math.cos(a)) * r * 0.9), BEAKER.bottom + 1.5 + rnd() * (this.level - BEAKER.bottom - 3), Math.sin(a) * r]; };
    this.ag = []; this.cl = []; this.sp = [];
    for (let i = 0; i < n; i++) {
      const a = this.molBody('ag-ion', rand(-1), { brown: { sigma: 1.6, gamma: 1.2 }, region: sideRegion(-1), role: 'r' });
      const no3 = this.molBody('no3', rand(-1), { brown: { sigma: 1.5, gamma: 1.2 }, region: sideRegion(-1), role: 's' });
      const na = this.molBody('na-ion', rand(1), { brown: { sigma: 1.6, gamma: 1.2 }, region: sideRegion(1), role: 's' });
      const cl = this.molBody('cl-ion', rand(1), { brown: { sigma: 1.6, gamma: 1.2 }, region: sideRegion(1), role: 'r' });
      if (a.body) this.ag.push(a);
      if (cl.body) this.cl.push(cl);
      for (const s of [no3, na]) if (s.body) this.sp.push(s);
    }
    for (let i = 0; i < 10; i++) this.molBody('h2o', rand(i % 2 ? 1 : -1), { brown: { sigma: 1.4, gamma: 1.2 }, region: left, role: 'w', name: 'Water (solvent)' });
    this.pairs = [];
    this.count = { units: 0 };
    // cluster sites: a 3 × 2 × 2 rock-salt block (Ag on even sites)
    this.clusterSites = [];
    for (let j = 0; j < 2; j++) for (let k = 0; k < 2; k++) for (let i = 0; i < 3; i++) this.clusterSites.push([i, j, k]);
    this.clusterSites.sort((p, q) => (p[1] - q[1]) || (Math.abs(p[0] - 1) - Math.abs(q[0] - 1)));
    const st = (id) => this.stageStart(this.stages.findIndex((s) => s.id === id));
    this.at(st('mix'), () => { this.divider = false; });
    this.at(st('grow'), () => this.startCluster());
    this.at(st('settle') + 0.3, () => { if (this.cluster) { this.cluster.goal = [0, BEAKER.bottom + 2.2, 0]; this.cluster.k = 0.6; this.cluster.vmax = 1.8; } });
  }

  behave() {
    const id = this.stage.id;
    const mixing = id !== 'two';
    if (mixing && this.options.stir && (id === 'mix' || id === 'pair')) {
      for (const b of this.bodies) if (b.brown) { const r = Math.hypot(b.c[0], b.c[2]) || 1; b.drift = [-b.c[2] / r * 2.4, 0, b.c[0] / r * 2.4]; }
    } else for (const b of this.bodies) if (b.brown) b.drift = null;
    if (id === 'pair' || id === 'grow') {
      for (const a of this.ag) {
        if (!a.mol || a.paired) continue;
        let best = null, bd = Infinity;
        for (const c of this.cl) { if (!c.mol || c.paired) continue; const d = len3(sub3(c.body.c, a.body.c)); if (d < bd) { bd = d; best = c; } }
        if (!best) continue;
        const dir = norm3(sub3(best.body.c, a.body.c));
        a.body.drift = scale3(dir, 3.2); best.body.drift = scale3(dir, -3.2);
        if (bd < 3.1) this.pairUp(a, best);
      }
    }
    // cloudiness follows the amount of solid in suspension
    const solid = this.pairs.length;
    const settle = id === 'settle' ? this.stageK : 0;
    this.cloud = clamp01(solid / Math.max(1, this.ag.length)) * (1 - 0.85 * settle);
    const links = [];
    for (const p of this.pairs) if (p.state !== 'solid') links.push({ a: p.agAtom, b: p.clAtom, color: WHITE, glow: 0.6 });
    this.env.links = links;
  }

  pairUp(a, c) {
    a.paired = true; c.paired = true;
    a.body.drift = null; c.body.drift = null;
    const mid = scale3(add3(a.body.c, c.body.c), 0.5);
    const axis = norm3(sub3(c.body.c, a.body.c));
    const pb = this.body([[0, 0, 0], scale3(axis, AGCL_D)], add3(mid, scale3(axis, -AGCL_D / 2)), I3(), { brown: { sigma: 0.8, gamma: 1.4 }, region: this.liquid, spinRate: 0 });
    this.attach(a.mol.atoms[0], pb, 0, 0.4); this.attach(c.mol.atoms[0], pb, 1, 0.4);
    a.body.brown = null; c.body.brown = null;
    a.mol.role = 'p'; c.mol.role = 'p';
    a.mol.name = 'Silver ion (in AgCl pair)'; c.mol.name = 'Chloride ion (in AgCl pair)';
    this.pairs.push({ ag: a, cl: c, agAtom: a.mol.atoms[0], clAtom: c.mol.atoms[0], body: pb, state: 'pair' });
    this.count.units = this.pairs.length;
    this.flashAtoms([a.mol.atoms[0], c.mol.atoms[0]], WHITE, 1.2);
    this.emit({ type: 'form', at: mid, color: WHITE });
    this.emit({ type: 'sound', sound: 'pop' });
  }

  startCluster() {
    const centre = [0, -1.5, 0];
    this.cluster = this.body(this.clusterSites.map(([i, j, k]) => [(i - 1) * AGCL_D, (j - 0.5) * AGCL_D, (k - 0.5) * AGCL_D]), centre, I3(), { spinRate: 0.15, spin: [0, 1, 0] });
    this.clusterFree = this.clusterSites.map((s, i) => ({ s, i, used: false }));
    this.joinNext = this.T + 0.2;
  }

  joinCluster() {
    const p = this.pairs.find((q) => q.state === 'pair');
    if (!p) return false;
    const parity = (x) => (x.s[0] + x.s[1] + x.s[2]) % 2;
    const ag = this.clusterFree.find((x) => !x.used && parity(x) === 0);
    const cl = ag && (this.clusterFree.find((x) => !x.used && parity(x) === 1 && Math.abs(x.s[0] - ag.s[0]) + Math.abs(x.s[1] - ag.s[1]) + Math.abs(x.s[2] - ag.s[2]) === 1)
      || this.clusterFree.find((x) => !x.used && parity(x) === 1));
    if (!ag || !cl) return false;
    ag.used = true; cl.used = true;
    p.state = 'joining';
    p.sites = [ag.i, cl.i];
    this.attach(p.agAtom, this.cluster, ag.i, 1.1, 0.8);
    this.attach(p.clAtom, this.cluster, cl.i, 1.1, 0.8);
    this.at(this.T + 1.1, () => { p.state = 'solid'; this.rebuildSolid(); });
    return true;
  }

  /** All ions that reached the cluster become one molecule: the silver chloride precipitate (ionic lattice bonds). */
  rebuildSolid() {
    const solidPairs = this.pairs.filter((p) => p.state === 'solid');
    if (!solidPairs.length) return;
    const list = [];
    const slotOf = new Map();
    for (const p of solidPairs) {
      for (const [side, atom] of [['ag', p.agAtom], ['cl', p.clAtom]]) {
        const holder = p[side];
        if (holder.mol && holder.mol !== this.solid) this.drop(holder.mol);
        holder.mol = null;
        list.push(atom);
      }
      slotOf.set(p.agAtom, p.sites[0]); slotOf.set(p.clAtom, p.sites[1]);
    }
    if (this.solid) this.drop(this.solid);
    const bonds = [];
    for (const a of list) for (const b of list) {
      if (a.id >= b.id) continue;
      const sa = this.clusterSites[slotOf.get(a)], sb = this.clusterSites[slotOf.get(b)];
      if (Math.abs(sa[0] - sb[0]) + Math.abs(sa[1] - sb[1]) + Math.abs(sa[2] - sb[2]) === 1) bonds.push([a, b, 1, 'ionic']);
    }
    for (const a of list) a.charge = a.Z === 47 ? 1 : -1;
    this.solid = this.newMol(`Silver chloride precipitate (${solidPairs.length} AgCl)`, list, bonds, { role: 'p', vis: 0.2, visDur: 0.5, color: WHITE });
    this.joinedCount = solidPairs.length;
  }

  tickCluster() {
    if (!this.cluster || this.T < this.joinNext) return;
    if (this.joinCluster()) this.joinNext = this.T + 0.55;
    else this.joinNext = this.T + 0.3;
  }

  tick(h) {
    super.tick(h);
    this.tickCluster();
  }

  updateEnv() {
    const P = this.env.params;
    P.level = this.level; P.R = BEAKER.R; P.bottom = BEAKER.bottom;
    P.color = lerp3([0.6, 0.8, 1], [0.78, 0.8, 0.84], this.cloud || 0);
    P.opacity = 0.14 + 0.22 * (this.cloud || 0);
    P.divider = this.divider ? 1 : 0;
    P.sediment = this.stage.id === 'settle' ? this.stageK : 0;
    this.env.labels = this.divider ? [{ at: [-5, this.level + 1.4, 0], text: 'AgNO₃(aq)' }, { at: [5, this.level + 1.4, 0], text: 'NaCl(aq)' }] : this.solid ? [{ at: add3(this.cluster.c, [0, -3, 0]), text: 'AgCl(s)' }] : [];
  }

  readouts() {
    const solid = (this.joinedCount || 0);
    return [
      { label: 'AgCl formed (ion pairs)', value: `${this.pairs.length} / ${this.ag.length}` },
      { label: 'In the solid cluster', value: `${solid}` },
      { label: 'Cloudiness (illustrative)', value: `${Math.round((this.cloud || 0) * 100)}%` },
    ];
  }
}

// ================================================================ 6. Crystallisation
class Crystallisation extends EnvDemo {
  static def = {
    id: 'crystallisation', title: 'Crystallisation from a cooling solution', short: 'Crystallisation', icon: '💎', env: 'beaker',
    blurb: 'As a saturated solution cools, ions settle onto a seed crystal layer by layer.',
    box: { x: 13, y: 12, z: 13 },
    equation: 'Na⁺(aq) + Cl⁻(aq) → NaCl(s)',
    equations: ['Na⁺(aq) + Cl⁻(aq) → NaCl(s)'],
    dH: -3.9, dHNote: 'per mole (the reverse of dissolving)',
    about: 'A hot solution can hold more dissolved solid than a cold one (for most salts). As it cools it becomes supersaturated, and ions start to come out of solution — preferably onto an existing crystal, where they fit into the lattice. Ions join sites where they have the most neighbours, so flat faces grow and the crystal keeps its shape.',
    simplified: 'Simplified: real NaCl changes solubility only a little with temperature (substances like copper sulfate or alum show this much more strongly); the temperatures and growth speed are illustrative. Most water molecules are left out.',
    camera: { dist: 32, el: 0.3, spin: 0.035, target: [0, -2.5, 0] },
    controls: [
      { key: 'cooling', label: 'Cooling rate', min: 0.4, max: 2, step: 0.05, def: 1, fmt: (v) => `${v.toFixed(2)}×`, hint: 'Faster cooling → ions arrive faster. (In real life slow cooling gives fewer, larger and more perfect crystals.)' },
    ],
    tally: [{ label: 'Dissolved ions', roles: ['d'] }, { label: 'In the crystal', roles: ['c'] }, { label: 'Water', roles: ['w'] }],
    stages: [
      { id: 'hot', title: 'A hot, saturated solution', dur: 3, dist: 36, el: 0.32,
        text: 'A hot solution full of dissolved Na⁺ and Cl⁻ ions, with a small seed crystal hanging on a thread. At this temperature the solution holds as much salt as it can.' },
      { id: 'cool', title: 'Cooling: less salt can stay dissolved', dur: 5, dist: 32, el: 0.3,
        text: 'As the solution cools, the ions move more slowly and the water can hold less of them: the solution becomes supersaturated. The extra ions must leave the solution.' },
      { id: 'attach', title: 'Ions join the seed crystal', dur: 8, dist: 24, el: 0.26,
        text: 'An ion that reaches the crystal fits into a lattice site next to ions of the opposite charge (Na⁺ next to Cl⁻). Sites with more neighbours hold an ion more strongly, so faces fill in before new corners start.' },
      { id: 'faces', title: 'Flat faces grow', dur: 8, dist: 26, el: 0.3,
        text: 'Layer by layer the crystal grows, keeping its cube shape — which is why salt grains are tiny cubes. The arrangement is the same rock-salt lattice as in the Crystallography submode.' },
      { id: 'done', title: 'A larger crystal', dur: 4, dist: 30, el: 0.34,
        text: 'Most of the dissolved ions are now in the crystal and the solution is saturated again at the lower temperature. Growing crystals like this is how chemists purify substances.' },
    ],
  };

  rate() { const s = this.stage; let k = s.rate || 1; if (s.id === 'cool' || s.id === 'attach' || s.id === 'faces') k *= Math.max(0.4, Math.min(2, this.options.cooling)); return k; }

  build() {
    const rnd = this.rnd;
    this.level = 5;
    const liquid = cylinder(BEAKER.R - 1, BEAKER.bottom + 0.8, () => this.level - 0.8);
    this.liquid = liquid;
    this.seedC = [0, -2.5, 0];
    this.crystalBody = this.body([], this.seedC, I3(), { spin: [0, 1, 0], spinRate: 0.12 });
    this.sites = new Map(); // key → atom
    this.siteList = [];
    this.free = [];
    const addSite = (s, atom) => {
      const p = [(s[0] - 0.5) * NACL_D, (s[1] - 0.5) * NACL_D, (s[2] - 0.5) * NACL_D];
      this.crystalBody.local.push(p);
      this.crystalBody.slots.push(null);
      const slot = this.crystalBody.local.length - 1;
      this.sites.set(latticeKey(...s), { s, atom, slot });
      return slot;
    };
    // 2 × 2 × 2 seed
    this.crystal = null;
    const seedAtoms = [];
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) for (let k = 0; k < 2; k++) {
      const cation = (i + j + k) % 2 === 0;
      const mol = instantiate(cation ? 'na-ion' : 'cl-ion', this.seedC);
      const a = mol.atoms[0];
      seedAtoms.push([a, [i, j, k]]);
    }
    const atoms = seedAtoms.map(([a]) => a);
    for (const [a, s] of seedAtoms) { const slot = addSite(s, a); this.attach(a, this.crystalBody, slot); }
    this.crystal = this.newMol('Sodium chloride crystal', atoms, this.latticeBonds(atoms), { role: 'c' });
    for (const a of atoms) a.kin = true;
    this.placeAtoms(0);
    for (let n = 0; n < 13; n++) {
      for (const id of ['na-ion', 'cl-ion']) {
        const a = rnd() * 6.283, r = 3.5 + Math.sqrt(rnd()) * 5;
        const c = [Math.cos(a) * r, BEAKER.bottom + 1.5 + rnd() * (this.level - BEAKER.bottom - 3), Math.sin(a) * r];
        const ion = this.molBody(id, c, { brown: { sigma: 2.2, gamma: 1 }, region: liquid, role: 'd' });
        if (ion.body) { ion.cation = id === 'na-ion'; this.free.push(ion); }
      }
    }
    for (let n = 0; n < 12; n++) {
      const a = rnd() * 6.283, r = 4 + Math.sqrt(rnd()) * 4.5;
      this.molBody('h2o', [Math.cos(a) * r, BEAKER.bottom + 1.5 + rnd() * (this.level - BEAKER.bottom - 3), Math.sin(a) * r], { brown: { sigma: 2, gamma: 1 }, region: liquid, role: 'w', name: 'Water (solvent)' });
    }
    this.count = { joined: 0 };
    this.temp = 80;
  }

  latticeBonds(atoms) {
    const bySite = new Map();
    for (const [, v] of this.sites) if (v.atom && atoms.includes(v.atom)) bySite.set(latticeKey(...v.s), v);
    const bonds = [];
    for (const [, v] of bySite) for (const n of neighborsOf(v.s)) { const o = bySite.get(latticeKey(...n)); if (o && o.atom.id > v.atom.id) bonds.push([v.atom, o.atom, 1, 'ionic']); }
    return bonds;
  }

  /** Empty sites next to the crystal that fit an ion of this charge, best (most neighbours) first. */
  candidates(cation) {
    const out = new Map();
    for (const [, v] of this.sites) {
      if (!v.atom) continue;
      for (const n of neighborsOf(v.s)) {
        const key = latticeKey(...n);
        if (this.sites.has(key) && this.sites.get(key).atom) continue;
        if (n.some((x) => x < -1 || x > 2)) continue;
        if (((n[0] + n[1] + n[2]) % 2 === 0) !== cation) continue;
        const nb = neighborsOf(n).filter((q) => { const o = this.sites.get(latticeKey(...q)); return o && o.atom; }).length;
        out.set(key, { s: n, nb });
      }
    }
    return [...out.values()].sort((p, q) => q.nb - p.nb || p.s[1] - q.s[1] || p.s[0] - q.s[0] || p.s[2] - q.s[2]);
  }

  behave() {
    const id = this.stage.id;
    const T0 = this.stageStart(1), T1 = this.stageStart(4);
    this.temp = 80 - 60 * smooth((this.T - T0) / (T1 - T0));
    const supersat = clamp01((80 - this.temp) / 25);
    for (const ion of this.free) {
      if (!ion.mol || ion.joining) continue;
      ion.body.brown.sigma = 1 + 1.3 * (this.temp / 80);
      if (id === 'hot' || id === 'cool' && supersat < 0.3) { ion.body.drift = null; continue; }
      const d = sub3(add3(this.crystalBody.c, [0, 0, 0]), ion.body.c);
      ion.body.drift = scale3(norm3(d), 2.2 * supersat);
      if (len3(d) < 4.6 + this.count.joined * 0.05) this.join(ion);
    }
    const links = [];
    if (this.crystal) for (const bd of this.crystal.bonds) links.push({ a: bd.a, b: bd.b, color: GOLD, glow: 0.4 });
    this.env.links = links;
  }

  join(ion) {
    const c = this.candidates(ion.cation)[0];
    if (!c) return;
    ion.joining = true;
    const a = ion.mol.atoms[0];
    const p = [(c.s[0] - 0.5) * NACL_D, (c.s[1] - 0.5) * NACL_D, (c.s[2] - 0.5) * NACL_D];
    this.crystalBody.local.push(p); this.crystalBody.slots.push(null);
    const slot = this.crystalBody.local.length - 1;
    this.sites.set(latticeKey(...c.s), { s: c.s, atom: a, slot, pending: true });
    this.attach(a, this.crystalBody, slot, 0.8, 0.5);
    ion.body.brown = null; ion.body.drift = null;
    this.at(this.T + 0.8, () => {
      this.drop(ion.mol); ion.mol = null;
      const m = this.crystal;
      a.mol = m; m.atoms.push(a); a.charge = ion.cation ? 1 : -1;
      for (const n of neighborsOf(c.s)) {
        const o = this.sites.get(latticeKey(...n));
        if (o && o.atom && o.atom !== a && o.atom.mol === m) { const bd = addBond(m, a, o.atom, 1, 'ionic'); if (bd) { bd.vis = 0; this.anims.push({ bond: bd, kind: 'vis', t0: this.T, dur: 0.5, color: GOLD }); } }
      }
      buildTopology(m);
      this.sim.markDirty();
      this.count.joined++;
      this.flashAtoms([a], GOLD, 1);
      this.emit({ type: 'form', at: [a.x, a.y, a.z], color: GOLD });
      if (this.count.joined % 3 === 0) this.emit({ type: 'sound', sound: 'chime' });
    });
  }

  updateEnv() {
    const P = this.env.params;
    P.level = this.level; P.R = BEAKER.R; P.bottom = BEAKER.bottom;
    const hot = clamp01((this.temp - 20) / 60);
    P.color = lerp3([0.5, 0.75, 1], [1, 0.75, 0.55], hot * 0.6);
    P.opacity = 0.15;
    P.thread = this.crystalBody ? [this.crystalBody.c[0], this.crystalBody.c[1] + NACL_D * 0.8, this.crystalBody.c[2]] : null;
    P.heat = hot;
    P.cold = 1 - hot;
    this.env.labels = [{ at: [0, this.level + 2.2, 0], text: `Solution temperature ≈ ${this.temp.toFixed(0)} °C` }];
  }

  readouts() {
    const left = this.free.filter((i) => i.mol).length;
    return [
      { label: 'Temperature (illustrative)', value: `${this.temp.toFixed(0)} °C` },
      { label: 'Ions in the crystal', value: `${8 + this.count.joined}` },
      { label: 'Ions still dissolved', value: `${left}` },
    ];
  }
}

// ================================================================ 7. Evaporation
const EVAP_BOTTOM = -11;
class Evaporation extends EnvDemo {
  static def = {
    id: 'evaporation', title: 'Evaporation from a liquid surface', short: 'Evaporation', icon: '♨', env: 'surface',
    blurb: 'The fastest molecules escape from the surface — and the liquid left behind cools down.',
    box: { x: 14, y: 12, z: 10 },
    equation: 'H₂O(l) → H₂O(g)',
    equations: ['H₂O(l) → H₂O(g)'],
    dH: 44, dHNote: 'per mole at 25 °C (enthalpy of vaporisation)',
    about: 'In a liquid the molecules are close together, held by attractions between them — for water, hydrogen bonds (dashed lines). They do not all move at the same speed: a few have much more energy than average. Only those can break free from the surface. Because the fastest molecules leave, the average energy of those left behind drops: evaporation cools.',
    simplified: 'Simplified: the energy of each molecule is a number shared out at random in "collisions" (a Boltzmann-like spread); positions inside the liquid are illustrative. No bonds inside the water molecules break — this is a physical change.',
    camera: { dist: 34, el: 0.24, spin: 0.03, target: [0, -4, 0] },
    controls: [
      { key: 'heat', label: 'Heater', min: 0, max: 2, step: 0.05, def: 0, fmt: (v) => (v <= 0 ? 'off' : `${Math.round(v * 100)}%`), hint: 'Supplies energy to the liquid: it stays warm and evaporates faster.' },
      { key: 'air', label: 'Air flow', min: 0, max: 1, step: 0.05, def: 0.3, fmt: (v) => `${Math.round(v * 100)}%`, hint: 'Moving air carries vapour away, so fewer molecules return (less condensation): clothes dry faster on a windy day.' },
    ],
    tally: [{ label: 'Liquid', roles: ['l'] }, { label: 'Vapour', roles: ['g'] }],
    stages: [
      { id: 'liquid', title: 'Liquid water', dur: 3, dist: 30, el: 0.22,
        text: 'In the liquid the molecules are packed closely and constantly tumble past each other, held by hydrogen bonds (dashed lines) that keep breaking and re-forming.' },
      { id: 'energy', title: 'A spread of energies', dur: 4, dist: 28, el: 0.22,
        text: 'Collisions share the energy out unevenly: most molecules are slow, a few are fast. The glowing molecules have enough energy to break their hydrogen bonds — if they are at the surface.' },
      { id: 'escape', title: 'Fast molecules escape', dur: 9, dist: 30, el: 0.26,
        text: 'An energetic molecule at the surface breaks free and becomes vapour (a gas). No covalent bond breaks — only the attractions between molecules are overcome. This needs about 44 kJ per mole.' },
      { id: 'cooling', title: 'Evaporation cools the liquid', dur: 6, dist: 32, el: 0.26,
        text: 'Watch the liquid temperature: it falls, because the molecules that leave take the most energy with them. That is why sweating cools you down. The heater can make up for it.' },
      { id: 'vapour', title: 'Vapour and condensation', dur: 6, dist: 34, el: 0.3,
        text: 'Some vapour molecules hit the surface and are captured again (condensation). With still air the two rates approach each other; air flow carries the vapour away so evaporation wins.' },
    ],
  };

  build() {
    const rnd = this.rnd;
    this.level0 = -3;
    this.level = this.level0;
    this.N0 = 44;
    const box = this.def.box;
    this.liquid = (b) => {
      b.c[0] = Math.max(-box.x + 1.2, Math.min(box.x - 1.2, b.c[0]));
      b.c[2] = Math.max(-box.z + 1.2, Math.min(box.z - 1.2, b.c[2]));
      if (b.c[1] < EVAP_BOTTOM + 1) { b.c[1] = EVAP_BOTTOM + 1; b.v[1] = Math.abs(b.v[1]); }
      if (b.c[1] > this.level - 0.9) { b.c[1] = this.level - 0.9; b.v[1] = -Math.abs(b.v[1]); }
    };
    this.vapour = (b) => {
      if (b.c[0] > box.x - 1) { b.c[0] = -box.x + 1.2; }
      if (b.c[0] < -box.x + 1) { b.c[0] = -box.x + 1.2; b.v[0] = Math.abs(b.v[0]); }
      b.c[2] = Math.max(-box.z + 1, Math.min(box.z - 1, b.c[2]));
      if (b.c[1] > box.y - 1) { b.c[1] = box.y - 1; b.v[1] = -Math.abs(b.v[1]); }
      if (b.c[1] < this.level + 0.3) { b.c[1] = this.level + 0.3; b.v[1] = Math.abs(b.v[1]); }
    };
    this.ws = [];
    const nx = 11, nz = 4;
    for (let n = 0; n < this.N0; n++) {
      const i = n % nx, k = Math.floor(n / nx) % nz, j = Math.floor(n / (nx * nz));
      const c = [-12 + i * 2.4 + rnd() * 0.6, EVAP_BOTTOM + 1.6 + ((n * 7) % 4) * 1.8 + j * 1.8 + rnd() * 0.6, -6.5 + k * 4 + rnd() * 0.6];
      const w = this.molBody('h2o', c, { brown: { sigma: 1, gamma: 2 }, region: this.liquid, role: 'l' });
      if (!w.body) continue;
      w.e = -Math.log(Math.max(1e-6, rnd())); // energy share (mean 1)
      w.phase = 'l';
      this.ws.push(w);
    }
    this.count = { escaped: 0, returned: 0 };
    this.E0 = this.meanE();
  }

  meanE() { const l = this.ws.filter((w) => w.phase === 'l'); return l.reduce((s, w) => s + w.e, 0) / Math.max(1, l.length); }

  behave(h) {
    const id = this.stage.id;
    const liq = this.ws.filter((w) => w.phase === 'l');
    // collisions share energy at random (conserving it), the heater adds some
    for (let n = 0; n < 3; n++) {
      if (liq.length < 2) break;
      const a = liq[(this.rnd() * liq.length) | 0], b = liq[(this.rnd() * liq.length) | 0];
      if (a === b) continue;
      const tot = a.e + b.e, f = this.rnd();
      a.e = tot * f; b.e = tot - tot * f;
    }
    const heat = Math.max(0, Math.min(2, this.options.heat));
    if (heat > 0 && liq.length) { const w = liq[(this.rnd() * liq.length) | 0]; w.e += heat * 2.2 * h * 6; }
    this.level = EVAP_BOTTOM + (this.level0 - EVAP_BOTTOM) * (0.25 + 0.75 * liq.length / this.N0);
    const mean = this.meanE();
    const escaping = id !== 'liquid' && id !== 'energy';
    const showEnergy = id !== 'liquid';
    const air = Math.max(0, Math.min(1, this.options.air));
    for (const w of this.ws) {
      const atoms = w.mol.atoms;
      if (w.phase === 'l') {
        w.body.brown.sigma = 0.6 + 0.9 * Math.sqrt(Math.max(0.05, w.e));
        const fast = w.e > 2.4;
        for (const a of atoms) { a.hl = showEnergy && fast ? 0.25 + 0.2 * clamp01((w.e - 2.4) / 2) : 0; a.hlColor = WARM; }
        if (escaping && fast && w.body.c[1] > this.level - 2.1 && this.rnd() < h * 3) {
          w.phase = 'g'; w.mol.role = 'g'; w.mol.name = 'Water vapour';
          w.body.region = this.vapour;
          w.body.v = [w.body.v[0], 3 + Math.sqrt(w.e) * 1.6, w.body.v[2]];
          w.body.brown = { sigma: 1.2, gamma: 0.6 };
          w.e = 0.9; // its extra energy went into breaking free
          this.count.escaped++;
          this.flashAtoms(atoms, WARM, 1.2);
          this.emit({ type: 'mist', at: w.body.c.slice(), color: [0.85, 0.92, 1] });
          this.emit({ type: 'sound', sound: 'pop' });
        }
      } else {
        for (const a of atoms) { a.hl = 0.12; a.hlColor = [0.8, 0.9, 1]; }
        w.body.drift = [air * 4, 0.2, 0];
        // condensation: a vapour molecule hitting the surface is captured (less likely with air flow)
        if (w.body.c[1] < this.level + 0.6 && this.rnd() < h * 4 * (1 - 0.8 * air)) {
          w.phase = 'l'; w.mol.role = 'l'; w.mol.name = 'Water';
          w.body.region = this.liquid; w.body.brown = { sigma: 1, gamma: 2 }; w.body.drift = null;
          w.e = mean;
          this.count.returned++;
          this.flashAtoms(atoms, BLUE, 1);
        }
      }
    }
    // hydrogen bonds: O of one molecule near an H of another (liquid only), drawn as dashed links
    const links = [];
    const lq = this.ws.filter((w) => w.phase === 'l');
    for (let i = 0; i < lq.length && links.length < 90; i++) {
      const O = lq[i].mol.atoms[0];
      for (let j = 0; j < lq.length; j++) {
        if (i === j) continue;
        for (const H of lq[j].mol.atoms.slice(1)) {
          const d = Math.hypot(O.x - H.x, O.y - H.y, O.z - H.z);
          if (d < 2.4 && d > 1.2) { links.push({ a: O, b: H, color: [0.5, 0.85, 1], glow: 0.3, dashed: true }); break; }
        }
      }
    }
    this.env.links = links;
  }

  liquidTemp() { return 25 * this.meanE() / this.E0; }

  updateEnv() {
    const P = this.env.params;
    P.level = this.level; P.bottom = EVAP_BOTTOM; P.box = this.def.box;
    P.heat = Math.max(0, Math.min(2, this.options.heat)) / 2;
    P.air = Math.max(0, Math.min(1, this.options.air));
    this.env.labels = [{ at: [-this.def.box.x + 3, this.level + 1, this.def.box.z - 1], text: 'Liquid surface' }, { at: [0, this.def.box.y - 1.5, 0], text: 'Vapour (gas)' }];
  }

  readouts() {
    return [
      { label: 'Liquid temperature (illustrative)', value: `${this.liquidTemp().toFixed(1)} °C` },
      { label: 'Evaporated · condensed', value: `${this.count.escaped} · ${this.count.returned}` },
      { label: 'Molecules in the liquid', value: `${this.ws.filter((w) => w.phase === 'l').length} / ${this.ws.length}` },
    ];
  }
}

// ---------------------------------------------------------------- registry
export const ENV_DEMOS = [Photosynthesis, Respiration, Neutralisation, Dissolution, Precipitation, Crystallisation, Evaporation].map((C) => ({ ...C.def, Class: C }));
export const ENV_DEMO_BY_ID = Object.fromEntries(ENV_DEMOS.map((d) => [d.id, d]));

export function createEnvDemo(lab, id, opts) {
  const d = ENV_DEMO_BY_ID[id];
  if (!d) throw new Error(`Unknown demonstration "${id}"`);
  return new d.Class(lab, opts);
}

export { TICK, MOLECULE_BY_ID };
