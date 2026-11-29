// Uniform spatial hash grid for broad-phase collision detection of atoms.
// Cell size adapts to the largest atom so neighbouring-cell queries are sufficient.

export class SpatialGrid {
  constructor(cellSize = 4) {
    this.cell = cellSize;
    this.cells = new Map();
    this.items = [];
  }

  key(ix, iy, iz) { return ((ix + 512) * 1024 + (iy + 512)) * 1024 + (iz + 512); }

  build(bodies) {
    this.cells.clear();
    this.items.length = 0;
    let maxR = 0.5;
    for (const b of bodies) if (b.kind === 'atom' && !b.dead && b.rA > maxR) maxR = b.rA;
    this.cell = Math.max(2, maxR * 2);
    const inv = 1 / this.cell;
    for (const b of bodies) {
      if (b.kind !== 'atom' || b.dead) continue;
      const ix = Math.floor(b.x * inv), iy = Math.floor(b.y * inv), iz = Math.floor(b.z * inv);
      b._cx = ix; b._cy = iy; b._cz = iz;
      const k = this.key(ix, iy, iz);
      let list = this.cells.get(k);
      if (!list) { list = []; this.cells.set(k, list); }
      list.push(b);
      this.items.push(b);
    }
  }

  /** Visit every unordered pair of atoms in the same or neighbouring cells exactly once. */
  forEachPair(fn) {
    for (const a of this.items) {
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const list = this.cells.get(this.key(a._cx + dx, a._cy + dy, a._cz + dz));
        if (!list) continue;
        for (const b of list) if (b.id > a.id) fn(a, b);
      }
    }
  }

  /** Visit atoms near a point. */
  forEachNear(x, y, z, fn) {
    const inv = 1 / this.cell;
    const ix = Math.floor(x * inv), iy = Math.floor(y * inv), iz = Math.floor(z * inv);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const list = this.cells.get(this.key(ix + dx, iy + dy, iz + dz));
      if (list) for (const b of list) fn(b);
    }
  }
}
