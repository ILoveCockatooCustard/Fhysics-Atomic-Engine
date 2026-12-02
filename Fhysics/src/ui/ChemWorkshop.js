// Chemistry Workshop interface (4.1): the submode selector, the demonstration control bar, the
// Reaction Laboratory and Interactive Demonstrations panels, the step-by-step Explain tab and the
// live reaction card in the view.
import { html, useState } from './lib.js';
import { Slider, Toggle, Section, Tag } from './widgets.js';
import { CHEM_SUBMODES } from '../app/controller.js';
import { CHEM_REACTIONS, CHEM_GROUPS } from '../data/chemReactions.js';
import { ENV_DEMOS, ENV_DEMO_BY_ID } from '../molecular/envDemos.js';
import { equationText } from '../molecular/chemDemo.js';
import { centerOfMass } from '../molecular/molecule.js';
import { EnergyProfile } from './MolPanels.js';

const rgb = (c) => `rgb(${c.map((x) => Math.round(Math.max(0, Math.min(1, x)) * 255)).join(',')})`;
const dHText = (dH) => `${dH > 0 ? '+' : '−'}${Math.abs(dH)} kJ`;

// ---------------------------------------------------------------- submode selector (left panel, top)
export function SubmodeSelector({ ctrl }) {
  const cur = CHEM_SUBMODES.find((s) => s.id === ctrl.sub);
  return html`<div className="sub-select" role="radiogroup" aria-label="Chemistry Workshop submode (each has its own workspace)">
    <div className="sub-grid">
      ${CHEM_SUBMODES.map((s) => {
        const on = ctrl.wsId === s.id;
        const paused = !on && ctrl.workspaces[s.id].state === 'paused';
        return html`<button key=${s.id} role="radio" aria-checked=${on} data-sub=${s.id} className=${`sub-tile ${on ? 'on' : ''}`}
          onClick=${() => ctrl.setSub(s.id)} title=${`${s.label} — ${s.desc}${paused ? ' (paused — continues where you left it)' : ''}`}>
          <span className="sub-icon">${s.icon}</span><span className="sub-label">${s.short}</span>${paused && html`<i className="ws-dot" aria-label="paused"></i>`}
        </button>`;
      })}
    </div>
    ${cur && html`<div className="sub-desc"><b>${cur.label}</b> — ${cur.desc}</div>`}
  </div>`;
}

// ---------------------------------------------------------------- demonstration control bar (bottom of the view)
const SPEEDS = [0.25, 0.5, 1, 2];

export function DemoBar({ ctrl }) {
  const lab = ctrl.mol;
  const d = lab.demo;
  if (!d) return null;
  const o = lab.demoOpts;
  const stages = d.stages;
  const total = d.duration;
  const si = d.stageIndex;
  const playing = ctrl.state === 'playing';
  const seekAt = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const k = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    lab.seekDemo(k * total);
  };
  return html`<div className="demo-bar" role="toolbar" aria-label="Demonstration controls">
    <div className="db-buttons">
      <button className="tl-btn" data-demo="restart" onClick=${() => lab.restartDemo()} title="Restart the demonstration" aria-label="Restart">⟲</button>
      <button className="tl-btn" data-demo="prev" onClick=${() => lab.prevStage()} title="Previous stage" aria-label="Previous stage">⏮</button>
      <button className=${`tl-btn play ${playing ? 'on' : ''}`} data-demo="play" onClick=${() => ctrl.togglePlay()} title="Play / pause (Space)" aria-label=${playing ? 'Pause' : 'Play'}>${playing ? '❚❚' : '▶'}</button>
      <button className="tl-btn" data-demo="next" onClick=${() => lab.nextStage()} title="Next stage" aria-label="Next stage">⏭</button>
    </div>
    <div className="db-main">
      <div className="db-title"><span className="db-step">${d.finished ? 'Complete' : `Stage ${si + 1} / ${stages.length}`}</span> ${d.finished ? d.title : d.stage.title}${d.stage.rate && d.stage.rate < 1 && !d.finished ? html` <span className="db-slow">slow motion</span>` : null}</div>
      <div className="db-track" data-demo-progress onClick=${seekAt} title="Click to jump to a moment">
        ${stages.map((s, i) => html`<span key=${s.id} className=${`db-seg ${i < si || d.finished ? 'done' : i === si ? 'cur' : ''}`} style=${{ flex: s.dur }} title=${`${i + 1}. ${s.title}`}></span>`)}
        <i className="db-fill" style=${{ width: `${(d.progress * 100).toFixed(2)}%` }}></i>
      </div>
    </div>
    <div className="db-opts">
      <label className="db-speed" title="Playback speed of this workspace">
        <span>Speed</span>
        <select data-demo-speed value=${String(SPEEDS.includes(lab.speed) ? lab.speed : 1)} onChange=${(e) => ctrl.setSpeed(+e.target.value)}>
          ${SPEEDS.map((s) => html`<option key=${s} value=${String(s)}>${s}×</option>`)}
        </select>
      </label>
      <button className=${`chip small ${o.autoCamera ? 'on' : ''}`} data-demo-autocam onClick=${() => lab.setDemoOpt('autoCamera', !o.autoCamera)} aria-pressed=${o.autoCamera} title="Automatic camera: follows each stage (dragging the view turns it off)"><span className="chip-dot"></span>Auto camera</button>
      <button className=${`chip small ${ctrl.cinematic ? 'on' : ''}`} data-demo-cine onClick=${() => ctrl.setCinematic(!ctrl.cinematic)} aria-pressed=${ctrl.cinematic} title="Cinematic mode: full screen with captions (C)"><span className="chip-dot"></span>Cinematic</button>
      <button className=${`chip small ${o.sound ? 'on' : ''}`} data-demo-sound onClick=${() => { lab.setDemoOpt('sound', !o.sound); if (!o.sound && !ctrl.sim.settings.sound) ctrl.set('sound', true); }} aria-pressed=${o.sound} title="Sound effects of the demonstrations (also needs Sound on in the top bar)"><span className="chip-dot"></span>Sound</button>
      <label className="db-fx" title="Visual effect intensity: particles and glow">
        <span>Effects</span>
        <input type="range" data-demo-fx min="0" max="2" step="0.05" value=${o.fx} onInput=${(e) => lab.setDemoOpt('fx', +e.target.value)} aria-label="Visual effect intensity" />
      </label>
    </div>
  </div>`;
}

// ---------------------------------------------------------------- live equation
export function LiveEquation({ demo }) {
  if (demo.kind === 'chem') {
    const st = demo.equationState();
    const chip = (s, side) => {
      const full = side === 'r' ? s.count >= s.n : s.count >= s.n;
      const k = s.n ? s.count / s.n : 0;
      return html`<span key=${side + s.id} className=${`eq-chip ${side} ${full ? 'full' : k > 0 ? 'part' : 'none'}`} title=${side === 'r' ? `${s.count} of ${s.n} still intact` : `${s.count} of ${s.n} formed`}>
        ${s.n > 1 ? html`<b>${s.n}</b>` : null}${s.formula}<small>${s.count}/${s.n}</small></span>`;
    };
    return html`<div className="live-eq">
      ${st.reactants.map((s, i) => html`${i ? html`<span className="eq-op">+</span>` : null}${chip(s, 'r')}`)}
      <span className="eq-op arrow">→</span>
      ${st.products.map((s, i) => html`${i ? html`<span className="eq-op">+</span>` : null}${chip(s, 'p')}`)}
    </div>`;
  }
  return html`<div className="live-eq env">${demo.equation}</div>`;
}

function ConservationLive({ demo, compact = false }) {
  const t = demo.tally();
  if (!t.rows.length) return null;
  if (compact) {
    return html`<div className="cons-mini" title="Atoms of each element in the scene: the totals never change">
      ${t.rows.map((r) => html`<span key=${r.symbol}><b>${r.symbol}</b> ${r.total}</span>`)}
      <span className="ok-text">✓ ${t.total} atoms, all conserved</span>
    </div>`;
  }
  return html`<table className="cons-table live" data-conservation>
    <thead><tr><th>Element</th>${t.columns.map((c) => html`<th key=${c}>${c}</th>`)}<th>Total</th></tr></thead>
    <tbody>${t.rows.map((r) => html`<tr key=${r.symbol}><td>${r.symbol}</td>${r.counts.map((n, i) => html`<td key=${i} className=${n ? '' : 'zero'}>${n}</td>`)}<td><b>${r.total}</b></td></tr>`)}</tbody>
    <tfoot><tr><td colSpan=${t.columns.length + 2}>Live count of every atom in the scene: atoms move between the columns, the totals never change.</td></tr></tfoot>
  </table>`;
}

function Readouts({ demo }) {
  const list = demo.readouts ? demo.readouts() : [];
  if (!list.length) return null;
  return html`<div className="kv-grid readouts">${list.map((r) => html`<div key=${r.label} className="kv"><span>${r.label}</span><b>${r.color ? html`<i className="swatch" style=${{ background: rgb(r.color) }}></i>` : null}${r.value}</b></div>`)}</div>`;
}

// ---------------------------------------------------------------- reaction card in the view
export function ChemCard({ ctrl }) {
  const lab = ctrl.mol;
  const d = lab.demo;
  if (!d || ctrl.mode !== 'chemistry') return null;
  const block = d.blocked && d.blocked();
  const head = d.kind === 'chem' ? 'Reaction Laboratory' : 'Interactive demonstration · simplified';
  const dH = d.kind === 'chem' ? d.reaction.dH : d.def.dH;
  return html`<div className="chem-card demo" aria-live="polite">
    <div className="sc-step">${head} · ${d.finished ? 'complete' : `stage ${d.stageIndex + 1}/${d.stages.length}`}</div>
    <div className="cc-title">${d.kind === 'chem' ? (d.fx.icon || '⚗') : d.def.icon} ${d.title}</div>
    <${LiveEquation} demo=${d} />
    <div className="cc-stage"><b>${d.finished ? 'Done' : d.stage.title}</b>${d.finished ? (d.kind === 'chem' && d.result ? html` — ${d.result.conserved ? '✓ every atom conserved' : '✗ atom counts differ'}` : '') : null}</div>
    <p className="cc-text">${d.finished ? (d.kind === 'chem' ? `ΔH ≈ ${dHText(d.reaction.dH)}: ${d.exo ? 'energy was released' : 'energy was absorbed and is stored in the products'}. Restart, step back through the stages, or pick another reaction.` : d.stages[d.stages.length - 1].text) : d.stage.text}</p>
    ${block && html`<p className="warn-text">⚠ ${block}</p>`}
    ${d.kind === 'env' && html`<${Readouts} demo=${d} />`}
    <div className="cc-foot">
      <span className=${dH < 0 ? 'exo' : 'endo'}>ΔH ≈ ${dHText(dH)} ${dH < 0 ? 'released' : 'absorbed'}</span>
      <${ConservationLive} demo=${d} compact=${true} />
    </div>
  </div>`;
}

// ---------------------------------------------------------------- Explain tab (right panel)
function selectMols(ctrl, mols) {
  const lab = ctrl.mol;
  if (!mols.length) return;
  lab.select(mols.map((m) => m.id));
  if (lab.demoOpts.autoCamera) lab.setDemoOpt('autoCamera', false);
  lab.frameMolecules(mols);
}

function Species({ ctrl, demo }) {
  const lab = ctrl.mol;
  const present = demo.species();
  const [open, setOpen] = useState(null);
  const groups = demo.kind === 'chem'
    ? [['Reactants', demo.reaction.reactants], ['Products', demo.reaction.products]].map(([label, list]) => ({
      label, items: list.map(([id, n]) => { const s = present.find((p) => p.key === id); return { key: id, name: s ? s.name : id, mols: s ? s.mols : [], n }; }),
    }))
    : [{ label: 'In the scene', items: present.map((s) => ({ key: s.key, name: s.name, mols: s.mols, n: null })) }];
  const sel = open && present.find((p) => p.key === open);
  const m = sel && sel.mols[0];
  return html`<div className="species">
    ${groups.map((g) => html`<div key=${g.label}><h4 className="sub">${g.label}</h4>
      <div className="species-list">${g.items.map((it) => html`<button key=${g.label + it.key} className=${`prow ${open === it.key ? 'sel' : ''}`} data-species=${it.key}
        disabled=${!it.mols.length} onClick=${() => { setOpen(it.key); selectMols(ctrl, it.mols); }}
        title=${it.mols.length ? 'Select and zoom to these molecules' : 'Not in the scene right now'}>
        <span className="pname">${it.name}</span><span className="pnum">${it.mols.length ? `${it.mols.length} present` : 'none yet'}</span>${it.n ? html`<span className="pnum">×${it.n} in equation</span>` : null}
      </button>`)}</div></div>`)}
    ${m && html`<div className="kv-grid compact species-info">
      <div className="kv"><span>Formula</span><b>${lab.formula(m)}</b></div>
      <div className="kv"><span>Molar mass</span><b>${lab.mass(m).toFixed(3)} g/mol <${Tag} kind="data">data<//></b></div>
      <div className="kv"><span>Composition</span><b>${lab.elementCountsOf(m).map(([s, k]) => `${k} ${s}`).join(' · ')}</b></div>
      <div className="kv"><span>Bonds</span><b>${m.bonds.length}</b></div>
    </div>`}
    <p className="hint">Click a species to select it in the view and zoom in (this turns the automatic camera off). The Inspect tab shows bond lengths and angles of the selection.</p>
  </div>`;
}

export function StagePanel({ ctrl }) {
  const lab = ctrl.mol;
  const d = lab.demo;
  if (!d) {
    return html`<${Section} title="Explain"><p className="muted">No demonstration is loaded in this workspace. Choose one on the left.</p><//>`;
  }
  const si = d.stageIndex;
  const block = d.blocked && d.blocked();
  return html`
    <${Section} title="Step by step" badge=${d.finished ? 'complete' : `${si + 1} / ${d.stages.length}`}>
      <ol className="stage-list">
        ${d.stages.map((s, i) => html`<li key=${s.id} className=${i === si && !d.finished ? 'cur' : i < si || d.finished ? 'done' : ''}>
          <button className="stage-btn" data-stage=${i} onClick=${() => lab.goStage(i)} title="Jump to this stage">
            <span className="st-n">${i + 1}</span><span className="st-t">${s.title}</span>${s.rate && s.rate < 1 ? html`<span className="db-slow">slow</span>` : null}
          </button>
          ${(i === si && !d.finished) && html`<p className="st-text">${s.text}</p>`}
        </li>`)}
      </ol>
      ${block && html`<p className="warn-text">⚠ ${block}</p>`}
    <//>
    <${Section} title="Equation" badge=${d.kind === 'chem' ? 'balanced' : 'simplified representation'}>
      <${LiveEquation} demo=${d} />
      ${d.kind === 'env' && d.def.equations.length > 1 && html`<ul className="eq-list">${d.def.equations.map((e) => html`<li key=${e}>${e}</li>`)}</ul>`}
      ${d.kind === 'chem'
        ? html`<${EnergyProfile} dH=${d.reaction.dH} />
          <div className="kv-grid compact">
            <div className="kv"><span>Bonds broken</span><b>${d.bondsBroken()}</b></div>
            <div className="kv"><span>Bonds formed</span><b>${d.bondsFormed()}</b></div>
            <div className="kv"><span>ΔH (literature)</span><b className=${d.exo ? 'exo' : 'endo'}>${dHText(d.reaction.dH)}${d.reaction.dHNote ? ` (${d.reaction.dHNote})` : ''} <${Tag} kind="data">data<//></b></div>
          </div>
          <p className="hint">${d.reaction.about}</p>`
        : html`<div className="kv-grid compact"><div className="kv"><span>ΔH</span><b className=${d.def.dH < 0 ? 'exo' : 'endo'}>${dHText(d.def.dH)} (${d.def.dHNote}) <${Tag} kind="data">data<//></b></div></div>
          <p className="hint">${d.def.about}</p>
          <p className="hint"><${Tag} kind="illu">simplified<//> ${d.def.simplified}</p>`}
    <//>
    ${d.kind === 'env' && html`<${Section} title="Read-outs" badge="live"><${Readouts} demo=${d} /><//>`}
    <${Section} title="Atom conservation" badge="live"><${ConservationLive} demo=${d} /><//>
    <${Section} title="Reactants & products"><${Species} ctrl=${ctrl} demo=${d} /><//>
    <p className="hint">${d.kind === 'chem'
      ? 'A choreographed illustration: the stages, paths, timing and speeds are chosen to explain, not predicted. The equation, atom counts and ΔH are real data. Nothing here describes how to carry out a reaction.'
      : 'A simplified, predefined representation: molecules are real structures and every atom is counted, but positions, rates and the order of events are illustrative.'}</p>`;
}

// ---------------------------------------------------------------- Reaction Laboratory (left panel)
export function ReactionLabPanel({ ctrl }) {
  const lab = ctrl.mol;
  const [group, setGroup] = useState('All');
  const chem = lab.chem;
  const items = CHEM_REACTIONS.filter((r) => group === 'All' || r.group === group);
  const run = (id) => { lab.loadChem(id); ctrl.play(); };
  const o = chem ? chem.options : null;
  const fx = chem ? chem.fx : {};
  return html`<div className="panel-body">
    ${chem && html`<${Section} title="Current reaction" badge=${chem.finished ? 'complete' : chem.stage.title}>
      <div className="rx-head"><span className="rx-icon">${fx.icon || '⚗'}</span><div><b>${chem.reaction.title}</b><div className="muted">${fx.label || ''}</div></div></div>
      <div className="chem-eq">${chem.equation}</div>
      <div className="btn-row wrap">
        <button className="btn small primary" data-rx-run onClick=${() => run(chem.reaction.id)}>▶ Run from the start</button>
        <button className="btn small" onClick=${() => lab.prevStage()}>⏮ Previous stage</button>
        <button className="btn small" onClick=${() => lab.nextStage()}>Next stage ⏭</button>
      </div>
    <//>`}
    ${chem && html`<${Section} title="Conditions" badge="illustrative">
      <${Slider} label="Temperature" value=${o.temperature} min=${0.5} max=${2.5} step=${0.05} onChange=${(v) => lab.setDemoOption('temperature', v)}
        format=${(v) => (v < 0.9 ? `cooler (${v.toFixed(2)}×)` : v > 1.1 ? `hotter (${v.toFixed(2)}×)` : 'room (1×)')} hint="Hotter molecules move faster and collide harder: approach and activation go faster, bonds vibrate more" />
      ${fx.env === 'catalyst' && html`<${Toggle} label="Iron catalyst" checked=${o.catalyst} onChange=${(v) => lab.setDemoOption('catalyst', v)} hint="Without the catalyst the activation stage is much slower (the N≡N bond rarely breaks)" />`}
      ${(fx.env === 'uv' || fx.env === 'sunlight') && html`<${Slider} label="Light intensity" value=${o.light} min=${0} max=${2} step=${0.05} onChange=${(v) => lab.setDemoOption('light', v)} format=${(v) => `${Math.round(v * 100)}%`} hint="This reaction is driven by absorbed light: no light, no activation" />`}
      ${fx.env === 'electrodes' && html`<${Slider} label="Electric current" value=${o.current} min=${0} max=${2} step=${0.05} onChange=${(v) => lab.setDemoOption('current', v)} format=${(v) => `${Math.round(v * 100)}%`} hint="Electrolysis needs a continuous supply of electrical energy" />`}
      <p className="hint">These controls change the pace of the stages (illustrative). They do not change the products, the atom counts or ΔH.</p>
    <//>`}
    <${Section} title="Reactions" badge=${`${CHEM_REACTIONS.length} predefined`}>
      <div className="chips">${['All', ...CHEM_GROUPS].map((g) => html`<button key=${g} className=${`chip small ${group === g ? 'on' : ''}`} onClick=${() => setGroup(g)}>${g}</button>`)}</div>
      <div className="rx-list">
        ${items.map((r) => html`<div key=${r.id} className=${`rx-item ${chem && chem.reaction.id === r.id ? 'on' : ''}`}>
          <span className="rx-icon">${r.fx?.icon || '⚗'}</span>
          <div className="rx-body">
            <span className="lib-title">${r.title}</span>
            <span className="lib-eq">${equationText(r)}</span>
            <span className=${r.dH < 0 ? 'exo' : 'endo'}>ΔH ≈ ${r.dH > 0 ? '+' : ''}${r.dH} kJ · ${r.dH < 0 ? 'exothermic' : 'endothermic'} · ${r.fx?.label || ''}</span>
          </div>
          <button className="btn small primary lib-run" data-chem=${r.id} onClick=${() => run(r.id)}>▶ Run</button>
        </div>`)}
      </div>
      <p className="hint"><b>Chemical</b> reactions rearrange electrons and bonds; every nucleus (and so every element) is unchanged, and energies are a few eV per bond (hundreds of kJ per mole). <b>Nuclear</b> reactions (Nuclear mode) change the nuclei themselves and release millions of times more energy per event.</p>
      <p className="hint">Fixed, balanced textbook demonstrations — the engine does not predict reactions. Stages, paths and timing are illustrative; ΔH values are rounded literature data.</p>
    <//>
  </div>`;
}

// ---------------------------------------------------------------- Interactive Demonstrations (left panel)
function DemoControl({ lab, c, value }) {
  if (c.type === 'toggle') return html`<${Toggle} label=${c.label} checked=${!!value} onChange=${(v) => lab.setDemoOption(c.key, v, !!c.rebuild || c.key === 'auto')} hint=${c.hint} />`;
  if (c.type === 'select') {
    return html`<label className="select-row" title=${c.hint || ''}><span>${c.label}</span>
      <select value=${value} data-env-option=${c.key} onChange=${(e) => lab.setDemoOption(c.key, e.target.value, !!c.rebuild)}>${c.options.map(([v, l]) => html`<option key=${v} value=${v}>${l}</option>`)}</select>
    </label>`;
  }
  return html`<${Slider} label=${c.label} value=${value} min=${c.min} max=${c.max} step=${c.step} onChange=${(v) => lab.setDemoOption(c.key, v, !!c.rebuild)} format=${c.fmt} hint=${c.hint} />`;
}

export function DemosPanel({ ctrl }) {
  const lab = ctrl.mol;
  const env = lab.env;
  const def = env ? ENV_DEMO_BY_ID[env.id] : null;
  const run = (id) => { lab.loadEnvDemo(id); ctrl.play(); };
  return html`<div className="panel-body">
    <${Section} title="Interactive demonstrations" badge="simplified">
      <div className="env-grid">
        ${ENV_DEMOS.map((d) => html`<button key=${d.id} data-env=${d.id} className=${`env-card ${env && env.id === d.id ? 'on' : ''}`} onClick=${() => run(d.id)} title=${d.blurb}>
          <span className="env-icon">${d.icon}</span><span className="env-name">${d.short}</span>
        </button>`)}
      </div>
    <//>
    ${env && html`<${Section} title=${def.title} badge=${env.finished ? 'complete' : env.stage.title}>
      <p className="env-lead">${def.blurb}</p>
      <div className="chem-eq">${def.equation}</div>
      <p className="hint">${def.about}</p>
      <div className="btn-row wrap">
        <button className="btn small primary" onClick=${() => run(env.id)}>▶ Run from the start</button>
        ${(def.actions || []).map((a) => html`<button key=${a.key} className="btn small" data-env-action=${a.key} onClick=${() => lab.demoAction(a.key)}>${a.label}</button>`)}
      </div>
    <//>`}
    ${env && (def.controls || []).length > 0 && html`<${Section} title="Conditions" badge="illustrative">
      ${def.controls.map((c) => html`<${DemoControl} key=${c.key} lab=${lab} c=${c} value=${env.options[c.key]} />`)}
    <//>`}
    ${env && html`<${Section} title="Read-outs" badge="live"><${Readouts} demo=${env} /><//>`}
    <p className="hint"><${Tag} kind="illu">simplified representation<//> Every demonstration uses real molecules and counts every atom, but it is a predefined, choreographed illustration — not a prediction and not a procedure.</p>
  </div>`;
}

/** Compound Builder extra: send the selection to Molecular Physics (to launch it) or to another submode. */
export function BuilderSend({ ctrl }) {
  const lab = ctrl.mol;
  const n = lab.selected().length;
  return html`<${Section} title="Use your molecule" badge=${n ? `${n} selected` : 'select one'}>
    <div className="btn-row wrap">
      <button className="btn small primary" data-send-launch disabled=${!n} onClick=${() => ctrl.sendToMolecularPhysics()} title="Copy the selected molecule into Molecular Physics and get the launcher ready">🚀 Send to Molecular Physics & launch</button>
      <button className="btn small" disabled=${!n} onClick=${() => ctrl.transferMolecules('matter')} title="Copy into States of Matter">Copy to States of Matter</button>
      <button className="btn small" disabled=${!n} onClick=${() => ctrl.transferMolecules('sandbox')} title="Copy into the Sandbox">Copy to Sandbox</button>
    </div>
    <p className="hint">Molecules only cross between workspaces through these buttons (or the Workspaces panel). In Molecular Physics the launcher fires the molecule itself at the nearest other molecule — aim, then click.</p>
  <//>`;
}

/** Molecules nearest the camera target (for "zoom to products" type helpers). */
export function frameSpecies(lab, mols) { const atoms = mols.flatMap((m) => m.atoms); if (atoms.length) lab.frameMolecules(mols); return atoms.length ? centerOfMass(atoms) : null; }
