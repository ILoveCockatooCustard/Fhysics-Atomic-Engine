// Interactive stellar-evolution demonstration: the main nuclear burning stages of a star.
//
// QUANTITATIVE (approximate literature values, labelled in the UI):
//   - reaction equations and Q-values: same tables as the simulation (reactions.js)
//   - typical core temperatures and stage durations. Massive-star values are rounded from the
//     25-solar-mass model of Woosley, Heger & Weaver, Rev. Mod. Phys. 74, 1015 (2002), Table 1;
//     solar values from standard solar models.
// ILLUSTRATIVE:
//   - the on-screen plasma, its temperature and reaction rates (sim units)
//   - "showcase" reactions: pairs of nuclei aimed at each other whose reaction is guaranteed on
//     contact (demo mode), so every stage shows its reactions within seconds.

import { findFusion } from './reactions.js';
import { nuclideLabel } from './elements.js';
import { BOX } from '../physics/simulation.js';
import { bindingDiff } from '../physics/nuclear.js';
import { rng } from '../physics/random.js';

const X = { g: 'γ', 'e+': 'e⁺', 'e-': 'e⁻', nu: 'ν' };
const lab = ([z, a]) => (z === 0 ? 'n' : nuclideLabel(z, a));
function eq(a, b) {
  const ch = findFusion(a[0], a[1], b[0], b[1]);
  if (!ch) return null;
  return { text: `${lab(a)} + ${lab(b)} → ${ch[0].products.map(lab).concat(ch[0].extras.map((x) => X[x])).join(' + ')}`, q: ch[0].q };
}

function plasma(sim, mix, n, spread = 0.55) {
  for (let i = 0; i < n; i++) {
    const r = rng();
    let acc = 0, pick = mix[mix.length - 1][0];
    for (const [nuc, w] of mix) { acc += w; if (r <= acc) { pick = nuc; break; } }
    sim.spawnAtom(pick[0], pick[1], { ionized: true, spread: BOX * spread });
  }
}

const FE_FE_Q = bindingDiff([[52, 60]], [[26, 30], [26, 30]]); // ⁵⁶Fe + ⁵⁶Fe → ¹¹²Te (hypothetical)

export const STAGES = [
  {
    id: 'pp', title: 'Hydrogen burning — the proton–proton chain', star: 'Sun-like stars',
    facts: [['Core temperature', '≈ 15 million K (Sun)'], ['Duration', '≈ 10 billion years (Sun, main sequence)']],
    text: 'Four protons are turned into one helium-4 nucleus. The first step, p + p → d, needs the weak interaction (a proton turns into a neutron) and is so slow that it sets the Sun\'s pace. About 0.7% of the mass is converted into energy.',
    pairs: [[[1, 1], [1, 1]], [[1, 1], [1, 2]], [[2, 3], [2, 3]]],
    settings: { temperature: 80, thermalBath: true, confinement: 2.5, electroStrength: 0.8 },
    build: (sim) => plasma(sim, [[[1, 1], 0.7], [[1, 2], 0.1], [[2, 3], 0.08], [[2, 4], 0.12]], 40),
  },
  {
    id: 'cno', title: 'Hydrogen burning — the CNO cycle', star: 'stars above ≈ 1.3 solar masses',
    facts: [['Core temperature', '≈ 20–40 million K'], ['Duration', '≈ 7 million years (25 M☉ model)']],
    text: 'Carbon, nitrogen and oxygen act as catalysts: they capture four protons one at a time and give back a carbon-12 nucleus and a helium-4 nucleus. Two steps are β⁺ decays (¹³N and ¹⁵O) that you can watch happen.',
    pairs: [[[1, 1], [6, 12]], [[1, 1], [6, 13]], [[1, 1], [7, 14]], [[1, 1], [7, 15]]],
    settings: { temperature: 85, thermalBath: true, confinement: 2.5, electroStrength: 0.7 },
    build: (sim) => plasma(sim, [[[1, 1], 0.75], [[2, 4], 0.15], [[6, 12], 0.05], [[7, 14], 0.05]], 40),
  },
  {
    id: 'he', title: 'Helium burning — the triple-alpha process', star: 'red giants',
    facts: [['Core temperature', '≈ 100–200 million K'], ['Duration', '≈ 0.8 million years (25 M☉ model)']],
    text: 'When the core hydrogen is used up, the core contracts and heats until helium can fuse. Two α particles briefly form ⁸Be, which falls apart again within ~10⁻¹⁶ s unless a third α arrives: that is how carbon is made. Further α captures make oxygen.',
    pairs: [[[2, 4], [2, 4]], [[2, 4], [4, 8]], [[2, 4], [6, 12]]],
    settings: { temperature: 95, thermalBath: true, confinement: 2.8, electroStrength: 0.6 },
    build: (sim) => plasma(sim, [[[2, 4], 0.85], [[6, 12], 0.1], [[8, 16], 0.05]], 36),
  },
  {
    id: 'carbon', title: 'Carbon burning', star: 'stars above ≈ 8 solar masses',
    facts: [['Core temperature', '≈ 0.8 billion K'], ['Duration', '≈ 500 years (25 M☉ model)']],
    text: 'Two carbon-12 nuclei must overcome a large Coulomb barrier (Z₁Z₂ = 36), so this needs far higher temperatures. The products are mainly neon, sodium and magnesium. Each later stage burns faster: neon and oxygen burning last only months.',
    pairs: [[[6, 12], [6, 12]], [[2, 4], [8, 16]]],
    settings: { temperature: 100, thermalBath: true, confinement: 3, electroStrength: 0.5 },
    build: (sim) => plasma(sim, [[[6, 12], 0.5], [[8, 16], 0.3], [[10, 20], 0.1], [[2, 4], 0.1]], 30),
  },
  {
    id: 'iron', title: 'Silicon burning and the iron peak', star: 'last day of a massive star',
    facts: [['Core temperature', '≈ 3–4 billion K'], ['Duration', '≈ 1 day (25 M☉ model)'],
      ['⁵⁶Fe + ⁵⁶Fe → ¹¹²Te', `Q ≈ ${FE_FE_Q.toFixed(0)} MeV (SEMF estimate) — consumes energy`]],
    text: 'Binding energy per nucleon peaks around iron and nickel (⁵⁶Fe, ⁶²Ni). Silicon burning mainly makes ⁵⁶Ni, which later decays via ⁵⁶Co to ⁵⁶Fe — watch the nickel here decay. Fusing iron-group nuclei into heavier ones would consume energy, so the core can no longer support itself and collapses.',
    pairs: [],
    settings: { temperature: 30, thermalBath: true, confinement: 2, electroStrength: 0.4, decayAccel: 3 },
    build: (sim) => {
      for (let i = 0; i < 12; i++) sim.spawnAtom(28, 56, { ionized: true, spread: BOX * 0.4 });
      for (let i = 0; i < 8; i++) sim.spawnAtom(26, 56, { ionized: true, spread: BOX * 0.4 });
    },
  },
  {
    id: 'ncap', title: 'Beyond iron — neutron capture', star: 'giant stars (s-process), mergers & explosions (r-process)',
    facts: [['s-process', 'slow: captures typically years or more apart, so unstable isotopes usually β-decay first'], ['r-process', 'rapid: many captures within seconds, in neutron-rich explosive events']],
    text: 'Neutrons feel no Coulomb barrier, so nuclei heavier than iron are built mainly by neutron capture. Each capture makes a heavier isotope; when it becomes too neutron-rich it β⁻ decays, turning a neutron into a proton and moving one step up the periodic table.',
    pairs: [], neutronTargets: [[26, 56], [26, 57], [26, 58], [26, 59], [27, 59]],
    settings: { temperature: 0, thermalBath: false, confinement: 0, electroStrength: 0.2, decayAccel: 6, reflectNeutrons: false },
    build: (sim) => {
      const pts = [[-6, 0, 0], [0, 0, 0], [6, 0, 0], [-3, 5, 0], [3, 5, 0], [-3, -5, 0], [3, -5, 0]];
      for (const p of pts) sim.spawnAtom(26, 56, { pos: p, atRest: true });
    },
  },
];

for (const s of STAGES) s.equations = s.pairs.map(([a, b]) => eq(a, b)).filter(Boolean);
STAGES[4].equations = [{ text: '⁵⁶Ni → ⁵⁶Co + νₑ (electron capture, 6.1 d)', q: null }, { text: '⁵⁶Co → ⁵⁶Fe (EC / β⁺, 77 d)', q: null }];
STAGES[5].equations = [{ text: 'n + ⁵⁶Fe → ⁵⁷Fe + γ → …', q: null }, { text: '⁵⁹Fe → ⁵⁹Co + e⁻ + ν̄ₑ (β⁻, 44.5 d)', q: null }];

export const SHOWCASE_INTERVAL = 1.6; // simulated seconds between showcase reactions
