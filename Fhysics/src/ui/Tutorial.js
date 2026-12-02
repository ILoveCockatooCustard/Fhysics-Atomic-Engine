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

/** Chemistry Workshop tutorial (shown the first time Chemistry or the Sandbox is opened). */
export const MOL_TUTORIAL_STEPS = [
  { title: 'The Chemistry Workshop', text: 'Molecules, reactions, demonstrations, states of matter and crystals — next to the nuclear sandbox. This short tour shows the essentials.' },
  { target: '.mode-switch', title: 'Three modes', text: 'Nuclear, Chemistry and Sandbox. Each keeps its own workspace; the nuclear and molecular physics models stay separate.' },
  { target: '.sub-select', title: 'Six submodes', text: 'Chemistry has six submodes, each with only its own tools and its own workspace. Open the Compound Builder.', done: (c) => c.wsId === 'builder' },
  { target: '.mol-toolbar', title: 'Build a molecule', text: 'With the Atom tool (2), click empty space to place a carbon, then click it again to grow bonded atoms. Auto-arrange tidies the shape.', done: (c) => c.wsId === 'builder' && c.mol.sim.atomCount() > 1, place: 'above' },
  { target: '[data-send-launch]', title: 'Launch it', text: 'Select your molecule and press "Send to Molecular Physics & launch": it is copied there, ready to be fired at another molecule.', done: (c) => c.wsId === 'molecular' },
  { target: '.sub-select', title: 'Reactions, step by step', text: 'Open the Reaction Laboratory: watch bonds stretch, break and form while a live table counts every atom.', done: (c) => c.wsId === 'reactions' },
  { target: '.demo-bar', title: 'Demonstration controls', text: 'Play, restart, step through the stages (← / →), change the speed, or let the automatic camera follow the action. Cinematic mode adds captions.', place: 'above' },
  { target: '[data-tab="stage"]', title: 'Explain', text: 'The Explain tab gives the step-by-step explanation, the balanced equation, the energy profile and the reactants and products to inspect.', done: (c) => c.ui.rightTab === 'stage' },
  { target: '.sub-select', title: 'Interactive demonstrations', text: 'Photosynthesis, respiration, neutralisation, dissolving, precipitation, crystallisation and evaporation — each in its own environment.' },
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
