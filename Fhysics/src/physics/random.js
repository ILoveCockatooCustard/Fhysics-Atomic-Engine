// Seeded pseudo-random numbers for the physics simulation (deterministic replay).
//
// All physics randomness (thermal velocities, reaction probabilities, decay timing, emission
// directions) draws from this generator. Given the same seed, the same starting scene and the
// same sequence of user actions at the same simulation steps, a run reproduces bit for bit.
// Purely visual randomness (cloud sampling, sparks, camera shake) uses Math.random instead,
// so rendering never changes the physics.
//
// Generator: mulberry32 — 32-bit state, period 2^32, fast; plenty for a sandbox (not cryptographic).

let state = 0x9e3779b9 >>> 0;

/** Uniform random number in [0, 1). */
export function rng() {
  state = (state + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Seed from any integer (or string). */
export function setSeed(seed) {
  if (typeof seed === 'string') {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
    seed = h;
  }
  state = (Number(seed) >>> 0) ^ 0x9e3779b9;
}

export function getRngState() { return state >>> 0; }
export function setRngState(s) { state = Number(s) >>> 0; }

/** A fresh random seed for "New seed" (uses the non-deterministic browser source). */
export function newSeed() { return Math.floor(Math.random() * 0xffffffff) >>> 0; }

/** Standard normal deviate (Box–Muller). */
export function gauss() {
  let u = 0, v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Uniform random unit vector. */
export function randomDir() {
  const z = rng() * 2 - 1, t = rng() * Math.PI * 2, r = Math.sqrt(1 - z * z);
  return [r * Math.cos(t), r * Math.sin(t), z];
}
