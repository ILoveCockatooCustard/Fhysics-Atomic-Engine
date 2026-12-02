// Predefined educational chemical reactions (Chemistry Workshop → Reaction Laboratory).
//
// These are well-known textbook reactions shown as illustrations of bond breaking, bond forming,
// conservation of atoms and reaction energy. The engine does NOT predict reactions: it only plays
// these predefined, balanced demonstrations. No procedures or conditions for carrying them out are
// given. ΔH values are rounded standard enthalpies (kJ per equation as written, 25 °C) — literature
// data used for the illustrative energy display.
//
// To add one: list reactant and product molecules (ids from molecules.js) with coefficients. The
// equation must balance; the test suite checks every entry.
//
// `fx` gives each demonstration its own identity (4.1): the energy source drawn in the scene
// (`env`), its colours, the order in which bonds break, where products go, and short notes that
// replace the generic step-by-step explanation for a stage. All of it is illustrative.
//   env: 'spark' | 'burner' | 'lamp' | 'catalyst' | 'uv' | 'electrodes' | 'lightning' | 'sunlight' | 'sodium'
//   breakFirst: molecule ids whose bonds break first (e.g. Cl₂ in the light-driven chain reaction)
//   prefer: { productId: reactantId } — atoms of that product are taken from that reactant first
//   split: { productId: -1 | 1 } — products collect at the negative / positive side (electrolysis)

export const CHEM_REACTIONS = [
  {
    id: 'water', title: 'Hydrogen + oxygen → water', group: 'Combustion & synthesis',
    reactants: [['h2', 2], ['o2', 1]], products: [['h2o', 2]], dH: -483.6, dHNote: 'water as gas',
    about: 'Two H–H bonds and one O=O bond break; four O–H bonds form. Forming the strong O–H bonds releases more energy than breaking the reactant bonds costs, so the reaction is strongly exothermic.',
    fx: { env: 'spark', icon: '💧', energy: [0.55, 0.78, 1], label: 'Spark ignition',
      notes: { activate: 'A small electric spark supplies the activation energy. Once a few molecules react, the heat they release keeps the reaction going — which is why hydrogen–oxygen mixtures are dangerous.' } },
  },
  {
    id: 'methane', title: 'Methane combustion', group: 'Combustion & synthesis',
    reactants: [['ch4', 1], ['o2', 2]], products: [['co2', 1], ['h2o', 2]], dH: -802.3, dHNote: 'water as gas',
    about: 'The reaction in a gas flame: all four C–H bonds and both O=O bonds are replaced by C=O and O–H bonds.',
    fx: { env: 'burner', icon: '🔥', energy: [0.35, 0.55, 1], label: 'Gas burner flame',
      notes: { energy: 'The blue colour of a gas flame comes from excited fragments (such as CH and C₂) emitting light as the new bonds form. Most of the 802 kJ leaves as heat.' } },
  },
  {
    id: 'ethanol', title: 'Ethanol combustion', group: 'Combustion & synthesis',
    reactants: [['ethanol', 1], ['o2', 3]], products: [['co2', 2], ['h2o', 3]], dH: -1235, dHNote: 'water as gas',
    about: 'Every C–C, C–H and O–H bond of ethanol is broken; the carbon ends up in CO₂ and the hydrogen in water.',
    fx: { env: 'lamp', icon: '🕯', energy: [0.45, 0.6, 1], label: 'Spirit lamp',
      notes: { break: 'All eight bonds of the ethanol molecule break, together with the three O=O bonds — the most bonds broken in any demonstration here.' } },
  },
  {
    id: 'haber', title: 'Ammonia synthesis', group: 'Combustion & synthesis',
    reactants: [['n2', 1], ['h2', 3]], products: [['nh3', 2]], dH: -92.2,
    about: 'Breaking the N≡N triple bond is very hard, which is why this reaction needs a catalyst in industry (the Haber–Bosch process). Overall it releases a little energy.',
    fx: { env: 'catalyst', icon: '⚙', energy: [0.6, 0.9, 1], label: 'Iron catalyst surface', breakFirst: ['n2'],
      notes: {
        approach: 'The molecules settle onto the hot iron surface (adsorption). The surface holds them close together and weakens their bonds.',
        activate: 'On the catalyst surface the N≡N triple bond is weakened — the catalyst offers a route with a much lower activation energy. It is not used up.',
      } },
  },
  {
    id: 'hcl', title: 'Hydrogen + chlorine → hydrogen chloride', group: 'Combustion & synthesis',
    reactants: [['h2', 1], ['cl2', 1]], products: [['hcl', 2]], dH: -184.6,
    about: 'One H–H and one Cl–Cl bond are replaced by two H–Cl bonds.',
    fx: { env: 'uv', icon: '☀', energy: [0.75, 1, 0.55], label: 'Light-driven chain reaction', breakFirst: ['cl2'],
      notes: {
        activate: 'Light is absorbed by Cl₂, the molecule with the weaker bond. That photon energy is enough to split it.',
        break: 'Cl–Cl breaks first, giving two chlorine atoms (radicals). A chlorine atom then pulls a hydrogen atom off H₂ — the start of a chain reaction.',
      } },
  },
  {
    id: 'nacl', title: 'Sodium + chlorine → sodium chloride', group: 'Ionic compounds',
    reactants: [['na', 2], ['cl2', 1]], products: [['nacl', 2]], dH: -822.2, dHNote: 'forming solid NaCl',
    about: 'Each sodium atom gives one electron to a chlorine atom. The resulting Na⁺ and Cl⁻ ions attract each other: an ionic bond, not a shared pair. (Shown as isolated formula units; real salt is a lattice.)',
    fx: { env: 'sodium', icon: '🧂', energy: [1, 0.82, 0.3], label: 'Electron transfer', electron: true,
      notes: {
        form: 'Electron transfer: each sodium atom loses its single outer electron (cyan) to a chlorine atom. Na becomes Na⁺ and Cl becomes Cl⁻; the opposite charges now attract — an ionic bond.',
        energy: 'The bright yellow-orange light is characteristic of sodium (the 589 nm line that also colours street lamps). Most of the energy comes from the ions attracting each other.',
      } },
  },
  {
    id: 'ozone', title: 'Ozone → oxygen', group: 'Decomposition',
    reactants: [['o3', 2]], products: [['o2', 3]], dH: -285.4,
    about: 'Ozone is less stable than ordinary O₂ and slowly decomposes, releasing energy. In the stratosphere, UV light drives both the formation and the breakdown of ozone.',
    fx: { env: 'uv', icon: '🌍', energy: [0.75, 0.6, 1], label: 'Stratospheric UV',
      notes: { activate: 'Ultraviolet light from the Sun is absorbed by ozone. This is exactly what protects the ground from most UV radiation.' } },
  },
  {
    id: 'electrolysis', title: 'Splitting water', group: 'Decomposition',
    reactants: [['h2o', 2]], products: [['h2', 2], ['o2', 1]], dH: 483.6, dHNote: 'water as gas',
    about: 'The reverse of the hydrogen + oxygen reaction: it absorbs exactly the energy that reaction releases. The energy has to be supplied, for example as electricity.',
    fx: { env: 'electrodes', icon: '⚡', energy: [0.45, 0.85, 1], label: 'Electrolysis', split: { h2: -1, o2: 1 },
      notes: {
        activate: 'Electrical energy is supplied through the electrodes. In real electrolysis water reacts at the electrode surfaces through ions; here the overall change is shown.',
        products: 'Hydrogen collects at the negative electrode (cathode) and oxygen at the positive electrode (anode) — twice as much hydrogen as oxygen, as the equation says.',
      } },
  },
  {
    id: 'no', title: 'Nitrogen + oxygen → nitric oxide', group: 'Decomposition',
    reactants: [['n2', 1], ['o2', 1]], products: [['no', 2]], dH: 180.6,
    about: 'Endothermic: it happens only at very high temperatures, such as in lightning or inside engines.',
    fx: { env: 'lightning', icon: '🌩', energy: [0.72, 0.65, 1], label: 'Lightning discharge',
      notes: { activate: 'A lightning bolt heats the air to tens of thousands of degrees for an instant — enough to break even the N≡N triple bond.' } },
  },
  {
    id: 'photosynthesis', title: 'Photosynthesis (overall)', group: 'Biochemistry',
    reactants: [['co2', 6], ['h2o', 6]], products: [['glucose', 1], ['o2', 6]], dH: 2803,
    about: 'The overall equation only: in plants it runs through dozens of enzyme-controlled steps powered by absorbed light. The products store the absorbed energy, which respiration releases again.',
    fx: { env: 'sunlight', icon: '🌿', energy: [1, 0.9, 0.4], label: 'Absorbed sunlight', prefer: { o2: 'h2o' },
      notes: {
        form: 'Follow the atom paths: every oxygen atom from water ends up in O₂, as in real photosynthesis. This net equation hides the water that is used and released again, so here the rest of the O₂ oxygen comes from CO₂. The chloroplast version in Interactive Demonstrations uses the full 12 H₂O equation.',
      } },
  },
];

export const CHEM_REACTION_BY_ID = Object.fromEntries(CHEM_REACTIONS.map((r) => [r.id, r]));
export const CHEM_GROUPS = [...new Set(CHEM_REACTIONS.map((r) => r.group))];
