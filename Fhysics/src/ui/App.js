// Root component: layout, 3D viewport, overlays, keyboard shortcuts, file loading, cinematic mode.
import { html, useEffect, useRef, useState, useCallback, useController } from './lib.js';
import { TopBar } from './TopBar.js';
import { LeftPanel } from './LeftPanel.js';
import { RightPanel } from './RightPanel.js';
import { PeriodicTable } from './PeriodicTable.js';
import { TimelineBar } from './Timeline.js';
import { PerfHUD, ColorLegend, Toast, CinematicHUD, ShortcutsModal } from './Overlays.js';
import { ScaleHUD } from './Quantum.js';
import { StellarCard } from './Stellar.js';
import { ExperimentEditor, ObjectivesCard } from './ExperimentEditor.js';
import { Tutorial } from './Tutorial.js';
import { VERSION } from '../app/controller.js';
import { nuclideLabel, ELEMENT_BY_Z } from '../data/elements.js';
import { Tag } from './widgets.js';
import { MolToolbar, MolLegend, MolModelNote, ChemCard, MatterBadge, RecoveryBanner, toolsFor } from './MolOverlays.js';
import { DemoBar } from './ChemWorkshop.js';
import { MOL_TOOLS } from '../molecular/molLab.js';

// keys that only make sense for the nuclear simulation (ignored in Molecular / Chemistry mode)
const NUCLEAR_ONLY = new Set(['b', 'l', ',', 'ArrowLeft', 'ArrowRight', 'Home', 'n', 'v', 'q', 'z', 'k', 'f', '+', '=', '-', '_', 'Tab']);

/** Molecular-mode shortcuts. Returns true when the key was handled. */
function molKey(ctrl, e) {
  const lab = ctrl.mol;
  const k = e.key;
  const ctrlKey = e.ctrlKey || e.metaKey;
  if (ctrlKey) {
    const l = k.toLowerCase();
    if (l === 'z' && !e.shiftKey) { e.preventDefault(); lab.undo(); return true; }
    if (l === 'y' || (l === 'z' && e.shiftKey)) { e.preventDefault(); lab.redo(); return true; }
    if (l === 'c') { if (!lab.selection.size) return false; e.preventDefault(); lab.copySelection(); return true; }
    if (l === 'v') { if (!lab.clipboard) return false; e.preventDefault(); lab.paste(); return true; }
    if (l === 'd') { e.preventDefault(); lab.duplicateSelection(); return true; }
    if (l === 'a') { e.preventDefault(); lab.selectAll(); return true; }
    return false;
  }
  if (e.altKey) return false;
  if (/^[1-6]$/.test(k)) {
    const t = MOL_TOOLS[+k - 1];
    if (toolsFor(ctrl).includes(t)) lab.setTool(t.id);
    else ctrl.showToast(`The ${t.label} tool is in the ${['atom', 'bond', 'erase'].includes(t.id) ? 'Compound Builder' : 'Molecular Physics'} submode.`);
    return true;
  }
  if (lab.demo && ctrl.molOnly() && !e.shiftKey) {
    if (k === 'ArrowRight') { e.preventDefault(); lab.nextStage(); return true; }
    if (k === 'ArrowLeft') { e.preventDefault(); lab.prevStage(); return true; }
    if (k === 'Home') { lab.restartDemo(); return true; }
  }
  if ((k === 'Delete' || k === 'Backspace') && lab.selection.size) { lab.deleteSelection(); return true; }
  if (k === 'Escape' && (lab.selection.size || lab.pendingBond != null || lab.measure.atoms.length) && !ctrl.editorOpen && !ctrl.tutorial.open) {
    lab.measure.atoms = []; lab.clearSelection(); return true;
  }
  if (!ctrl.molOnly()) return false; // in Sandbox the remaining keys keep their nuclear meaning
  if (k === 'm' || k === 'M') { lab.setTool('measure'); return true; }
  if (k === 't' || k === 'T') { lab.setView('labels', !lab.view.labels); ctrl.showToast(`Element labels ${lab.view.labels ? 'on' : 'off'}`); return true; }
  if (k === 'g' || k === 'G') { lab.setSetting('gravity', !lab.sim.settings.gravity); return true; }
  if (k === 'Enter' && lab.tool === 'aim') { lab.launch(); return true; }
  return false;
}

const RAD_LABEL = { electron: 'e⁻', positron: 'e⁺', gamma: 'γ', neutrino: 'ν', neutron: 'n' };

function Viewport({ ctrl }) {
  const hostRef = useRef(null);
  const labelRef = useRef(null);
  const layerRef = useRef(null);
  useEffect(() => {
    ctrl.attach(hostRef.current, labelRef.current, layerRef.current);
    return () => ctrl.detach();
  }, [ctrl]);
  const sel = ctrl.selectedBody();
  let label = null;
  if (sel) {
    if (sel.kind === 'atom') label = nuclideLabel(sel.Z, sel.A, sel.isomer) + (sel.q ? ` ${sel.q > 0 ? '+' : ''}${sel.q}` : '');
    else label = RAD_LABEL[sel.kind] || sel.kind;
    if (ctrl.sim.settings.vectorScope !== 'off' || ctrl.sim.settings.colorMode !== 'natural') {
      label += `  ${Math.hypot(sel.vx, sel.vy, sel.vz).toFixed(1)} u/s`;
    }
  }
  return html`
    <div className="viewport-host" ref=${hostRef} aria-label="3D simulation view. Click a particle to select it; Tab cycles through particles.">
      <div className="label-layer" ref=${layerRef} aria-hidden="true"></div>
      <div className="sel-label" ref=${labelRef}>${label}</div>
    </div>`;
}

function StateBadge({ ctrl }) {
  const st = ctrl.state;
  const tl = ctrl.timeline;
  let cls = st, text;
  if (ctrl.replay) {
    cls = 'review';
    const r = ctrl.replay;
    text = `⟲ DETERMINISTIC REPLAY — step ${r.i} / ${r.run.steps} · seed ${r.run.seed}`;
  } else if (tl.reviewing) {
    cls = 'review';
    text = ctrl.playback < 0 ? '◀◀ REWINDING' : ctrl.playback > 0 ? 'REPLAYING ▶▶' : `REVIEW — frame ${Math.round(tl.pos) + 1}/${tl.length} · Play resumes here`;
  } else {
    text = st === 'playing' ? `RUNNING · ${ctrl.speedValue().toFixed(ctrl.speedValue() < 1 ? 2 : 1)}×${ctrl.timeScale < 0.99 ? ' · SLOW-MO' : ''}${ctrl.molecularActive() && ctrl.mol.sim.lagging ? ' · heavy scene (slowed)' : ''}`
      : st === 'paused' ? 'PAUSED' : 'STOPPED — press Play to start';
  }
  const t = ctrl.molOnly() ? ctrl.mol.sim.time : ctrl.sim.time;
  return html`<div className=${`state-badge ${cls}`}><span className="dot"></span>${text}<span className="t">t = ${t.toFixed(2)} s</span>
    ${ctrl.demo?.title ? html`<span className="demo-tag">demo: ${ctrl.demo.title}</span>` : null}</div>`;
}

function Legend() {
  const items = [
    ['#ff3b30', 'Proton'], ['#3b6dff', 'Neutron'], ['#6ff4ff', 'Electron / cloud'],
    ['#ffe14d', 'α particle (⁴He)'], ['#40f2ff', 'β⁻ electron'], ['#ff66d9', 'β⁺ positron'], ['#8cff59', 'γ photon'], ['#bfbfcc', 'Neutrino'],
  ];
  return html`<div className="legend-box">
    ${items.map(([c, l]) => html`<span key=${l}><i style=${{ background: c, boxShadow: `0 0 8px ${c}` }}></i>${l}</span>`)}
  </div>`;
}

function HelpModal({ onClose, onShortcuts }) {
  return html`
    <div className="modal-back" onClick=${onClose}>
      <div className="modal" onClick=${(e) => e.stopPropagation()}>
        <header><h2>Nucleus Engine ${VERSION} — guide & physics model</h2><button className="iconbtn" onClick=${onClose} aria-label="Close">✕</button></header>
        <div className="modal-body">
          <h3>New in 4.1 — the Chemistry Workshop</h3>
          <ul>
            <li><b>Three modes</b> (top bar): Nuclear, Chemistry and Sandbox. <b>Chemistry</b> has six submodes, chosen with the tiles at the top of the left panel: <b>Molecular Physics</b> (launcher, collisions, heat bath), <b>Compound Builder</b> (build, check and save molecules), <b>Reaction Laboratory</b>, <b>Interactive Demonstrations</b>, <b>States of Matter</b> and <b>Crystallography</b>. Each shows only its own tools.</li>
            <li>Every submode is its <b>own workspace</b>: switching pauses the one you leave and restores it exactly. Molecules only move between workspaces when you transfer them — e.g. build a molecule, press <b>Send to Molecular Physics & launch</b>, and fire it at another molecule.</li>
            <li><b>Reaction Laboratory</b>: each of the ten reactions plays in stages — reactants meet, take up activation energy, bonds stretch and snap, atoms move to new partners, new bonds grow, energy is released or absorbed. Each has its own energy source (spark, burner, catalyst, UV light, electrodes, lightning, sunlight…), a live balanced equation and a live atom count.</li>
            <li><b>Interactive Demonstrations</b>: photosynthesis in a chloroplast, respiration in a cell, neutralisation with an indicator, dissolving salt, precipitation, crystallisation and evaporation — simplified, predefined representations with their own environments and controls.</li>
            <li><b>Demonstration controls</b> (bar at the bottom): restart, previous / next stage (<kbd>←</kbd> / <kbd>→</kbd>), play / pause, a progress bar you can click, speed, automatic camera, cinematic mode, sound and effect intensity.</li>
          </ul>
          <h3>New in 4.0 — the Molecular Update</h3>
          <ul>
            <li><b>Simulation modes</b>: nuclear and molecular physics are separate models: in the Sandbox they share the view but do not interact. The Workspaces button next to the modes shows every workspace and lets you copy or move molecules between them, or clear them all.</li>
            <li><b>Molecular builder</b>: place atoms of any element, bond them (single, double, triple or ionic), move and rotate them, Auto-arrange into VSEPR geometries, undo / redo, copy / paste / duplicate, save to My molecules, export and import JSON. Formula and molecular mass update live. Valence checks flag unusual structures — passing them does <b>not</b> mean a molecule is stable or exists.</li>
            <li><b>Library</b> of molecules (water to caffeine, NaCl as formula unit and lattice), <b>launcher</b> with trajectory preview, <b>states of matter</b>, <b>crystal structures</b>, <b>measuring instruments</b> with CSV export, <b>challenges</b> and automatic session <b>recovery</b>.</li>
            <li><b>Reaction Laboratory</b>: predefined, balanced textbook reactions. Bonds break and form while every atom is kept; ΔH values are literature data. The engine does not predict reactions.</li>
          </ul>
          <h3>Molecular model <${Tag} kind="illu">illustrative<//></h3>
          <ul>
            <li>Lengths are real ångström: bond lengths from covalent radii (shorter for double / triple bonds), bond angles from VSEPR (lone pairs give water 104.5° and ammonia 107°), atom sizes from van der Waals radii, colours from the CPK scheme, masses from standard atomic weights <${Tag} kind="data">data<//>.</li>
            <li>Dynamics are simplified: harmonic bond and angle springs, softened Lennard-Jones contacts, softened Coulomb forces between ions, impulse collisions with adjustable elasticity (momentum always conserved), and a Langevin heat bath for Brownian motion. Bonds can vibrate but never break outside the reaction demonstrations.</li>
            <li>Time is slowed enormously (real bond vibrations take ~10 femtoseconds), so speeds, energies, pressures and temperatures are simulation units. Temperatures are "illustrative kelvin" (K*, k<sub>B</sub> = 1 sim unit); the states-of-matter particles melt near 200 K*.</li>
            <li>Reaction demonstrations and interactive demonstrations follow a scripted path: the stages, the order in which bonds break, paths, timing, speeds and the environmental controls are illustrative. Real reactions proceed through intermediate steps, need suitable conditions and are often slow; nothing here describes how to carry them out.</li>
          </ul>
          <h3>New in 3.0</h3>
          <ul>
            <li><b>Quantum view</b> (<kbd>Q</kbd>): electron clouds sampled from s, p, d and f orbitals. The angular shapes are exact; radial parts are hydrogen-like <${Tag} kind="est">approximation<//>. Electron configurations follow the Madelung rule plus the known exceptions (Cr, Cu, Pd, Au, …).</li>
            <li><b>Microscope</b> (<kbd>Z</kbd>): smooth zoom from the chamber to one atom and into its nucleus. The scale panel quotes real sizes; the drawing is not to scale <${Tag} kind="illu">illustrative<//>.</li>
            <li><b>Cloud chamber</b> (<kbd>K</kbd>): charged particles leave condensation tracks whose density follows the z²/v² ionisation trend. γ rays, neutrinos and neutrons leave no track of their own, as in a real chamber. Track wobble and droplet look are illustrative.</li>
            <li><b>Stellar evolution</b> (Presets tab): guided stages from the pp chain to neutron capture, with approximate real temperatures and durations clearly separated from the illustrative on-screen plasma.</li>
            <li><b>Deterministic replay</b>: physics randomness uses a seeded generator; replaying a run reproduces it bit for bit and verifies it with a state hash.</li>
            <li><b>Experiment editor</b> (<kbd>E</kbd>), <b>labels</b> (<kbd>T</kbd>), <b>visual particle size</b> (<kbd>+</kbd>/<kbd>−</kbd>, drawing only), <b>screenshots</b> (<kbd>Shift+S</kbd>), <b>tutorial</b> (<kbd>H</kbd>) and accessibility options (Environment tab).</li>
          </ul>
          <h3>Controls</h3>
          <ul>
            <li><b>Orbit</b>: left-drag on empty space · <b>Pan</b>: right-drag · <b>Zoom</b>: mouse wheel</li>
            <li><b>Select</b>: click any particle (atoms, neutrons and radiation) · <b>Move / throw</b>: drag an atom · <b>Focus</b>: double-click</li>
            <li><b>Place atom</b>: <kbd>Shift</kbd> + click · <b>Delete</b>: <kbd>Del</kbd> · <button className="linkbtn" onClick=${onShortcuts}>all keyboard shortcuts</button></li>
            <li><b>Stop</b> returns the scene to how it was when you pressed Play. <b>Reset</b> reloads the current preset.</li>
            <li><b>Timeline</b> (bottom bar): rewind, step frame by frame and scrub through the last ~30–60 s. Pressing Play while reviewing the past continues from that frame.</li>
            <li><b>Save / Load</b> (top right) stores the whole experiment — particles, settings, statistics, reaction history and camera — in a JSON file. You can also drop a file on the scene.</li>
          </ul>
          <h3>What is quantitative <${Tag} kind="data">data<//> <${Tag} kind="est">estimate<//></h3>
          <ul>
            <li>Element data, isotope half-lives and decay modes come from rounded literature values.</li>
            <li>Fusion Q-values are tabulated (e.g. D + T → ⁴He + n releases 17.59 MeV). Fission Q-values (~170–190 MeV) and isotope masses come from the semi-empirical (Weizsäcker) mass formula, with measured binding energies for light nuclei.</li>
            <li>Ordinary collisions conserve momentum exactly. The elasticity slider sets the coefficient of restitution.</li>
            <li>Conservation of charge and nucleon number: every reaction keeps the total of protons + neutrons.</li>
            <li>The <b>reaction library</b> uses the same tables, so its equations and Q-values match what the simulation does.</li>
            <li>The <b>atom builder</b> shows measured data for tabulated isotopes; anything else is labelled as an estimate.</li>
          </ul>
          <h3>What is illustrative <${Tag} kind="illu">illustrative<//></h3>
          <ul>
            <li><b>Scale</b>: nuclei are drawn about 10⁴–10⁵ times larger relative to their atoms than they really are, so you can see them.</li>
            <li><b>Electrons</b>: the probability clouds are sampled from hydrogen-like s/p orbital shapes and shells. The orbiting dots are a visual aid; real electrons do not have orbits.</li>
            <li><b>Decay clock</b>: real half-lives span 10⁻²¹ s to 10¹⁹ years, so they are log-compressed into seconds. A shorter half-life always decays faster on screen.</li>
            <li><b>Temperature, speeds and energies</b> are in simulation units. Reaction energies are compressed so the products stay on screen. Speed / energy colours and the energy histogram use the same sim units.</li>
            <li><b>Force vectors</b> show the sum of the model forces (softened Coulomb, plasma confinement, gravity). Contact impulses are instantaneous and are not drawn. Arrow length grows with the logarithm of the acceleration.</li>
            <li><b>Fusion probability</b> uses a simplified Gamow tunnelling factor exp(−√(B/E)) with an illustrative barrier ∝ Z₁Z₂, times an illustrative relative cross-section.</li>
            <li><b>Demo mode</b> (reaction library): the two reactants are aimed head-on and their reaction is guaranteed on contact. In real matter, almost every encounter just scatters.</li>
            <li><b>Plasma confinement</b> (fusion & stellar presets) is a central restoring force on ions standing in for a magnetic bottle or a star's gravity. It only acts on charged particles, so the neutrons that fusion produces escape.</li>
            <li><b>Electrostatic force</b> is a softened Coulomb law between ions (charge = Z − electrons). Neutral atoms collide via their electron clouds unless the impact is energetic enough to penetrate them or knock electrons off (impact ionisation).</li>
            <li><b>Rewind</b>: keyframes are exact copies of the simulation; positions between keyframes are interpolated for smooth playback. Resuming from the past re-simulates from the stored random-number state, so it repeats the original run unless you change something.</li>
            <li>Nuclides that are not in the table get a heuristic decay mode and half-life (valley-of-stability and Viola–Seaborg estimates), shown with an "estimate" tag.</li>
          </ul>
          <h3>Things to try</h3>
          <ul>
            <li>Open <b>Reactions → Reaction library</b> and run the D–T, Chadwick or U-235 demos. Then rewind with <kbd>B</kbd> and step through the moment of the reaction with <kbd>,</kbd> and <kbd>.</kbd>.</li>
            <li>Load <b>Heavy nucleus fission</b>, press Play and watch the neutron population grow. Then turn off neutron-reflecting walls and compare.</li>
            <li>In <b>Collision sandbox</b>, colour by kinetic energy (<kbd>M</kbd>) and show all vectors (<kbd>V</kbd>): energy flows between atoms in every collision while the total momentum stays the same.</li>
            <li>Build ⁸Be (4p, 4n) in the <b>Build</b> tab and watch it split into two α particles. Then try a neutron-rich isotope far from the valley.</li>
            <li>Spawn ¹⁰B atoms among U-235: boron absorbs neutrons (control rods!).</li>
          </ul>
        </div>
      </div>
    </div>`;
}

export function App({ ctrl }) {
  useController(ctrl);
  const [tableOpen, setTableOpen] = useState(() => new URLSearchParams(window.location.search).get('table') === '1');
  const [help, setHelp] = useState(false);
  const [keys, setKeys] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef(null);

  const onSelectElement = useCallback((Z) => {
    // in the molecular modes the periodic table picks the element for the Atom tool
    if (ctrl.molOnly() || (ctrl.mode === 'sandbox' && ctrl.ui.leftTab === 'mbuild')) { ctrl.mol.setElement(Z); return; }
    const el = ELEMENT_BY_Z[Z];
    const iso = el.isotopes[0];
    ctrl.setSelection({ Z, A: iso.A, isomer: iso.isomer });
  }, [ctrl]);
  const closeTable = useCallback(() => setTableOpen(false), []);
  const openLoad = useCallback(() => fileRef.current && fileRef.current.click(), []);

  // leaving browser fullscreen (Esc) also leaves cinematic mode
  useEffect(() => {
    const onFs = () => { if (!document.fullscreenElement && ctrl.cinematic) ctrl.setCinematic(false); };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, [ctrl]);

  useEffect(() => {
    const onKey = (e) => {
      const tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea') {
        if (e.key === 'Escape') e.target.blur();
        return;
      }
      const k = e.key;
      const ctrlKey = e.ctrlKey || e.metaKey;
      if (ctrl.molecularActive()) {
        if (molKey(ctrl, e)) return;
        if (ctrl.molOnly() && NUCLEAR_ONLY.has(k.length === 1 ? k.toLowerCase() : k)) return;
      }
      if (ctrlKey && (k === 's' || k === 'S')) { e.preventDefault(); ctrl.saveExperiment(); return; }
      if (ctrlKey && (k === 'o' || k === 'O')) { e.preventDefault(); openLoad(); return; }
      if (ctrlKey || e.altKey) return;
      if (e.code === 'Space') { e.preventDefault(); ctrl.togglePlay(); }
      else if (k === 'Delete' || k === 'Backspace') ctrl.deleteSelected();
      else if (k === '.') ctrl.stepFrame();
      else if (k === ',') ctrl.stepBack();
      else if (k === 'ArrowRight') { e.preventDefault(); if (e.shiftKey) ctrl.jump(-1); else ctrl.stepFrame(); }
      else if (k === 'ArrowLeft') { e.preventDefault(); if (e.shiftKey) ctrl.jump(1); else ctrl.stepBack(); }
      else if (k === 'Home') ctrl.seekPos(0);
      else if (k === 'b' || k === 'B') ctrl.startPlayback(-1);
      else if (k === 'l' || k === 'L') ctrl.goLive();
      else if (k === 'r' || k === 'R') ctrl.reset();
      else if (k === 'p' || k === 'P') setTableOpen((v) => !v);
      else if (k === 'f' || k === 'F') ctrl.toggleFollow();
      else if (k === 'g' || k === 'G') ctrl.set('gravity', !ctrl.sim.settings.gravity);
      else if (k === 'n' || k === 'N') ctrl.fire('slowNeutron');
      else if (k === 'v' || k === 'V') { const v = ctrl.cycle('vectorScope', ['off', 'selected', 'all']); ctrl.showToast(`Vectors: ${v === 'off' ? 'off' : v === 'all' ? 'all particles' : 'selected particle'}`); }
      else if (k === 'm' || k === 'M') { const v = ctrl.cycle('colorMode', ['natural', 'speed', 'energy']); ctrl.showToast(`Colour by: ${v === 'natural' ? 'protons / neutrons' : v === 'speed' ? 'speed' : 'kinetic energy'}`); }
      else if (k === 'c' || k === 'C') ctrl.setCinematic(!ctrl.cinematic);
      else if (k === 'q' || k === 'Q') { ctrl.set('quantumMode', !ctrl.sim.settings.quantumMode); ctrl.showToast(`Quantum view ${ctrl.sim.settings.quantumMode ? 'on: s, p, d, f orbitals' : 'off'}`); }
      else if (k === 'z' || k === 'Z') ctrl.cycleViewScale();
      else if (k === 'k' || k === 'K') { ctrl.set('cloudChamber', !ctrl.sim.settings.cloudChamber); ctrl.showToast(`Cloud chamber ${ctrl.sim.settings.cloudChamber ? 'on' : 'off'}`); }
      else if (k === 't' || k === 'T') { const v = ctrl.cycle('labels', ['off', 'element', 'isotope']); ctrl.showToast(`Labels: ${v}`); }
      else if (k === 'S' && e.shiftKey) ctrl.screenshot({});
      else if (k === 'e' || k === 'E') ctrl.setEditorOpen(true);
      else if (k === 'h' || k === 'H') ctrl.openTutorial(0);
      else if (k === '+' || k === '=') ctrl.set('visualScale', Math.min(3, +(ctrl.sim.settings.visualScale + 0.25).toFixed(2)));
      else if (k === '-' || k === '_') ctrl.set('visualScale', Math.max(0.5, +(ctrl.sim.settings.visualScale - 0.25).toFixed(2)));
      else if (k === 'F2' || k === '`') { e.preventDefault(); ctrl.togglePerf(); }
      else if (k === '?') setKeys((v) => !v);
      else if (k === '[') ctrl.setSpeed(Math.max(0.1, +(ctrl.speedValue() / 1.5).toPrecision(2)));
      else if (k === ']') ctrl.setSpeed(Math.min(10, +(ctrl.speedValue() * 1.5).toPrecision(2)));
      else if (k === 'Tab' && (tag === 'body' || tag === 'canvas')) { e.preventDefault(); ctrl.cycleSelection(e.shiftKey ? -1 : 1); }
      else if (k === 'Escape') {
        if (ctrl.editorOpen) ctrl.setEditorOpen(false);
        else if (ctrl.tutorial.open) ctrl.closeTutorial(true);
        else if (help || keys) { setHelp(false); setKeys(false); }
        else if (ctrl.cinematic) ctrl.setCinematic(false);
        else ctrl.select(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ctrl, help, keys, openLoad]);

  const onDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) ctrl.loadExperimentFile(f);
  };
  const onDragOver = (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) { e.preventDefault(); setDragOver(true); }
  };

  return html`
    <div className=${`app ${ctrl.cinematic ? 'cinematic' : ''}`}>
      <${TopBar} ctrl=${ctrl} onHelp=${() => setHelp(true)} onShortcuts=${() => setKeys(true)} onLoad=${openLoad} />
      <${LeftPanel} ctrl=${ctrl} tableOpen=${tableOpen} onOpenTable=${() => setTableOpen((v) => !v)} />
      <main className="viewport" onDrop=${onDrop} onDragOver=${onDragOver} onDragLeave=${() => setDragOver(false)}>
        <${Viewport} ctrl=${ctrl} />
        ${ctrl.cinematic
          ? html`<${CinematicHUD} ctrl=${ctrl} />`
          : html`
            <${StateBadge} ctrl=${ctrl} />
            ${!ctrl.perfOpen && html`<div className="vp-hint">${ctrl.molOnly()
              ? html`Drag empty space: orbit · Right-drag: pan · Wheel: zoom · <kbd>1</kbd>–<kbd>6</kbd> tools · <kbd>Ctrl+Z</kbd> undo · <kbd>?</kbd> shortcuts`
              : html`Drag: orbit · Right-drag: pan · Wheel: zoom · Shift+click: place atom · <kbd>?</kbd> shortcuts`}</div>`}
            ${ctrl.nuclearActive() && html`
              <${Legend} />
              <div className=${`model-note ${ctrl.mode === 'sandbox' ? 'sandbox' : ''}`}>
                <${Tag} kind="data">data<//> quantitative · <${Tag} kind="est">estimate<//> SEMF / heuristic · <${Tag} kind="illu">illustrative<//> visual model
                <button className="linkbtn" onClick=${() => setHelp(true)}>learn more</button>
              </div>
              <${ColorLegend} ctrl=${ctrl} />
              <${ScaleHUD} ctrl=${ctrl} />
              <${StellarCard} ctrl=${ctrl} />`}
            ${ctrl.molOnly() && html`<${MolLegend} ctrl=${ctrl} /><${MolModelNote} ctrl=${ctrl} onHelp=${() => setHelp(true)} />`}
            ${ctrl.molecularActive() && html`<${MolToolbar} ctrl=${ctrl} /><${ChemCard} ctrl=${ctrl} /><${MatterBadge} ctrl=${ctrl} />`}
            ${ctrl.molOnly() && ctrl.mol.demo && html`<${DemoBar} ctrl=${ctrl} />`}
            ${!ctrl.stellar && ctrl.mode === 'nuclear' && html`<${ObjectivesCard} ctrl=${ctrl} />`}
            ${tableOpen && html`<div className="ptable-drawer"><${PeriodicTable} selectedZ=${ctrl.molOnly() ? ctrl.mol.element : ctrl.selection.Z} onSelect=${onSelectElement} onClose=${closeTable} /></div>`}
            ${ctrl.nuclearActive() && html`<${TimelineBar} ctrl=${ctrl} tableOpen=${tableOpen} onOpenTable=${() => setTableOpen((v) => !v)} />`}
            <${RecoveryBanner} ctrl=${ctrl} />`}
        ${ctrl.perfOpen && html`<${PerfHUD} ctrl=${ctrl} />`}
        <${Toast} ctrl=${ctrl} />
        ${dragOver && html`<div className="drop-zone">Drop a Nucleus Engine experiment (.json) to load it</div>`}
      </main>
      <${RightPanel} ctrl=${ctrl} />
      <input type="file" accept=".json,application/json" ref=${fileRef} style=${{ display: 'none' }}
        onChange=${(e) => { const f = e.target.files[0]; if (f) ctrl.loadExperimentFile(f); e.target.value = ''; }} />
      ${help && html`<${HelpModal} onClose=${() => setHelp(false)} onShortcuts=${() => { setHelp(false); setKeys(true); }} />`}
      ${keys && html`<${ShortcutsModal} onClose=${() => setKeys(false)} />`}
      ${ctrl.editorOpen && html`<${ExperimentEditor} ctrl=${ctrl} onClose=${() => ctrl.setEditorOpen(false)} />`}
      <${Tutorial} ctrl=${ctrl} />
      <div className="sr-only" aria-live="polite" role="status">${ctrl.announcement.text}</div>
    </div>`;
}
