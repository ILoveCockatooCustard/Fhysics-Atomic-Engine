// Predefined educational chemical reactions (Chemistry Laboratory mode).
//
// These are well-known textbook reactions shown as illustrations of bond breaking, bond forming,
// conservation of atoms and reaction energy. The engine does NOT predict reactions: it only plays
// these predefined, balanced demonstrations. No procedures or conditions for carrying them out are
// given. ΔH values are rounded standard enthalpies (kJ per equation as written, 25 °C) — literature
// data used for the illustrative energy display.
//
// To add one: list reactant and product molecules (ids from molecules.js) with coefficients. The
// equation must balance; the test suite checks every entry.

export const CHEM_REACTIONS = [
  {
    id: 'water', title: 'Hydrogen + oxygen → water', group: 'Combustion & synthesis',
    reactants: [['h2', 2], ['o2', 1]], products: [['h2o', 2]], dH: -483.6, dHNote: 'water as gas',
    about: 'Two H–H bonds and one O=O bond break; four O–H bonds form. Forming the strong O–H bonds releases more energy than breaking the reactant bonds costs, so the reaction is strongly exothermic.',
  },
  {
    id: 'methane', title: 'Methane combustion', group: 'Combustion & synthesis',
    reactants: [['ch4', 1], ['o2', 2]], products: [['co2', 1], ['h2o', 2]], dH: -802.3, dHNote: 'water as gas',
    about: 'The reaction in a gas flame: all four C–H bonds and both O=O bonds are replaced by C=O and O–H bonds.',
  },
  {
    id: 'ethanol', title: 'Ethanol combustion', group: 'Combustion & synthesis',
    reactants: [['ethanol', 1], ['o2', 3]], products: [['co2', 2], ['h2o', 3]], dH: -1235, dHNote: 'water as gas',
    about: 'Every C–C, C–H and O–H bond of ethanol is broken; the carbon ends up in CO₂ and the hydrogen in water.',
  },
  {
    id: 'haber', title: 'Ammonia synthesis', group: 'Combustion & synthesis',
    reactants: [['n2', 1], ['h2', 3]], products: [['nh3', 2]], dH: -92.2,
    about: 'Breaking the N≡N triple bond is very hard, which is why this reaction needs a catalyst in industry (the Haber–Bosch process). Overall it releases a little energy.',
  },
  {
    id: 'hcl', title: 'Hydrogen + chlorine → hydrogen chloride', group: 'Combustion & synthesis',
    reactants: [['h2', 1], ['cl2', 1]], products: [['hcl', 2]], dH: -184.6,
    about: 'One H–H and one Cl–Cl bond are replaced by two H–Cl bonds.',
  },
  {
    id: 'nacl', title: 'Sodium + chlorine → sodium chloride', group: 'Ionic compounds',
    reactants: [['na', 2], ['cl2', 1]], products: [['nacl', 2]], dH: -822.2, dHNote: 'forming solid NaCl',
    about: 'Each sodium atom gives one electron to a chlorine atom. The resulting Na⁺ and Cl⁻ ions attract each other: an ionic bond, not a shared pair. (Shown as isolated formula units; real salt is a lattice.)',
  },
  {
    id: 'ozone', title: 'Ozone → oxygen', group: 'Decomposition',
    reactants: [['o3', 2]], products: [['o2', 3]], dH: -285.4,
    about: 'Ozone is less stable than ordinary O₂ and slowly decomposes, releasing energy. In the stratosphere, UV light drives both the formation and the breakdown of ozone.',
  },
  {
    id: 'electrolysis', title: 'Splitting water', group: 'Decomposition',
    reactants: [['h2o', 2]], products: [['h2', 2], ['o2', 1]], dH: 483.6, dHNote: 'water as gas',
    about: 'The reverse of the hydrogen + oxygen reaction: it absorbs exactly the energy that reaction releases. The energy has to be supplied, for example as electricity.',
  },
  {
    id: 'no', title: 'Nitrogen + oxygen → nitric oxide', group: 'Decomposition',
    reactants: [['n2', 1], ['o2', 1]], products: [['no', 2]], dH: 180.6,
    about: 'Endothermic: it happens only at very high temperatures, such as in lightning or inside engines.',
  },
  {
    id: 'photosynthesis', title: 'Photosynthesis (overall)', group: 'Biochemistry',
    reactants: [['co2', 6], ['h2o', 6]], products: [['glucose', 1], ['o2', 6]], dH: 2803,
    about: 'The overall equation only: in plants it runs through dozens of enzyme-controlled steps powered by absorbed light. The products store the absorbed energy, which respiration releases again.',
  },
];

export const CHEM_REACTION_BY_ID = Object.fromEntries(CHEM_REACTIONS.map((r) => [r.id, r]));
export const CHEM_GROUPS = [...new Set(CHEM_REACTIONS.map((r) => r.group))];
