// Quantum visualisation: electron configurations and orbital shapes.
async (T, n) => {
  const O = await import('/src/render/orbitals.js');
  // ---- configurations (ground states of neutral atoms, NIST)
  T.eq('H: 1s¹', O.configString(1, 1), '1s¹');
  T.eq('Ne: 1s² 2s² 2p⁶', O.configString(10, 10), '[He] 2s² 2p⁶');
  T.eq('Fe: [Ar] 3d⁶ 4s²', O.configString(26, 26), '[Ar] 3d⁶ 4s²');
  T.eq('Cr exception: [Ar] 3d⁵ 4s¹', O.configString(24, 24), '[Ar] 3d⁵ 4s¹');
  T.eq('Cu exception: [Ar] 3d¹⁰ 4s¹', O.configString(29, 29), '[Ar] 3d¹⁰ 4s¹');
  T.eq('Pd exception: [Kr] 4d¹⁰', O.configString(46, 46), '[Kr] 4d¹⁰');
  T.eq('Au exception: [Xe] 4f¹⁴ 5d¹⁰ 6s¹', O.configString(79, 79), '[Xe] 4f¹⁴ 5d¹⁰ 6s¹');
  T.eq('U exception: [Rn] 5f³ 6d¹ 7s²', O.configString(92, 92), '[Rn] 5f³ 6d¹ 7s²');
  T.eq('Og: closed 7p shell', O.configString(118, 118), '[Rn] 5f¹⁴ 6d¹⁰ 7s² 7p⁶');
  let sumsOk = true;
  for (let Z = 1; Z <= 118; Z++) {
    const orbs = O.orbitalsOf(Z, Z);
    const e = orbs.reduce((s, o) => s + o.occ, 0);
    if (e !== Z || orbs.some((o) => o.occ < 1 || o.occ > 2)) { sumsOk = false; break; }
  }
  T.ok('every element: orbitals hold exactly Z electrons, ≤ 2 each (Pauli)', sumsOk);
  const c = O.orbitalsOf(7, 7).filter((o) => o.label === '2p');
  T.eq("N 2p³: Hund's rule puts one electron in each p orbital", c.map((o) => o.occ), [1, 1, 1]);

  // ---- orbital shapes from samples
  const sample = (nq, l, m, N = 6000) => { const pts = []; const t = [0, 0, 0]; for (let i = 0; i < N; i++) { O.sampleOrbital(nq, l, m, Math.random, t); pts.push([...t]); } return pts; };
  const mean = (pts, f) => pts.reduce((s, p) => s + f(p), 0) / pts.length;
  const s1 = sample(1, 0, 0);
  const sx = mean(s1, (p) => p[0] * p[0]), sy = mean(s1, (p) => p[1] * p[1]), sz = mean(s1, (p) => p[2] * p[2]);
  T.ok('1s is spherical (⟨x²⟩ ≈ ⟨y²⟩ ≈ ⟨z²⟩)', Math.abs(sx - sz) / sz < 0.1 && Math.abs(sy - sz) / sz < 0.1, [sx, sy, sz].map((v) => v.toFixed(3)));
  T.near('1s mean radius = 1 (normalised)', mean(s1, (p) => Math.hypot(...p)), 1, 0.05);
  const pz = sample(2, 1, 2);
  const ang = (pts, f) => mean(pts, (p) => { const r = Math.hypot(...p) || 1; return f(p[0] / r, p[1] / r, p[2] / r); });
  T.near('2p_z: ⟨cos²θ⟩ = 3/5 (lobes along z)', ang(pz, (x, y, z) => z * z), 0.6, 0.02);
  const dxy = sample(3, 2, 0);
  T.near('3d_xy: ⟨x²y²⟩ = 1/7 (four lobes between the axes)', ang(dxy, (x, y) => x * x * y * y) / (1 / 7), 1, 0.06);
  T.ok('3d_xy: nodal planes x = 0 and y = 0 are nearly empty', ang(dxy, (x, y) => (Math.abs(x) < 0.05 || Math.abs(y) < 0.05 ? 1 : 0)) < 0.012);
  // 2s: ⟨r⟩ = 6 a₀, radial node at r = 2 a₀ (normalised 1/3), main maximum at r ≈ 5.24 a₀ (normalised 0.873)
  const r2s = sample(2, 0, 0, 10000).map((p) => Math.hypot(...p));
  const nearNode = r2s.filter((r) => Math.abs(r - 1 / 3) < 0.03).length;
  const nearPeak = r2s.filter((r) => Math.abs(r - 0.873) < 0.03).length;
  T.ok('2s has a radial node at r = 2 a₀', nearNode < nearPeak * 0.1, `${nearNode} samples at the node vs ${nearPeak} at the maximum`);
  // f_z³ ∝ z(5z² − 3): weighted ⟨z²⟩ = (25/9 − 30/7 + 9/5) / (25/7 − 6 + 3) = 0.5111
  const f0 = sample(4, 3, 3);
  T.near('4f_z³: ⟨cos²θ⟩ = 0.511 (axial f orbital)', ang(f0, (x, y, z) => z * z), 0.5111, 0.02);

  // ---- rendering in quantum mode
  n.loadPreset('empty');
  n.setBuilder({ Z: 26, N: 30, e: 26, motion: 'rest' });
  n.spawnCustom(1);
  n.set('quantumMode', true);
  const b = n.selectedBody();
  T.ok('quantum cloud generated for the selected atom', await T.until(() => b.visual && b.visual.quantum && b.visual.qCloud.length / 3 >= n.renderer.preset.qSelected * 0.99));
  n.set('orbitalFilter', '3d');
  await T.until(() => b.visual.qFilter === '3d');
  T.ok('subshell filter: every cloud point belongs to 3d, with the full point budget',
    b.visual.orbs.every((o) => o.label === '3d') && b.visual.orbs.length === 5 && b.visual.qCloud.length / 3 === n.renderer.preset.qSelected);
  n.set('orbitalFilter', '3d:2');
  await T.until(() => b.visual.qFilter === '3d:2');
  const q = b.visual.qCloud;
  let c2 = 0;
  for (let i = 0; i < q.length; i += 3) { const r2 = q[i] ** 2 + q[i + 1] ** 2 + q[i + 2] ** 2 || 1; c2 += q[i + 2] ** 2 / r2; }
  // d_z² ∝ (3z² − 1): weighted ⟨cos²θ⟩ = (9/7 − 6/5 + 1/3) / (9/5 − 2 + 1) = 0.524
  T.near('single orbital 3d_z²: rendered cloud has the d_z² shape', c2 / (q.length / 3), 0.524, 0.03);
  T.ok('single-orbital buttons offered in the inspector', await T.until(() => document.querySelectorAll('.q-orbitals .q-sub').length === 5));
  T.eq('orbiting electron dots hidden in quantum view', n.renderer.renderStats.electrons, 0);
  T.ok('inspector shows the configuration', /\[Ar\] 3d⁶ 4s²/.test(document.querySelector('.q-config').textContent));
  n.set('orbitalFilter', 'all'); n.set('quantumMode', false);
  T.ok('shell model returns when quantum view is off', await T.until(() => n.renderer.renderStats.electrons > 0));
}
