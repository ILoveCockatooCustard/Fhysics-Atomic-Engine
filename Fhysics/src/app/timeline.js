// Simulation timeline: a bounded buffer of keyframes recorded while the simulation runs.
// It supports scrubbing, rewinding, frame-by-frame review and branching (resuming from a past frame).
//
// Keyframes are exact copies of the simulation state, so stepping to a frame is exact.
// Between keyframes, positions are linearly interpolated for smooth rewind playback (visual only).
// Each keyframe also stores the seeded random-number state and step count, so resuming from a past
// frame continues exactly as the original run did unless the user changes something.

import { cloneBody, getNextId, setNextId } from '../physics/bodies.js';
import { getRngState, setRngState } from '../physics/random.js';

export const FRAME_INTERVAL = 0.1; // simulated seconds between keyframes
const MAX_FRAMES = 600;
const BODY_BUDGET = 80000; // total body copies kept (bounds memory for big scenes)

export class Timeline {
  constructor() {
    this.onCapture = null; // optional hook to attach extra data to each frame (e.g. replay-log length)
    this.clear();
  }

  clear() {
    this.frames = [];
    this.records = 0;
    this.cursor = -1; // -1 = live, otherwise index of the frame being reviewed
    this.pos = 0; // fractional frame position while reviewing
    this.saved = null; // full history / reactions while reviewing
    this.lastT = -Infinity;
  }

  get reviewing() { return this.cursor >= 0; }
  get length() { return this.frames.length; }
  get startT() { return this.frames.length ? this.frames[0].t : 0; }
  get endT() { return this.frames.length ? this.frames[this.frames.length - 1].t : 0; }

  capture(sim) {
    const f = {
      t: sim.time,
      bodies: sim.bodies.map(cloneBody),
      counters: { ...sim.counters },
      energy: { ...sim.energy },
      nextId: getNextId(),
      historyT: sim.historyT,
      rngState: getRngState(),
      stepCount: sim.stepCount,
      acc: sim.acc,
      map: null,
    };
    if (this.onCapture) this.onCapture(f);
    return f;
  }

  /** Record a keyframe if enough simulated time has passed (or always when `force`). */
  record(sim, force = false) {
    if (this.reviewing) return;
    if (!force && sim.time - this.lastT < FRAME_INTERVAL - 1e-9) return;
    // time moved backwards (e.g. Stop restored an older state): drop the now-invalid future
    while (this.frames.length && this.frames[this.frames.length - 1].t >= sim.time - 1e-9) {
      this.records -= this.frames.pop().bodies.length;
    }
    const f = this.capture(sim);
    this.frames.push(f);
    this.records += f.bodies.length;
    this.lastT = sim.time;
    while (this.frames.length > 2 && (this.frames.length > MAX_FRAMES || this.records > BODY_BUDGET)) {
      this.records -= this.frames.shift().bodies.length;
    }
  }

  idMap(f) {
    if (!f.map) { f.map = new Map(); for (const b of f.bodies) f.map.set(b.id, b); }
    return f.map;
  }

  /** Fractional frame position for a simulated time. */
  posForTime(t) {
    const fr = this.frames;
    if (!fr.length) return 0;
    if (t <= fr[0].t) return 0;
    if (t >= fr[fr.length - 1].t) return fr.length - 1;
    let lo = 0, hi = fr.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (fr[mid].t <= t) lo = mid; else hi = mid; }
    return lo + (t - fr[lo].t) / Math.max(1e-9, fr[hi].t - fr[lo].t);
  }

  /** Enter review mode (if needed) and show the state at fractional frame position `pos`. */
  seek(sim, pos) {
    if (!this.frames.length) return false;
    if (!this.reviewing) {
      this.record(sim, true); // make sure the live state is the newest frame
      this.saved = { history: sim.history, reactions: sim.reactions, reactionSeq: sim.reactionSeq };
    }
    const last = this.frames.length - 1;
    pos = Math.max(0, Math.min(last, pos));
    const i = Math.floor(pos + 1e-9);
    const f = pos - i;
    const A = this.frames[i], B = this.frames[i + 1];
    const prev = new Map();
    for (const b of sim.bodies) prev.set(b.id, b);
    const bodies = A.bodies.map(cloneBody);
    if (B && f > 1e-6) {
      const map = this.idMap(B);
      for (const b of bodies) {
        const o = map.get(b.id);
        if (o) { b.x += (o.x - b.x) * f; b.y += (o.y - b.y) * f; b.z += (o.z - b.z) * f; }
      }
    }
    // keep the renderer's per-atom caches when the atom did not change
    for (const b of bodies) {
      const p = prev.get(b.id);
      if (p && p.visual && p.version === b.version && p.kind === b.kind && p.Z === b.Z && p.N === b.N && p.e === b.e) b.visual = p.visual;
    }
    this.buildTrails(bodies, i, sim.settings.trailLength);
    sim.bodies = bodies;
    sim.time = B && f > 1e-6 ? A.t + (B.t - A.t) * f : A.t;
    sim.counters = { ...A.counters };
    sim.energy = { ...A.energy };
    sim.historyT = A.historyT;
    sim.pending = [];
    sim.history = this.saved.history.filter((h) => h.t <= sim.time + 1e-9);
    sim.reactions = this.saved.reactions.filter((r) => r.t <= sim.time + 1e-9);
    sim.reactionSeq = this.saved.reactionSeq;
    setNextId(A.nextId);
    setRngState(A.rngState);
    sim.stepCount = A.stepCount;
    sim.acc = A.acc;
    this.cursor = i;
    this.pos = pos;
    return true;
  }

  /** Recreate motion trails from the preceding keyframes. */
  buildTrails(bodies, i, trailLength) {
    const len = Math.round(trailLength);
    if (len <= 1) return;
    const L = Math.min(16, Math.max(1, Math.round(len / 3)));
    const maps = [];
    for (let k = L; k >= 1; k--) if (i - k >= 0) maps.push(this.idMap(this.frames[i - k]));
    for (const b of bodies) {
      const tr = new Float32Array(len * 3);
      let n = 0;
      for (const m of maps) {
        const o = m.get(b.id);
        if (!o || n >= len) continue;
        tr[n * 3] = o.x; tr[n * 3 + 1] = o.y; tr[n * 3 + 2] = o.z;
        n++;
      }
      b.trail = tr; b.trailCount = n; b.trailHead = n % len; b.trailT = 0;
    }
  }

  /** Leave review mode and continue from the reviewed frame; the recorded future is discarded. */
  branch(sim) {
    if (!this.reviewing) return false;
    this.seek(sim, Math.round(this.pos)); // resume from an exact keyframe
    const keep = this.cursor + 1;
    while (this.frames.length > keep) this.records -= this.frames.pop().bodies.length;
    const frame = this.frames[this.frames.length - 1];
    this.lastT = frame ? frame.t : -Infinity;
    this.saved = null;
    this.cursor = -1;
    return frame;
  }
}
