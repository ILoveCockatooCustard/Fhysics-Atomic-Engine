// Scene presets. Each preset adjusts settings and populates the simulation.
// `density` (Environment panel) scales how many particles each preset creates.

import { BOX } from '../physics/simulation.js';
import { rng } from '../physics/random.js';

const scaled = (sim, n) => Math.max(1, Math.round(n * sim.settings.density));

function lattice(count, spacing) {
  const side = Math.ceil(Math.cbrt(count));
  const pts = [];
  const off = ((side - 1) * spacing) / 2;
  for (let i = 0; i < side && pts.length < count; i++)
    for (let j = 0; j < side && pts.length < count; j++)
      for (let k = 0; k < side && pts.length < count; k++)
        pts.push([i * spacing - off, j * spacing - off, k * spacing - off]);
  return pts;
}

export const PRESETS = [
  {
    id: 'fusion',
    name: 'Hydrogen fusion',
    icon: '☀',
    color: '#ffaa33',
    description: 'A hot, confined deuterium–tritium plasma (bare nuclei). Coulomb repulsion pushes the ions apart, and only fast collisions get close enough to fuse into ⁴He + n (17.6 MeV). The neutrons are not confined and escape.',
    settings: { temperature: 60, thermalBath: true, confinement: 2, electroStrength: 1, gravity: false, naturalDecay: true, decayAccel: 0.1, restitution: 1, trailLength: 20 },
    build(sim) {
      const n = scaled(sim, 30);
      for (let i = 0; i < n; i++) {
        const tritium = i % 2 === 1;
        sim.spawnAtom(1, tritium ? 3 : 2, { ionized: true, spread: BOX * 0.4 });
      }
    },
  },
  {
    id: 'fission',
    name: 'Heavy nucleus fission',
    icon: '☢',
    color: '#ff5cf0',
    description: 'A lattice of uranium-235 atoms with some hydrogen as a moderator. A slow neutron is fired in: each fission releases ~2–3 new neutrons, which can start a chain reaction.',
    settings: { temperature: 1, thermalBath: false, electroStrength: 1, gravity: false, naturalDecay: true, decayAccel: 0.15, reflectNeutrons: true, restitution: 1, trailLength: 30 },
    build(sim) {
      const n = Math.min(scaled(sim, 27), 64);
      const pts = lattice(n, 8.5);
      let first = null;
      for (const p of pts) {
        const b = sim.spawnAtom(92, 235, { pos: p, atRest: true });
        if (!first) first = b;
      }
      const m = scaled(sim, 14);
      for (let i = 0; i < m; i++) sim.spawnAtom(1, 1, { atRest: true });
      const target = sim.bodies.find((b) => b.kind === 'atom' && b.Z === 92 && Math.abs(b.x) < 5 && Math.abs(b.y) < 5 && Math.abs(b.z) < 5) || first;
      if (target) sim.fireProjectile('slowNeutron', target, [0.2, 0.15, 1]);
    },
  },
  {
    id: 'decay',
    name: 'Radioactive decay',
    icon: '◎',
    color: '#ffe14d',
    description: 'A gallery of radioactive isotopes: α emitters (²³⁸U, ²²⁶Ra, ²¹⁰Po), β⁻ emitters (¹⁴C, ³H, ¹³⁷Cs, ⁶⁰Co), β⁺ emitters (¹⁸F, ²²Na), a pure γ emitter (⁹⁹ᵐTc) and ²⁵²Cf, which sometimes splits on its own.',
    settings: { temperature: 0, thermalBath: false, electroStrength: 0.3, gravity: false, naturalDecay: true, decayAccel: 2, restitution: 1, trailLength: 30 },
    build(sim) {
      const list = [[92, 238], [88, 226], [86, 222], [84, 210], [6, 14], [1, 3], [55, 137], [27, 60], [9, 18], [11, 22], [43, 99, true], [98, 252], [53, 131], [94, 239], [4, 8], [2, 5]];
      const reps = Math.max(1, Math.round(sim.settings.density));
      const all = [];
      for (let r = 0; r < reps; r++) all.push(...list);
      const pts = lattice(all.length, 7.5);
      all.forEach(([z, a, iso], i) => sim.spawnAtom(z, a, { isomer: !!iso, pos: pts[i], atRest: true }));
    },
  },
  {
    id: 'stellar',
    name: 'Stellar plasma',
    icon: '✦',
    color: '#ff7a3d',
    description: 'A star-core-like soup of protons, ³He, ⁴He and a few carbon/nitrogen nuclei at very high (illustrative) temperature. Watch the pp-chain and CNO-cycle steps take place.',
    settings: { temperature: 95, thermalBath: true, confinement: 2.5, electroStrength: 0.8, gravity: false, naturalDecay: true, decayAccel: 3, restitution: 1, trailLength: 14 },
    build(sim) {
      const n = scaled(sim, 70);
      for (let i = 0; i < n; i++) {
        const r = rng();
        let z = 1, a = 1;
        if (r < 0.45) { z = 1; a = 1; }
        else if (r < 0.6) { z = 1; a = 2; }
        else if (r < 0.72) { z = 2; a = 3; }
        else if (r < 0.9) { z = 2; a = 4; }
        else if (r < 0.95) { z = 6; a = 12; }
        else { z = 7; a = 15; }
        sim.spawnAtom(z, a, { ionized: true, spread: BOX * 0.75 });
      }
    },
  },
  {
    id: 'collisions',
    name: 'Particle collision sandbox',
    icon: '⚛',
    color: '#4dd2ff',
    description: 'Neutral atoms of different masses bouncing around. Collisions conserve momentum; lower the elasticity to make them inelastic, turn on gravity, or heat them up until they ionise.',
    settings: { temperature: 25, thermalBath: false, electroStrength: 1, gravity: false, naturalDecay: true, decayAccel: 1, restitution: 1, trailLength: 40 },
    build(sim) {
      const types = [[2, 4], [10, 20], [18, 40], [26, 56], [79, 197], [6, 12], [8, 16]];
      const n = scaled(sim, 26);
      const made = [];
      for (let i = 0; i < n; i++) {
        const [z, a] = types[i % types.length];
        const b = sim.spawnAtom(z, a, {});
        if (b) { const f = 1.8; b.vx *= f; b.vy *= f; b.vz *= f; made.push(b); }
      }
      // remove net momentum so the gas starts at rest as a whole (collisions conserve it; walls don't)
      let px = 0, py = 0, pz = 0, M = 0;
      for (const b of made) { px += b.m * b.vx; py += b.m * b.vy; pz += b.m * b.vz; M += b.m; }
      for (const b of made) { b.vx -= px / M; b.vy -= py / M; b.vz -= pz / M; }
    },
  },
  {
    id: 'chamber',
    name: 'Cloud chamber',
    icon: '≋',
    color: '#c9e8ff',
    description: 'Radioactive sources in a (visualised) cloud chamber. Charged particles leave condensation tracks: α particles short and dense, β particles long, thin and wandering. Neutral γ photons, neutrinos and neutrons leave no track of their own.',
    settings: { temperature: 0, thermalBath: false, electroStrength: 0.2, gravity: false, naturalDecay: true, decayAccel: 4, restitution: 1, trailLength: 0, cloudChamber: true },
    build(sim) {
      const sources = [[84, 210], [95, 241], [6, 14], [27, 60], [55, 137], [92, 238], [86, 222], [9, 18]];
      const pts = lattice(sources.length, 11);
      sources.forEach(([z, a], i) => sim.spawnAtom(z, a, { pos: pts[i], atRest: true }));
    },
  },
  {
    id: 'empty',
    name: 'Empty sandbox',
    icon: '□',
    color: '#8aa0b8',
    description: 'An empty laboratory. Pick an element from the periodic table and spawn atoms, or Shift+click in the scene to place them.',
    settings: { temperature: 20, thermalBath: false, gravity: false, naturalDecay: true, decayAccel: 1, restitution: 1, electroStrength: 1 },
    build() {},
  },
];

export const PRESET_BY_ID = Object.fromEntries(PRESETS.map((p) => [p.id, p]));
