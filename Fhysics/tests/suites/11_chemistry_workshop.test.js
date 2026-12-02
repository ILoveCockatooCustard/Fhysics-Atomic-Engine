// 4.1 Chemistry Workshop: three modes, six Chemistry submodes with their own workspaces, isolation
// when switching submodes (running and paused), explicit transfers (build → launch), the reaction and
// interactive demonstrations (stages, determinism, atom conservation, controls), save / load of a
// demonstration half-way, and migration of 4.0.0 (v4) and 4.0.1 (v5) session files.
async (T, n) => {
  const frames = async (k = 2) => { for (let i = 0; i < k; i++) await new Promise((r) => requestAnimationFrame(r)); };
  const { MODES, CHEM_SUBMODES, SUB_IDS } = await import('/src/app/controller.js');
  const { CHEM_REACTIONS } = await import('/src/data/chemReactions.js');
  const { ENV_DEMOS } = await import('/src/molecular/envDemos.js');
  const W = n.workspaces;
  const pos = (lab) => lab.sim.atoms.map((a) => `${a.Z}:${a.x.toFixed(6)},${a.y.toFixed(6)},${a.z.toFixed(6)}`).sort().join('|');

  // ---------------------------------------------------------------- structure
  T.ok('three top-level modes: Nuclear, Chemistry, Sandbox', MODES.map((m) => m.id).join() === 'nuclear,chemistry,sandbox' && document.querySelectorAll('.mode-switch [data-mode]').length === 3 && !document.querySelector('[data-mode="molecular"]'));
  T.ok('six Chemistry submodes', SUB_IDS.join() === 'molecular,builder,reactions,demos,matter,crystal' && CHEM_SUBMODES.every((s) => s.icon && s.label && s.desc));
  n.setMode('chemistry');
  await frames(2);
  T.ok('the submode selector shows six tiles with icons and a description', document.querySelectorAll('.sub-select [data-sub]').length === 6 && !!document.querySelector('.sub-desc') && [...document.querySelectorAll('.sub-tile .sub-icon')].every((e) => e.textContent.trim()));
  const labs = SUB_IDS.map((id) => W[id].lab);
  T.ok('every submode has its own molecular lab', new Set(labs).size === 6 && new Set(labs.map((l) => l.sim)).size === 6 && labs.every((l) => l !== W.sandbox.lab));
  const tabsOf = () => [...document.querySelectorAll('.sidebar.left .tabs [data-tab]')].map((b) => b.dataset.tab).join();
  const expectTabs = { molecular: 'launch,mlib,mview', builder: 'mbuild,mlib,mview', reactions: 'chem,mview', demos: 'demos,mview', matter: 'matter,mview', crystal: 'crystal,mview' };
  const tabBad = [];
  for (const id of SUB_IDS) {
    document.querySelector(`[data-sub="${id}"]`).click();
    await frames(1);
    if (n.wsId !== id || n.mode !== 'chemistry') tabBad.push(`${id}: wsId ${n.wsId}`);
    if (tabsOf() !== expectTabs[id]) tabBad.push(`${id}: ${tabsOf()}`);
  }
  T.ok('each submode tile opens its workspace and shows only its own tools', tabBad.length === 0, tabBad.join(' | '));
  T.ok('opening a submode gives it its starting scene', W.molecular.lab.scene.kind === 'starter' && W.builder.lab.scene.kind === 'bench' && W.reactions.lab.chem && W.demos.lab.env && W.matter.lab.scene.kind === 'matter' && W.crystal.lab.scene.kind === 'crystal');
  n.setMode('nuclear');
  n.setMode('chemistry');
  T.eq('the Chemistry button returns to the last submode used', n.wsId, 'crystal');

  // ---------------------------------------------------------------- isolation: a running demonstration never continues elsewhere
  n.setMode('reactions');
  const rx = n.mol;
  rx.loadChem('ozone');
  rx.seekDemo(rx.chem.st.break + 0.2);
  n.play();
  await T.until(() => rx.chem.T > rx.chem.st.break + 0.3, 6000);
  const r0 = { T: rx.chem.T, t: rx.sim.time, p: pos(rx) };
  n.setMode('demos'); // while the reaction is running
  T.ok('switching submode pauses the one you leave', W.reactions.state === 'paused' && n.state !== 'playing');
  const dm = n.mol;
  dm.loadEnvDemo('neutralisation');
  n.play();
  await T.until(() => dm.env.T > 1.5, 8000);
  n.pause();
  T.ok('the paused Reaction Laboratory did not advance while Interactive Demonstrations ran', rx.chem.T === r0.T && rx.sim.time === r0.t && pos(rx) === r0.p);
  T.ok('no reaction molecules leak into the other submode', dm.sim.molecules.every((m) => !rx.sim.molecules.includes(m)) && !dm.chem);
  n.setMode('reactions');
  T.ok('returning restores the demonstration exactly (same stage, time and positions)', n.state === 'paused' && rx.chem.T === r0.T && pos(rx) === r0.p && rx.chem.stage.id === 'break');

  // all 30 submode-to-submode switches, running and paused: only the active submode advances
  const stamp = () => Object.fromEntries(SUB_IDS.map((id) => [id, `${W[id].lab.sim.time}|${W[id].lab.demo ? W[id].lab.demo.T : '-'}`]));
  const leaks = [];
  for (const running of [true, false]) {
    for (const from of SUB_IDS) {
      for (const to of SUB_IDS) {
        if (from === to) continue;
        n.setMode(from);
        if (running) { n.play(); await frames(2); } else n.pause();
        n.setMode(to);
        if (W[from].state === 'playing') leaks.push(`${from} still playing`);
        const before = stamp();
        n.play();
        await frames(4);
        n.pause();
        const after = stamp();
        for (const id of SUB_IDS) if (id !== to && before[id] !== after[id]) leaks.push(`${id} advanced while ${to} was active`);
        if (before[to] === after[to]) leaks.push(`${to} did not run`);
      }
    }
  }
  T.ok('60 submode switches (30 running, 30 paused): only the active submode ever advances', leaks.length === 0, leaks.slice(0, 6).join(' | '));

  // ---------------------------------------------------------------- build → transfer → launch
  n.setMode('builder');
  const bl = n.mol;
  bl.loadBench();
  bl.setElement(8);
  const O = bl.placeAtom([0, 0, 0]);
  bl.setElement(1);
  bl.growFrom(O); bl.growFrom(O);
  bl.select(O.mol.id);
  bl.renameSelection('My water');
  await frames(1);
  T.ok('the Compound Builder offers "Send to Molecular Physics"', !!document.querySelector('[data-send-launch]') && !document.querySelector('[data-send-launch]').disabled);
  n.setMode('molecular');
  const ml = n.mol;
  ml.loadEmpty(); ml.addLibrary('co2', { pos: [6, 0, 0] });
  n.setMode('builder');
  const builderCount = bl.sim.molecules.length;
  document.querySelector('[data-send-launch]').click();
  await frames(2);
  const sent = ml.primary();
  T.ok('the molecule arrives in Molecular Physics as a copy, selected, with the launcher ready', n.wsId === 'molecular' && sent && sent.name === 'My water' && ml.formulaPlain(sent) === 'H2O'
    && bl.sim.molecules.length === builderCount && ml.launcher.source === 'self' && ml.tool === 'aim' && ml.launcher.aimMode === 'target');
  n.pause();
  const launched = ml.launch();
  const v = launched[0] && launched[0].atoms[0];
  T.ok('launching fires that very molecule (not a copy) towards the target', launched.length === 1 && launched[0] === sent && Math.hypot(v.vx, v.vy, v.vz) > 5 && ml.sim.molecules.length === 2 && ml.flags.launchedOwn === true);
  T.ok('…and the builder still has its own original', bl.sim.molecules.some((m) => m.name === 'My water') && !bl.sim.molecules.includes(sent));
  n.pause();
  // copy a demonstration's molecule out (allowed), but not move it (it belongs to the running demonstration)
  n.setMode('reactions');
  rx.loadChem('water');
  rx.select(rx.sim.molecules[0].id);
  const copyOut = n.transferMolecules('builder');
  rx.select(rx.sim.molecules[0].id);
  const moveOut = n.transferMolecules('builder', { move: true });
  T.ok('molecules of a running demonstration can be copied out but not moved', copyOut.length === 1 && copyOut[0].atoms.every((a) => !a.kin && a.vx === 0) && moveOut.length === 0 && rx.chem.reactants.length === 3);

  // ---------------------------------------------------------------- reaction demonstrations: stages, conservation, determinism
  const rxBad = [];
  for (const r of CHEM_REACTIONS) {
    rx.loadChem(r.id, { seed: 1234 });
    const d = rx.chem;
    if (d.stages.length !== 7) rxBad.push(`${r.id}: ${d.stages.length} stages`);
    const total = d.tally().total;
    const sawColumns = new Set();
    const stagesSeen = new Set();
    let i = 0;
    for (; i < 3000 && d.phase !== 'done'; i++) {
      rx.step(1 / 60);
      stagesSeen.add(d.stage.id);
      if (i % 15 === 0) {
        const t = d.tally();
        if (t.total !== total) { rxBad.push(`${r.id}: atom total ${t.total} ≠ ${total}`); break; }
        t.rows.forEach((row) => row.counts.forEach((c, k) => { if (c) sawColumns.add(k); }));
      }
    }
    const st = d.equationState();
    if (d.phase !== 'done' || !d.result || !d.result.conserved) rxBad.push(`${r.id}: not completed / conserved`);
    if (stagesSeen.size !== 7) rxBad.push(`${r.id}: saw ${stagesSeen.size} stages`);
    if (sawColumns.size !== 3) rxBad.push(`${r.id}: atoms never passed through all three columns`);
    if (!st.products.every((p) => p.count === p.n) || !st.reactants.every((p) => p.count === 0)) rxBad.push(`${r.id}: live equation at the end ${JSON.stringify(st)}`);
  }
  T.ok('all 10 reactions: 7 stages, live atom totals constant, atoms move reactants → changing → products, live equation complete', rxBad.length === 0, rxBad.slice(0, 5).join(' | '));
  // determinism: seeking reproduces continuous play exactly
  rx.loadChem('methane', { seed: 77 });
  const target = rx.chem.st.form + 0.9;
  for (let i = 0; i < 4000 && rx.chem.T < target - 1e-9; i++) rx.step(1 / 240);
  const playedT = rx.chem.T, played = pos(rx);
  rx.restartDemo();
  T.ok('Restart goes back to the start', rx.chem.T === 0 && rx.chem.stage.id === 'intro');
  rx.seekDemo(playedT);
  T.ok('seeking to a moment reproduces continuous play exactly (deterministic)', pos(rx) === played, `${playedT}`);
  rx.goStage(3);
  T.ok('Previous / Next / jump to a stage', rx.chem.stage.id === 'break' && (rx.nextStage(), rx.chem.stage.id === 'form') && (rx.prevStage(), rx.chem.stage.id === 'break'));
  rx.nextStage(); rx.nextStage(); rx.nextStage(); rx.nextStage();
  T.ok('Next at the last stage completes the demonstration', rx.chem.finished && rx.chem.result && rx.chem.result.conserved);
  // environmental controls
  rx.loadChem('hcl');
  rx.setDemoOption('light', 0);
  rx.goStage(2);
  const tA = rx.chem.T;
  for (let i = 0; i < 120; i++) rx.step(1 / 60);
  T.ok('light-driven reaction: with no light the activation stage does not progress (and says why)', rx.chem.T === tA && /No light/.test(rx.chem.blocked() || ''));
  rx.setDemoOption('light', 1);
  for (let i = 0; i < 120; i++) rx.step(1 / 60);
  T.ok('…and continues when the light is turned up', rx.chem.T > tA);
  rx.loadChem('haber');
  rx.goStage(2);
  const kWith = rx.chem.rate();
  rx.setDemoOption('catalyst', false);
  T.ok('catalyst toggle: activation is much slower without the catalyst', rx.chem.rate() < kWith * 0.5 && /catalyst/i.test(rx.chem.blocked() || ''));
  rx.loadChem('nacl');
  rx.seekDemo(rx.chem.duration);
  const ions = rx.sim.atoms;
  T.ok('NaCl: the electron transfer leaves Na⁺ and Cl⁻ ions', ions.filter((a) => a.Z === 11).every((a) => a.charge === 1) && ions.filter((a) => a.Z === 17).every((a) => a.charge === -1));

  // ---------------------------------------------------------------- interactive demonstrations
  n.setMode('demos');
  const envBad = [];
  const ends = {};
  for (const d of ENV_DEMOS) {
    dm.loadEnvDemo(d.id, { seed: 99 });
    const e = dm.env;
    const t0 = e.tally().total;
    let i = 0, grew = 0;
    for (; i < 4000 && !e.finished; i++) {
      dm.step(1 / 30);
      if (i % 10 === 0) {
        const t = e.tally().total;
        if (t !== t0) { if (d.id === 'neutralisation' && t > t0) grew = t; else { envBad.push(`${d.id}: atoms ${t0} → ${t}`); break; } }
        if (!dm.sim.atoms.every((a) => Number.isFinite(a.x + a.y + a.z))) { envBad.push(`${d.id}: non-finite position`); break; }
      }
    }
    if (!e.finished) envBad.push(`${d.id}: did not finish`);
    const orphans = [...e.home.keys()].filter((a) => !dm.sim.molecules.includes(a.mol));
    if (orphans.length) envBad.push(`${d.id}: ${orphans.length} atoms outside any molecule`);
    ends[d.id] = { e, grew, formulas: dm.sim.molecules.map((m) => dm.formulaPlain(m)) };
  }
  T.ok('all 7 interactive demonstrations run to the end with every atom accounted for', envBad.length === 0, envBad.join(' | '));
  const cnt = (id, f) => ends[id].formulas.filter((x) => x === f).length;
  T.ok('photosynthesis ends with glucose, 6 O₂ and 6 H₂O (all O₂ oxygen came from water)', cnt('photosynthesis', 'C6H12O6') === 1 && cnt('photosynthesis', 'O2') === 6 && cnt('photosynthesis', 'H2O') === 6);
  T.ok('respiration ends with 6 CO₂ and 12 H₂O, about 30 ATP', cnt('respiration', 'CO2') === 6 && cnt('respiration', 'H2O') === 12 && ends.respiration.e.count.atp === 30);
  const neut = ends.neutralisation.e;
  T.ok('neutralisation: 8 + 2 drops added, 16 water formed, excess base gives a high pH', neut.count.drops === 10 && neut.count.formed === 16 && neut.pH() > 11 && ends.neutralisation.grew > 0);
  T.ok('dissolution: the whole crystal dissolves at room temperature', ends.dissolution.e.count.dissolved === ends.dissolution.e.ions.length);
  T.ok('precipitation: silver chloride forms a solid; the spectator ions stay dissolved', ends.precipitation.e.solid && ends.precipitation.e.solid.atoms.length >= 6 && ends.precipitation.formulas.filter((f) => f === 'Na').length === 6);
  T.ok('crystallisation: the seed crystal grows', ends.crystallisation.e.crystal.atoms.length > 20);
  const ev = ends.evaporation.e;
  T.ok('evaporation: molecules escape and the liquid cools (no heater)', ev.count.escaped > 3 && ev.liquidTemp() < 25);
  // neutralisation: the pH passes 7 exactly at the end point (live, during the run)
  dm.loadEnvDemo('neutralisation', { seed: 5 });
  let neutral = false;
  for (let i = 0; i < 4000 && !dm.env.finished; i++) { dm.step(1 / 30); if (dm.env.stage.id === 'neutral' && Math.abs(dm.env.pH() - 7) < 1e-9) neutral = true; }
  T.ok('neutralisation reaches pH 7 in the "neutral" stage', neutral);
  // manual drops are recorded and replayed by seek
  dm.loadEnvDemo('neutralisation', { seed: 6, options: { auto: false, indicator: 'universal' } });
  dm.goStage(1);
  dm.demoAction('drop'); n.pause();
  for (let i = 0; i < 60; i++) dm.step(1 / 30);
  dm.demoAction('drop'); n.pause();
  for (let i = 0; i < 90; i++) dm.step(1 / 30);
  const tN = dm.env.T, pN = pos(dm), dN = dm.env.count.drops;
  dm.seekDemo(tN);
  T.ok('manual "add a drop" inputs are replayed exactly when seeking', dN === 2 && dm.env.count.drops === 2 && pos(dm) === pN);
  // determinism of an environment demonstration
  dm.loadEnvDemo('photosynthesis', { seed: 42 });
  for (let i = 0; i < 400; i++) dm.step(1 / 30);
  const pT = dm.env.T, pP = pos(dm);
  dm.restartDemo();
  dm.seekDemo(pT);
  T.ok('interactive demonstrations are deterministic too (seek = continuous play)', pos(dm) === pP);

  // ---------------------------------------------------------------- demonstration controls in the interface
  n.setMode('reactions');
  rx.loadChem('water');
  await frames(2);
  T.ok('the demonstration control bar is shown with all its controls', ['restart', 'prev', 'play', 'next'].every((k) => document.querySelector(`[data-demo="${k}"]`))
    && ['[data-demo-progress]', '[data-demo-speed]', '[data-demo-autocam]', '[data-demo-cine]', '[data-demo-sound]', '[data-demo-fx]'].every((s) => document.querySelector(s)));
  document.querySelector('[data-demo="next"]').click(); document.querySelector('[data-demo="next"]').click();
  T.eq('Next stage button', rx.chem.stage.id, 'activate');
  document.querySelector('[data-demo="prev"]').click();
  T.eq('Previous stage button', rx.chem.stage.id, 'approach');
  document.querySelector('[data-demo="restart"]').click();
  T.ok('Restart button', rx.chem.T === 0);
  document.querySelector('[data-demo="play"]').click();
  T.ok('Play button runs the demonstration', n.state === 'playing');
  document.querySelector('[data-demo="play"]').click();
  T.ok('…and pauses it', n.state === 'paused');
  const sp = document.querySelector('[data-demo-speed]');
  sp.value = '0.5'; sp.dispatchEvent(new Event('change', { bubbles: true }));
  T.ok('playback speed control', rx.speed === 0.5);
  rx.speed = 1;
  document.querySelector('[data-demo-autocam]').click();
  T.ok('automatic camera toggle', rx.demoOpts.autoCamera === false);
  document.querySelector('[data-demo-autocam]').click();
  const track = document.querySelector('[data-demo-progress]');
  const tr = track.getBoundingClientRect();
  track.dispatchEvent(new MouseEvent('click', { clientX: tr.left + tr.width * 0.75, clientY: tr.top + 4, bubbles: true }));
  T.ok('clicking the progress bar jumps to that moment', Math.abs(rx.chem.T / rx.chem.duration - 0.75) < 0.02);
  const fx = document.querySelector('[data-demo-fx]');
  fx.value = '0.4'; fx.dispatchEvent(new Event('input', { bubbles: true }));
  T.ok('effect intensity control', Math.abs(rx.demoOpts.fx - 0.4) < 1e-9);
  rx.setDemoOpt('fx', 1);
  document.querySelector('.sidebar.right [data-tab="stage"]').click();
  await frames(1);
  T.ok('the Explain tab lists every stage, the live conservation table and the species', document.querySelectorAll('[data-stage]').length === 7 && !!document.querySelector('[data-conservation]') && document.querySelectorAll('[data-species]').length >= 2);
  document.querySelector('[data-stage="5"]').click();
  T.eq('clicking a stage jumps to it', rx.chem.stage.id, 'energy');
  await frames(2); // the product molecules were rebuilt: let the list re-render
  const prod = [...document.querySelectorAll('[data-species]')].find((b) => b.dataset.species === 'h2o' && !b.disabled);
  if (prod) prod.click();
  T.ok('inspecting a product selects it', !!prod && rx.selected().length === 2 && rx.selected().every((m) => m.libId === 'h2o'));
  document.querySelector('[data-demo-cine]').click();
  await frames(2);
  T.ok('cinematic mode shows the demonstration captions', n.cinematic && !!document.querySelector('.cine-caption'));
  n.setCinematic(false);
  await frames(1);

  // ---------------------------------------------------------------- demonstration effects render safely
  n.setGraphics('high');
  rx.loadChem('no');
  rx.seekDemo(rx.chem.st.activate + 0.05);
  n.play();
  await T.until(() => rx.chem.T > rx.chem.st.activate + 0.6, 6000);
  await frames(2);
  n.pause();
  const R = n.renderer;
  T.ok('glowing bonds and atoms, particle effects and the environment are drawn', R.mol.glowBonds.count > 0 && R.mol.glowAtoms.count > 0 && (R.chemFx.count || 0) > 0 && R.chemEnv.group.visible);
  T.ok('every demonstration buffer holds finite values', [R.chemFx.pos, R.chemFx.col, R.mol.glowAtoms.instanceMatrix.array, R.mol.glowBonds.instanceMatrix.array].every((a) => a.every(Number.isFinite)));

  // ---------------------------------------------------------------- save / load of demonstrations half-way (format v6)
  rx.loadChem('ethanol', { seed: 11 });
  rx.seekDemo(rx.chem.st.form + 1.1);
  const rxState = { T: rx.chem.T, p: pos(rx) };
  dm.loadEnvDemo('dissolution', { seed: 12 });
  dm.seekDemo(9.5);
  const dmState = { T: dm.env.T, p: pos(dm), n: dm.env.count.dissolved };
  n.setMode('demos');
  const text = n.experimentJSON(false);
  const file = JSON.parse(text);
  T.ok('v6 file stores mode, submode and every submode with its demonstration state', file.version === 6 && file.mode === 'chemistry' && file.sub === 'demos'
    && SUB_IDS.every((id) => id in file.workspaces) && file.workspaces.reactions.molecular.demo.kind === 'chem' && file.workspaces.demos.molecular.demo.id === 'dissolution');
  n.clearAllWorkspaces();
  T.ok('session with demonstrations loads', n.loadExperimentText(text, 'v6'));
  T.ok('the demonstrations continue exactly where they were (time, stage, every atom position)', n.wsId === 'demos' && W.demos.lab.env && W.demos.lab.env.T === dmState.T && pos(W.demos.lab) === dmState.p && W.demos.lab.env.count.dissolved === dmState.n
    && W.reactions.lab.chem && W.reactions.lab.chem.T === rxState.T && pos(W.reactions.lab) === rxState.p);
  const evil = JSON.parse(text);
  evil.workspaces.demos.molecular.demo = { kind: 'env', id: 'nope', T: 'x' };
  evil.workspaces.reactions.molecular.demo = { kind: 'chem', id: 'water', T: 1e99, seed: -5, options: { temperature: 1e9, '<b>': 1, light: 'sun' }, inputs: [{ type: 'drop', T: NaN }, 7] };
  T.ok('a hostile demonstration state is validated (unknown demo dropped, values clamped)', n.loadExperimentText(JSON.stringify(evil), 'evil') && !W.demos.lab.env
    && W.reactions.lab.chem && W.reactions.lab.chem.T <= W.reactions.lab.chem.duration && W.reactions.lab.chem.options.temperature <= 1000 && !('<b>' in W.reactions.lab.chem.options));

  // ---------------------------------------------------------------- migration of 4.0.x session files
  // a 4.0.1 (v5) file: Molecular workspace with a crystal, Chemistry workspace with a reaction scene
  n.setMode('crystal'); W.crystal.lab.loadCrystal('diamond', { cells: 2 });
  const crystalScene = W.crystal.lab.serializeScene();
  n.setMode('reactions'); W.reactions.lab.loadChem('haber'); W.reactions.lab.seekDemo(3);
  const chemScene = W.reactions.lab.serializeScene();
  delete chemScene.demo; // a 4.0.1 file has no demonstration state, only molecules
  const atomsChem = chemScene.molecules.length;
  const base = JSON.parse(text);
  const v5 = { ...base, version: 5, mode: 'chemistry', molecular: crystalScene,
    workspaces: { nuclear: { initialized: true }, molecular: { initialized: true, camera: null }, chemistry: { initialized: true, molecular: chemScene, camera: null }, sandbox: base.workspaces.sandbox } };
  delete v5.sub;
  n.clearAllWorkspaces();
  T.ok('a 4.0.1 (v5) file loads', n.loadExperimentText(JSON.stringify(v5), 'v5'));
  T.ok('its Molecular workspace (a crystal) goes to Crystallography, its Chemistry workspace (a reaction) to the Reaction Laboratory', W.crystal.lab.sim.molecules.length === 1 && W.crystal.lab.sim.molecules[0].kind === 'crystal'
    && W.reactions.lab.sim.molecules.length === atomsChem && W.reactions.lab.scene.kind === 'chem', `${W.crystal.lab.sim.molecules.length} / ${W.reactions.lab.sim.molecules.length}`);
  T.ok('…and it opens in the submode that holds its Chemistry workspace', n.mode === 'chemistry' && n.wsId === 'reactions');
  T.ok('the log says where each 4.0 workspace went', n.log.some((l) => /Molecular workspace of the 4\.0 file → Chemistry › Crystallography/.test(l.text)) && n.log.some((l) => /Chemistry workspace of the 4\.0 file → Chemistry › Reaction Laboratory/.test(l.text)));
  // two scenes that want the same submode: nothing is lost
  const starter = (() => { W.molecular.lab.loadStarter(); return W.molecular.lab.serializeScene(); })();
  const v5b = { ...v5, molecular: starter, mode: 'molecular', workspaces: { ...v5.workspaces, chemistry: { initialized: true, molecular: { ...starter, molecules: starter.molecules.slice(0, 3) } } } };
  n.loadExperimentText(JSON.stringify(v5b), 'v5b');
  T.ok('two 4.0 scenes of the same kind both survive (the second goes to the next free submode)', W.molecular.lab.sim.molecules.length === starter.molecules.length && W.builder.lab.sim.molecules.length === 3 && n.wsId === 'molecular');
  // a 4.0.0 (v4) file saved in Molecular mode with a matter scene
  W.matter.lab.loadMatter('gas');
  const matterScene = W.matter.lab.serializeScene();
  const v4 = { ...base, version: 4, mode: 'molecular', molecular: matterScene };
  delete v4.workspaces; delete v4.sub;
  n.clearAllWorkspaces();
  T.ok('a 4.0.0 (v4) file with a states-of-matter scene opens in States of Matter with its particles', n.loadExperimentText(JSON.stringify(v4), 'v4') && n.wsId === 'matter' && W.matter.lab.sim.atomCount() === matterScene.molecules.reduce((s, m) => s + m.atoms.length, 0));
  // recovery reports the submode
  n.recovery = null;
  n.setMode('builder');
  n.autosave(performance.now(), true);
  n.checkRecovery();
  T.ok('automatic recovery remembers the submode', n.recovery && n.recovery.mode === 'builder');
  n.dismissRecovery();
}
