// Interactive custom atom builder: choose protons, neutrons and electrons freely and see the
// resulting nuclide's identity, stability, binding energy and decay mode before spawning it.
import { html, useRef, useEffect } from './lib.js';
import { Section, Tag } from './widgets.js';
import { ELEMENT_BY_Z, CATEGORY_LABELS, nuclideLabel, formatHalfLife, MODE_LABELS } from '../data/elements.js';
import { nuclideInfo, bindingEnergy, isPlausible, stableZ, atomicMass } from '../physics/nuclear.js';
import { shellOccupancy } from '../physics/bodies.js';
import { CATEGORY_COLORS } from './PeriodicTable.js';

/** Bohr-style preview: packed nucleons and electron shells (schematic, not to scale). */
function Preview({ Z, N, e }) {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth, h = c.clientHeight;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2;
    const shells = shellOccupancy(e);
    const A = Z + N;
    const rMax = Math.min(w, h) / 2 - 6;
    const nShells = Math.max(1, shells.length);
    const rNuc = Math.min(rMax * 0.36, 6 + Math.cbrt(A) * 4.2);
    const rN = Math.max(1.6, rNuc / (Math.sqrt(A) * 0.95 + 0.5));
    // nucleons on a sunflower spiral, protons and neutrons interleaved deterministically
    const golden = Math.PI * (3 - Math.sqrt(5));
    let pLeft = Z, nLeft = N;
    for (let i = 0; i < A; i++) {
      const r = rNuc * Math.sqrt((i + 0.5) / A);
      const th = i * golden;
      const isP = pLeft > 0 && (nLeft === 0 || (i * 7919) % A < (Z / A) * A);
      if (isP) pLeft--; else nLeft--;
      const x = cx + Math.cos(th) * r, y = cy + Math.sin(th) * r;
      const grd = g.createRadialGradient(x - rN * 0.3, y - rN * 0.3, rN * 0.1, x, y, rN);
      grd.addColorStop(0, isP ? '#ff8a80' : '#8fb0ff');
      grd.addColorStop(1, isP ? '#c4231b' : '#2448c9');
      g.fillStyle = grd;
      g.beginPath(); g.arc(x, y, rN, 0, Math.PI * 2); g.fill();
    }
    // shells
    shells.forEach((count, s) => {
      const r = rNuc + 10 + ((rMax - rNuc - 12) * (s + 1)) / nShells;
      g.strokeStyle = 'rgba(94,240,255,0.25)'; g.lineWidth = 1;
      g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
      for (let j = 0; j < count; j++) {
        const a = (j / count) * Math.PI * 2 + s * 0.6;
        g.fillStyle = '#6ff4ff';
        g.shadowColor = '#6ff4ff'; g.shadowBlur = 6;
        g.beginPath(); g.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 2.4, 0, Math.PI * 2); g.fill();
        g.shadowBlur = 0;
      }
    });
  }, [Z, N, e]);
  return html`<canvas className="builder-preview" ref=${ref} aria-label="Schematic preview of the atom"></canvas>`;
}

function Stepper({ label, value, min, max, onChange, color, sub }) {
  return html`
    <div className="stepper" style=${{ '--c': color }}>
      <div className="stepper-head"><span><i></i>${label}</span><b>${value}</b>${sub ? html`<small>${sub}</small>` : null}</div>
      <div className="stepper-row">
        <button className="btn small" onClick=${() => onChange(value - 1)} disabled=${value <= min} aria-label=${`fewer ${label}`}>−</button>
        <input type="range" min=${min} max=${max} step="1" value=${value} onChange=${(e) => onChange(+e.target.value)}
          style=${{ '--p': `${((value - min) / Math.max(1, max - min)) * 100}%` }} />
        <button className="btn small" onClick=${() => onChange(value + 1)} disabled=${value >= max} aria-label=${`more ${label}`}>+</button>
      </div>
    </div>`;
}

export function AtomBuilder({ ctrl }) {
  const { Z, N, e, motion } = ctrl.builder;
  const A = Z + N;
  const el = ELEMENT_BY_Z[Z];
  const plausible = isPlausible(Z, N);
  const info = plausible ? nuclideInfo(Z, N) : null;
  const be = A > 1 ? bindingEnergy(Z, N) : { B: 0, source: 'measured' };
  const q = Z - e;
  const dz = Z - stableZ(A);
  const set = (patch) => ctrl.setBuilder(patch);
  const instant = info && !info.stable && info.halfLife < 1e-12;
  const srcTag = (s) => html`<${Tag} kind=${s === 'data' || s === 'measured' ? 'data' : 'est'}>${s === 'measured' ? 'measured' : s === 'data' ? 'data' : 'estimate'}<//>`;

  return html`
    <div className="panel-body">
      <${Section} title="Atom builder" badge="custom nuclide">
        <div className="builder-top">
          <${Preview} Z=${Z} N=${N} e=${e} />
          <div className="builder-id" style=${{ '--c': CATEGORY_COLORS[el.category] }}>
            <div className="bid-sym">${nuclideLabel(Z, A)}</div>
            <div className="bid-name">${el.name}-${A}</div>
            <div className="muted">${CATEGORY_LABELS[el.category]}</div>
            <div className="bid-charge">${q === 0 ? 'neutral atom' : `${q > 0 ? '+' : ''}${q} ${e === 0 ? 'bare nucleus' : 'ion'}`}</div>
          </div>
        </div>
        <${Stepper} label="Protons (Z)" value=${Z} min=${1} max=${118} color="#ff5a52" onChange=${(v) => set({ Z: v })} sub="sets the element" />
        <${Stepper} label="Neutrons (N)" value=${N} min=${0} max=${200} color="#4b83ff" onChange=${(v) => set({ N: v })} sub="sets the isotope" />
        <${Stepper} label="Electrons" value=${e} min=${0} max=${Z} color="#5ef0ff" onChange=${(v) => set({ e: v })} sub="sets the charge" />
        <div className="btn-row wrap">
          <button className="btn small" onClick=${() => set({ N: ctrl.builderStableN() })} title="Neutron number on the valley of stability">Most stable N</button>
          <button className="btn small" onClick=${() => set({ e: Z })}>Neutral</button>
          <button className="btn small" onClick=${() => set({ e: 0 })}>Bare nucleus</button>
        </div>
      <//>
      <${Section} title="Properties">
        <div className="kv-grid">
          <div className="kv"><span>Mass number A = Z + N</span><b>${A}</b></div>
          <div className="kv"><span>Isotope mass</span><b>${atomicMass(Z, N).toFixed(4)} u ${srcTag(be.source)}</b></div>
          <div className="kv"><span>Binding energy</span><b>${be.B.toFixed(2)} MeV · ${(A > 1 ? be.B / A : 0).toFixed(3)} /nucleon</b></div>
          <div className="kv"><span>N / Z · distance from valley</span><b>${(N / Z).toFixed(2)} · ${dz >= 0 ? '+' : ''}${dz.toFixed(1)} Z</b></div>
        </div>
        ${!plausible
          ? html`<div className="stability bad"><b>✕ Cannot exist</b><div>This combination lies far beyond the nuclear drip lines: the nucleons are not bound together at all, even for an instant. Bring N closer to ${ctrl.builderStableN()}.</div></div>`
          : info.stable
            ? html`<div className="stability ok"><b>✓ Stable nucleus</b> ${srcTag(info.source)}</div>`
            : html`<div className="stability warn">
                <b>☢ ${instant ? 'Unbound — falls apart almost instantly' : 'Radioactive'}</b> ${srcTag(info.source)}
                <div>${info.modes.map((m) => MODE_LABELS[m.mode]).join(', ')} · half-life ${formatHalfLife(info.halfLife)}</div>
                ${info.source !== 'data' && html`<div className="muted">Not in the isotope table: decay mode and half-life are estimated from the valley of stability (Viola–Seaborg for heavy α emitters).</div>`}
              </div>`}
      <//>
      <${Section} title="Spawn">
        <label className="select-row">
          <span>Initial motion</span>
          <select value=${motion} onChange=${(ev) => set({ motion: ev.target.value })}>
            <option value="thermal">Thermal (temperature)</option>
            <option value="rest">At rest</option>
            <option value="center">Toward the centre</option>
          </select>
        </label>
        <div className="btn-row">
          <button className="btn primary" onClick=${() => ctrl.spawnCustom(1)} disabled=${!plausible}>Spawn ${nuclideLabel(Z, A)}</button>
          <button className="btn" onClick=${() => ctrl.spawnCustom(5)} disabled=${!plausible}>×5</button>
        </div>
        <button className="btn wide" onClick=${() => ctrl.useBuilderForPlacement()} disabled=${!plausible}>Use for Shift + click placement</button>
        <p className="hint">The builder can create any nuclide inside the drip lines, including ones that do not occur in nature. Tabulated isotopes use measured data; all others are clearly marked as estimates.</p>
      <//>
    </div>`;
}
