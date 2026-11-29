// Experiment challenges for the molecular modes. Each `check(lab)` is evaluated a few times per
// second; completed challenges are remembered in this browser (localStorage).
// To add one: { id, title, text, mode: 'molecular' | 'chemistry', check(lab) { return true/false } }.

const userBuilt = (lab) => lab.sim.molecules.filter((m) => !m.libId && m.kind === 'molecule');
const hasFormula = (lab, f) => userBuilt(lab).some((m) => lab.formulaPlain(m) === f && lab.valenceOK(m));

export const MOL_CHALLENGES = [
  { id: 'build-water', mode: 'molecular', title: 'Build water', text: 'Use the Atom and Bond tools to build H₂O yourself (not from the library), with no valence warnings.',
    check: (lab) => hasFormula(lab, 'H2O') },
  { id: 'build-methane', mode: 'molecular', title: 'Build methane', text: 'Build CH₄ from scratch, then press Auto-arrange and look at its tetrahedral shape.',
    check: (lab) => hasFormula(lab, 'CH4') },
  { id: 'triple-bond', mode: 'molecular', title: 'A triple bond', text: 'Build a molecule of your own that contains a triple bond (for example N≡N or HC≡CH).',
    check: (lab) => userBuilt(lab).some((m) => m.bonds.some((b) => b.type === 'covalent' && b.order === 3) && lab.valenceOK(m)) },
  { id: 'water-angle', mode: 'molecular', title: 'Measure the water angle', text: 'With the Measure tool, click H, then O, then H in a water molecule. Is the angle close to 104.5°?',
    check: (lab) => lab.flags.waterAngle === true },
  { id: 'collision', mode: 'molecular', title: 'High-speed impact', text: 'Launch a molecule at 40 Å/s or faster and hit another molecule.',
    check: (lab) => lab.sim.collisionLog.some((c) => c.rel >= 30 && (c.launchedA || c.launchedB)) || lab.flags.fastHit === true },
  { id: 'inelastic', mode: 'molecular', title: 'Lose some energy', text: 'Set the collision elasticity below 0.5 (Launcher tab) and make two molecules collide. Where does the lost kinetic energy go?',
    check: (lab) => lab.flags.inelasticHit === true },
  { id: 'melt', mode: 'molecular', title: 'Melt a solid', text: 'Run the Melting demonstration (Matter tab) until the phase readout says Liquid.',
    check: (lab) => lab.flags.phases && lab.flags.phases.has('melting:Liquid') },
  { id: 'diamond', mode: 'molecular', title: 'Inside a diamond', text: 'Generate a diamond crystal and click an interior atom: how many neighbours does it have?',
    check: (lab) => lab.flags.inspectedDiamond === true },
  { id: 'save-molecule', mode: 'molecular', title: 'Start a collection', text: 'Name a molecule you built and save it to My molecules.',
    check: (lab) => lab.collection.length > 0 },
  { id: 'csv', mode: 'molecular', title: 'Export your data', text: 'Record at least one measurement and export the measurement data as CSV (Measure tab).',
    check: (lab) => lab.flags.csvExported === true },
  { id: 'combustion', mode: 'chemistry', title: 'Burn methane', text: 'Run the methane combustion demonstration and check that every atom is conserved.',
    check: (lab) => lab.chemHistory.some((r) => r.id === 'methane' && r.conserved) },
  { id: 'endothermic', mode: 'chemistry', title: 'Absorb energy', text: 'Run a reaction that absorbs energy (positive ΔH).',
    check: (lab) => lab.chemHistory.some((r) => r.dH > 0) },
  { id: 'ionic', mode: 'chemistry', title: 'Transfer an electron', text: 'Run the sodium + chlorine demonstration and watch Na and Cl become ions.',
    check: (lab) => lab.chemHistory.some((r) => r.id === 'nacl') },
];
