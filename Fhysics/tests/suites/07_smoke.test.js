// Smoke test: every preset at every graphics level runs, rewinds and stops without errors or NaNs,
// and every panel tab renders.
async (T, n) => {
  const bad = [];
  for (const g of ['low', 'medium', 'high', 'ultra']) {
    n.setGraphics(g);
    for (const p of ['fusion', 'fission', 'decay', 'stellar', 'collisions', 'chamber', 'empty']) {
      n.loadPreset(p);
      n.set('vectorScope', 'all');
      n.set('colorMode', g === 'low' ? 'speed' : 'energy');
      n.set('quantumMode', g === 'high');
      n.set('labels', g === 'ultra' ? 'isotope' : 'off');
      n.play();
      await T.wait(350);
      n.stepBack(); await T.wait(60); n.goLive(); n.stop();
      if (n.sim.bodies.some((b) => !isFinite(b.x) || !isFinite(b.vx))) bad.push(`${g}/${p}`);
    }
  }
  n.set('vectorScope', 'off'); n.set('colorMode', 'natural'); n.set('quantumMode', false); n.set('labels', 'off');
  T.ok('28 preset × graphics combinations run without NaNs', bad.length === 0, bad.join(', '));
  n.setGraphics('medium');
  for (const t of ['Inspect', 'Statistics', 'Reactions', 'Log', 'Spawn', 'Build', 'Presets', 'Environment']) {
    const b = [...document.querySelectorAll('.tabs button')].find((x) => x.textContent.startsWith(t));
    b.click();
    await T.wait(120);
    T.ok(`tab "${t}" renders`, b.getAttribute('aria-selected') === 'true' && document.querySelectorAll('.section').length > 0);
  }
  T.eq('version number', document.querySelector('.ver').textContent, '3.0');
}
