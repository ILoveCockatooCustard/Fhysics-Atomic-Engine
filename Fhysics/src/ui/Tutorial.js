// Guided interactive tutorial: a spotlight on one control at a time, with a short instruction.
// "Try it" steps complete automatically when the user does the thing; others have a Next button.
// The rest of the app stays fully usable while the tutorial is open (the overlay never blocks it).
import { html, useEffect, useRef, useState } from './lib.js';

export const TUTORIAL_STEPS = [
  { title: 'Welcome to Nucleus Engine', text: 'A sandbox for atoms, nuclei and nuclear reactions. This 2-minute tour shows the essentials — you can leave it at any time and restart it from Environment → Interface.' },
  { target: '.tbtn.play', title: 'Start the simulation', text: 'Everything starts paused. Press Play (or Space) to set the plasma in motion.', done: (c) => c.state === 'playing' },
  { target: '.viewport-host', title: 'Pick a particle', text: 'Click any atom in the 3D view. Drag empty space to orbit, scroll to zoom.', done: (c) => c.selectedId != null, place: 'center' },
  { target: '.sidebar.right', title: 'Inspect it', text: 'The inspector shows its composition, stability, binding energy and motion. The tags tell you what is measured data, an estimate or an illustration.', place: 'left' },
  { target: '.timeline', title: 'Rewind time', text: 'Press B or ⏪ to rewind; , and . step frame by frame. Press Play to continue from any moment.', done: (c) => c.timeline.reviewing, place: 'above' },
  { target: '[data-tab="build"]', title: 'Build your own atom', text: 'The Build tab lets you choose protons, neutrons and electrons freely — even nuclides that do not exist in nature.', done: (c) => c.ui.leftTab === 'build' },
  { target: '[data-quantum]', title: 'Quantum view', text: 'Press Q (or this button) to see electron orbitals — s, p, d and f shapes — instead of the simple shell picture.', done: (c) => c.sim.settings.quantumMode },
  { target: '[data-tab="reactions"]', title: 'Reaction library', text: 'Run one-click demos of real reactions: D–T fusion, uranium fission, α, β and γ decay…', done: (c) => c.ui.rightTab === 'reactions' },
  { target: '[data-tab="presets"]', title: 'Stellar evolution', text: 'Under Presets you will find a guided tour of how stars burn hydrogen, helium and carbon, and why fusion stops at iron.' },
  { title: 'You are ready', text: 'Press ? for all keyboard shortcuts. Experiments can be saved, described with objectives and shared from the 📝 button. Have fun!' },
];

/** Molecular-physics tutorial (shown the first time a molecular mode is opened). */
export const MOL_TUTORIAL_STEPS = [
  { title: 'The Molecular Update', text: 'Version 4.0 adds molecules, chemistry and states of matter next to the nuclear sandbox. This short tour shows the molecular tools.' },
  { target: '.mode-switch', title: 'Simulation modes', text: 'Switch between Nuclear, Molecular, Chemistry and Sandbox here. Each mode has its own tools; the physics models stay separate.' },
  { target: '[data-tab="mbuild"]', title: 'Build molecules', text: 'Open the Build tab.', done: (c) => c.ui.leftTab === 'mbuild' },
  { target: '.mol-toolbar', title: 'Pick a tool', text: 'Choose the Atom tool (or press 2), then click empty space to place a carbon, and click it again to grow bonded atoms. Auto-arrange tidies the shape.', done: (c) => c.mol.tool === 'atom', place: 'above' },
  { target: '[data-tab="mlib"]', title: 'Molecular library', text: 'Water, caffeine, glucose, salt and more — search and add them to the chamber.', done: (c) => c.ui.leftTab === 'mlib' },
  { target: '[data-tab="launch"]', title: 'Launch molecules', text: 'Aim with the mouse, watch the trajectory preview, and fire molecules at each other. Collisions are counted, with their energy transfer.', done: (c) => c.ui.leftTab === 'launch' },
  { target: '.tbtn.play', title: 'Press Play', text: 'Molecules move, vibrate and jiggle (Brownian motion from the heat bath).', done: (c) => c.state === 'playing' },
  { target: '[data-tab="measure"]', title: 'Measure', text: 'Distances, bond angles, temperature, pressure, collision counts and energy graphs — exportable as CSV.', done: (c) => c.ui.rightTab === 'measure' },
  { target: '[data-tab="matter"]', title: 'Matter & crystals', text: 'Melt a solid, watch diffusion and Brownian motion, or build diamond and salt crystals.' },
  { target: '.mode-switch', title: 'Chemistry Laboratory', text: 'Switch to Chemistry to watch balanced reactions rearrange bonds while every atom is conserved.', done: (c) => c.mode === 'chemistry' },
  { title: 'Ready', text: 'Undo with Ctrl+Z, press ? for all shortcuts, and try the challenges in the Goals tab. Everything is illustrative — the help (?) explains what is real and what is simplified.' },
];

export function Tutorial({ ctrl }) {
  const t = ctrl.tutorial;
  const [rect, setRect] = useState(null);
  const cardRef = useRef(null);
  const STEPS = t.kind === 'mol' ? MOL_TUTORIAL_STEPS : TUTORIAL_STEPS;
  const step = STEPS[t.step];
  const done = step && step.done ? step.done(ctrl) : false;

  useEffect(() => {
    if (!t.open || !step) return;
    const el = step.target ? document.querySelector(step.target) : null;
    setRect(el ? el.getBoundingClientRect() : null);
  }, [t.open, t.step, ctrl.version]);

  useEffect(() => { if (t.open && cardRef.current) cardRef.current.focus(); }, [t.open, t.step]);

  // completed "try it" steps advance on their own after a short moment
  useEffect(() => {
    if (!t.open || !done) return;
    const id = setTimeout(() => { if (ctrl.tutorial.step === t.step) ctrl.tutorialGo(t.step + 1); }, 900);
    return () => clearTimeout(id);
  }, [done, t.open, t.step]);

  if (!t.open || !step) return null;
  const last = t.step === STEPS.length - 1;
  let style = { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' };
  if (rect) {
    const W = window.innerWidth, H = window.innerHeight, cw = 340;
    if (step.place === 'left') style = { left: `${Math.max(12, rect.left - cw - 16)}px`, top: `${Math.min(H - 260, rect.top + 60)}px` };
    else if (step.place === 'above') style = { left: `${Math.min(W - cw - 12, Math.max(12, rect.left + rect.width / 2 - cw / 2))}px`, top: `${Math.max(12, rect.top - 220)}px` };
    else if (step.place === 'center') style = { left: `${rect.left + rect.width / 2 - cw / 2}px`, top: `${rect.top + 80}px` };
    else style = { left: `${Math.min(W - cw - 12, Math.max(12, rect.left))}px`, top: `${Math.min(H - 240, rect.bottom + 14)}px` };
  }
  return html`
    <div className="tutorial" aria-live="polite">
      ${rect && html`<div className="tut-spot" style=${{ left: `${rect.left - 6}px`, top: `${rect.top - 6}px`, width: `${rect.width + 12}px`, height: `${rect.height + 12}px` }}></div>`}
      <div className="tut-card" style=${style} ref=${cardRef} tabIndex="-1" role="dialog" aria-label=${`Tutorial step ${t.step + 1}: ${step.title}`}>
        <div className="tut-progress">${t.kind === 'mol' ? 'Molecular tour · ' : ''}Step ${t.step + 1} of ${STEPS.length}</div>
        <h3>${step.title}</h3>
        <p>${step.text}</p>
        ${step.done && html`<div className=${`tut-task ${done ? 'ok' : ''}`}>${done ? '✓ Done!' : 'Try it now — this step continues when you do.'}</div>`}
        <div className="btn-row">
          <button className="btn small" onClick=${() => ctrl.closeTutorial(true)}>${last ? 'Close' : 'Skip tour'}</button>
          ${t.step > 0 && html`<button className="btn small" onClick=${() => ctrl.tutorialGo(t.step - 1)}>Back</button>`}
          <button className="btn small primary" onClick=${() => (last ? ctrl.closeTutorial(true) : ctrl.tutorialGo(t.step + 1))}>${last ? 'Finish' : step.done && !done ? 'Skip step' : 'Next'}</button>
        </div>
      </div>
    </div>`;
}
