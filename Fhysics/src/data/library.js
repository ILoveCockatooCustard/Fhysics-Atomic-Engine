// Reaction library: predefined educational reactions that can be replayed as demos.
// Equations and Q-values are taken from the same tables the simulation uses (reactions.js,
// elements.js, nuclear.js), so the library and the live simulation always agree.
//
// Demo setups (`setup`):
//   collide  – two bare nuclei approach head-on in their centre-of-mass frame
//   neutron  – a neutron is fired at a target nucleus at rest
//   decay    – a single nucleus at rest is made to decay with the given mode
//   freeN    – a free neutron at rest decays

import { findFusion, FISSION, NEUTRON_SPECIAL } from './reactions.js';
import { nuclideLabel, ISOTOPES, formatHalfLife } from './elements.js';
import { decayQInfo } from '../physics/nuclear.js';

const X = { g: 'γ', 'e+': 'e⁺', 'e-': 'e⁻', nu: 'ν' };
const lab = ([z, a]) => (z === 0 ? 'n' : nuclideLabel(z, a));

function fusionEntry(id, a, b, title, real) {
  const chans = findFusion(a[0], a[1], b[0], b[1]);
  const eq = chans.map((c) => `${lab(a)} + ${lab(b)} → ${c.products.map(lab).concat(c.extras.map((x) => X[x])).join(' + ')}`);
  return {
    id, group: 'Fusion', title, equations: eq,
    q: chans.map((c) => c.q), qSource: 'tabulated',
    real: real || chans[0].note,
    setup: { type: 'collide', a, b },
  };
}

function fissionEntry(id, target, fast, title, real) {
  const f = FISSION[`${target[0]}-${target[1]}`];
  const ch = f.channels[0];
  return {
    id, group: 'Fission', title,
    equations: [`n + ${lab(target)} → ${ch.products.map(lab).join(' + ')} + ${ch.neutrons}n`],
    q: [ch.q], qSource: 'SEMF estimate',
    real, note: `${f.channels.length} fragment channel${f.channels.length > 1 ? 's' : ''} in the table; one is picked at random.`,
    setup: { type: 'neutron', target, fast },
  };
}

function neutronEntry(id, target, title, real) {
  const sp = NEUTRON_SPECIAL[`${target[0]}-${target[1]}`];
  const capture = sp.type === 'capture';
  const products = capture ? `${lab([target[0], target[1] + 1])} + γ` : sp.products.map(lab).join(' + ');
  return {
    id, group: 'Neutron reactions', title,
    equations: [`n + ${lab(target)} → ${products}`],
    q: capture ? [] : [sp.q], qSource: capture ? '' : 'tabulated',
    real: real || sp.note,
    setup: { type: 'neutron', target, fast: false },
  };
}

function decayEntry(id, Z, A, mode, title, real, isomer = false) {
  const rec = ISOTOPES.get(`${Z}-${A}${isomer ? 'm' : ''}`);
  const qi = decayQInfo(mode, Z, A - Z, isomer);
  const from = nuclideLabel(Z, A, isomer);
  const prod = {
    a: `${nuclideLabel(Z - 2, A - 4)} + ⁴He`,
    'b-': `${nuclideLabel(Z + 1, A)} + e⁻ + ν̄ₑ`,
    'b+': `${nuclideLabel(Z - 1, A)} + e⁺ + νₑ`,
    ec: `${nuclideLabel(Z - 1, A)} + νₑ`,
    it: `${nuclideLabel(Z, A)} + γ`,
    sf: 'two fragments + 3–4 n',
  }[mode];
  const lhs = mode === 'ec' ? `${from} + e⁻` : from;
  return {
    id, group: 'Radioactive decay', title,
    equations: [`${lhs} → ${prod}${rec && rec.gamma && mode !== 'it' ? ' + γ' : ''}`],
    q: qi.q > 0 && mode !== 'sf' ? [qi.q] : [], qSource: qi.source,
    halfLife: rec ? formatHalfLife(rec.halfLife) : null,
    real,
    setup: { type: 'decay', Z, A, mode, isomer },
  };
}

export const LIBRARY = [
  fusionEntry('dt', [1, 2], [1, 3], 'Deuterium–tritium fusion', 'The easiest fusion reaction to ignite; the fuel for ITER and NIF. 80% of the energy leaves with the neutron.'),
  fusionEntry('dd', [1, 2], [1, 2], 'Deuterium–deuterium fusion', 'Two branches of roughly equal probability. Deuterium is abundant in sea water.'),
  fusionEntry('dhe3', [1, 2], [2, 3], 'Deuterium–helium-3 fusion'),
  fusionEntry('pp', [1, 1], [1, 2], 'Proton–deuteron capture (pp chain)'),
  fusionEntry('pli7', [1, 1], [3, 7], 'Proton + lithium-7 (Cockcroft–Walton)'),
  fusionEntry('pb11', [1, 1], [5, 11], 'Proton–boron "aneutronic" fusion'),
  fusionEntry('a3', [2, 4], [4, 8], 'Triple-alpha step: ⁴He + ⁸Be'),
  fusionEntry('chadwick', [2, 4], [4, 9], 'α + beryllium-9 (Chadwick 1932)', 'James Chadwick identified the neutron from this reaction in 1932.'),
  fusionEntry('cno1', [1, 1], [6, 12], 'CNO cycle, first step'),
  fusionEntry('c12c12', [6, 12], [6, 12], 'Carbon burning'),
  fissionEntry('u235', [92, 235], false, 'Slow neutron + uranium-235', 'The reaction that powers nuclear reactors. Each fission releases 2–3 neutrons that can split further nuclei.'),
  fissionEntry('pu239', [94, 239], false, 'Slow neutron + plutonium-239', 'Plutonium-239 is bred from uranium-238 in reactors and is also fissile.'),
  fissionEntry('u238', [92, 238], true, 'Fast neutron + uranium-238', 'Uranium-238 only splits with fast neutrons; slow neutrons are usually captured instead.'),
  neutronEntry('b10', [5, 10], 'Neutron + boron-10'),
  neutronEntry('li6', [3, 6], 'Neutron + lithium-6'),
  neutronEntry('cd113', [48, 113], 'Neutron capture by cadmium-113'),
  decayEntry('po210', 84, 210, 'a', 'α decay of polonium-210', 'Marie and Pierre Curie discovered polonium in 1898. Its α particles are stopped by a sheet of paper.'),
  decayEntry('am241', 95, 241, 'a', 'α decay of americium-241', 'Used in household smoke detectors.'),
  decayEntry('c14', 6, 14, 'b-', 'β⁻ decay of carbon-14', 'The basis of radiocarbon dating: a neutron turns into a proton.'),
  decayEntry('co60', 27, 60, 'b-', 'β⁻ decay of cobalt-60 (+ γ)', 'Its 1.17 and 1.33 MeV γ rays are used in radiotherapy and sterilisation.'),
  decayEntry('f18', 9, 18, 'b+', 'β⁺ decay of fluorine-18', 'Used in PET scans: the positron annihilates with an electron into two 511 keV photons.'),
  decayEntry('be7', 4, 7, 'ec', 'Electron capture by beryllium-7', 'The nucleus captures one of its own inner electrons; only a neutrino (and an X-ray) leaves.'),
  decayEntry('tc99m', 43, 99, 'it', 'Isomeric transition of technetium-99m', 'The most widely used medical imaging isotope. Only a γ photon is emitted: Z and A stay the same.', true),
  decayEntry('cf252', 98, 252, 'sf', 'Spontaneous fission of californium-252', 'About 3% of Cf-252 decays split spontaneously; it is used as a neutron source.'),
  {
    id: 'freen', group: 'Radioactive decay', title: 'Free neutron decay',
    equations: ['n → p + e⁻ + ν̄ₑ'], q: [0.782], qSource: 'tabulated', halfLife: '10.2 min',
    real: 'Outside a nucleus a neutron is unstable. Inside stable nuclei it can live forever.',
    setup: { type: 'freeN' },
  },
];

export const LIBRARY_BY_ID = Object.fromEntries(LIBRARY.map((e) => [e.id, e]));
export const LIBRARY_GROUPS = ['Fusion', 'Fission', 'Neutron reactions', 'Radioactive decay'];
