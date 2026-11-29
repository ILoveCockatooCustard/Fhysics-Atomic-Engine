// Chemistry reference data for the molecular modes: CPK colours, radii, electronegativity and
// typical valences. Values are rounded literature data; anything not tabulated falls back to an
// estimate from the element's category (and is labelled as such in the UI).
//
// Sources (rounded): covalent radii — Cordero et al., Dalton Trans. 2008; van der Waals radii —
// Bondi 1964 / Alvarez 2013; electronegativity — Pauling scale; colours — Jmol CPK scheme.

import { ELEMENT_BY_Z } from '../data/elements.js';

// Jmol CPK colours (hex) for the elements used most in chemistry; others use a category colour.
const CPK = {
  1: 0xffffff, 2: 0xd9ffff, 3: 0xcc80ff, 4: 0xc2ff00, 5: 0xffb5b5, 6: 0x909090, 7: 0x3050f8, 8: 0xff0d0d, 9: 0x90e050, 10: 0xb3e3f5,
  11: 0xab5cf2, 12: 0x8aff00, 13: 0xbfa6a6, 14: 0xf0c8a0, 15: 0xff8000, 16: 0xffff30, 17: 0x1ff01f, 18: 0x80d1e3, 19: 0x8f40d4, 20: 0x3dff00,
  21: 0xe6e6e6, 22: 0xbfc2c7, 23: 0xa6a6ab, 24: 0x8a99c7, 25: 0x9c7ac7, 26: 0xe06633, 27: 0xf090a0, 28: 0x50d050, 29: 0xc88033, 30: 0x7d80b0,
  31: 0xc28f8f, 32: 0x668f8f, 33: 0xbd80e3, 34: 0xffa100, 35: 0xa62929, 36: 0x5cb8d1, 37: 0x702eb0, 38: 0x00ff00, 39: 0x94ffff, 40: 0x94e0e0,
  41: 0x73c2c9, 42: 0x54b5b5, 43: 0x3b9e9e, 44: 0x248f8f, 45: 0x0a7d8c, 46: 0x006985, 47: 0xc0c0c0, 48: 0xffd98f, 49: 0xa67573, 50: 0x668080,
  51: 0x9e63b5, 52: 0xd47a00, 53: 0x940094, 54: 0x429eb0, 55: 0x57178f, 56: 0x00c900, 57: 0x70d4ff, 78: 0xd0d0e0, 79: 0xffd123, 80: 0xb8b8d0,
  82: 0x575961, 83: 0x9e4fb5, 84: 0xab5c00, 86: 0x428296, 88: 0x007d00, 92: 0x008fff, 94: 0x006bff,
};
const CATEGORY_CPK = { alkali: 0xab5cf2, alkaline: 0x3dff00, transition: 0xbfc2c7, post: 0xa6a6a6, metalloid: 0xb5a87a, nonmetal: 0x909090,
  halogen: 0x1ff01f, noble: 0x80d1e3, lanthanide: 0x70d4ff, actinide: 0x0a8fff, unknown: 0xff1493 };

// Covalent (single-bond) radii, Å.
const COV = {
  1: 0.31, 2: 0.28, 3: 1.28, 4: 0.96, 5: 0.84, 6: 0.76, 7: 0.71, 8: 0.66, 9: 0.57, 10: 0.58, 11: 1.66, 12: 1.41, 13: 1.21, 14: 1.11,
  15: 1.07, 16: 1.05, 17: 1.02, 18: 1.06, 19: 2.03, 20: 1.76, 21: 1.70, 22: 1.60, 23: 1.53, 24: 1.39, 25: 1.39, 26: 1.32, 27: 1.26,
  28: 1.24, 29: 1.32, 30: 1.22, 31: 1.22, 32: 1.20, 33: 1.19, 34: 1.20, 35: 1.20, 36: 1.16, 37: 2.20, 38: 1.95, 39: 1.90, 40: 1.75,
  41: 1.64, 42: 1.54, 43: 1.47, 44: 1.46, 45: 1.42, 46: 1.39, 47: 1.45, 48: 1.44, 49: 1.42, 50: 1.39, 51: 1.39, 52: 1.38, 53: 1.39,
  54: 1.40, 55: 2.44, 56: 2.15, 57: 2.07, 78: 1.36, 79: 1.36, 80: 1.32, 82: 1.46, 83: 1.48, 92: 1.96,
};
// van der Waals radii, Å.
const VDW = {
  1: 1.20, 2: 1.40, 3: 1.82, 5: 1.92, 6: 1.70, 7: 1.55, 8: 1.52, 9: 1.47, 10: 1.54, 11: 2.27, 12: 1.73, 13: 1.84, 14: 2.10, 15: 1.80,
  16: 1.80, 17: 1.75, 18: 1.88, 19: 2.75, 20: 2.31, 26: 2.04, 28: 1.63, 29: 1.40, 30: 1.39, 31: 1.87, 32: 2.11, 33: 1.85, 34: 1.90,
  35: 1.85, 36: 2.02, 37: 3.03, 38: 2.49, 46: 1.63, 47: 1.72, 48: 1.58, 49: 1.93, 50: 2.17, 51: 2.06, 52: 2.06, 53: 1.98, 54: 2.16,
  55: 3.43, 56: 2.68, 78: 1.75, 79: 1.66, 80: 1.55, 81: 1.96, 82: 2.02, 83: 2.07, 92: 1.86,
};
// Pauling electronegativity.
const EN = {
  1: 2.20, 3: 0.98, 4: 1.57, 5: 2.04, 6: 2.55, 7: 3.04, 8: 3.44, 9: 3.98, 11: 0.93, 12: 1.31, 13: 1.61, 14: 1.90, 15: 2.19, 16: 2.58,
  17: 3.16, 19: 0.82, 20: 1.00, 22: 1.54, 24: 1.66, 25: 1.55, 26: 1.83, 27: 1.88, 28: 1.91, 29: 1.90, 30: 1.65, 31: 1.81, 32: 2.01,
  33: 2.18, 34: 2.55, 35: 2.96, 36: 3.00, 37: 0.82, 38: 0.95, 47: 1.93, 50: 1.96, 53: 2.66, 54: 2.60, 55: 0.79, 56: 0.89, 78: 2.28,
  79: 2.54, 80: 2.00, 82: 2.33,
};
const CATEGORY_EN = { alkali: 0.9, alkaline: 1.1, transition: 1.7, post: 1.8, metalloid: 2.0, nonmetal: 2.5, halogen: 3.0, noble: null, lanthanide: 1.2, actinide: 1.3, unknown: null };

/** Typical bond-order sums for a neutral atom (main-group "valence"). null = not checked (variable). */
const VALENCE = {
  1: [1], 2: [0], 3: [1], 4: [2], 5: [3], 6: [4], 7: [3], 8: [2], 9: [1], 10: [0], 11: [1], 12: [2], 13: [3], 14: [4], 15: [3, 5],
  16: [2, 4, 6], 17: [1, 3, 5, 7], 18: [0], 19: [1], 20: [2], 31: [3], 32: [4], 33: [3, 5], 34: [2, 4, 6], 35: [1, 3, 5], 36: [0, 2],
  37: [1], 38: [2], 49: [3], 50: [2, 4], 51: [3, 5], 52: [2, 4, 6], 53: [1, 3, 5, 7], 54: [0, 2, 4, 6], 55: [1], 56: [2],
};

export function element(Z) { return ELEMENT_BY_Z[Z] || null; }
export function symbolOf(Z) { const e = ELEMENT_BY_Z[Z]; return e ? e.symbol : '?'; }
export function massOf(Z) { const e = ELEMENT_BY_Z[Z]; return e ? e.weight : 1; }
export function cpkHex(Z) { if (CPK[Z] != null) return CPK[Z]; const e = ELEMENT_BY_Z[Z]; return CATEGORY_CPK[e ? e.category : 'unknown']; }
export function cpkCSS(Z) { return '#' + cpkHex(Z).toString(16).padStart(6, '0'); }
export function cpkRGB(Z) { const h = cpkHex(Z); return [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255]; }
export function covalentRadius(Z) { return COV[Z] ?? 1.5; }
export function vdwRadius(Z) { return VDW[Z] ?? Math.max(1.6, covalentRadius(Z) + 0.6); }
export function isTabulatedRadius(Z) { return COV[Z] != null; }
export function electronegativity(Z) {
  if (EN[Z] != null) return EN[Z];
  const e = ELEMENT_BY_Z[Z];
  return e ? CATEGORY_EN[e.category] ?? null : null;
}
export function isMetal(Z) {
  const e = ELEMENT_BY_Z[Z];
  return !!e && ['alkali', 'alkaline', 'transition', 'post', 'lanthanide', 'actinide'].includes(e.category);
}
export function isNoble(Z) { const e = ELEMENT_BY_Z[Z]; return !!e && e.category === 'noble'; }

/** Number of valence electrons for main-group elements (null for d/f-block). */
export function valenceElectrons(Z) {
  const e = ELEMENT_BY_Z[Z];
  if (!e) return null;
  if (Z === 1) return 1;
  if (Z === 2) return 2;
  if (e.category === 'lanthanide' || e.category === 'actinide') return null;
  if (e.group <= 2) return e.group;
  if (e.group >= 13) return e.group - 10;
  return null;
}

/**
 * Allowed bond-order sums for an atom with a formal charge. Isoelectronic shift: N⁺ bonds like C,
 * O⁺ like N, O⁻ like F, and so on. Returns null when the element is not checked (transition metals).
 */
export function allowedValences(Z, charge = 0) {
  if (charge) {
    const ve = valenceElectrons(Z);
    if (ve == null) return null;
    // count electrons after the charge; atoms with ≥ 4 valence electrons bond like the isoelectronic neutral
    const eff = ve - charge;
    if (ve >= 4) {
      if (eff < 0 || eff > 8) return [];
      return [eff <= 4 ? eff : 8 - eff];
    }
    return [Math.max(0, eff)];
  }
  return VALENCE[Z] || null;
}

/** Equilibrium bond length (Å) from covalent radii; multiple bonds are shorter. Illustrative but close for common bonds. */
export function bondLength(Z1, Z2, order = 1, type = 'covalent') {
  const s = covalentRadius(Z1) + covalentRadius(Z2);
  if (type === 'ionic') return s * 0.95;
  return s * (order >= 3 ? 0.78 : order === 2 ? 0.87 : 1);
}

/** Hill-system formula, e.g. {C:2,H:6,O:1} → "C₂H₆O". */
const SUB = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉' };
export function subscript(n) { return String(n).split('').map((c) => SUB[c] || c).join(''); }
const SUPC = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻' };
export function superscriptCharge(q) {
  if (!q) return '';
  const s = `${Math.abs(q) > 1 ? Math.abs(q) : ''}${q > 0 ? '+' : '-'}`;
  return s.split('').map((c) => SUPC[c] || c).join('');
}

export function elementCounts(Zs) {
  const counts = new Map();
  for (const Z of Zs) counts.set(Z, (counts.get(Z) || 0) + 1);
  return counts;
}

/** Hill order: C first, then H, then alphabetical; with no carbon, purely alphabetical. */
export function hillOrder(counts) {
  const syms = [...counts.keys()].map((Z) => [Z, symbolOf(Z)]);
  const hasC = counts.has(6);
  syms.sort((a, b) => {
    if (hasC) {
      if (a[0] === 6) return -1; if (b[0] === 6) return 1;
      if (a[0] === 1) return -1; if (b[0] === 1) return 1;
    }
    return a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0;
  });
  return syms.map(([Z]) => Z);
}

export function formulaOf(Zs, charge = 0) {
  const counts = elementCounts(Zs);
  if (!counts.size) return '—';
  return hillOrder(counts).map((Z) => symbolOf(Z) + (counts.get(Z) > 1 ? subscript(counts.get(Z)) : '')).join('') + superscriptCharge(charge);
}

/** Plain-ASCII formula ("C2H6O") for files and CSV. */
export function formulaASCII(Zs) {
  const counts = elementCounts(Zs);
  return hillOrder(counts).map((Z) => symbolOf(Z) + (counts.get(Z) > 1 ? counts.get(Z) : '')).join('');
}

export function molarMass(Zs) { let m = 0; for (const Z of Zs) m += massOf(Z); return m; }

/** Symbol → Z lookup (case-sensitive, as in formulas). */
const SYMBOL_TO_Z = new Map();
for (let Z = 1; Z < ELEMENT_BY_Z.length; Z++) if (ELEMENT_BY_Z[Z]) SYMBOL_TO_Z.set(ELEMENT_BY_Z[Z].symbol, Z);
export function zOf(symbol) { return SYMBOL_TO_Z.get(symbol) || null; }
