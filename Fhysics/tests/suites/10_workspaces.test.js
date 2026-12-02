// 4.0.1 regression (updated for the 4.1 Chemistry Workshop): independent simulation workspaces. A
// Reaction Laboratory demonstration must never continue in Molecular Physics; inactive workspaces never
// advance or react; switching pauses; returning restores the exact state; Clear Scene / Clear All /
// transfer / save & load respect workspace boundaries. (4.0.1's "Molecular" workspace is now
// Chemistry › Molecular Physics and its "Chemistry" workspace is Chemistry › Reaction Laboratory.)
async (T, n) => {
  const frames = async (k = 2) => { for (let i = 0; i < k; i++) await new Promise((r) => requestAnimationFrame(r)); };
  const W = n.workspaces;
  const ids = ['nuclear', 'molecular', 'reactions', 'sandbox'];
  const times = () => Object.fromEntries(ids.map((id) => {
    const s = n.workspaceSummary(id);
    const d = W[id].lab && W[id].lab.demo;
    return [id, `${s.nuclearTime ?? '-'}|${s.molTime ?? '-'}|${d ? d.T : '-'}`];
  }));

  // ---------------------------------------------------------------- the reported bug
  n.setMode('reactions');
  const chem = n.mol;
  T.ok('the Reaction Laboratory opens with a reaction demonstration', !!chem.chem);
  chem.seekDemo(chem.chem.st.break + 0.3); // half-way through the bond rearrangement
  n.play();
  await T.until(() => chem.chem.T > chem.chem.st.break + 0.4, 6000);
  T.eq('reaction demo is running (bonds rearranging)', chem.chem.phase, 'transition');
  const c0 = { t: chem.sim.time, phase: chem.chem.phase, k: chem.chem.T, hist: chem.chemHistory.length };
  n.setMode('molecular'); // switched while the reaction demo is running
  const mol = n.mol;
  T.ok('switching pauses the Reaction Laboratory workspace', W.reactions.state === 'paused');
  T.ok('Molecular Physics has its own lab with no reaction demonstration', mol !== chem && mol.chem === null && mol.sim !== chem.sim);
  T.ok('Molecular Physics does not start running by itself', n.state !== 'playing');
  n.play();
  const ran = await T.until(() => mol.sim.time > 0.6, 8000);
  T.ok('Play runs the Molecular Physics workspace', ran, mol.sim.time);
  T.ok('the reaction demonstration did not continue inside Molecular Physics', chem.sim.time === c0.t && chem.chem.phase === c0.phase && chem.chem.T === c0.k && chem.chemHistory.length === c0.hist);
  T.ok('no reaction-demo (kinematic) atoms ever appear in the Molecular Physics workspace', mol.sim.atoms.every((a) => !a.kin) && !mol.chemHistory.length);
  n.setMode('reactions');
  T.ok('returning restores the Reaction Laboratory exactly (paused mid-reaction)', n.state === 'paused' && chem.sim.time === c0.t && chem.chem.phase === 'transition' && chem.chem.T === c0.k && n.mol === chem);
  n.play();
  T.ok('pressing Play continues the demonstration', await T.until(() => chem.chem.T > c0.k + 0.1, 6000));
  chem.seekDemo(chem.chem.duration - 0.4);
  T.ok('…to its products', await T.until(() => chem.chem.phase === 'done', 8000));
  n.pause();

  // ---------------------------------------------------------------- nuclear ↔ sandbox: separate nuclear worlds
  n.setMode('nuclear');
  n.loadPreset('fission');
  const nucSim = n.sim;
  n.play();
  await T.until(() => nucSim.time > 0.3, 6000);
  n.setMode('sandbox'); // while the nuclear world is running
  T.ok('Sandbox has its own nuclear world', n.sim !== nucSim && n.renderer.sim === n.sim);
  const n0 = { t: nucSim.time, counters: JSON.stringify(nucSim.counters), bodies: nucSim.bodies.length, reactions: nucSim.reactions.length };
  T.eq('switching paused the Nuclear workspace', W.nuclear.state, 'paused');
  const sbSim = n.sim;
  n.play();
  await T.until(() => sbSim.time > 0.5 && n.mol.sim.time > 0.5, 8000);
  T.ok('Sandbox runs both of its worlds', sbSim.time > 0.5 && n.mol.sim.time > 0.5);
  T.ok('the inactive Nuclear workspace did not advance or react', nucSim.time === n0.t && JSON.stringify(nucSim.counters) === n0.counters && nucSim.reactions.length === n0.reactions);
  n.setMode('nuclear');
  T.ok('returning restores the Nuclear workspace exactly', n.sim === nucSim && n.renderer.sim === nucSim && nucSim.time === n0.t && nucSim.bodies.length === n0.bodies && n.state === 'paused');
  n.play();
  T.ok('the restored nuclear run continues', await T.until(() => nucSim.time > n0.t + 0.2, 6000));
  n.pause();

  // ---------------------------------------------------------------- scheduled events stay in their workspace
  n.runDemo('po210'); // α decay scheduled at t = 0.8 s
  n.pause();
  T.ok('decay demo scheduled', !!(n.demo && n.demo.pendingDecay) && n.sim.time < 0.8);
  const demoSim = n.sim;
  n.setMode('molecular');
  n.play();
  await T.wait(1500); // the molecular workspace runs for a while
  n.pause();
  n.setMode('nuclear');
  T.ok('a pending nuclear decay does not fire while its workspace is inactive', demoSim.counters.decay === 0 && n.demo && n.demo.pendingDecay && demoSim.time < 0.8);
  n.play();
  T.ok('…and fires once the workspace runs again', await T.until(() => demoSim.counters.decay >= 1, 8000));
  n.pause();

  // ---------------------------------------------------------------- all 12 transitions, running and paused
  const leaks = [];
  for (const running of [true, false]) {
    for (const from of ids) {
      for (const to of ids) {
        if (to === from) continue;
        n.setMode(from);
        if (running) { n.play(); await frames(3); } else n.pause();
        n.setMode(to);
        const before = times();
        if (W[from].state === 'playing') leaks.push(`${from} still playing after switching to ${to}`);
        n.play();
        await frames(6);
        n.pause();
        const after = times();
        for (const id of ids) if (id !== to && before[id] !== after[id]) leaks.push(`${id} advanced while ${to} was active (${before[id]} → ${after[id]})`);
        if (before[to] === after[to]) leaks.push(`${to} did not run when active`);
        if (Object.values(W).filter((w) => w !== W[n.wsId] && w.state === 'playing').length) leaks.push('an inactive workspace is marked playing');
      }
    }
  }
  T.ok('24 mode switches (running and paused): only the active workspace ever advances', leaks.length === 0, leaks.slice(0, 6).join(' | '));

  // ---------------------------------------------------------------- settings, speed and selection are per workspace
  n.setMode('molecular');
  mol.setSetting('temperature', 520);
  n.setSpeed(3);
  n.setMode('reactions');
  T.ok('settings and speed are remembered per workspace', chem.sim.settings.temperature !== 520 && n.speedValue() !== 3);
  n.setMode('molecular');
  T.ok('…and restored when returning', mol.sim.settings.temperature === 520 && n.speedValue() === 3);
  n.setSpeed(1);

  // ---------------------------------------------------------------- Clear Scene only clears the current workspace
  const chemCount = chem.sim.molecules.length, sbCount = W.sandbox.lab.sim.molecules.length;
  mol.clearScene();
  T.ok('Clear Scene clears only the current workspace', mol.sim.molecules.length === 0 && chem.sim.molecules.length === chemCount && W.sandbox.lab.sim.molecules.length === sbCount && chemCount > 0 && sbCount > 0);

  // ---------------------------------------------------------------- explicit transfer between compatible workspaces
  const caf = mol.addLibrary('caffeine');
  mol.select(caf.id);
  const chemBefore = chem.sim.molecules.length;
  const copied = n.transferMolecules('reactions');
  T.ok('copy selected molecules to another workspace', copied.length === 1 && chem.sim.molecules.length === chemBefore + 1 && mol.sim.molecules.length === 1
    && chem.formulaPlain(copied[0]) === 'C8H10N4O2' && copied[0].atoms.every((a) => !mol.sim.atoms.includes(a)));
  mol.select(caf.id);
  const sbBefore = W.sandbox.lab.sim.molecules.length;
  n.transferMolecules('sandbox', { move: true });
  T.ok('move selected molecules to another workspace', mol.sim.molecules.length === 0 && W.sandbox.lab.sim.molecules.length === sbBefore + 1);
  n.setMode('nuclear');
  T.ok('nuclear mode has no molecules to transfer (transfer refused)', n.transferMolecules('molecular').length === 0);

  // ---------------------------------------------------------------- save / load preserves every workspace
  n.loadPreset('decay');
  const nucBodies = n.sim.bodies.filter((b) => !b.dead).length;
  n.setMode('molecular'); mol.clearScene(); mol.addLibrary('h2o'); mol.addLibrary('co2');
  n.setMode('reactions'); chem.loadChem('methane'); for (let i = 0; i < 40; i++) chem.step(1 / 60);
  const chemT = chem.sim.time, demoT = chem.chem.T;
  n.setMode('sandbox'); n.loadPreset('collisions'); const sbBodies = n.sim.bodies.filter((b) => !b.dead).length; W.sandbox.lab.clearScene(); W.sandbox.lab.addLibrary('nh3');
  n.setMode('molecular');
  const text = n.experimentJSON(false);
  const file = JSON.parse(text);
  T.ok('session file (v6) contains every workspace', file.version === 6 && file.workspaces.reactions.molecular && file.workspaces.sandbox.nuclear && file.workspaces.sandbox.molecular && file.molecular
    && ['builder', 'demos', 'matter', 'crystal'].every((k) => k in file.workspaces));
  n.clearAllWorkspaces();
  T.ok('Clear All empties every workspace', ['molecular', 'reactions', 'sandbox'].every((id) => n.workspaceSummary(id).molecules === 0) && ['nuclear', 'sandbox'].every((id) => n.workspaceSummary(id).particles === 0));
  T.ok('session file loads', n.loadExperimentText(text, 'session'));
  const s = (id) => n.workspaceSummary(id);
  T.ok('loading restores every workspace and the mode', n.wsId === 'molecular' && s('nuclear').particles === nucBodies && s('molecular').molecules === 2
    && W.reactions.lab.scene.kind === 'chem' && Math.abs(W.reactions.lab.sim.time - chemT) < 1e-9 && W.reactions.lab.chem && Math.abs(W.reactions.lab.chem.T - demoT) < 1e-9
    && s('sandbox').particles === sbBodies && s('sandbox').molecules === 1,
  JSON.stringify([s('nuclear'), s('molecular'), s('reactions'), s('sandbox')]));
  n.setMode('sandbox');
  T.ok('the loaded Sandbox has its own nuclear world', n.sim.bodies.filter((b) => !b.dead).length === sbBodies && n.renderer.sim === n.sim);
  // v4 file (one shared molecular world, saved in Chemistry mode) goes into the matching Chemistry submode
  const v4 = { ...file, version: 4, mode: 'chemistry', molecular: file.molecular };
  delete v4.workspaces; delete v4.sub;
  n.setMode('nuclear');
  T.ok('a v4 file still loads; its molecules go to the Chemistry submode that fits its scene', n.loadExperimentText(JSON.stringify(v4), 'v4') && n.mode === 'chemistry' && n.wsId === 'molecular' && n.mol.sim.molecules.length === 2);
  const v3 = { ...file, version: 3 }; delete v3.mode; delete v3.molecular; delete v3.workspaces; delete v3.sub;
  T.ok('a v3 file still loads into the Nuclear workspace', n.loadExperimentText(JSON.stringify(v3), 'v3') && n.mode === 'nuclear' && n.sim.bodies.filter((b) => !b.dead).length === nucBodies);

  // ---------------------------------------------------------------- Workspaces panel: confirmation before Clear All
  document.querySelector('[data-workspaces]').click();
  await frames(2);
  T.ok('Workspaces panel lists all eight workspaces', document.querySelectorAll('.ws-list [data-ws]').length === 8);
  document.querySelector('[data-clear-all]').click();
  await frames(1);
  T.ok('Clear All asks for confirmation', !!document.querySelector('[data-confirm-clear]'));
  document.querySelector('[data-cancel-clear]').click();
  await frames(1);
  T.ok('cancelling keeps everything', n.workspaceSummary('molecular').molecules === 2);
  document.querySelector('[data-clear-all]').click();
  await frames(1);
  document.querySelector('[data-confirm-clear]').click();
  await frames(1);
  T.ok('confirming clears all workspaces', ['molecular', 'reactions', 'builder', 'demos', 'matter', 'crystal', 'sandbox'].every((id) => n.workspaceSummary(id).molecules === 0) && n.workspaceSummary('nuclear').particles === 0);
  document.querySelector('[data-workspaces]').click(); // close the panel
  await frames(1);

  // ---------------------------------------------------------------- the renderer always shows the active workspace
  const shown = [];
  for (const m of ids) {
    n.setMode(m);
    if (m !== 'nuclear') n.mol.addLibrary('h2o');
    await frames(2);
    if (n.renderer.sim !== n.sim) shown.push(`${m}: nuclear renderer shows another world`);
    if (m !== 'nuclear' && n.renderer.mol.atoms.count !== n.mol.sim.atomCount()) shown.push(`${m}: drew ${n.renderer.mol.atoms.count} atoms, workspace has ${n.mol.sim.atomCount()}`);
  }
  T.ok('every mode renders only its own workspace', shown.length === 0, shown.join(' | '));
}
