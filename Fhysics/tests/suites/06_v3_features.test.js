// v3 features: microscope camera, auto-framing, visual size, labels, cloud chamber, screenshots,
// stellar evolution, experiment editor & sharing, tutorial, accessibility, rendering quality.
async (T, n) => {
  const r = n.renderer;
  const { stateHash } = await import('/src/app/replay.js');
  const settle = async (ms = 1800) => { const t0 = performance.now(); while (performance.now() - t0 < ms) await T.wait(50); };
  const step = (secs) => { for (let i = 0; i < Math.round(secs * 120); i++) { n.sim.stepFixed(1 / 120); n.timeline.record(n.sim); n.runAutomation(); } n.drainEvents(); };

  // ---- microscope: chamber → atom → nucleus → chamber
  n.loadPreset('empty');
  n.setBuilder({ Z: 79, N: 118, e: 79, motion: 'rest' });
  n.spawnCustom(1);
  const au = n.selectedBody();
  await settle(1200);
  n.setViewScale('atomic');
  await settle(1900);
  const dAtom = r.camera.position.distanceTo(r.controls.target);
  T.ok('microscope: atomic scale frames the whole atom', dAtom > au.rC * 2 && dAtom < au.rC * 5, `${dAtom.toFixed(2)} (rC ${au.rC.toFixed(2)})`);
  n.setViewScale('nuclear');
  await settle(2100);
  const dNuc = r.camera.position.distanceTo(r.controls.target);
  const angular = (2 * Math.atan(au.rN / dNuc) * 180) / Math.PI;
  T.ok('microscope: nuclear scale — the nucleus fills much of the view', dNuc < dAtom / 2 && angular > 30 && dNuc > au.rN, `distance ${dNuc.toFixed(2)}, nucleus spans ${angular.toFixed(0)}° of the 50° view`);
  T.ok('microscope: near plane lowered for close-ups', r.camera.near < 0.05, r.camera.near);
  T.ok('microscope: scale panel shows the real nuclear radius', /R ≈ 1\.2 fm × A\^⅓ ≈ 7\.0 fm/.test(document.querySelector('.scale-hud').textContent));
  n.setViewScale('chamber');
  await settle(1900);
  T.ok('microscope: back to the chamber', r.camera.position.distanceTo(r.controls.target) > 40);

  // ---- auto-framing: an atom placed outside the view is brought into view
  n.loadPreset('empty');
  await settle(800);
  r.setCameraState({ position: [0, 0, 30], target: [0, 0, 40] }); // looking away from the box
  n.set('autoFrame', true);
  const made = n.perform({ type: 'spawn', Z: 26, A: 56, count: 1, pos: [0, 0, 0], atRest: true }); // behind the camera
  T.ok('auto-frame: detects the atom is out of view', n.renderer.ensureVisible(made) === true);
  await settle(1300);
  r.camera.updateMatrixWorld();
  const p = r.camera.position.clone().set(made[0].x, made[0].y, made[0].z).project(r.camera);
  T.ok('auto-frame: new atom is on screen afterwards', p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1, [p.x, p.y, p.z].map((v) => v.toFixed(2)));

  // ---- visual particle size never changes the physics
  const physicsRun = (vs) => {
    n.setSeedValue(17, false); n.loadPreset('collisions');
    n.sim.settings.visualScale = vs;
    for (let i = 0; i < 600; i++) n.sim.stepFixed(1 / 120);
    return stateHash(n.sim);
  };
  T.eq('visual scale 3× gives the identical physics as 1×', physicsRun(3), physicsRun(1));
  n.sim.settings.visualScale = 1;

  // ---- labels
  n.loadPreset('decay');
  n.set('labels', 'isotope');
  await settle(400);
  const labels = [...document.querySelectorAll('.p-label')].filter((e) => e.style.display !== 'none');
  T.ok('labels: shown above atoms', labels.length >= 8, labels.length);
  T.ok('labels: isotope names', labels.some((e) => /²³⁸U|²²⁶Ra|¹⁴C/.test(e.textContent)), labels.slice(0, 5).map((e) => e.textContent));
  n.set('labels', 'element'); await settle(200);
  T.ok('labels: element symbols', [...document.querySelectorAll('.p-label')].some((e) => e.textContent === 'U'));
  n.set('labels', 'off'); await settle(200);
  T.eq('labels: hidden when off', [...document.querySelectorAll('.p-label')].filter((e) => e.style.display !== 'none').length, 0);

  // ---- cloud chamber: charged particles leave tracks, γ-only decays do not
  const droplets = async (demo) => {
    n.runDemo(demo);
    n.set('cloudChamber', true);
    r.trackDroplets = 0;
    n.pause(); // drive the simulation by hand; the render loop keeps emitting droplets
    for (let k = 0; k < 90; k++) { n.sim.advance(1 / 60, 1, n.recordStep); n.runAutomation(); n.drainEvents(); await T.wait(25); }
    return r.trackDroplets;
  };
  const alphaTracks = await droplets('po210');
  const gammaTracks = await droplets('tc99m');
  T.ok('cloud chamber: α decay leaves a dense track', alphaTracks > 25, alphaTracks);
  T.eq('cloud chamber: a pure γ emitter leaves no track (photons are neutral)', gammaTracks, 0);
  n.loadPreset('chamber');
  T.ok('cloud chamber preset enables the chamber', n.sim.settings.cloudChamber && n.sim.bodies.length === 8);
  n.loadPreset('empty');
  T.ok('other presets switch the chamber off again', !n.sim.settings.cloudChamber);

  // ---- screenshots
  n.loadPreset('fusion');
  await settle(300);
  const decode = (url) => new Promise((res) => { const img = new Image(); img.onload = () => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0); res({ w: img.width, h: img.height, corner: [...g.getImageData(2, 2, 1, 1).data] }); }; img.src = url; });
  const opaque = await decode(n.screenshot({ download: false }));
  const clear = await decode(n.screenshot({ download: false, transparent: true }));
  const big = await decode(n.screenshot({ download: false, scale: 2 }));
  T.eq('screenshot: opaque PNG has an opaque background', opaque.corner[3], 255);
  T.eq('screenshot: transparent PNG has alpha 0 in the background', clear.corner[3], 0);
  T.ok('screenshot: 2× supersampling doubles the resolution', Math.abs(big.w - opaque.w * 2) <= 2 && Math.abs(big.h - opaque.h * 2) <= 2, `${big.w}×${big.h} vs ${opaque.w}×${opaque.h}`);
  T.ok('screenshot: rendering restored afterwards', r.scene.background && r.chamber.visible);

  // ---- stellar evolution: every stage shows its physics
  const { STAGES } = await import('/src/data/stellar.js');
  for (let i = 0; i < STAGES.length; i++) {
    n.runStellar(i);
    n.state = 'paused';
    step(i === 4 ? 12 : 5);
    const kinds = new Set(n.sim.reactions.map((x) => x.type));
    const expect = STAGES[i].id === 'iron' ? 'decay' : STAGES[i].id === 'ncap' ? 'capture' : 'fusion';
    T.ok(`stellar stage ${i + 1} (${STAGES[i].id}) produces ${expect}`, kinds.has(expect), [...kinds].join(','));
  }
  n.runStellar(1); await settle(200);
  T.ok('stellar card shows stage, facts and labels', /Stage 2 \/ 6/.test(document.querySelector('.stellar-card').textContent) && /approx\. literature/.test(document.querySelector('.stellar-card').textContent));
  n.stopStellar();
  T.ok('leaving the stellar demo restores a normal preset', !n.stellar && n.presetId === 'stellar');

  // ---- experiment editor: meta, objectives, sharing, backward compatibility
  n.loadPreset('fusion');
  n.setMeta({ title: 'Ignite D–T', author: 'Test', description: 'Make helium.', objectives: [
    { text: 'Two fusions', check: { kind: 'counter', key: 'fusion', min: 2 } },
    { text: 'Run 1 s', check: { kind: 'time', min: 1 } },
    { text: 'Discuss', check: { kind: 'manual' } }] });
  T.eq('objectives start incomplete', n.objectiveDone.size, 0);
  n.play(); n.state = 'playing';
  n.sim.counters.fusion = 2; n.sim.time = 1.5; n.evaluateObjectives();
  T.eq('automatic objectives complete when reached', n.objectiveDone.size, 2);
  n.toggleObjective(3);
  T.eq('manual objectives can be ticked', n.objectiveDone.size, 3);
  await settle(300);
  T.ok('objectives card shows progress', /3\/3/.test(document.querySelector('.objectives').textContent));
  n.pause();
  const json = n.experimentJSON();
  n.loadPreset('empty');
  n.loadExperimentText(json, 'meta.json');
  T.eq('meta survives save / load', [n.meta.title, n.meta.objectives.length, n.meta.objectives[0].check.key], ['Ignite D–T', 3, 'fusion']);
  const { url, length } = await n.shareLink();
  T.ok('share link is compact (deflate)', url.includes('#exp=z') && length < json.length, `${length} chars vs ${json.length}`);
  n.loadPreset('empty');
  T.ok('share link loads', await n.loadShareToken(url.split('#exp=')[1]));
  T.eq('share link restores the experiment', [n.meta.title, n.sim.bodies.length > 10], ['Ignite D–T', true]);
  T.ok('damaged share link is rejected', (await n.loadShareToken('zAAAA!!')) === false);
  const v2file = JSON.stringify({ format: 'nucleus-engine-experiment', version: 2, settings: { temperature: 33 }, sim: { time: 4, bodies: [{ kind: 'atom', Z: 26, N: 30, e: 26, x: 1, y: 2, z: 3, vx: 0, vy: 0, vz: 0, age: 1 }] } });
  T.ok('v2 experiment files still load', n.loadExperimentText(v2file, 'old.json') && n.sim.settings.temperature === 33 && n.sim.bodies[0].Z === 26 && n.meta === null);

  // ---- tutorial
  n.loadPreset('fusion');
  n.openTutorial(0);
  await settle(200);
  T.ok('tutorial opens at step 1', !!document.querySelector('.tut-card') && /Step 1 of/.test(document.querySelector('.tut-progress').textContent));
  n.tutorialGo(1); await settle(200);
  T.ok('tutorial spotlights the Play button', !!document.querySelector('.tut-spot'));
  n.play();
  for (let i = 0; i < 60 && n.tutorial.step < 2; i++) await T.wait(100);
  T.eq('tutorial advances when the user does the step', n.tutorial.step, 2);
  n.closeTutorial(true);
  await settle(300);
  T.ok('finishing the tutorial is remembered', n.prefs.tutorialDone && !document.querySelector('.tut-card'));

  // ---- accessibility
  n.setPref('uiScale', 1.25);
  n.setPref('highContrast', true);
  n.setPref('reducedMotion', true);
  await settle(200);
  const root = document.documentElement;
  T.eq('UI scale applied', getComputedStyle(root).getPropertyValue('--ui-scale').trim(), '1.25');
  T.ok('high contrast and reduced motion classes applied', root.classList.contains('high-contrast') && root.classList.contains('reduced-motion'));
  T.ok('reduced motion disables camera shake', r.reducedMotion === true);
  T.ok('preferences persist in localStorage', JSON.parse(localStorage.getItem('nucleus-engine.prefs')).uiScale === 1.25);
  const sidebarW = document.querySelector('.sidebar.left').getBoundingClientRect().width;
  T.near('panels scale with the UI scale', sidebarW, 318 * 1.25, 3);
  n.setPref('uiScale', 1); n.setPref('highContrast', false); n.setPref('reducedMotion', false);
  n.runDemo('dt');
  for (let k = 0; k < 200 && !n.sim.reactions.length; k++) { n.sim.advance(1 / 60, 1, n.recordStep); n.drainEvents(); }
  await settle(200);
  T.ok('reactions are announced to screen readers', /Fusion/.test(document.querySelector('[aria-live="polite"][role="status"]').textContent));
  T.ok('tabs expose ARIA roles', document.querySelectorAll('[role="tab"]').length === 8 && document.querySelectorAll('[aria-selected="true"]').length === 2);

  // ---- rendering quality settings
  n.setGraphics('high');
  T.ok('MSAA in the post-processing pipeline (High = 4×)', r.dynamic.msaa === 4 || (!r.gpu.webgl2 && r.dynamic.msaa === 0), r.dynamic.msaa);
  T.ok('soft shadows enabled on High', r.renderer.shadowMap.enabled && r.keyLight.castShadow && r.keyLight.shadow.mapSize.x === 2048);
  n.set('shadows', false);
  T.ok('shadows can be turned off', !r.renderer.shadowMap.enabled);
  n.set('shadows', true);
  n.setGraphics('low');
  T.ok('Low preset: no post-processing, no shadows', !r.dynamic.composer && !r.renderer.shadowMap.enabled);
  n.setGraphics('medium');
}
