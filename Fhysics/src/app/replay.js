// Deterministic replay.
//
// A run = (starting snapshot incl. random-number state) + (the size of every physics step) +
// (every user action, tagged with the step index at which it happened). Re-applying the same
// actions before the same steps from the same snapshot reproduces the run bit for bit, because
// all physics randomness comes from the seeded generator (physics/random.js).
//
// `stateHash` fingerprints the physical state (positions, velocities, composition, counters)
// so a replay can verify that it reached exactly the same state as the original run.

export class RunLog {
  constructor(startSnapshot, seed) {
    this.start = startSnapshot;
    this.seed = seed;
    this.startStep = startSnapshot.stepCount || 0;
    this.dts = new Float64Array(4096);
    this.steps = 0;
    this.actions = [];
  }

  recordStep(dt) {
    if (this.steps >= this.dts.length) {
      const grown = new Float64Array(this.dts.length * 2);
      grown.set(this.dts);
      this.dts = grown;
    }
    this.dts[this.steps++] = dt;
  }

  /** `step` is the absolute sim.stepCount before which the action takes effect. */
  recordAction(step, action) { this.actions.push({ ...action, step }); }

  /** Cut the log back to a past state (used when the user resumes from a rewound frame). */
  truncate(stepCount, actionCount) {
    this.steps = Math.max(0, Math.min(this.steps, stepCount - this.startStep));
    if (actionCount !== undefined) this.actions.length = Math.min(this.actions.length, actionCount);
  }

  get endStep() { return this.startStep + this.steps; }
}

// FNV-1a over the exact IEEE-754 bit patterns: equal hash ⇔ (practically) identical state.
const buf = new DataView(new ArrayBuffer(8));
function mixNumber(h, v) {
  buf.setFloat64(0, v);
  for (let i = 0; i < 8; i++) h = Math.imul(h ^ buf.getUint8(i), 16777619);
  return h;
}

export function stateHash(sim) {
  let h = 2166136261;
  h = mixNumber(h, sim.bodies.length);
  for (const b of sim.bodies) {
    if (b.dead) continue;
    h = mixNumber(h, b.id);
    h = mixNumber(h, b.Z || 0); h = mixNumber(h, b.N || 0); h = mixNumber(h, b.e || 0);
    h = mixNumber(h, b.x); h = mixNumber(h, b.y); h = mixNumber(h, b.z);
    h = mixNumber(h, b.vx); h = mixNumber(h, b.vy); h = mixNumber(h, b.vz);
  }
  for (const k of Object.keys(sim.counters).sort()) h = mixNumber(h, sim.counters[k]);
  h = mixNumber(h, sim.energy.releasedMeV);
  h = mixNumber(h, sim.stepCount);
  return (h >>> 0).toString(16).padStart(8, '0');
}
