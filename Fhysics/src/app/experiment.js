// Save / load experiments as JSON files.
// Files are validated field by field on load: unknown fields are ignored, numbers are range-checked,
// particle counts are capped, so a hand-edited or foreign file cannot break the simulation.

import { makeAtom, makeNeutron, makeRadiation, RADIATION_STYLE, setNextId } from '../physics/bodies.js';
import { DEFAULT_SETTINGS, BOX } from '../physics/simulation.js';
/** Validate a saved camera { position: [x,y,z], target: [x,y,z] } (or return null). */
export function parseCamera(c) {
  const ok = (a, lim) => Array.isArray(a) && a.length === 3 && a.every((v) => typeof v === 'number' && isFinite(v)) ? a.map((v) => Math.max(-lim, Math.min(lim, v))) : null;
  if (!c || typeof c !== 'object') return null;
  const position = ok(c.position, 300), target = ok(c.target, 300);
  return position && target ? { position, target } : null;
}

export const FORMAT = 'nucleus-engine-experiment';
// v3 added meta (title, description, objectives) and the random seed; v4 added the simulation mode and
// the molecular scene; v5 (4.0.1) stores every workspace separately (Nuclear, Molecular, Chemistry,
// Sandbox); v6 (4.1.0) has the Chemistry Workshop: one workspace per submode (molecular, builder,
// reactions, demos, matter, crystal) plus the running demonstration's state. v2–v5 files still load
// (v4 / v5 molecular workspaces are migrated into the matching Chemistry submodes).
export const FORMAT_VERSION = 6;
const SUB_KEYS = ['molecular', 'builder', 'reactions', 'demos', 'matter', 'crystal'];

const ENUMS = {
  colorMode: ['natural', 'speed', 'energy'],
  vectorScope: ['off', 'selected', 'all'],
  labels: ['off', 'element', 'isotope'],
};
const RANGES = {
  speed: [0.1, 10], dt: [1 / 480, 1 / 30], temperature: [0, 100], confinement: [0, 6], movementSpeed: [0.25, 3],
  density: [0.25, 3], electroStrength: [0, 3], fieldOpacity: [0.05, 1], trailLength: [0, 80], fxIntensity: [0, 2],
  restitution: [0, 1], decayAccel: [0.1, 10], volume: [0, 1], bloom: [0, 2], trackPersistence: [1, 30], visualScale: [0.5, 3],
};
const ORBITAL_FILTER = /^(all|[spdf]|[1-7][spdf](:[0-6])?)$/;

// Objective checks an experiment can define (evaluated live in the Objectives panel).
export const OBJECTIVE_KINDS = {
  counter: { label: 'Event count', keys: ['fusion', 'fission', 'decay', 'alpha', 'beta', 'gamma', 'capture', 'neutronEmission', 'collisions', 'ionizations'] },
  nuclide: { label: 'Atoms of a nuclide present' },
  released: { label: 'Nuclear energy released (MeV)' },
  time: { label: 'Simulated time (s)' },
  manual: { label: 'Tick by hand' },
};

function parseObjective(o, i) {
  if (!o || typeof o !== 'object') return null;
  const text = str(o.text, 200).trim();
  if (!text) return null;
  const c = o.check && typeof o.check === 'object' ? o.check : { kind: 'manual' };
  let check = { kind: 'manual' };
  if (c.kind === 'counter' && OBJECTIVE_KINDS.counter.keys.includes(c.key)) check = { kind: 'counter', key: c.key, min: Math.round(num(c.min, 1, 1e6, 1)) };
  else if (c.kind === 'nuclide' && int(c.Z, 1, 118) != null && int(c.A, 1, 320) != null) check = { kind: 'nuclide', Z: c.Z, A: c.A, min: Math.round(num(c.min, 1, 1000, 1)) };
  else if (c.kind === 'released') check = { kind: 'released', min: num(c.min, 0.001, 1e9, 1) };
  else if (c.kind === 'time') check = { kind: 'time', min: num(c.min, 0.1, 1e6, 10) };
  return { id: i + 1, text, check };
}

export function parseMeta(m) {
  if (!m || typeof m !== 'object') return null;
  const objectives = (Array.isArray(m.objectives) ? m.objectives : []).slice(0, 12).map(parseObjective).filter(Boolean);
  const meta = { title: str(m.title, 120).trim(), author: str(m.author, 80).trim(), description: str(m.description, 2000).trim(), objectives };
  return meta.title || meta.description || objectives.length ? meta : null;
}
const COUNTER_KEYS = ['fusion', 'fission', 'decay', 'alpha', 'beta', 'gamma', 'neutronEmission', 'capture', 'collisions', 'ionizations'];
const HISTORY_KEYS = ['t', 'atoms', 'neutrons', 'radiation', 'electrons', 'kinetic', 'released'];
const REACTION_TYPES = ['fusion', 'fission', 'decay', 'capture'];

const num = (v, lo, hi, def = 0) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);
const int = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);
const str = (v, max = 400) => (typeof v === 'string' ? v.slice(0, max) : '');
const r4 = (v) => Math.round(v * 1e4) / 1e4;

// ---------------------------------------------------------------- save
// Numbers are stored exactly (JSON round-trips doubles losslessly) so that continuing a loaded
// experiment reproduces the original run with the same random state (deterministic replay).
function serializeBody(b) {
  const o = { id: b.id, kind: b.kind, x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, age: b.age };
  if (b.kind === 'atom') { o.Z = b.Z; o.N = b.N; o.e = b.e; if (b.isomer) o.isomer = true; if (b.excite > 0) o.excite = r4(b.excite); }
  if (b.kind !== 'atom' && b.kind !== 'neutron') o.life = b.life;
  if (b.noReact) o.noReact = b.noReact;
  if (b.demoWith) o.demoWith = b.demoWith;
  if (b.lastHit) { o.lastHit = b.lastHit; o.lastHitT = b.lastHitT; }
  return o;
}

/**
 * The nuclear part of a workspace. `src` = { sim, meta, seed, rngState, presetId, selectedId, camera }
 * (the controller supplies it for the active nuclear world or a stored one).
 */
export function nuclearBlock(src) {
  const sim = src.sim;
  const live = sim.bodies.filter((b) => !b.dead);
  const sel = src.selectedId != null ? live.find((b) => b.id === src.selectedId) : null;
  return {
    meta: src.meta ? { ...src.meta, objectives: src.meta.objectives.map(({ text, check }) => ({ text, check })) } : null,
    seed: src.seed,
    rngState: src.rngState,
    presetId: src.presetId,
    settings: { ...sim.settings },
    camera: src.camera || null,
    selectedIndex: sel ? live.indexOf(sel) : -1,
    sim: {
      time: sim.time,
      counters: { ...sim.counters },
      energy: { ...sim.energy },
      history: sim.history,
      reactions: sim.reactions,
      bodies: live.map(serializeBody),
    },
  };
}

export function buildExperiment(ctrl) {
  // top level = the Nuclear workspace (the same layout as v2–v4 files)
  const ws = ctrl.workspaces;
  const out = {
    format: FORMAT,
    version: FORMAT_VERSION,
    app: 'Nucleus Engine 4.1.0',
    savedAt: new Date().toISOString(),
    mode: ctrl.mode || 'nuclear',
    sub: ctrl.sub || 'molecular',
    ...nuclearBlock(ctrl.nuclearSource('nuclear')),
  };
  if (!ws) return out; // (defensive: older controller)
  const scene = (id) => (ws[id].initialized ? ws[id].lab.serializeScene() : null);
  out.molecular = scene('molecular'); // Molecular Physics (at the top level, as in v4 / v5 files)
  out.workspaces = {
    nuclear: { initialized: ws.nuclear.initialized },
    ...Object.fromEntries(SUB_KEYS.map((id) => [id, { initialized: ws[id].initialized, molecular: id === 'molecular' ? null : scene(id), camera: ctrl.cameraOf(id) }])),
    sandbox: {
      initialized: ws.sandbox.initialized,
      nuclear: ws.sandbox.initialized ? nuclearBlock(ctrl.nuclearSource('sandbox')) : null,
      molecular: scene('sandbox'),
      camera: ctrl.cameraOf('sandbox'),
    },
  };
  return out;
}

export function downloadJSON(obj, filename) {
  const blob = new Blob([JSON.stringify(obj)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------------------------------------------------------------- load
function parseSettings(src) {
  const out = { ...DEFAULT_SETTINGS };
  if (!src || typeof src !== 'object') return out;
  for (const [k, def] of Object.entries(DEFAULT_SETTINGS)) {
    const v = src[k];
    if (v === undefined) continue;
    if (typeof def === 'boolean') { if (typeof v === 'boolean') out[k] = v; }
    else if (typeof def === 'number') { const r = RANGES[k] || [-1e6, 1e6]; out[k] = num(v, r[0], r[1], def); }
    else if (typeof def === 'string') {
      if (ENUMS[k] && ENUMS[k].includes(v)) out[k] = v;
      else if (k === 'orbitalFilter' && typeof v === 'string' && ORBITAL_FILTER.test(v)) out[k] = v;
    }
  }
  return out;
}

function parseBody(o, time) {
  if (!o || typeof o !== 'object') return null;
  const L = BOX - 0.3;
  let b = null;
  if (o.kind === 'atom') {
    const Z = int(o.Z, 1, 118), N = int(o.N, 0, 200);
    if (Z == null || N == null) return null;
    const e = int(o.e, 0, Z) ?? Z;
    b = makeAtom(Z, N, e, o.isomer === true);
    b.excite = num(o.excite, 0, 1, 0);
  } else if (o.kind === 'neutron') {
    b = makeNeutron();
  } else if (RADIATION_STYLE[o.kind]) {
    b = makeRadiation(o.kind);
    b.life = num(o.life, 0.05, 5, b.life);
  } else return null;
  b.x = num(o.x, -L, L); b.y = num(o.y, -L, L); b.z = num(o.z, -L, L);
  b.vx = num(o.vx, -200, 200); b.vy = num(o.vy, -200, 200); b.vz = num(o.vz, -200, 200);
  b.age = num(o.age, 0, 1e7, 0);
  // v3 files store the reaction cool-down exactly; older files get a short grace period
  b.noReact = typeof o.noReact === 'number' && isFinite(o.noReact) ? num(o.noReact, 0, time + 10, 0) : time + 0.05;
  if (Number.isInteger(o.demoWith) && Math.abs(o.demoWith) < 2 ** 31) b.demoWith = o.demoWith;
  if (Number.isInteger(o.lastHit) && o.lastHit > 0) { b.lastHit = o.lastHit; b.lastHitT = num(o.lastHitT, 0, time, 0); }
  if (Number.isInteger(o.id) && o.id > 0 && o.id < 2 ** 31) b.fileId = o.id;
  return b;
}

/**
 * Parse and validate an experiment file. Returns a plain object ready to apply, or throws an Error
 * with a user-readable message.
 */
export function parseExperiment(text, limits) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('The file is not valid JSON.'); }
  if (!data || typeof data !== 'object' || data.format !== FORMAT) throw new Error('This is not a Nucleus Engine experiment file.');
  if (typeof data.version !== 'number' || data.version > FORMAT_VERSION) throw new Error(`Unsupported file version (${data.version}).`);
  const nuc = parseNuclearBlock(data, limits);
  const ws = data.version >= 5 && data.workspaces && typeof data.workspaces === 'object' ? data.workspaces : null;
  const obj = (v) => (v && typeof v === 'object' ? v : null);
  return {
    ...nuc,
    savedAt: str(data.savedAt, 40),
    version: data.version,
    // validated field by field by MolLab.restoreScene / parseNuclearBlock when applied
    mode: data.version >= 4 && typeof data.mode === 'string' ? data.mode.slice(0, 20) : 'nuclear',
    sub: data.version >= 6 && typeof data.sub === 'string' ? data.sub.slice(0, 20) : null,
    molecular: data.version >= 4 ? obj(data.molecular) : null,
    workspaces: ws ? Object.fromEntries(['nuclear', 'chemistry', 'sandbox', ...SUB_KEYS].map((k) => [k, obj(ws[k])])) : null,
  };
}

/** Validate the nuclear part of a workspace (top level of a file, or a v5 sandbox workspace). */
export function parseNuclearBlock(data, limits) {
  if (!data || typeof data !== 'object') throw new Error('Missing nuclear workspace data.');
  const s = data.sim && typeof data.sim === 'object' ? data.sim : {};
  const time = num(s.time, 0, 1e7, 0);
  const caps = { atom: limits.maxAtoms, neutron: 220, radiation: limits.maxFree };
  const used = { atom: 0, neutron: 0, radiation: 0 };
  const bodies = [];
  const srcBodies = Array.isArray(s.bodies) ? s.bodies : [];
  const indexMap = new Map();
  let dropped = 0;
  srcBodies.forEach((o, i) => {
    const b = parseBody(o, time);
    if (!b) { dropped++; return; }
    const cls = b.kind === 'atom' || b.kind === 'neutron' ? b.kind : 'radiation';
    if (used[cls] >= caps[cls]) { dropped++; return; }
    used[cls]++;
    indexMap.set(i, bodies.length);
    bodies.push(b);
  });
  // keep the file's particle ids when they are all valid and unique (references such as a neutron's
  // last hit stay meaningful); otherwise the freshly assigned ids are used
  const ids = bodies.map((b) => b.fileId);
  if (ids.every((id) => id !== undefined) && new Set(ids).size === ids.length) {
    for (const b of bodies) b.id = b.fileId;
    setNextId(Math.max(...ids, 0) + 1);
  } else {
    for (const b of bodies) { b.lastHit = 0; if (b.demoWith > 0) b.demoWith = 0; }
  }
  for (const b of bodies) delete b.fileId;
  const counters = {};
  for (const k of COUNTER_KEYS) counters[k] = Math.round(num(s.counters?.[k], 0, 1e12, 0));
  const energy = { releasedMeV: num(s.energy?.releasedMeV, 0, 1e15, 0), heat: num(s.energy?.heat, 0, 1e15, 0) };
  const history = (Array.isArray(s.history) ? s.history : []).slice(-240).filter((h) => h && typeof h === 'object')
    .map((h) => Object.fromEntries(HISTORY_KEYS.map((k) => [k, num(h[k], 0, 1e15, 0)])))
    .filter((h) => h.t <= time + 1e-6);
  const reactions = (Array.isArray(s.reactions) ? s.reactions : []).slice(-600)
    .filter((r) => r && typeof r === 'object' && REACTION_TYPES.includes(r.type))
    .map((r, i) => Object.freeze({
      id: i + 1, t: num(r.t, 0, time, 0), type: r.type, title: str(r.title, 80), equation: str(r.equation, 200),
      q: num(r.q, -1e4, 1e4, 0), qSource: str(r.qSource, 40), note: str(r.note, 300),
      x: num(r.x, -BOX, BOX), y: num(r.y, -BOX, BOX), z: num(r.z, -BOX, BOX), demo: r.demo === true,
    }));
  let camera = null;
  const c = data.camera;
  if (c && Array.isArray(c.position) && Array.isArray(c.target) && c.position.length === 3 && c.target.length === 3) {
    camera = { position: c.position.map((v) => num(v, -300, 300, 0)), target: c.target.map((v) => num(v, -BOX * 2, BOX * 2, 0)) };
  }
  const selIdx = Number.isInteger(data.selectedIndex) && indexMap.has(data.selectedIndex) ? indexMap.get(data.selectedIndex) : -1;
  return {
    presetId: str(data.presetId, 40),
    settings: parseSettings(data.settings),
    time, counters, energy, history, reactions, bodies, camera,
    selectedIndex: selIdx,
    dropped,
    meta: parseMeta(data.meta),
    seed: Number.isInteger(data.seed) && data.seed >= 0 && data.seed <= 0xffffffff ? data.seed : null,
    rngState: Number.isInteger(data.rngState) && data.rngState >= 0 && data.rngState <= 0xffffffff ? data.rngState : null,
  };
}

// ---------------------------------------------------------------- share links
// An experiment is deflate-compressed and base64url-encoded into the URL fragment (#exp=…).
// The fragment is never sent to a server: opening the link loads the experiment locally.
const b64url = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64url = (str) => {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
};

async function pipe(bytes, stream) {
  const res = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await res.arrayBuffer());
}

export async function encodeShare(obj) {
  const raw = new TextEncoder().encode(JSON.stringify(obj));
  if (typeof CompressionStream === 'undefined') return 'j' + b64url(raw);
  return 'z' + b64url(await pipe(raw, new CompressionStream('deflate-raw')));
}

export async function decodeShare(token) {
  if (!token || token.length > 4e6) throw new Error('The share link is empty or too long.');
  try {
    const kind = token[0], bytes = unb64url(token.slice(1));
    if (kind === 'j') return new TextDecoder().decode(bytes);
    if (kind === 'z') {
      if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot decompress share links.');
      const out = await pipe(bytes, new DecompressionStream('deflate-raw'));
      if (out.length > 20 * 1024 * 1024) throw new Error('Shared experiment too large.');
      return new TextDecoder().decode(out);
    }
  } catch (err) {
    throw new Error(err.message && err.message.startsWith('Shared') ? err.message : 'The share link is damaged.');
  }
  throw new Error('Unknown share-link format.');
}
