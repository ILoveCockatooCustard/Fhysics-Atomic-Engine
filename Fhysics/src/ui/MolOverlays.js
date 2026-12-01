// Viewport overlays for the molecular modes (tool bar, element legend, reaction card, phase badge),
// the simulation-mode switch for the top bar, and the session-recovery banner.
import { html, useState } from './lib.js';
import { Tag } from './widgets.js';
import { MOL_TOOLS } from '../molecular/molLab.js';
import { MODES } from '../app/controller.js';
import { cpkCSS, symbolOf, elementCounts } from '../molecular/chem.js';
import { ELEMENT_BY_Z } from '../data/elements.js';

export function ModeSwitch({ ctrl }) {
  return html`<div className="mode-switch" role="radiogroup" aria-label="Simulation mode (each mode has its own workspace)">
    ${MODES.map((m) => {
      const paused = ctrl.mode !== m.id && ctrl.workspaces[m.id].state === 'paused';
      return html`<button key=${m.id} role="radio" aria-checked=${ctrl.mode === m.id} data-mode=${m.id}
        className=${`${ctrl.mode === m.id ? 'on' : ''} ${paused ? 'ws-paused' : ''}`} onClick=${() => ctrl.setMode(m.id)}
        title=${`${m.title}${paused ? ' — workspace paused, it continues where you left it' : ''}`}>
        <span className="mode-icon">${m.icon}</span><span className="mode-label">${m.label}</span>${paused && html`<i className="ws-dot" aria-label="paused"></i>`}</button>`;
    })}
  </div>`;
}

const STATE_TEXT = { playing: 'running', paused: 'paused', stopped: 'stopped' };

/** Workspaces popover: status of every mode's workspace, molecule transfer and Clear All. */
export function WorkspacePanel({ ctrl, onClose }) {
  const [confirm, setConfirm] = useState(false);
  const lab = ctrl.workspaces[ctrl.mode].lab;
  const targets = ['molecular', 'chemistry', 'sandbox'].filter((id) => id !== ctrl.mode);
  const [target, setTarget] = useState(targets[0]);
  const t = targets.includes(target) ? target : targets[0];
  const nSel = lab ? lab.selected().length : 0;
  return html`<div className="popover ws-pop" role="dialog" aria-label="Workspaces">
    <div className="ws-head"><b>Workspaces</b><button className="iconbtn small" onClick=${onClose} aria-label="Close">✕</button></div>
    <p className="hint">Each mode keeps its own particles, molecules, demonstrations and settings. Switching pauses the workspace you leave; it continues exactly where it was when you come back.</p>
    <ul className="ws-list">
      ${MODES.map((m) => {
        const s = ctrl.workspaceSummary(m.id);
        const parts = [];
        if (s.particles != null) parts.push(`${s.particles} nuclear particles`);
        if (s.molecules != null) parts.push(`${s.molecules} molecules`);
        if (s.chem) parts.push(s.chem);
        return html`<li key=${m.id} className=${s.active ? 'on' : ''} data-ws=${m.id}>
          <span className="mode-icon">${m.icon}</span>
          <span className="ws-name">${m.label}${s.active ? ' (current)' : ''}</span>
          <span className="ws-state">${s.initialized ? STATE_TEXT[s.state] : 'not opened yet'}</span>
          <span className="ws-info muted">${s.initialized ? parts.join(' · ') || 'empty' : ''}</span>
        </li>`;
      })}
    </ul>
    ${lab && html`<div className="ws-transfer">
      <b>Transfer molecules</b>
      <label className="select-row"><span>To workspace</span>
        <select value=${t} onChange=${(e) => setTarget(e.target.value)} aria-label="Target workspace">
          ${targets.map((id) => html`<option key=${id} value=${id}>${MODES.find((m) => m.id === id).label}</option>`)}
        </select>
      </label>
      <div className="btn-row wrap">
        <button className="btn small primary" data-transfer="copy" disabled=${!nSel} onClick=${() => ctrl.transferMolecules(t)}>Copy ${nSel || ''} selected</button>
        <button className="btn small" data-transfer="move" disabled=${!nSel} onClick=${() => ctrl.transferMolecules(t, { move: true })}>Move selected</button>
        <button className="btn small" data-transfer="all" onClick=${() => ctrl.transferMolecules(t, { all: true })}>Copy all</button>
      </div>
      <p className="hint">Only these buttons ever move molecules between workspaces. Nuclear particles stay in their own world.</p>
    </div>`}
    <div className="ws-clear">
      ${confirm
        ? html`<p className="warn-text">Clear all four workspaces? Every particle, molecule, demonstration and log is removed. This cannot be undone.</p>
          <div className="btn-row">
            <button className="btn small danger" data-confirm-clear onClick=${() => { ctrl.clearAllWorkspaces(); setConfirm(false); }}>Yes, clear all</button>
            <button className="btn small" data-cancel-clear onClick=${() => setConfirm(false)}>Cancel</button>
          </div>`
        : html`<button className="btn small danger" data-clear-all onClick=${() => setConfirm(true)}>Clear all workspaces…</button>`}
    </div>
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
