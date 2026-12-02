// Right sidebar (tabs): Inspect (inspector, live telemetry, particle browser), Statistics
// (counters, graphs, energy distribution), Reactions (educational library + history), Log.
import { html, useState, fmt, formatTime } from './lib.js';
import { Section, Tag } from './widgets.js';
import { LineChart, SegreChart, BindingChart, EnergyHistogram, SERIES_COLORS } from './Charts.js';
import { ELEMENT_BY_Z, elementName, nuclideLabel, formatHalfLife, MODE_LABELS, CATEGORY_LABELS, superscript } from '../data/elements.js';
import { bindingEnergy, decayQInfo } from '../physics/nuclear.js';
import { RADIATION_STYLE } from '../physics/bodies.js';
import { LIBRARY, LIBRARY_GROUPS } from '../data/library.js';
import { QuantumPanel } from './Quantum.js';
import { MolInspector, MeasurePanel, ChemHistory, ChallengesPanel, MolLogPanel } from './MolInspector.js';
import { StagePanel } from './ChemWorkshop.js';

function Row({ k, v, tag }) {
  return html`<div className="kv"><span>${k}</span><b>${v}${tag ? html` ${tag}` : null}</b></div>`;
}

const RADIATION_INFO = {
  electron: { name: 'Electron (β⁻ particle)', sym: 'e⁻', text: 'Emitted when a neutron in a nucleus turns into a proton, or knocked out of an atom by a violent collision. Real β particles travel at up to ~99% of the speed of light.' },
  positron: { name: 'Positron (β⁺ particle)', sym: 'e⁺', text: 'The antimatter partner of the electron. It soon meets an electron and both annihilate into two 511 keV γ photons flying in opposite directions.' },
  gamma: { name: 'Gamma photon (γ)', sym: 'γ', text: 'A high-energy photon released when a nucleus drops to a lower energy state. It travels at the speed of light and carries no charge.' },
  neutrino: { name: 'Neutrino (ν)', sym: 'ν', text: 'Almost massless and uncharged; it interacts so weakly that it passes through the Earth. Here it ignores everything.' },
};

function Telemetry({ ctrl }) {
  const data = ctrl.track.data;
  return html`
    <h4 className="sub">Speed over time <${Tag} kind="illu">sim units<//></h4>
    <${LineChart} data=${data} height=${64} unit=" u/s" series=${[{ key: 'speed', label: 'Speed', color: SERIES_COLORS[2] }]} />
    <h4 className="sub">Kinetic energy over time <${Tag} kind="illu">sim units<//></h4>
    <${LineChart} data=${data} height=${64} series=${[{ key: 'ke', label: 'Kinetic energy', color: SERIES_COLORS[1] }]} />`;
}

function MotionRows({ b }) {
  const speed = Math.hypot(b.vx, b.vy, b.vz);
  const ke = 0.5 * (b.m || 0) * speed * speed;
  const f = Math.hypot(b.fx || 0, b.fy || 0, b.fz || 0);
  const sim = html`<${Tag} kind="illu">sim units<//>`;
  return html`
    <${Row} k="Velocity (x, y, z)" v=${`${b.vx.toFixed(1)}, ${b.vy.toFixed(1)}, ${b.vz.toFixed(1)}`} />
    <${Row} k="Speed · kinetic energy" v=${`${speed.toFixed(2)} u/s · ${ke.toFixed(1)}`} tag=${sim} />
    ${b.m > 0 && b.kind !== 'gamma' && html`<${Row} k="Momentum · net force" v=${`${(b.m * speed).toFixed(1)} · ${f.toFixed(1)}`} tag=${sim} />`}
    <${Row} k="Position" v=${`${b.x.toFixed(1)}, ${b.y.toFixed(1)}, ${b.z.toFixed(1)}`} />`;
}

function Inspector({ ctrl }) {
  const b = ctrl.selectedBody();
  if (!b) {
    return html`<${Section} title="Inspector">
      <p className="hint">Click any particle in the scene — atom, neutron or radiation — or pick one from the particle list below. <kbd>Tab</kbd> cycles through particles, double-click focuses the camera, <kbd>Del</kbd> deletes.</p>
    <//>`;
  }
  const vecBtn = html`<button className=${`btn ${ctrl.sim.settings.vectorScope !== 'off' ? 'primary' : ''}`}
    onClick=${() => ctrl.set('vectorScope', ctrl.sim.settings.vectorScope === 'off' ? 'selected' : 'off')}>Vectors</button>`;
  if (b.kind === 'neutron') {
    const speed = Math.hypot(b.vx, b.vy, b.vz);
    return html`<${Section} title="Inspector" badge="free neutron">
      <div className="insp-title"><span className="insp-sym n">n</span><div><b>Free neutron</b><div className="muted">uncharged nucleon · 1.008665 u</div></div></div>
      <${Row} k="Regime" v=${speed < 7 * ctrl.sim.settings.movementSpeed ? 'slow / thermal' : 'fast'} />
      <${MotionRows} b=${b} />
      <${Row} k="Half-life (free)" v="≈ 10.2 min (β⁻ → p + e⁻ + ν̄)" tag=${html`<${Tag} kind="data">data<//>`} />
      <p className="hint">Slow neutrons are the most effective at splitting ²³⁵U. Light nuclei such as hydrogen slow neutrons down efficiently (moderation).</p>
      <div className="btn-row wrap">
        <button className=${`btn ${ctrl.follow ? 'primary' : ''}`} onClick=${() => ctrl.toggleFollow()}>Follow</button>
        <button className="btn" onClick=${() => ctrl.focusSelected()}>Focus</button>
        ${vecBtn}
        <button className="btn danger" onClick=${() => ctrl.deleteSelected()}>Delete</button>
      </div>
      <${Telemetry} ctrl=${ctrl} />
    <//>`;
  }
  if (RADIATION_INFO[b.kind]) {
    const ri = RADIATION_INFO[b.kind];
    const st = RADIATION_STYLE[b.kind];
    const c = `rgb(${st.color.map((x) => Math.round(x * 255)).join(',')})`;
    return html`<${Section} title="Inspector" badge="radiation">
      <div className="insp-title"><span className="insp-sym" style=${{ '--c': c }}>${ri.sym}</span><div><b>${ri.name}</b><div className="muted">${b.m > 0 ? `${b.m} u` : 'massless'} · charge ${b.kind === 'electron' ? '−1' : b.kind === 'positron' ? '+1' : '0'}</div></div></div>
      <${MotionRows} b=${b} />
      <${Row} k="Remaining on screen" v=${`${Math.max(0, b.life - b.age).toFixed(2)} s`} tag=${html`<${Tag} kind="illu">illustrative<//>`} />
      <p className="hint">${ri.text}</p>
      <p className="hint">Radiation speeds are illustrative: real photons and neutrinos move at (almost) the speed of light, far too fast to follow on screen.</p>
      <div className="btn-row wrap">
        <button className=${`btn ${ctrl.follow ? 'primary' : ''}`} onClick=${() => ctrl.toggleFollow()}>Follow</button>
        <button className="btn danger" onClick=${() => ctrl.deleteSelected()}>Delete</button>
      </div>
    <//>`;
  }
  if (b.kind !== 'atom') return null;
  const el = ELEMENT_BY_Z[b.Z];
  const info = b.info;
  const be = bindingEnergy(b.Z, b.N);
  const charge = b.q;
  const chargeStr = charge === 0 ? 'neutral' : `${charge > 0 ? '+' : ''}${charge} (${b.e === 0 ? 'bare nucleus' : 'ion'})`;
  const modeStr = info.stable ? null : info.modes.map((m) => `${MODE_LABELS[m.mode]}${m.p < 1 ? ` ${Math.round(m.p * 100)}%` : ''}`).join(', ');
  const qi = !info.stable ? decayQInfo(info.modes[0].mode, b.Z, b.N, b.isomer) : { q: 0, source: '' };
  const q = qi.q;
  const srcTag = (src) => html`<${Tag} kind=${src === 'data' || src === 'measured' ? 'data' : 'est'}>${src === 'data' ? 'data' : src}<//>`;
  return html`<${Section} title="Inspector" badge=${b.e === 0 ? 'bare nucleus' : 'atom'}>
    <div className="insp-title">
      <span className="insp-sym" style=${{ '--c': info.stable ? '#5ef0ff' : '#ffb347' }}>${nuclideLabel(b.Z, b.A, b.isomer)}</span>
      <div>
        <b>${elementName(b.Z)}-${b.A}${b.isomer ? 'm' : ''}</b>
        <div className="muted">${el ? CATEGORY_LABELS[el.category] : ''} · standard atomic weight ${el ? el.weightLabel : '?'} u</div>
      </div>
    </div>
    <div className="kv-grid">
      <${Row} k="Atomic number (Z)" v=${b.Z} />
      <${Row} k="Mass number (A)" v=${b.A} />
      <${Row} k="Protons · neutrons · electrons" v=${`${b.Z} · ${b.N} · ${b.e}`} />
      <${Row} k="Charge" v=${chargeStr} />
      <${Row} k="Isotope mass" v=${`${b.massU.toFixed(4)} u`} tag=${srcTag(be.source === 'measured' ? 'measured' : 'SEMF estimate')} />
      <${Row} k="Binding energy" v=${`${be.B.toFixed(2)} MeV (${(b.A > 1 ? be.B / b.A : 0).toFixed(3)} MeV/nucleon)`} tag=${srcTag(be.source)} />
      <${Row} k="N / Z ratio" v=${b.Z ? (b.N / b.Z).toFixed(3) : '—'} />
    </div>
    <div className=${`stability ${info.stable ? 'ok' : 'warn'}`}>
      ${info.stable
        ? html`<b>✓ Stable nucleus</b> ${srcTag(info.source)}`
        : html`<b>☢ Radioactive:</b> ${modeStr} ${srcTag(info.source)}
            <div>Half-life: <b>${formatHalfLife(info.halfLife)}</b> · on-screen: ${(b.ill / ctrl.sim.settings.decayAccel).toFixed(1)} s <${Tag} kind="illu">illustrative clock<//></div>
            ${q > 0 && html`<div>Decay energy Q ≈ ${q.toFixed(q < 1 ? 3 : 2)} MeV ${qi.source === 'tabulated' ? html`<${Tag} kind="data">tabulated<//>` : html`<${Tag} kind="est">SEMF<//>`}</div>`}`}
    </div>
    <h4 className="sub">Motion</h4>
    <div className="kv-grid"><${MotionRows} b=${b} /></div>
    <div className="btn-row wrap">
      <button className="btn" onClick=${() => ctrl.forceDecay()} disabled=${info.stable}>Trigger decay</button>
      <button className="btn" onClick=${() => ctrl.fire('slowNeutron')}>Fire neutron at it</button>
      <button className="btn" onClick=${() => ctrl.setElectrons(-1)} disabled=${b.e === 0}>Ionise (−e⁻)</button>
      <button className="btn" onClick=${() => ctrl.setElectrons(+1)} disabled=${b.e >= b.Z}>Add e⁻</button>
      <button className="btn" onClick=${() => ctrl.freezeSelected()}>Freeze</button>
      <button className=${`btn ${ctrl.follow ? 'primary' : ''}`} onClick=${() => ctrl.toggleFollow()}>Follow cam</button>
      <button className="btn" onClick=${() => ctrl.focusSelected()}>Focus</button>
      ${vecBtn}
      <button className="btn danger" onClick=${() => ctrl.deleteSelected()}>Delete</button>
    </div>
    <h4 className="sub">Microscope</h4>
    <div className="seg" role="group" aria-label="Microscope scale">
      ${[['chamber', 'Chamber'], ['atomic', 'Zoom to atom'], ['nuclear', 'Zoom to nucleus']].map(([k, l]) => html`
        <button key=${k} className=${ctrl.viewScale === k ? 'on' : ''} onClick=${() => ctrl.setViewScale(k)}>${l}</button>`)}
    </div>
    <${QuantumPanel} ctrl=${ctrl} b=${b} />
    <${Telemetry} ctrl=${ctrl} />
    <h4 className="sub">Nuclear stability (Segrè chart)</h4>
    <${SegreChart} Z=${b.Z} N=${b.N} stable=${info.stable} />
    <h4 className="sub">Binding energy per nucleon</h4>
    <${BindingChart} Z=${b.Z} N=${b.N} />
  <//>`;
}

// ---------------------------------------------------------------- particle browser
const FILTERS = [['all', 'All'], ['atom', 'Atoms'], ['ion', 'Ions'], ['neutron', 'Neutrons'], ['rad', 'Radiation']];
const SORTS = { ke: 'Kinetic energy', speed: 'Speed', mass: 'Mass', id: 'Age (spawn order)' };
const ROW_LIMIT = 80;

function particleLabel(b) {
  if (b.kind === 'atom') return nuclideLabel(b.Z, b.A, b.isomer) + (b.q > 0 ? superscript(`${b.q > 1 ? b.q : ''}+`) : '');
  if (b.kind === 'neutron') return 'n';
  return RADIATION_INFO[b.kind]?.sym || b.kind;
}

function ParticleList({ ctrl }) {
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('ke');
  const [query, setQuery] = useState('');
  const qq = query.trim().toLowerCase();
  const rows = [];
  for (const b of ctrl.sim.bodies) {
    if (b.dead) continue;
    const rad = b.kind !== 'atom' && b.kind !== 'neutron';
    if (filter === 'atom' && b.kind !== 'atom') continue;
    if (filter === 'ion' && !(b.kind === 'atom' && b.q !== 0)) continue;
    if (filter === 'neutron' && b.kind !== 'neutron') continue;
    if (filter === 'rad' && !rad) continue;
    if (qq) {
      const name = b.kind === 'atom' ? `${ELEMENT_BY_Z[b.Z]?.symbol}-${b.A} ${elementName(b.Z)}`.toLowerCase() : b.kind;
      if (!name.includes(qq)) continue;
    }
    const v2 = b.vx * b.vx + b.vy * b.vy + b.vz * b.vz;
    rows.push({ b, speed: Math.sqrt(v2), ke: 0.5 * (b.m || 0) * v2, mass: b.m || 0 });
  }
  if (sort === 'id') rows.sort((x, y) => x.b.id - y.b.id);
  else rows.sort((x, y) => y[sort] - x[sort]);
  const maxKe = rows.reduce((m, r) => Math.max(m, r.ke), 0) || 1;
  const sel = ctrl.selectedId;
  return html`<${Section} title="Particles" badge=${`${rows.length}`}>
    <div className="chips">
      ${FILTERS.map(([k, l]) => html`<button key=${k} className=${`chip small ${filter === k ? 'on' : ''}`} onClick=${() => setFilter(k)}>${l}</button>`)}
    </div>
    <div className="plist-tools">
      <input className="search" placeholder="Search element…" value=${query} onChange=${(e) => setQuery(e.target.value)} />
      <select value=${sort} onChange=${(e) => setSort(e.target.value)} aria-label="Sort particles">
        ${Object.entries(SORTS).map(([k, l]) => html`<option key=${k} value=${k}>${l}</option>`)}
      </select>
    </div>
    <div className="plist" role="listbox" aria-label="Particles in the scene">
      <div className="plist-head"><span>Particle</span><span>Speed</span><span>Kinetic energy</span></div>
      ${rows.slice(0, ROW_LIMIT).map((r) => html`
        <button key=${r.b.id} role="option" aria-selected=${sel === r.b.id} className=${`prow ${sel === r.b.id ? 'sel' : ''}`}
          onClick=${() => { ctrl.select(r.b.id); }} onDoubleClick=${() => { ctrl.select(r.b.id); ctrl.focusSelected(); }}>
          <span className=${`pname k-${r.b.kind}`}>${particleLabel(r.b)}</span>
          <span className="pnum">${r.speed.toFixed(1)}</span>
          <span className="pbar"><i style=${{ width: `${Math.max(2, (r.ke / maxKe) * 100)}%` }}></i><em>${fmt(r.ke, r.ke < 10 ? 1 : 0)}</em></span>
        </button>`)}
      ${rows.length === 0 && html`<div className="muted pad">No particles match.</div>`}
    </div>
    ${rows.length > ROW_LIMIT && html`<p className="hint">Showing the top ${ROW_LIMIT} of ${rows.length}. Use the filters or search to narrow the list.</p>`}
  <//>`;
}

// ---------------------------------------------------------------- statistics
function Stat({ label, value, color, sub }) {
  return html`<div className="stat" style=${{ '--c': color || 'var(--ink-2)' }}>
    <div className="stat-label">${label}</div>
    <div className="stat-value">${value}</div>
    ${sub ? html`<div className="stat-sub">${sub}</div>` : null}
  </div>`;
}

function Stats({ ctrl }) {
  const sim = ctrl.sim;
  const st = sim.stats();
  const c = sim.counters;
  return html`<${Section} title="Live statistics">
    <div className="stats-grid">
      <${Stat} label="Total atoms" value=${fmt(st.atoms)} sub=${`${st.ions} ionised`} />
      <${Stat} label="Protons" value=${fmt(st.protons)} color="#ff5a52" />
      <${Stat} label="Neutrons" value=${fmt(st.neutrons)} color="#4b83ff" sub=${`${st.freeNeutrons} free`} />
      <${Stat} label="Electrons" value=${fmt(st.electrons)} color="#5ef0ff" sub=${st.positrons ? `${st.positrons} e⁺` : null} />
      <${Stat} label="Fusion events" value=${fmt(c.fusion)} color="#ffaa33" />
      <${Stat} label="Fission events" value=${fmt(c.fission)} color="#ff5cf0" />
      <${Stat} label="Decay events" value=${fmt(c.decay)} color="#ffe14d" sub=${`α ${c.alpha} · β ${c.beta} · γ ${c.gamma}`} />
      <${Stat} label="Simulation time" value=${formatTime(sim.time)} sub=${ctrl.timeline.reviewing ? 'reviewing' : ctrl.state} />
    </div>
    <div className="kv-grid compact">
      <${Row} k="Nuclear energy released" v=${`${fmt(sim.energy.releasedMeV, 2)} MeV`} tag=${html`<${Tag} kind="data">from Q-values<//>`} />
      <${Row} k="Kinetic energy of all particles" v=${fmt(st.kinetic, 0)} tag=${html`<${Tag} kind="illu">sim units<//>`} />
      <${Row} k="Neutron captures · emissions" v=${`${c.capture} · ${c.neutronEmission}`} />
      <${Row} k="Collisions · ionisations" v=${`${fmt(c.collisions)} · ${fmt(c.ionizations)}`} />
      <${Row} k="Radiation particles in flight" v=${st.radiation} />
    </div>
  <//>`;
}

function Graphs({ ctrl }) {
  const h = ctrl.sim.history;
  const s = ctrl.sim.settings;
  const kes = [];
  for (const b of ctrl.sim.bodies) if (b.kind === 'atom' && !b.dead) kes.push(0.5 * b.m * (b.vx * b.vx + b.vy * b.vy + b.vz * b.vz));
  return html`<${Section} title="Graphs" badge="last 60 s">
    <h4 className="sub">Particle counts</h4>
    <${LineChart} data=${h} series=${[
      { key: 'atoms', label: 'Atoms', color: SERIES_COLORS[0] },
      { key: 'neutrons', label: 'Free neutrons', color: SERIES_COLORS[1] },
      { key: 'radiation', label: 'Radiation in flight', color: SERIES_COLORS[2] },
    ]} />
    <h4 className="sub">Kinetic energy <${Tag} kind="illu">sim units<//></h4>
    <${LineChart} data=${h} height=${76} series=${[{ key: 'kinetic', label: 'Kinetic energy', color: SERIES_COLORS[0] }]} />
    <h4 className="sub">Cumulative nuclear energy released <${Tag} kind="data">MeV<//></h4>
    <${LineChart} data=${h} height=${76} unit=" MeV" series=${[{ key: 'released', label: 'Released', color: SERIES_COLORS[1] }]} />
    <h4 className="sub">Kinetic energy distribution (now) <${Tag} kind="illu">sim units<//></h4>
    <${EnergyHistogram} values=${kes} kT=${s.temperature * s.movementSpeed * s.movementSpeed} />
    <p className="hint">The curve is where a gas in thermal equilibrium at the set temperature would sit. Turn on the thermal bath and watch the bars relax onto it; reactions push particles into the high-energy tail.</p>
  <//>`;
}

// ---------------------------------------------------------------- reactions
const TYPE_COLORS = { fusion: '#ffaa33', fission: '#ff5cf0', decay: '#ffe14d', capture: '#9b8cff', warn: '#ff7a59', info: '#7f8fa6' };
const TYPE_LABELS = { fusion: 'Fusion', fission: 'Fission', decay: 'Decay', capture: 'Neutron capture / reaction' };

function qTag(src) {
  if (!src) return null;
  return html`<${Tag} kind=${src === 'tabulated' || src === 'data' ? 'data' : 'est'}>${src}<//>`;
}

function ReactionHistory({ ctrl }) {
  const [type, setType] = useState('all');
  const list = ctrl.sim.reactions;
  const shown = (type === 'all' ? list : list.filter((r) => r.type === type)).slice(-150).reverse();
  const tl = ctrl.timeline;
  const counts = {};
  for (const r of list) counts[r.type] = (counts[r.type] || 0) + 1;
  const jump = (r) => {
    const ok = ctrl.seekTime(Math.max(tl.startT, r.t - 0.05));
    if (ctrl.renderer) ctrl.renderer.focusOn(r);
    if (!ok) ctrl.showToast('That moment is no longer in the rewind buffer — showing where it happened.');
  };
  return html`<${Section} title="Reaction history" badge=${`${list.length}`}>
    <div className="chips">
      <button className=${`chip small ${type === 'all' ? 'on' : ''}`} onClick=${() => setType('all')}>All</button>
      ${Object.keys(TYPE_LABELS).map((k) => html`<button key=${k} className=${`chip small ${type === k ? 'on' : ''}`} onClick=${() => setType(k)}>
        <span className="chip-dot" style=${{ background: TYPE_COLORS[k] }}></span>${k === 'capture' ? 'Neutron' : TYPE_LABELS[k]} ${counts[k] || 0}</button>`)}
    </div>
    <ul className="rlist">
      ${shown.length === 0 && html`<li className="muted">No reactions yet. Press Play, or run a demo from the library below.</li>`}
      ${shown.map((r) => {
        const inBuf = tl.length && r.t >= tl.startT - 1e-6 && r.t <= tl.endT + 1e-6;
        return html`
        <li key=${r.id} style=${{ '--c': TYPE_COLORS[r.type] }}>
          <button className="rrow" onClick=${() => jump(r)} title=${inBuf ? 'Rewind to this moment and focus the camera' : 'Focus the camera on where this happened'}>
            <span className="rt">${r.t.toFixed(2)}s${inBuf ? ' ⟲' : ''}</span>
            <span className="rbody">
              <span className="rtitle">${r.title}${r.demo ? html` <${Tag} kind="illu">demo<//>` : null}</span>
              <span className="req">${r.equation}</span>
              ${r.q ? html`<span className="rq">Q ${r.q > 0 ? '≈ ' : ''}${r.q.toFixed(Math.abs(r.q) < 1 ? 3 : Math.abs(r.q) < 50 ? 2 : 0)} MeV ${qTag(r.qSource)}</span>` : null}
            </span>
          </button>
        </li>`;
      })}
    </ul>
    <p className="hint">Click an entry to rewind to that moment (⟲ = still in the rewind buffer) and fly the camera there.</p>
  <//>`;
}

function ReactionLibrary({ ctrl }) {
  const [group, setGroup] = useState('Fusion');
  const [open, setOpen] = useState(null);
  const items = LIBRARY.filter((e) => e.group === group);
  return html`<${Section} title="Reaction library" badge="educational">
    <div className="chips">
      ${LIBRARY_GROUPS.map((g) => html`<button key=${g} className=${`chip small ${group === g ? 'on' : ''}`} onClick=${() => setGroup(g)}>${g}</button>`)}
    </div>
    <div className="lib">
      ${items.map((e) => html`
        <div key=${e.id} className=${`lib-item ${open === e.id ? 'open' : ''}`}>
          <button className="lib-head" onClick=${() => setOpen(open === e.id ? null : e.id)} aria-expanded=${open === e.id}>
            <span className="lib-title">${e.title}</span>
            <span className="lib-eq">${e.equations.join('   |   ')}</span>
          </button>
          ${open === e.id && html`
            <div className="lib-body">
              ${e.q.length > 0 && html`<div>Q = ${e.q.map((q) => `${q.toFixed(Math.abs(q) < 1 ? 3 : Math.abs(q) < 50 ? 2 : 0)} MeV`).join(' / ')} ${qTag(e.qSource)}</div>`}
              ${e.halfLife && html`<div>Half-life: ${e.halfLife} <${Tag} kind="data">data<//></div>`}
              <p>${e.real}</p>
              ${e.note && html`<p className="muted">${e.note}</p>`}
              <p className="muted">Demo: the reactants are set up on a collision course and the reaction is guaranteed on contact. Speeds, sizes and timing are illustrative; the products, conservation laws and Q-value are real.</p>
            </div>`}
          <button className="btn small primary lib-run" onClick=${() => ctrl.runDemo(e.id)}>▶ Run demo</button>
        </div>`)}
    </div>
  <//>`;
}

const LOG_COLORS = TYPE_COLORS;

function EventLog({ ctrl }) {
  return html`<${Section} title="Event log" badge=${`${ctrl.log.length}`}>
    <ul className="log tall">
      ${ctrl.log.length === 0 && html`<li className="muted">No events yet.</li>`}
      ${ctrl.log.map((l) => html`
        <li key=${l.id} style=${{ '--c': LOG_COLORS[l.type] || '#7f8fa6' }}>
          <span className="log-t">${l.t.toFixed(2)}s</span><span className="log-x">${l.text}</span>
        </li>`)}
    </ul>
  <//>`;
}

/** Right-panel tabs per workspace (Nuclear, each Chemistry Workshop submode, Sandbox). */
export const RIGHT_TABS = {
  nuclear: [['inspect', 'Inspect'], ['stats', 'Statistics'], ['reactions', 'Reactions'], ['log', 'Log']],
  molecular: [['minspect', 'Inspect'], ['measure', 'Measure'], ['goals', 'Goals'], ['mlog', 'Log']],
  builder: [['minspect', 'Inspect'], ['measure', 'Measure'], ['goals', 'Goals'], ['mlog', 'Log']],
  reactions: [['stage', 'Explain'], ['chemlog', 'History'], ['minspect', 'Inspect'], ['goals', 'Goals'], ['mlog', 'Log']],
  demos: [['stage', 'Explain'], ['minspect', 'Inspect'], ['goals', 'Goals'], ['mlog', 'Log']],
  matter: [['measure', 'Measure'], ['minspect', 'Inspect'], ['goals', 'Goals'], ['mlog', 'Log']],
  crystal: [['minspect', 'Inspect'], ['measure', 'Measure'], ['goals', 'Goals'], ['mlog', 'Log']],
  sandbox: [['inspect', 'Nuclear'], ['minspect', 'Molecular'], ['measure', 'Measure'], ['reactions', 'Reactions'], ['log', 'Log']],
};

export function RightPanel({ ctrl }) {
  const tabs = RIGHT_TABS[ctrl.wsId] || RIGHT_TABS.nuclear;
  const tab = tabs.some(([k]) => k === ctrl.ui.rightTab) ? ctrl.ui.rightTab : tabs[0][0];
  const setTab = (k) => ctrl.setTab('rightTab', k);
  const count = (k) => (k === 'reactions' ? ctrl.sim.reactions.length : k === 'chemlog' ? ctrl.mol.chemHistory.length : 0);
  return html`<aside className="sidebar right" aria-label="Inspector and statistics">
    <nav className=${`tabs ${tabs.length > 4 ? 'many' : ''}`} role="tablist" aria-label="Right panel">
      ${tabs.map(([k, label]) => html`<button key=${k} role="tab" aria-selected=${tab === k} data-tab=${k} className=${tab === k ? 'on' : ''} onClick=${() => setTab(k)}>${label}${count(k) ? html`<span className="tab-count">${count(k)}</span>` : null}</button>`)}
    </nav>
    <div className="panel-body">
      ${tab === 'inspect' && html`<${Inspector} ctrl=${ctrl} /><${ParticleList} ctrl=${ctrl} />`}
      ${tab === 'stats' && html`<${Stats} ctrl=${ctrl} /><${Graphs} ctrl=${ctrl} />`}
      ${tab === 'reactions' && html`<${ReactionHistory} ctrl=${ctrl} /><${ReactionLibrary} ctrl=${ctrl} />`}
      ${tab === 'log' && html`<${EventLog} ctrl=${ctrl} />`}
      ${tab === 'minspect' && html`<${MolInspector} ctrl=${ctrl} />`}
      ${tab === 'measure' && html`<${MeasurePanel} ctrl=${ctrl} />`}
      ${tab === 'chemlog' && html`<${ChemHistory} ctrl=${ctrl} />`}
      ${tab === 'stage' && html`<${StagePanel} ctrl=${ctrl} />`}
      ${tab === 'goals' && html`<${ChallengesPanel} ctrl=${ctrl} />`}
      ${tab === 'mlog' && html`<${MolLogPanel} ctrl=${ctrl} />`}
    </div>
  </aside>`;
}
