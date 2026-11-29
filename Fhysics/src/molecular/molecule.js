// Molecule data model: atoms, bonds, topology (angle constraints, exclusions), the automatic
// geometry arranger, educational valence checks and validated JSON import / export.
//
// Units: lengths in ångström (1 scene unit = 1 Å), masses in u. Velocities are in Å per
// simulated second — an illustrative time scale (real molecular motion is ~10¹² times faster).

import {
  massOf, symbolOf, zOf, covalentRadius, vdwRadius, bondLength, allowedValences, valenceElectrons, electronegativity,
  isNoble, isMetal, formulaOf, formulaASCII, molarMass,
} from './chem.js';

let nextAtomId = 1;
let nextMolId = 1;
export function resetIds() { nextAtomId = 1; nextMolId = 1; }
export function bumpIds(atomId, molId) { nextAtomId = Math.max(nextAtomId, atomId + 1); nextMolId = Math.max(nextMolId, molId + 1); }

export const MAX_ATOMS_PER_MOLECULE = 600;
export const BOND_TYPES = ['covalent', 'ionic', 'lattice'];

export function makeAtom(Z, x = 0, y = 0, z = 0, charge = 0) {
  return {
    id: nextAtomId++, Z, x, y, z, vx: 0, vy: 0, vz: 0, fx: 0, fy: 0, fz: 0,
    m: massOf(Z), charge, mol: null, kin: false, rv: vdwRadius(Z), excl: null,
  };
}

export function makeMolecule(name = 'Molecule') {
  return { id: nextMolId++, name, libId: null, atoms: [], bonds: [], angles: [], frozen: false, kind: 'molecule', launched: false, built: false, dirty: true };
}

export function addAtom(mol, atom) { atom.mol = mol; mol.atoms.push(atom); mol.dirty = true; return atom; }

export function findBond(mol, a, b) {
  return mol.bonds.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a)) || null;
}

export function addBond(mol, a, b, order = 1, type = 'covalent') {
  if (a === b || a.mol !== mol || b.mol !== mol) return null;
  const existing = findBond(mol, a, b);
  if (existing) { existing.order = order; existing.type = type; mol.dirty = true; return existing; }
  const bond = { a, b, order: type === 'covalent' ? Math.max(1, Math.min(3, order | 0)) : 1, type, r0: 1 };
  mol.bonds.push(bond);
  mol.dirty = true;
  return bond;
}

export function removeBond(mol, bond) {
  const i = mol.bonds.indexOf(bond);
  if (i >= 0) { mol.bonds.splice(i, 1); mol.dirty = true; }
}

export function neighbors(mol, atom) {
  const out = [];
  for (const b of mol.bonds) { if (b.a === atom) out.push(b.b); else if (b.b === atom) out.push(b.a); }
  return out;
}

/** Split a molecule into connected components (after deleting atoms or bonds). Returns arrays of atoms. */
export function components(mol) {
  const adj = new Map(mol.atoms.map((a) => [a, []]));
  for (const b of mol.bonds) { adj.get(b.a)?.push(b.b); adj.get(b.b)?.push(b.a); }
  const seen = new Set(), out = [];
  for (const a of mol.atoms) {
    if (seen.has(a)) continue;
    const comp = [], stack = [a];
    seen.add(a);
    while (stack.length) {
      const x = stack.pop();
      comp.push(x);
      for (const y of adj.get(x)) if (!seen.has(y)) { seen.add(y); stack.push(y); }
    }
    out.push(comp);
  }
  return out;
}

export function totalCharge(mol) { let q = 0; for (const a of mol.atoms) q += a.charge; return q; }
export function formula(mol) { return formulaOf(mol.atoms.map((a) => a.Z), totalCharge(mol)); }
export function formulaPlain(mol) { return formulaASCII(mol.atoms.map((a) => a.Z)); }
export function mass(mol) { return molarMass(mol.atoms.map((a) => a.Z)); }

export function centerOfMass(atoms) {
  let m = 0, x = 0, y = 0, z = 0;
  for (const a of atoms) { m += a.m; x += a.m * a.x; y += a.m * a.y; z += a.m * a.z; }
  return m > 0 ? [x / m, y / m, z / m] : [0, 0, 0];
}

export function comVelocity(atoms) {
  let m = 0, x = 0, y = 0, z = 0;
  for (const a of atoms) { m += a.m; x += a.m * a.vx; y += a.m * a.vy; z += a.m * a.vz; }
  return m > 0 ? [x / m, y / m, z / m] : [0, 0, 0];
}

/** Translational kinetic energy of the centre of mass (sim units). */
export function comKE(atoms) {
  let m = 0; for (const a of atoms) m += a.m;
  const v = comVelocity(atoms);
  return 0.5 * m * (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
}

export function boundingRadius(mol) {
  const c = centerOfMass(mol.atoms);
  let r = 0;
  for (const a of mol.atoms) r = Math.max(r, Math.hypot(a.x - c[0], a.y - c[1], a.z - c[2]) + a.rv * 0.6);
  return r;
}

// ---------------------------------------------------------------- VSEPR-based bond angles
function covalentOrderSum(mol, atom) {
  let s = 0;
  for (const b of mol.bonds) if (b.type === 'covalent' && (b.a === atom || b.b === atom)) s += b.order;
  return s;
}

function covalentNeighbors(mol, atom) {
  const out = [];
  for (const b of mol.bonds) {
    if (b.type !== 'covalent') continue;
    if (b.a === atom) out.push(b.b); else if (b.b === atom) out.push(b.a);
  }
  return out;
}

function hasDoubleBond(mol, atom) {
  return mol.bonds.some((b) => b.type === 'covalent' && b.order >= 2 && (b.a === atom || b.b === atom));
}

/**
 * Ideal bond angle (degrees) at `atom` from VSEPR: steric number = neighbours + lone pairs.
 * Lone pairs compress the angle (H₂O 104.5°, NH₃ 107°). N or O next to a multiple bond is treated
 * as conjugated (planar), as in amides and aromatic rings.
 */
export function idealAngle(mol, atom) {
  const nb = covalentNeighbors(mol, atom);
  const n = nb.length;
  if (n < 2) return null;
  const ve = valenceElectrons(atom.Z);
  let lp = ve == null ? 0 : Math.max(0, Math.floor((ve - atom.charge - covalentOrderSum(mol, atom)) / 2));
  if (lp > 0 && (atom.Z === 7 || atom.Z === 8) && !hasDoubleBond(mol, atom) && nb.some((x) => hasDoubleBond(mol, x))) lp -= 1; // conjugation
  const sn = n + lp;
  if (sn <= 2) return 180;
  if (sn === 3) return lp ? 117 : 120;
  if (sn === 4) return lp === 0 ? 109.47 : lp === 1 ? 107 : 104.5;
  return 90; // SN 5–6: 90° (pairs that are already wide are given 180° in buildTopology)
}

/** Rebuild bond rest lengths, 1–3 (angle) constraints and non-bonded exclusions. */
export function buildTopology(mol) {
  for (const b of mol.bonds) b.r0 = b.type === 'lattice' ? Math.hypot(b.a.x - b.b.x, b.a.y - b.b.y, b.a.z - b.b.z) : bondLength(b.a.Z, b.b.Z, b.order, b.type);
  mol.angles = [];
  for (const a of mol.atoms) a.excl = new Set();
  for (const b of mol.bonds) { b.a.excl.add(b.b.id); b.b.excl.add(b.a.id); }
  if (mol.kind !== 'crystal') {
    for (const c of mol.atoms) {
      const nb = covalentNeighbors(mol, c);
      if (nb.length < 2) continue;
      const theta = idealAngle(mol, c);
      for (let i = 0; i < nb.length; i++) {
        for (let j = i + 1; j < nb.length; j++) {
          const a = nb[i], d = nb[j];
          let th = theta;
          if (theta === 90) {
            // octahedral / bipyramidal: keep opposite pairs at 180°
            const ux = a.x - c.x, uy = a.y - c.y, uz = a.z - c.z, wx = d.x - c.x, wy = d.y - c.y, wz = d.z - c.z;
            const cos = (ux * wx + uy * wy + uz * wz) / (Math.hypot(ux, uy, uz) * Math.hypot(wx, wy, wz) || 1);
            if (cos < -0.7) th = 180;
          }
          const r1 = bondLength(c.Z, a.Z, findBond(mol, c, a).order), r2 = bondLength(c.Z, d.Z, findBond(mol, c, d).order);
          const d0 = Math.sqrt(Math.max(0.01, r1 * r1 + r2 * r2 - 2 * r1 * r2 * Math.cos((th * Math.PI) / 180)));
          mol.angles.push({ a, b: c, c: d, d0, theta: th });
          a.excl.add(d.id); d.excl.add(a.id);
        }
      }
    }
  }
  mol.dirty = false;
}

// ---------------------------------------------------------------- automatic geometry
function mulberry(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * Arrange a molecule into a sensible 3-D geometry: bond lengths from covalent radii, bond angles
 * from VSEPR, and non-bonded atoms pushed apart. Uses iterative relaxation (a simple force field),
 * so rings close and lone-pair angles come out right; torsions are not modelled.
 * With `fromScratch` the current coordinates are ignored (used for library entries).
 */
function arrangeOnce(mol, { fromScratch = false, seed = 12345, iterations = 0 } = {}) {
  const atoms = mol.atoms;
  const n = atoms.length;
  if (!n) return;
  const rnd = mulberry(seed + n * 7919);
  const keep = centerOfMass(atoms);
  if (fromScratch || atoms.every((a) => a.x === atoms[0].x && a.y === atoms[0].y && a.z === atoms[0].z)) {
    // breadth-first placement from the most connected atom
    const deg = new Map(atoms.map((a) => [a, neighbors(mol, a).length]));
    const placed = new Set();
    const comps = components(mol);
    let offset = 0;
    for (const comp of comps) {
      const root = comp.reduce((best, a) => (deg.get(a) > deg.get(best) ? a : best), comp[0]);
      root.x = offset; root.y = 0; root.z = 0;
      placed.add(root);
      const queue = [root];
      while (queue.length) {
        const p = queue.shift();
        const parent = neighbors(mol, p).find((x) => placed.has(x) && x !== p);
        for (const c of neighbors(mol, p)) {
          if (placed.has(c)) continue;
          let dx = rnd() * 2 - 1, dy = rnd() * 2 - 1, dz = rnd() * 2 - 1;
          if (parent) { const px = p.x - parent.x, py = p.y - parent.y, pz = p.z - parent.z, l = Math.hypot(px, py, pz) || 1; dx += (px / l) * 1.2; dy += (py / l) * 1.2; dz += (pz / l) * 1.2; }
          const l = Math.hypot(dx, dy, dz) || 1;
          const bond = findBond(mol, p, c);
          const r = bondLength(p.Z, c.Z, bond.order, bond.type);
          c.x = p.x + (dx / l) * r; c.y = p.y + (dy / l) * r; c.z = p.z + (dz / l) * r;
          placed.add(c);
          queue.push(c);
        }
      }
      offset += 4;
    }
  } else {
    for (const a of atoms) { a.x += (rnd() - 0.5) * 0.02; a.y += (rnd() - 0.5) * 0.02; a.z += (rnd() - 0.5) * 0.02; }
  }
  buildTopology(mol);
  const iters = iterations || (n > 12 ? 2400 : 1200);
  const dx = new Float64Array(n), dy = new Float64Array(n), dz = new Float64Array(n);
  const idx = new Map(atoms.map((a, i) => [a, i]));
  // sp² centres (3 neighbours at 120°) must be planar with their neighbours; linear centres straight
  const planar = [], linear = [];
  for (const c of atoms) {
    const nb = covalentNeighbors(mol, c);
    const th = idealAngle(mol, c);
    if (nb.length === 3 && th === 120) planar.push([c, nb]);
    else if (nb.length === 2 && th === 180) linear.push([c, nb]);
  }
  const quads = conjugatedQuads(mol);
  const spring = (a, b, target, w) => {
    const i = idx.get(a), j = idx.get(b);
    const ex = b.x - a.x, ey = b.y - a.y, ez = b.z - a.z;
    const d = Math.hypot(ex, ey, ez) || 1e-6;
    const k = (w * (d - target)) / d * 0.5;
    dx[i] += ex * k; dy[i] += ey * k; dz[i] += ez * k;
    dx[j] -= ex * k; dy[j] -= ey * k; dz[j] -= ez * k;
  };
  for (let it = 0; it < iters; it++) {
    dx.fill(0); dy.fill(0); dz.fill(0);
    for (const b of mol.bonds) spring(b.a, b.b, b.r0, 1);
    for (const g of mol.angles) spring(g.a, g.c, g.d0, 0.6);
    for (let i = 0; i < n; i++) {
      const a = atoms[i];
      for (let j = i + 1; j < n; j++) {
        const b = atoms[j];
        if (a.excl.has(b.id)) continue;
        const min = (a.Z === 1 || b.Z === 1 ? 0.62 : 0.78) * (vdwRadius(a.Z) + vdwRadius(b.Z));
        const ex = b.x - a.x, ey = b.y - a.y, ez = b.z - a.z;
        const d2 = ex * ex + ey * ey + ez * ez;
        if (d2 < min * min) spring(a, b, min, 0.35);
      }
    }
    // planarity (an "improper" term): pull each sp² centre into the plane of its three neighbours
    for (const [c, [a, b, d]] of planar) {
      const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = d.x - a.x, vy = d.y - a.y, vz = d.z - a.z;
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz);
      if (!(l > 1e-9)) continue;
      nx /= l; ny /= l; nz /= l;
      const h = (c.x - a.x) * nx + (c.y - a.y) * ny + (c.z - a.z) * nz;
      const ic = idx.get(c);
      dx[ic] -= nx * h * 0.75; dy[ic] -= ny * h * 0.75; dz[ic] -= nz * h * 0.75;
      for (const q of [a, b, d]) { const iq = idx.get(q); dx[iq] += nx * h * 0.25; dy[iq] += ny * h * 0.25; dz[iq] += nz * h * 0.25; }
    }
    // torsion across conjugated bonds: the substituents of an sp²–sp² bond lie in one plane
    for (const [a, b, c, d] of quads) {
      const h = quadOffset(a, b, c, d);
      if (!h) continue;
      const [nx, ny, nz, off] = h;
      const id = idx.get(d), ib = idx.get(b), ic = idx.get(c), ia = idx.get(a);
      const k = off * 0.3;
      dx[id] -= nx * k; dy[id] -= ny * k; dz[id] -= nz * k;
      for (const i of [ia, ib, ic]) { dx[i] += nx * k / 3; dy[i] += ny * k / 3; dz[i] += nz * k / 3; }
    }
    // gentle shaking early on lets tangled starting layouts escape
    const jitter = it < iters * 0.3 ? 0.03 * (1 - it / (iters * 0.3)) : 0;
    for (let i = 0; i < n; i++) {
      let sx = dx[i] * 0.5, sy = dy[i] * 0.5, sz = dz[i] * 0.5;
      const s = Math.hypot(sx, sy, sz);
      if (s > 0.25) { sx *= 0.25 / s; sy *= 0.25 / s; sz *= 0.25 / s; }
      const a = atoms[i];
      a.x += sx + (jitter ? (rnd() - 0.5) * jitter : 0);
      a.y += sy + (jitter ? (rnd() - 0.5) * jitter : 0);
      a.z += sz + (jitter ? (rnd() - 0.5) * jitter : 0);
    }
  }
  // linear centres (CO₂, C≡C–H): the 1–3 spring is nearly flat close to 180°, so straighten exactly
  const branch = (start, block) => {
    // atoms reachable from `start` without passing through `block`
    const seen = new Set([block, start]), stack = [start], out = [start];
    while (stack.length) {
      const x = stack.pop();
      for (const y of neighbors(mol, x)) if (!seen.has(y)) { seen.add(y); stack.push(y); out.push(y); }
    }
    return out;
  };
  for (let pass = 0; pass < 3; pass++) {
    for (const [c, [a, d]] of linear) {
      const sideA = branch(a, c);
      if (sideA.includes(d)) continue; // the centre is in a ring: leave it to the springs
      const sideD = branch(d, c);
      let ux = a.x - d.x, uy = a.y - d.y, uz = a.z - d.z;
      const l = Math.hypot(ux, uy, uz) || 1;
      ux /= l; uy /= l; uz /= l;
      const ra = Math.hypot(a.x - c.x, a.y - c.y, a.z - c.z), rd = Math.hypot(d.x - c.x, d.y - c.y, d.z - c.z);
      const move = (side, from, to) => { const sx = to[0] - from.x, sy = to[1] - from.y, sz = to[2] - from.z; for (const x of side) { x.x += sx; x.y += sy; x.z += sz; } };
      move(sideA, a, [c.x + ux * ra, c.y + uy * ra, c.z + uz * ra]);
      move(sideD, d, [c.x - ux * rd, c.y - uy * rd, c.z - uz * rd]);
    }
  }
  // restore the previous centre (or the origin for library builds)
  const c = centerOfMass(atoms);
  const tx = fromScratch ? 0 : keep[0], ty = fromScratch ? 0 : keep[1], tz = fromScratch ? 0 : keep[2];
  for (const a of atoms) {
    a.x += tx - c[0]; a.y += ty - c[1]; a.z += tz - c[2];
    if (!isFinite(a.x) || !isFinite(a.y) || !isFinite(a.z)) { a.x = tx; a.y = ty; a.z = tz; }
  }
  mol.dirty = true;
}

/** sp²-like centres: three neighbours at 120°, or two neighbours plus one lone pair (117°). */
function isSp2(mol, c) {
  const n = covalentNeighbors(mol, c).length, th = idealAngle(mol, c);
  return (n === 3 && th === 120) || (n === 2 && (th === 117 || th === 120));
}

/** [a, b, c, d] for every bond b–c between sp² centres, a ≠ c bonded to b, d ≠ b bonded to c. */
function conjugatedQuads(mol) {
  const out = [];
  for (const bond of mol.bonds) {
    if (bond.type !== 'covalent') continue;
    const b = bond.a, c = bond.b;
    if (!isSp2(mol, b) || !isSp2(mol, c)) continue;
    for (const a of covalentNeighbors(mol, b)) {
      if (a === c) continue;
      for (const d of covalentNeighbors(mol, c)) if (d !== b && d !== a) out.push([a, b, c, d]);
    }
  }
  return out;
}

/** Signed distance of d from the plane (a, b, c) with the plane normal, or null if degenerate. */
function quadOffset(a, b, c, d) {
  const ux = a.x - b.x, uy = a.y - b.y, uz = a.z - b.z, vx = c.x - b.x, vy = c.y - b.y, vz = c.z - b.z;
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz);
  if (!(l > 1e-9)) return null;
  nx /= l; ny /= l; nz /= l;
  return [nx, ny, nz, (d.x - b.x) * nx + (d.y - b.y) * ny + (d.z - b.z) * nz];
}

/** How far a geometry is from its targets (bond lengths, angles, sp² planarity, conjugation, clashes). */
export function strain(mol) {
  let e = 0;
  for (const q of conjugatedQuads(mol)) { const h = quadOffset(...q); if (h) e += h[3] * h[3]; }
  for (const b of mol.bonds) { const d = distance(b.a, b.b) - b.r0; e += d * d; }
  for (const g of mol.angles) { const d = distance(g.a, g.c) - g.d0; e += d * d; }
  for (const c of mol.atoms) {
    const nb = covalentNeighbors(mol, c);
    if (nb.length !== 3 || idealAngle(mol, c) !== 120) continue;
    const [a, b, d] = nb;
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = d.x - a.x, vy = d.y - a.y, vz = d.z - a.z;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    const h = ((c.x - a.x) * nx + (c.y - a.y) * ny + (c.z - a.z) * nz) / l;
    e += h * h;
  }
  const atoms = mol.atoms;
  for (let i = 0; i < atoms.length; i++) for (let j = i + 1; j < atoms.length; j++) {
    const a = atoms[i], b = atoms[j];
    if (a.excl && a.excl.has(b.id)) continue;
    const min = 0.55 * (vdwRadius(a.Z) + vdwRadius(b.Z));
    const d = distance(a, b);
    if (d < min) e += (min - d) * (min - d);
  }
  return e;
}

/**
 * Arrange a molecule into a sensible 3-D geometry (see arrangeOnce). Molecules with rings are
 * relaxed from several starting layouts and the least strained result is kept, because a ring
 * can get stuck twisted when it closes from an unlucky start.
 */
export function arrange(mol, opts = {}) {
  const comps = components(mol).length;
  const rings = mol.bonds.length - mol.atoms.length + comps;
  if (rings <= 0 || mol.atoms.length > 150) { arrangeOnce(mol, opts); return; }
  const keepCom = centerOfMass(mol.atoms);
  const start = mol.atoms.map((a) => [a.x, a.y, a.z]);
  let best = null, bestE = Infinity;
  const tries = mol.atoms.length > 40 ? 3 : 6;
  for (let k = 0; k < tries; k++) {
    mol.atoms.forEach((a, i) => { a.x = start[i][0]; a.y = start[i][1]; a.z = start[i][2]; });
    arrangeOnce(mol, { ...opts, seed: (opts.seed ?? 12345) + k * 7919, fromScratch: opts.fromScratch || k > 0 });
    const e = strain(mol);
    if (e < bestE) { bestE = e; best = mol.atoms.map((a) => [a.x, a.y, a.z]); }
    if (e < 0.02) break;
  }
  mol.atoms.forEach((a, i) => { a.x = best[i][0]; a.y = best[i][1]; a.z = best[i][2]; });
  if (!opts.fromScratch) {
    const c = centerOfMass(mol.atoms);
    for (const a of mol.atoms) { a.x += keepCom[0] - c[0]; a.y += keepCom[1] - c[1]; a.z += keepCom[2] - c[2]; }
  }
  mol.dirty = true;
}

/** Build a molecule from a library-style definition (symbols + connectivity). */
export function moleculeFromDef(def, { arrangeIt = true } = {}) {
  const mol = makeMolecule(def.name || 'Molecule');
  mol.libId = def.id || null;
  const atoms = def.atoms.map((s, i) => {
    const Z = typeof s === 'number' ? s : zOf(s);
    const q = def.charges && def.charges[i] ? def.charges[i] : 0;
    return addAtom(mol, makeAtom(Z || 1, 0, 0, 0, q));
  });
  for (const [i, j, order] of def.bonds || []) {
    if (!atoms[i] || !atoms[j]) continue;
    if (order === 'ionic') addBond(mol, atoms[i], atoms[j], 1, 'ionic');
    else addBond(mol, atoms[i], atoms[j], order, 'covalent');
  }
  if (arrangeIt) arrange(mol, { fromScratch: true, seed: hashString(def.id || def.name || 'm') });
  else buildTopology(mol);
  return mol;
}

export function hashString(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

/** Rotate atoms (positions and velocities) by `angle` radians about a unit `axis` through `center`. */
export function rotateAtoms(atoms, axis, angle, center = centerOfMass(atoms)) {
  const [ux, uy, uz] = axis;
  const c = Math.cos(angle), s = Math.sin(angle), C = 1 - c;
  const m = [
    c + ux * ux * C, ux * uy * C - uz * s, ux * uz * C + uy * s,
    uy * ux * C + uz * s, c + uy * uy * C, uy * uz * C - ux * s,
    uz * ux * C - uy * s, uz * uy * C + ux * s, c + uz * uz * C,
  ];
  for (const a of atoms) {
    const x = a.x - center[0], y = a.y - center[1], z = a.z - center[2];
    a.x = center[0] + m[0] * x + m[1] * y + m[2] * z;
    a.y = center[1] + m[3] * x + m[4] * y + m[5] * z;
    a.z = center[2] + m[6] * x + m[7] * y + m[8] * z;
    const vx = a.vx, vy = a.vy, vz = a.vz;
    a.vx = m[0] * vx + m[1] * vy + m[2] * vz; a.vy = m[3] * vx + m[4] * vy + m[5] * vz; a.vz = m[6] * vx + m[7] * vy + m[8] * vz;
  }
}

export function randomRotation(atoms, rnd = Math.random) {
  const z = rnd() * 2 - 1, t = rnd() * Math.PI * 2, r = Math.sqrt(1 - z * z);
  rotateAtoms(atoms, [r * Math.cos(t), r * Math.sin(t), z], rnd() * Math.PI * 2);
}

// ---------------------------------------------------------------- measurements
export function distance(a, b) { return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); }
export function angleDeg(a, center, c) {
  const ux = a.x - center.x, uy = a.y - center.y, uz = a.z - center.z, wx = c.x - center.x, wy = c.y - center.y, wz = c.z - center.z;
  const d = Math.hypot(ux, uy, uz) * Math.hypot(wx, wy, wz);
  if (!(d > 0)) return 0;
  return (Math.acos(Math.max(-1, Math.min(1, (ux * wx + uy * wy + uz * wz) / d))) * 180) / Math.PI;
}

// ---------------------------------------------------------------- educational checks
/**
 * Valence and plausibility checks. These are teaching aids: passing them does NOT mean a structure
 * is stable or exists — only that nothing obviously breaks the usual bonding rules.
 */
export function checkMolecule(mol) {
  const out = [];
  const seenVariable = new Set();
  for (const a of mol.atoms) {
    const s = covalentOrderSum(mol, a);
    const sym = symbolOf(a.Z);
    const label = `${sym}${a.charge ? (a.charge > 0 ? '⁺' : '⁻') : ''}`;
    if (isNoble(a.Z) && s > 0 && !(allowedValences(a.Z) || []).includes(s)) {
      out.push({ level: 'warn', atom: a.id, text: `${sym} is a noble gas and normally forms no bonds.` });
      continue;
    }
    const allowed = allowedValences(a.Z, a.charge);
    if (allowed == null) {
      if (!seenVariable.has(a.Z)) { seenVariable.add(a.Z); out.push({ level: 'info', text: `${sym} has variable bonding (d-block); its valence is not checked.` }); }
      continue;
    }
    if (!allowed.length) { out.push({ level: 'warn', atom: a.id, text: `A charge of ${a.charge} on ${sym} is unrealistic.` }); continue; }
    const max = Math.max(...allowed);
    if (s > max) out.push({ level: 'warn', atom: a.id, text: `${label} has a bond-order sum of ${s}; its usual maximum is ${max}. This structure is not realistic.` });
    else if (!allowed.includes(s) && mol.atoms.length > 1) {
      const next = allowed.find((v) => v > s) ?? max;
      out.push({ level: 'info', atom: a.id, text: `${label} has ${s} bond${s === 1 ? '' : 's'} (usually ${allowed.join(' or ')}): ${next - s} unfilled valence — a radical or an incomplete structure, which would be highly reactive.` });
    }
  }
  for (const b of mol.bonds) {
    const s1 = symbolOf(b.a.Z), s2 = symbolOf(b.b.Z);
    if (b.type === 'covalent' && b.order > 1 && (b.a.Z === 1 || b.b.Z === 1)) out.push({ level: 'warn', text: `Hydrogen cannot form a ${b.order === 2 ? 'double' : 'triple'} bond (${s1}–${s2}).` });
    const e1 = electronegativity(b.a.Z), e2 = electronegativity(b.b.Z);
    if (e1 != null && e2 != null) {
      const dEN = Math.abs(e1 - e2);
      if (b.type === 'ionic' && dEN < 1.5) out.push({ level: 'info', text: `${s1}–${s2} is drawn as ionic, but ΔEN = ${dEN.toFixed(2)} is small: these atoms would share electrons (covalent bond) instead.` });
      if (b.type === 'covalent' && dEN > 1.8 && (isMetal(b.a.Z) || isMetal(b.b.Z))) out.push({ level: 'info', text: `${s1}–${s2}: ΔEN = ${dEN.toFixed(2)} — this bond would be mostly ionic (electron transfer), not a shared pair.` });
    }
    const d = distance(b.a, b.b);
    if (b.type !== 'lattice' && b.r0 > 0 && d > 2.2 * b.r0) out.push({ level: 'warn', text: `The ${s1}–${s2} bond is stretched to ${d.toFixed(2)} Å (${(d / b.r0).toFixed(1)}× its rest length).` });
  }
  // overlapping non-bonded atoms
  const atoms = mol.atoms;
  if (atoms.length <= 200) {
    for (let i = 0; i < atoms.length; i++) {
      for (let j = i + 1; j < atoms.length; j++) {
        const a = atoms[i], c = atoms[j];
        if (findBond(mol, a, c)) continue;
        if (distance(a, c) < 0.55 * (covalentRadius(a.Z) + covalentRadius(c.Z))) {
          out.push({ level: 'warn', text: `Two unbonded atoms (${symbolOf(a.Z)} and ${symbolOf(c.Z)}) overlap — try Auto-arrange.` });
          i = atoms.length; break;
        }
      }
    }
  }
  const q = totalCharge(mol);
  if (q) out.push({ level: 'info', text: `Net charge ${q > 0 ? '+' : ''}${q}: this is an ion.` });
  let electrons = -q; for (const a of atoms) electrons += a.Z;
  if (electrons % 2 === 1 && atoms.length > 1) out.push({ level: 'info', text: 'Odd number of electrons: the species is a radical (like NO or a lone H atom).' });
  return out;
}

// ---------------------------------------------------------------- JSON import / export
export const MOLECULE_FORMAT = 'nucleus-engine-molecules';
export const MOLECULE_FORMAT_VERSION = 1;
const num = (v, lo, hi, def = 0) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);
const r4 = (v) => Math.round(v * 1e4) / 1e4;

export function moleculeToJSON(mol, { velocities = false } = {}) {
  const index = new Map(mol.atoms.map((a, i) => [a, i]));
  const o = {
    name: mol.name,
    atoms: mol.atoms.map((a) => {
      const r = { el: symbolOf(a.Z), x: r4(a.x), y: r4(a.y), z: r4(a.z) };
      if (a.charge) r.q = a.charge;
      if (velocities && (a.vx || a.vy || a.vz)) r.v = [r4(a.vx), r4(a.vy), r4(a.vz)];
      return r;
    }),
    bonds: mol.bonds.map((b) => [index.get(b.a), index.get(b.b), b.type === 'covalent' ? b.order : b.type]),
  };
  if (mol.libId) o.libId = mol.libId;
  if (mol.frozen) o.frozen = true;
  if (mol.kind !== 'molecule') o.kind = mol.kind;
  return o;
}

/**
 * Validate one molecule record (from a file, share link, recovery store or clipboard). Throws an
 * Error with a readable message for anything malformed; clamps numbers to safe ranges.
 */
export function moleculeFromJSON(o, { limit = MAX_ATOMS_PER_MOLECULE, range = 200 } = {}) {
  if (!o || typeof o !== 'object' || !Array.isArray(o.atoms)) throw new Error('A molecule entry has no atom list.');
  if (!o.atoms.length) throw new Error('A molecule has no atoms.');
  if (o.atoms.length > limit) throw new Error(`A molecule has ${o.atoms.length} atoms (limit ${limit}).`);
  const mol = makeMolecule(typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 60) : 'Imported molecule');
  if (typeof o.libId === 'string') mol.libId = o.libId.slice(0, 40);
  if (o.kind === 'crystal' || o.kind === 'lj') mol.kind = o.kind;
  mol.frozen = o.frozen === true;
  const atoms = o.atoms.map((r, i) => {
    if (!r || typeof r !== 'object') throw new Error(`Atom ${i + 1} is not an object.`);
    const Z = typeof r.el === 'string' ? zOf(r.el) : Number.isInteger(r.Z) && r.Z >= 1 && r.Z <= 118 ? r.Z : null;
    if (!Z) throw new Error(`Atom ${i + 1} has an unknown element (${String(r.el ?? r.Z).slice(0, 8)}).`);
    const q = Number.isInteger(r.q) ? Math.max(-3, Math.min(3, r.q)) : 0;
    const a = makeAtom(Z, num(r.x, -range, range), num(r.y, -range, range), num(r.z, -range, range), q);
    if (Array.isArray(r.v) && r.v.length === 3) { a.vx = num(r.v[0], -500, 500); a.vy = num(r.v[1], -500, 500); a.vz = num(r.v[2], -500, 500); }
    return addAtom(mol, a);
  });
  for (const b of Array.isArray(o.bonds) ? o.bonds.slice(0, limit * 6) : []) {
    if (!Array.isArray(b) || b.length < 2) continue;
    const [i, j, order = 1] = b;
    if (!Number.isInteger(i) || !Number.isInteger(j) || i === j || !atoms[i] || !atoms[j]) continue;
    if (findBond(mol, atoms[i], atoms[j])) continue;
    if (order === 'ionic' || order === 'lattice') addBond(mol, atoms[i], atoms[j], 1, order);
    else if ([1, 2, 3].includes(order)) addBond(mol, atoms[i], atoms[j], order, 'covalent');
  }
  buildTopology(mol);
  return mol;
}

export function moleculesFile(mols) {
  return { format: MOLECULE_FORMAT, version: MOLECULE_FORMAT_VERSION, app: 'Nucleus Engine 4.0.0', savedAt: new Date().toISOString(), molecules: mols.map((m) => moleculeToJSON(m)) };
}

/** Parse a molecule file (or a bare molecule object). Returns { molecules, skipped }. */
export function parseMoleculesText(text, { maxMolecules = 200, maxAtoms = 2000 } = {}) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('The file is not valid JSON.'); }
  let list;
  if (data && data.format === MOLECULE_FORMAT) {
    if (typeof data.version !== 'number' || data.version > MOLECULE_FORMAT_VERSION) throw new Error(`Unsupported molecule file version (${data.version}).`);
    list = Array.isArray(data.molecules) ? data.molecules : [];
  } else if (data && Array.isArray(data.atoms)) list = [data];
  else throw new Error('This is not a molecule file (expected format "nucleus-engine-molecules").');
  const molecules = [];
  let skipped = 0, atoms = 0;
  for (const o of list.slice(0, maxMolecules)) {
    try {
      const m = moleculeFromJSON(o);
      if (atoms + m.atoms.length > maxAtoms) { skipped++; continue; }
      atoms += m.atoms.length;
      molecules.push(m);
    } catch { skipped++; }
  }
  skipped += Math.max(0, list.length - maxMolecules);
  if (!molecules.length) throw new Error('No valid molecules were found in the file.');
  return { molecules, skipped };
}

export { formulaOf, molarMass };
