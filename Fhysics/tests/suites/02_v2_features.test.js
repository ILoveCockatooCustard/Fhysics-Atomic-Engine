// v2 regression: reaction library, timeline, save/load, file validation, atom builder, display modes.
async (T, n) => {
  const run = (secs) => {
    for (let i = 0; i < Math.round(secs * 120); i++) { n.sim.stepFixed(1 / 120); n.timeline.record(n.sim); n.runAutomation(); }
    n.drainEvents();
  };
  // ---- every library demo produces its advertised reaction
  const { LIBRARY } = await import('/src/data/library.js');
  let allOk = true;
  const failed = [];
  for (const e of LIBRARY) {
    n.runDemo(e.id);
    n.state = 'paused';
    let t = 0;
    while (n.sim.reactions.length === 0 && t < 8) { run(0.25); t += 0.25; }
    const r = n.sim.reactions[0];
    if (!r) { allOk = false; failed.push(e.id); }
    else if (e.q.length && Math.abs(r.q - e.q[0]) > 1e-6 && !(e.q.length > 1 && e.q.some((q) => Math.abs(q - r.q) < 1e-6))) {
      if (!['u235', 'pu239'].includes(e.id)) { allOk = false; failed.push(`${e.id} Q ${r.q} vs ${e.q}`); } // fission picks a random channel
    }
  }
  T.ok(`all ${LIBRARY.length} library demos produce their reaction`, allOk, failed.join(', '));

  // ---- timeline: exact keyframes, interpolation, live return, branch
  n.loadPreset('fission');
  n.play(); n.state = 'playing';
  run(6);
  n.pause();
  const tl = n.timeline;
  const liveCounters = JSON.stringify(n.sim.counters), liveBodies = n.sim.bodies.length, liveT = n.sim.time;
  n.seekPos(10);
  const f10 = tl.frames[10];
  T.ok('timeline: keyframe restore is exact', n.sim.bodies.length === f10.bodies.length && n.sim.bodies.every((b, i) => b.x === f10.bodies[i].x && b.vx === f10.bodies[i].vx && b.id === f10.bodies[i].id));
  T.ok('timeline: trails rebuilt from keyframes', n.sim.bodies.some((b) => b.trailCount > 0));
  n.seekPos(12.5);
  T.near('timeline: interpolated time between frames', n.sim.time, (tl.frames[12].t + tl.frames[13].t) / 2, 1e-9);
  n.goLive();
  T.ok('timeline: Live restores the latest state', !tl.reviewing && JSON.stringify(n.sim.counters) === liveCounters && n.sim.bodies.length === liveBodies && n.sim.time === liveT);
  n.startPlayback(-1);
  for (let i = 0; i < 20; i++) n.advancePlayback(0.05);
  T.near('timeline: rewind playback moves back 1 s', n.sim.time, liveT - 1, 0.05);
  const keep = Math.round(tl.pos) + 1;
  n.play(); n.state = 'playing';
  T.ok('timeline: Play from the past discards the future', tl.length === keep && !tl.reviewing, `${tl.length} vs ${keep}`);
  n.pause();

  // ---- save / load round trip
  n.select(n.sim.bodies.find((b) => b.kind === 'atom').id);
  const { buildExperiment } = await import('/src/app/experiment.js');
  const text = JSON.stringify(buildExperiment(n));
  const before = { t: n.sim.time, n: n.sim.bodies.length, f: n.sim.counters.fission, r: n.sim.reactions.length, z: n.selectedBody().Z };
  n.loadPreset('empty');
  T.ok('save/load: file loads', n.loadExperimentText(text, 'roundtrip.json'));
  T.eq('save/load: state restored', { t: n.sim.time, n: n.sim.bodies.length, f: n.sim.counters.fission, r: n.sim.reactions.length, z: n.selectedBody() && n.selectedBody().Z }, before);

  // ---- hostile / broken files are rejected or sanitised
  T.ok('rejects invalid JSON', n.loadExperimentText('{oops', 'bad') === false);
  T.ok('rejects foreign JSON', n.loadExperimentText('{"format":"x"}', 'bad') === false);
  const hostile = JSON.stringify({ format: 'nucleus-engine-experiment', version: 2, settings: { speed: 1e9, colorMode: '<img onerror=alert(1)>', temperature: 'hot' },
    sim: { time: -5, bodies: [{ kind: 'atom', Z: 500, N: 1 }, { kind: 'atom', Z: 6, N: 6, e: 99, x: 1e9, vx: NaN }, { kind: '__proto__' }, ...Array(1000).fill({ kind: 'neutron', x: 0, y: 0, z: 0 })],
      reactions: [{ type: 'fusion', equation: 'x'.repeat(5000), t: 3 }] },
    meta: { title: 'T'.repeat(500), objectives: [{ text: 'a', check: { kind: 'counter', key: 'constructor', min: 1 } }] } });
  n.loadExperimentText(hostile, 'hostile');
  const s = n.sim.settings;
  T.eq('hostile: settings clamped / rejected', [s.speed, s.colorMode, s.temperature], [10, 'natural', 20]);
  T.eq('hostile: invalid atoms dropped, values clamped', n.sim.bodies.filter((b) => b.kind === 'atom').map((b) => [b.Z, b.N, b.e, b.x, b.vx]), [[6, 6, 6, 23.7, 0]]);
  T.eq('hostile: neutron count capped', n.sim.bodies.filter((b) => b.kind === 'neutron').length, 220);
  T.ok('hostile: long strings truncated', n.sim.reactions[0].equation.length === 200 && n.meta.title.length === 120);
  T.eq('hostile: unknown objective check falls back to manual', n.meta.objectives[0].check.kind, 'manual');

  // ---- atom builder
  n.loadPreset('empty');
  n.setBuilder({ Z: 4, N: 4, e: 4 });
  n.spawnCustom(1);
  const be8 = n.selectedBody();
  T.eq('builder: ⁸Be spawns and is known to split into 2α', [be8.Z, be8.N, be8.e, be8.info.modes[0].mode, be8.info.source], [4, 4, 4, '2a', 'data']);
  n.setBuilder({ Z: 26 });
  T.eq('builder: neutral atom follows Z', n.builder.e, 26);
  const cnt = n.sim.bodies.length;
  n.setBuilder({ Z: 3, N: 40 }); n.spawnCustom(1);
  T.eq('builder: impossible nuclide blocked', n.sim.bodies.length, cnt);
  n.setBuilder({ Z: 92, N: 146, e: 80 }); n.spawnCustom(1);
  T.eq('builder: ions keep their charge', n.selectedBody().q, 12);

  // ---- display modes
  n.loadPreset('decay');
  n.play(); n.state = 'playing'; run(3);
  n.set('vectorScope', 'all'); n.set('colorMode', 'energy');
  T.ok('vectors drawn for all particles', await T.until(() => n.renderer.dynamic.vectors.geometry.drawRange.count > 10));
  T.ok('energy colour scale is set', await T.until(() => n.renderer.colorScale > 1));
  n.set('vectorScope', 'off'); n.set('colorMode', 'natural');

  // ---- Stop restores the pre-Play snapshot
  const pre = n.snapshotAtPlay.bodies.length;
  n.stop();
  T.ok('Stop restores the scene and clears the timeline', n.sim.bodies.length === pre && n.sim.time === 0 && n.timeline.length === 0 && n.state === 'stopped');
}
