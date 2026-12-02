// Application controller: owns the simulation, renderer, audio, timeline and replay log, runs the
// main loop, and exposes the actions used by the React UI. UI components subscribe for updates.
//
// Every change to the physical scene goes through `perform(action)`. Actions are recorded with the
// physics-step index at which they happened, which makes runs replayable bit for bit (see replay.js).

import { Simulation, DEFAULT_SETTINGS, DISPLAY_KEYS, K_COULOMB, SOFTENING, BOX } from '../physics/simulation.js';
import { SceneRenderer } from '../render/renderer.js';
import { SoundFX } from '../audio/sound.js';
import { PRESET_BY_ID } from '../data/presets.js';
import { ELEMENT_BY_Z, nuclideLabel } from '../data/elements.js';
import { refreshAtom, nuclearRadius, isRadiation, setNextId, getNextId } from '../physics/bodies.js';
import { isPlausible, stableZ } from '../physics/nuclear.js';
import { setSeed, newSeed, setRngState, getRngState } from '../physics/random.js';
import { Timeline, FRAME_INTERVAL } from './timeline.js';
import { RunLog, stateHash } from './replay.js';
import { buildExperiment, downloadJSON, parseExperiment, parseNuclearBlock, parseCamera, parseMeta, encodeShare, decodeShare } from './experiment.js';
import { LIBRARY_BY_ID } from '../data/library.js';
import { STAGES, SHOWCASE_INTERVAL } from '../data/stellar.js';
import { MolLab } from '../molecular/molLab.js';

export const VERSION = '4.1.0';
/** Controller fields that make up one nuclear world (swapped as a whole between workspaces). */
const NUC_FIELDS = ['sim', 'timeline', 'run', 'replay', 'lastReplay', 'snapshotAtPlay', 'playback', 'seed', 'selectedId', 'follow',
  'presetId', 'stellar', 'demo', 'meta', 'objectiveDone', 'seenReactions', 'track', 'viewScale'];
/** Simulation modes. Nuclear and molecular physics are separate models; Sandbox runs both side by side. */
export const MODES = [
  { id: 'nuclear', label: 'Nuclear', icon: '⚛', title: 'Nuclear Physics — nuclei, fusion, fission and radioactive decay' },
  { id: 'chemistry', label: 'Chemistry', icon: '⚗', title: 'Chemistry Workshop — molecular physics, compound builder, reactions, interactive demonstrations, states of matter and crystallography' },
  { id: 'sandbox', label: 'Sandbox', icon: '∞', title: 'Free Sandbox — the nuclear and molecular worlds side by side (separate physics models)' },
];
/** The six submodes of the Chemistry Workshop (4.1). Each has its own workspace. */
export const CHEM_SUBMODES = [
  { id: 'molecular', label: 'Molecular Physics', short: 'Physics', icon: '⌬', desc: 'Launch molecules at each other: collisions, energy transfer, heat bath, measurements.' },
  { id: 'builder', label: 'Compound Builder', short: 'Builder', icon: '✎', desc: 'Build molecules atom by atom, check them, save them — or send them to Molecular Physics.' },
  { id: 'reactions', label: 'Reaction Laboratory', short: 'Reactions', icon: '⚗', desc: 'Ten balanced reactions, step by step: bonds breaking and forming, energy and atom counts.' },
  { id: 'demos', label: 'Interactive Demonstrations', short: 'Demos', icon: '🌿', desc: 'Photosynthesis, respiration, neutralisation, dissolving, precipitation, crystallisation, evaporation.' },
  { id: 'matter', label: 'States of Matter', short: 'Matter', icon: '❄', desc: 'Solid, liquid and gas; melting, boiling, diffusion and Brownian motion.' },
  { id: 'crystal', label: 'Crystallography', short: 'Crystals', icon: '◈', desc: 'Crystal lattices — cubic metals, salt, diamond, graphite — with spacing and coordination.' },
];
export const SUB_IDS = CHEM_SUBMODES.map((s) => s.id);
const MODE_IDS = MODES.map((m) => m.id);
/** Every workspace: Nuclear, the six Chemistry submodes and the Sandbox. */
export const WS_IDS = ['nuclear', ...SUB_IDS, 'sandbox'];
const LAB_IDS = [...SUB_IDS, 'sandbox'];
const DEFAULT_TABS = {
  nuclear: { leftTab: 'spawn', rightTab: 'inspect' },
  molecular: { leftTab: 'launch', rightTab: 'minspect' },
  builder: { leftTab: 'mbuild', rightTab: 'minspect' },
  reactions: { leftTab: 'chem', rightTab: 'stage' },
  demos: { leftTab: 'demos', rightTab: 'stage' },
  matter: { leftTab: 'matter', rightTab: 'measure' },
  crystal: { leftTab: 'crystal', rightTab: 'minspect' },
  sandbox: { leftTab: 'mlib', rightTab: 'minspect' },
};
/** Which Chemistry submode a molecular scene belongs to (used to migrate 4.0.x session files). */
const SCENE_HOME = { chem: 'reactions', env: 'demos', matter: 'matter', crystal: 'crystal', bench: 'builder', starter: 'molecular', empty: 'molecular' };
const RECOVERY_KEY = 'nucleus-engine.recovery';
const RECOVERY_MAX = 3.5e6; // characters
const AUTOSAVE_INTERVAL = 5000; // ms
const SLOWMO_EVENTS = new Set(['fusion', 'fission']);
const FRAME_HISTORY = 240;
const TRACK_MAX = 240;
const PREFS_KEY = 'nucleus-engine.prefs';
const VISUAL_ONLY = new Set(['sound', 'volume', 'cloudChamber']); // not recorded in the replay log
const DEFAULT_PREFS = { uiScale: 1, highContrast: false, reducedMotion: false, largeText: false, tutorialDone: false, molTutorialDone: false };

/**
 * Direction for a user / automation input. Inputs are recorded inside their action, so they use the
 * browser's random source — drawing from the seeded physics generator here would desynchronise replays.
 */
function inputDir() {
  const z = Math.random() * 2 - 1, t = Math.random() * Math.PI * 2, r = Math.sqrt(1 - z * z);
  return [r * Math.cos(t), r * Math.sin(t), z];
}

function loadPrefs() {
  const p = { ...DEFAULT_PREFS };
  try {
    const s = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    if (typeof s.uiScale === 'number' && s.uiScale >= 0.75 && s.uiScale <= 1.6) p.uiScale = s.uiScale;
    for (const k of ['highContrast', 'reducedMotion', 'largeText', 'tutorialDone', 'molTutorialDone']) if (typeof s[k] === 'boolean') p[k] = s[k];
    if (!('reducedMotion' in s) && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) p.reducedMotion = true;
  } catch { /* storage unavailable */ }
  return p;
}

export class Controller {
  constructor() {
    this.sim = new Simulation();
    this.audio = new SoundFX();
    this.timeline = new Timeline();
    this.renderer = null;
    this.state = 'stopped'; // 'stopped' | 'playing' | 'paused'
    this.playback = 0; // timeline playback direction while reviewing: -1 rewind, +1 replay, 0 none
    this.snapshotAtPlay = null;
    this.run = null; // RunLog of the current run (from Play until Stop / reset)
    this.replay = null; // active deterministic replay
    this.lastReplay = null; // { ok, hash, steps }
    this.seed = 20251;
    this.selectedId = null;
    this.follow = false;
    this.selection = { Z: 1, A: 2, isomer: false, ionized: false, electrons: undefined };
    this.builder = { Z: 6, N: 6, e: 6, motion: 'thermal' };
    this.graphics = 'high';
    this.presetId = 'empty';
    this.log = [];
    this.listeners = new Set();
    this.fps = 0;
    this.frames = 0;
    this.fpsT = 0;
    this.slowMo = { t: 0, cooldown: 0 };
    this.timeScale = 1;
    this.uiT = 0;
    this.version = 0;
    this.lastFrame = 0;
    this.raf = 0;
    this.cinematic = false;
    this.directorT = 0;
    this.perfOpen = false;
    this.toast = null;
    this.demo = null; // { title, pendingDecay: {at, id, mode} }
    this.stellar = null; // { index, nextT, k }
    this.meta = null; // experiment description & objectives
    this.objectiveDone = new Set();
    this.viewScale = 'chamber'; // 'chamber' | 'atomic' | 'nuclear'
    this.prefs = loadPrefs();
    this.tutorial = { open: false, step: 0, kind: 'nuclear' };
    this.announcement = { text: '', t: 0 };
    this.seenReactions = 0;
    this.editorOpen = false;
    this.ui = { leftTab: 'spawn', rightTab: 'inspect' };
    // performance monitoring
    this.perf = { frameMs: new Float32Array(FRAME_HISTORY), head: 0, count: 0, physMs: 0, renderMs: 0, subSteps: 0 };
    this.track = { id: null, data: [], lastT: -1 };
    this.loop = this.loop.bind(this);
    this.recordStep = (dt) => { if (this.run) this.run.recordStep(dt); };
    // one independent workspace per mode / Chemistry submode (see "workspaces" below)
    this.mode = 'nuclear';
    this.sub = 'molecular'; // the Chemistry submode shown when Chemistry is selected
    this.timeline.onCapture = this.captureHook();
    const shared = MolLab.createShared();
    const ws = (id, hasNuclear, hasLab) => ({
      id, hasNuclear, lab: hasLab ? new MolLab(this, { id, shared }) : null, nuc: null,
      state: 'stopped', log: [], ui: { ...DEFAULT_TABS[id] }, camera: null, initialized: id === 'nuclear',
    });
    this.workspaces = Object.fromEntries(WS_IDS.map((id) => [id, ws(id, id === 'nuclear' || id === 'sandbox', id !== 'nuclear')]));
    this.workspaces.sandbox.nuc = this.freshNuclearState();
    this.nucOwner = 'nuclear'; // whose nuclear world is currently loaded into this controller's fields
    this.recovery = null; // { savedAt, mode, text } offered after a reload
    this.recoveryDirty = false;
    this.lastAutosave = 0;
    this.challengeT = 0;
    this.applyPrefs();
  }

  // ---------------------------------------------------------------- simulation modes
  nuclearActive() { return this.mode === 'nuclear' || this.mode === 'sandbox'; }
  molecularActive() { return this.mode !== 'nuclear'; }
  molOnly() { return this.mode === 'chemistry'; }

  // ---------------------------------------------------------------- workspaces (4.0.1, extended in 4.1)
  //
  // Every mode — and every Chemistry Workshop submode — owns an independent workspace:
  //   Nuclear → a nuclear world
  //   Chemistry › Molecular Physics, Compound Builder, Reaction Laboratory, Interactive Demonstrations,
  //               States of Matter, Crystallography → one molecular lab each
  //   Sandbox → its own nuclear world + its own molecular lab
  // A nuclear world is the set of NUC_FIELDS (simulation, timeline, replay log, pending demo decays,
  // stellar timers, selection, seed …) plus the global random-number state and particle-id counter.
  // Only the active one lives in this controller's fields; the others are stored as whole objects in
  // their workspace (swapped, never copied, so a restored state is exact). Each workspace also keeps
  // its own run state, event log, panel tabs and camera. Only the active workspace is ever stepped,
  // so inactive ones cannot advance, react or fire scheduled events.

  /** Id of the active workspace: 'nuclear', 'sandbox' or the Chemistry submode. */
  get wsId() { return this.mode === 'chemistry' ? this.sub : this.mode; }

  /** The molecular lab of the active workspace (Molecular Physics' lab while in Nuclear mode). */
  get mol() { const ws = this.workspaces[this.wsId]; return (ws && ws.lab) || this.workspaces.molecular.lab; }

  workspace(id = this.wsId) { return this.workspaces[id]; }
  labs() { return LAB_IDS.map((id) => this.workspaces[id].lab); }
  /** Human-readable name of a workspace, e.g. "Chemistry › Reaction Laboratory". */
  workspaceLabel(id) {
    const s = CHEM_SUBMODES.find((x) => x.id === id);
    if (s) return `Chemistry › ${s.label}`;
    const m = MODES.find((x) => x.id === id);
    return m ? m.label : id;
  }
  workspaceIcon(id) { const s = CHEM_SUBMODES.find((x) => x.id === id) || MODES.find((x) => x.id === id); return s ? s.icon : '•'; }

  captureHook() { return (f) => { f.actionCount = this.run ? this.run.actions.length : 0; }; }

  freshNuclearState() {
    const sim = new Simulation();
    if (this.sim) sim.limits = { ...this.sim.limits };
    const timeline = new Timeline();
    timeline.onCapture = this.captureHook();
    return {
      sim, timeline, run: null, replay: null, lastReplay: null, snapshotAtPlay: null, playback: 0, seed: 20251,
      selectedId: null, follow: false, presetId: 'empty', stellar: null, demo: null, meta: null, objectiveDone: new Set(),
      seenReactions: 0, track: { id: null, data: [], lastT: -1 }, viewScale: 'chamber', rngState: 20251, nextId: 1,
    };
  }

  captureNuclear() {
    const st = {};
    for (const k of NUC_FIELDS) st[k] = this[k];
    st.rngState = getRngState();
    st.nextId = getNextId();
    return st;
  }

  /** Load workspace `to`'s nuclear world into the controller (storing the current owner's). */
  swapNuclear(to) {
    if (this.nucOwner === to) return;
    this.workspaces[this.nucOwner].nuc = this.captureNuclear();
    const st = this.workspaces[to].nuc;
    for (const k of NUC_FIELDS) this[k] = st[k];
    setRngState(st.rngState);
    setNextId(st.nextId);
    this.workspaces[to].nuc = null;
    this.nucOwner = to;
    for (const b of this.sim.bodies) b.visual = undefined; // render caches depend on the graphics preset
    if (this.renderer) { this.renderer.sim = this.sim; this.renderer.clearEffects(); this.renderer.clearTracks(); }
  }

  /**
   * Run `fn` with workspace `id`'s nuclear world loaded (and its run state and log), then put
   * everything back. Used to load / clear a workspace that is not the active one.
   */
  withNuclear(id, fn) {
    const ws = this.workspaces[id];
    const owner = this.nucOwner;
    const active = id === this.mode;
    const keep = { state: this.state, log: this.log };
    if (!active) { this.state = ws.state; this.log = ws.log || []; }
    this.swapNuclear(id);
    try { return fn(); } finally {
      if (!active) { ws.state = this.state === 'playing' ? 'paused' : this.state; ws.log = this.log; this.state = keep.state; this.log = keep.log; }
      this.swapNuclear(owner);
    }
  }

  /** Source for saving a workspace's nuclear world (active or stored). */
  nuclearSource(id) {
    const ws = this.workspaces[id];
    const live = this.nucOwner === id;
    const st = live ? this : ws.nuc;
    return { sim: st.sim, meta: st.meta, seed: st.seed, rngState: live ? getRngState() : st.rngState, presetId: st.presetId, selectedId: st.selectedId, camera: this.cameraOf(id) };
  }

  cameraOf(id) { return id === this.wsId && this.renderer ? this.renderer.cameraState() : this.workspaces[id].camera; }

  /** Remember the active workspace's run state, log, tabs and camera. */
  stashActive() {
    const ws = this.workspaces[this.wsId];
    ws.state = this.state === 'playing' ? 'paused' : this.state;
    ws.log = this.log;
    ws.ui = { ...this.ui };
    if (this.renderer) {
      ws.camera = this.renderer.cameraState();
      ws.near = this.renderer.camera.near;
      ws.minDistance = this.renderer.controls.minDistance;
    }
  }

  /** Make `mode`'s workspace the live one (its world, run state, log, tabs and camera). */
  enterWorkspace(mode) {
    const ws = this.workspaces[mode];
    if (ws.hasNuclear) this.swapNuclear(mode);
    this.state = ws.state === 'playing' ? 'paused' : ws.state;
    this.log = ws.log || [];
    this.ui = ws.ui ? { ...ws.ui } : { ...DEFAULT_TABS[mode] };
    if (!ws.initialized) this.initWorkspace(mode);
    // each submode offers only its own tools (editing in the Compound Builder, the launcher in Molecular Physics)
    if (ws.lab && mode !== 'sandbox') {
      const allowed = mode === 'builder' ? ['select', 'atom', 'bond', 'erase', 'measure'] : mode === 'molecular' ? ['select', 'measure', 'aim'] : ['select', 'measure'];
      if (!allowed.includes(ws.lab.tool)) ws.lab.tool = 'select';
    }
    const R = this.renderer;
    if (R) {
      R.sim = this.sim;
      R.clearEffects();
      R.clearTracks();
      R.mol.trails.clear();
      R.mol.hover = null;
      if (ws.camera) {
        R.setCameraState(ws.camera);
        if (ws.near) { R.camera.near = ws.near; R.camera.updateProjectionMatrix(); }
        if (ws.minDistance) R.controls.minDistance = ws.minDistance;
      } else if (ws.lab && mode !== 'sandbox') {
        R.frameMolecular(ws.lab.sim.box, { animate: false });
        if (mode === 'reactions') R.frameAt(ws.lab.chem ? ws.lab.chem.center : [0, 0, 0], 10);
      } else R.resetCamera();
      R.directorGoal = null;
      R.applyShadows();
    }
  }

  /** First visit: give the workspace its starting scene. */
  initWorkspace(id) {
    const ws = this.workspaces[id];
    ws.initialized = true;
    const lab = ws.lab;
    if (id === 'molecular') lab.loadStarter();
    else if (id === 'builder') lab.loadBench();
    else if (id === 'reactions') lab.loadChem('water');
    else if (id === 'demos') lab.loadEnvDemo('photosynthesis');
    else if (id === 'matter') lab.loadMatter('melting');
    else if (id === 'crystal') lab.loadCrystal('nacl', { cells: 2 });
    else if (id === 'sandbox') {
      this.loadPreset('fusion');
      lab.loadStarter();
    }
    this.state = 'stopped';
  }

  /** 'nuclear' | 'chemistry' (last submode) | 'sandbox' | a Chemistry submode id → workspace id (or null). */
  resolveWs(target) {
    if (SUB_IDS.includes(target)) return target;
    if (target === 'chemistry') return this.sub;
    if (target === 'nuclear' || target === 'sandbox') return target;
    return null;
  }

  /** Switch mode or Chemistry submode. The workspace you leave is paused and kept exactly as it is. */
  setMode(target, { silent = false } = {}) {
    const id = this.resolveWs(target);
    if (!id || id === this.wsId) return;
    // the old workspace stops here: nothing it scheduled can run while it is inactive
    if (this.state === 'playing' || this.replay || this.playback) this.pause();
    const audio = { sound: this.sim.settings.sound, volume: this.sim.settings.volume };
    this.stashActive();
    this.slowMo.t = 0; this.slowMo.cooldown = 0; this.timeScale = 1; this.directorT = 0;
    if (this.renderer) { this.renderer.cancelCamAnim(); if (this.renderer.chemFx) this.renderer.chemFx.clear(); }
    if (SUB_IDS.includes(id)) { this.mode = 'chemistry'; this.sub = id; } else this.mode = id;
    this.enterWorkspace(id);
    Object.assign(this.sim.settings, audio); // sound is a preference, not part of a workspace
    if (!silent) {
      const ws = this.workspaces[id];
      const sub = CHEM_SUBMODES.find((x) => x.id === id);
      const title = sub ? `Chemistry Workshop › ${sub.label} — ${sub.desc}` : MODES.find((x) => x.id === id).title;
      this.log.unshift({ t: this.molOnly() ? this.mol.sim.time : this.sim.time, text: `${title} ${ws.state === 'paused' ? 'Workspace restored (paused) — press Play to continue.' : 'Press Play to start.'}`, type: 'info', id: Math.random() });
      this.showToast(`${this.workspaceIcon(id)} ${this.workspaceLabel(id)}`);
      if (id !== 'nuclear' && !this.prefs.molTutorialDone && !this.noTutorial) this.tutorial = { open: true, step: 0, kind: 'mol' };
    }
    this.markDirty();
    this.notify();
  }

  /** Switch the Chemistry Workshop submode (opens Chemistry if needed). */
  setSub(id) { if (SUB_IDS.includes(id)) this.setMode(id); }

  /** One-line status of a workspace (for the Workspaces panel). */
  workspaceSummary(id) {
    const ws = this.workspaces[id];
    const active = id === this.wsId;
    const state = active ? this.state : ws.state;
    const nucSim = !ws.hasNuclear ? null : this.nucOwner === id ? this.sim : ws.nuc && ws.nuc.sim;
    const lab = ws.lab;
    const demo = lab && lab.demo;
    return {
      id, active, initialized: ws.initialized, state,
      particles: nucSim ? nucSim.bodies.filter((b) => !b.dead).length : null,
      nuclearTime: nucSim ? nucSim.time : null,
      molecules: lab ? lab.sim.molecules.length : null,
      atoms: lab ? lab.sim.atomCount() : null,
      molTime: lab ? lab.sim.time : null,
      chem: demo ? `${demo.title}${demo.finished ? ' (complete)' : ` — ${demo.stage.title}`}` : null,
    };
  }

  /** Copy or move molecules from the active workspace to another molecular workspace. */
  transferMolecules(targetId, { move = false, all = false } = {}) {
    const src = this.workspaces[this.wsId].lab;
    const target = this.workspaces[targetId] && this.workspaces[targetId].lab;
    if (!src || !target || target === src) { this.showToast('Molecules can only be transferred between the Chemistry submodes and the Sandbox.', 'warn'); return []; }
    if (!this.workspaces[targetId].initialized) { this.workspaces[targetId].initialized = true; target.loadEmpty(); }
    const made = src.transferTo(target, { move, all });
    if (made.length) this.showToast(`${move ? 'Moved' : 'Copied'} ${made.length} molecule${made.length > 1 ? 's' : ''} to ${this.workspaceLabel(targetId)}.`);
    this.drainMolLogs();
    this.markDirty();
    return made;
  }

  /**
   * Build → launch: copy the selected molecules into Molecular Physics, switch there and get the
   * launcher ready to fire the (first) received molecule at the nearest other molecule.
   */
  sendToMolecularPhysics() {
    const src = this.workspaces[this.wsId].lab;
    if (!src || this.wsId === 'molecular') return [];
    if (!src.selected().length) { this.showToast('Select the molecule you built first (Select tool, or click it in the Inspect tab).'); return []; }
    const made = this.transferMolecules('molecular');
    if (!made.length) return made;
    this.setMode('molecular');
    const lab = this.mol;
    lab.selection = new Set([made[0].id]);
    lab.launcher = { ...lab.launcher, source: 'self', aimMode: 'mouse', targetId: null };
    lab.aimAtNearest();
    lab.setTool('aim');
    this.setTab('leftTab', 'launch');
    this.showToast(`${made[0].name} is ready to launch: aim with the mouse (or at the target) and click — or press 🚀 Launch.`);
    return made;
  }

  /** Clear All Workspaces (the UI asks for confirmation first). */
  clearAllWorkspaces() {
    if (this.state === 'playing' || this.replay || this.playback) this.pause();
    this.stashActive();
    for (const id of ['nuclear', 'sandbox']) this.withNuclear(id, () => { this.loadPreset('empty'); this.meta = null; this.log = []; });
    for (const lab of this.labs()) {
      lab.loadEmpty();
      lab.chemHistory = [];
      lab.measurements = [];
      lab.clipboard = null;
      lab.flags = { phases: new Set() };
    }
    for (const ws of Object.values(this.workspaces)) { ws.state = 'stopped'; ws.log = []; ws.camera = null; ws.initialized = true; ws.ui = { ...DEFAULT_TABS[ws.id] }; }
    this.enterWorkspace(this.wsId);
    this.showToast(`All ${WS_IDS.length} workspaces were cleared.`);
    this.markDirty();
    this.notify();
  }

  /** Speed slider: per workspace (the molecular modes keep their own speed). */
  speedValue() { return this.molOnly() ? this.mol.speed : this.sim.settings.speed; }
  setSpeed(v) { if (this.molOnly()) { this.mol.speed = v; this.notify(); } else this.set('speed', v); }

  /**
   * Events from a running demonstration (Reaction Laboratory / Interactive Demonstrations): particle
   * effects, the optional sound effects and screen-reader announcements of each new stage.
   */
  chemEvent(ev, lab) {
    const o = lab.demoOpts || {};
    if (ev.type === 'stage') { const d = lab.demo; if (d) this.announce(`Stage ${ev.index + 1}: ${d.stages[ev.index].title}`); if (o.sound) this.audio.play('stage'); return; }
    if (ev.type === 'finished') return;
    if (ev.type === 'sound') { if (o.sound) this.audio.play(ev.sound); return; }
    if (this.renderer && this.renderer.chemFx) this.renderer.chemFx.spawn(ev, (o.fx ?? 1) * Math.max(0.2, this.sim.settings.fxIntensity ?? 1));
    const snd = { snap: 'snap', form: 'chime', release: 'whoosh', absorb: 'hum', bolt: 'zap', spark: 'zap', electron: 'blip', drop: 'drip', atp: 'blip', complete: 'chime', contact: 'collision' }[ev.type];
    if (snd && o.sound) this.audio.play(snd, 0.8);
  }

  /** Visual effects requested by the molecular modes (reaction flashes, collision sparks). */
  spawnMolEffect(ev) {
    const style = {
      bump: [[0.6, 0.9, 1], 0.5], impact: [[1, 0.82, 0.45], 1], chemExo: [[1, 0.6, 0.25], 1], chemEndo: [[0.35, 0.65, 1], 1],
      bondBreak: [[1, 0.55, 0.35], 0.6], bondForm: [[0.45, 1, 0.9], 0.6],
    }[ev.type];
    if (!style || !Number.isFinite(ev.x + ev.y + ev.z)) return;
    if (this.renderer) this.renderer.spawnEffect({ type: ev.type, x: ev.x, y: ev.y, z: ev.z, color: style[0], magnitude: style[1] });
    if (ev.type === 'impact' || ev.type === 'bump') this.audio.play('collision', ev.type === 'impact' ? 1 : 0.4);
  }

  /** Slow-motion impact playback (launcher option). */
  triggerSlowMo() {
    if (this.slowMo.cooldown > 0 || this.state !== 'playing') return;
    this.slowMo.t = 1.4;
    this.slowMo.cooldown = 3;
  }

  // ---------------------------------------------------------------- automatic experiment recovery
  markDirty() { this.recoveryDirty = true; }

  autosave(now = performance.now(), force = false) {
    if (this.recovery && !force) return false; // do not overwrite a session the user may still restore
    if (!force && (!this.recoveryDirty || now - this.lastAutosave < AUTOSAVE_INTERVAL)) return false;
    this.lastAutosave = now;
    this.recoveryDirty = this.state === 'playing';
    try {
      let exp = buildExperiment(this);
      let text = JSON.stringify(exp);
      if (text.length > RECOVERY_MAX) { exp = { ...exp, sim: { ...exp.sim, bodies: [], history: [] } }; text = JSON.stringify(exp); }
      if (text.length > RECOVERY_MAX) return false;
      localStorage.setItem(RECOVERY_KEY, JSON.stringify({ savedAt: new Date().toISOString(), mode: this.wsId, text }));
      return true;
    } catch { return false; }
  }

  checkRecovery() {
    try {
      const raw = localStorage.getItem(RECOVERY_KEY);
      if (!raw) return;
      const r = JSON.parse(raw);
      if (!r || typeof r.text !== 'string' || typeof r.savedAt !== 'string') return;
      const age = Date.now() - Date.parse(r.savedAt);
      if (!(age >= 0) || age > 14 * 24 * 3600 * 1000) return;
      this.recovery = { savedAt: r.savedAt, mode: WS_IDS.includes(r.mode) ? r.mode : r.mode === 'chemistry' ? 'reactions' : 'nuclear', text: r.text };
    } catch { /* storage unavailable or damaged */ }
  }

  restoreRecovery() {
    const r = this.recovery;
    if (!r) return false;
    this.recovery = null;
    const ok = this.loadExperimentText(r.text, 'recovered session');
    if (ok) this.showToast(`Recovered the session from ${r.savedAt.slice(0, 16).replace('T', ' ')}.`);
    return ok;
  }

  dismissRecovery() {
    this.recovery = null;
    try { localStorage.removeItem(RECOVERY_KEY); } catch { /* ignore */ }
    this.notify();
  }

  // ---------------------------------------------------------------- subscription
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  notify() { this.version++; for (const fn of this.listeners) fn(this.version); }

  showToast(text, kind = 'info') {
    this.toast = { text, kind, id: Math.random(), until: performance.now() + 3500 };
    this.announce(text);
    this.notify();
  }

  /** Text for the screen-reader live region (throttled so it never floods). */
  announce(text) {
    const now = performance.now();
    if (now - this.announcement.t < 1200 && text !== this.announcement.text) return;
    this.announcement = { text, t: now };
  }

  // ---------------------------------------------------------------- preferences & accessibility
  setPref(key, value) {
    this.prefs = { ...this.prefs, [key]: value };
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(this.prefs)); } catch { /* ignore */ }
    this.applyPrefs();
    this.notify();
  }

  applyPrefs() {
    const root = document.documentElement;
    const p = this.prefs;
    root.style.setProperty('--ui-scale', String(p.uiScale * (p.largeText ? 1.12 : 1)));
    root.classList.toggle('high-contrast', p.highContrast);
    root.classList.toggle('reduced-motion', p.reducedMotion);
    if (this.renderer) {
      this.renderer.reducedMotion = p.reducedMotion;
      this.renderer.setCinematic(this.cinematic);
      requestAnimationFrame(() => this.renderer && this.renderer.resize());
    }
  }

  // ---------------------------------------------------------------- lifecycle
  attach(container, labelEl, labelLayer) {
    this.renderer = new SceneRenderer(container, this);
    this.renderer.labelEl = labelEl;
    this.renderer.labelLayer = labelLayer;
    this.renderer.reducedMotion = this.prefs.reducedMotion;
    // Optional URL parameters, e.g. ?preset=fission&play=1&gfx=ultra&seed=42
    const params = new URLSearchParams(window.location.search);
    const gfx = params.get('gfx');
    if (gfx && ['low', 'medium', 'high', 'ultra'].includes(gfx)) this.graphics = gfx;
    else if (this.renderer.gpu.software) this.graphics = 'low';
    const seed = params.get('seed');
    if (seed && /^\d{1,10}$/.test(seed)) this.seed = Number(seed) >>> 0;
    this.renderer.setGraphics(this.graphics);
    this.loadPreset(PRESET_BY_ID[params.get('preset')] ? params.get('preset') : 'fusion');
    if (!gfx && this.renderer.gpu.software) {
      this.sim.log(`Software rendering detected (${this.renderer.gpu.renderer}) — switched to the Low graphics preset. Enable hardware acceleration in your browser for full quality.`, 'warn');
      this.drainEvents();
    }
    const hash = window.location.hash;
    const noTutorial = params.get('tutorial') === '0' || params.has('play') || hash.startsWith('#exp=');
    this.noTutorial = noTutorial;
    const mode = params.get('mode');
    if (mode && this.resolveWs(mode) && mode !== 'nuclear') this.setMode(mode, { silent: true });
    if (params.get('play') === '1') this.play();
    if (hash.startsWith('#exp=')) this.loadShareToken(hash.slice(5));
    else if (params.get('recover') !== '0') this.checkRecovery();
    if (params.get('tutorial') === '1' || (!this.prefs.tutorialDone && !noTutorial)) this.tutorial = { open: true, step: 0, kind: this.mode === 'nuclear' ? 'nuclear' : 'mol' };
    this.lastFrame = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  detach() {
    cancelAnimationFrame(this.raf);
    if (this.renderer) this.renderer.dispose();
    this.renderer = null;
  }

  loop(now) {
    this.raf = requestAnimationFrame(this.loop);
    const rawMs = now - this.lastFrame;
    const realDt = Math.min(0.05, Math.max(0, rawMs / 1000));
    this.lastFrame = now;
    const p = this.perf;
    p.frameMs[p.head] = rawMs; p.head = (p.head + 1) % FRAME_HISTORY; p.count = Math.min(FRAME_HISTORY, p.count + 1);

    // cinematic slow motion
    if (this.slowMo.t > 0) {
      this.slowMo.t -= realDt;
      const k = Math.max(0, this.slowMo.t) / 1.4; // 1 → 0
      this.timeScale = 1 - 0.8 * Math.min(1, k * 1.6); // hold at 0.2× then ease back to 1×
    } else this.timeScale = 1;
    if (this.slowMo.cooldown > 0) this.slowMo.cooldown -= realDt;
    if (this.directorT > 0) this.directorT -= realDt;

    const t0 = performance.now();
    const nuc = this.nuclearActive();
    if (nuc) {
      if (this.replay) {
        this.advanceReplay(realDt);
      } else if (this.state === 'playing') {
        this.sim.advance(realDt, this.timeScale, this.recordStep);
        p.subSteps = this.sim.lastSubSteps;
        this.timeline.record(this.sim);
        this.runAutomation();
      } else {
        p.subSteps = 0;
        if (this.playback !== 0) this.advancePlayback(realDt);
      }
    }
    // the molecular world only runs in the molecular modes (no cost in Nuclear mode)
    if (this.molecularActive() && this.state === 'playing') {
      this.mol.step(realDt * this.speedValue() * this.timeScale); // only the active workspace's lab
      if (!nuc) p.subSteps = this.mol.sim.lastSubSteps;
      this.recoveryDirty = true;
    }
    if (this.molecularActive()) this.drainMolLogs();
    // automatic camera of the demonstrations (Reaction Laboratory, Interactive Demonstrations)
    if (this.molOnly() && this.renderer) {
      const lab = this.mol, d = lab.demo;
      if (d && lab.demoOpts.autoCamera) this.renderer.directCamera(d.cameraAt(), Math.min(0.25, Math.max(0, rawMs) / 1000));
    }
    const t1 = performance.now();
    this.drainEvents();
    this.sampleTrack();

    if (this.renderer) {
      const playing = this.state === 'playing' || !!this.replay;
      const fxDt = playing ? realDt * Math.max(0.25, this.timeScale) : realDt;
      this.renderer.render(realDt, fxDt, Math.min(0.25, Math.max(0, rawMs) / 1000));
      if (this.sim.settings.autoResolution) this.renderer.adaptResolution(rawMs);
    }
    const t2 = performance.now();
    p.physMs += (t1 - t0 - p.physMs) * 0.1;
    p.renderMs += (t2 - t1 - p.renderMs) * 0.1;

    this.frames++;
    this.fpsT += Math.max(0, rawMs) / 1000;
    if (this.fpsT >= 0.5) { this.fps = Math.round(this.frames / this.fpsT); this.frames = 0; this.fpsT = 0; }
    this.uiT += Math.min(0.25, Math.max(0, rawMs) / 1000); // UI refresh follows wall-clock time even at low FPS
    if (this.toast && now > this.toast.until) this.toast = null;
    if (this.uiT >= 0.2) {
      this.uiT = 0;
      this.evaluateObjectives();
      if (this.molecularActive() && (this.challengeT += 0.2) >= 1) { this.challengeT = 0; this.mol.evaluateChallenges(); }
      this.autosave(now);
      this.notify();
    }
  }

  drainMolLogs() {
    const logs = this.mol.sim.logs;
    if (!logs.length) return;
    for (const l of logs) this.log.unshift({ ...l, id: Math.random(), mol: true });
    if (this.log.length > 80) this.log.length = 80;
    logs.length = 0;
  }

  drainEvents() {
    const sim = this.sim;
    if (sim.events.length) {
      for (const ev of sim.events) {
        if (this.renderer) this.renderer.spawnEffect(ev);
        this.audio.play(ev.type, ev.magnitude);
        if (SLOWMO_EVENTS.has(ev.type) && sim.settings.slowMo && this.state === 'playing' && this.slowMo.cooldown <= 0) {
          this.slowMo.t = 1.4;
          this.slowMo.cooldown = 4;
        }
        // cinematic auto-director: glide the camera to big events
        if (this.cinematic && SLOWMO_EVENTS.has(ev.type) && this.directorT <= 0 && this.renderer && !this.follow) {
          this.renderer.focusOn(ev);
          this.directorT = 3;
        }
      }
      sim.events.length = 0;
    }
    if (sim.logs.length) {
      for (const l of sim.logs) this.log.unshift({ ...l, id: Math.random() });
      if (this.log.length > 80) this.log.length = 80;
      sim.logs.length = 0;
    }
    if (sim.reactionSeq !== this.seenReactions) {
      const r = sim.reactions[sim.reactions.length - 1];
      if (r && sim.reactionSeq > this.seenReactions) this.announce(`${r.title}: ${r.equation}`);
      this.seenReactions = sim.reactionSeq;
    }
  }

  /** Record speed / kinetic energy of the selected particle for the inspector charts. */
  sampleTrack() {
    const tr = this.track;
    const b = this.selectedBody();
    if (!b) { if (tr.id != null) { tr.id = null; tr.data = []; } return; }
    if (tr.id !== b.id) { tr.id = b.id; tr.data = []; tr.lastT = -1; }
    const t = this.sim.time;
    if (Math.abs(t - tr.lastT) < 0.04) return;
    if (t < tr.lastT) tr.data = tr.data.filter((d) => d.t < t); // rewound
    tr.lastT = t;
    const v2 = b.vx * b.vx + b.vy * b.vy + b.vz * b.vz;
    tr.data.push({ t, speed: Math.sqrt(v2), ke: 0.5 * (b.m || 0) * v2 });
    if (tr.data.length > TRACK_MAX) tr.data.shift();
  }

  // ---------------------------------------------------------------- recorded actions
  /** Apply a scene action and record it in the replay log. Returns the action's result. */
  perform(action) {
    if (this.replay) this.stopReplay('A change during replay ended it; the run continues from here.');
    this.ensureLive();
    const step = this.sim.stepCount;
    const res = this.applyAction(action);
    if (this.run) this.run.recordAction(step, action);
    this.markDirty();
    return res;
  }

  applyAction(a) {
    const sim = this.sim;
    const find = (id) => sim.bodies.find((b) => b.id === id && !b.dead) || null;
    switch (a.type) {
      case 'spawn': {
        const made = [];
        for (let i = 0; i < (a.count || 1); i++) {
          const opts = { isomer: !!a.isomer, ionized: !!a.ionized, electrons: a.electrons, pos: a.pos, atRest: !!a.atRest };
          const b = sim.spawnAtom(a.Z, a.A, opts);
          if (!b) break;
          if (a.motion === 'center') {
            const d = Math.hypot(b.x, b.y, b.z) || 1;
            const sp = 10 * sim.settings.movementSpeed;
            b.vx = (-b.x / d) * sp; b.vy = (-b.y / d) * sp; b.vz = (-b.z / d) * sp;
          }
          made.push(b);
        }
        return made;
      }
      case 'delete': { if (find(a.id)) sim.removeBody(a.id); return null; }
      case 'clear': sim.clear(); return null;
      case 'decay': {
        const b = find(a.id);
        if (!b) return false;
        b.demoWith = 0;
        if (a.mode === 'neutron') { sim.neutronDecay(b); return b.dead; }
        return a.mode ? sim.decay(b, a.mode) : sim.forceDecay(b);
      }
      case 'fire': {
        const t = a.targetId != null ? find(a.targetId) : null;
        return sim.fireProjectile(a.kind, t && t.kind === 'atom' ? t : null, a.dir);
      }
      case 'freeze': { const b = find(a.id); if (b) { b.vx = 0; b.vy = 0; b.vz = 0; } return b; }
      case 'electrons': {
        const b = find(a.id);
        if (!b || b.kind !== 'atom') return null;
        const e = Math.max(0, Math.min(b.Z, b.e + a.delta));
        if (e !== b.e) { b.e = e; refreshAtom(b); }
        return b;
      }
      case 'set': sim.settings[a.key] = a.value; return null;
      case 'grab': { const b = find(a.id); if (b) b.dragged = true; return b; }
      case 'drag': {
        const b = find(a.id);
        if (b) { b.x = a.x; b.y = a.y; b.z = a.z; b.vx = 0; b.vy = 0; b.vz = 0; if (b.trail) b.trailCount = 0; }
        return b;
      }
      case 'release': {
        const b = find(a.id);
        if (b) { b.dragged = false; if (a.vel) { b.vx = a.vel[0]; b.vy = a.vel[1]; b.vz = a.vel[2]; } }
        return b;
      }
      case 'pair': return this.launchPair(a.a, a.b, a.center, a.axis);
      case 'neutronAt': {
        const t = find(a.targetId);
        if (!t) return null;
        const n = sim.fireProjectile('slowNeutron', t, a.dir);
        if (n) n.demoWith = t.id;
        return n;
      }
      default: return null;
    }
  }

  // ---------------------------------------------------------------- deterministic replay
  startRun() {
    this.snapshotAtPlay = this.sim.snapshot();
    this.run = new RunLog(this.snapshotAtPlay, this.seed);
    this.run.settings = { ...this.sim.settings }; // physics settings at the start (changes are recorded actions)
  }

  /** Cut the replay log back to a timeline frame (after resuming from the past). */
  branchTimeline() {
    const frame = this.timeline.branch(this.sim);
    if (frame && this.run) this.run.truncate(frame.stepCount, frame.actionCount);
    return frame;
  }

  canReplay() { return !!(this.run && (this.run.steps > 0 || this.run.actions.length)); }

  /** Replay the current run from its start; at the end, verify the state is bit-identical. */
  startReplay({ instant = false } = {}) {
    if (!this.canReplay()) { this.showToast('Nothing to replay yet — press Play first.'); return null; }
    if (this.timeline.reviewing) this.goLive();
    const run = this.run;
    const target = { hash: stateHash(this.sim), step: this.sim.stepCount };
    this.sim.restore(run.start);
    // physics settings go back to their values at the start of the run (display settings stay)
    if (run.settings) for (const [k, v] of Object.entries(run.settings)) if (!DISPLAY_KEYS.includes(k) && !VISUAL_ONLY.has(k)) this.sim.settings[k] = v;
    this.sim.events.length = 0;
    this.timeline.clear();
    this.playback = 0;
    this.selectedId = null;
    if (this.renderer) { this.renderer.clearEffects(); this.renderer.clearTracks(); }
    this.replay = { run, i: 0, ai: 0, target, budget: 0 };
    this.state = 'playing';
    this.sim.log(`Replaying the run deterministically (seed ${run.seed}, ${run.steps} steps, ${run.actions.length} recorded actions)…`, 'info');
    this.drainEvents();
    if (instant) {
      while (this.replay) this.replayStep();
      return this.lastReplay;
    }
    this.notify();
    return null;
  }

  replayStep() {
    const r = this.replay;
    const run = r.run;
    while (r.ai < run.actions.length && run.actions[r.ai].step <= this.sim.stepCount) this.applyAction(run.actions[r.ai++]);
    if (r.i >= run.steps) { this.finishReplay(); return false; }
    this.sim.stepFixed(run.dts[r.i++]);
    return true;
  }

  advanceReplay(realDt) {
    const r = this.replay;
    r.budget += realDt * this.sim.settings.speed * this.timeScale;
    let n = 0;
    while (this.replay && n < 32 && (r.i >= r.run.steps || r.budget >= r.run.dts[r.i] - 1e-12)) {
      if (r.i < r.run.steps) r.budget -= r.run.dts[r.i];
      this.replayStep();
      n++;
    }
    this.perf.subSteps = n;
    this.timeline.record(this.sim);
  }

  finishReplay() {
    const r = this.replay;
    this.replay = null;
    const hash = stateHash(this.sim);
    const ok = hash === r.target.hash && this.sim.stepCount === r.target.step;
    this.lastReplay = { ok, hash, expected: r.target.hash, steps: r.run.steps };
    this.state = 'paused';
    this.timeline.record(this.sim, true);
    this.sim.log(ok
      ? `Replay verified: identical final state after ${r.run.steps} steps (state hash ${hash}).`
      : `Replay finished but the state differs (hash ${hash}, expected ${r.target.hash}).`, ok ? 'info' : 'warn');
    this.drainEvents();
    this.showToast(ok ? '✓ Deterministic replay reproduced the run exactly.' : 'Replay diverged from the original run.', ok ? 'info' : 'warn');
  }

  stopReplay(message) {
    if (!this.replay) return;
    const r = this.replay;
    this.replay = null;
    r.run.truncate(this.sim.stepCount, r.ai); // the run now continues from this point
    this.state = 'paused';
    if (message) this.sim.log(message, 'info');
  }

  setSeedValue(seed, reload = true) {
    this.seed = Number(seed) >>> 0;
    if (reload) {
      if (this.stellar) this.runStellar(this.stellar.index);
      else this.loadPreset(this.presetId);
    }
    this.notify();
  }

  randomizeSeed() { this.setSeedValue(newSeed()); }

  // ---------------------------------------------------------------- transport controls
  play() {
    this.playback = 0;
    if (this.molecularActive()) this.mol.onPlay();
    if (this.molOnly()) {
      this.state = 'playing';
      this.audio.play('ui');
      this.notify();
      return;
    }
    if (this.replay) return;
    if (this.timeline.reviewing) {
      const t = this.sim.time;
      this.branchTimeline();
      if (t < this.timeline.endT + 1e-6 && this.timeline.length) {
        this.sim.log(`Resumed from t = ${this.sim.time.toFixed(2)} s. The recorded future was discarded; with the same inputs the run would repeat exactly (seeded random numbers).`, 'info');
      }
      this.drainEvents();
    }
    if (this.state === 'stopped') this.startRun();
    this.timeline.record(this.sim, true);
    this.state = 'playing';
    this.audio.play('ui');
    this.notify();
  }

  pause() {
    if (this.replay) { this.stopReplay('Replay paused — the run continues from here.'); }
    if (this.state === 'playing') this.state = 'paused';
    this.playback = 0;
    this.notify();
  }

  togglePlay() {
    if (this.state === 'playing' || this.playback !== 0 || this.replay) this.pause(); else this.play();
  }

  /** Stop: halt and return to the state the scene had when Play was pressed. */
  stop() {
    if (this.molecularActive()) {
      this.mol.onStop();
      this.drainMolLogs();
      if (this.molOnly()) {
        this.state = 'stopped';
        this.slowMo.t = 0;
        if (this.renderer) this.renderer.clearEffects();
        this.notify();
        return;
      }
    }
    this.playback = 0;
    this.replay = null;
    if (this.timeline.reviewing) this.timeline.branch(this.sim);
    if (this.snapshotAtPlay) {
      const sel = this.selectedId;
      this.sim.restore(this.snapshotAtPlay);
      this.snapshotAtPlay = null;
      this.selectedId = this.sim.bodies.some((b) => b.id === sel) ? sel : null;
      this.sim.log('Stopped — scene returned to its state before Play.', 'info');
    }
    this.run = null;
    this.timeline.clear();
    this.demo = null;
    if (this.stellar) this.stellar.nextT = this.sim.time + 0.5;
    this.state = 'stopped';
    this.slowMo.t = 0;
    if (this.renderer) { this.renderer.clearEffects(); this.renderer.clearTracks(); }
    this.drainEvents();
    this.notify();
  }

  /** Reset: reload the current preset (or stellar stage) from scratch and clear all statistics. */
  reset() {
    if (this.molecularActive()) {
      this.mol.reloadScene();
      this.drainMolLogs();
      if (this.molOnly()) { this.state = 'stopped'; this.slowMo.t = 0; if (this.renderer) this.renderer.clearEffects(); this.notify(); return; }
    }
    if (this.stellar) this.runStellar(this.stellar.index, false);
    else this.loadPreset(this.presetId);
  }

  /** Advance exactly one rendered frame (1/60 s of simulated time at 1×). In review mode: next keyframe. */
  stepFrame() {
    if (this.molecularActive()) {
      if (this.state === 'stopped') this.mol.onPlay();
      this.mol.step(1 / 60);
      this.drainMolLogs();
      if (this.molOnly()) { this.state = 'paused'; this.notify(); return; }
    }
    this.playback = 0;
    if (this.replay) this.stopReplay('Replay paused — the run continues from here.');
    const tl = this.timeline;
    if (tl.reviewing) {
      const next = Math.floor(tl.pos + 1e-6) + 1;
      if (next <= tl.length - 1) { tl.seek(this.sim, next); this.notify(); return; }
      this.branchTimeline(); // at the newest frame: continue simulating
    }
    if (this.state === 'playing') this.state = 'paused';
    if (this.state === 'stopped') { this.startRun(); this.state = 'paused'; }
    tl.record(this.sim, true);
    this.sim.advance(1 / 60, 1, this.recordStep);
    tl.record(this.sim, true);
    this.runAutomation();
    this.drainEvents();
    this.notify();
  }

  /** Step one keyframe back in the timeline (enters review mode). */
  stepBack() {
    if (this.molOnly()) { this.showToast('Rewind records the nuclear simulation — use Nuclear or Sandbox mode. In molecular modes use Undo (Ctrl+Z) for edits.'); return; }
    this.playback = 0;
    if (this.replay) this.stopReplay();
    const tl = this.timeline;
    if (this.state === 'playing') this.state = 'paused';
    if (!tl.reviewing) tl.record(this.sim, true);
    if (tl.length < 2 && !tl.reviewing) { this.showToast('Nothing recorded yet — press Play first.'); return; }
    const cur = tl.reviewing ? Math.ceil(tl.pos - 1e-6) : tl.length - 1;
    if (this.state === 'stopped') this.state = 'paused';
    tl.seek(this.sim, Math.max(0, cur - 1));
    this.notify();
  }

  /** Jump `seconds` of simulated time back (negative = forward) along the timeline. */
  jump(seconds) {
    const tl = this.timeline;
    if (!tl.length || this.molOnly()) return;
    if (this.replay) this.stopReplay();
    this.playback = 0;
    if (this.state === 'playing' || this.state === 'stopped') this.state = 'paused';
    tl.seek(this.sim, tl.posForTime(this.sim.time - seconds));
    this.notify();
  }

  /** Start rewinding (-1) or replaying (+1) through the recorded timeline. */
  startPlayback(dir) {
    if (this.molOnly()) { this.showToast('Rewind is available in Nuclear and Sandbox modes.'); return; }
    const tl = this.timeline;
    if (this.replay) this.stopReplay();
    if (!tl.reviewing) tl.record(this.sim, true);
    if (tl.length < 2) { this.showToast('Nothing recorded yet — press Play first.'); return; }
    if (this.state === 'playing' || this.state === 'stopped') this.state = 'paused';
    if (!tl.reviewing) tl.seek(this.sim, tl.length - 1);
    if (dir > 0 && tl.pos >= tl.length - 1 - 1e-6) { this.goLive(); return; }
    if (dir < 0 && tl.pos <= 1e-6) tl.seek(this.sim, tl.length - 1);
    this.playback = this.playback === dir ? 0 : dir;
    this.notify();
  }

  advancePlayback(realDt) {
    const tl = this.timeline;
    if (!tl.reviewing) { this.playback = 0; return; }
    const rate = Math.max(0.25, this.sim.settings.speed);
    const target = this.sim.time + this.playback * realDt * rate;
    const pos = tl.posForTime(target);
    tl.seek(this.sim, pos);
    if ((this.playback < 0 && pos <= 0) || (this.playback > 0 && pos >= tl.length - 1)) {
      this.playback = 0;
      this.notify();
    }
  }

  /** Scrub to a fractional keyframe position. */
  seekPos(pos) {
    const tl = this.timeline;
    if (!tl.length) return;
    if (this.replay) this.stopReplay();
    this.playback = 0;
    if (this.state !== 'paused') this.state = 'paused';
    tl.seek(this.sim, pos);
    this.notify();
  }

  /** Jump to a simulated time if it is still in the recording buffer. Returns true on success. */
  seekTime(t) {
    const tl = this.timeline;
    if (!tl.length || t < tl.startT - 1e-6 || t > tl.endT + 1e-6) return false;
    this.seekPos(tl.posForTime(t));
    return true;
  }

  /** Leave review mode at the newest recorded state. */
  goLive() {
    const tl = this.timeline;
    this.playback = 0;
    if (tl.reviewing) {
      tl.seek(this.sim, tl.length - 1);
      this.branchTimeline();
    }
    this.notify();
  }

  /** Any edit of the scene while reviewing the past continues from the reviewed frame. */
  ensureLive() {
    if (this.timeline.reviewing) {
      this.playback = 0;
      this.branchTimeline();
      this.sim.log(`Editing at t = ${this.sim.time.toFixed(2)} s — the recorded future after this point was discarded.`, 'info');
      this.drainEvents();
    }
  }

  // ---------------------------------------------------------------- settings
  set(key, value) {
    if (!DISPLAY_KEYS.includes(key) && key in DEFAULT_SETTINGS && !VISUAL_ONLY.has(key)) {
      this.perform({ type: 'set', key, value }); // physics setting: part of the replayable run
    } else {
      this.sim.settings[key] = value;
    }
    if (key === 'sound') this.audio.setEnabled(value);
    if (key === 'volume') this.audio.setVolume(value);
    if (key === 'autoResolution' && !value && this.renderer) this.renderer.resetResolution();
    if (key === 'shadows' && this.renderer) this.renderer.applyShadows();
    if (key === 'cloudChamber' && !value && this.renderer) this.renderer.clearTracks();
    if (key === 'labels' && this.renderer) this.renderer.updateLabels(this.selectedBody()); // apply without waiting for a frame
    this.notify();
  }

  cycle(key, values) {
    const cur = this.sim.settings[key];
    const next = values[(values.indexOf(cur) + 1) % values.length];
    this.set(key, next);
    return next;
  }

  setGraphics(name) {
    this.graphics = name;
    if (this.renderer) this.renderer.setGraphics(name);
    const p = this.renderer ? this.renderer.preset : null;
    // limits apply to every workspace, active or not
    if (p) {
      for (const ws of Object.values(this.workspaces)) if (ws.nuc) { ws.nuc.sim.limits.maxAtoms = p.maxAtoms; ws.nuc.sim.limits.maxFree = p.maxFree; }
      for (const lab of this.labs()) { lab.sim.limits.maxAtoms = p.molAtoms; lab.sim.limits.maxMolecules = p.molMolecules; }
    }
    // a lower preset has lower molecular limits: drop the newest molecules that no longer fit
    let removed = 0;
    for (const lab of this.labs()) {
      const ms = lab.sim;
      while (ms.molecules.length && (ms.atomCount() > ms.limits.maxAtoms || ms.molecules.length > ms.limits.maxMolecules)) {
        ms.removeMolecule(ms.molecules[ms.molecules.length - 1]);
        removed++;
      }
      if (removed) lab.pruneSelection();
    }
    if (removed) this.showToast(`${removed} molecules removed to fit the ${name} preset's limit.`, 'warn');
    this.notify();
  }

  keepDisplaySettings() {
    const keep = {};
    for (const k of DISPLAY_KEYS) keep[k] = this.sim.settings[k];
    keep.gravity = this.sim.settings.gravity;
    return keep;
  }

  loadPreset(id) {
    const preset = PRESET_BY_ID[id];
    if (!preset) return;
    this.presetId = id;
    this.stellar = null;
    const keep = this.keepDisplaySettings();
    this.sim.settings = { ...DEFAULT_SETTINGS, ...keep, ...preset.settings };
    if (preset.settings.gravity === undefined) this.sim.settings.gravity = keep.gravity;
    this.freshScene();
    preset.build(this.sim);
    this.sim.events.length = 0; // no flashes for the initial setup
    this.resetRunState();
    this.sim.log(`Loaded preset: ${preset.name} (seed ${this.seed}). Press Play to start.`, 'info');
    this.drainEvents();
    if (this.renderer) { this.renderer.clearEffects(); this.renderer.clearTracks(); this.renderer.resetCamera(); }
    this.viewScale = 'chamber';
    this.notify();
  }

  /** Empty simulation with a re-seeded generator and ids from 1: the same seed builds the same scene. */
  freshScene() {
    this.sim.reset();
    setSeed(this.seed);
    setNextId(1);
    this.sim.events.length = 0;
    this.sim.logs.length = 0;
  }

  resetRunState() {
    this.state = 'stopped';
    this.playback = 0;
    this.snapshotAtPlay = null;
    this.run = null;
    this.replay = null;
    this.lastReplay = null;
    this.selectedId = null;
    this.follow = false;
    this.slowMo.t = 0;
    this.demo = null;
    this.timeline.clear();
    this.objectiveDone = new Set();
    this.seenReactions = 0;
    this.viewScale = 'chamber';
    this.log = [];
  }

  // ---------------------------------------------------------------- selection
  selectedBody() {
    if (this.selectedId == null) return null;
    const b = this.sim.bodies.find((x) => x.id === this.selectedId);
    if (!b) { this.selectedId = null; return null; }
    return b;
  }

  select(id) {
    this.selectedId = id;
    if (id == null) this.follow = false;
    this.notify();
  }

  /** Select the next / previous particle (atoms and neutrons) — Tab / Shift+Tab. */
  cycleSelection(dir = 1) {
    const list = this.sim.bodies.filter((b) => !b.dead && (b.kind === 'atom' || b.kind === 'neutron'));
    if (!list.length) return;
    let i = list.findIndex((b) => b.id === this.selectedId);
    i = i < 0 ? (dir > 0 ? 0 : list.length - 1) : (i + dir + list.length) % list.length;
    this.select(list[i].id);
  }

  setSelection(sel) {
    const patch = { ...sel };
    if (!('electrons' in patch)) patch.electrons = undefined; // periodic-table picks spawn neutral / bare atoms
    this.selection = { ...this.selection, ...patch };
    this.notify();
  }

  // ---------------------------------------------------------------- scene editing
  /** Bring newly created atoms into view (if the option is on and they are few). */
  frameNew(bodies) {
    if (!this.renderer || !this.sim.settings.autoFrame || !bodies || !bodies.length || bodies.length > 6) return;
    this.renderer.ensureVisible(bodies);
  }

  spawnSelected(count = 1) {
    const { Z, A, isomer, ionized, electrons } = this.selection;
    const made = this.perform({ type: 'spawn', Z, A, isomer, ionized, electrons, count });
    if (made.length) {
      this.sim.log(`Spawned ${count > 1 ? made.length + '× ' : ''}${ELEMENT_BY_Z[Z].name}-${A}${isomer ? 'm' : ''}${ionized ? ' (bare nucleus)' : ''}.`, 'info');
      if (count === 1) this.selectedId = made[0].id;
      this.frameNew(made);
    }
    this.drainEvents();
    this.audio.play('ui');
    this.notify();
  }

  spawnSelectedAt(pos) {
    const { Z, A, isomer, ionized, electrons } = this.selection;
    const made = this.perform({ type: 'spawn', Z, A, isomer, ionized, electrons, count: 1, pos, atRest: this.sim.settings.temperature === 0 });
    if (made.length) {
      this.selectedId = made[0].id;
      this.sim.log(`Placed ${ELEMENT_BY_Z[Z].name}-${A}${isomer ? 'm' : ''}.`, 'info');
    }
    this.drainEvents();
    this.notify();
  }

  /** Fill the box with the selected isotope according to the density slider. */
  populate() {
    const n = Math.round(12 * this.sim.settings.density);
    this.spawnSelected(n);
  }

  deleteSelected() {
    if (this.selectedId == null) return;
    this.perform({ type: 'delete', id: this.selectedId });
    this.selectedId = null;
    this.follow = false;
    this.notify();
  }

  clearScene() {
    this.perform({ type: 'clear' });
    this.selectedId = null;
    this.follow = false;
    this.demo = null;
    if (this.renderer) { this.renderer.clearEffects(); this.renderer.clearTracks(); }
    this.sim.log('Scene cleared.', 'info');
    this.drainEvents();
    this.notify();
  }

  forceDecay() {
    const b = this.selectedBody();
    if (!b) return;
    if (!this.perform({ type: 'decay', id: b.id })) this.sim.log('This nucleus is stable — it does not decay.', 'warn');
    this.drainEvents();
    this.notify();
  }

  fire(type) {
    const target = this.selectedBody();
    let dir = null;
    if (this.renderer) {
      // come from the camera's side so the projectile is visible
      const cam = this.renderer.camera.position;
      const tp = target ? [target.x, target.y, target.z] : [0, 0, 0];
      const v = [cam.x - tp[0], cam.y - tp[1], cam.z - tp[2]];
      const len = Math.hypot(v[0], v[1], v[2]) || 1;
      dir = [v[0] / len + (Math.random() - 0.5) * 0.6, v[1] / len + (Math.random() - 0.5) * 0.6, v[2] / len + (Math.random() - 0.5) * 0.6];
      const l2 = Math.hypot(dir[0], dir[1], dir[2]);
      dir = dir.map((x) => x / l2);
    } else dir = inputDir();
    this.perform({ type: 'fire', kind: type, targetId: target && target.kind === 'atom' ? target.id : null, dir });
    this.drainEvents();
    this.notify();
  }

  freezeSelected() {
    const b = this.selectedBody();
    if (b) this.perform({ type: 'freeze', id: b.id });
    this.notify();
  }

  setElectrons(delta) {
    const b = this.selectedBody();
    if (!b || b.kind !== 'atom') return;
    this.perform({ type: 'electrons', id: b.id, delta });
    this.notify();
  }

  // dragging (called by the renderer) — recorded so replays include hand-thrown atoms
  dragStart(id) { this.perform({ type: 'grab', id }); }
  dragMove(id, x, y, z) { this.perform({ type: 'drag', id, x, y, z }); }
  dragEnd(id, vel) { this.perform({ type: 'release', id, vel }); }

  toggleFollow() {
    this.follow = !this.follow;
    this.notify();
  }

  focusSelected() {
    const b = this.selectedBody();
    if (b && this.renderer) this.renderer.focusOn(b);
  }

  // ---------------------------------------------------------------- microscope (scale) camera
  /** Smoothly zoom between the chamber, a whole atom and its nucleus. */
  setViewScale(level) {
    if (!this.renderer) return;
    let b = this.selectedBody();
    if (level !== 'chamber' && (!b || b.kind !== 'atom')) {
      // nearest atom to the camera target
      const t = this.renderer.controls.target;
      let best = null, bd = Infinity;
      for (const x of this.sim.bodies) {
        if (x.kind !== 'atom' || x.dead) continue;
        const d = (x.x - t.x) ** 2 + (x.y - t.y) ** 2 + (x.z - t.z) ** 2;
        if (d < bd) { bd = d; best = x; }
      }
      if (!best) { this.showToast('Add an atom first — the microscope needs something to look at.'); return; }
      b = best;
      this.selectedId = b.id;
    }
    this.viewScale = level;
    this.follow = level !== 'chamber';
    this.renderer.zoomToScale(level, b);
    this.notify();
  }

  cycleViewScale() {
    const order = ['chamber', 'atomic', 'nuclear'];
    this.setViewScale(order[(order.indexOf(this.viewScale) + 1) % order.length]);
  }

  // ---------------------------------------------------------------- custom atom builder
  setBuilder(patch) {
    const b = { ...this.builder, ...patch };
    const wasNeutral = this.builder.e === this.builder.Z;
    b.Z = Math.max(1, Math.min(118, Math.round(b.Z)));
    b.N = Math.max(0, Math.min(200, Math.round(b.N)));
    if ('Z' in patch && !('e' in patch) && wasNeutral) b.e = b.Z;
    b.e = Math.max(0, Math.min(b.Z, Math.round(b.e)));
    this.builder = b;
    this.notify();
  }

  /** Neutron number closest to the valley of stability for the builder's Z. */
  builderStableN() {
    const Z = this.builder.Z;
    let best = 0, bd = Infinity;
    for (let N = 0; N <= 200; N++) {
      const d = Math.abs(stableZ(Z + N) - Z);
      if (d < bd) { bd = d; best = N; }
    }
    return Z === 1 ? 0 : best;
  }

  spawnCustom(count = 1) {
    const { Z, N, e, motion } = this.builder;
    if (!isPlausible(Z, N)) { this.showToast('That nuclide is far beyond the drip lines — it cannot exist even briefly.', 'warn'); return; }
    const made = this.perform({ type: 'spawn', Z, A: Z + N, electrons: e, count, atRest: motion === 'rest', motion });
    if (made.length) {
      this.sim.log(`Built ${count > 1 ? made.length + '× ' : ''}${nuclideLabel(Z, Z + N)} (${Z}p, ${N}n, ${e}e⁻${Z - e ? `, charge ${Z - e > 0 ? '+' : ''}${Z - e}` : ''}).`, 'info');
      if (count === 1) this.selectedId = made[0].id;
      this.frameNew(made);
    }
    this.drainEvents();
    this.audio.play('ui');
    this.notify();
  }

  /** Make Shift+click place the builder's custom atom. */
  useBuilderForPlacement() {
    const { Z, N, e } = this.builder;
    this.selection = { Z, A: Z + N, isomer: false, ionized: e === 0, electrons: e };
    this.showToast(`Shift+click in the scene now places ${nuclideLabel(Z, Z + N)} (${e} e⁻).`);
  }

  // ---------------------------------------------------------------- demos & stellar evolution
  /** Collision speed that reliably overcomes the (softened, illustrative) Coulomb barrier at contact. */
  barrierSpeed(Za, Aa, Zb, Ab) {
    const S = this.sim.settings.movementSpeed;
    const contact = nuclearRadius(Aa) + nuclearRadius(Ab);
    const U = (K_COULOMB * this.sim.settings.electroStrength * Za * Zb) / Math.sqrt(contact * contact + SOFTENING * SOFTENING);
    const mu = (Aa * Ab) / (Aa + Ab);
    return Math.min(60 * S, Math.sqrt((2 * (1.6 * U + 25)) / mu));
  }

  /** Two bare nuclei approaching head-on through `center` along `axis`; reaction guaranteed on contact. */
  launchPair([Za, Aa], [Zb, Ab], center = [0, 0, 0], axis = [1, 0, 0]) {
    const sim = this.sim;
    const vrel = this.barrierSpeed(Za, Aa, Zb, Ab);
    const va = (vrel * Ab) / (Aa + Ab), vb = (vrel * Aa) / (Aa + Ab);
    const d = 9;
    const pa = center.map((c, i) => c - axis[i] * d), pb = center.map((c, i) => c + axis[i] * d);
    const a = sim.spawnAtom(Za, Aa, { ionized: true, pos: pa, vel: axis.map((x) => x * va) });
    if (!a) return null;
    const b = sim.spawnAtom(Zb, Ab, { ionized: true, pos: pb, vel: axis.map((x) => -x * vb) });
    if (!b) { sim.removeBody(a.id); return null; }
    a.demoWith = b.id; b.demoWith = a.id;
    return [a, b];
  }

  baseDemoSettings(extra) {
    const keep = this.keepDisplaySettings();
    return {
      ...DEFAULT_SETTINGS, ...keep,
      temperature: 0, thermalBath: false, confinement: 0, gravity: false, naturalDecay: true, decayAccel: 1,
      electroStrength: 1, reflectNeutrons: true, ...extra,
    };
  }

  runDemo(id) {
    const entry = LIBRARY_BY_ID[id];
    if (!entry) return;
    this.presetId = 'empty';
    this.stellar = null;
    this.sim.settings = this.baseDemoSettings();
    this.freshScene();
    this.resetRunState();
    const sim = this.sim;
    const S = sim.settings.movementSpeed;
    const st = entry.setup;
    let focus = null;
    if (st.type === 'collide') {
      const pair = this.launchPair(st.a, st.b, [0, 0, 0], [1, 0, 0]);
      if (pair) this.selectedId = pair[0].id;
    } else if (st.type === 'neutron') {
      const [Z, A] = st.target;
      const t = sim.spawnAtom(Z, A, { pos: [3, 0, 0], atRest: true });
      const n = sim.spawnNeutron([-13, 0, 0], [(st.fast ? 18 : 4.5) * S, 0, 0]);
      n.demoWith = t.id;
      t.demoWith = -1; // protected from natural decay until hit
      this.selectedId = n.id;
    } else if (st.type === 'decay') {
      const b = sim.spawnAtom(st.Z, st.A, { pos: [0, 0, 0], atRest: true, isomer: !!st.isomer });
      b.demoWith = -1;
      this.demo = { pendingDecay: { at: 0.8, id: b.id, mode: st.mode } };
      this.selectedId = b.id;
      focus = b;
    } else if (st.type === 'freeN') {
      const n = sim.spawnNeutron([0, 0, 0], [0, 0, 0]);
      n.demoWith = -1;
      this.demo = { pendingDecay: { at: 0.8, id: n.id, mode: 'neutron' } };
      this.selectedId = n.id;
    }
    this.demo = { ...(this.demo || {}), title: entry.title };
    sim.log(`Demo: ${entry.title} — ${entry.equations[0]}. Demo mode guarantees the reaction on contact; in real matter most encounters just scatter.`, 'info');
    sim.events.length = 0;
    this.drainEvents();
    if (this.renderer) {
      this.renderer.clearEffects();
      this.renderer.clearTracks();
      this.renderer.frameDemo(st.type === 'neutron' ? 36 : focus ? 17 : 26);
    }
    this.play();
  }

  /** Start (or restart) a stellar-evolution stage. */
  runStellar(index, autoplay = true) {
    const stage = STAGES[Math.max(0, Math.min(STAGES.length - 1, index))];
    this.presetId = 'empty';
    this.sim.settings = this.baseDemoSettings({ naturalDecay: true, decayAccel: 2, ...stage.settings });
    this.freshScene();
    this.resetRunState();
    stage.build(this.sim);
    this.sim.events.length = 0;
    this.stellar = { index: STAGES.indexOf(stage), nextT: 0.4, k: 0 };
    this.sim.log(`Stellar evolution — stage ${this.stellar.index + 1}/${STAGES.length}: ${stage.title}.`, 'info');
    this.drainEvents();
    if (this.renderer) { this.renderer.clearEffects(); this.renderer.clearTracks(); this.renderer.frameDemo(44); }
    this.viewScale = 'chamber';
    if (autoplay) this.play(); else this.notify();
  }

  stopStellar() {
    if (!this.stellar) return;
    this.stellar = null;
    this.loadPreset('stellar');
  }

  /**
   * Automatic inputs (demo decays, stellar showcase reactions). They are issued through perform()
   * so a replay reproduces them exactly; during a replay they come from the log instead.
   */
  runAutomation() {
    if (this.replay) return;
    const pd = this.demo && this.demo.pendingDecay;
    if (pd && this.sim.time >= pd.at) {
      this.demo.pendingDecay = null;
      if (!this.perform({ type: 'decay', id: pd.id, mode: pd.mode })) this.sim.log('The demo decay could not happen with the current particle limits.', 'warn');
    }
    const st = this.stellar;
    if (st && this.sim.time >= st.nextT) {
      const stage = STAGES[st.index];
      st.nextT = this.sim.time + SHOWCASE_INTERVAL;
      if (stage.pairs.length) {
        const [a, b] = stage.pairs[st.k++ % stage.pairs.length];
        const dir = inputDir();
        const c = [(Math.random() - 0.5) * BOX * 0.5, (Math.random() - 0.5) * BOX * 0.5, (Math.random() - 0.5) * BOX * 0.5];
        this.perform({ type: 'pair', a, b, center: c, axis: dir });
      } else if (stage.neutronTargets) {
        const targets = this.sim.bodies.filter((x) => x.kind === 'atom' && !x.dead && x.Z >= 26);
        if (targets.length) {
          const t = targets[st.k++ % targets.length];
          this.perform({ type: 'neutronAt', targetId: t.id, dir: inputDir() });
        }
      }
    }
  }

  // ---------------------------------------------------------------- experiment meta & objectives
  setMeta(meta) {
    this.meta = parseMeta(meta);
    this.objectiveDone = new Set();
    this.notify();
  }

  objectiveProgress(o) {
    const sim = this.sim, c = o.check;
    switch (c.kind) {
      case 'counter': return { value: sim.counters[c.key] || 0, target: c.min };
      case 'nuclide': {
        let n = 0;
        for (const b of sim.bodies) if (b.kind === 'atom' && !b.dead && b.Z === c.Z && b.A === c.A) n++;
        return { value: n, target: c.min };
      }
      case 'released': return { value: sim.energy.releasedMeV, target: c.min };
      case 'time': return { value: sim.time, target: c.min };
      default: return { value: this.objectiveDone.has(o.id) ? 1 : 0, target: 1 };
    }
  }

  evaluateObjectives() {
    if (!this.meta || !this.meta.objectives.length) return;
    const before = this.objectiveDone.size;
    for (const o of this.meta.objectives) {
      if (o.check.kind === 'manual' || this.objectiveDone.has(o.id)) continue;
      const p = this.objectiveProgress(o);
      if (p.value >= p.target) { this.objectiveDone.add(o.id); this.announce(`Objective complete: ${o.text}`); }
    }
    if (this.objectiveDone.size !== before && this.objectiveDone.size === this.meta.objectives.length) {
      this.showToast('🎯 All objectives complete!');
    }
  }

  toggleObjective(id) {
    if (this.objectiveDone.has(id)) this.objectiveDone.delete(id); else this.objectiveDone.add(id);
    this.notify();
  }

  // ---------------------------------------------------------------- save / load / share
  saveExperiment() {
    const data = buildExperiment(this);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const slug = this.meta && this.meta.title ? this.meta.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-|-$/g, '') : 'nucleus-experiment';
    downloadJSON(data, `${slug || 'nucleus-experiment'}-${stamp}.json`);
    this.showToast(`Saved ${data.sim.bodies.length} particles, t = ${this.sim.time.toFixed(2)} s.`);
    return data;
  }

  experimentJSON(pretty = true) { return JSON.stringify(buildExperiment(this), null, pretty ? 2 : 0); }

  async shareLink() {
    const token = await encodeShare(buildExperiment(this));
    const url = `${window.location.origin}${window.location.pathname}#exp=${token}`;
    return { url, length: url.length };
  }

  async loadShareToken(token) {
    try {
      const text = await decodeShare(token);
      return this.loadExperimentText(text, 'shared link');
    } catch (err) {
      this.showToast(`Could not open the shared experiment: ${err.message}`, 'warn');
      return false;
    }
  }

  /**
   * Load a session file. v6 files restore every workspace (Nuclear, the six Chemistry submodes and
   * the Sandbox). Older files are migrated:
   *   v5 (4.0.1) — its Molecular and Chemistry workspaces each go to the Chemistry submode that fits
   *                their scene (reaction → Reaction Laboratory, states of matter → States of Matter,
   *                crystal → Crystallography, anything else → Molecular Physics; if two want the same
   *                submode, the second goes to the next free one), the Sandbox and Nuclear as before;
   *   v4 (4.0.0) — the Nuclear workspace, plus its one molecular scene placed the same way;
   *   v2 / v3    — the Nuclear workspace only (the other workspaces are left as they are).
   */
  loadExperimentText(text, name = 'file') {
    let exp;
    try {
      // parsed inside the Nuclear workspace: parsing assigns particle ids
      exp = this.withNuclear('nuclear', () => parseExperiment(text, this.sim.limits));
    } catch (err) {
      this.showToast(`Could not load ${name}: ${err.message}`, 'warn');
      return false;
    }
    if (this.state === 'playing' || this.replay || this.playback) this.pause();
    const audio = { sound: this.sim.settings.sound, volume: this.sim.settings.volume };
    this.stashActive();
    const W = this.workspaces;
    let fileWs = exp.mode === 'chemistry' && exp.version >= 6 ? (SUB_IDS.includes(exp.sub) ? exp.sub : 'molecular') : MODE_IDS.includes(exp.mode) && exp.mode !== 'chemistry' ? exp.mode : 'nuclear';
    const warn = [];
    const info = [];
    // Nuclear workspace: the top level of every file version
    this.withNuclear('nuclear', () => this.applyNuclear(exp, name, audio));
    W.nuclear.camera = exp.camera; W.nuclear.near = null; W.nuclear.minDistance = null;
    W.nuclear.initialized = true;
    W.nuclear.ui = { ...DEFAULT_TABS.nuclear };
    const molWs = (id, scene, camera) => {
      const ws = W[id];
      ws.initialized = true;
      ws.state = 'stopped';
      ws.log = [];
      ws.camera = parseCamera(camera);
      ws.near = 0.05; ws.minDistance = 1;
      ws.ui = { ...DEFAULT_TABS[id] };
      if (!scene) { ws.lab.loadEmpty(); return; }
      try {
        const r = ws.lab.restoreScene(scene);
        if (r.skipped) warn.push(`${r.skipped} invalid or excess molecules were skipped (${id} workspace).`);
      } catch (err) { warn.push(`The ${id} workspace could not be loaded: ${err.message}`); ws.lab.loadEmpty(); }
      ws.lab.undoStack.length = 0; ws.lab.redoStack.length = 0; ws.lab.snapshotAtPlay = null;
    };
    const resetWs = (id) => {
      const ws = W[id];
      ws.initialized = false; ws.state = 'stopped'; ws.log = []; ws.camera = null; ws.ui = { ...DEFAULT_TABS[id] };
      if (ws.lab) { ws.lab.loadEmpty(); ws.lab.chemHistory = []; }
      if (id === 'sandbox') this.withNuclear('sandbox', () => { this.loadPreset('empty'); this.meta = null; });
    };
    const has = (x) => x && x.initialized !== false;
    const loadSandbox = (w) => {
      if (has(w)) {
        if (w.nuclear) {
          try {
            this.withNuclear('sandbox', () => this.applyNuclear(parseNuclearBlock(w.nuclear, this.sim.limits), name, audio, true));
          } catch (err) { warn.push(`The sandbox's nuclear world could not be loaded: ${err.message}`); }
        }
        molWs('sandbox', w.molecular, w.camera);
      } else resetWs('sandbox');
    };
    /** 4.0.x files: put a molecular scene into the Chemistry submode that fits it (first free one). */
    const used = new Set();
    const place = (scene, camera, oldName) => {
      const kind = scene && scene.scene && typeof scene.scene.kind === 'string' ? scene.scene.kind : 'empty';
      const order = [SCENE_HOME[kind] || 'molecular', 'molecular', 'builder', 'reactions', 'matter', 'crystal', 'demos'];
      const id = order.find((x) => !used.has(x));
      used.add(id);
      molWs(id, scene, camera);
      info.push(`${oldName} workspace of the 4.0 file → ${this.workspaceLabel(id)}.`);
      return id;
    };
    const w = exp.workspaces;
    if (w && exp.version >= 6) {
      for (const id of SUB_IDS) {
        const x = w[id];
        if (has(x)) molWs(id, x.molecular || (id === 'molecular' ? exp.molecular : null), x.camera); else resetWs(id);
      }
      loadSandbox(w.sandbox);
    } else if (w) {
      // v5 (4.0.1): Molecular + Chemistry workspaces → Chemistry Workshop submodes
      for (const id of SUB_IDS) resetWs(id);
      let molTo = null, chemTo = null;
      if (exp.molecular || has(w.molecular)) molTo = place(exp.molecular, w.molecular && w.molecular.camera, 'Molecular');
      if (has(w.chemistry)) chemTo = place(w.chemistry.molecular, w.chemistry.camera, 'Chemistry');
      loadSandbox(w.sandbox);
      if (exp.mode === 'molecular') fileWs = molTo || 'molecular';
      else if (exp.mode === 'chemistry') fileWs = chemTo || 'reactions';
    } else if (exp.molecular) {
      // v4: one shared molecular world, saved in the file's mode
      const to = place(exp.molecular, null, exp.mode === 'chemistry' ? 'Chemistry' : 'Molecular');
      if (exp.mode === 'molecular' || exp.mode === 'chemistry') fileWs = to;
    }
    // open the file's mode / submode with the loaded data
    this.slowMo.t = 0; this.timeScale = 1;
    if (this.renderer) { this.renderer.cancelCamAnim(); if (this.renderer.chemFx) this.renderer.chemFx.clear(); }
    if (SUB_IDS.includes(fileWs)) { this.mode = 'chemistry'; this.sub = fileWs; } else this.mode = fileWs;
    this.enterWorkspace(fileWs); // (initialises it first if the file left it empty)
    this.state = 'stopped';
    for (const m of info) this.log.unshift({ t: 0, text: m, type: 'info', id: Math.random() });
    for (const m of warn) this.log.unshift({ t: 0, text: m, type: 'warn', id: Math.random() });
    this.showToast(`Loaded ${exp.meta && exp.meta.title ? exp.meta.title : name}.`);
    this.markDirty();
    this.notify();
    return true;
  }

  /** Apply a parsed nuclear block to the nuclear world that is currently loaded (see withNuclear). */
  applyNuclear(exp, name, keepAudio, quiet = false) {
    this.sim.settings = { ...exp.settings, ...keepAudio };
    this.sim.reset();
    this.sim.events.length = 0;
    this.sim.logs.length = 0;
    this.stellar = null;
    this.sim.bodies.push(...exp.bodies);
    this.sim.time = exp.time;
    this.sim.counters = { ...this.sim.counters, ...exp.counters };
    this.sim.energy = exp.energy;
    this.sim.history = exp.history;
    this.sim.reactions = exp.reactions;
    this.sim.reactionSeq = exp.reactions.length;
    this.resetRunState();
    this.seenReactions = this.sim.reactionSeq;
    if (exp.seed != null) this.seed = exp.seed;
    if (exp.rngState != null) setRngState(exp.rngState); else setSeed(this.seed);
    this.meta = exp.meta;
    this.presetId = PRESET_BY_ID[exp.presetId] ? exp.presetId : 'empty';
    if (exp.selectedIndex >= 0) this.selectedId = exp.bodies[exp.selectedIndex].id;
    if (!quiet) {
      const title = exp.meta && exp.meta.title ? `"${exp.meta.title}"` : `"${name}"`;
      this.sim.log(`Loaded experiment ${title} (${exp.bodies.length} particles, t = ${exp.time.toFixed(2)} s${exp.savedAt ? `, saved ${exp.savedAt.slice(0, 16).replace('T', ' ')}` : ''}${exp.version < 3 ? ', v2 file' : ''}). Press Play to continue.`, 'info');
    }
    if (exp.dropped) this.sim.log(`${exp.dropped} invalid or excess particles in the file were skipped.`, 'warn');
    this.drainEvents();
  }

  loadExperimentFile(file) {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) { this.showToast('File too large (max 20 MB).', 'warn'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result);
      // a molecule file (from the molecular builder) is imported into the molecular chamber
      if (/"format"\s*:\s*"nucleus-engine-molecules"/.test(text.slice(0, 400))) {
        if (!this.molecularActive()) this.setMode('molecular');
        this.mol.importText(text);
        return;
      }
      this.loadExperimentText(text, file.name);
    };
    reader.onerror = () => this.showToast('Could not read the file.', 'warn');
    reader.readAsText(file);
  }

  // ---------------------------------------------------------------- screenshot
  screenshot(opts = {}) {
    if (!this.renderer) return null;
    const url = this.renderer.captureImage(opts);
    if (opts.download !== false) {
      const a = document.createElement('a');
      a.href = url;
      a.download = `nucleus-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}${opts.transparent ? '-transparent' : ''}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      this.showToast(`Screenshot saved${opts.transparent ? ' (transparent background)' : ''}.`);
    }
    return url;
  }

  // ---------------------------------------------------------------- cinematic mode & tutorial
  setCinematic(on) {
    if (on === this.cinematic) return;
    this.cinematic = on;
    if (this.renderer) this.renderer.setCinematic(on);
    if (on) {
      const el = document.documentElement;
      if (el.requestFullscreen && !document.fullscreenElement) el.requestFullscreen().catch(() => {});
    } else if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
    this.notify();
  }

  togglePerf() { this.perfOpen = !this.perfOpen; this.notify(); }

  setTab(side, tab) { this.ui = { ...this.ui, [side]: tab }; this.notify(); }

  setEditorOpen(open) { this.editorOpen = open; this.notify(); }

  openTutorial(step = 0, kind = null) { this.tutorial = { open: true, step, kind: kind || (this.mode === 'nuclear' ? 'nuclear' : 'mol') }; this.notify(); }
  tutorialGo(step) { this.tutorial = { ...this.tutorial, open: true, step }; this.notify(); }
  closeTutorial(done = true) {
    const kind = this.tutorial.kind;
    this.tutorial = { open: false, step: 0, kind };
    const key = kind === 'mol' ? 'molTutorialDone' : 'tutorialDone';
    if (done && !this.prefs[key]) this.setPref(key, true);
    this.notify();
  }

  /** Frame-time statistics for the performance monitor. */
  perfStats() {
    const p = this.perf;
    const n = p.count;
    if (!n) return null;
    const arr = [];
    for (let i = 0; i < n; i++) arr.push(p.frameMs[(p.head - n + i + FRAME_HISTORY) % FRAME_HISTORY]);
    const sorted = arr.slice().sort((a, b) => a - b);
    const avg = arr.reduce((s, v) => s + v, 0) / n;
    const p99 = sorted[Math.min(n - 1, Math.floor(n * 0.99))];
    return { series: arr, avg, fpsAvg: 1000 / avg, low1: 1000 / p99, worst: sorted[n - 1] };
  }

  counts() {
    let atoms = 0, neutrons = 0, radiation = 0;
    for (const b of this.sim.bodies) {
      if (b.kind === 'atom') atoms++; else if (b.kind === 'neutron') neutrons++; else if (isRadiation(b)) radiation++;
    }
    return { atoms, neutrons, radiation, bodies: this.sim.bodies.length };
  }
}

export { FRAME_INTERVAL, STAGES };
