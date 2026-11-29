// Viewport overlays for the molecular modes (tool bar, element legend, reaction card, phase badge),
// the simulation-mode switch for the top bar, and the session-recovery banner.
import { html } from './lib.js';
import { Tag } from './widgets.js';
import { MOL_TOOLS } from '../molecular/molLab.js';
import { MODES } from '../app/controller.js';
import { cpkCSS, symbolOf, elementCounts } from '../molecular/chem.js';
import { ELEMENT_BY_Z } from '../data/elements.js';

export function ModeSwitch({ ctrl }) {
  return html`<div className="mode-switch" role="radiogroup" aria-label="Simulation mode">
    ${MODES.map((m) => html`<button key=${m.id} role="radio" aria-checked=${ctrl.mode === m.id} data-mode=${m.id}
      className=${ctrl.mode === m.id ? 'on' : ''} onClick=${() => ctrl.setMode(m.id)} title=${m.title}>
      <span className="mode-icon">${m.icon}</span><span className="mode-label">${m.label}</span></button>`)}
  </div>`;
}

export function MolToolbar({ ctrl }) {
  const lab = ctrl.mol;
  const tool = MOL_TOOLS.find((t) => t.id === lab.tool);
  return html`<div className=${`mol-toolbar ${ctrl.mode === 'sandbox' ? 'raised' : ''}`} role="toolbar" aria-label="Molecular tools">
    ${MOL_TOOLS.map((t, i) => html`<button key=${t.id} className=${`tl-btn wide ${lab.tool === t.id ? 'on' : ''}`} data-tool=${t.id} onClick=${() => lab.setTool(t.id)} title=${`${t.label} (${i + 1}) — ${t.hint}`}>
      <span>${t.icon}</span><span className="mt-label">${t.label}</span></button>`)}
    <span className="mt-sep"></span>
    <button className="tl-btn" onClick=${() => lab.undo()} disabled=${!lab.undoStack.length} title="Undo (Ctrl+Z)" aria-label="Undo">↶</button>
    <button className="tl-btn" onClick=${() => lab.redo()} disabled=${!lab.redoStack.length} title="Redo (Ctrl+Y)" aria-label="Redo">↷</button>
    <span className="mt-sep"></span>
    <span className="mt-el" title="Element for the Atom tool"><i style=${{ background: cpkCSS(lab.element) }}></i>${symbolOf(lab.element)}</span>
    <span className="mt-el" title="Bond type">${lab.bondOrder === 'ionic' ? '⁺⁻ ionic' : ['—', '=', '≡'][lab.bondOrder - 1]}</span>
    ${lab.tool === 'aim' && html`<button className="tl-live on" onClick=${() => lab.launch()}>🚀 Launch</button>`}
    <span className="mt-hint">${lab.pendingBond != null ? 'Now click the second atom to bond.' : tool ? tool.hint : ''}</span>
  </div>`;
}

export function MolLegend({ ctrl }) {
  const counts = elementCounts(ctrl.mol.sim.atoms.map((a) => a.Z));
  const list = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  if (!list.length) return null;
  return html`<div className=${`legend-box mol-legend ${ctrl.mode === 'sandbox' ? 'raised' : ''}`}>
    ${list.map(([Z, n]) => html`<span key=${Z}><i style=${{ background: cpkCSS(Z), boxShadow: `0 0 6px ${cpkCSS(Z)}` }}></i>${ELEMENT_BY_Z[Z].name} <span className="muted">${n}</span></span>`)}
  </div>`;
}

export function MolModelNote({ onHelp, ctrl }) {
  return html`<div className=${`model-note ${ctrl.mode === 'sandbox' ? 'raised' : ''}`}>
    <${Tag} kind="illu">illustrative<//> simplified molecular model · lengths in Å · time, speed & energy in sim units
    <button className="linkbtn" onClick=${onHelp}>learn more</button>
  </div>`;
}

export function ChemCard({ ctrl }) {
  const chem = ctrl.mol.chem;
  if (!chem || ctrl.mode !== 'chemistry') return null;
  const r = chem.reaction;
  const phaseText = chem.phase === 'approach' ? (ctrl.state === 'playing' ? 'Reactants approaching…' : 'Press Play ▶') : chem.phase === 'transition' ? 'Bonds breaking and forming…' : 'Products formed';
  return html`<div className="chem-card" aria-live="polite">
    <div className="sc-step">Chemical reaction · ${phaseText}</div>
    <div className="chem-eq big">${chem.equation}</div>
    <div className=${r.dH < 0 ? 'exo' : 'endo'}>ΔH ≈ ${r.dH > 0 ? '+' : ''}${r.dH} kJ — ${r.dH < 0 ? 'energy released (exothermic)' : 'energy absorbed (endothermic)'}</div>
    ${chem.result && html`<div className="ok-text">${chem.result.conserved ? '✓ All atoms conserved' : '✗ Atom counts differ'}</div>`}
  </div>`;
}

export function MatterBadge({ ctrl }) {
  const lab = ctrl.mol;
  if (lab.scene.kind !== 'matter' || !lab.matter) return null;
  const p = lab.matter.phase;
  return html`<div className="chem-card matter">
    <div className="sc-step">States of matter</div>
    <div className="chem-eq big">${p ? p.label : '…'}</div>
    <div className="muted">T = ${lab.sim.temperature().toFixed(0)} K* → target ${lab.sim.targetTemperature().toFixed(0)} K*</div>
    ${lab.sim.partition && html`<button className="btn small primary" onClick=${() => lab.removePartition()}>Remove partition</button>`}
  </div>`;
}

export function RecoveryBanner({ ctrl }) {
  const r = ctrl.recovery;
  if (!r) return null;
  return html`<div className="recovery" role="alert">
    <span>An automatically saved session from <b>${r.savedAt.slice(0, 16).replace('T', ' ')}</b> (${r.mode} mode) is available.</span>
    <button className="btn small primary" onClick=${() => ctrl.restoreRecovery()}>Restore</button>
    <button className="btn small" onClick=${() => ctrl.dismissRecovery()}>Dismiss</button>
  </div>`;
}
