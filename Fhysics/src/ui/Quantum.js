// Quantum visualisation (orbital explorer) and the microscope scale indicator.
import { html } from './lib.js';
import { Tag } from './widgets.js';
import { electronConfiguration, configString, orbitalsOf, ORBITAL_CSS, ORBITAL_NAMES, L_LETTERS } from '../render/orbitals.js';

/** Orbital explorer for the selected atom: configuration, subshell filter, legend, caveats. */
export function QuantumPanel({ ctrl, b }) {
  const s = ctrl.sim.settings;
  const cfg = electronConfiguration(b.Z, b.e);
  const filter = s.orbitalFilter;
  const setFilter = (f) => { ctrl.set('orbitalFilter', f); if (!s.quantumMode) ctrl.set('quantumMode', true); };
  const types = [...new Set(cfg.map((c) => L_LETTERS[c.l]))];
  const subshell = cfg.find((c) => c.label === filter.split(':')[0]) || null;
  return html`
    <div className="quantum">
      <div className="q-head">
        <h4 className="sub">Electron configuration</h4>
        <button className=${`btn small ${s.quantumMode ? 'primary' : ''}`} onClick=${() => ctrl.set('quantumMode', !s.quantumMode)}
          aria-pressed=${s.quantumMode} title="Quantum view (Q)">${s.quantumMode ? 'Quantum view on' : 'Show orbitals'}</button>
      </div>
      <div className="q-config">${configString(b.Z, b.e)} ${b.e === b.Z ? html`<${Tag} kind="data">ground state<//>` : html`<${Tag} kind="est">ion: Madelung order<//>`}</div>
      ${cfg.length > 0 && html`
        <div className="chips" role="group" aria-label="Show orbitals">
          <button className=${`chip small ${filter === 'all' ? 'on' : ''}`} onClick=${() => setFilter('all')}>All</button>
          ${types.map((t) => html`<button key=${t} className=${`chip small ${filter === t ? 'on' : ''}`} onClick=${() => setFilter(t)}>
            <span className="chip-dot" style=${{ background: ORBITAL_CSS[t] }}></span>all ${t}</button>`)}
        </div>
        <div className="q-subshells" role="group" aria-label="Subshells">
          ${cfg.slice().sort((x, y) => x.n - y.n || x.l - y.l).map((c) => html`
            <button key=${c.label} className=${`q-sub ${filter === c.label || filter.startsWith(c.label + ':') ? 'on' : ''}`} style=${{ '--c': ORBITAL_CSS[L_LETTERS[c.l]] }}
              onClick=${() => setFilter(filter === c.label ? 'all' : c.label)} title=${`${c.count} electron${c.count > 1 ? 's' : ''} in ${c.label}`}>
              ${c.label}<sup>${c.count}</sup>
            </button>`)}
        </div>
        ${subshell && subshell.l > 0 && html`
          <div className="q-orbitals" role="group" aria-label=${`Single ${subshell.label} orbitals`}>
            <span className="muted">Single orbital:</span>
            ${orbitalsOf(b.Z, b.e).filter((o) => o.label === subshell.label).map((o) => html`
              <button key=${o.m} className=${`q-sub ${filter === `${o.label}:${o.m}` ? 'on' : ''}`} style=${{ '--c': ORBITAL_CSS[L_LETTERS[o.l]] }}
                onClick=${() => setFilter(`${o.label}:${o.m}`)} title=${`${o.occ} electron${o.occ > 1 ? 's' : ''}`}>
                ${o.n}${L_LETTERS[o.l]}<sub>${ORBITAL_NAMES[o.l][o.m]}</sub>
              </button>`)}
          </div>`}`}
      <p className="hint">
        A filled or half-filled subshell looks round when all its orbitals are shown together (their densities add up to a
        sphere — Unsöld's theorem); pick a single orbital to see its lobes.
      </p>
      <p className="hint">
        Shapes are the exact angular parts (real spherical harmonics) of s, p, d and f orbitals with hydrogen-like radial
        distributions <${Tag} kind="est">approximation<//>. In many-electron atoms orbitals are only approximately
        independent, and sizes are not to scale. Each dot is a sample of where the electron could be found — not a path.
      </p>
    </div>`;
}

const REAL = {
  // real sizes for the scale indicator (formula / typical values)
  nucleus: (A) => 1.2 * Math.cbrt(A), // fm, R = r₀·A^(1/3), r₀ ≈ 1.2 fm
};

/** Scale indicator shown while the microscope camera is at atomic or nuclear scale. */
export function ScaleHUD({ ctrl }) {
  const level = ctrl.viewScale;
  if (level === 'chamber') return null;
  const b = ctrl.selectedBody();
  const A = b && b.kind === 'atom' ? b.A : null;
  return html`
    <div className="scale-hud" role="status">
      <div className="sh-levels" role="group" aria-label="Microscope scale">
        ${[['chamber', 'Chamber'], ['atomic', 'Atom'], ['nuclear', 'Nucleus']].map(([k, l]) => html`
          <button key=${k} className=${level === k ? 'on' : ''} onClick=${() => ctrl.setViewScale(k)}>${l}</button>`)}
      </div>
      ${level === 'atomic'
        ? html`<div><b>Atomic scale</b> — real atoms are roughly 0.1–0.5 nm across (1 nm = 10⁻⁹ m).</div>`
        : html`<div><b>Nuclear scale</b> — ${A ? `this nucleus has radius R ≈ 1.2 fm × A^⅓ ≈ ${REAL.nucleus(A).toFixed(1)} fm` : 'nuclei are a few femtometres'} (1 fm = 10⁻¹⁵ m).</div>`}
      <div className="muted">Not to scale: a real atom is ~10⁴–10⁵ times wider than its nucleus; here the nucleus is drawn enlarged. <${Tag} kind="illu">illustrative<//></div>
    </div>`;
}
