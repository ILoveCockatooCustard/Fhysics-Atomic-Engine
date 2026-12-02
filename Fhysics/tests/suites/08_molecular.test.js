// v4 molecular physics: construction editor, geometry, library, JSON import/export (incl. hostile
// files), bond constraints, collisions & momentum, numerical safeguards, save/load & recovery,
// chemistry demonstrations, states of matter and crystals.
async (T, n) => {
  const M = await import('/src/molecular/molecule.js');
  const { MOLECULE_LIBRARY } = await import('/src/data/molecules.js');
  const { CHEM_REACTIONS } = await import('/src/data/chemReactions.js');
  const { isBalanced } = await import('/src/molecular/chemDemo.js');
  const { buildCrystal, CRYSTALS } = await import('/src/molecular/crystals.js');
  const { MolSim } = await import('/src/molecular/molSim.js');
  const lab = n.mol;
  const sim = lab.sim;
  const step = (sec, s = sim) => { for (let t = 0; t < sec; t += 1 / 60) s.advance(1 / 60); };

  // ---------------------------------------------------------------- modes
  n.setMode('molecular');
  T.eq('mode switch: Chemistry › Molecular Physics', `${n.mode} › ${n.wsId}`, 'chemistry › molecular');
  T.ok('molecular mode loads a starter scene', sim.molecules.length > 5, sim.molecules.length);
  const nucT = n.sim.time;
  n.play();
  const ran = await T.until(() => sim.time > 0.1, 6000);
  n.pause();
  T.ok('nuclear simulation is not stepped in Molecular mode', n.sim.time === nucT);
  T.ok('molecular simulation runs in Molecular mode', ran, sim.time);

  // ---------------------------------------------------------------- construction
  lab.clearScene();
  lab.setElement(8);
  const O = lab.placeAtom([0, 0, 0]);
  lab.setElement(1);
  lab.setBondOrder(1);
  lab.growFrom(O); lab.growFrom(O);
  const water = O.mol;
  T.eq('build water atom by atom: formula', lab.formulaPlain(water), 'H2O');
  T.near('molecular mass of water (u)', lab.mass(water), 18.015, 0.01);
  T.ok('water passes the valence check', lab.valenceOK(water), JSON.stringify(lab.check(water)));
  lab.select(water.id);
  lab.autoArrange();
  const Hs = water.atoms.filter((a) => a.Z === 1);
  T.near('auto-arrange: H–O–H angle ≈ 104.5°', M.angleDeg(Hs[0], O, Hs[1]), 104.5, 2);
  T.near('auto-arrange: O–H bond length ≈ 0.97 Å', M.distance(O, Hs[0]), 0.97, 0.05);
  lab.undo();
  const hoh = () => { const w = sim.molecules[0]; const o = w.atoms.find((a) => a.Z === 8); const h = w.atoms.filter((a) => a.Z === 1); return M.angleDeg(h[0], o, h[1]); };
  T.ok('undo restores the geometry from before Auto-arrange', Math.abs(hoh() - 104.5) > 5, hoh().toFixed(1));
  const before = sim.atomCount();
  lab.undo(); // removes the second H
  T.eq('undo removes the last added atom', sim.atomCount(), before - 1);
  lab.redo();
  T.eq('redo adds it back', sim.atomCount(), before);

  // bond tool: two separate atoms merge into one molecule; clicking again cycles the order
  lab.clearScene();
  lab.setElement(6);
  const c1 = lab.placeAtom([-1, 0, 0]);
  const c2 = lab.placeAtom([1, 0, 0]);
  T.eq('two placed atoms are two molecules', sim.molecules.length, 2);
  lab.setBondOrder(1);
  lab.bondClick(c1); const b1 = lab.bondClick(c2);
  T.ok('bonding atoms of two molecules merges them', sim.molecules.length === 1 && b1 && b1.order === 1);
  lab.bondClick(c1); lab.bondClick(c2);
  lab.bondClick(c1); const b3 = lab.bondClick(c2);
  T.eq('clicking a bond again cycles single → double → triple', b3.order, 3);
  const warn = lab.check(c1.mol).filter((w) => /unfilled valence/.test(w.text));
  T.ok('C≡C with no hydrogens is flagged as an incomplete structure', warn.length >= 1);
  // hydrogen with a double bond is flagged
  lab.clearScene();
  lab.setElement(1);
  const h1 = lab.placeAtom([0, 0, 0]); const h2 = lab.placeAtom([1, 0, 0]);
  lab.setBondOrder(2); lab.bondClick(h1); lab.bondClick(h2);
  T.ok('valence check warns about H=H', lab.check(h1.mol).some((w) => w.level === 'warn'));
  // ionic bond: electron transfer
  lab.clearScene();
  lab.setElement(11); const na = lab.placeAtom([0, 0, 0]);
  lab.setElement(17); const cl = lab.placeAtom([3, 0, 0]);
  lab.setBondOrder('ionic'); lab.bondClick(na); lab.bondClick(cl);
  T.ok('ionic bond gives Na⁺ and Cl⁻', na.charge === 1 && cl.charge === -1 && na.mol.bonds[0].type === 'ionic');
  T.eq('NaCl formula (Hill order: alphabetical without carbon)', lab.formulaPlain(na.mol), 'ClNa');
  // erase a bond splits the molecule; erase an atom
  lab.clearScene();
  const eth = lab.addLibrary('ethanol');
  const cc = eth.bonds.find((b) => b.a.Z === 6 && b.b.Z === 6);
  lab.eraseBond(cc);
  T.eq('erasing the C–C bond splits ethanol into two pieces', sim.molecules.length, 2);
  const hAtom = sim.molecules[0].atoms.find((a) => a.Z === 1);
  const nb = sim.atomCount();
  lab.eraseAtom(hAtom);
  T.eq('erasing an atom removes it', sim.atomCount(), nb - 1);
  // duplicate, copy / paste, multi-selection, rotation
  lab.clearScene();
  const w1 = lab.addLibrary('h2o');
  lab.select(w1.id);
  lab.duplicateSelection();
  T.eq('duplicate copies the selected molecule', sim.molecules.length, 2);
  lab.selectAll();
  T.eq('select all', lab.selection.size, 2);
  lab.copySelection();
  lab.paste();
  T.eq('copy + paste adds the copied molecules', sim.molecules.length, 4);
  const p0 = w1.atoms.map((a) => [a.x, a.y, a.z]);
  const com0 = M.centerOfMass(w1.atoms);
  lab.select(w1.id);
  lab.rotateSelection('z', 90);
  const moved = w1.atoms.some((a, i) => Math.hypot(a.x - p0[i][0], a.y - p0[i][1]) > 0.1);
  const com1 = M.centerOfMass(w1.atoms);
  T.ok('rotate selection turns the molecule about its centre', moved && Math.hypot(com1[0] - com0[0], com1[1] - com0[1], com1[2] - com0[2]) < 1e-6);
  lab.deleteSelection();
  T.eq('delete selection', sim.molecules.length, 3);

  // ---------------------------------------------------------------- library & geometry
  const libBad = [];
  for (const e of MOLECULE_LIBRARY) {
    const m = lab.buildFromLibrary(e.id);
    const plain = e.formula.replace(/[₀-₉]/g, (c) => String(c.charCodeAt(0) - 8320));
    const hill = M.formulaPlain(m);
    const same = (f) => f.match(/[A-Z][a-z]?\d*/g).sort().join();
    if (same(hill) !== same(plain) && !e.generator) libBad.push(`${e.id} ${hill}≠${plain}`);
    if (e.generator) continue;
    for (const b of m.bonds) {
      const d = M.distance(b.a, b.b);
      if (Math.abs(d - b.r0) > 0.12 * b.r0) { libBad.push(`${e.id} bond ${d.toFixed(2)} vs ${b.r0.toFixed(2)}`); break; }
    }
  }
  T.ok(`all ${MOLECULE_LIBRARY.length} library entries build with the right formula and bond lengths`, libBad.length === 0, libBad.join('; '));
  const lib = (id) => lab.buildFromLibrary(id);
  const ang = (m, cZ, aZ) => { const c = m.atoms.find((a) => a.Z === cZ); const nbs = m.bonds.filter((b) => b.a === c || b.b === c).map((b) => (b.a === c ? b.b : b.a)).filter((a) => a.Z === aZ); return M.angleDeg(nbs[0], c, nbs[1]); };
  T.near('library methane: H–C–H ≈ 109.5°', ang(lib('ch4'), 6, 1), 109.5, 2);
  T.near('library ammonia: H–N–H ≈ 107°', ang(lib('nh3'), 7, 1), 107, 2.5);
  T.near('library carbon dioxide: O=C=O ≈ 180°', ang(lib('co2'), 6, 8), 180, 3);
  const o3 = lib('o3'); const oc = o3.atoms[1];
  T.near('library ozone: O–O–O ≈ 117°', M.angleDeg(o3.atoms[0], oc, o3.atoms[2]), 117, 3);
  const planar = (atoms) => {
    const c = M.centerOfMass(atoms);
    // normal from the cross product of two in-plane vectors (largest area)
    let best = [0, 0, 1], area = 0;
    for (let i = 1; i < atoms.length; i++) for (let j = i + 1; j < atoms.length; j++) {
      const u = [atoms[i].x - c[0], atoms[i].y - c[1], atoms[i].z - c[2]], v = [atoms[j].x - c[0], atoms[j].y - c[1], atoms[j].z - c[2]];
      const nn = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const l = Math.hypot(...nn);
      if (l > area) { area = l; best = nn.map((x) => x / l); }
    }
    return Math.max(...atoms.map((a) => Math.abs((a.x - c[0]) * best[0] + (a.y - c[1]) * best[1] + (a.z - c[2]) * best[2])));
  };
  const benz = lib('benzene');
  T.ok('benzene comes out flat (< 0.25 Å out of plane)', planar(benz.atoms) < 0.25, planar(benz.atoms).toFixed(3));
  const caf = lib('caffeine');
  T.ok('caffeine ring atoms are nearly planar (< 0.45 Å)', planar(caf.atoms.slice(0, 9)) < 0.45, planar(caf.atoms.slice(0, 9)).toFixed(3));
  T.near('caffeine molecular mass 194.19 u', M.mass(caf), 194.19, 0.02);
  T.ok('caffeine and glucose pass the valence check', lab.valenceOK(caf) && lab.valenceOK(lib('glucose')));
  T.ok('NO is reported as a radical (honest, not an error)', lab.check(lib('no')).some((w) => /radical/.test(w.text)));

  // ---------------------------------------------------------------- JSON export / import
  const file = M.moleculesFile([lib('caffeine'), lib('h2o')]);
  const back = M.parseMoleculesText(JSON.stringify(file));
  T.ok('molecule JSON round-trip keeps formulas and coordinates', back.molecules.length === 2 && M.formulaPlain(back.molecules[0]) === 'C8H10N4O2'
    && Math.abs(back.molecules[0].atoms[5].x - file.molecules[0].atoms[5].x) < 1e-6);
  const rejects = (text) => { try { M.parseMoleculesText(text); return false; } catch { return true; } };
  T.ok('import rejects invalid JSON', rejects('{not json'));
  T.ok('import rejects foreign JSON', rejects(JSON.stringify({ hello: 1 })));
  T.ok('import rejects a future file version', rejects(JSON.stringify({ format: 'nucleus-engine-molecules', version: 99, molecules: [] })));
  T.ok('import rejects unknown elements', rejects(JSON.stringify({ format: 'nucleus-engine-molecules', version: 1, molecules: [{ atoms: [{ el: 'Xx', x: 0, y: 0, z: 0 }] }] })));
  T.ok('import rejects oversized molecules', rejects(JSON.stringify({ format: 'nucleus-engine-molecules', version: 1, molecules: [{ atoms: Array.from({ length: 5000 }, () => ({ el: 'C', x: 0, y: 0, z: 0 })) }] })));
  const hostile = M.parseMoleculesText(JSON.stringify({ format: 'nucleus-engine-molecules', version: 1, molecules: [{ name: '<img src=x onerror=alert(1)>'.repeat(20), atoms: [{ el: 'O', x: 1e308, y: 'a', z: -1e9 }, { el: 'H', x: 0, y: 0, z: 0, q: 99 }], bonds: [[0, 1, 7], [0, 5, 1], [0, 0, 1], [0, 1, 1]] }] }));
  const hm = hostile.molecules[0];
  T.ok('hostile molecule: coordinates clamped, charge clamped, bad bonds dropped, name truncated',
    hm.atoms.every((a) => Number.isFinite(a.x + a.y + a.z) && Math.abs(a.x) <= 200) && hm.atoms[1].charge === 3 && hm.bonds.length === 1 && hm.name.length <= 60);
  lab.clearScene();
  const imported = lab.importText(JSON.stringify(file));
  T.ok('importing a file adds its molecules to the chamber', imported && imported.length === 2 && sim.molecules.length === 2);

  // ---------------------------------------------------------------- collection (local storage)
  lab.select(imported[1].id);
  const nCol = lab.collection.length;
  lab.saveSelectedToCollection('Test water');
  const reread = lab.loadCollection();
  T.ok('custom molecules are saved to browser storage', lab.collection.length === nCol + 1 && reread.some((e) => e.name === 'Test water'));
  lab.deleteFromCollection(lab.collection[lab.collection.length - 1].id);
  T.eq('custom molecules can be deleted', lab.collection.length, nCol);

  // ---------------------------------------------------------------- bond constraints & numerical safety
  {
    const s = new MolSim();
    s.settings.thermostat = false;
    s.box = { x: 30, y: 30, z: 30 };
    const m = M.moleculeFromDef(MOLECULE_LIBRARY.find((e) => e.id === 'n2'));
    s.addMolecule(m, { pos: [0, 0, 0] });
    s.rebuild();
    const b = m.bonds[0];
    m.atoms[1].x += b.r0 * 2; // stretch to 3× its rest length
    let maxLen = 0, bad = false;
    for (let i = 0; i < 180; i++) { s.advance(1 / 60); const d = M.distance(b.a, b.b); maxLen = Math.max(maxLen, d); if (!Number.isFinite(d)) bad = true; }
    T.ok('bond constraint: an over-stretched bond is pulled back below 1.8× its rest length', !bad && maxLen <= b.r0 * 1.8 + 0.05, `${maxLen.toFixed(3)} vs r0 ${b.r0.toFixed(3)}`);
    // thermal vibration (a fresh, equilibrated system): mean length stays near the rest length
    const sT = new MolSim();
    sT.settings.thermostat = true; sT.settings.temperature = 300; sT.settings.friction = 2;
    sT.box = { x: 30, y: 30, z: 30 };
    const n2 = M.moleculeFromDef(MOLECULE_LIBRARY.find((e) => e.id === 'n2'));
    const w = M.moleculeFromDef(MOLECULE_LIBRARY.find((e) => e.id === 'h2o'));
    sT.addMolecule(n2, { pos: [-8, 0, 0], thermal: true });
    sT.addMolecule(w, { pos: [8, 0, 0], thermal: true });
    for (let i = 0; i < 120; i++) sT.advance(1 / 60);
    let sum = 0, asum = 0, amin = 180, amax = 0;
    for (let i = 0; i < 240; i++) {
      sT.advance(1 / 60);
      sum += M.distance(n2.atoms[0], n2.atoms[1]);
      const a = M.angleDeg(w.atoms[1], w.atoms[0], w.atoms[2]);
      asum += a; amin = Math.min(amin, a); amax = Math.max(amax, a);
    }
    const r0 = n2.bonds[0].r0;
    T.near('bond vibration: mean N≡N length at 300 K* ≈ rest length (±4%)', sum / 240, r0, r0 * 0.04);
    // thermal averaging opens the mean angle slightly (real water also averages a little above equilibrium)
    T.near('angle constraint: mean H–O–H angle at 300 K* ≈ 104.5° (±4°)', asum / 240, 104.5, 4);
    T.ok('molecules visibly vibrate (the angle is not frozen)', amax - amin > 2, `${amin.toFixed(1)}–${amax.toFixed(1)}°`);
    // NaN repair and speed caps
    w.atoms[0].x = NaN; n2.atoms[1].vx = 1e9;
    sT.advance(1 / 60);
    const finite = sT.atoms.every((a) => Number.isFinite(a.x + a.y + a.z + a.vx + a.vy + a.vz));
    const vmax = Math.max(...sT.atoms.map((a) => Math.hypot(a.vx, a.vy, a.vz)));
    T.ok('safeguards: invalid coordinates are repaired and speeds capped', finite && sT.counters.repairs >= 1 && vmax <= 600 + 1e-6, `repairs ${sT.counters.repairs}, vmax ${vmax.toFixed(1)}`);
    // overlapping atoms do not explode
    const s2 = new MolSim(); s2.settings.thermostat = false;
    const a1 = M.moleculeFromDef(MOLECULE_LIBRARY.find((e) => e.id === 'co2')), a2 = M.moleculeFromDef(MOLECULE_LIBRARY.find((e) => e.id === 'co2'));
    s2.addMolecule(a1, { pos: [0, 0, 0] }); s2.addMolecule(a2, { pos: [0.05, 0, 0] });
    for (let i = 0; i < 60; i++) s2.advance(1 / 60);
    T.ok('two molecules placed on top of each other separate without NaN or explosion', s2.atoms.every((a) => Number.isFinite(a.x) && Math.hypot(a.vx, a.vy, a.vz) <= 600));
    // limits
    const s3 = new MolSim(); s3.limits.maxAtoms = 10;
    let added = 0;
    for (let i = 0; i < 10; i++) if (s3.addMolecule(M.moleculeFromDef(MOLECULE_LIBRARY.find((e) => e.id === 'h2o')))) added++;
    T.eq('atom limit: no more molecules than the limit allows', added, 3);
  }

  // ---------------------------------------------------------------- collisions & momentum
  {
    const s = new MolSim();
    s.settings.thermostat = false; s.settings.gravity = false; s.settings.restitution = 1;
    s.box = { x: 40, y: 40, z: 40 };
    const A = M.moleculeFromDef(MOLECULE_LIBRARY.find((e) => e.id === 'h2o'));
    const B = M.moleculeFromDef(MOLECULE_LIBRARY.find((e) => e.id === 'co2'));
    s.addMolecule(A, { pos: [-6, 0, 0], vel: [40, 0, 0] });
    s.addMolecule(B, { pos: [6, 0.2, 0], vel: [-15, 0, 0] });
    s.rebuild();
    const p0 = s.totalMomentum();
    const e0 = (() => { s.computeForces(); let ke = 0; for (const a of s.atoms) ke += 0.5 * a.m * (a.vx ** 2 + a.vy ** 2 + a.vz ** 2); return ke + s.energy.PE; })();
    for (let i = 0; i < 90; i++) s.advance(1 / 60);
    const p1 = s.totalMomentum();
    const dp = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
    T.ok('elastic molecular collision happened', s.counters.collisions >= 1, s.counters.collisions);
    T.ok('momentum is conserved in the collision', dp < 1e-6 * Math.hypot(...p0) + 1e-6, `Δp = ${dp.toExponential(2)} of ${Math.hypot(...p0).toFixed(1)}`);
    const e1 = s.energy.KE + s.energy.PE;
    T.near('elastic collision conserves total energy (±10%)', e1, e0, Math.abs(e0) * 0.1);
    T.ok('the collision is logged with its energy transfer', s.collisionLog.length >= 1 && Number.isFinite(s.collisionLog[0].dA));
    // perfectly inelastic
    const s2 = new MolSim();
    s2.settings.thermostat = false; s2.settings.restitution = 0;
    s2.box = { x: 40, y: 40, z: 40 };
    const C = M.moleculeFromDef(MOLECULE_LIBRARY.find((e) => e.id === 'h2o'));
    const D = M.moleculeFromDef(MOLECULE_LIBRARY.find((e) => e.id === 'h2o'));
    s2.addMolecule(C, { pos: [-6, 0, 0], vel: [50, 0, 0] });
    s2.addMolecule(D, { pos: [6, 0, 0], vel: [-50, 0, 0] });
    s2.rebuild();
    const q0 = s2.totalMomentum();
    let k0 = 0; for (const a of s2.atoms) k0 += 0.5 * a.m * (a.vx ** 2 + a.vy ** 2 + a.vz ** 2);
    for (let i = 0; i < 90; i++) s2.advance(1 / 60);
    const q1 = s2.totalMomentum();
    T.ok('inelastic collision: kinetic energy is lost as heat', s2.energy.heat > 0 && s2.energy.KE < k0, `heat ${s2.energy.heat.toFixed(0)}, KE ${k0.toFixed(0)} → ${s2.energy.KE.toFixed(0)}`);
    T.ok('inelastic collision still conserves momentum', Math.hypot(q1[0] - q0[0], q1[1] - q0[1], q1[2] - q0[2]) < 1e-6 + 1e-9 * k0);
  }

  // ---------------------------------------------------------------- launcher
  lab.clearScene();
  lab.setSetting('thermostat', false);
  const tgt = lab.addLibrary('co2');
  lab.select(tgt.id);
  lab.setTargetFromSelection();
  lab.setLauncher('source', 'lib:h2o');
  lab.setLauncher('speed', 60);
  lab.setLauncher('count', 3);
  const made = lab.launch();
  T.eq('launcher fires the requested number of molecules', made.length, 3);
  T.ok('launched molecules fly toward the target', made.every((m) => { const v = M.comVelocity(m.atoms); const c = M.centerOfMass(m.atoms); const t = M.centerOfMass(tgt.atoms); return (t[0] - c[0]) * v[0] + (t[1] - c[1]) * v[1] + (t[2] - c[2]) * v[2] > 0; }));
  lab.setLauncher('count', 50);
  const capped = lab.launch();
  T.ok('launch count is capped (uncontrolled-generation safeguard)', capped.length <= 12);
  const traj = lab.trajectory(60);
  T.ok('trajectory preview stays inside the chamber', traj.length === 61 && traj.every((p) => Math.abs(p[0]) <= sim.box.x + 1e-6 && Math.abs(p[1]) <= sim.box.y + 1e-6 && Math.abs(p[2]) <= sim.box.z + 1e-6));
  n.pause();

  // ---------------------------------------------------------------- save / load (format v4) and older files
  lab.clearScene();
  lab.addLibrary('caffeine'); lab.addLibrary('h2o');
  const formulas = sim.molecules.map((m) => lab.formulaPlain(m)).sort().join();
  const pos0 = sim.molecules[0].atoms[3].x;
  const text = n.experimentJSON(false);
  const saved = JSON.parse(text);
  T.ok('save file is format v6 with mode, submode, molecular scene and all workspaces', saved.version === 6 && saved.mode === 'chemistry' && saved.sub === 'molecular' && saved.molecular && saved.molecular.molecules.length === 2 && saved.workspaces && 'sandbox' in saved.workspaces && 'reactions' in saved.workspaces);
  lab.clearScene();
  n.setMode('nuclear');
  T.ok('loading a session file restores the molecular scene and mode', n.loadExperimentText(text, 't') && n.wsId === 'molecular'
    && sim.molecules.map((m) => lab.formulaPlain(m)).sort().join() === formulas && Math.abs(sim.molecules[0].atoms[3].x - pos0) < 1e-3);
  const v3 = { ...saved, version: 3 }; delete v3.mode; delete v3.molecular;
  T.ok('a v3 file still loads (and opens in Nuclear mode)', n.loadExperimentText(JSON.stringify(v3), 'v3') && n.mode === 'nuclear');
  const evil = { ...saved, molecular: { molecules: [{ atoms: 'nope' }, { atoms: [{ el: 'Zz' }] }, null, { atoms: [{ el: 'O', x: 0, y: 0, z: 0 }] }], box: { x: 1e9 }, settings: { temperature: -5, attraction: 'x' } } };
  T.ok('a hostile molecular section is cleaned (bad molecules skipped, values clamped)', n.loadExperimentText(JSON.stringify(evil), 'evil') && sim.molecules.length === 1 && sim.box.x <= 60 && sim.settings.temperature >= 0);

  // automatic recovery
  n.setMode('molecular');
  lab.clearScene(); lab.addLibrary('benzene');
  n.recovery = null;
  T.ok('autosave writes a recovery copy', n.autosave(performance.now(), true));
  lab.clearScene();
  n.checkRecovery();
  T.ok('recovery is offered after a reload', !!n.recovery && n.recovery.mode === 'molecular');
  n.restoreRecovery();
  T.ok('restoring the recovered session brings the molecules back', sim.molecules.length === 1 && lab.formulaPlain(sim.molecules[0]) === 'C6H6');
  n.dismissRecovery();

  // ---------------------------------------------------------------- chemistry
  const unbalanced = CHEM_REACTIONS.filter((r) => !isBalanced(r)).map((r) => r.id);
  T.ok(`all ${CHEM_REACTIONS.length} reaction demonstrations are balanced`, unbalanced.length === 0, unbalanced.join(', '));
  n.setMode('reactions');
  const chemLab = n.mol, chemSim = chemLab.sim;
  T.ok('the Reaction Laboratory has its own workspace lab', chemLab !== lab && chemSim !== sim);
  const nuclearReactions = n.sim.reactions.length;
  const chemBad = [];
  for (const r of CHEM_REACTIONS) {
    chemLab.loadChem(r.id);
    const atoms0 = chemSim.atomCount();
    for (let i = 0; i < 2400 && chemLab.chem.phase !== 'done'; i++) chemLab.step(1 / 60);
    const res = chemLab.chem.result;
    if (!res || !res.conserved || chemSim.atomCount() !== atoms0) { chemBad.push(r.id); continue; }
    const expected = r.products.flatMap(([id, k]) => Array(k).fill(chemLab.formulaPlain(chemLab.buildFromLibrary(id)))).sort().join();
    const got = chemSim.molecules.map((m) => chemLab.formulaPlain(m)).sort().join();
    if (expected !== got) chemBad.push(`${r.id}: ${got} ≠ ${expected}`);
  }
  T.ok('every reaction demo turns reactants into the listed products with all atoms conserved', chemBad.length === 0, chemBad.join('; '));
  T.ok('chemical reactions are recorded separately from nuclear reactions', chemLab.chemHistory.length >= CHEM_REACTIONS.length && chemLab.chemHistory.every((h) => h.kind === 'chemical') && n.sim.reactions.length === nuclearReactions);
  T.ok('the NaCl demo produces Na⁺ and Cl⁻ ions', (() => { chemLab.loadChem('nacl'); for (let i = 0; i < 2400 && chemLab.chem.phase !== 'done'; i++) chemLab.step(1 / 60); return chemSim.atoms.filter((a) => a.Z === 11).every((a) => a.charge === 1) && chemSim.atoms.filter((a) => a.Z === 17).every((a) => a.charge === -1); })());

  // ---------------------------------------------------------------- crystals
  n.setMode('molecular');
  const cn = { sc: 6, bcc: 8, fcc: 12, nacl: 6, diamond: 4, graphite: 3 };
  const cBad = [];
  for (const [type, want] of Object.entries(cn)) {
    const m = buildCrystal(type, { cells: 3 });
    if (m.crystal.maxCoordination !== want) cBad.push(`${type}: ${m.crystal.maxCoordination}`);
  }
  T.ok('crystal coordination numbers: SC 6, BCC 8, FCC 12, NaCl 6, diamond 4, graphite 3', cBad.length === 0, cBad.join(', '));
  T.near('FCC copper nearest-neighbour distance = a/√2 = 2.556 Å', buildCrystal('fcc', { cells: 2 }).crystal.nn, 3.615 / Math.SQRT2, 1e-3);
  const nacl = buildCrystal('nacl', { cells: 2 });
  T.ok('NaCl lattice: every link joins Na⁺ to Cl⁻', nacl.bonds.every((b) => b.a.Z !== b.b.Z && b.a.charge === -b.b.charge));
  const cr = lab.loadCrystal('diamond', { cells: 2 });
  const inner = cr.atoms.find((a) => cr.bonds.filter((b) => b.a === a || b.b === a).length === 4);
  lab.measureClick(inner);
  T.ok('inspecting an interior diamond atom shows 4 neighbours', lab.atomInfo(inner).coordination === 4 && lab.flags.inspectedDiamond);
  lab.loadCrystal('fcc', { cells: 4 });
  T.ok('crystal size control: 4×4×4 FCC cells', sim.molecules[0].atoms.length === 4 * 64 + 6 * 16 + 3 * 4 + 1);

  // ---------------------------------------------------------------- states of matter
  lab.loadMatter('solid');
  for (let i = 0; i < 120; i++) lab.step(1 / 30);
  const solid = lab.matter.phase;
  T.ok('solid demo stays solid (ordered, ~12 neighbours)', solid && solid.label === 'Solid' && solid.coordination > 8, JSON.stringify(solid));
  lab.loadMatter('gas');
  for (let i = 0; i < 60; i++) lab.step(1 / 30);
  T.eq('gas demo is classified as gas', lab.matter.phase && lab.matter.phase.label, 'Gas');
  lab.setSetting('temperature', 600);
  for (let i = 0; i < 150; i++) lab.step(1 / 30);
  T.near('thermostat brings the gas to the set temperature (±20%)', sim.temperature(), 600, 120);
  lab.loadMatter('diffusion');
  const crossed = () => sim.atoms.filter((a) => (a.Z === 18 && a.x > 0) || (a.Z === 36 && a.x < 0)).length;
  for (let i = 0; i < 60; i++) lab.step(1 / 30);
  T.eq('diffusion: the partition keeps the gases apart', crossed(), 0);
  lab.removePartition();
  for (let i = 0; i < 360; i++) lab.step(1 / 30);
  T.ok('diffusion: after removing the partition the gases mix', crossed() > 10, `${crossed()} particles crossed`);
  lab.loadMatter('melting');
  T.ok('melting demo ramps the temperature', !!sim.ramp || !!lab.matter.pendingRamp);
  lab.loadMatter('gas', { density: 2 });
  const dense = sim.atomCount();
  lab.loadMatter('gas', { density: 0.5 });
  T.ok('particle density control changes the particle count', dense > sim.atomCount() * 3, `${dense} vs ${sim.atomCount()}`);
  const v1 = sim.volume();
  lab.loadMatter('gas', { volume: 1.5, density: 1 });
  T.ok('chamber volume control enlarges the chamber', sim.volume() > v1 * 2);

  // ---------------------------------------------------------------- measurements
  lab.loadStarter();
  for (let i = 0; i < 30; i++) lab.step(1 / 30);
  const st0 = lab.stats();
  T.ok('starter scene runs: temperature near the 300 K* bath', st0.T > 150 && st0.T < 450, st0.T.toFixed(0));
  const wat = lab.addLibrary('h2o'); // freshly arranged (not thermally bent)
  const oo = wat.atoms.find((a) => a.Z === 8), hh = wat.atoms.filter((a) => a.Z === 1);
  lab.measure.atoms = [];
  lab.measureClick(hh[0]); lab.measureClick(oo);
  const dist = lab.measureInfo();
  T.ok('distance tool measures the O–H bond', dist.kind === 'distance' && Math.abs(dist.value - 0.97) < 0.3);
  lab.measureClick(hh[1]);
  const an = lab.measureInfo();
  T.ok('angle tool measures H–O–H = 104.5°', an && an.kind === 'angle' && Math.abs(an.value - 104.5) < 1, an && `${an.kind} ${an.value}`);
  T.ok('measuring the water angle completes its challenge flag', lab.flags.waterAngle === true);
  lab.recordMeasurement();
  const csv = lab.measurementCSV();
  const lines = csv.split('\n');
  T.ok('CSV export has the time series and the recorded measurement', lines[1].startsWith('section,t_s,temperature_K') && lines.some((l) => l.startsWith('series,')) && lines.some((l) => l.startsWith('measurement,') && l.includes('angle')));
  const st = lab.stats();
  T.ok('instruments: temperature, pressure, collisions and energies are finite numbers', [st.T, st.P, st.Pideal, st.KE, st.PE, st.collisions].every(Number.isFinite));
}
