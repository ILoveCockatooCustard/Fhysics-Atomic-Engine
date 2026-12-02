// Reaction Laboratory (4.1): plays one predefined chemical reaction (see data/chemReactions.js) as a
// staged, cinematic demonstration. Reactant molecules drift in, collide, take up activation energy,
// their bonds stretch and break, the same atoms travel to product positions, new bonds grow, energy
// is released or absorbed, and the products drift apart. Atoms are never created or destroyed — the
// live conservation table counts them at every moment.
//
// This is a choreographed demonstration, not a prediction: the mechanism (all bonds of a stage
// breaking together), the paths, timing and speeds are illustrative. ΔH is a literature value.

import { MOLECULE_BY_ID } from '../data/molecules.js';
import { CHEM_REACTION_BY_ID } from '../data/chemReactions.js';
import { makeMolecule, addBond, buildTopology, boundingRadius } from './molecule.js';
import { symbolOf, superscriptCharge } from './chem.js';
import {
  Choreo, template, instantiate, setAtom, countsTable, tallyGroups, smooth, smoother, clamp01, lerp3, add3, sub3, scale3,
  norm3, len3, cross3, apply3, mul3, axisAngle, randomRot, randUnit,
} from './choreo.js';

export function coefficientText(n) { return n > 1 ? `${n} ` : ''; }

export function equationText(r) {
  const side = (list) => list.map(([id, n]) => `${coefficientText(n)}${MOLECULE_BY_ID[id].formula}`).join(' + ');
  return `${side(r.reactants)} → ${side(r.products)}`;
}

/** Element counts of one side of an equation (from the library definitions). */
export function sideCounts(list) {
  const counts = new Map();
  for (const [id, n] of list) {
    for (const s of MOLECULE_BY_ID[id].atoms) {
      counts.set(s, (counts.get(s) || 0) + n);
    }
  }
  return counts;
}

export function isBalanced(r) {
  const a = sideCounts(r.reactants), b = sideCounts(r.products);
  if (a.size !== b.size) return false;
  for (const [k, v] of a) if (b.get(k) !== v) return false;
  return true;
}

// ---------------------------------------------------------------- bond inventories (for the explanations)
const BOND_SYM = { 1: '–', 2: '=', 3: '≡' };
function bondLabel(Za, Zb, order, type, qa = 0, qb = 0) {
  let [x, y, qx, qy] = [Za, Zb, qa, qb];
  // conventional order: hydrogen last, otherwise alphabetical
  if ((x === 1 && y !== 1) || (x !== 1 && y !== 1 && symbolOf(x) > symbolOf(y))) [x, y, qx, qy] = [y, x, qy, qx];
  if (type === 'ionic') return `${symbolOf(x)}${superscriptCharge(qx)} ${symbolOf(y)}${superscriptCharge(qy)} (ionic)`;
  return `${symbolOf(x)}${BOND_SYM[order] || '–'}${symbolOf(y)}`;
}

/** Map "bond label" → count for one side of an equation. */
export function bondInventory(list) {
  const out = new Map();
  for (const [id, n] of list) {
    const t = template(id);
    for (const b of t.bonds) {
      const A = t.atoms[b.i], B = t.atoms[b.j];
      const k = bondLabel(A.Z, B.Z, b.order, b.type, A.charge, B.charge);
      out.set(k, (out.get(k) || 0) + n);
    }
  }
  return out;
}
export function inventoryText(map) {
  if (!map.size) return 'no bonds (separate atoms)';
  return [...map.entries()].map(([k, n]) => `${n} × ${k}`).join(', ');
}
const moleculesText = (list) => list.map(([id, n]) => `${coefficientText(n)}${MOLECULE_BY_ID[id].formula}`).join(' and ');
const atomTotal = (list) => list.reduce((s, [id, n]) => s + MOLECULE_BY_ID[id].atoms.length * n, 0);

const SOURCE_TEXT = {
  spark: 'an electric spark', burner: 'the heat of the burner flame', lamp: 'the spirit-lamp flame', catalyst: 'the hot iron catalyst',
  uv: 'ultraviolet light', electrodes: 'electrical energy from the electrodes', lightning: 'a lightning discharge',
  sunlight: 'absorbed sunlight', sodium: 'a little initial heat (once started, sodium burns in chlorine on its own)',
};

/** Where the energy source of each environment sits (relative to the reaction centre). */
export const SOURCE_POS = {
  spark: [-6.5, -1.5, 0], burner: [0, -7, 0], lamp: [0, -7, 0], catalyst: [0, -2.6, 0], uv: [0, 8, 0], electrodes: [0, 0, 0],
  lightning: [1.5, 9, -1], sunlight: [7, 8.5, 4], sodium: [0, 0, 0], none: [0, 6, 0],
};

function buildStages(r) {
  const fx = r.fx || {};
  const exo = r.dH < 0;
  const notes = fx.notes || {};
  const broken = bondInventory(r.reactants), formed = bondInventory(r.products);
  const dH = `${r.dH > 0 ? '+' : '−'}${Math.abs(r.dH)} kJ`;
  const n = atomTotal(r.reactants);
  return [
    { id: 'intro', title: 'Meet the reactants', dur: 2.5,
      text: notes.intro || `The reactants: ${moleculesText(r.reactants)} — ${n} atoms in all. Every highlighted atom will still be here at the end; only the bonds between them change.` },
    { id: 'approach', title: 'Collision course', dur: 2.5,
      text: notes.approach || 'Molecules move and tumble all the time. A reaction can only start when they collide — hard enough and in a suitable orientation. Most real collisions just bounce apart.' },
    { id: 'activate', title: 'Activation energy', dur: 2.2, rate: 0.6,
      text: notes.activate || `First, energy has to go in to stretch and loosen the bonds (the activation energy). Here it comes from ${SOURCE_TEXT[fx.env] || 'the surroundings'}. Watch the bonds vibrate harder and glow.` },
    { id: 'break', title: 'Bonds break', dur: 2.4, rate: 0.45,
      text: notes.break || `The old bonds stretch and snap: ${inventoryText(broken)}. Breaking a bond always takes in energy.` },
    { id: 'form', title: 'New bonds form', dur: 2.8, rate: 0.5,
      text: notes.form || `The same atoms move into new partnerships and new bonds grow: ${inventoryText(formed)}. Forming a bond always gives out energy.` },
    { id: 'energy', title: exo ? 'Energy released' : 'Energy absorbed', dur: 2.0,
      text: notes.energy || (exo
        ? `Forming the new bonds gave out more energy than breaking the old ones took in. The difference, ΔH ≈ ${dH}, leaves as heat and light: the reaction is exothermic.`
        : `Breaking the old bonds took in more energy than forming the new ones gave out. The products store the difference, ΔH ≈ ${dH}: the reaction is endothermic.`) },
    { id: 'products', title: 'Products', dur: 2.6,
      text: notes.products || `Products: ${moleculesText(r.products)}. Count again — still ${n} atoms of the same elements. In a chemical reaction no atom is created, destroyed or changed into another element.` },
  ];
}

const expand = (list) => list.flatMap(([id, n]) => Array(n).fill(id));

export class ChemDemo extends Choreo {
  constructor(lab, reactionId, opts = {}) {
    super(lab, opts);
    this.reaction = CHEM_REACTION_BY_ID[reactionId];
    if (!this.reaction) throw new Error(`Unknown reaction "${reactionId}"`);
    this.fx = this.reaction.fx || {};
    this.exo = this.reaction.dH < 0;
    this._stages = buildStages(this.reaction);
    this.st = {}; // stage start times by id
    let t = 0;
    for (const s of this._stages) { this.st[s.id] = t; t += s.dur; }
    this.st.end = t;
    this.dur = Object.fromEntries(this._stages.map((s) => [s.id, s.dur]));
    this.center = this.fx.env === 'catalyst' ? [0, -1.4, 0] : [0, 0, 0];
    this.env = { type: this.fx.env || 'none', params: {}, center: this.center, links: [], labels: [] };
    this.resetState();
  }

  get kind() { return 'chem'; }
  get id() { return this.reaction.id; }
  get title() { return this.reaction.title; }
  get stages() { return this._stages; }
  get equation() { return equationText(this.reaction); }
  /** Compatibility with 4.0: 'approach' → 'transition' → 'done'. */
  get phase() {
    if (this.finished) return 'done';
    const id = this.stage.id;
    return id === 'intro' || id === 'approach' ? 'approach' : 'transition';
  }
  get t() { return this.T; }
  get energyColor() { return this.fx.energy || (this.exo ? [1, 0.6, 0.25] : [0.35, 0.65, 1]); }
  lightDriven() { return this.fx.env === 'uv' || this.fx.env === 'sunlight'; }

  defaultOptions() { return { temperature: 1, catalyst: true, light: 1, current: 1 }; }

  /** Environmental controls change the pace of the stages they affect (illustrative). */
  rate() {
    const s = this.stage, o = this.options;
    let k = s.rate || 1;
    const temp = Math.max(0.25, Math.min(3, o.temperature || 1));
    if (s.id === 'approach') k *= Math.sqrt(temp);
    if (s.id === 'activate') {
      k *= Math.sqrt(temp);
      if (this.fx.env === 'catalyst' && !o.catalyst) k *= 0.25;
      if (this.lightDriven()) k *= Math.max(0, Math.min(2, o.light));
      if (this.fx.env === 'electrodes') k *= Math.max(0, Math.min(2, o.current));
    }
    return k;
  }

  /** Why the demonstration is not progressing (shown in the UI), or null. */
  blocked() {
    if (this.finished || this.stage.id !== 'activate') return null;
    if (this.lightDriven() && !(this.options.light > 0)) return 'No light — the molecules cannot take up the activation energy. Turn the light up.';
    if (this.fx.env === 'electrodes' && !(this.options.current > 0)) return 'No current — electrolysis needs a continuous supply of electrical energy.';
    if (this.fx.env === 'catalyst' && !this.options.catalyst) return 'Without the catalyst the N≡N bond very rarely breaks: activation is very slow (shown 4× slower; in reality far slower still).';
    return null;
  }

  resetState() {
    this.result = null;
    this.logged = false;
    this.switched = false;
    this.charged = false;
    this.extraBonds = [];
    this.products = [];
    this.reactants = [];
    this.failed = false;
  }

  // ---------------------------------------------------------------- set-up: every key position is precomputed
  build() {
    const r = this.reaction, rnd = this.rnd, box = this.sim.box;
    const list = expand(r.reactants);
    const n = list.length;
    const C = this.center;
    const ring = Math.min(Math.min(box.x, box.z) - 3.2, 4.6 + n * 0.75);
    const clusterR = n > 1 ? Math.min(6, 0.9 + n * 0.42) : 0;
    this.ring = ring;
    this.clusterR = clusterR;
    const first = new Set(this.fx.breakFirst || []);
    this.bodies = list.map((id, i) => {
      const ang = (i / n) * Math.PI * 2 + 0.35;
      const tilt = n > 4 ? ((i % 3) - 1) * 1.7 : n > 2 ? (i % 2 ? 0.8 : -0.8) : 0;
      const S = add3(C, [Math.cos(ang) * ring, tilt + (this.fx.env === 'catalyst' ? 2.2 : 0), Math.sin(ang) * ring]);
      const P = add3(C, n > 1 ? [Math.cos(ang) * clusterR, tilt * 0.3, Math.sin(ang) * clusterR] : [0, 0, 0]);
      const R0 = randomRot(rnd);
      const body = { id, local: template(id).atoms.map((a) => a.p), S, P, R0, spin: randUnit(rnd), spinRate: 0.35 + rnd() * 0.5, bob: rnd() * 6.283 };
      body.mol = instantiate(id, S, R0);
      if (!this.addMol(body.mol)) this.failed = true;
      return body;
    });
    this.reactants = this.bodies.map((b) => b.mol);
    this.reactantCounts = countsTable(this.reactants.flatMap((m) => m.atoms));
    // reactant bonds: stagger of the break, vibration phase
    this.rbonds = [];
    for (const b of this.bodies) {
      const early = first.has(b.id);
      for (const bond of b.mol.bonds) {
        this.rbonds.push({
          bond, body: b,
          s: first.size ? (early ? rnd() * 0.06 : 0.36 + rnd() * 0.18) : 0.04 + rnd() * 0.4,
          w: 12 + rnd() * 6, ph: rnd() * 6.283,
        });
      }
    }
    // rigid positions when activation starts (orientation frozen from then on)
    const tA = this.st.activate;
    for (const b of this.bodies) {
      b.RA = mul3(axisAngle(b.spin, b.spinRate * tA), b.R0);
      b.X0 = b.local.map((p) => add3(b.P, apply3(b.RA, p)));
    }
    this.atomInfo = new Map();
    for (const b of this.bodies) b.mol.atoms.forEach((a, i) => this.atomInfo.set(a, { body: b, i, bonds: [] }));
    for (const rb of this.rbonds) {
      const A = this.atomInfo.get(rb.bond.a), B = this.atomInfo.get(rb.bond.b);
      const pa = A.body.X0[A.i], pb = B.body.X0[B.i];
      A.bonds.push({ rb, u: norm3(sub3(pa, pb)) });
      B.bonds.push({ rb, u: norm3(sub3(pb, pa)) });
    }
    if (this.failed) { this.sim.log('Not all reactant molecules fit under the particle limit — demonstration stopped.', 'warn'); this.finished = true; return; }
    // positions at the end of the break stage → map every atom onto a product atom
    const tF = this.st.form;
    for (const [a, info] of this.atomInfo) info.bpos = this.reactantPos(a, info, tF);
    this.planProducts();
    this.pose(0, 0);
  }

  planProducts() {
    const r = this.reaction, rnd = this.rnd, C = this.center;
    const list = expand(r.products);
    const nP = list.length;
    const ringP = nP > 1 ? 1.4 + nP * 0.55 : 0;
    const split = this.fx.split || null;
    const slots = [];
    const specs = list.map((id, j) => {
      const tpl = template(id);
      const ang = (j / nP) * Math.PI * 2 + 0.9 + rnd() * 0.3;
      let Cq = add3(C, [Math.cos(ang) * ringP, nP > 2 ? (j % 2 ? 0.6 : -0.6) : 0, Math.sin(ang) * ringP]);
      let dir = norm3(sub3(Cq, C));
      if (split && split[id]) {
        const side = split[id];
        const k = list.slice(0, j).filter((x) => x === id).length, count = list.filter((x) => x === id).length;
        Cq = add3(C, [side * 4.2, k % 2 ? 0.8 : -0.8, (k - (count - 1) / 2) * 2.6]);
        dir = norm3([side, 0.35, 0]);
      }
      if (!(len3(dir) > 0.5)) dir = randUnit(rnd);
      const Rq = randomRot(rnd);
      const spec = { id, tpl, Cq, Rq, dir, delay: nP > 1 ? (j / (nP - 1)) * 0.25 : 0, atoms: new Array(tpl.atoms.length), spinAxis: randUnit(rnd) };
      tpl.atoms.forEach((ta, k) => slots.push({ spec, k, Z: ta.Z, target: add3(Cq, apply3(Rq, ta.p)) }));
      return spec;
    });
    // map reactant atoms → product slots (same element; preferred sources first, then nearest)
    const free = new Set(this.atomInfo.keys());
    const taken = new Set();
    const assign = (cands) => {
      cands.sort((p, q) => p[0] - q[0]);
      for (const [, a, s] of cands) { if (!free.has(a) || taken.has(s)) continue; free.delete(a); taken.add(s); s.spec.atoms[s.k] = a; }
    };
    const prefer = this.fx.prefer || {};
    for (const [pid, rid] of Object.entries(prefer)) {
      const cands = [];
      for (const s of slots) if (s.spec.id === pid) for (const a of free) if (a.Z === s.Z && this.atomInfo.get(a).body.id === rid) cands.push([dist2(this.atomInfo.get(a).bpos, s.target), a, s]);
      assign(cands);
    }
    const cands = [];
    for (const s of slots) if (!taken.has(s)) for (const a of free) if (a.Z === s.Z) cands.push([dist2(this.atomInfo.get(a).bpos, s.target), a, s]);
    assign(cands);
    if (taken.size !== slots.length || free.size) {
      this.sim.log(`Reaction data for "${r.title}" does not balance — demonstration aborted.`, 'warn');
      this.failed = true;
      this.finished = true;
      return;
    }
    for (const s of slots) {
      const info = this.atomInfo.get(s.spec.atoms[s.k]);
      info.spec = s.spec; info.k = s.k; info.target = s.target;
      const d = sub3(s.target, info.bpos);
      const side = cross3(norm3(d), [0, 1, 0]);
      info.arc = scale3(len3(side) > 0.1 ? norm3(side) : [1, 0, 0], (rnd() < 0.5 ? -1 : 1) * Math.min(1.2, 0.25 * len3(d)));
      info.vibDir = randUnit(rnd);
      info.vibPh = rnd() * 6.283;
    }
    this.specs = specs;
  }

  // ---------------------------------------------------------------- positions as a function of time
  reactantPos(a, info, T) {
    const st = this.st, b = info.body;
    if (T < st.activate) {
      const R = mul3(axisAngle(b.spin, b.spinRate * T), b.R0);
      const bob = [0, 0.3 * Math.sin(1.3 * T + b.bob), 0.2 * Math.cos(0.9 * T + b.bob)];
      let c = add3(b.S, bob);
      if (T >= st.approach) c = lerp3(c, b.P, smoother((T - st.approach) / this.dur.approach));
      return add3(c, apply3(R, b.local[info.i]));
    }
    let p = b.X0[info.i].slice();
    const temp = Math.sqrt(Math.max(0.25, Math.min(3, this.options.temperature || 1)));
    const kA = clamp01((T - st.activate) / this.dur.activate);
    const kB = T >= st.break ? (T - st.break) / this.dur.break : -1;
    for (const { rb, u } of info.bonds) {
      const r0 = rb.bond.r0 || 1;
      let amp = 0.12 * r0 * smooth(kA) * temp;
      let ext = 0;
      if (kB >= 0) {
        const loc = (kB - rb.s) / 0.32;
        ext = 0.55 * r0 * smooth(loc) + 0.9 * r0 * smooth((loc - 0.8) / 1.4);
        if (loc > 0.8) amp *= Math.max(0, 1 - (loc - 0.8) * 2);
      }
      const vib = amp * Math.sin(rb.w * T + rb.ph);
      p = add3(p, scale3(u, (vib + ext) / 2));
    }
    if (kB > 0) {
      const out = norm3(sub3(b.X0[info.i], this.center));
      p = add3(p, scale3(out, 0.7 * smooth((kB - 0.45) / 0.55)));
    }
    return p;
  }

  productPos(a, info, T) {
    const st = this.st, spec = info.spec;
    const kf = (T - st.form) / this.dur.form;
    if (T < st.energy) {
      const km = smoother((kf - spec.delay) / 0.6);
      const p = lerp3(info.bpos, info.target, km);
      return add3(p, scale3(info.arc, Math.sin(Math.PI * km)));
    }
    const vibAmp = this.exo ? 0.09 * (1 - smooth((T - st.energy) / (this.dur.energy + this.dur.products))) : 0.02;
    const vib = scale3(info.vibDir, vibAmp * Math.sin(22 * T + info.vibPh));
    if (T < st.products) return add3(info.target, vib);
    const dt = T - st.products;
    const speed = this.exo ? 0.7 + 0.08 * Math.sqrt(Math.abs(this.reaction.dH)) : 0.8;
    const d = speed * dt * smooth(dt / 1.2);
    const R = mul3(axisAngle(spec.spinAxis, 0.35 * dt), spec.Rq);
    return add3(add3(add3(spec.Cq, scale3(spec.dir, d)), apply3(R, spec.tpl.atoms[info.k].p)), vib);
  }

  /** Place every atom and set bond visibility / glow for demonstration time T. */
  pose(T, h) {
    const st = this.st;
    const reactPhase = T < st.form;
    for (const [a, info] of this.atomInfo) {
      const p = reactPhase || !info.spec ? this.reactantPos(a, info, Math.min(T, st.form)) : this.productPos(a, info, T);
      setAtom(a, p, h);
    }
    // reactant bonds: glow while stretching, gone after the snap
    const kB = T >= st.break ? (T - st.break) / this.dur.break : -1;
    const kA = clamp01((T - st.activate) / this.dur.activate);
    for (const rb of this.rbonds) {
      const bond = rb.bond;
      if (kB < 0) { bond.vis = 1; bond.glow = T >= st.activate ? 0.25 + 0.55 * smooth(kA) : 0; }
      else {
        const loc = (kB - rb.s) / 0.32;
        bond.vis = loc >= 0.8 ? 0 : 1;
        bond.glow = 0.8 + 0.2 * smooth(loc / 0.8);
      }
      bond.glowColor = this.energyColor;
    }
    // product bonds grow during the form stage, then glow fades
    const kf = (T - st.form) / this.dur.form;
    for (const m of this.products) {
      const spec = m.spec;
      for (const bond of m.bonds) {
        const vis = smooth((kf - spec.delay - 0.4) / 0.35);
        bond.vis = T >= st.energy ? 1 : vis;
        bond.glow = T < st.energy ? (vis > 0 ? 0.9 : 0) : Math.max(0, 0.9 * (1 - (T - st.energy) / (this.dur.energy + 0.6 * this.dur.products)));
        bond.glowColor = this.exo ? [1, 0.75, 0.4] : [0.45, 0.75, 1];
      }
    }
    // atom highlights: every participating atom is marked; brighter while it is changing partners
    const pulse = 0.5 + 0.5 * Math.sin(T * 5);
    for (const a of this.atomInfo.keys()) {
      let g = 0, c = [0.37, 0.94, 1];
      if (T < st.approach) g = 0.25 + 0.2 * pulse;
      else if (T < st.activate) g = 0.18;
      else if (T < st.form) { g = 0.35 + 0.55 * kA; c = this.energyColor; }
      else if (T < st.energy) { g = 0.7; c = [0.55, 1, 0.85]; }
      else if (T < st.products) { g = 0.8 * (1 - (T - st.energy) / this.dur.energy) + 0.1; c = this.exo ? [1, 0.7, 0.35] : [0.45, 0.7, 1]; }
      else g = Math.max(0, 0.15 * (1 - (T - st.products) / 1.5));
      a.glow = g; a.glowColor = c;
    }
    this.updateEnv(T);
  }

  updateEnv(T) {
    const st = this.st, P = this.env.params;
    const inAct = T >= st.activate && T < st.energy;
    const kA = clamp01((T - st.activate) / 0.6);
    const light = Math.max(0, Math.min(2, this.options.light ?? 1));
    P.active = inAct ? 1 : 0;
    P.flame = 0.75 + (inAct ? 0.45 : 0);
    P.beam = this.lightDriven() ? light * (inAct ? 1 : T < st.activate ? 0.35 : 0.25) : 0;
    P.current = this.fx.env === 'electrodes' ? Math.max(0, Math.min(2, this.options.current ?? 1)) * (inAct ? 1 : T >= st.energy ? 0.5 : 0.15) : 0;
    P.flash = T >= st.activate ? Math.max(0, 1 - (T - st.activate) / 0.5) * (this.fx.env === 'lightning' || this.fx.env === 'spark' ? 1 : 0) : 0;
    P.glow = this.fx.env === 'catalyst' ? (this.options.catalyst ? 0.35 + 0.65 * (inAct ? kA : 0.2) : 0) : this.fx.env === 'sodium' ? (T >= st.energy && T < st.products + 1 ? 1 - (T - st.energy) / (this.dur.energy + 1) : 0) : 0;
    P.catalyst = !!this.options.catalyst;
    const C = this.center;
    const L = {
      spark: [{ at: add3(C, [-6.5, -3, 0]), text: 'Spark igniter' }],
      burner: [{ at: add3(C, [0, -11, 0]), text: 'Gas burner' }],
      lamp: [{ at: add3(C, [0, -10.2, 0]), text: 'Spirit lamp' }],
      catalyst: this.options.catalyst ? [{ at: add3(C, [7, -4.4, 6]), text: 'Iron catalyst (hot)' }] : [{ at: add3(C, [0, -4, 0]), text: 'No catalyst' }],
      uv: [{ at: add3(C, [0, 9.6, 0]), text: 'UV light' }],
      sunlight: [{ at: add3(C, [7, 10.4, 4]), text: 'Sunlight' }],
      electrodes: [{ at: add3(C, [-8.6, 4.8, 0]), text: 'Cathode (−)' }, { at: add3(C, [8.6, 4.8, 0]), text: 'Anode (+)' }],
      lightning: [{ at: add3(C, [0, 11.5, 0]), text: 'Lightning' }],
    }[this.fx.env];
    this.env.labels = L || [];
  }

  // ---------------------------------------------------------------- per tick
  tick(h) {
    const T = this.T, T0 = T - h, st = this.st;
    const crossed = (t) => T0 < t && T >= t;
    if (crossed(st.form) && !this.switched) this.switchToProducts();
    this.pose(T, h);
    if (this.silent) return;
    const col = this.energyColor;
    const C = this.center;
    const src = add3(C, SOURCE_POS[this.fx.env] || SOURCE_POS.none);
    if (crossed(st.approach + this.dur.approach * 0.9)) this.emit({ type: 'contact', at: C, color: [0.6, 0.95, 1] });
    if (crossed(st.activate)) {
      if (this.fx.env === 'lightning') this.emit({ type: 'bolt', from: src, to: C, color: [0.8, 0.8, 1] });
      if (this.fx.env === 'spark') this.emit({ type: 'spark', at: src, color: [0.7, 0.85, 1] });
      this.emit({ type: 'sound', sound: 'activate' });
    }
    if (T >= st.activate && T < st.form && Math.floor(T / 0.11) !== Math.floor(T0 / 0.11)) {
      const atoms = [...this.atomInfo.keys()];
      const a = atoms[(Math.random() * atoms.length) | 0];
      if (a) {
        const kind = this.lightDriven() ? 'photon' : this.fx.env === 'electrodes' ? 'current' : 'energyIn';
        const from = this.fx.env === 'electrodes' ? add3(C, [(Math.random() < 0.5 ? -1 : 1) * 7.5, (Math.random() - 0.5) * 6, 0]) : add3(src, randUnit(Math.random).map((x) => x * 1.2));
        this.emit({ type: kind, from, to: [a.x, a.y, a.z], color: col });
      }
    }
    const kB0 = (T0 - st.break) / this.dur.break, kB1 = (T - st.break) / this.dur.break;
    for (const rb of this.rbonds) {
      const t = rb.s + 0.8 * 0.32;
      if (kB0 < t && kB1 >= t) {
        const { a, b } = rb.bond;
        this.emit({ type: 'snap', at: [(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2], color: col, dir: norm3([b.x - a.x, b.y - a.y, b.z - a.z]) });
      }
    }
    const kf0 = (T0 - st.form) / this.dur.form, kf1 = (T - st.form) / this.dur.form;
    for (const m of this.products) {
      const t = m.spec.delay + 0.4 + 0.35;
      if (kf0 < t && kf1 >= t) {
        for (const bond of m.bonds) this.emit({ type: 'form', at: [(bond.a.x + bond.b.x) / 2, (bond.a.y + bond.b.y) / 2, (bond.a.z + bond.b.z) / 2], color: [0.55, 1, 0.85] });
      }
    }
    if (this.fx.electron && kf0 < 0.12 && kf1 >= 0.12) {
      for (const m of this.products) {
        const na = m.atoms.find((x) => x.Z === 11), cl = m.atoms.find((x) => x.Z === 17);
        if (na && cl) this.emit({ type: 'electron', fromAtom: na, toAtom: cl, color: [0.4, 1, 1] });
      }
    }
    if (crossed(st.energy)) {
      const mag = Math.sqrt(Math.abs(this.reaction.dH));
      this.emit({ type: this.exo ? 'release' : 'absorb', at: C, from: src, color: this.exo ? (this.fx.env === 'sodium' ? [1, 0.82, 0.3] : [1, 0.62, 0.28]) : [0.45, 0.72, 1], count: Math.round(18 + mag * 1.6), radius: 3 + mag * 0.12 });
    }
    if (this.fx.split && T >= st.products && Math.floor(T / 0.18) !== Math.floor(T0 / 0.18)) {
      for (const side of [-1, 1]) this.emit({ type: 'bubble', at: add3(C, [side * 8.6 + (Math.random() - 0.5) * 0.6, -6 + Math.random() * 2, (Math.random() - 0.5) * 1.5]), color: [0.75, 0.9, 1] });
    }
  }

  /** The reactant molecules are gone: the same atom objects now make up the product molecules. */
  switchToProducts() {
    this.switched = true;
    if (!this.specs) return;
    for (const m of this.reactants) this.dropMol(m);
    this.products = this.specs.map((spec) => {
      const m = makeMolecule(spec.tpl.name);
      m.libId = spec.id;
      m.spec = spec;
      spec.atoms.forEach((a) => { a.mol = m; m.atoms.push(a); });
      for (const b of spec.tpl.bonds) { const bond = addBond(m, m.atoms[b.i], m.atoms[b.j], b.order, b.type); if (bond) bond.vis = 0; }
      buildTopology(m);
      if (!this.fx.electron) m.atoms.forEach((a, k) => { a.charge = spec.tpl.atoms[k].charge; });
      this.sim.molecules.push(m);
      this.own(m);
      return m;
    });
    if (this.fx.electron) for (const m of this.products) for (const a of m.atoms) a.charge = 0;
    this.sim.markDirty();
  }

  step() {
    super.step();
    // electron transfer (NaCl): the charges change when the electron arrives
    if (this.fx.electron && this.switched && !this.charged && this.T >= this.st.form + this.dur.form * 0.5) {
      this.charged = true;
      for (const m of this.products) m.atoms.forEach((a, k) => { a.charge = m.spec.tpl.atoms[k].charge; });
      this.sim.markDirty();
    }
  }

  onFinish() {
    if (this.failed || !this.products.length) return;
    const sim = this.sim, r = this.reaction;
    const rnd = this.rnd;
    for (const m of this.products) {
      const spec = m.spec;
      const speed = this.exo ? 0.7 + 0.08 * Math.sqrt(Math.abs(r.dH)) : 0.8;
      for (const a of m.atoms) {
        a.kin = false;
        a.vx = spec.dir[0] * speed + (rnd() - 0.5) * speed * 0.3;
        a.vy = spec.dir[1] * speed + (rnd() - 0.5) * speed * 0.3;
        a.vz = spec.dir[2] * speed + (rnd() - 0.5) * speed * 0.3;
        a.glow = 0;
      }
      for (const b of m.bonds) { delete b.vis; b.glow = 0; }
      m.radius = boundingRadius(m);
      delete m.spec;
    }
    sim.markDirty();
    this.productCounts = countsTable(this.products.flatMap((m) => m.atoms));
    const conserved = this.reactantCounts.length === this.productCounts.length
      && this.reactantCounts.every((c, i) => c.Z === this.productCounts[i].Z && c.n === this.productCounts[i].n);
    this.result = { t: sim.time, title: r.title, equation: this.equation, dH: r.dH, conserved, reactants: this.reactantCounts, products: this.productCounts, kind: 'chemical' };
    this.logged = this.silent; // a replayed (seek) completion does not add a second history entry
    if (!this.silent) sim.log(`Chemical reaction: ${this.equation} (ΔH ≈ ${r.dH > 0 ? '+' : ''}${r.dH} kJ, ${r.dH < 0 ? 'exothermic — energy released' : 'endothermic — energy absorbed'}). Atoms conserved: ${conserved ? 'yes' : 'NO'}.`, 'chem');
    this.emit({ type: 'complete', at: this.center, color: [0.5, 1, 0.8] });
  }

  // ---------------------------------------------------------------- read-outs
  intact(m) { return m.bonds.every((b) => (b.vis ?? 1) >= 0.999); }

  tally() {
    const R = [], X = [], P = [];
    if (!this.switched) {
      for (const m of this.reactants) (this.intact(m) && !(this.T >= this.st.break && m.bonds.length === 0) ? R : X).push(...m.atoms);
    } else {
      for (const m of this.products) (this.finished || this.intact(m) ? P : X).push(...m.atoms);
    }
    return tallyGroups(['Reactants', 'Changing', 'Products'], [R, X, P]);
  }

  /** Live equation: how many molecules of each species are still intact / already formed. */
  equationState() {
    const r = this.reaction;
    const live = (id) => (this.switched ? 0 : this.reactants.filter((m) => m.libId === id && this.intact(m) && !(this.T >= this.st.break && m.bonds.length === 0)).length);
    const made = (id) => (this.switched ? this.products.filter((m) => m.libId === id && (this.finished || this.intact(m))).length : 0);
    return {
      reactants: r.reactants.map(([id, n]) => ({ id, n, formula: MOLECULE_BY_ID[id].formula, count: live(id) })),
      products: r.products.map(([id, n]) => ({ id, n, formula: MOLECULE_BY_ID[id].formula, count: made(id) })),
    };
  }

  bondsBroken() { return inventoryText(bondInventory(this.reaction.reactants)); }
  bondsFormed() { return inventoryText(bondInventory(this.reaction.products)); }

  cameraAt() {
    const T = this.T, st = this.st, C = this.center;
    const near = this.clusterR * 2.1 + 6.5, mid = this.clusterR * 2.6 + 8.5, far = this.ring * 2.3 + 9;
    const keys = [[0, far, 0.42], [st.approach, far, 0.4], [st.activate, near, 0.28], [st.break, near * 0.92, 0.22], [st.form, mid * 0.9, 0.3], [st.energy, mid, 0.36], [st.products, far * 0.95, 0.42], [st.end, far, 0.45]];
    let i = 0;
    while (i < keys.length - 2 && T >= keys[i + 1][0]) i++;
    const [t0, d0, e0] = keys[i], [t1, d1, e1] = keys[i + 1];
    const k = smooth((T - t0) / Math.max(0.01, (t1 - t0) * 0.6));
    return { target: C, dist: d0 + (d1 - d0) * k, el: e0 + (e1 - e0) * k, az: 0.55 + T * 0.07 };
  }
}

function dist2(p, q) { const dx = p[0] - q[0], dy = p[1] - q[1], dz = p[2] - q[2]; return dx * dx + dy * dy + dz * dz; }
