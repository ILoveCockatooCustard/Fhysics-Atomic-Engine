// Nuclear physics helpers.
//
// QUANTITATIVE parts (real physics, simplified):
//   - Binding energies: measured values for light nuclei, otherwise the
//     semi-empirical (Weizsäcker) mass formula — an estimate, typically within ~1%.
//   - Q-values computed from binding-energy differences.
//   - Half-lives and decay modes from the isotope table (literature values).
// ESTIMATED parts (heuristic, flagged in the UI):
//   - Decay mode / half-life of nuclides not in the table (valley-of-stability heuristic,
//     Viola–Seaborg systematics for alpha emitters).
// ILLUSTRATIVE parts:
//   - The on-screen decay clock compresses real half-lives logarithmically.

import { ISOTOPES } from '../data/elements.js';
import { rng } from './random.js';

export const MEV_PER_U = 931.494;
export const M_PROTON_H = 1.007825; // u, hydrogen atom
export const M_NEUTRON = 1.008665; // u
const DELTA_NH = 0.782; // MeV, (m_n - m_H) c^2

// Measured total binding energies (MeV).
const MEASURED_B = {
  '1-1': 0, '1-2': 2.2246, '1-3': 8.4818,
  '2-3': 7.7180, '2-4': 28.2957, '2-5': 27.56, '2-6': 29.268,
  '3-6': 31.994, '3-7': 39.2446, '3-8': 41.277,
  '4-7': 37.6004, '4-8': 56.4995, '4-9': 58.165, '4-10': 64.977,
  '5-10': 64.7507, '5-11': 76.2051,
  '6-11': 73.44, '6-12': 92.1618, '6-13': 97.1081, '6-14': 105.2845,
  '7-13': 94.1053, '7-14': 104.6587, '7-15': 115.4919,
  '8-15': 111.9554, '8-16': 127.6193, '8-17': 131.7624, '8-18': 139.8077,
  '9-18': 137.3693, '9-19': 147.8013, '10-20': 160.6448,
  '26-56': 492.258, '28-62': 545.259,
  '92-235': 1783.87, '92-238': 1801.69, '94-239': 1806.92,
};

/** Semi-empirical mass formula binding energy (MeV). */
export function semfBinding(Z, N) {
  const A = Z + N;
  if (A <= 0 || Z < 0 || N < 0) return 0;
  if (A === 1) return 0;
  const aV = 15.75, aS = 17.8, aC = 0.711, aA = 23.7, aP = 11.18;
  let B = aV * A - aS * Math.pow(A, 2 / 3) - aC * Z * (Z - 1) / Math.cbrt(A) - aA * (N - Z) * (N - Z) / A;
  if (Z % 2 === 0 && N % 2 === 0) B += aP / Math.sqrt(A);
  else if (Z % 2 === 1 && N % 2 === 1) B -= aP / Math.sqrt(A);
  return B;
}

/** Binding energy in MeV with the source of the number. */
export function bindingEnergy(Z, N) {
  const key = `${Z}-${Z + N}`;
  if (key in MEASURED_B) return { B: MEASURED_B[key], source: 'measured' };
  return { B: semfBinding(Z, N), source: 'SEMF estimate' };
}

export function B(Z, N) { return bindingEnergy(Z, N).B; }

/** Atomic mass estimate (u) from binding energy. */
export function atomicMass(Z, N) {
  if (Z === 0) return M_NEUTRON;
  return Z * M_PROTON_H + N * M_NEUTRON - B(Z, N) / MEV_PER_U;
}

/**
 * Binding-energy difference B(products) − B(reactants) in MeV, i.e. the Q-value of a reaction
 * (nucleon numbers conserved). Uses one consistent source so measured and SEMF values are never
 * mixed for the heavy participants: light particles (A ≤ 4) always use measured values; heavier
 * nuclei use measured values only if every heavier participant is in the measured table.
 * products / reactants: arrays of [Z, N].
 */
export function bindingDiff(products, reactants) {
  const heavy = [...products, ...reactants].filter(([z, n]) => z + n > 4);
  const allMeasured = heavy.every(([z, n]) => `${z}-${z + n}` in MEASURED_B);
  const f = ([z, n]) => {
    const A = z + n;
    if (A <= 1) return 0;
    const key = `${z}-${A}`;
    if (A <= 4 && key in MEASURED_B) return MEASURED_B[key];
    if (allMeasured && key in MEASURED_B) return MEASURED_B[key];
    return semfBinding(z, n);
  };
  return products.reduce((s, p) => s + f(p), 0) - reactants.reduce((s, p) => s + f(p), 0);
}

// Tabulated decay energies (MeV, kinetic energy released) for featured isotopes.
const KNOWN_DECAY_Q = {
  '1-3:b-': 0.0186, '6-14:b-': 0.156, '9-18:b+': 0.634, '11-22:b+': 0.546, '19-40:b-': 1.311,
  '27-60:b-': 2.824, '38-90:b-': 0.546, '53-131:b-': 0.971, '55-137:b-': 1.176, '43-99m:it': 0.1427,
  '84-210:a': 5.408, '86-222:a': 5.590, '88-226:a': 4.871, '90-232:a': 4.082, '92-235:a': 4.679,
  '92-238:a': 4.270, '94-239:a': 5.245, '95-241:a': 5.638, '98-252:a': 6.217, '4-8:2a': 0.092,
  '2-5:n': 0.735, '0-1:b-': 0.782, '7-13:b+': 1.200, '8-15:b+': 1.732, '6-11:b+': 0.960,
};

/** Q-value with its source: tabulated for featured isotopes, otherwise SEMF estimate. */
export function decayQInfo(mode, Z, N, isomer = false) {
  const key = `${Z}-${Z + N}${isomer ? 'm' : ''}:${mode}`;
  if (key in KNOWN_DECAY_Q) return { q: KNOWN_DECAY_Q[key], source: 'tabulated' };
  return { q: decayQ(mode, Z, N), source: 'SEMF estimate' };
}

/** Q-value (MeV) for a decay mode of (Z,N). Positive = energetically allowed. */
export function decayQ(mode, Z, N) {
  const P = [[Z, N]];
  switch (mode) {
    case 'a': return bindingDiff([[Z - 2, N - 2], [2, 2]], P);
    case 'b-': return bindingDiff([[Z + 1, N - 1]], P) + DELTA_NH;
    case 'b+': return bindingDiff([[Z - 1, N + 1]], P) - DELTA_NH - 1.022;
    case 'ec': return bindingDiff([[Z - 1, N + 1]], P) - DELTA_NH;
    case 'n': return bindingDiff([[Z, N - 1]], P);
    case 'p': return bindingDiff([[Z - 1, N]], P);
    case '2a': return bindingDiff([[2, 2], [2, 2]], P);
    case 'it': return 0.14;
    case 'sf': return 0.9 * (Z + N);
    default: return 0;
  }
}

/** Approximate valley-of-stability proton number for mass number A. */
export function stableZ(A) { return A / (1.98 + 0.0155 * Math.pow(A, 2 / 3)); }

/** Is this an absurd nuclide we refuse to create (beyond drip lines by a lot)? */
export function isPlausible(Z, N) {
  if (Z < 0 || N < 0) return false;
  if (Z === 0) return N === 1;
  if (Z > 120) return false;
  const A = Z + N;
  const zs = stableZ(A);
  return Math.abs(Z - zs) < 12 + A * 0.04;
}

const infoCache = new Map();

/**
 * Stability / decay information for a nuclide.
 * Returns { stable, modes:[{mode,p}], halfLife (s), gamma, source }.
 */
export function nuclideInfo(Z, N, isomer = false) {
  const A = Z + N;
  const key = `${Z}-${A}${isomer ? 'm' : ''}`;
  if (infoCache.has(key)) return infoCache.get(key);
  let info;
  const rec = ISOTOPES.get(key);
  if (rec) {
    info = { stable: rec.stable, modes: rec.modes, halfLife: rec.halfLife, gamma: rec.gamma, source: 'data' };
  } else if (isomer) {
    info = { stable: false, modes: [{ mode: 'it', p: 1 }], halfLife: 1, gamma: true, source: 'estimate' };
  } else {
    info = estimateInfo(Z, N);
  }
  infoCache.set(key, info);
  return info;
}

function estimateInfo(Z, N) {
  const A = Z + N;
  const est = (mode, halfLife, gamma = false) => ({ stable: false, modes: [{ mode, p: 1 }], halfLife, gamma, source: 'estimate' });
  if (Z === 0) return est('b-', 610);
  if (Z >= 2 && N === 0) return est('p', 1e-21);
  // Drip lines: unbound nucleons fly off almost instantly.
  if (A > 2) {
    if (decayQ('n', Z, N) > 0 && N > Z) return est('n', 1e-21);
    if (decayQ('p', Z, N) > 0 && Z > N) return est('p', 1e-21);
  }
  if (A === 8 && Z === 4) return est('2a', 8e-17);
  const dz = Z - stableZ(A);
  // Heavy nuclei: alpha emitters unless far from stability.
  if (Z > 83 || A > 209) {
    if (dz < -1.6 && decayQ('b-', Z, N) > 0) return est('b-', Math.pow(10, clamp(6 - 2.5 * (-dz - 1.6), -2, 9)));
    if (dz > 1.6 && decayQ('ec', Z, N) > 0) return est('b+', Math.pow(10, clamp(6 - 2.5 * (dz - 1.6), -2, 9)));
    if (Z >= 100 && A % 2 === 0 && A > 256) return est('sf', 10);
    const qa = decayQ('a', Z, N);
    if (qa > 0.5) {
      const logT = (1.66175 * Z - 8.5166) / Math.sqrt(qa) - 0.20228 * Z - 33.9069;
      return est('a', Math.pow(10, clamp(logT, -6, 18)));
    }
    return est('b-', 3600);
  }
  // Light / medium nuclei near the valley are taken as stable.
  const tol = A < 40 ? 0.55 : 0.75;
  if (Math.abs(dz) < tol) {
    return { stable: true, modes: null, halfLife: Infinity, gamma: false, source: 'estimate' };
  }
  const logT = clamp(7.5 - 3.0 * (Math.abs(dz) - tol), -3, 12);
  if (dz < 0) {
    if (decayQ('b-', Z, N) > 0) return est('b-', Math.pow(10, logT), true);
  } else {
    if (decayQ('b+', Z, N) > 0) return est('b+', Math.pow(10, logT), true);
    if (decayQ('ec', Z, N) > 0) return est('ec', Math.pow(10, logT + 1), true);
  }
  return { stable: true, modes: null, halfLife: Infinity, gamma: false, source: 'estimate' };
}

/**
 * Illustrative on-screen half-life (simulation seconds).
 * Real half-lives span ~40 orders of magnitude, so they are compressed logarithmically:
 * 1e-20 s → 0.5 s, 1 s → ~1 s, 1 year → ~12.5 s, 4.5 Gyr → ~28 s.
 * Order is preserved (shorter real half-life always decays faster on screen).
 */
export function illustrativeHalfLife(realSeconds) {
  if (!isFinite(realSeconds)) return Infinity;
  return 0.5 + 1.6 * Math.log10(1 + Math.max(0, realSeconds));
}

/** Pick a decay mode according to branching ratios. */
export function pickMode(modes, rnd = rng()) {
  let acc = 0;
  for (const m of modes) { acc += m.p; if (rnd <= acc) return m.mode; }
  return modes[modes.length - 1].mode;
}

/** Fission fragments for a nucleus (Z,N) emitting `nNeutrons`. Asymmetric split. */
export function fissionFragments(Z, N, nNeutrons) {
  const A = Z + N - nNeutrons;
  const frac = 0.40 + rng() * 0.04;
  const A1 = Math.round(A * frac);
  const A2 = A - A1;
  const Z1 = Math.round(Z * A1 / A);
  const Z2 = Z - Z1;
  return [[Z1, A1 - Z1], [Z2, A2 - Z2]];
}

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

/** Binding energy per nucleon (MeV), for charts. */
export function bindingPerNucleon(Z, N) {
  const A = Z + N;
  return A > 1 ? B(Z, N) / A : 0;
}
