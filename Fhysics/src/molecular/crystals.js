// Crystal structure generator. Lattice constants are rounded room-temperature literature values (Å).
// Lines between nearest neighbours are drawn as "lattice" links: in metals and salts they show the
// geometry (coordination), not covalent bonds; in diamond and graphite they are the covalent bonds.

import { makeMolecule, makeAtom, addAtom, buildTopology } from './molecule.js';
import { zOf } from './chem.js';

export const CRYSTALS = {
  sc: {
    name: 'Simple cubic', elements: { Po: 3.359 }, defaultEl: 'Po', coordination: 6,
    basis: [[0, 0, 0]], nnFactor: 1,
    about: 'One atom at each cube corner. Rare in nature: polonium is the only element that crystallises this way.',
  },
  bcc: {
    name: 'Body-centred cubic', elements: { Fe: 2.8665, Cr: 2.910, W: 3.165, Na: 4.291, K: 5.328 }, defaultEl: 'Fe', coordination: 8,
    basis: [[0, 0, 0], [0.5, 0.5, 0.5]], nnFactor: Math.sqrt(3) / 2,
    about: 'Corners plus one atom in the centre of each cube: 8 nearest neighbours. Iron (at room temperature), chromium, tungsten and the alkali metals.',
  },
  fcc: {
    name: 'Face-centred cubic', elements: { Cu: 3.615, Al: 4.050, Ag: 4.086, Au: 4.078, Ni: 3.524 }, defaultEl: 'Cu', coordination: 12,
    basis: [[0, 0, 0], [0.5, 0.5, 0], [0.5, 0, 0.5], [0, 0.5, 0.5]], nnFactor: Math.SQRT1_2,
    about: 'Corners plus the centre of every face: 12 nearest neighbours, the densest way to pack equal spheres (74%). Copper, aluminium, silver, gold, nickel.',
  },
  nacl: {
    name: 'Sodium chloride (rock salt)', elements: { NaCl: 5.640 }, defaultEl: 'NaCl', coordination: 6,
    basis: [[0, 0, 0, 'Na'], [0.5, 0.5, 0, 'Na'], [0.5, 0, 0.5, 'Na'], [0, 0.5, 0.5, 'Na'], [0.5, 0, 0, 'Cl'], [0, 0.5, 0, 'Cl'], [0, 0, 0.5, 'Cl'], [0.5, 0.5, 0.5, 'Cl']],
    nnFactor: 0.5,
    about: 'Two interpenetrating face-centred cubic lattices of Na⁺ and Cl⁻. Every ion is surrounded by 6 ions of the opposite charge; there are no separate NaCl molecules.',
  },
  diamond: {
    name: 'Diamond', elements: { C: 3.567 }, defaultEl: 'C', coordination: 4,
    basis: [[0, 0, 0], [0.5, 0.5, 0], [0.5, 0, 0.5], [0, 0.5, 0.5], [0.25, 0.25, 0.25], [0.75, 0.75, 0.25], [0.75, 0.25, 0.75], [0.25, 0.75, 0.75]],
    nnFactor: Math.sqrt(3) / 4,
    about: 'Every carbon is covalently bonded to 4 others in a tetrahedron (C–C 1.54 Å). The 3-D network of strong bonds makes diamond the hardest natural material.',
  },
  graphite: {
    name: 'Graphite', elements: { C: 2.464 }, defaultEl: 'C', coordination: 3, layerSpacing: 3.355,
    about: 'Flat hexagonal sheets (graphene) with 3 bonds per carbon (C–C 1.42 Å). The sheets are held together only by weak van der Waals forces, 3.35 Å apart — so they slide, which is why graphite is soft.',
  },
};

export const CRYSTAL_IDS = Object.keys(CRYSTALS);

/**
 * Build a crystal as one frozen molecule. `cells` = unit cells along each edge (1–5).
 * Returns the molecule; atoms are centred on the origin.
 */
export function buildCrystal(type, { cells = 2, element = null, maxAtoms = 2000 } = {}) {
  const def = CRYSTALS[type];
  if (!def) throw new Error(`Unknown crystal type ${type}`);
  const n = Math.max(1, Math.min(5, Math.round(cells)));
  const el = element && def.elements[element] ? element : def.defaultEl;
  const a = def.elements[el];
  const mol = makeMolecule(`${def.name}${type === 'nacl' || type === 'diamond' || type === 'graphite' ? '' : ` (${el})`}`);
  mol.kind = 'crystal';
  mol.frozen = true;
  mol.crystal = { type, cells: n, element: el, a };
  const pts = [];
  if (type === 'graphite') {
    // hexagonal layers, AB stacking; n×n cells in plane, min(n+1, 4) layers
    const layers = Math.min(n + 1, 4);
    const c = def.layerSpacing;
    const a1 = [a, 0], a2 = [a / 2, (a * Math.sqrt(3)) / 2];
    const basisA = [[0, 0], [a / 2, a / (2 * Math.sqrt(3))]];
    for (let l = 0; l < layers; l++) {
      const shift = l % 2 ? [a / 2, a / (2 * Math.sqrt(3))] : [0, 0];
      for (let i = -1; i <= n + 1; i++) for (let j = -1; j <= n + 1; j++) {
        for (const b of basisA) {
          const x = i * a1[0] + j * a2[0] + b[0] + shift[0];
          const z = i * a1[1] + j * a2[1] + b[1] + shift[1];
          if (x < -0.01 || z < -0.01 || x > n * a * 1.25 + 0.01 || z > n * a * 1.1 + 0.01) continue;
          pts.push([x, l * c, z, 'C']);
        }
      }
    }
  } else {
    const L = n * a + 1e-6;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) for (let k = 0; k <= n; k++) {
      for (const b of def.basis) {
        const x = (i + b[0]) * a, y = (j + b[1]) * a, z = (k + b[2]) * a;
        if (x > L || y > L || z > L) continue;
        pts.push([x, y, z, b[3] || el]);
      }
    }
  }
  // de-duplicate and centre
  const seen = new Set();
  const uniq = [];
  for (const p of pts) {
    const key = `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)},${Math.round(p[2] * 100)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    uniq.push(p);
  }
  if (uniq.length > maxAtoms) uniq.length = maxAtoms;
  let cx = 0, cy = 0, cz = 0;
  for (const p of uniq) { cx += p[0]; cy += p[1]; cz += p[2]; }
  cx /= uniq.length; cy /= uniq.length; cz /= uniq.length;
  const atoms = uniq.map(([x, y, z, s]) => {
    const Z = zOf(s);
    const q = type === 'nacl' ? (s === 'Na' ? 1 : -1) : 0;
    return addAtom(mol, makeAtom(Z, x - cx, y - cy, z - cz, q));
  });
  // nearest-neighbour links
  const nn = type === 'graphite' ? a / Math.sqrt(3) : a * def.nnFactor;
  const lim = nn * 1.06, lim2 = lim * lim;
  // diamond and graphite links are real covalent bonds (drawn as sticks); elsewhere they are geometry guides
  const linkType = type === 'diamond' || type === 'graphite' ? 'covalent' : 'lattice';
  for (let i = 0; i < atoms.length; i++) {
    const p = atoms[i];
    for (let j = i + 1; j < atoms.length; j++) {
      const q = atoms[j];
      const dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z;
      if (Math.abs(dx) > lim || Math.abs(dy) > lim || Math.abs(dz) > lim) continue;
      if (dx * dx + dy * dy + dz * dz <= lim2) mol.bonds.push({ a: p, b: q, order: 1, type: linkType, r0: Math.sqrt(dx * dx + dy * dy + dz * dz) });
    }
  }
  buildTopology(mol);
  mol.crystal.nn = nn;
  mol.crystal.maxCoordination = crystalCoordination(mol);
  return mol;
}

/** Highest neighbour count in the structure (= the bulk coordination number for interior atoms). */
export function crystalCoordination(mol) {
  const count = new Map();
  for (const b of mol.bonds) { count.set(b.a, (count.get(b.a) || 0) + 1); count.set(b.b, (count.get(b.b) || 0) + 1); }
  let max = 0;
  for (const v of count.values()) max = Math.max(max, v);
  return max;
}

export function coordinationOf(mol, atom) {
  let c = 0;
  for (const b of mol.bonds) if (b.a === atom || b.b === atom) c++;
  return c;
}
