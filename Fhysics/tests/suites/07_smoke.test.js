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
  T.eq('version number', document.querySelector('.ver').textContent, '4.0.0');
  // version status page: button in the top bar, and a well-formed versions.json
  const vbtn = document.querySelector('[data-version-status]');
  T.ok('top bar links to the version status page', vbtn && vbtn.getAttribute('href') === 'versions.html');
  const vdata = await fetch('versions.json', { cache: 'no-cache' }).then((r) => r.json()).catch(() => null);
  const STATUSES = ['recommended', 'outdated', 'known-bugs', 'upcoming'];
  const vbad = !vdata || !Array.isArray(vdata.versions) || !vdata.versions.length ? ['unreadable'] : vdata.versions.filter((v) =>
    typeof v.version !== 'string' || !STATUSES.includes(v.status) || (v.date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(v.date))
    || !Array.isArray(v.changelog) || !Array.isArray(v.knownIssues)).map((v) => v.version);
  T.ok('versions.json is valid (status, date, changelog, known issues)', vbad.length === 0, vbad.join(', '));
  const vpage = await fetch('versions.html').then((r) => r.ok).catch(() => false);
  T.ok('versions.html is served', vpage);
}
