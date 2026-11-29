// v4 rendering reliability and molecular UI: every graphics preset × view style renders finite HDR
// values and a non-black image; the sanitize pass stops NaN from reaching bloom; the 3.0.1 shader
// clamp is still in place; every molecular tab and button works; keyboard and pointer tools.
async (T, n) => {
  const THREE = await import('three');
  const R = n.renderer;
  const lab = n.mol;
  const frames = async (k = 2) => { for (let i = 0; i < k; i++) await new Promise((r) => requestAnimationFrame(r)); };
  const isBad = (h) => ((h >> 10) & 0x1f) === 0x1f; // half float: exponent all ones = Inf / NaN
  const countBad = (rt) => {
    const buf = new Uint16Array(rt.width * rt.height * 4);
    R.renderer.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, buf);
    let bad = 0;
    for (let i = 0; i < buf.length; i++) if (isBad(buf[i])) bad++;
    return bad;
  };
  const sceneBad = () => {
    const sz = R.renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(Math.max(1, sz.x >> 1), Math.max(1, sz.y >> 1), { type: THREE.HalfFloatType });
    R.renderer.setRenderTarget(rt); R.renderer.render(R.scene, R.camera); R.renderer.setRenderTarget(null);
    const bad = countBad(rt);
    rt.dispose();
    return bad;
  };
  const brightness = () => {
    if (R.dynamic.composer) R.dynamic.composer.render(); else R.renderer.render(R.scene, R.camera);
    const gl = R.renderer.getContext();
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let s = 0;
    for (let i = 0; i < px.length; i += 16) s += px[i] + px[i + 1] + px[i + 2];
    return s / (px.length / 16) / 3;
  };

  // ---------------------------------------------------------------- the 3.0.1 shader fix is still there
  const fx = await fetch('/src/render/effects.js').then((r) => r.text());
  T.ok('shockwave shader keeps the clamp before pow() (3.0.1 fix)', fx.includes('clamp(abs(dot(vN, vV)), 0.0, 1.0)'));

  // ---------------------------------------------------------------- every preset × every molecular view
  n.setMode('molecular');
  const styles = [
    { style: 'ballstick', clouds: true, labels: true, lengthLabels: true, angleLabels: true },
    { style: 'spacefill', colorMode: 'temperature', vectors: true, trails: 30 },
    { style: 'wireframe', clouds: true, vectors: true, trails: 20 },
  ];
  const renderBad = [];
  for (const g of ['low', 'medium', 'high', 'ultra']) {
    n.setGraphics(g);
    for (const scene of ['starter', 'chem', 'crystal', 'matter']) {
      if (scene === 'starter') lab.loadStarter();
      else if (scene === 'chem') { lab.loadChem('methane'); for (let i = 0; i < 200 && lab.chem.phase !== 'transition'; i++) lab.step(1 / 60); lab.step(0.9); }
      else if (scene === 'crystal') lab.loadCrystal('nacl', { cells: 2 });
      else lab.loadMatter('brownian');
      for (const v of styles) {
        lab.view = { ...lab.view, clouds: false, labels: false, lengthLabels: false, angleLabels: false, vectors: false, trails: 0, colorMode: 'cpk', ...v };
        lab.measure.atoms = lab.sim.atoms.slice(0, 3).map((a) => a.id);
        lab.setTool('aim');
        R.cancelCamAnim(); R.frameMolecular(lab.sim.box, { animate: false });
        n.state = 'playing';
        await frames(3);
        n.state = 'paused';
        const bad = sceneBad();
        const b = brightness();
        if (bad || !(b > 0.5)) renderBad.push(`${g}/${scene}/${v.style}: nonFinite=${bad} brightness=${b.toFixed(2)}`);
      }
      lab.setTool('select');
    }
  }
  T.ok('all 4 presets × 4 scenes × 3 view styles: finite HDR output and a visible (non-black) image', renderBad.length === 0, renderBad.join(' | '));

  // ---------------------------------------------------------------- sanitize pass: an injected NaN never blacks out the frame
  const nanMat = new THREE.ShaderMaterial({
    uniforms: { uZero: { value: 0 } },
    vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform float uZero; void main() { float x = uZero / uZero; gl_FragColor = vec4(x, x, x, 1.0); }',
  });
  const nanMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.4), nanMat);
  lab.loadStarter();
  R.cancelCamAnim(); R.frameMolecular(lab.sim.box, { animate: false });
  const sanBad = [];
  let injected = 0;
  for (const g of ['medium', 'high', 'ultra']) {
    n.setGraphics(g);
    await frames(2);
    nanMesh.position.copy(R.controls.target);
    nanMesh.quaternion.copy(R.camera.quaternion);
    R.scene.add(nanMesh);
    const raw = sceneBad();
    if (raw > 0) injected++;
    const b = brightness();
    R.scene.remove(nanMesh);
    if (!(b > 0.5)) sanBad.push(`${g}: brightness ${b.toFixed(2)} with ${raw} NaN pixels in the scene`);
  }
  T.ok('sanitize pass: a NaN-producing shader cannot black out the frame on Medium / High / Ultra', sanBad.length === 0, sanBad.join(' | '));
  T.ok('the NaN test really injected NaN pixels (precondition)', injected > 0, `${injected} of 3 presets`);
  T.ok('sanitize pass sits before bloom in the composer', (() => { const p = R.dynamic.composer.passes; const i = p.indexOf(R.dynamic.sanitize), j = p.indexOf(R.dynamic.bloom); return i > 0 && i < j; })());
  n.setGraphics('medium');

  // ---------------------------------------------------------------- mode switch through the UI
  for (const m of ['chemistry', 'sandbox', 'nuclear', 'molecular']) {
    document.querySelector(`[data-mode="${m}"]`).click();
    await frames(1);
    if (n.mode !== m) T.ok(`mode button ${m}`, false);
  }
  T.ok('mode buttons switch between all four modes', n.mode === 'molecular' && document.querySelector('[data-mode="molecular"]').getAttribute('aria-checked') === 'true');
  T.ok('molecular toolbar is shown in Molecular mode', !!document.querySelector('.mol-toolbar'));
  T.ok('nuclear timeline is hidden in Molecular mode', !document.querySelector('.timeline'));

  // ---------------------------------------------------------------- every tab and every button of the molecular panels
  const skip = (b) => b.disabled || /Export|Import|Any element/.test(b.textContent) || b.closest('.tabs') || b.hasAttribute('data-csv');
  const clickAll = async (side, tabs) => {
    let clicked = 0;
    for (const t of tabs) {
      const tb = document.querySelector(`.sidebar.${side} [data-tab="${t}"]`);
      if (!tb) { T.ok(`tab ${t} exists`, false); continue; }
      tb.click();
      await frames(1);
      const n0 = document.querySelectorAll(`.sidebar.${side} .panel-body button`).length;
      for (let i = 0; i < n0; i++) {
        const btns = [...document.querySelectorAll(`.sidebar.${side} .panel-body button`)];
        const b = btns[i];
        if (!b || skip(b)) continue;
        b.click();
        clicked++;
        if (clicked % 8 === 0) await frames(1);
      }
      await frames(1);
      if (!document.querySelector(`.sidebar.${side} .section`)) T.ok(`tab ${t} renders after its buttons were used`, false);
    }
    return clicked;
  };
  n.pause();
  const molClicks = await clickAll('left', ['mbuild', 'mlib', 'launch', 'matter', 'crystal', 'mview']);
  n.pause();
  const rightClicks = await clickAll('right', ['minspect', 'measure', 'goals', 'mlog']);
  n.setMode('chemistry');
  await frames(1);
  const chemClicks = await clickAll('left', ['chem', 'mlib', 'mbuild', 'mview']);
  const chemRight = await clickAll('right', ['chemlog', 'minspect', 'measure', 'goals', 'mlog']);
  n.pause();
  T.ok('every button in the molecular and chemistry panels can be used without errors', molClicks > 60 && chemClicks > 20 && rightClicks > 3 && chemRight > 3,
    `${molClicks} + ${rightClicks} + ${chemClicks} + ${chemRight} buttons clicked`);
  n.setMode('sandbox');
  await frames(1);
  for (const t of ['spawn', 'mlib', 'mbuild', 'launch', 'mview', 'env']) {
    document.querySelector(`.sidebar.left [data-tab="${t}"]`).click();
    await frames(1);
    if (!document.querySelector('.sidebar.left .section')) T.ok(`sandbox tab ${t} renders`, false);
  }
  for (const t of ['inspect', 'minspect', 'measure', 'reactions', 'log']) {
    document.querySelector(`.sidebar.right [data-tab="${t}"]`).click();
    await frames(1);
    if (!document.querySelector('.sidebar.right .section')) T.ok(`sandbox tab ${t} renders`, false);
  }
  T.ok('Sandbox mode shows both the nuclear timeline and the molecular toolbar', !!document.querySelector('.timeline') && !!document.querySelector('.mol-toolbar'));

  // ---------------------------------------------------------------- keyboard and pointer tools
  n.setMode('molecular');
  lab.loadEmpty();
  await frames(2);
  const key = (k, o = {}) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...o }));
  key('2');
  T.eq('key 2 selects the Atom tool', lab.tool, 'atom');
  lab.setElement(6);
  const canvas = R.renderer.domElement;
  const rect = canvas.getBoundingClientRect();
  const at = (fx, fy) => ({ clientX: rect.left + rect.width * fx, clientY: rect.top + rect.height * fy, button: 0, buttons: 1, pointerId: 1, bubbles: true });
  const click = (fx, fy) => { canvas.dispatchEvent(new PointerEvent('pointerdown', at(fx, fy))); canvas.dispatchEvent(new PointerEvent('pointerup', { ...at(fx, fy), buttons: 0 })); };
  R.cancelCamAnim(); R.frameMolecular(lab.sim.box, { animate: false });
  await frames(1);
  click(0.5, 0.5);
  T.eq('Atom tool: clicking empty space places an atom', lab.sim.atomCount(), 1);
  lab.setElement(1);
  await frames(1);
  const a0 = lab.sim.atoms[0];
  const p = new THREE.Vector3(a0.x, a0.y, a0.z).project(R.camera);
  click((p.x + 1) / 2, (1 - p.y) / 2);
  T.eq('Atom tool: clicking an atom grows a bonded atom', lab.sim.molecules[0].bonds.length, 1);
  key('z', { ctrlKey: true });
  T.eq('Ctrl+Z undoes the last edit', lab.sim.atomCount(), 1);
  key('y', { ctrlKey: true });
  T.eq('Ctrl+Y redoes it', lab.sim.atomCount(), 2);
  key('1');
  click((p.x + 1) / 2, (1 - p.y) / 2);
  T.ok('Select tool: clicking an atom selects its molecule', lab.selection.size === 1);
  key('d', { ctrlKey: true });
  T.eq('Ctrl+D duplicates the selection', lab.sim.molecules.length, 2);
  key('Delete');
  T.eq('Delete removes the selected molecule', lab.sim.molecules.length, 1);
  key('6');
  T.eq('key 6 selects the Aim tool', lab.tool, 'aim');
  canvas.dispatchEvent(new PointerEvent('pointermove', { ...at(0.6, 0.45), buttons: 0 }));
  T.ok('aiming with the mouse updates the launch direction', lab.aim.valid && Number.isFinite(lab.aim.dir[0]));
  const before = lab.sim.molecules.length;
  click(0.6, 0.45);
  T.ok('Aim tool: clicking launches a molecule', lab.sim.molecules.length > before);
  n.pause();
  await frames(2);
  T.ok('the trajectory preview is drawn while aiming', R.mol.traj.visible && R.mol.traj.geometry.drawRange.count > 10);
}
