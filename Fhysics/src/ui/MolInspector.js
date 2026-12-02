// Right-panel tabs for the molecular modes: Inspect, Measure (virtual instruments + CSV export),
// chemical reaction history and challenges.
import { html } from './lib.js';
import { Section, Tag } from './widgets.js';
import { LineChart, SERIES_COLORS } from './Charts.js';
import { symbolOf, superscriptCharge, cpkCSS } from '../molecular/chem.js';
import { comVelocity, comKE } from '../molecular/molecule.js';
import { ConservationTable } from './MolPanels.js';

const f = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '—');

function AtomCard({ lab, atom }) {
  const info = lab.atomInfo(atom);
  if (!info) return null;
  const fixed = atom.mol.frozen;
  return html`<${Section} title="Selected atom" badge=${`${info.symbol}${superscriptCharge(info.charge)}`}>
    <div className="kv-grid">
      <div className="kv"><span>Element</span><b><i className="swatch" style=${{ background: cpkCSS(info.Z) }}></i>${info.symbol} (Z = ${info.Z})</b></div>
      <div className="kv"><span>Atomic mass</span><b>${info.mass.toFixed(3)} u</b></div>
      <div className="kv"><span>Formal charge</span><b>${info.charge > 0 ? '+' : ''}${info.charge}</b></div>
      <div className="kv"><span>Speed</span><b>${f(info.speed)} Å/s (sim)</b></div>
      ${info.coordination != null && html`<div className="kv"><span>Neighbours (coordination)</span><b>${info.coordination}</b></div>`}
    </div>
    ${!fixed && html`<div className="btn-row">
      <button className="btn small" onClick=${() => lab.setAtomCharge(atom, atom.charge - 1)} title="Add an electron">− charge</button>
      <button className="btn small" onClick=${() => lab.setAtomCharge(atom, atom.charge + 1)} title="Remove an electron">+ charge</button>
    </div>`}
    ${info.bonds.length > 0 && html`<h4 className="sub">Bonds</h4>
      <div className="kv-grid compact">
        ${info.bonds.slice(0, 12).map((b, i) => html`<div key=${i} className="kv"><span>${info.symbol}${b.type === 'ionic' ? ' ⁺⁻ ' : b.type === 'lattice' ? ' ⋯ ' : ['–', '=', '≡'][b.order - 1]}${symbolOf(b.other.Z)}</span><b>${b.length.toFixed(3)} Å${b.type === 'covalent' ? ` (rest ${b.r0.toFixed(2)})` : ''}</b></div>`)}
      </div>`}
  <//>`;
}

export function MolInspector({ ctrl }) {
  const lab = ctrl.mol;
  const m = lab.primary();
  const atom = lab.atomById(lab.selAtom);
  if (!m && !atom) {
    const mols = lab.sim.molecules;
    return html`<${Section} title="Molecules in the chamber" badge=${`${mols.length}`}>
      ${mols.length === 0 && html`<p className="muted">The chamber is empty. Add molecules from the Library tab, build one with the Atom tool, or load a demonstration.</p>`}
      <div className="mol-rows">
        ${mols.slice(0, 80).map((x) => html`<button key=${x.id} className="prow" onClick=${() => lab.select(x.id)}>
          <span className="pname">${x.name}</span><span className="pnum">${lab.formula(x)}</span><span className="pnum">${x.atoms.length} atoms</span>
        </button>`)}
        ${mols.length > 80 && html`<p className="muted">…and ${mols.length - 80} more.</p>`}
      </div>
      <p className="hint">Click a molecule in the view (Select tool) to inspect it. Shift+click selects several.</p>
    <//>`;
  }
  const v = m ? comVelocity(m.atoms) : null;
  const sel = lab.selected();
  return html`
    ${m && html`<${Section} title=${m.name} badge=${m.kind === 'crystal' ? 'crystal' : m.kind === 'lj' ? 'LJ particle' : m.libId ? 'library' : 'custom'}>
      <div className="kv-grid">
        <div className="kv"><span>Formula</span><b>${lab.formula(m)}</b></div>
        <div className="kv"><span>Molecular mass</span><b>${lab.mass(m).toFixed(3)} u <${Tag} kind="data">data<//></b></div>
        <div className="kv"><span>Composition</span><b>${lab.elementCountsOf(m).map(([s, n]) => `${n} ${s}`).join(' · ')}</b></div>
        <div className="kv"><span>Atoms / bonds</span><b>${m.atoms.length} / ${m.bonds.length}</b></div>
        ${!m.frozen && html`<div className="kv"><span>Centre-of-mass speed</span><b>${f(Math.hypot(...v))} Å/s (sim)</b></div>`}
        ${!m.frozen && html`<div className="kv"><span>Translational KE</span><b>${f(comKE(m.atoms), 0)} (sim units)</b></div>`}
        ${m.launched && html`<div className="kv"><span>Status</span><b>launched</b></div>`}
        ${sel.length > 1 && html`<div className="kv"><span>Selection</span><b>${sel.length} molecules · ${sel.reduce((s, x) => s + lab.mass(x), 0).toFixed(2)} u total</b></div>`}
      </div>
      ${m.kind === 'molecule' && html`<h4 className="sub">Valence check</h4>
        <div className="valence">
          ${lab.check(m).map((w, i) => html`<p key=${i} className=${w.level === 'warn' ? 'warn-text' : 'muted'}>${w.level === 'warn' ? '⚠ ' : 'ℹ '}${w.text}</p>`)}
          ${lab.check(m).length === 0 && html`<p className="ok-text">✓ Usual valences satisfied.</p>`}
          <p className="hint">A teaching aid only — not a stability prediction.</p>
        </div>`}
      <div className="btn-row wrap">
        <button className="btn small" onClick=${() => lab.frameMolecules([m])}>Zoom to molecule</button>
        <button className="btn small" onClick=${() => lab.setTargetFromSelection()}>Set as launch target</button>
        <button className="btn small" onClick=${() => lab.clearSelection()}>Deselect</button>
      </div>
    <//>`}
    ${atom && html`<${AtomCard} lab=${lab} atom=${atom} />`}`;
}

export function MeasurePanel({ ctrl }) {
  const lab = ctrl.mol;
  const s = lab.stats();
  const info = lab.measureInfo();
  const m = lab.primary();
  const atom = lab.atomById(lab.selAtom);
  const hist = lab.sim.history;
  let minPE = Infinity;
  for (const h of hist) if (h.PE < minPE) minPE = h.PE;
  const energy = hist.map((h) => ({ t: h.t, KE: Math.max(0, h.KE), PE: Math.max(0, h.PE - minPE) }));
  const thermo = hist.map((h) => ({ t: h.t, T: Math.max(0, h.T) }));
  return html`
    <${Section} title="Instruments" badge="sim units">
      <div className="kv-grid">
        <div className="kv"><span>📏 ${info && info.kind === 'angle' ? 'Bond angle' : 'Distance'}</span><b>${info && info.kind === 'distance' ? `${info.value.toFixed(3)} Å` : info && info.kind === 'angle' ? `${info.value.toFixed(2)}°` : '—'}</b></div>
        ${info && info.atoms.length >= 2 && html`<div className="kv"><span>Atoms</span><b>${info.atoms.map((a) => symbolOf(a.Z)).join(' – ')}</b></div>`}
        <div className="kv"><span>Molecular mass (selected)</span><b>${m ? `${lab.mass(m).toFixed(3)} u (${lab.formula(m)})` : '—'}</b></div>
        <div className="kv"><span>Particle velocity (selected atom)</span><b>${atom ? `${f(Math.hypot(atom.vx, atom.vy, atom.vz))} Å/s` : '—'}</b></div>
        <div className="kv"><span>Temperature <${Tag} kind="illu">illustrative<//></span><b>${f(s.T, 0)} K* (target ${f(s.targetT, 0)})</b></div>
        <div className="kv"><span>Pressure (wall impacts) <${Tag} kind="illu">illustrative<//></span><b>${f(s.P, 2)} · ideal gas ${f(s.Pideal, 2)}</b></div>
        <div className="kv"><span>Collisions</span><b>${s.collisions} (${f(s.rate, 1)} /s)</b></div>
        <div className="kv"><span>Kinetic / potential energy</span><b>${f(s.KE, 0)} / ${f(s.PE, 0)}</b></div>
        <div className="kv"><span>Heat from inelastic contacts</span><b>${f(s.heat, 0)}</b></div>
        <div className="kv"><span>Molecules / atoms</span><b>${s.molecules} / ${s.atoms}</b></div>
      </div>
      <p className="hint">Measure tool (<kbd>M</kbd>): click two atoms for a distance, three for an angle. Pressure is the momentum given to the walls per area and time; the ideal-gas value N·k·T/V is shown for comparison. Temperature counts every atom's motion (including vibration), with k<sub>B</sub> = 1 sim unit.</p>
      <div className="btn-row wrap">
        <button className="btn small primary" onClick=${() => lab.recordMeasurement()}>● Record measurement</button>
        <button className="btn small" data-csv onClick=${() => lab.exportCSV()}>Export CSV</button>
        <button className="btn small danger" onClick=${() => lab.clearMeasurements()}>Clear data</button>
        <button className="btn small" onClick=${() => lab.setTool('measure')}>📏 Measure tool</button>
      </div>
    <//>
    <${Section} title="Energy" badge="sim units">
      <${LineChart} data=${energy} series=${[{ key: 'KE', label: 'Kinetic', color: SERIES_COLORS[0] }, { key: 'PE', label: 'Potential (relative)', color: SERIES_COLORS[1] }]} />
    <//>
    <${Section} title="Temperature" badge="K*">
      <${LineChart} data=${thermo} series=${[{ key: 'T', label: 'Temperature', color: SERIES_COLORS[2] }]} />
    <//>
    ${lab.measurements.length > 0 && html`<${Section} title="Recorded" badge=${`${lab.measurements.length}`}>
      <div className="kv-grid compact">
        ${lab.measurements.slice(-10).reverse().map((r, i) => html`<div key=${i} className="kv"><span>t=${r.t.toFixed(2)}s ${r.type} ${r.atoms}</span><b>${f(r.value, 3)} ${r.unit}</b></div>`)}
      </div>
    <//>`}`;
}

export function ChemHistory({ ctrl }) {
  const lab = ctrl.mol;
  const list = lab.chemHistory.slice().reverse();
  return html`
    ${lab.chem && html`<${Section} title="Running demonstration" badge=${lab.chem.phase}>
      <div className="chem-eq">${lab.chem.equation}</div>
      <${ConservationTable} chem=${lab.chem} />
    <//>`}
    <${Section} title="Chemical reaction history" badge=${`${list.length}`}>
      ${list.length === 0 && html`<p className="muted">No chemical reactions yet. Pick one in the Reactions tab on the left and press Run.</p>`}
      <ul className="rlist">
        ${list.map((r, i) => html`<li key=${i} style=${{ '--c': r.dH < 0 ? '#ff9a3c' : '#5aa7ff' }}>
          <div className="rrow static"><span className="rt">${r.t.toFixed(2)}s</span>
            <span className="rbody"><span className="rtitle">${r.title} · chemical</span><span className="req">${r.equation}</span>
              <span className="rq">ΔH ≈ ${r.dH > 0 ? '+' : ''}${r.dH} kJ (${r.dH < 0 ? 'released' : 'absorbed'}) · atoms conserved ${r.conserved ? '✓' : '✗'}</span></span></div>
        </li>`)}
      </ul>
      <p className="hint">Chemical reactions are listed separately from nuclear reactions (Nuclear mode → Reactions): here no nucleus changes, so every element appears on both sides in the same number.</p>
    <//>`;
}

export function ChallengesPanel({ ctrl }) {
  const lab = ctrl.mol;
  const here = ctrl.wsId;
  // challenges of this submode first, then the rest (each says where it is done)
  const all = lab.challenges();
  const list = [...all.filter((c) => c.mode === here), ...all.filter((c) => c.mode !== here)];
  const done = list.filter((c) => lab.done.has(c.id)).length;
  return html`<${Section} title="Experiment challenges" badge=${`${done} / ${list.length}`}>
    <ul className="challenges">
      ${list.map((c) => html`<li key=${c.id} className=${`${lab.done.has(c.id) ? 'done' : ''} ${c.mode === here ? 'here' : ''}`}>
        <span className="obj-tick" aria-hidden="true">${lab.done.has(c.id) ? '✓' : ''}</span>
        <span><b>${c.title}</b> ${c.mode !== here && html`<button className="linkbtn" data-nav onClick=${() => ctrl.setSub(c.mode)}>${ctrl.workspaceLabel(c.mode).replace('Chemistry › ', '')} ›</button>`}<br /><span className="muted">${c.text}</span></span>
      </li>`)}
    </ul>
    <div className="btn-row"><button className="btn small" onClick=${() => lab.resetChallenges()}>Reset progress</button>
      <button className="btn small" onClick=${() => ctrl.openTutorial(0, 'mol')}>Molecular tutorial</button></div>
    <p className="hint">Challenges complete automatically and are remembered in this browser.</p>
  <//>`;
}

export function MolLogPanel({ ctrl }) {
  return html`<${Section} title="Event log" badge=${`${ctrl.log.length}`}>
    <ul className="log tall">
      ${ctrl.log.length === 0 && html`<li className="muted">No events yet.</li>`}
      ${ctrl.log.map((l) => html`<li key=${l.id} style=${{ '--c': l.type === 'warn' ? '#ffaa33' : l.type === 'chem' ? '#7aff8c' : '#7f8fa6' }}>
        <span className="log-t">${l.t.toFixed(2)}s</span><span className="log-x">${l.text}</span>
      </li>`)}
    </ul>
  <//>`;
}
