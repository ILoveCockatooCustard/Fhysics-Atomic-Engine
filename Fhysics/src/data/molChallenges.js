// Experiment challenges for the Chemistry Workshop. Each `check(lab)` is evaluated about once a second
// on the active workspace; completed challenges are remembered in this browser (localStorage).
// To add one: { id, title, text, mode: <Chemistry submode id>, check(lab) { return true/false } }.
// `mode` is the submode where the challenge is done (the Goals tab lists them all, grouped).

const userBuilt = (lab) => lab.sim.molecules.filter((m) => !m.libId && m.kind === 'molecule' && !m.demo);
const hasFormula = (lab, f) => userBuilt(lab).some((m) => lab.formulaPlain(m) === f && lab.valenceOK(m));
const envIs = (lab, id) => lab.env && lab.env.id === id;

export const MOL_CHALLENGES = [
  { id: 'build-water', mode: 'builder', title: 'Build water', text: 'Use the Atom and Bond tools to build H₂O yourself (not from the library), with no valence warnings.',
    check: (lab) => hasFormula(lab, 'H2O') },
  { id: 'build-methane', mode: 'builder', title: 'Build methane', text: 'Build CH₄ from scratch, then press Auto-arrange and look at its tetrahedral shape.',
    check: (lab) => hasFormula(lab, 'CH4') },
  { id: 'triple-bond', mode: 'builder', title: 'A triple bond', text: 'Build a molecule of your own that contains a triple bond (for example N≡N or HC≡CH).',
    check: (lab) => userBuilt(lab).some((m) => m.bonds.some((b) => b.type === 'covalent' && b.order === 3) && lab.valenceOK(m)) },
  { id: 'save-molecule', mode: 'builder', title: 'Start a collection', text: 'Name a molecule you built and save it to My molecules.',
    check: (lab) => lab.collection.length > 0 },
  { id: 'launch-own', mode: 'molecular', title: 'Launch your own molecule', text: 'Build a molecule in the Compound Builder, press "Send to Molecular Physics" and launch it at another molecule.',
    check: (lab) => lab.flags.launchedOwn === true },
  { id: 'water-angle', mode: 'molecular', title: 'Measure the water angle', text: 'With the Measure tool, click H, then O, then H in a water molecule. Is the angle close to 104.5°?',
    check: (lab) => lab.flags.waterAngle === true },
  { id: 'collision', mode: 'molecular', title: 'High-speed impact', text: 'Launch a molecule at 40 Å/s or faster and hit another molecule.',
    check: (lab) => lab.sim.collisionLog.some((c) => c.rel >= 30 && (c.launchedA || c.launchedB)) || lab.flags.fastHit === true },
  { id: 'inelastic', mode: 'molecular', title: 'Lose some energy', text: 'Set the collision elasticity below 0.5 (Launch tab) and make two molecules collide. Where does the lost kinetic energy go?',
    check: (lab) => lab.flags.inelasticHit === true },
  { id: 'csv', mode: 'molecular', title: 'Export your data', text: 'Record at least one measurement and export the measurement data as CSV (Measure tab).',
    check: (lab) => lab.flags.csvExported === true },
  { id: 'combustion', mode: 'reactions', title: 'Burn methane', text: 'Run the methane combustion demonstration to the end and check that every atom is conserved.',
    check: (lab) => lab.chemHistory.some((r) => r.id === 'methane' && r.conserved) },
  { id: 'endothermic', mode: 'reactions', title: 'Absorb energy', text: 'Run a reaction that absorbs energy (positive ΔH).',
    check: (lab) => lab.chemHistory.some((r) => r.dH > 0) },
  { id: 'ionic', mode: 'reactions', title: 'Transfer an electron', text: 'Run the sodium + chlorine demonstration and watch Na and Cl become ions.',
    check: (lab) => lab.chemHistory.some((r) => r.id === 'nacl') },
  { id: 'neutralise', mode: 'demos', title: 'Find the end point', text: 'In the neutralisation demonstration, add base until the indicator shows pH 7 (green).',
    check: (lab) => envIs(lab, 'neutralisation') && lab.env.count.drops > 0 && Math.abs(lab.env.pH() - 7) < 0.01 },
  { id: 'oxygen', mode: 'demos', title: 'Where does O₂ come from?', text: 'Follow photosynthesis until the oxygen has been released. Which molecule did its atoms come from?',
    check: (lab) => envIs(lab, 'photosynthesis') && lab.env.count.o2 >= 6 },
  { id: 'dissolve', mode: 'demos', title: 'Dissolve a crystal', text: 'Watch the salt crystal dissolve until every ion is in solution (try warm water and stirring).',
    check: (lab) => envIs(lab, 'dissolution') && lab.env.count.dissolved >= lab.env.ions.length },
  { id: 'melt', mode: 'matter', title: 'Melt a solid', text: 'Run the Melting demonstration until the phase readout says Liquid.',
    check: (lab) => lab.flags.phases && lab.flags.phases.has('melting:Liquid') },
  { id: 'diamond', mode: 'crystal', title: 'Inside a diamond', text: 'Generate a diamond crystal and click an interior atom: how many neighbours does it have?',
    check: (lab) => lab.flags.inspectedDiamond === true },
];
