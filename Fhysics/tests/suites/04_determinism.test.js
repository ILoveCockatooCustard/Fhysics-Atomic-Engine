// Deterministic replay with seeded random numbers.
async (T, n) => {
  const { stateHash } = await import('/src/app/replay.js');
  const { buildExperiment } = await import('/src/app/experiment.js');
  // advance like the main loop would, with an arbitrary sequence of frame times
  const frames = (dts) => { for (const dt of dts) { n.sim.advance(dt, 1, n.recordStep); n.timeline.record(n.sim); n.runAutomation(); } n.drainEvents(); };
  const jittery = (count, seed) => { let s = seed; const out = []; for (let i = 0; i < count; i++) { s = (s * 1103515245 + 12345) % 2147483648; out.push(0.008 + (s / 2147483648) * 0.03); } return out; };

  // ---- same seed → same scene; different seed → different scene
  n.setSeedValue(777, false); n.loadPreset('stellar');
  const h1 = stateHash(n.sim);
  n.loadPreset('stellar');
  T.eq('same seed builds an identical preset', stateHash(n.sim), h1);
  n.setSeedValue(778, false); n.loadPreset('stellar');
  T.ok('a different seed builds a different preset', stateHash(n.sim) !== h1);

  // ---- record a run with many kinds of input, then replay it
  n.setSeedValue(4242, false); n.loadPreset('fusion');
  n.play(); n.state = 'playing';
  frames(jittery(90, 1));
  n.selection = { Z: 2, A: 4, isomer: false, ionized: true, electrons: undefined };
  n.spawnSelected(2);
  frames(jittery(40, 2));
  n.select(n.sim.bodies.find((b) => b.kind === 'atom').id);
  n.fire('deuteron');
  n.set('temperature', 85);
  const a = n.sim.bodies.find((b) => b.kind === 'atom');
  n.dragStart(a.id); n.dragMove(a.id, 2, 3, 4); frames([0.016]); n.dragMove(a.id, 3, 3, 4); n.dragEnd(a.id, [12, -4, 6]);
  frames(jittery(120, 3));
  n.pause();
  const steps = n.run.steps, actions = n.run.actions.length;
  const finalHash = stateHash(n.sim);
  const fusions = n.sim.counters.fusion;
  T.ok('run log recorded steps and actions', steps > 200 && actions >= 6, `${steps} steps, ${actions} actions`);
  const res = n.startReplay({ instant: true });
  T.ok('instant replay reproduces the run bit for bit', res && res.ok, res && `${res.hash} vs ${finalHash}`);
  T.eq('replayed final state hash', stateHash(n.sim), finalHash);
  T.eq('replay reproduces the same reactions', n.sim.counters.fusion, fusions);

  // ---- animated replay finishes and verifies too
  n.startReplay();
  for (let i = 0; i < 2000 && n.replay; i++) n.advanceReplay(0.05);
  T.ok('animated replay completes and verifies', !n.replay && n.lastReplay.ok);

  // ---- fixed-step mode is independent of the frame rate
  const fixedRun = (dts) => {
    n.setSeedValue(99, false); n.loadPreset('fusion');
    n.sim.settings.fixedStep = true;
    n.play(); n.state = 'playing';
    frames(dts);
    n.pause();
    return { hash: stateHash(n.sim), steps: n.sim.stepCount };
  };
  const total = (dts) => dts.reduce((s, x) => s + x, 0);
  const A = jittery(150, 7);
  const B = []; let left = total(A); // the same simulated time in completely different frame sizes
  while (left > 1e-9) { const d = Math.min(1 / 37, left); B.push(d); left -= d; }
  const ra = fixedRun(A), rb = fixedRun(B);
  T.ok('fixed-step: same steps for different frame rates', Math.abs(ra.steps - rb.steps) <= 1, `${ra.steps} vs ${rb.steps}`);
  if (ra.steps === rb.steps) T.eq('fixed-step: identical result at different frame rates', rb.hash, ra.hash);
  n.sim.settings.fixedStep = false;

  // ---- resuming from a rewound frame repeats the original future exactly
  n.setSeedValue(31337, false); n.loadPreset('stellar');
  n.play(); n.state = 'playing';
  frames(new Array(180).fill(1 / 60));
  n.pause();
  n.seekPos(8);
  n.play(); n.state = 'playing';
  frames(new Array(60).fill(1 / 60));
  n.pause();
  const h2 = stateHash(n.sim);
  n.seekPos(8);
  n.play(); n.state = 'playing';
  frames(new Array(60).fill(1 / 60));
  n.pause();
  T.eq('resuming twice from the same frame gives the same result', stateHash(n.sim), h2);

  // ---- the random state travels with a saved experiment
  n.setSeedValue(5, false); n.loadPreset('decay');
  n.play(); n.state = 'playing';
  frames(new Array(60).fill(1 / 60));
  n.pause();
  const saved = JSON.stringify(buildExperiment(n));
  n.play(); n.state = 'playing'; frames(new Array(90).fill(1 / 60)); n.pause();
  const cont = { decays: n.sim.counters.decay, reactions: n.sim.reactions.map((r) => r.equation).join('|') };
  n.loadExperimentText(saved, 'det.json');
  n.play(); n.state = 'playing'; frames(new Array(90).fill(1 / 60)); n.pause();
  T.eq('continuing a loaded experiment repeats the original continuation', { decays: n.sim.counters.decay, reactions: n.sim.reactions.map((r) => r.equation).join('|') }, cont);
}
