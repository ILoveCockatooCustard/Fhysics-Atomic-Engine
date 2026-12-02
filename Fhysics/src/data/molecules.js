// Molecular library — predefined structures for the Molecular / Chemistry modes.
//
// To add a molecule, append an entry:
//   { id, name, formula, category, description,
//     atoms: ['O', 'H', 'H'],              // element symbols
//     bonds: [[0, 1, 1], [0, 2, 1]],        // [atom index, atom index, order]; order 1–3, or 'ionic'
//     charges: { 1: +1 } }                  // optional formal charges by atom index
// 3-D coordinates are generated automatically by the geometry arranger (VSEPR bond angles and
// covalent-radius bond lengths), so entries only need the connectivity.
// Entries with `generator` are built by code instead (e.g. a crystal lattice).

export const MOLECULE_LIBRARY = [
  { id: 'h2o', name: 'Water', formula: 'H₂O', category: 'Inorganic', description: 'Bent molecule; the two lone pairs on oxygen squeeze the H–O–H angle to about 104.5°.',
    atoms: ['O', 'H', 'H'], bonds: [[0, 1, 1], [0, 2, 1]] },
  { id: 'o2', name: 'Oxygen', formula: 'O₂', category: 'Elements', description: 'Double-bonded diatomic. (Real O₂ is a triplet diradical — a detail this bond-order picture does not show.)',
    atoms: ['O', 'O'], bonds: [[0, 1, 2]] },
  { id: 'h2', name: 'Hydrogen', formula: 'H₂', category: 'Elements', description: 'The simplest molecule: two protons sharing one electron pair.',
    atoms: ['H', 'H'], bonds: [[0, 1, 1]] },
  { id: 'n2', name: 'Nitrogen', formula: 'N₂', category: 'Elements', description: 'Triple bond — one of the strongest chemical bonds, which is why N₂ is so unreactive.',
    atoms: ['N', 'N'], bonds: [[0, 1, 3]] },
  { id: 'co2', name: 'Carbon dioxide', formula: 'CO₂', category: 'Inorganic', description: 'Linear (180°): carbon has two double bonds and no lone pairs.',
    atoms: ['C', 'O', 'O'], bonds: [[0, 1, 2], [0, 2, 2]] },
  { id: 'ch4', name: 'Methane', formula: 'CH₄', category: 'Organic', description: 'Tetrahedral, 109.5° between every pair of C–H bonds.',
    atoms: ['C', 'H', 'H', 'H', 'H'], bonds: [[0, 1, 1], [0, 2, 1], [0, 3, 1], [0, 4, 1]] },
  { id: 'nh3', name: 'Ammonia', formula: 'NH₃', category: 'Inorganic', description: 'Trigonal pyramid; one lone pair narrows the angle to about 107°.',
    atoms: ['N', 'H', 'H', 'H'], bonds: [[0, 1, 1], [0, 2, 1], [0, 3, 1]] },
  { id: 'o3', name: 'Ozone', formula: 'O₃', category: 'Elements', description: 'Bent (≈117°). Drawn as one resonance structure with formal charges O⁺ and O⁻; the real bonds are equal, between single and double.',
    atoms: ['O', 'O', 'O'], bonds: [[0, 1, 2], [1, 2, 1]], charges: { 1: 1, 2: -1 } },
  { id: 'ethanol', name: 'Ethanol', formula: 'C₂H₆O', category: 'Organic', description: 'CH₃–CH₂–OH. The O–H group makes it miscible with water.',
    atoms: ['C', 'C', 'O', 'H', 'H', 'H', 'H', 'H', 'H'],
    bonds: [[0, 1, 1], [1, 2, 1], [0, 3, 1], [0, 4, 1], [0, 5, 1], [1, 6, 1], [1, 7, 1], [2, 8, 1]] },
  { id: 'glucose', name: 'Glucose', formula: 'C₆H₁₂O₆', category: 'Biomolecules', description: 'The six-membered ring form (glucopyranose). Ring puckering is only approximate here: the arranger does not model torsion angles.',
    atoms: ['C', 'C', 'C', 'C', 'C', 'C', 'O', 'O', 'O', 'O', 'O', 'O', 'H', 'H', 'H', 'H', 'H', 'H', 'H', 'H', 'H', 'H', 'H', 'H'],
    // C1–C6 = 0–5; O1–O4 = 6–9, ring O5 = 10, O6 = 11
    bonds: [[0, 1, 1], [1, 2, 1], [2, 3, 1], [3, 4, 1], [4, 10, 1], [10, 0, 1], [4, 5, 1],
      [0, 6, 1], [1, 7, 1], [2, 8, 1], [3, 9, 1], [5, 11, 1],
      [0, 12, 1], [1, 13, 1], [2, 14, 1], [3, 15, 1], [4, 16, 1], [5, 17, 1], [5, 18, 1],
      [6, 19, 1], [7, 20, 1], [8, 21, 1], [9, 22, 1], [11, 23, 1]] },
  { id: 'caffeine', name: 'Caffeine', formula: 'C₈H₁₀N₄O₂', category: 'Biomolecules', description: '1,3,7-trimethylxanthine: a flat purine ring system with two C=O groups and three methyl groups.',
    // N1 C2 N3 C4 C5 C6 N7 C8 N9 = 0–8; O2 O6 = 9, 10; methyl C = 11, 12, 13
    atoms: ['N', 'C', 'N', 'C', 'C', 'C', 'N', 'C', 'N', 'O', 'O', 'C', 'C', 'C', 'H', 'H', 'H', 'H', 'H', 'H', 'H', 'H', 'H', 'H'],
    bonds: [[0, 1, 1], [1, 2, 1], [2, 3, 1], [3, 4, 2], [4, 5, 1], [5, 0, 1], [4, 6, 1], [6, 7, 1], [7, 8, 2], [8, 3, 1],
      [1, 9, 2], [5, 10, 2], [0, 11, 1], [2, 12, 1], [6, 13, 1],
      [11, 14, 1], [11, 15, 1], [11, 16, 1], [12, 17, 1], [12, 18, 1], [12, 19, 1], [13, 20, 1], [13, 21, 1], [13, 22, 1], [7, 23, 1]] },
  { id: 'nacl', name: 'Sodium chloride (formula unit)', formula: 'NaCl', category: 'Ionic', description: 'One Na⁺ Cl⁻ ion pair held by electrostatic attraction (an ionic bond, drawn as a translucent link). Solid salt is a lattice — see the next entry.',
    atoms: ['Na', 'Cl'], bonds: [[0, 1, 'ionic']], charges: { 0: 1, 1: -1 } },
  { id: 'nacl-lattice', name: 'Sodium chloride (ionic lattice)', formula: 'NaCl', category: 'Ionic', description: 'Rock-salt lattice: every ion has six nearest neighbours of the opposite charge. There are no NaCl molecules in the solid.',
    generator: { kind: 'crystal', type: 'nacl', cells: 1 } },
  // ---- used by the chemistry demonstrations
  { id: 'cl2', name: 'Chlorine', formula: 'Cl₂', category: 'Elements', description: 'Diatomic halogen with a single bond.',
    atoms: ['Cl', 'Cl'], bonds: [[0, 1, 1]] },
  { id: 'hcl', name: 'Hydrogen chloride', formula: 'HCl', category: 'Inorganic', description: 'Polar single bond; dissolves in water as hydrochloric acid.',
    atoms: ['H', 'Cl'], bonds: [[0, 1, 1]] },
  { id: 'na', name: 'Sodium atom', formula: 'Na', category: 'Elements', description: 'A single neutral sodium atom (the metal is a lattice of these).',
    atoms: ['Na'], bonds: [] },
  { id: 'no', name: 'Nitric oxide', formula: 'NO', category: 'Inorganic', description: 'A stable radical: it has an odd number of electrons, so the valence check flags an unpaired electron. That is real, not an error.',
    atoms: ['N', 'O'], bonds: [[0, 1, 2]] },
  { id: 'c2h2', name: 'Acetylene', formula: 'C₂H₂', category: 'Organic', description: 'Linear molecule with a C≡C triple bond.',
    atoms: ['C', 'C', 'H', 'H'], bonds: [[0, 1, 3], [0, 2, 1], [1, 3, 1]] },
  { id: 'c2h4', name: 'Ethylene', formula: 'C₂H₄', category: 'Organic', description: 'Planar molecule with a C=C double bond and 120° angles.',
    atoms: ['C', 'C', 'H', 'H', 'H', 'H'], bonds: [[0, 1, 2], [0, 2, 1], [0, 3, 1], [1, 4, 1], [1, 5, 1]] },
  { id: 'benzene', name: 'Benzene', formula: 'C₆H₆', category: 'Organic', description: 'Flat aromatic ring, drawn as one Kekulé structure (alternating single and double bonds); the real C–C bonds are all equal.',
    atoms: ['C', 'C', 'C', 'C', 'C', 'C', 'H', 'H', 'H', 'H', 'H', 'H'],
    bonds: [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1], [0, 6, 1], [1, 7, 1], [2, 8, 1], [3, 9, 1], [4, 10, 1], [5, 11, 1]] },
  // ---- ions in solution (4.1: Interactive Demonstrations)
  { id: 'h3o', name: 'Hydronium ion', formula: 'H₃O⁺', category: 'Ions', description: 'What an acid gives in water: a proton (H⁺) attached to a water molecule. Trigonal pyramid, like ammonia.',
    atoms: ['O', 'H', 'H', 'H'], bonds: [[0, 1, 1], [0, 2, 1], [0, 3, 1]], charges: { 0: 1 } },
  { id: 'oh', name: 'Hydroxide ion', formula: 'OH⁻', category: 'Ions', description: 'What a base such as sodium hydroxide gives in water. It takes a proton from H₃O⁺ to make two water molecules.',
    atoms: ['O', 'H'], bonds: [[0, 1, 1]], charges: { 0: -1 } },
  { id: 'na-ion', name: 'Sodium ion', formula: 'Na⁺', category: 'Ions', description: 'A sodium atom that has lost its single outer electron. In water it is surrounded by water molecules (oxygen side inwards).',
    atoms: ['Na'], bonds: [], charges: { 0: 1 } },
  { id: 'cl-ion', name: 'Chloride ion', formula: 'Cl⁻', category: 'Ions', description: 'A chlorine atom that has gained one electron. In water it is surrounded by water molecules (hydrogen side inwards).',
    atoms: ['Cl'], bonds: [], charges: { 0: -1 } },
  { id: 'ag-ion', name: 'Silver ion', formula: 'Ag⁺', category: 'Ions', description: 'Silver ions meet chloride ions to form solid silver chloride, which hardly dissolves in water (a precipitate).',
    atoms: ['Ag'], bonds: [], charges: { 0: 1 } },
  { id: 'no3', name: 'Nitrate ion', formula: 'NO₃⁻', category: 'Ions', description: 'Flat and triangular (120°). Drawn as one resonance structure with formal charges; the three real N–O bonds are equal.',
    atoms: ['N', 'O', 'O', 'O'], bonds: [[0, 1, 2], [0, 2, 1], [0, 3, 1]], charges: { 0: 1, 2: -1, 3: -1 } },
];

export const MOLECULE_BY_ID = Object.fromEntries(MOLECULE_LIBRARY.map((m) => [m.id, m]));
