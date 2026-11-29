// Atomic orbitals for the quantum visualisation mode.
//
// What is exact and what is approximate:
//  - Angular shapes: real spherical harmonics Y_lm for s, p, d, f (l = 0…3) — exact for any
//    central potential, so the lobes and nodal planes are correct.
//  - Radial distribution: hydrogen-like P(r) = r²·R_nl(r)² (exact for one-electron atoms). In
//    many-electron atoms the real radial shapes differ (screening); we use the hydrogen-like form
//    and rescale each shell to the drawing radius. → approximation, labelled in the UI.
//  - Electron configuration: Madelung (n + l) filling order, with the well-known ground-state
//    exceptions of neutral atoms (e.g. Cr 3d⁵4s¹, Cu 3d¹⁰4s¹, Pd 4d¹⁰). Ions are filled with the
//    same order — real transition-metal ions lose their 4s electrons first. → approximation.
//  - Sizes are not to scale (the whole drawing is a visual aid).

export const L_LETTERS = ['s', 'p', 'd', 'f'];
export const ORBITAL_COLORS = { s: [0.37, 0.94, 1.0], p: [0.48, 1.0, 0.55], d: [1.0, 0.72, 0.28], f: [1.0, 0.42, 0.92] };
export const ORBITAL_CSS = { s: '#5ef0ff', p: '#7aff8c', d: '#ffb847', f: '#ff6beb' };

// Subshells in Madelung order (n + l, then n).
const ORDER = [];
for (let n = 1; n <= 7; n++) for (let l = 0; l < Math.min(n, 4); l++) ORDER.push([n, l]);
ORDER.sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]) || a[0] - b[0]);

// Ground-state exceptions for neutral atoms: subshell occupancy changes relative to Madelung.
const EXCEPTIONS = {
  24: { '4s': -1, '3d': 1 }, 29: { '4s': -1, '3d': 1 },
  41: { '5s': -1, '4d': 1 }, 42: { '5s': -1, '4d': 1 }, 44: { '5s': -1, '4d': 1 }, 45: { '5s': -1, '4d': 1 },
  46: { '5s': -2, '4d': 2 }, 47: { '5s': -1, '4d': 1 },
  57: { '4f': -1, '5d': 1 }, 58: { '4f': -1, '5d': 1 }, 64: { '4f': -1, '5d': 1 },
  78: { '6s': -1, '5d': 1 }, 79: { '6s': -1, '5d': 1 },
  89: { '5f': -1, '6d': 1 }, 90: { '5f': -2, '6d': 2 }, 91: { '5f': -1, '6d': 1 }, 92: { '5f': -1, '6d': 1 },
  93: { '5f': -1, '6d': 1 }, 96: { '5f': -1, '6d': 1 },
};

const cfgCache = new Map();
/** Subshell occupancies [{n, l, count, label}] for `e` electrons of element Z. */
export function electronConfiguration(Z, e) {
  const key = `${Z}:${e}`;
  if (cfgCache.has(key)) return cfgCache.get(key);
  const occ = new Map();
  let left = e;
  for (const [n, l] of ORDER) {
    if (left <= 0) break;
    const k = Math.min(2 * (2 * l + 1), left);
    occ.set(`${n}${L_LETTERS[l]}`, k);
    left -= k;
  }
  const exc = e === Z ? EXCEPTIONS[Z] : null;
  if (exc) for (const [sub, d] of Object.entries(exc)) occ.set(sub, (occ.get(sub) || 0) + d);
  const out = [];
  for (const [n, l] of ORDER) {
    const label = `${n}${L_LETTERS[l]}`;
    const count = occ.get(label) || 0;
    if (count > 0) out.push({ n, l, count, label });
  }
  cfgCache.set(key, out);
  return out;
}

const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
const sup = (k) => String(k).split('').map((c) => SUP[c]).join('');
const NOBLE = [[86, 'Rn'], [54, 'Xe'], [36, 'Kr'], [18, 'Ar'], [10, 'Ne'], [2, 'He']];

/** Text such as "[Ar] 3d⁵ 4s¹" (noble-gas core notation, subshells in n order). */
export function configString(Z, e) {
  const cfg = electronConfiguration(Z, e);
  if (!cfg.length) return 'no electrons (bare nucleus)';
  let core = '', coreSet = new Set();
  for (const [z, sym] of NOBLE) {
    if (e <= z) continue;
    const coreCfg = electronConfiguration(z, z);
    const ok = coreCfg.every((c) => (cfg.find((x) => x.label === c.label) || {}).count === c.count);
    if (ok) { core = `[${sym}] `; coreSet = new Set(coreCfg.map((c) => c.label)); break; }
  }
  const rest = cfg.filter((c) => !coreSet.has(c.label)).sort((a, b) => a.n - b.n || a.l - b.l);
  return core + rest.map((c) => `${c.label}${sup(c.count)}`).join(' ');
}

// ---------------------------------------------------------------- angular part
// Real spherical harmonics (unnormalised polynomials in the unit vector x, y, z).
const ANG = [
  [() => 1],
  [(x) => x, (x, y) => y, (x, y, z) => z],
  [(x, y) => x * y, (x, y, z) => y * z, (x, y, z) => 3 * z * z - 1, (x, y, z) => x * z, (x, y) => x * x - y * y],
  [(x, y) => y * (3 * x * x - y * y), (x, y, z) => x * y * z, (x, y, z) => y * (5 * z * z - 1), (x, y, z) => z * (5 * z * z - 3),
    (x, y, z) => x * (5 * z * z - 1), (x, y, z) => z * (x * x - y * y), (x, y) => x * (x * x - 3 * y * y)],
];
// maximum of f² over the sphere (for rejection sampling), measured numerically once
const ANG_MAX = ANG.map((fs) => fs.map((f) => {
  let m = 0;
  for (let i = 0; i < 4000; i++) {
    const z = (i / 3999) * 2 - 1, t = i * 2.399963, r = Math.sqrt(1 - z * z);
    const v = f(r * Math.cos(t), r * Math.sin(t), z);
    m = Math.max(m, v * v);
  }
  return m * 1.02;
}));

// ---------------------------------------------------------------- radial part
function laguerre(k, alpha, x) { // generalized Laguerre L_k^alpha(x) by recurrence
  if (k === 0) return 1;
  let L0 = 1, L1 = 1 + alpha - x;
  for (let i = 2; i <= k; i++) {
    const L2 = ((2 * i - 1 + alpha - x) * L1 - (i - 1 + alpha) * L0) / i;
    L0 = L1; L1 = L2;
  }
  return L1;
}
const BINS = 384;
const radialCache = new Map();
/** Inverse CDF table of P(r) = r²R_nl² (hydrogen, Bohr radii), normalised by the mean radius. */
function radialTable(n, l) {
  const key = n * 10 + l;
  if (radialCache.has(key)) return radialCache.get(key);
  const rMax = n * n * 3.2 + 8 * n;
  const pdf = new Float64Array(BINS);
  let sum = 0;
  for (let i = 0; i < BINS; i++) {
    const r = ((i + 0.5) / BINS) * rMax;
    const rho = (2 * r) / n;
    const R = Math.pow(rho, l) * Math.exp(-rho / 2) * laguerre(n - l - 1, 2 * l + 1, rho);
    pdf[i] = r * r * R * R;
    sum += pdf[i];
  }
  const meanR = (3 * n * n - l * (l + 1)) / 2;
  const cdf = new Float64Array(BINS);
  let acc = 0;
  for (let i = 0; i < BINS; i++) { acc += pdf[i] / sum; cdf[i] = acc; }
  const t = { cdf, rMax, meanR };
  radialCache.set(key, t);
  return t;
}

/** Radius sample (in units of the orbital's mean radius). */
function sampleRadius(n, l, rnd) {
  const t = radialTable(n, l);
  const u = rnd();
  let lo = 0, hi = BINS - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (t.cdf[mid] < u) lo = mid + 1; else hi = mid; }
  const r = ((lo + rnd()) / BINS) * t.rMax;
  return r / t.meanR;
}

/** Sample a point of orbital (n, l, mIndex): writes [x, y, z] (unit = mean radius) into out. */
export function sampleOrbital(n, l, mIndex, rnd, out) {
  const f = ANG[l][mIndex], max = ANG_MAX[l][mIndex];
  let x = 0, y = 0, z = 1;
  for (let tries = 0; tries < 40; tries++) {
    z = rnd() * 2 - 1;
    const t = rnd() * Math.PI * 2, q = Math.sqrt(1 - z * z);
    x = q * Math.cos(t); y = q * Math.sin(t);
    const v = f(x, y, z);
    if (rnd() * max <= v * v) break;
  }
  const r = sampleRadius(n, l, rnd);
  out[0] = x * r; out[1] = y * r; out[2] = z * r;
  return out;
}

/**
 * Individual orbitals with their electron counts (Hund's rule: fill each m singly, then pair).
 * Returns [{n, l, m, occ, label}] where label is the subshell, e.g. "3d".
 */
export function orbitalsOf(Z, e) {
  const out = [];
  for (const c of electronConfiguration(Z, e)) {
    const k = 2 * c.l + 1;
    for (let m = 0; m < k; m++) {
      const occ = (c.count >= k + m + 1 ? 1 : 0) + (c.count >= m + 1 ? 1 : 0);
      if (occ > 0) out.push({ n: c.n, l: c.l, m, occ, label: c.label });
    }
  }
  return out;
}

// Conventional names of the real orbitals, in the order of the angular functions above.
// (subscripts only; the letter comes from L_LETTERS)
export const ORBITAL_NAMES = [
  [''],
  ['x', 'y', 'z'],
  ['xy', 'yz', 'z²', 'xz', 'x²−y²'],
  ['y(3x²−y²)', 'xyz', 'yz²', 'z³', 'xz²', 'z(x²−y²)', 'x(x²−3y²)'],
];

/**
 * Filter syntax: 'all' | 's' / 'p' / 'd' / 'f' (all orbitals of that type) | '3d' (one subshell) |
 * '3d:2' (a single orbital: subshell plus the index of its angular function).
 */
export function filterMatches(filter, orb) {
  if (!filter || filter === 'all') return true;
  if (filter.length === 1) return L_LETTERS[orb.l] === filter;
  const [sub, m] = filter.split(':');
  return orb.label === sub && (m === undefined || orb.m === Number(m));
}
