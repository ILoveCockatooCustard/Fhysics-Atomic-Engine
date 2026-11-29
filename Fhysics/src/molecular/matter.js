// States-of-matter demonstrations: Lennard-Jones particles with argon-like size and energy
// (σ ≈ 3.4 Å, ε chosen so the model melts near 200 illustrative K). Temperatures, pressures and
// times are simulation units; the phase labels are an illustrative structural classification.

import { makeMolecule, makeAtom, addAtom, buildTopology } from './molecule.js';

export const MATTER_DEMOS = [
  { id: 'solid', name: 'Solid', icon: '▦', about: 'Particles vibrate around fixed lattice sites. Each has about 12 close neighbours (face-centred cubic packing).' },
  { id: 'liquid', name: 'Liquid', icon: '≈', about: 'Particles stay close together but keep changing neighbours, so the droplet holds together yet flows.' },
  { id: 'gas', name: 'Gas', icon: '∴', about: 'Particles are far apart and fly freely between collisions; they fill the whole chamber.' },
  { id: 'melting', name: 'Melting', icon: '▦→≈', about: 'A solid is heated steadily. Watch the lattice order disappear as the temperature rises past the melting point.' },
  { id: 'freezing', name: 'Freezing', icon: '≈→▦', about: 'A liquid droplet is cooled. Particles settle into ordered, crystal-like patches.' },
  { id: 'evaporation', name: 'Evaporation', icon: '≈→∴', about: 'A liquid is heated in a large chamber: the fastest particles escape from the surface first.' },
  { id: 'condensation', name: 'Condensation', icon: '∴→≈', about: 'A gas is cooled: attraction wins over thermal motion and droplets form.' },
  { id: 'diffusion', name: 'Diffusion', icon: '⇄', about: 'Two gases start separated by a wall. Remove it and random collisions mix them, with no stirring needed.' },
  { id: 'brownian', name: 'Brownian motion', icon: '〰', about: 'A large, heavy particle is kicked randomly by many small gas particles, so it jitters along an irregular path (as Robert Brown saw with pollen grains).' },
];

export const MATTER_BY_ID = Object.fromEntries(MATTER_DEMOS.map((d) => [d.id, d]));

const AR = 18, KR = 36, AU = 79, HE = 2;
const SIGMA_AR = 0.9 * 2 * 1.88; // 3.384 Å

function particle(Z, x, y, z, opts = {}) {
  const mol = makeMolecule(opts.name || (Z === KR ? 'Kr (LJ particle)' : Z === AU ? 'Colloidal particle' : 'Ar (LJ particle)'));
  mol.kind = 'lj';
  const a = addAtom(mol, makeAtom(Z, x, y, z));
  if (opts.rv) a.rv = opts.rv;
  if (opts.m) a.m = opts.m;
  if (opts.repulsiveOnly) mol.repulsiveOnly = true;
  if (opts.side) a.side = opts.side;
  if (opts.tag) mol.tag = opts.tag;
  buildTopology(mol);
  return mol;
}

/** FCC block of `n` particles (approximately) centred at `c`, spacing for the LJ solid. */
function fccBlock(count, c = [0, 0, 0], Z = AR) {
  const a = 1.56 * SIGMA_AR;
  const k = Math.max(1, Math.ceil(Math.cbrt(count / 4)));
  const pts = [];
  const basis = [[0, 0, 0], [0.5, 0.5, 0], [0.5, 0, 0.5], [0, 0.5, 0.5]];
  for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) for (let l = 0; l < k; l++) for (const b of basis) pts.push([(i + b[0]) * a, (j + b[1]) * a, (l + b[2]) * a]);
  // keep the `count` points closest to the block centre → a roughly spherical cluster
  const mid = ((k - 0.5) * a) / 2;
  pts.sort((p, q) => Math.hypot(p[0] - mid, p[1] - mid, p[2] - mid) - Math.hypot(q[0] - mid, q[1] - mid, q[2] - mid));
  return pts.slice(0, count).map((p) => particle(Z, p[0] - mid + c[0], p[1] - mid + c[1], p[2] - mid + c[2]));
}

function randomGas(count, box, Z = AR, xRange = null, opts = {}) {
  const out = [];
  const minD = SIGMA_AR * 0.95;
  const placed = [];
  for (let tries = 0; out.length < count && tries < count * 60; tries++) {
    const x0 = xRange ? xRange[0] : -box.x + 1.5, x1 = xRange ? xRange[1] : box.x - 1.5;
    const p = [x0 + Math.random() * (x1 - x0), (Math.random() * 2 - 1) * (box.y - 1.5), (Math.random() * 2 - 1) * (box.z - 1.5)];
    if (placed.some((q) => (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2 < minD * minD)) continue;
    placed.push(p);
    out.push(particle(Z, p[0], p[1], p[2], opts));
  }
  return out;
}

/**
 * Scene description for a demo: { box, temperature, friction, molecules, ramp?, partition?, speed }.
 * `density` scales the particle count, `volume` the chamber size.
 */
export function buildMatterScene(id, { density = 1, volume = 1 } = {}) {
  const d = Math.max(0.4, Math.min(2.5, density));
  const v = Math.max(0.6, Math.min(1.8, volume));
  const N = (n) => Math.max(8, Math.round(n * d));
  const box = (x, y = x, z = x) => ({ x: x * v, y: y * v, z: z * v });
  switch (id) {
    case 'solid': return { box: box(14), temperature: 50, friction: 2, molecules: fccBlock(N(256)), speed: 2 };
    case 'liquid': return { box: box(16), temperature: 215, friction: 2, molecules: fccBlock(N(300)), speed: 2, preheat: 300 };
    case 'gas': { const b = box(18); return { box: b, temperature: 450, friction: 1, molecules: randomGas(N(200), b), speed: 2 }; }
    case 'melting': return { box: box(15), temperature: 50, friction: 2, molecules: fccBlock(N(256)), ramp: { from: 50, to: 330, dur: 30 }, speed: 2 };
    case 'freezing': return { box: box(16), temperature: 230, friction: 2, molecules: fccBlock(N(300)), ramp: { from: 230, to: 30, dur: 30 }, speed: 2, preheat: 300 };
    case 'evaporation': return { box: box(22, 16, 16), temperature: 215, friction: 1.5, molecules: fccBlock(N(260), [0, -5, 0]), ramp: { from: 215, to: 480, dur: 30 }, speed: 2, preheat: 300 };
    case 'condensation': { const b = box(14); return { box: b, temperature: 420, friction: 1.5, molecules: randomGas(N(320), b), ramp: { from: 420, to: 60, dur: 30 }, speed: 2 }; }
    case 'diffusion': {
      const b = box(22, 10, 10);
      const left = randomGas(N(150), b, AR, [-b.x + 1.5, -1.5], { side: -1, repulsiveOnly: true });
      const right = randomGas(N(150), b, KR, [1.5, b.x - 1.5], { side: 1, repulsiveOnly: true });
      return { box: b, temperature: 300, friction: 0.3, molecules: [...left, ...right], partition: { x: 0 }, speed: 2 };
    }
    case 'brownian': {
      const b = box(16);
      // a big, heavy particle among many small, light (helium-like) gas particles
      const colloid = particle(AU, 0, 0, 0, { rv: 4.5, m: 1500, repulsiveOnly: true, tag: 'brownian', name: 'Brownian particle (heavy, illustrative)' });
      const gas = randomGas(N(300), b, HE, null, { repulsiveOnly: true, rv: 1.0, name: 'He (small gas particle)' }).filter((m) => Math.hypot(m.atoms[0].x, m.atoms[0].y, m.atoms[0].z) > 7);
      return { box: b, temperature: 350, friction: 0.05, molecules: [colloid, ...gas], speed: 2, trackBrownian: true };
    }
    default: return null;
  }
}

/**
 * Illustrative phase classification of the LJ particles from two measurements:
 *  • structure — the fraction of "condensed" particles (≥ 5 close neighbours within 1.35σ);
 *  • mobility — the self-diffusion coefficient of the condensed particles since the last call,
 *    in reduced units D* = D·τ/σ² (τ = σ·√(m/ε)). A solid's particles only vibrate (D* ≈ 0); a
 *    liquid's wander (D* of order 0.01–0.1).
 * `state` keeps the previous positions between calls.
 */
export function classifyPhase(sim, state = {}) {
  const atoms = sim.atoms.filter((a) => a.mol.kind === 'lj' && a.mol.tag !== 'brownian');
  if (atoms.length < 8) return null;
  const n = Math.min(atoms.length, 250);
  const step = atoms.length / n;
  let total = 0;
  const sample = [], condensedSet = [];
  for (let k = 0; k < n; k++) {
    const a = atoms[Math.floor(k * step)];
    let c = 0;
    for (const b of atoms) {
      if (b === a) continue;
      const r = 1.35 * 0.9 * (a.rv + b.rv);
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      if (dx * dx + dy * dy + dz * dz < r * r) c++;
    }
    total += c;
    sample.push(a);
    if (c >= 5) condensedSet.push(a);
  }
  const coordination = total / n;
  const cf = condensedSet.length / n;
  // mobility of the condensed particles (drift of the whole cluster removed)
  let diffusion = state.diffusion ?? null;
  const prev = state.prev;
  // a long window (1.5 s) keeps the vibration of solid particles (which does not grow) below the threshold
  const WINDOW = 1.5;
  const dt = prev ? sim.time - state.t : 0;
  if (prev && dt > WINDOW) {
    let mx = 0, my = 0, mz = 0, k = 0;
    const moved = [];
    for (const a of condensedSet) {
      const p = prev.get(a.id);
      if (!p) continue;
      const d = [a.x - p[0], a.y - p[1], a.z - p[2]];
      moved.push(d); mx += d[0]; my += d[1]; mz += d[2]; k++;
    }
    if (k >= 5) {
      mx /= k; my /= k; mz /= k;
      let msd = 0;
      for (const d of moved) msd += (d[0] - mx) ** 2 + (d[1] - my) ** 2 + (d[2] - mz) ** 2;
      msd /= k;
      const sigma = SIGMA_AR, tau = sigma * Math.sqrt(atoms[0].m / 285);
      diffusion = (msd / (6 * dt)) * (tau / (sigma * sigma));
    }
  }
  if (!prev || dt > WINDOW || dt < 0) {
    state.prev = new Map(sample.map((a) => [a.id, [a.x, a.y, a.z]]));
    state.t = sim.time;
    state.diffusion = diffusion;
  }
  let label;
  if (cf < 0.15) label = 'Gas';
  else if (diffusion != null && diffusion < 0.01) label = cf > 0.8 ? 'Solid' : 'Solid + vapour';
  else if (diffusion == null) label = 'Condensed (measuring…)';
  else if (cf > 0.8) label = 'Liquid';
  else label = 'Liquid + vapour';
  return { label, coordination, condensedFraction: cf, diffusion };
}
