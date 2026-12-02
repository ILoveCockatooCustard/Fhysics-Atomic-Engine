// Molecular laboratory: state and actions for one molecular workspace (each Chemistry Workshop
// submode and the Sandbox own one). Owns the molecular simulation, the construction editor (with
// undo / redo), clipboard, the custom-molecule collection, scenes (library, states of matter,
// crystals, reaction demonstrations, interactive demonstrations), the launcher, measuring
// instruments and challenges. The React UI and the renderer call into it.

import { MolSim, MOL_DEFAULTS, KB } from './molSim.js';
import {
  makeAtom, makeMolecule, addAtom, addBond, removeBond, findBond, neighbors, components, arrange, buildTopology,
  moleculeFromDef, moleculeToJSON, moleculeFromJSON, moleculesFile, parseMoleculesText, checkMolecule, formula, formulaPlain, mass,
  centerOfMass, comVelocity, boundingRadius, rotateAtoms, randomRotation, distance, angleDeg, resetIds, bumpIds,
} from './molecule.js';
import { symbolOf, bondLength, massOf, vdwRadius, zOf, elementCounts, hillOrder } from './chem.js';
import { MOLECULE_LIBRARY, MOLECULE_BY_ID } from '../data/molecules.js';
import { CHEM_REACTION_BY_ID } from '../data/chemReactions.js';
import { ChemDemo } from './chemDemo.js';
import { createEnvDemo, ENV_DEMO_BY_ID } from './envDemos.js';
import { buildCrystal, CRYSTALS, coordinationOf } from './crystals.js';
import { buildMatterScene, classifyPhase, MATTER_BY_ID } from './matter.js';
import { MOL_CHALLENGES } from '../data/molChallenges.js';

const COLLECTION_KEY = 'nucleus-engine.molecules';
const CHALLENGE_KEY = 'nucleus-engine.challenges';
const UNDO_MAX = 60;
const COLLECTION_MAX = 100;
const LAUNCH_MAX = 12; // molecules per launch (uncontrolled-generation safeguard)

export const MOL_TOOLS = [
  { id: 'select', label: 'Select', icon: '⬚', hint: 'Click a molecule to select it (Shift+click adds). Drag to move it; Alt+drag rotates it.' },
  { id: 'atom', label: 'Atom', icon: '＋', hint: 'Click empty space to place an atom of the chosen element; click an atom to grow a bonded atom from it; drag an atom to move it.' },
  { id: 'bond', label: 'Bond', icon: '⟋', hint: 'Click two atoms to bond them with the chosen bond type (bonding atoms of two molecules joins them). Click a bonded pair again to change the order.' },
  { id: 'erase', label: 'Erase', icon: '✕', hint: 'Click an atom to delete it (and its bonds), or click a bond to delete just the bond.' },
  { id: 'measure', label: 'Measure', icon: '📏', hint: 'Click 2 atoms for a distance, 3 atoms for an angle (the middle click is the vertex).' },
  { id: 'aim', label: 'Aim', icon: '◎', hint: 'Move the mouse to aim the launcher (a dashed trajectory shows the path); click to launch.' },
];

export const VIEW_STYLES = [['ballstick', 'Ball-and-stick'], ['spacefill', 'Space-filling'], ['wireframe', 'Wireframe']];

const DEFAULT_VIEW = { style: 'ballstick', clouds: false, labels: false, angleLabels: false, lengthLabels: false, colorMode: 'cpk', vectors: false, trails: 0, autoRotate: false, atomScale: 1 };

function loadJSON(key, def) { try { const v = JSON.parse(localStorage.getItem(key) || 'null'); return v ?? def; } catch { return def; } }
function saveJSON(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch { return false; } }

function download(text, filename, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const csvCell = (v) => {
  const s = typeof v === 'number' ? (isFinite(v) ? String(Math.round(v * 1e4) / 1e4) : '') : String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export class MolLab {
  /**
   * One molecular workspace (Molecular, Chemistry and Sandbox modes each own one). `shared` holds
   * what belongs to the browser rather than to a workspace: My molecules and challenge progress.
   */
  constructor(ctrl, { id = 'molecular', shared = null } = {}) {
    this.ctrl = ctrl;
    this.id = id;
    this.shared = shared || MolLab.createShared();
    this.sim = new MolSim();
    this.speed = 1; // simulation speed of this workspace (Molecular / Chemistry modes)
    this.tool = 'select';
    this.element = 6;
    this.bondOrder = 1; // 1 | 2 | 3 | 'ionic'
    this.selection = new Set();
    this.selAtom = null;
    this.pendingBond = null;
    this.measure = { atoms: [] };
    this.measurements = [];
    this.undoStack = [];
    this.redoStack = [];
    this.clipboard = null;
    this.view = { ...DEFAULT_VIEW };
    this.launcher = { source: 'lib:h2o', speed: 40, count: 1, spread: 1.6, aimMode: 'mouse', targetId: null, slowMo: true };
    this.aim = { point: [0, 0, 0], origin: [-14, 2, 0], dir: [1, 0, 0], valid: false };
    this.scene = { kind: 'empty' };
    this.chem = null; // Reaction Laboratory demonstration (ChemDemo)
    this.env = null; // Interactive Demonstration (envDemos.js)
    this.demoOpts = { autoCamera: true, fx: 1, sound: true }; // playback options of this workspace's demonstrations
    this.chemHistory = [];
    this.matter = null;
    this.crystalOpts = { type: 'fcc', cells: 2, element: null };
    this.snapshotAtPlay = null;
    this.flags = { phases: new Set() };
    this.editVersion = 0;
    this.trailReset = 0;
  }

  /** Browser-wide molecular data shared by all workspaces. */
  static createShared() {
    return { collection: MolLab.prototype.loadCollection.call(null), done: new Set(loadJSON(CHALLENGE_KEY, []).filter((x) => typeof x === 'string')) };
  }

  get collection() { return this.shared.collection; }
  set collection(v) { this.shared.collection = v; }
  get done() { return this.shared.done; }
  set done(v) { this.shared.done = v; }

  // ---------------------------------------------------------------- helpers
  get molecules() { return this.sim.molecules; }
  touch() { this.editVersion++; this.sim.version++; this.ctrl.markDirty?.(); }
  notify() { this.ctrl.notify(); }
  toast(text, kind) { this.ctrl.showToast(text, kind); }
  log(text, type = 'info') { this.sim.log(text, type); }
  formulaPlain(m) { return formulaPlain(m); }
  valenceOK(m) { return !checkMolecule(m).some((w) => w.level === 'warn' || /unfilled valence/.test(w.text)); }
  selected() { return this.sim.molecules.filter((m) => this.selection.has(m.id)); }
  primary() { const s = this.selected(); return s.length ? s[s.length - 1] : null; }
  atomById(id) { return id == null ? null : this.sim.findAtom(id); }

  select(ids, add = false) {
    if (!add) this.selection.clear();
    for (const id of [].concat(ids)) if (id != null) this.selection.add(id);
    this.notify();
  }
  toggleSelect(id) { if (this.selection.has(id)) this.selection.delete(id); else this.selection.add(id); this.notify(); }
  selectAll() { this.selection = new Set(this.sim.molecules.map((m) => m.id)); this.notify(); }
  clearSelection() { this.selection.clear(); this.selAtom = null; this.pendingBond = null; this.notify(); }
  pruneSelection() { for (const id of [...this.selection]) if (!this.sim.findMolecule(id)) this.selection.delete(id); }

  setTool(t) { this.tool = t; this.pendingBond = null; if (t !== 'measure') this.measure.atoms = this.measure.atoms.slice(0, 3); this.notify(); }
  setElement(Z) { this.element = Z; if (this.tool !== 'atom') this.tool = 'atom'; this.notify(); }
  setBondOrder(o) { this.bondOrder = o; if (this.tool !== 'bond' && this.tool !== 'atom') this.tool = 'bond'; this.notify(); }
  setView(k, v) { this.view = { ...this.view, [k]: v }; if (k === 'trails') this.trailReset++; this.notify(); }
  setSetting(k, v) { this.sim.settings[k] = v; if (k === 'temperature') this.sim.ramp = null; this.sim.forcesStale = true; this.notify(); }

  // ---------------------------------------------------------------- scene (de)serialisation
  serializeScene({ velocities = true } = {}) {
    const demo = this.demo;
    const mols = this.sim.molecules.map((m) => {
      const o = moleculeToJSON(m, { velocities });
      if (demo && demo.mols.has(m)) o.demo = true; // rebuilt from the demonstration state on load
      if (m.tag) o.tag = m.tag;
      if (m.repulsiveOnly) o.rep = true;
      if (m.crystal) o.crystal = { type: m.crystal.type, cells: m.crystal.cells, element: m.crystal.element };
      m.atoms.forEach((a, i) => {
        const r = o.atoms[i];
        if (a.side) r.side = a.side;
        if (Math.abs(a.rv - vdwRadius(a.Z)) > 1e-6) r.rv = a.rv;
        if (Math.abs(a.m - massOf(a.Z)) > 1e-6) r.m = a.m;
      });
      return o;
    });
    return {
      molecules: mols,
      box: { ...this.sim.box },
      settings: { ...this.sim.settings },
      partition: this.sim.partition ? { ...this.sim.partition } : null,
      ramp: this.sim.ramp ? { ...this.sim.ramp, t0: this.sim.ramp.t0 - this.sim.time } : null,
      time: this.sim.time,
      speed: this.speed,
      scene: { ...this.scene },
      view: { ...this.view },
      chemHistory: this.chemHistory.slice(-50).map((r) => ({ id: r.id, t: r.t, title: r.title, equation: r.equation, dH: r.dH, conserved: r.conserved })),
      demo: demo ? demo.saveState() : null,
      demoOpts: { ...this.demoOpts },
    };
  }

  /** Validate a saved demonstration state (untrusted). Returns a clean copy or null. */
  static parseDemoState(d) {
    if (!d || typeof d !== 'object') return null;
    const kindOk = (d.kind === 'chem' && CHEM_REACTION_BY_ID[d.id]) || (d.kind === 'env' && ENV_DEMO_BY_ID[d.id]);
    if (!kindOk) return null;
    const options = {};
    if (d.options && typeof d.options === 'object') {
      for (const [k, v] of Object.entries(d.options).slice(0, 12)) {
        if (!/^[a-z]{1,16}$/i.test(k)) continue;
        if (typeof v === 'number' && isFinite(v)) options[k] = Math.max(-1000, Math.min(1000, v));
        else if (typeof v === 'boolean') options[k] = v;
        else if (typeof v === 'string' && /^[a-z]{1,20}$/.test(v)) options[k] = v;
      }
    }
    const inputs = (Array.isArray(d.inputs) ? d.inputs : []).slice(0, 200)
      .filter((i) => i && typeof i === 'object' && i.type === 'drop' && typeof i.T === 'number' && isFinite(i.T))
      .map((i) => ({ type: 'drop', T: Math.max(0, Math.min(3600, i.T)) }));
    return {
      kind: d.kind, id: d.id, options, inputs,
      seed: Number.isInteger(d.seed) && d.seed >= 0 && d.seed < 2 ** 32 ? d.seed : 1,
      T: typeof d.T === 'number' && isFinite(d.T) ? Math.max(0, Math.min(3600, d.T)) : 0,
    };
  }

  /** Re-create a demonstration from its saved state, exactly where it was. */
  rebuildDemo(st) {
    const opts = { seed: st.seed, options: st.options };
    const demo = st.kind === 'chem' ? new ChemDemo(this, st.id, opts) : createEnvDemo(this, st.id, opts);
    demo.inputs = st.inputs.map((i) => ({ ...i }));
    if (st.kind === 'chem') this.chem = demo; else this.env = demo;
    demo.seek(st.T);
    return demo;
  }

  /** The running demonstration of this workspace (Reaction Laboratory or Interactive Demonstration). */
  get demo() { return this.chem || this.env; }

  setDemoOpt(k, v) {
    this.demoOpts = { ...this.demoOpts, [k]: v };
    if (k === 'autoCamera' && !v && this.ctrl.renderer) this.ctrl.renderer.directorGoal = null;
    this.notify();
  }

  /** Restore a scene written by serializeScene (validated: untrusted input from files / storage). */
  restoreScene(data, { keepHistory = false } = {}) {
    if (!data || typeof data !== 'object') throw new Error('No molecular scene in the data.');
    const demoState = MolLab.parseDemoState(data.demo);
    const mols = [];
    let skipped = 0, atoms = 0;
    for (const o of Array.isArray(data.molecules) ? data.molecules.slice(0, this.sim.limits.maxMolecules) : []) {
      if (demoState && o && o.demo === true) continue; // the demonstration rebuilds its own molecules
      try {
        const m = moleculeFromJSON(o, { range: 80 });
        if (atoms + m.atoms.length > this.sim.limits.maxAtoms) { skipped++; continue; }
        if (o.tag === 'brownian') m.tag = 'brownian';
        if (o.rep === true) m.repulsiveOnly = true;
        if (m.kind === 'crystal' && o.crystal && CRYSTALS[o.crystal.type]) m.crystal = { ...o.crystal, maxCoordination: null };
        o.atoms.forEach((r, i) => {
          const a = m.atoms[i];
          if (r.side === 1 || r.side === -1) a.side = r.side;
          if (typeof r.rv === 'number' && isFinite(r.rv)) a.rv = Math.max(0.5, Math.min(8, r.rv));
          if (typeof r.m === 'number' && isFinite(r.m)) a.m = Math.max(0.5, Math.min(5000, r.m));
        });
        if (m.kind === 'crystal') m.frozen = true;
        atoms += m.atoms.length;
        mols.push(m);
      } catch { skipped++; }
    }
    this.chem = null;
    this.env = null;
    this.matter = null;
    this.sim.reset();
    const b = data.box || {};
    const num = (v, lo, hi, d) => (typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
    this.sim.box = { x: num(b.x, 4, 60, 16), y: num(b.y, 4, 60, 12), z: num(b.z, 4, 60, 12) };
    const s = data.settings || {};
    const set = { ...MOL_DEFAULTS };
    set.temperature = num(s.temperature, 0, 2000, MOL_DEFAULTS.temperature);
    set.friction = num(s.friction, 0, 10, MOL_DEFAULTS.friction);
    set.attraction = num(s.attraction, 0, 3, 1);
    set.restitution = num(s.restitution, 0, 1, 1);
    set.coulomb = num(s.coulomb, 0, 3, 1);
    set.bondStiffness = num(s.bondStiffness, 0.25, 3, 1);
    set.thermostat = typeof s.thermostat === 'boolean' ? s.thermostat : true;
    set.gravity = s.gravity === true;
    this.sim.settings = set;
    if (data.partition && typeof data.partition.x === 'number') this.sim.partition = { x: num(data.partition.x, -60, 60, 0) };
    this.sim.time = num(data.time, 0, 1e7, 0);
    if (typeof data.speed === 'number') this.speed = num(data.speed, 0.1, 10, 1);
    if (data.ramp && typeof data.ramp === 'object') this.sim.ramp = { from: num(data.ramp.from, 0, 2000, 300), to: num(data.ramp.to, 0, 2000, 300), dur: num(data.ramp.dur, 0.1, 1000, 10), t0: this.sim.time + num(data.ramp.t0, -1000, 0, 0) };
    for (const m of mols) { this.sim.molecules.push(m); for (const a of m.atoms) bumpIds(a.id, m.id); }
    this.sim.markDirty();
    if (data.scene && typeof data.scene === 'object' && typeof data.scene.kind === 'string') this.scene = { kind: data.scene.kind.slice(0, 20), id: typeof data.scene.id === 'string' ? data.scene.id.slice(0, 40) : undefined };
    if (data.view && typeof data.view === 'object') {
      const v = { ...DEFAULT_VIEW };
      for (const k of Object.keys(DEFAULT_VIEW)) if (typeof data.view[k] === typeof DEFAULT_VIEW[k]) v[k] = data.view[k];
      if (!VIEW_STYLES.some(([id]) => id === v.style)) v.style = 'ballstick';
      v.trails = Math.max(0, Math.min(60, v.trails | 0));
      v.atomScale = Math.max(0.5, Math.min(2, v.atomScale));
      this.view = v;
    }
    if (!keepHistory && Array.isArray(data.chemHistory)) {
      this.chemHistory = data.chemHistory.slice(-50).filter((r) => r && typeof r === 'object' && CHEM_REACTION_BY_ID[r.id]).map((r) => ({
        id: r.id, t: num(r.t, 0, 1e7, 0), title: CHEM_REACTION_BY_ID[r.id].title, equation: String(r.equation || '').slice(0, 200), dH: CHEM_REACTION_BY_ID[r.id].dH, conserved: r.conserved === true, kind: 'chemical',
      }));
    }
    if (data.demoOpts && typeof data.demoOpts === 'object') {
      const d = data.demoOpts;
      this.demoOpts = { autoCamera: d.autoCamera !== false, sound: d.sound !== false, fx: num(d.fx, 0, 2, 1) };
    }
    if (demoState) {
      try {
        const keepT = this.sim.time;
        const demo = this.rebuildDemo(demoState);
        if (demo.finished && demo.kind === 'chem') demo.logged = true;
        this.sim.time = keepT;
      } catch { this.chem = null; this.env = null; skipped++; }
    }
    this.pruneSelection();
    this.measure.atoms = [];
    this.trailReset++;
    this.touch();
    return { skipped, molecules: mols.length };
  }

  // ---------------------------------------------------------------- undo / redo
  pushUndo() {
    this.undoStack.push(this.serializeScene());
    if (this.undoStack.length > UNDO_MAX) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  undo() {
    if (!this.undoStack.length) { this.toast('Nothing to undo.'); return false; }
    this.redoStack.push(this.serializeScene());
    this.restoreScene(this.undoStack.pop(), { keepHistory: true });
    this.notify();
    return true;
  }

  redo() {
    if (!this.redoStack.length) { this.toast('Nothing to redo.'); return false; }
    this.undoStack.push(this.serializeScene());
    this.restoreScene(this.redoStack.pop(), { keepHistory: true });
    this.notify();
    return true;
  }

  // ---------------------------------------------------------------- placement helpers
  /** A free spot for a molecule of radius r (avoids overlapping existing molecules). */
  freeSpot(r, near = [0, 0, 0]) {
    const b = this.sim.box;
    const others = this.sim.molecules.map((m) => ({ c: centerOfMass(m.atoms), r: m.radius ?? boundingRadius(m) }));
    for (let tries = 0; tries < 80; tries++) {
      const spread = 2 + tries * 0.35;
      const p = [near[0] + (Math.random() - 0.5) * spread * 2, near[1] + (Math.random() - 0.5) * spread, near[2] + (Math.random() - 0.5) * spread * 2];
      p[0] = Math.max(-b.x + r, Math.min(b.x - r, p[0]));
      p[1] = Math.max(-b.y + r, Math.min(b.y - r, p[1]));
      p[2] = Math.max(-b.z + r, Math.min(b.z - r, p[2]));
      if (others.every((o) => Math.hypot(o.c[0] - p[0], o.c[1] - p[1], o.c[2] - p[2]) > o.r + r + 0.6)) return p;
    }
    return [near[0], near[1], near[2]];
  }

  insert(mol, { pos = null, vel = null, thermal = false, select = true, undo = true } = {}) {
    if (!this.sim.canAdd(mol.atoms.length)) {
      this.toast(`Molecule limit reached (${this.sim.limits.maxAtoms} atoms / ${this.sim.limits.maxMolecules} molecules on this graphics preset).`, 'warn');
      return false;
    }
    if (undo) this.pushUndo();
    mol.radius = boundingRadius(mol);
    const p = pos || this.freeSpot(mol.radius);
    this.sim.addMolecule(mol, { pos: p, vel, thermal });
    if (select) this.select(mol.id);
    this.touch();
    return true;
  }

  // ---------------------------------------------------------------- library & collection
  libraryEntries() { return MOLECULE_LIBRARY; }

  buildFromLibrary(id) {
    const def = MOLECULE_BY_ID[id];
    if (!def) return null;
    if (def.generator && def.generator.kind === 'crystal') {
      const m = buildCrystal(def.generator.type, { cells: def.generator.cells });
      m.libId = id;
      m.name = def.name;
      return m;
    }
    return moleculeFromDef(def);
  }

  addLibrary(id, opts = {}) {
    const mol = this.buildFromLibrary(id);
    if (!mol) return null;
    if (!mol.frozen) randomRotation(mol.atoms);
    const ok = this.insert(mol, { thermal: false, ...opts });
    if (ok) { this.log(`Added ${mol.name} (${formula(mol)}).`); this.notify(); }
    return ok ? mol : null;
  }

  loadCollection() {
    const raw = loadJSON(COLLECTION_KEY, []);
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const e of raw.slice(0, COLLECTION_MAX)) {
      if (!e || typeof e !== 'object' || typeof e.id !== 'string') continue;
      try { const m = moleculeFromJSON(e.molecule); out.push({ id: e.id.slice(0, 40), name: m.name, formula: formula(m), mass: mass(m), molecule: e.molecule, savedAt: typeof e.savedAt === 'string' ? e.savedAt.slice(0, 30) : '' }); } catch { /* skip damaged entries */ }
    }
    return out;
  }

  persistCollection() {
    const ok = saveJSON(COLLECTION_KEY, this.collection.map(({ id, molecule, savedAt }) => ({ id, molecule, savedAt })));
    if (!ok) this.toast('Could not save to browser storage (it may be full or disabled).', 'warn');
    return ok;
  }

  saveSelectedToCollection(name) {
    const m = this.primary();
    if (!m) { this.toast('Select a molecule first.'); return false; }
    if (m.kind === 'lj') { this.toast('States-of-matter particles cannot be saved as molecules.'); return false; }
    if (this.collection.length >= COLLECTION_MAX) { this.toast(`Your collection is full (${COLLECTION_MAX} molecules). Delete some first.`, 'warn'); return false; }
    if (name && name.trim()) m.name = name.trim().slice(0, 60);
    const json = moleculeToJSON(m);
    // store centred coordinates
    const c = centerOfMass(m.atoms);
    for (const a of json.atoms) { a.x = Math.round((a.x - c[0]) * 1e4) / 1e4; a.y = Math.round((a.y - c[1]) * 1e4) / 1e4; a.z = Math.round((a.z - c[2]) * 1e4) / 1e4; }
    delete json.libId;
    const entry = { id: `c${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`, name: m.name, formula: formula(m), mass: mass(m), molecule: json, savedAt: new Date().toISOString() };
    this.collection = [...this.collection, entry];
    this.persistCollection();
    this.toast(`Saved "${m.name}" (${entry.formula}) to My molecules.`);
    this.notify();
    return true;
  }

  deleteFromCollection(id) {
    this.collection = this.collection.filter((e) => e.id !== id);
    this.persistCollection();
    this.notify();
  }

  buildFromCollection(id) {
    const e = this.collection.find((x) => x.id === id);
    if (!e) return null;
    return moleculeFromJSON(e.molecule);
  }

  addFromCollection(id) {
    const mol = this.buildFromCollection(id);
    if (!mol) return null;
    const ok = this.insert(mol);
    if (ok) this.log(`Added ${mol.name} from My molecules.`);
    this.notify();
    return ok ? mol : null;
  }

  exportCollection() {
    if (!this.collection.length) { this.toast('My molecules is empty.'); return null; }
    const file = { ...moleculesFile([]), molecules: this.collection.map((e) => e.molecule) };
    const text = JSON.stringify(file, null, 1);
    download(text, 'my-molecules.json', 'application/json');
    return text;
  }

  // ---------------------------------------------------------------- construction editor
  placeAtom(pos) {
    const Z = this.element;
    const mol = makeMolecule(symbolOf(Z));
    addAtom(mol, makeAtom(Z, pos[0], pos[1], pos[2]));
    if (!this.insert(mol, { pos })) return null;
    this.selAtom = mol.atoms[0].id;
    this.log(`Placed a ${symbolOf(Z)} atom.`);
    this.notify();
    return mol.atoms[0];
  }

  /** Grow a new atom of the chosen element from `atom`, bonded with the chosen bond type. */
  growFrom(atom) {
    const mol = atom.mol;
    if (mol.frozen) { this.toast('Crystals are fixed structures — use the Crystals tab to change them.'); return null; }
    if (!this.sim.canAdd(1, 0)) { this.toast('Atom limit reached.', 'warn'); return null; }
    this.pushUndo();
    const Z = this.element;
    const type = this.bondOrder === 'ionic' ? 'ionic' : 'covalent';
    const order = type === 'ionic' ? 1 : this.bondOrder;
    const r = bondLength(atom.Z, Z, order, type);
    // direction that keeps the largest angle to the existing bonds
    const nb = neighbors(mol, atom).map((n) => { const dx = n.x - atom.x, dy = n.y - atom.y, dz = n.z - atom.z, l = Math.hypot(dx, dy, dz) || 1; return [dx / l, dy / l, dz / l]; });
    let best = [1, 0, 0], bestScore = -Infinity;
    for (let i = 0; i < 60; i++) {
      const z = Math.random() * 2 - 1, t = Math.random() * Math.PI * 2, s = Math.sqrt(1 - z * z);
      const d = [s * Math.cos(t), s * Math.sin(t), z];
      const score = nb.length ? -Math.max(...nb.map((u) => u[0] * d[0] + u[1] * d[1] + u[2] * d[2])) : -Math.abs(d[2]);
      if (score > bestScore) { bestScore = score; best = d; }
    }
    const a = addAtom(mol, makeAtom(Z, atom.x + best[0] * r, atom.y + best[1] * r, atom.z + best[2] * r));
    this.sim.clampToBox(a);
    addBond(mol, atom, a, order, type);
    if (mol.name === symbolOf(atom.Z) || mol.libId) { mol.libId = null; mol.name = 'Custom molecule'; }
    buildTopology(mol);
    this.sim.markDirty();
    this.select(mol.id);
    this.selAtom = a.id;
    this.touch();
    this.notify();
    return a;
  }

  /** Bond tool: first click picks an atom, second click bonds (merging molecules if needed). */
  bondClick(atom) {
    if (!atom) { this.pendingBond = null; this.notify(); return null; }
    if (atom.mol.frozen) { this.toast('Crystal atoms cannot be re-bonded.'); return null; }
    if (this.pendingBond == null || this.pendingBond === atom.id) { this.pendingBond = this.pendingBond === atom.id ? null : atom.id; this.notify(); return null; }
    const first = this.atomById(this.pendingBond);
    this.pendingBond = null;
    if (!first || first.mol.frozen) { this.notify(); return null; }
    this.pushUndo();
    let mol = first.mol;
    if (atom.mol !== mol) mol = this.merge(mol, atom.mol);
    const type = this.bondOrder === 'ionic' ? 'ionic' : 'covalent';
    let order = type === 'ionic' ? 1 : this.bondOrder;
    const existing = findBond(mol, first, atom);
    if (existing && existing.type === 'covalent' && type === 'covalent') order = (existing.order % 3) + 1; // bonded pair clicked again: cycle 1 → 2 → 3 → 1
    const bond = addBond(mol, first, atom, order, type);
    if (type === 'ionic' && !first.charge && !atom.charge) {
      // ionic bonding: electron transfer from the less to the more electronegative atom
      const [donor, acceptor] = this.ionicPair(first, atom);
      donor.charge = 1; acceptor.charge = -1;
    }
    mol.libId = null;
    if (/^[A-Z][a-z]?$/.test(mol.name)) mol.name = 'Custom molecule';
    buildTopology(mol);
    this.sim.markDirty();
    this.select(mol.id);
    this.touch();
    this.log(`${type === 'ionic' ? 'Ionic' : ['Single', 'Double', 'Triple'][bond.order - 1]} bond ${symbolOf(first.Z)}–${symbolOf(atom.Z)}.`);
    this.notify();
    return bond;
  }

  ionicPair(a, b) {
    const ea = this.enOf(a.Z), eb = this.enOf(b.Z);
    return ea <= eb ? [a, b] : [b, a];
  }
  enOf(Z) { const order = [3, 11, 19, 37, 55, 4, 12, 20, 38, 56]; return order.includes(Z) ? 0.9 : Z === 9 ? 4 : Z === 8 ? 3.4 : Z === 17 ? 3.2 : Z === 7 ? 3 : Z === 35 ? 3 : Z === 53 ? 2.7 : 2.2; }

  merge(target, other) {
    for (const a of other.atoms) { a.mol = target; target.atoms.push(a); }
    for (const b of other.bonds) target.bonds.push(b);
    this.sim.removeMolecule(other);
    this.selection.delete(other.id);
    target.libId = null;
    target.dirty = true;
    return target;
  }

  /** After deleting atoms / bonds, split disconnected pieces into separate molecules. */
  splitIfNeeded(mol) {
    if (!mol.atoms.length) { this.sim.removeMolecule(mol); this.selection.delete(mol.id); return []; }
    const comps = components(mol);
    if (comps.length <= 1) { buildTopology(mol); this.sim.markDirty(); return [mol]; }
    const out = [mol];
    const keep = new Set(comps[0]);
    for (let i = 1; i < comps.length; i++) {
      const part = makeMolecule(comps[i].length === 1 ? symbolOf(comps[i][0].Z) : `${mol.name} (part)`);
      const set = new Set(comps[i]);
      for (const a of comps[i]) { a.mol = part; part.atoms.push(a); }
      part.bonds = mol.bonds.filter((b) => set.has(b.a));
      buildTopology(part);
      this.sim.molecules.push(part);
      out.push(part);
    }
    mol.atoms = mol.atoms.filter((a) => keep.has(a));
    mol.bonds = mol.bonds.filter((b) => keep.has(b.a));
    mol.libId = null;
    buildTopology(mol);
    this.sim.markDirty();
    return out;
  }

  eraseAtom(atom) {
    const mol = atom.mol;
    if (mol.frozen && mol.kind === 'crystal') { this.toast('Crystal atoms cannot be deleted one by one — rebuild the crystal instead.'); return; }
    this.pushUndo();
    mol.atoms = mol.atoms.filter((a) => a !== atom);
    mol.bonds = mol.bonds.filter((b) => b.a !== atom && b.b !== atom);
    this.measure.atoms = this.measure.atoms.filter((id) => id !== atom.id);
    if (mol.atoms.length) mol.libId = null;
    this.splitIfNeeded(mol);
    this.touch();
    this.notify();
  }

  eraseBond(bond) {
    const mol = bond.a.mol;
    if (mol.frozen) { this.toast('Crystal links cannot be deleted.'); return; }
    this.pushUndo();
    removeBond(mol, bond);
    mol.libId = null;
    this.splitIfNeeded(mol);
    this.touch();
    this.notify();
  }

  moveAtom(atom, pos) {
    atom.x = pos[0]; atom.y = pos[1]; atom.z = pos[2];
    atom.vx = 0; atom.vy = 0; atom.vz = 0;
    this.sim.clampToBox(atom);
    this.sim.forcesStale = true;
    this.touch();
  }

  translateMolecules(mols, d) {
    for (const m of mols) {
      if (m.frozen && m.kind === 'crystal') continue;
      for (const a of m.atoms) { a.x += d[0]; a.y += d[1]; a.z += d[2]; a.vx = 0; a.vy = 0; a.vz = 0; this.sim.clampToBox(a); }
    }
    this.sim.forcesStale = true;
    this.touch();
  }

  rotateMolecules(mols, axis, angle) {
    for (const m of mols) {
      if (m.kind === 'lj') continue;
      rotateAtoms(m.atoms, axis, angle);
      for (const a of m.atoms) this.sim.clampToBox(a);
    }
    this.sim.forcesStale = true;
    this.touch();
  }

  rotateSelection(axisName, deg) {
    const mols = this.selected();
    if (!mols.length) { this.toast('Select a molecule to rotate.'); return; }
    this.pushUndo();
    const axis = axisName === 'x' ? [1, 0, 0] : axisName === 'y' ? [0, 1, 0] : [0, 0, 1];
    this.rotateMolecules(mols, axis, (deg * Math.PI) / 180);
    this.notify();
  }

  autoArrange() {
    const mols = this.selected().filter((m) => m.kind === 'molecule');
    const list = mols.length ? mols : this.sim.molecules.filter((m) => m.kind === 'molecule');
    if (!list.length) { this.toast('Nothing to arrange — build or add a molecule first.'); return 0; }
    this.pushUndo();
    for (const m of list) {
      arrange(m);
      for (const a of m.atoms) { a.vx = 0; a.vy = 0; a.vz = 0; this.sim.clampToBox(a); }
      m.radius = boundingRadius(m);
    }
    this.sim.markDirty();
    this.touch();
    this.log(`Auto-arranged ${list.length} molecule${list.length > 1 ? 's' : ''} (VSEPR angles, covalent bond lengths).`);
    this.notify();
    return list.length;
  }

  setAtomCharge(atom, q) {
    if (!atom || atom.mol.frozen) return;
    this.pushUndo();
    atom.charge = Math.max(-3, Math.min(3, q));
    atom.mol.dirty = true;
    this.sim.markDirty();
    this.touch();
    this.notify();
  }

  deleteSelection() {
    const mols = this.selected();
    if (!mols.length) return 0;
    this.pushUndo();
    for (const m of mols) this.sim.removeMolecule(m);
    this.selection.clear();
    this.measure.atoms = [];
    this.touch();
    this.log(`Deleted ${mols.length} molecule${mols.length > 1 ? 's' : ''}.`);
    this.notify();
    return mols.length;
  }

  clearScene() {
    this.pushUndo();
    this.sim.molecules.length = 0;
    this.sim.markDirty();
    this.sim.partition = null;
    this.chem = null;
    this.matter = null;
    this.selection.clear();
    this.measure.atoms = [];
    this.scene = { kind: 'empty' };
    this.trailReset++;
    this.touch();
    this.log('Molecular scene cleared.');
    this.notify();
  }

  renameSelection(name) {
    const m = this.primary();
    if (!m || !name.trim()) return;
    m.name = name.trim().slice(0, 60);
    this.touch();
    this.notify();
  }

  cloneMolecule(m) {
    const copy = moleculeFromJSON(moleculeToJSON(m));
    if (m.crystal) copy.crystal = { ...m.crystal };
    copy.libId = m.libId;
    copy.tag = m.tag;
    copy.repulsiveOnly = m.repulsiveOnly;
    return copy;
  }

  duplicateSelection() {
    const mols = this.selected();
    if (!mols.length) { this.toast('Select a molecule to duplicate.'); return []; }
    const total = mols.reduce((s, m) => s + m.atoms.length, 0);
    if (!this.sim.canAdd(total, mols.length)) { this.toast('Not enough room under the atom limit to duplicate.', 'warn'); return []; }
    this.pushUndo();
    const made = [];
    for (const m of mols) {
      const copy = this.cloneMolecule(m);
      const c = centerOfMass(m.atoms);
      const r = boundingRadius(m);
      this.sim.addMolecule(copy, { pos: this.freeSpot(r, [c[0] + 2 * r + 1, c[1], c[2]]) });
      made.push(copy);
    }
    this.select(made.map((m) => m.id));
    this.touch();
    this.log(`Duplicated ${made.length} molecule${made.length > 1 ? 's' : ''}.`);
    this.notify();
    return made;
  }

  copySelection() {
    const mols = this.selected();
    if (!mols.length) { this.toast('Select molecules to copy.'); return false; }
    this.clipboard = mols.map((m) => moleculeToJSON(m));
    try { navigator.clipboard?.writeText(JSON.stringify(moleculesFile(mols))).catch(() => {}); } catch { /* clipboard not permitted */ }
    this.toast(`Copied ${mols.length} molecule${mols.length > 1 ? 's' : ''}.`);
    return true;
  }

  paste() {
    if (!this.clipboard || !this.clipboard.length) { this.toast('The clipboard is empty — copy a molecule first (Ctrl+C).'); return []; }
    const mols = this.clipboard.map((o) => moleculeFromJSON(o));
    const total = mols.reduce((s, m) => s + m.atoms.length, 0);
    if (!this.sim.canAdd(total, mols.length)) { this.toast('Not enough room under the atom limit to paste.', 'warn'); return []; }
    this.pushUndo();
    for (const m of mols) {
      const c = centerOfMass(m.atoms);
      this.sim.addMolecule(m, { pos: this.freeSpot(boundingRadius(m), [c[0] + 2, c[1] + 2, c[2]]) });
    }
    this.select(mols.map((m) => m.id));
    this.touch();
    this.notify();
    return mols;
  }

  exportSelection() {
    const mols = this.selected().length ? this.selected() : this.sim.molecules.filter((m) => m.kind !== 'lj');
    if (!mols.length) { this.toast('Nothing to export.'); return null; }
    const text = JSON.stringify(moleculesFile(mols), null, 1);
    const name = mols.length === 1 ? mols[0].name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'molecule' : 'molecules';
    download(text, `${name}.json`, 'application/json');
    this.toast(`Exported ${mols.length} molecule${mols.length > 1 ? 's' : ''} as JSON.`);
    return text;
  }

  importText(text, { toCollection = false } = {}) {
    let res;
    try { res = parseMoleculesText(text, { maxAtoms: Math.max(1, this.sim.limits.maxAtoms - this.sim.atomCount()) }); } catch (err) { this.toast(`Import failed: ${err.message}`, 'warn'); return null; }
    this.pushUndo();
    const added = [];
    for (const m of res.molecules) {
      if (!this.sim.canAdd(m.atoms.length)) { res.skipped++; continue; }
      const r = boundingRadius(m);
      this.sim.addMolecule(m, { pos: this.freeSpot(r) });
      added.push(m);
      if (toCollection && this.collection.length < COLLECTION_MAX) {
        this.collection.push({ id: `c${Date.now().toString(36)}${added.length}`, name: m.name, formula: formula(m), mass: mass(m), molecule: moleculeToJSON(m), savedAt: new Date().toISOString() });
      }
    }
    if (toCollection) this.persistCollection();
    this.select(added.map((m) => m.id));
    this.touch();
    this.toast(`Imported ${added.length} molecule${added.length === 1 ? '' : 's'}${res.skipped ? ` (${res.skipped} skipped: invalid or over the limit)` : ''}.`);
    this.notify();
    return added;
  }

  importFile(file, opts) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { this.toast('Molecule file too large (max 5 MB).', 'warn'); return; }
    const reader = new FileReader();
    reader.onload = () => this.importText(String(reader.result), opts);
    reader.onerror = () => this.toast('Could not read the file.', 'warn');
    reader.readAsText(file);
  }

  // ---------------------------------------------------------------- transfer between workspaces
  /**
   * Copy (or move) molecules from this workspace into another molecular workspace. Only an
   * explicit user action calls this: workspaces never share molecules otherwise. Velocities are
   * kept; reaction-demo state is not (a transferred molecule is an ordinary molecule there).
   * Returns the molecules created in the target.
   */
  transferTo(target, { move = false, all = false } = {}) {
    if (!target || target === this) return [];
    // molecules that a running demonstration is still moving can be copied, but not moved away
    const inDemo = (m) => m.atoms.some((a) => a.kin);
    let src = (all ? this.sim.molecules : this.selected()).filter((m) => m.atoms.length);
    if (move && src.some(inDemo)) {
      src = src.filter((m) => !inDemo(m));
      if (!src.length) { this.toast('These molecules belong to a running demonstration: they can be copied, not moved.', 'warn'); return []; }
    }
    if (!src.length) { this.toast(all ? 'This workspace has no molecules to transfer.' : 'Select the molecules to transfer first.'); return []; }
    const atoms = src.reduce((s, m) => s + m.atoms.length, 0);
    if (!target.sim.canAdd(atoms, src.length)) { this.toast('Not enough room under the target workspace\'s particle limit.', 'warn'); return []; }
    target.pushUndo();
    const made = [];
    for (const m of src) {
      const copy = this.cloneMolecule(m);
      copy.demo = false;
      for (let i = 0; i < m.atoms.length; i++) {
        const a = m.atoms[i], k = a.kin ? 0 : 1; // a demonstration's display velocities are not physical
        copy.atoms[i].vx = a.vx * k; copy.atoms[i].vy = a.vy * k; copy.atoms[i].vz = a.vz * k;
        copy.atoms[i].glow = 0;
      }
      for (const b of copy.bonds) { delete b.vis; b.glow = 0; }
      const c = centerOfMass(m.atoms);
      const inside = [0, 1, 2].every((k) => Math.abs(c[k]) < [target.sim.box.x, target.sim.box.y, target.sim.box.z][k] - 1);
      const pos = inside ? c : target.freeSpot(boundingRadius(copy));
      target.sim.addMolecule(copy, { pos });
      made.push(copy);
    }
    target.selection = new Set(made.map((m) => m.id));
    target.touch();
    if (move) {
      this.pushUndo();
      for (const m of src) this.sim.removeMolecule(m);
      this.selection.clear();
      this.measure.atoms = [];
      this.touch();
    }
    const label = (id) => this.ctrl.workspaceLabel?.(id) || id;
    target.log(`Received ${made.length} molecule${made.length > 1 ? 's' : ''} from ${label(this.id)}.`);
    this.log(`${move ? 'Moved' : 'Copied'} ${made.length} molecule${made.length > 1 ? 's' : ''} to ${label(target.id)}.`);
    this.notify();
    return made;
  }

  // ---------------------------------------------------------------- camera helpers
  frameMolecules(mols) {
    const atoms = mols.flatMap((m) => m.atoms);
    if (!atoms.length || !this.ctrl.renderer) return;
    const c = centerOfMass(atoms);
    let r = 1;
    for (const a of atoms) r = Math.max(r, Math.hypot(a.x - c[0], a.y - c[1], a.z - c[2]) + a.rv * 0.5);
    this.ctrl.renderer.frameAt(c, r);
  }

  /** True while this lab is the one on screen (frame the camera only then). */
  onScreen() { return !!this.ctrl.renderer && this.ctrl.molOnly() && this.ctrl.mol === this; }
  frameScene() { if (this.onScreen()) this.ctrl.renderer.frameMolecular(this.sim.box); }

  // ---------------------------------------------------------------- scenes
  baseScene(box, settings = {}) {
    this.chem = null;
    this.env = null;
    this.matter = null;
    this.sim.reset();
    this.sim.settings = { ...MOL_DEFAULTS, ...settings };
    this.sim.box = { ...box };
    this.selection.clear();
    this.measure.atoms = [];
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.snapshotAtPlay = null;
    this.trailReset++;
    // atom / molecule ids are never reset: they stay unique across all workspaces
  }

  loadStarter() {
    this.baseScene({ x: 16, y: 11, z: 11 }, { thermostat: true, temperature: 300 });
    const mix = [['h2o', 4], ['co2', 2], ['ch4', 2], ['o2', 2], ['n2', 3], ['nh3', 1]];
    for (const [id, n] of mix) for (let i = 0; i < n; i++) {
      const m = moleculeFromDef(MOLECULE_BY_ID[id]);
      randomRotation(m.atoms);
      m.radius = boundingRadius(m);
      this.sim.addMolecule(m, { pos: this.freeSpot(m.radius, [0, 0, 0]), thermal: true });
    }
    this.scene = { kind: 'starter' };
    this.log('Molecular chamber: a gas of water, CO₂, methane, oxygen, nitrogen and ammonia at 300 K (illustrative). Press Play.');
    this.frameScene();
    this.touch();
    this.notify();
  }

  loadEmpty() {
    this.baseScene({ x: 14, y: 10, z: 10 }, { thermostat: false, temperature: 300 });
    this.scene = { kind: 'empty' };
    this.touch();
    this.notify();
  }

  /** Compound Builder: an empty, still workbench (no heat bath, no gravity) with the Atom tool ready. */
  loadBench() {
    this.baseScene({ x: 14, y: 10, z: 10 }, { thermostat: false, temperature: 0, gravity: false });
    this.scene = { kind: 'bench' };
    this.tool = 'atom';
    this.log('Compound Builder: click in the view to place atoms, click an atom to grow a bonded one. Molecules here stay still until you press Play.');
    this.frameScene();
    this.touch();
    this.notify();
  }

  loadMatter(id, { density, volume } = {}) {
    const prev = this.matterOpts || { density: 1, volume: 1 };
    const opts = { density: density ?? prev.density, volume: volume ?? prev.volume };
    this.matterOpts = opts;
    const sc = buildMatterScene(id, opts);
    if (!sc) return false;
    this.baseScene(sc.box, { thermostat: true, temperature: sc.preheat ?? sc.temperature, friction: sc.friction, attraction: 1 });
    let added = 0;
    for (const m of sc.molecules) { if (this.sim.addMolecule(m, { thermal: true })) added++; }
    if (added < sc.molecules.length) this.toast(`Particle limit: ${added} of ${sc.molecules.length} particles added (graphics preset limit).`, 'warn');
    if (sc.partition) this.sim.partition = { ...sc.partition };
    const pending = sc.ramp ? { ...sc.ramp } : null;
    if (sc.preheat) this.sim.ramp = { from: sc.preheat, to: sc.ramp ? sc.ramp.from : sc.temperature, t0: 0, dur: 3 };
    else if (pending) { this.sim.ramp = { ...pending, t0: 0 }; }
    this.matter = { id, pendingRamp: sc.preheat ? pending : null, brownian: !!sc.trackBrownian, phase: null, started: 0 };
    if (sc.preheat && !pending) this.sim.settings.temperature = sc.temperature;
    this.scene = { kind: 'matter', id };
    this.speed = sc.speed || 1;
    if (sc.trackBrownian && this.view.trails < 40) this.view = { ...this.view, trails: 40 };
    this.log(`States of matter — ${MATTER_BY_ID[id].name}: ${MATTER_BY_ID[id].about}`);
    if (!density && !volume) this.frameScene();
    this.touch();
    this.notify();
    return true;
  }

  removePartition() {
    if (!this.sim.partition) return;
    this.sim.partition = null;
    for (const a of this.sim.atoms) delete a.side;
    this.log('Partition removed: the two gases can now mix by diffusion.');
    this.touch();
    this.notify();
  }

  loadCrystal(type = this.crystalOpts.type, opts = {}) {
    const o = { ...this.crystalOpts, ...opts, type };
    this.crystalOpts = o;
    let mol;
    try { mol = buildCrystal(type, { cells: o.cells, element: o.element, maxAtoms: this.sim.limits.maxAtoms }); } catch (err) { this.toast(err.message, 'warn'); return null; }
    const r = boundingRadius(mol) + 2;
    this.baseScene({ x: Math.max(10, r), y: Math.max(10, r), z: Math.max(10, r) }, { thermostat: false, temperature: 0 });
    this.sim.addMolecule(mol, { pos: [0, 0, 0] });
    this.scene = { kind: 'crystal', id: type };
    this.select(mol.id);
    this.view = { ...this.view, autoRotate: true };
    this.log(`Crystal: ${CRYSTALS[type].name}, ${mol.atoms.length} atoms, nearest-neighbour distance ${mol.crystal.nn.toFixed(3)} Å, coordination number ${CRYSTALS[type].coordination}.`);
    if (this.onScreen()) this.frameMolecules([mol]);
    this.touch();
    this.notify();
    return mol;
  }

  /** Reaction Laboratory: load a reaction demonstration (paused at its start). */
  loadChem(id, { seed, options } = {}) {
    const r = CHEM_REACTION_BY_ID[id];
    if (!r) return false;
    const prev = this.chem && this.chem.id === id ? this.chem.options : undefined;
    this.baseScene({ x: 14, y: 9, z: 11 }, { thermostat: false, temperature: 300, restitution: 1 });
    const demo = new ChemDemo(this, id, { seed, options: options || prev });
    this.chem = demo;
    demo.start();
    this.scene = { kind: 'chem', id };
    if (demo.failed) this.toast('Not all reactant molecules fit under the particle limit.', 'warn');
    this.log(`Reaction demonstration: ${demo.equation}. Press Play to follow it step by step.`);
    if (this.onScreen() && !this.demoOpts.autoCamera) this.ctrl.renderer.frameAt(demo.center, 7 + demo.reactants.length * 0.9);
    this.touch();
    this.notify();
    return true;
  }

  /** Interactive Demonstrations: load one of the environment demonstrations (paused at its start). */
  loadEnvDemo(id, { seed, options } = {}) {
    const def = ENV_DEMO_BY_ID[id];
    if (!def) return false;
    const prev = this.env && this.env.id === id ? this.env.options : undefined;
    this.baseScene(def.box, { thermostat: false, temperature: 300, restitution: 1 });
    const demo = createEnvDemo(this, id, { seed, options: options || prev });
    this.env = demo;
    demo.start();
    this.scene = { kind: 'env', id };
    this.log(`${def.title}: ${def.equation}. Press Play to start the demonstration (simplified representation).`);
    if (this.onScreen() && !this.demoOpts.autoCamera) this.frameScene();
    this.touch();
    this.notify();
    return true;
  }

  // ---- demonstration controls (Restart, Previous / Next stage, seek, environmental controls)
  demoDo(fn) {
    const d = this.demo;
    if (!d) return;
    fn(d);
    this.ctrl.renderer?.chemFx?.clear();
    this.sim.markDirty();
    this.trailReset++;
    this.pruneSelection();
    this.touch();
    this.notify();
  }
  restartDemo() { this.demoDo((d) => d.restart()); }
  nextStage() { this.demoDo((d) => d.nextStage()); }
  prevStage() { this.demoDo((d) => d.prevStage()); }
  goStage(i) { this.demoDo((d) => d.goStage(i)); }
  seekDemo(T) { this.demoDo((d) => d.seek(T)); }
  /** Change an environmental control; `rebuild` controls restart the demonstration with the new value. */
  setDemoOption(k, v, rebuild = false) {
    const d = this.demo;
    if (!d) return;
    d.setOption(k, v);
    if (rebuild) {
      const opts = { seed: d.seed, options: { ...d.options } };
      if (d.kind === 'chem') this.loadChem(d.id, opts); else this.loadEnvDemo(d.id, opts);
      return;
    }
    this.touch();
    this.notify();
  }
  demoAction(key) {
    const d = this.demo;
    if (!d || !d.action) return;
    d.action(key);
    if (this.ctrl.state !== 'playing') this.ctrl.play();
    this.touch();
    this.notify();
  }

  reloadScene() {
    const s = this.scene;
    if (s.kind === 'starter') this.loadStarter();
    else if (s.kind === 'bench') this.loadBench();
    else if (s.kind === 'matter') this.loadMatter(s.id);
    else if (s.kind === 'crystal') this.loadCrystal(s.id);
    else if (s.kind === 'chem') this.loadChem(s.id);
    else if (s.kind === 'env') this.loadEnvDemo(s.id);
    else if (this.snapshotAtPlay) { this.restoreScene(this.snapshotAtPlay); this.snapshotAtPlay = null; }
    else this.loadEmpty();
  }

  // ---------------------------------------------------------------- transport hooks
  onPlay() { if (!this.snapshotAtPlay) this.snapshotAtPlay = this.serializeScene(); }

  onStop() {
    if (this.snapshotAtPlay) {
      const { kind, id } = this.scene;
      if (kind === 'matter') this.loadMatter(id);
      else this.restoreScene(this.snapshotAtPlay, { keepHistory: true }); // demonstrations return to the moment Play was pressed
      this.snapshotAtPlay = null;
      this.log('Stopped — molecular scene returned to its state before Play.');
    }
  }

  /** Advance the molecular world by `dt` simulated seconds. */
  step(dt) {
    const sim = this.sim;
    sim.advance(dt);
    if (this.env) {
      this.env.update(dt);
      if (this.env.events.length) { for (const ev of this.env.events) this.ctrl.chemEvent?.(ev, this); this.env.events.length = 0; }
    }
    if (this.chem) {
      this.chem.update(dt);
      if (this.chem.events.length) { for (const ev of this.chem.events) this.ctrl.chemEvent?.(ev, this); this.chem.events.length = 0; }
      if (this.chem.phase === 'done' && this.chem.result && !this.chem.logged) {
        this.chem.logged = true;
        this.chemHistory.push({ ...this.chem.result, id: this.chem.reaction.id });
        if (this.chemHistory.length > 100) this.chemHistory.shift();
      }
    }
    if (this.matter && this.matter.pendingRamp && !sim.ramp) {
      sim.ramp = { ...this.matter.pendingRamp, t0: sim.time };
      this.matter.pendingRamp = null;
    }
    if (this.matter) {
      this.matter.phaseT = (this.matter.phaseT || 0) + dt;
      if (this.matter.phaseT > 0.5) {
        this.matter.phaseT = 0;
        this.matter.phaseState = this.matter.phaseState || {};
        this.matter.phase = classifyPhase(sim, this.matter.phaseState);
        if (this.matter.phase) this.flags.phases.add(`${this.matter.id}:${this.matter.phase.label}`);
      }
    }
    for (const ev of sim.events) {
      this.ctrl.spawnMolEffect(ev);
      if (ev.launched && ev.rel >= 30) this.flags.fastHit = true;
      if (ev.launched && this.launcher.slowMo) this.ctrl.triggerSlowMo();
    }
    sim.events.length = 0;
    if (sim.settings.restitution < 0.5 && sim.collisionLog.length) {
      const last = sim.collisionLog[sim.collisionLog.length - 1];
      if (last.e < 0.5 && last.after < last.before - 1) this.flags.inelasticHit = true;
    }
    // launched molecules stop counting as "launched" after a while
    for (const m of sim.molecules) if (m.launched && sim.time - m.launchedAt > 8) m.launched = false;
  }

  // ---------------------------------------------------------------- launcher
  sourceOptions() {
    const lib = MOLECULE_LIBRARY.filter((e) => !e.generator).map((e) => [`lib:${e.id}`, `${e.name} (${e.formula})`]);
    const mine = this.collection.map((e) => [`col:${e.id}`, `★ ${e.name} (${e.formula})`]);
    return [['self', 'The selected molecule itself'], ['sel', 'Copy of the selected molecule'], ...lib, ...mine];
  }

  /** Fire the selected molecule itself from the launch point (e.g. one received from the Compound Builder). */
  launchSelf() {
    const m = this.primary();
    if (!m || m.kind !== 'molecule' || m.atoms.some((a) => a.kin)) { this.toast('Select a molecule to launch (crystals and molecules inside a running demonstration cannot be launched).'); return []; }
    this.updateAim();
    this.pushUndo();
    const c = centerOfMass(m.atoms);
    const d = this.aim.dir, L = this.launcher;
    for (const a of m.atoms) {
      a.x += this.aim.origin[0] - c[0]; a.y += this.aim.origin[1] - c[1]; a.z += this.aim.origin[2] - c[2];
      a.vx = d[0] * L.speed; a.vy = d[1] * L.speed; a.vz = d[2] * L.speed;
      this.sim.clampToBox(a);
    }
    m.launched = true;
    m.launchedAt = this.sim.time;
    if (!m.libId) this.flags.launchedOwn = true;
    this.sim.forcesStale = true;
    this.sim.counters.launched++;
    this.log(`Launched ${m.name} (${formula(m)}) at ${L.speed.toFixed(0)} Å/s (sim units).`);
    this.ctrl.audio.play('ui');
    this.touch();
    if (this.ctrl.state !== 'playing') this.ctrl.play();
    this.notify();
    return [m];
  }

  buildSource() {
    const s = this.launcher.source;
    if (s === 'sel') { const m = this.primary(); return m && m.kind !== 'crystal' ? this.cloneMolecule(m) : null; }
    if (s.startsWith('lib:')) return this.buildFromLibrary(s.slice(4));
    if (s.startsWith('col:')) return this.buildFromCollection(s.slice(4));
    return null;
  }

  setLauncher(k, v) { this.launcher = { ...this.launcher, [k]: v }; this.updateAim(); this.notify(); }

  /** Aim at a world point (from the mouse); the launch origin sits just inside the wall nearest the camera. */
  setAimPoint(p, camPos) {
    this.aim.point = p;
    this.aim.camPos = camPos;
    this.updateAim();
  }

  updateAim() {
    const b = this.sim.box;
    let target = this.aim.point;
    if (this.launcher.aimMode === 'target') {
      const t = this.sim.findMolecule(this.launcher.targetId);
      if (t) target = centerOfMass(t.atoms);
    }
    const cam = this.aim.camPos || [0, 0, 40];
    let dx = cam[0] - target[0], dy = cam[1] - target[1], dz = cam[2] - target[2];
    const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
    // distance from target to the box boundary along the camera direction
    let t = Infinity;
    for (const [d, p, h] of [[dx, target[0], b.x], [dy, target[1], b.y], [dz, target[2], b.z]]) {
      if (Math.abs(d) < 1e-6) continue;
      const tt = ((d > 0 ? h : -h) - p) / d;
      if (tt > 0) t = Math.min(t, tt);
    }
    if (!isFinite(t)) t = 10;
    const back = Math.max(2, t - 2.5);
    const origin = [target[0] + dx * back, target[1] + dy * back, target[2] + dz * back];
    // never start inside the target: if the aim point is close to the wall, step sideways
    const dir = [target[0] - origin[0], target[1] - origin[1], target[2] - origin[2]];
    const dl = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    this.aim.origin = origin;
    this.aim.dir = [dir[0] / dl, dir[1] / dl, dir[2] / dl];
    this.aim.valid = true;
  }

  /** Predicted path of the launched molecule's centre (straight line, gravity, wall bounces). */
  trajectory(points = 90) {
    const b = this.sim.box;
    const g = this.sim.settings.gravity ? 20 : 0;
    const p = [...this.aim.origin], v = this.aim.dir.map((x) => x * this.launcher.speed);
    const out = [p.slice()];
    // preview about 1.5 chamber widths of flight: the first bounce, not a tangle
    const span = 3 * Math.max(b.x, b.y, b.z);
    const dt = span / Math.max(1, this.launcher.speed) / points;
    for (let i = 0; i < points; i++) {
      v[1] -= g * dt;
      for (let k = 0; k < 3; k++) p[k] += v[k] * dt;
      const h = [b.x, b.y, b.z];
      for (let k = 0; k < 3; k++) {
        if (p[k] > h[k]) { p[k] = 2 * h[k] - p[k]; v[k] = -v[k]; }
        else if (p[k] < -h[k]) { p[k] = -2 * h[k] - p[k]; v[k] = -v[k]; }
      }
      out.push(p.slice());
    }
    return out;
  }

  setTargetFromSelection() {
    const m = this.primary();
    if (!m) { this.toast('Select the molecule you want to hit first.'); return; }
    if (this.launcher.source === 'self') { this.toast('The selected molecule is the projectile ("The selected molecule itself"). Choose another projectile first, or pick a target with "Aim at nearest other molecule".'); return; }
    this.launcher = { ...this.launcher, targetId: m.id, aimMode: 'target' };
    this.updateAim();
    this.toast(`Target: ${m.name}. The launcher now aims at its centre.`);
    this.notify();
  }

  /** Aim at the molecule nearest to the selected one (or to the launch point). */
  aimAtNearest() {
    const p = this.primary();
    const pc = p ? centerOfMass(p.atoms) : this.aim.origin;
    let best = null, bd = Infinity;
    for (const m of this.sim.molecules) {
      if (m === p || m.kind === 'lj' || !m.atoms.length) continue;
      const c = centerOfMass(m.atoms);
      const d = Math.hypot(c[0] - pc[0], c[1] - pc[1], c[2] - pc[2]);
      if (d < bd) { bd = d; best = m; }
    }
    if (!best) { this.toast('There is no other molecule to aim at — add one from the Library.'); return null; }
    this.launcher = { ...this.launcher, targetId: best.id, aimMode: 'target' };
    this.updateAim();
    this.toast(`Target: ${best.name}.`);
    this.notify();
    return best;
  }

  launch() {
    const L = this.launcher;
    if (L.source === 'self') return this.launchSelf();
    const count = Math.max(1, Math.min(LAUNCH_MAX, Math.round(L.count)));
    this.updateAim();
    const made = [];
    // perpendicular basis for spreading several molecules
    const d = this.aim.dir;
    const up = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = [d[1] * up[2] - d[2] * up[1], d[2] * up[0] - d[0] * up[2], d[0] * up[1] - d[1] * up[0]];
    const ul = Math.hypot(...u) || 1; for (let k = 0; k < 3; k++) u[k] /= ul;
    const w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    for (let i = 0; i < count; i++) {
      const mol = this.buildSource();
      if (!mol) { this.toast(L.source === 'sel' ? 'Select a molecule to launch copies of it (or choose one from the list).' : 'That molecule is not available.'); break; }
      if (!this.sim.canAdd(mol.atoms.length)) { this.toast(`Launch stopped: particle limit reached (${made.length} launched).`, 'warn'); break; }
      randomRotation(mol.atoms);
      const ang = (i / count) * Math.PI * 2, rad = count > 1 ? L.spread * (1 + Math.floor(i / 6)) : 0;
      const pos = this.aim.origin.map((x, k) => x + (u[k] * Math.cos(ang) + w[k] * Math.sin(ang)) * rad - d[k] * (i % 2) * 1.5);
      const vel = d.map((x) => x * L.speed);
      mol.launched = true;
      mol.launchedAt = this.sim.time;
      mol.name = mol.name.replace(/ \(launched\)$/, '');
      this.sim.addMolecule(mol, { pos, vel });
      made.push(mol);
    }
    if (made.length) {
      this.sim.counters.launched += made.length;
      this.log(`Launched ${made.length}× ${made[0].name} at ${L.speed.toFixed(0)} Å/s (sim units).`);
      this.ctrl.audio.play('ui');
      this.touch();
      if (this.ctrl.state !== 'playing') this.ctrl.play();
    }
    this.notify();
    return made;
  }

  // ---------------------------------------------------------------- measuring instruments
  measureClick(atom) {
    if (!atom) { this.measure.atoms = []; this.notify(); return; }
    const list = this.measure.atoms;
    if (list.length >= 3 || (list.length && list[list.length - 1] === atom.id)) list.length = 0;
    list.push(atom.id);
    const info = this.measureInfo();
    if (info && info.kind === 'angle') {
      const atoms = list.map((id) => this.atomById(id));
      if (atoms.every(Boolean) && atoms[1].Z === 8 && atoms[0].Z === 1 && atoms[2].Z === 1 && atoms[1].mol.atoms.length === 3 && Math.abs(info.value - 104.5) <= 3) this.flags.waterAngle = true;
    }
    if (atom.mol.kind === 'crystal' && atom.mol.crystal && atom.mol.crystal.type === 'diamond' && coordinationOf(atom.mol, atom) === 4) this.flags.inspectedDiamond = true;
    this.notify();
  }

  inspectAtom(atom) {
    this.selAtom = atom ? atom.id : null;
    if (atom && atom.mol.kind === 'crystal' && atom.mol.crystal && atom.mol.crystal.type === 'diamond' && coordinationOf(atom.mol, atom) === 4) this.flags.inspectedDiamond = true;
  }

  measureInfo() {
    const atoms = this.measure.atoms.map((id) => this.atomById(id)).filter(Boolean);
    if (atoms.length === 2) return { kind: 'distance', value: distance(atoms[0], atoms[1]), unit: 'Å', atoms };
    if (atoms.length === 3) return { kind: 'angle', value: angleDeg(atoms[0], atoms[1], atoms[2]), unit: '°', atoms };
    if (atoms.length === 1) return { kind: 'atom', atoms };
    return null;
  }

  stats() {
    const sim = this.sim;
    const T = sim.temperature();
    const hist = sim.history;
    let rate = 0;
    if (hist.length > 10) { const a = hist[hist.length - 11], b = hist[hist.length - 1]; rate = (b.coll - a.coll) / Math.max(1e-6, b.t - a.t); }
    return {
      T, targetT: sim.targetTemperature(), P: sim.pressure, Pideal: sim.idealPressure(), KE: sim.energy.KE, PE: sim.energy.PE, E: sim.energy.KE + sim.energy.PE,
      heat: sim.energy.heat, collisions: sim.counters.collisions, rate, molecules: sim.molecules.length, atoms: sim.atomCount(), volume: sim.volume(), time: sim.time,
    };
  }

  recordMeasurement() {
    const info = this.measureInfo();
    const s = this.stats();
    const row = { t: this.sim.time, T: s.T, P: s.P, collisions: s.collisions };
    if (info && info.kind === 'distance') Object.assign(row, { type: 'distance', value: info.value, unit: 'Å', atoms: info.atoms.map((a) => symbolOf(a.Z)).join('–') });
    else if (info && info.kind === 'angle') Object.assign(row, { type: 'angle', value: info.value, unit: 'deg', atoms: info.atoms.map((a) => symbolOf(a.Z)).join('–') });
    else {
      const m = this.primary();
      if (m) { const v = comVelocity(m.atoms); Object.assign(row, { type: 'molecule speed', value: Math.hypot(...v), unit: 'Å/s (sim)', atoms: `${m.name} ${formula(m)} ${mass(m).toFixed(3)} u` }); }
      else Object.assign(row, { type: 'temperature', value: s.T, unit: 'K (illustrative)', atoms: '' });
    }
    this.measurements.push(row);
    if (this.measurements.length > 2000) this.measurements.shift();
    this.notify();
    return row;
  }

  clearMeasurements() { this.measurements = []; this.sim.history.length = 0; this.notify(); }

  measurementCSV() {
    const lines = [];
    lines.push('# Nucleus Engine 4.1.0 molecular measurements — simulation units (illustrative). Lengths in angstrom; temperature in illustrative kelvin (kB = 1); pressure, energy in sim units.');
    lines.push('section,t_s,temperature_K,pressure_sim,ideal_pressure_sim,kinetic_energy,potential_energy,total_energy,collisions');
    const V = this.sim.volume();
    for (const h of this.sim.history) {
      const ideal = (this.sim.mobileMolecules() * KB * h.T) / V;
      lines.push(['series', h.t, h.T, h.P, ideal, h.KE, h.PE, h.E, h.coll].map(csvCell).join(','));
    }
    lines.push('');
    lines.push('section,t_s,type,value,unit,atoms_or_molecule,temperature_K,pressure_sim,collisions');
    for (const m of this.measurements) lines.push(['measurement', m.t, m.type, m.value, m.unit, m.atoms, m.T, m.P, m.collisions].map(csvCell).join(','));
    return lines.join('\n');
  }

  exportCSV() {
    const text = this.measurementCSV();
    download(text, `molecular-measurements-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`, 'text/csv');
    this.flags.csvExported = this.measurements.length > 0 || this.flags.csvExported;
    this.toast(`Exported ${this.sim.history.length} samples and ${this.measurements.length} measurements as CSV.`);
    return text;
  }

  // ---------------------------------------------------------------- challenges
  challenges() { return MOL_CHALLENGES; }

  evaluateChallenges() {
    let changed = false;
    for (const c of MOL_CHALLENGES) {
      if (this.done.has(c.id)) continue;
      let ok = false;
      try { ok = !!c.check(this); } catch { ok = false; }
      if (ok) { this.done.add(c.id); changed = true; this.toast(`🎯 Challenge complete: ${c.title}`); }
    }
    if (changed) saveJSON(CHALLENGE_KEY, [...this.done]);
  }

  resetChallenges() { this.done = new Set(); saveJSON(CHALLENGE_KEY, []); this.flags = { phases: new Set() }; this.notify(); }

  // ---------------------------------------------------------------- inspector data
  atomInfo(atom) {
    if (!atom) return null;
    const mol = atom.mol;
    const bonds = mol.bonds.filter((b) => b.a === atom || b.b === atom);
    return {
      symbol: symbolOf(atom.Z), Z: atom.Z, charge: atom.charge, mass: atom.m, speed: Math.hypot(atom.vx, atom.vy, atom.vz),
      bonds: bonds.map((b) => ({ other: b.a === atom ? b.b : b.a, order: b.order, type: b.type, length: distance(b.a, b.b), r0: b.r0 })),
      coordination: mol.kind === 'crystal' ? coordinationOf(mol, atom) : null,
    };
  }

  elementCountsOf(mol) {
    const counts = elementCounts(mol.atoms.map((a) => a.Z));
    return hillOrder(counts).map((Z) => [symbolOf(Z), counts.get(Z)]);
  }

  formula(m) { return formula(m); }
  mass(m) { return mass(m); }
  check(m) { return checkMolecule(m); }
  zOf(s) { return zOf(s); }
}
