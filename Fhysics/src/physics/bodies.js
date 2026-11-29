// Body (particle) definitions shared by the physics engine and the renderer.
//
// kinds:
//   atom      – a nucleus (Z protons, N neutrons) with `e` bound electrons (e < Z → positive ion)
//   neutron   – free neutron (takes part in collisions & reactions)
//   electron  – free electron / β⁻ particle (cosmetic trajectory, counted in statistics)
//   positron  – β⁺ particle (annihilates after a short time)
//   gamma     – γ photon (straight line, fast)
//   neutrino  – neutrino / antineutrino (faint, passes through everything)

import { nuclideInfo, illustrativeHalfLife, atomicMass } from './nuclear.js';
import { rng } from './random.js';

export const NUCLEON_R = 0.24;
export const SHELL_CAPACITY = [2, 8, 18, 32, 32, 18, 8];

let nextId = 1;
export function newId() { return nextId++; }
export function getNextId() { return nextId; }
export function setNextId(v) { nextId = v; }

export function nuclearRadius(A) {
  return A <= 1 ? NUCLEON_R : NUCLEON_R * 1.22 * Math.cbrt(A);
}

/** Electrons per shell for `e` electrons (simple sequential filling, educational). */
export function shellOccupancy(e) {
  const out = [];
  let left = e;
  for (const cap of SHELL_CAPACITY) {
    if (left <= 0) break;
    const k = Math.min(cap, left);
    out.push(k);
    left -= k;
  }
  return out;
}

export function shellRadius(n, rN) { return rN + 0.55 + 0.42 * n; }

/** Recompute derived quantities after Z, N or e changed. */
export function refreshAtom(b) {
  const A = b.Z + b.N;
  b.A = A;
  b.m = Math.max(1, A);
  b.massU = atomicMass(b.Z, b.N);
  b.rN = nuclearRadius(A);
  const shells = shellOccupancy(b.e).length;
  b.rC = b.e > 0 ? shellRadius(shells, b.rN) + 0.35 : b.rN;
  b.rA = b.e > 0 ? Math.max(b.rN + 0.2, b.rC * 0.62) : b.rN;
  b.q = b.Z - b.e;
  b.info = nuclideInfo(b.Z, b.N, b.isomer);
  b.ill = illustrativeHalfLife(b.info.halfLife);
  b.version = (b.version || 0) + 1;
}

function base(kind) {
  return {
    id: newId(), kind,
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, fx: 0, fy: 0, fz: 0,
    m: 1, age: 0, life: Infinity, dead: false,
    seed: rng() * 1000,
    excite: 0, noReact: 0, dragged: false,
    trail: null, trailHead: 0, trailCount: 0, trailT: 0,
  };
}

export function makeAtom(Z, N, e, isomer = false) {
  const b = base('atom');
  b.Z = Z; b.N = N; b.e = Math.max(0, Math.min(Z, e)); b.isomer = isomer;
  refreshAtom(b);
  return b;
}

export function makeNeutron() {
  const b = base('neutron');
  b.Z = 0; b.N = 1; b.A = 1; b.e = 0; b.m = 1; b.rN = NUCLEON_R; b.rA = NUCLEON_R; b.q = 0;
  b.info = nuclideInfo(0, 1);
  b.ill = illustrativeHalfLife(610);
  return b;
}

export const RADIATION_STYLE = {
  electron: { color: [0.25, 0.95, 1.0], size: 0.55, life: 2.5, speed: 38, label: 'β⁻ / electron' },
  positron: { color: [1.0, 0.4, 0.85], size: 0.55, life: 0.6, speed: 34, label: 'β⁺ / positron' },
  gamma: { color: [0.55, 1.0, 0.35], size: 0.75, life: 2.0, speed: 62, label: 'γ photon' },
  neutrino: { color: [0.75, 0.75, 0.8], size: 0.28, life: 1.8, speed: 58, label: 'neutrino' },
};

export function makeRadiation(kind) {
  const b = base(kind);
  const st = RADIATION_STYLE[kind];
  b.Z = 0; b.N = 0; b.A = 0; b.e = 0; b.q = 0;
  b.m = kind === 'gamma' || kind === 'neutrino' ? 0 : 0.000549;
  b.life = st.life * (0.8 + rng() * 0.4);
  b.rN = 0.05; b.rA = 0.05;
  return b;
}

export function isRadiation(b) {
  return b.kind === 'electron' || b.kind === 'positron' || b.kind === 'gamma' || b.kind === 'neutrino';
}

export function cloneBody(b) {
  const c = { ...b };
  c.trail = null; c.trailHead = 0; c.trailCount = 0; c.visual = undefined;
  return c;
}
