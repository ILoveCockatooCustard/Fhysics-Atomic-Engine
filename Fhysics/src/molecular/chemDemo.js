// Plays one predefined chemical reaction (see data/chemReactions.js) in the molecular simulation:
// reactant molecules approach, their bonds break, the same atoms move to product positions and new
// bonds form. Atoms are never created or destroyed — the conservation table proves it.
//
// This is a choreographed demonstration, not a prediction: the mechanism (all bonds breaking at
// once), the timing and the speeds are illustrative. ΔH is a literature value.

import { MOLECULE_BY_ID } from '../data/molecules.js';
import { CHEM_REACTION_BY_ID } from '../data/chemReactions.js';
import { moleculeFromDef, centerOfMass, randomRotation, buildTopology, boundingRadius } from './molecule.js';
import { symbolOf, elementCounts, hillOrder } from './chem.js';

const APPROACH_MAX = 2.2; // s
const TRANSITION = 2.0; // s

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

function countsTable(atoms) {
  const counts = elementCounts(atoms.map((a) => a.Z));
  return hillOrder(counts).map((Z) => ({ Z, symbol: symbolOf(Z), n: counts.get(Z) }));
}

export class ChemDemo {
  constructor(sim, reactionId) {
    this.sim = sim;
    this.reaction = CHEM_REACTION_BY_ID[reactionId];
    this.phase = 'ready'; // ready → approach → transition → done
    this.t = 0;
    this.reactants = [];
    this.extraBonds = []; // product bonds drawn while they form
    this.result = null;
    this.events = [];
  }

  get equation() { return equationText(this.reaction); }

  /** Place the reactants on a collision course around the centre (paused until Play). */
  setup() {
    const sim = this.sim, r = this.reaction;
    const list = [];
    for (const [id, n] of r.reactants) for (let i = 0; i < n; i++) list.push(id);
    const count = list.length;
    const radius = 4 + count * 0.9;
    const mols = [];
    list.forEach((id, i) => {
      const mol = moleculeFromDef(MOLECULE_BY_ID[id]);
      randomRotation(mol.atoms);
      const ang = (i / count) * Math.PI * 2;
      const tilt = count > 6 ? ((i % 3) - 1) * 2.5 : 0;
      const pos = [Math.cos(ang) * radius, tilt, Math.sin(ang) * radius];
      const speed = 2.8;
      const vel = [-Math.cos(ang) * speed, -tilt * 0.4, -Math.sin(ang) * speed];
      if (sim.addMolecule(mol, { pos, vel })) mols.push(mol);
    });
    this.reactants = mols;
    this.reactantCounts = countsTable(mols.flatMap((m) => m.atoms));
    this.phase = 'approach';
    this.t = 0;
    return mols.length === count;
  }

  /** Called every frame with the simulated time step (after the physics step). */
  update(dt) {
    if (this.phase === 'approach') {
      this.t += dt;
      const atoms = this.reactants.flatMap((m) => m.atoms);
      if (!atoms.length) { this.phase = 'done'; return; }
      const c = centerOfMass(atoms);
      let spread = 0;
      for (const m of this.reactants) { const p = centerOfMass(m.atoms); spread = Math.max(spread, Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2])); }
      if (this.t >= APPROACH_MAX || spread < 2.2 + this.reactants.length * 0.35) this.beginTransition(c);
    } else if (this.phase === 'transition') {
      this.t += dt;
      const k = Math.min(1, this.t / TRANSITION);
      const e = k * k * (3 - 2 * k);
      for (const m of this.map) {
        const a = m.atom;
        a.x = m.from[0] + (m.to[0] - m.from[0]) * e;
        a.y = m.from[1] + (m.to[1] - m.from[1]) * e;
        a.z = m.from[2] + (m.to[2] - m.from[2]) * e;
      }
      // reactant bonds shrink away during the first half, product bonds grow during the second
      const breakK = Math.min(1, k / 0.5);
      for (const mol of this.reactants) for (const b of mol.bonds) {
        const before = b.vis ?? 1;
        b.vis = 1 - breakK;
        if (before > 0 && b.vis <= 0) this.events.push({ type: 'bondBreak', x: (b.a.x + b.b.x) / 2, y: (b.a.y + b.b.y) / 2, z: (b.a.z + b.b.z) / 2 });
      }
      const formK = Math.max(0, (k - 0.45) / 0.55);
      for (const b of this.extraBonds) {
        const before = b.vis;
        b.vis = Math.min(1, formK);
        if (before < 1 && b.vis >= 1) this.events.push({ type: 'bondForm', x: (b.a.x + b.b.x) / 2, y: (b.a.y + b.b.y) / 2, z: (b.a.z + b.b.z) / 2 });
      }
      if (!this.energyShown && k >= 0.5) {
        this.energyShown = true;
        this.events.push({ type: this.reaction.dH < 0 ? 'chemExo' : 'chemEndo', x: this.center[0], y: this.center[1], z: this.center[2], dH: this.reaction.dH });
      }
      if (k >= 1) this.finish();
    }
  }

  beginTransition(center) {
    const sim = this.sim, r = this.reaction;
    this.center = center;
    // product molecules (fresh templates) arranged around the reaction centre
    const products = [];
    for (const [id, n] of r.products) for (let i = 0; i < n; i++) products.push(moleculeFromDef(MOLECULE_BY_ID[id]));
    const ring = products.length > 1 ? 2.2 + products.length * 0.8 : 0;
    products.forEach((p, i) => {
      randomRotation(p.atoms);
      const ang = (i / products.length) * Math.PI * 2 + 0.4;
      const pc = centerOfMass(p.atoms);
      const target = [center[0] + Math.cos(ang) * ring, center[1] + (i % 2 ? 0.8 : -0.8) * (products.length > 2 ? 1 : 0), center[2] + Math.sin(ang) * ring];
      for (const a of p.atoms) { a.x += target[0] - pc[0]; a.y += target[1] - pc[1]; a.z += target[2] - pc[2]; }
    });
    // map every reactant atom to a product atom of the same element (greedy nearest)
    const src = this.reactants.flatMap((m) => m.atoms);
    const dst = products.flatMap((m) => m.atoms);
    const pairs = [];
    for (const a of src) for (const b of dst) if (a.Z === b.Z) pairs.push([Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z), a, b]);
    pairs.sort((p, q) => p[0] - q[0]);
    const usedA = new Set(), usedB = new Set(), assign = new Map();
    for (const [, a, b] of pairs) { if (usedA.has(a) || usedB.has(b)) continue; usedA.add(a); usedB.add(b); assign.set(b, a); }
    if (assign.size !== dst.length || src.length !== dst.length) {
      sim.log(`Reaction data for "${r.title}" does not balance — demonstration aborted.`, 'warn');
      this.phase = 'done';
      return;
    }
    this.map = [];
    for (const [b, a] of assign) {
      a.kin = true; a.vx = 0; a.vy = 0; a.vz = 0;
      this.map.push({ atom: a, from: [a.x, a.y, a.z], to: [b.x, b.y, b.z], template: b });
    }
    // product molecules reuse the reactant atom objects: atoms are conserved, only bonds change
    this.productMols = products.map((p) => {
      p.atoms = p.atoms.map((b) => assign.get(b));
      for (const bond of p.bonds) { bond.a = assign.get(bond.a); bond.b = assign.get(bond.b); }
      return p;
    });
    // charges come from the product templates (e.g. Na⁺ Cl⁻ after electron transfer)
    for (const [b, a] of assign) a.charge = b.charge;
    this.extraBonds = this.productMols.flatMap((p) => p.bonds.map((b) => Object.assign(b, { vis: 0 })));
    this.phase = 'transition';
    this.t = 0;
  }

  finish() {
    const sim = this.sim, r = this.reaction;
    for (const m of this.reactants) sim.removeMolecule(m);
    const energy = Math.sqrt(Math.abs(r.dH)) * (r.dH < 0 ? 0.9 : 0.25); // illustrative product speed
    for (const p of this.productMols) {
      for (const a of p.atoms) { a.kin = false; a.mol = p; }
      for (const b of p.bonds) delete b.vis;
      buildTopology(p);
      const pc = centerOfMass(p.atoms);
      const dx = pc[0] - this.center[0], dy = pc[1] - this.center[1], dz = pc[2] - this.center[2];
      const l = Math.hypot(dx, dy, dz) || 1;
      const out = [(dx / l) * energy, (dy / l) * energy, (dz / l) * energy];
      sim.molecules.push(p);
      for (const a of p.atoms) {
        a.vx = out[0] + (Math.random() - 0.5) * energy * 0.4;
        a.vy = out[1] + (Math.random() - 0.5) * energy * 0.4;
        a.vz = out[2] + (Math.random() - 0.5) * energy * 0.4;
      }
      p.radius = boundingRadius(p);
    }
    sim.markDirty();
    this.extraBonds = [];
    const productAtoms = this.productMols.flatMap((m) => m.atoms);
    this.productCounts = countsTable(productAtoms);
    const conserved = this.reactantCounts.length === this.productCounts.length
      && this.reactantCounts.every((c, i) => c.Z === this.productCounts[i].Z && c.n === this.productCounts[i].n);
    this.result = { t: sim.time, title: r.title, equation: this.equation, dH: r.dH, conserved, reactants: this.reactantCounts, products: this.productCounts, kind: 'chemical' };
    this.phase = 'done';
    sim.log(`Chemical reaction: ${this.equation} (ΔH ≈ ${r.dH > 0 ? '+' : ''}${r.dH} kJ, ${r.dH < 0 ? 'exothermic — energy released' : 'endothermic — energy absorbed'}). Atoms conserved: ${conserved ? 'yes' : 'NO'}.`, 'chem');
  }
}
