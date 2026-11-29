// Keyboard shortcuts and pointer interaction (picking, dragging, throwing, Shift+click, radiation picking).
async (T, n) => {
  const r = n.renderer;
  const key = (k, opts = {}) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k === ' ' ? 'Space' : '', bubbles: true, cancelable: true, ...opts }));
  const canvas = r.renderer.domElement;
  const screenOf = (b) => {
    r.camera.updateMatrixWorld();
    const v = r.camera.position.clone().set(b.x, b.y, b.z).project(r.camera);
    const rect = canvas.getBoundingClientRect();
    return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
  };
  const ptr = (type, p, extra = {}) => canvas.dispatchEvent(new PointerEvent(type, { clientX: p.x, clientY: p.y, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 7, bubbles: true, ...extra }));

  n.loadPreset('fission');
  key(' '); T.eq('Space plays', n.state, 'playing');
  await T.wait(1200);
  key(' '); T.eq('Space pauses', n.state, 'paused');
  key(','); T.ok(', steps back into review mode', n.timeline.reviewing);
  const tBack = n.sim.time;
  key('.'); T.ok('. steps forward', n.sim.time > tBack);
  key('b'); T.eq('B starts rewind playback', n.playback, -1);
  key('b'); T.eq('B again stops it', n.playback, 0);
  key('l'); T.ok('L returns to live', !n.timeline.reviewing);
  key('v'); key('v'); T.eq('V cycles vectors', n.sim.settings.vectorScope, 'all'); key('v');
  key('m'); T.eq('M cycles colour mode', n.sim.settings.colorMode, 'speed'); key('m'); key('m');
  key('g'); T.eq('G toggles gravity', n.sim.settings.gravity, true); key('g');
  key(']'); T.eq('] speeds up', n.sim.settings.speed, 1.5); key('[');
  key('Tab'); T.ok('Tab selects a particle', !!n.selectedBody());
  const nb = n.sim.bodies.filter((b) => b.kind === 'neutron').length; key('n');
  T.eq('N fires a neutron', n.sim.bodies.filter((b) => b.kind === 'neutron').length - nb, 1);
  key('F2'); T.ok('F2 opens the performance monitor', n.perfOpen); key('F2');
  key('c'); T.ok('C enters cinematic mode', n.cinematic); key('Escape'); T.ok('Esc leaves cinematic mode', !n.cinematic);
  key('?'); await T.wait(60); T.ok('? opens the shortcut sheet', !!document.querySelector('.shortcuts')); key('Escape'); await T.wait(60);
  key('p'); await T.wait(60); T.ok('P opens the periodic table', !!document.querySelector('.ptable-drawer')); key('p');
  // v3 shortcuts
  key('q'); T.ok('Q toggles quantum view', n.sim.settings.quantumMode); key('q');
  key('k'); T.ok('K toggles the cloud chamber', n.sim.settings.cloudChamber); key('k');
  key('t'); T.eq('T cycles labels', n.sim.settings.labels, 'element'); key('t'); key('t');
  key('+'); T.eq('+ enlarges particles (visual only)', n.sim.settings.visualScale, 1.25); key('-');
  key('e'); await T.wait(60); T.ok('E opens the experiment editor', !!document.querySelector('.editor')); key('Escape'); await T.wait(60);
  T.ok('Esc closes the editor', !n.editorOpen);
  key('h'); await T.wait(60); T.ok('H opens the tutorial', n.tutorial.open && !!document.querySelector('.tut-card')); key('Escape');
  key('Delete'); T.ok('Delete removes the selection', n.selectedId === null);

  // ---- pointer: pick, drag and throw an atom
  n.loadPreset('collisions');
  n.set('temperature', 0);
  for (const b of n.sim.bodies) { b.vx = b.vy = b.vz = 0; }
  await T.wait(900); // camera reset animation
  const target = n.sim.bodies.filter((b) => b.kind === 'atom').sort((a, b) => b.rA - a.rA)[0];
  const p0 = screenOf(target);
  ptr('pointerdown', p0);
  const picked = n.selectedBody();
  T.ok('click picks an atom', !!picked && picked.kind === 'atom');
  const pb = picked ? [picked.x, picked.y, picked.z] : [0, 0, 0];
  for (let i = 1; i <= 6; i++) { ptr('pointermove', { x: p0.x + i * 18, y: p0.y - i * 6 }); await T.wait(16); }
  ptr('pointerup', { x: p0.x + 108, y: p0.y - 36 });
  if (picked) {
    T.ok('drag moves the atom', Math.hypot(picked.x - pb[0], picked.y - pb[1], picked.z - pb[2]) > 2);
    T.ok('release throws the atom', Math.hypot(picked.vx, picked.vy, picked.vz) > 1 && !picked.dragged);
  }
  const rect = canvas.getBoundingClientRect();
  ptr('pointerdown', { x: rect.left + 5, y: rect.top + 5 }); ptr('pointerup', { x: rect.left + 5, y: rect.top + 5 });
  T.ok('click on empty space deselects', n.selectedId === null);
  const c0 = n.sim.bodies.length;
  const mid = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  ptr('pointerdown', mid, { shiftKey: true }); ptr('pointerup', mid, { shiftKey: true });
  T.eq('Shift+click places an atom', n.sim.bodies.length - c0, 1);

  // ---- pick a β electron in flight
  n.runDemo('co60'); n.state = 'paused';
  for (let i = 0; i < 100; i++) n.sim.stepFixed(1 / 120);
  n.runAutomation(); n.drainEvents();
  for (let i = 0; i < 25; i++) n.sim.stepFixed(1 / 120);
  await T.wait(200);
  const g = n.sim.bodies.find((b) => b.kind === 'electron');
  if (g) { const pg = screenOf(g); ptr('pointerdown', pg); ptr('pointerup', pg); }
  await T.wait(250);
  T.ok('radiation particles can be selected and inspected', g && n.selectedBody() && n.selectedBody().kind === 'electron' && /Electron/.test(document.querySelector('.insp-title b').textContent));
}
