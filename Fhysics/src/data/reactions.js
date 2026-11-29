// Predefined educational reaction examples.
// Nuclides are written as [Z, A]. [0, 1] is a neutron.
// Q-values marked `qSource: 'tabulated'` are literature values; fission channel Q-values
// are computed from the semi-empirical mass formula at load time ('SEMF estimate').
// `sigma` is an ILLUSTRATIVE relative likelihood used by the sandbox, not a real cross-section.

import { bindingDiff } from '../physics/nuclear.js';

const n = [0, 1], p = [1, 1], d = [1, 2], t = [1, 3], he3 = [2, 3], he4 = [2, 4];

export const FUSION_REACTIONS = [
  { a: p, b: p, products: [d], extras: ['e+', 'nu'], q: 0.42, sigma: 0.03, p: 1,
    note: 'First step of the proton–proton chain. Needs the weak interaction, so it is extremely rare.' },
  { a: p, b: d, products: [he3], extras: ['g'], q: 5.49, sigma: 0.4, p: 1,
    note: 'Second step of the proton–proton chain in the Sun.' },
  { a: d, b: d, products: [he3, n], extras: [], q: 3.27, sigma: 0.5, p: 0.5,
    note: 'D–D fusion, neutron branch (~50%).' },
  { a: d, b: d, products: [t, p], extras: [], q: 4.03, sigma: 0.5, p: 0.5,
    note: 'D–D fusion, proton branch (~50%).' },
  { a: d, b: t, products: [he4, n], extras: [], q: 17.59, sigma: 1.0, p: 1,
    note: 'D–T fusion: the easiest reaction for fusion reactors (ITER, NIF).' },
  { a: d, b: he3, products: [he4, p], extras: [], q: 18.35, sigma: 0.6, p: 1,
    note: 'D–³He fusion: releases a fast proton instead of a neutron.' },
  { a: he3, b: he3, products: [he4, p, p], extras: [], q: 12.86, sigma: 0.35, p: 1,
    note: 'Final step of the pp-I chain: two ³He make ⁴He and two protons.' },
  { a: he3, b: he4, products: [[4, 7]], extras: ['g'], q: 1.59, sigma: 0.25, p: 1,
    note: 'Start of the pp-II / pp-III chains.' },
  { a: t, b: t, products: [he4, n, n], extras: [], q: 11.33, sigma: 0.4, p: 1,
    note: 'T–T fusion.' },
  { a: p, b: [3, 6], products: [he3, he4], extras: [], q: 4.02, sigma: 0.4, p: 1,
    note: 'Proton + lithium-6.' },
  { a: p, b: [3, 7], products: [he4, he4], extras: [], q: 17.35, sigma: 0.5, p: 1,
    note: 'Cockcroft & Walton (1932): the first artificially induced nuclear reaction.' },
  { a: d, b: [3, 6], products: [he4, he4], extras: [], q: 22.37, sigma: 0.45, p: 1,
    note: 'Deuterium + lithium-6.' },
  { a: p, b: [5, 11], products: [he4, he4, he4], extras: [], q: 8.68, sigma: 0.4, p: 1,
    note: 'Proton–boron "aneutronic" fusion.' },
  { a: he4, b: he4, products: [[4, 8]], extras: [], q: -0.09, sigma: 0.5, p: 1,
    note: 'Two α particles form beryllium-8, which falls apart again almost instantly.' },
  { a: he4, b: [4, 8], products: [[6, 12]], extras: ['g'], q: 7.37, sigma: 0.8, p: 1,
    note: 'Triple-alpha process: how stars make carbon.' },
  { a: he4, b: [4, 9], products: [[6, 12], n], extras: [], q: 5.70, sigma: 0.6, p: 1,
    note: 'Chadwick (1932): this reaction led to the discovery of the neutron.' },
  { a: he4, b: [6, 12], products: [[8, 16]], extras: ['g'], q: 7.16, sigma: 0.4, p: 1,
    note: 'Helium burning makes oxygen.' },
  { a: he4, b: [8, 16], products: [[10, 20]], extras: ['g'], q: 4.73, sigma: 0.3, p: 1,
    note: 'Helium burning makes neon.' },
  { a: p, b: [6, 12], products: [[7, 13]], extras: ['g'], q: 1.94, sigma: 0.3, p: 1,
    note: 'CNO cycle, step 1.' },
  { a: p, b: [6, 13], products: [[7, 14]], extras: ['g'], q: 7.55, sigma: 0.3, p: 1,
    note: 'CNO cycle, step 3.' },
  { a: p, b: [7, 14], products: [[8, 15]], extras: ['g'], q: 7.30, sigma: 0.25, p: 1,
    note: 'CNO cycle, step 4 (the slowest step).' },
  { a: p, b: [7, 15], products: [[6, 12], he4], extras: [], q: 4.97, sigma: 0.35, p: 1,
    note: 'CNO cycle, final step: the carbon catalyst is returned.' },
  { a: [6, 12], b: [6, 12], products: [[10, 20], he4], extras: [], q: 4.62, sigma: 0.3, p: 1,
    note: 'Carbon burning in massive stars.' },
];

const keyOf = (z, a) => `${z}-${a}`;
const pairKey = (x, y) => {
  const k1 = keyOf(x[0], x[1]), k2 = keyOf(y[0], y[1]);
  return k1 < k2 ? `${k1}+${k2}` : `${k2}+${k1}`;
};

export const FUSION_MAP = new Map();
for (const r of FUSION_REACTIONS) {
  r.qSource = 'tabulated';
  const k = pairKey(r.a, r.b);
  if (!FUSION_MAP.has(k)) FUSION_MAP.set(k, []);
  FUSION_MAP.get(k).push(r);
}

export function findFusion(Z1, A1, Z2, A2) {
  return FUSION_MAP.get(pairKey([Z1, A1], [Z2, A2])) || null;
}

// Neutron-induced fission. probSlow / probFast are illustrative probabilities per hit.
// Slow ("thermal") neutrons are far more effective at splitting fissile nuclei.
export const FISSION = {
  '92-235': { probSlow: 0.85, probFast: 0.2, label: '²³⁵U (fissile)',
    channels: [
      { products: [[56, 141], [36, 92]], neutrons: 3 },
      { products: [[54, 140], [38, 94]], neutrons: 2 },
      { products: [[56, 144], [36, 89]], neutrons: 3 },
      { products: [[55, 137], [37, 96]], neutrons: 3 },
    ] },
  '94-239': { probSlow: 0.8, probFast: 0.25, label: '²³⁹Pu (fissile)',
    channels: [
      { products: [[54, 134], [40, 103]], neutrons: 3 },
      { products: [[56, 144], [38, 94]], neutrons: 2 },
    ] },
  '92-233': { probSlow: 0.8, probFast: 0.2, label: '²³³U (fissile)',
    channels: [
      { products: [[54, 138], [38, 94]], neutrons: 2 },
      { products: [[56, 139], [36, 92]], neutrons: 3 },
    ] },
  '92-238': { probSlow: 0, probFast: 0.3, label: '²³⁸U (fissionable only by fast neutrons)',
    channels: [{ products: [[56, 144], [36, 92]], neutrons: 3 }] },
  '90-232': { probSlow: 0, probFast: 0.1, label: '²³²Th (fast fission only)',
    channels: [{ products: [[54, 140], [36, 90]], neutrons: 3 }] },
};

// Compute Q-values for the fission channels (target + n → fragments + k n).
for (const [key, f] of Object.entries(FISSION)) {
  const [Z, A] = key.split('-').map(Number);
  for (const ch of f.channels) {
    ch.q = bindingDiff(ch.products.map(([z, a]) => [z, a - z]), [[Z, A - Z]]);
    ch.qSource = 'SEMF estimate';
  }
}

// Special neutron reactions with large (illustrative) probabilities.
export const NEUTRON_SPECIAL = {
  '5-10': { type: 'reaction', prob: 0.9, products: [[3, 7], he4], q: 2.79,
    note: '¹⁰B(n,α)⁷Li — why boron is used in reactor control rods.' },
  '3-6': { type: 'reaction', prob: 0.8, products: [t, he4], q: 4.78,
    note: '⁶Li(n,α)³H — tritium breeding in fusion reactor blankets.' },
  '2-3': { type: 'reaction', prob: 0.8, products: [t, p], q: 0.76,
    note: '³He(n,p)³H — used in neutron detectors.' },
  '48-113': { type: 'capture', prob: 0.95,
    note: 'Cadmium-113 has an enormous capture cross-section: a neutron absorber.' },
  '54-135': { type: 'capture', prob: 0.95,
    note: 'Xenon-135 is a strong neutron "poison" that builds up in reactors.' },
  '1-1': { type: 'capture', prob: 0.03,
    note: 'n + p → ²H + γ (2.22 MeV): radiative capture by hydrogen.' },
};

// Velocity threshold (sim units/s) below which a neutron counts as "slow" (thermal).
export const SLOW_NEUTRON_SPEED = 7;
