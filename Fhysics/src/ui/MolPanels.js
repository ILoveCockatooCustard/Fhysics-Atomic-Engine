// Left-panel tabs for the molecular modes: Builder, Library, Launcher, Matter, Crystals, View and
// (Chemistry mode) Reactions.
import { html, useState, useRef } from './lib.js';
import { Slider, Toggle, Section, Tag } from './widgets.js';
import { MOL_TOOLS, VIEW_STYLES } from '../molecular/molLab.js';
import { cpkCSS, symbolOf, superscriptCharge } from '../molecular/chem.js';
import { ELEMENT_BY_Z } from '../data/elements.js';
import { MOLECULE_LIBRARY } from '../data/molecules.js';
import { MATTER_DEMOS, MATTER_BY_ID } from '../molecular/matter.js';
import { CRYSTALS, CRYSTAL_IDS } from '../molecular/crystals.js';
import { CHEM_REACTIONS, CHEM_GROUPS } from '../data/chemReactions.js';
import { equationText, sideCounts } from '../molecular/chemDemo.js';

const QUICK_ELEMENTS = [1, 6, 7, 8, 9, 15, 16, 17, 35, 53, 5, 14, 11, 19, 12, 20, 26, 29, 2, 18];
const BOND_TYPES = [[1, 'Single', '—'], [2, 'Double', '='], [3, 'Triple', '≡'], ['ionic', 'Ionic', '⁺⁻']];

export function ElementChip({ Z, on, onClick }) {
  return html`<button className=${`el-chip ${on ? 'on' : ''}`} style=${{ '--c': cpkCSS(Z) }} onClick=${onClick} title=${ELEMENT_BY_Z[Z].name}>
    <i></i>${symbolOf(Z)}</button>`;
}

function ValenceList({ lab, mol }) {
  const list = lab.check(mol);
  return html`<div className="valence">
    ${list.length === 0 && html`<p className="ok-text">✓ No valence problems found.</p>`}
    ${list.map((w, i) => html`<p key=${i} className=${w.level === 'warn' ? 'warn-text' : 'muted'}>${w.level === 'warn' ? '⚠ ' : 'ℹ '}${w.text}</p>`)}
    <p className="hint">Educational check of usual bonding rules only. Passing it does <b>not</b> mean the structure is stable or exists in nature.</p>
  </div>`;
}

function FileButton({ label, accept = '.json,application/json', onFile, className = 'btn small' }) {
  const ref = useRef(null);
  return html`<span>
    <button className=${className} onClick=${() => ref.current && ref.current.click()}>${label}</button>
    <input type="file" accept=${accept} ref=${ref} style=${{ display: 'none' }} onChange=${(e) => { const f = e.target.files[0]; if (f) onFile(f); e.target.value = ''; }} />
  </span>`;
}

// ---------------------------------------------------------------- Builder
export function MolBuilderPanel({ ctrl, onOpenTable, extra = null }) {
  const lab = ctrl.mol;
  const sel = lab.selected();
  const m = lab.primary();
  const [name, setName] = useState('');
  const tool = MOL_TOOLS.find((t) => t.id === lab.tool);
  return html`<div className="panel-body">
    <${Section} title="Tool">
      <div className="seg mol-tools" role="group" aria-label="Construction tool">
        ${MOL_TOOLS.map((t) => html`<button key=${t.id} data-tool=${t.id} className=${lab.tool === t.id ? 'on' : ''} onClick=${() => lab.setTool(t.id)} title=${t.hint}>${t.icon} ${t.label}</button>`)}
      </div>
      <p className="hint">${tool ? tool.hint : ''}</p>
    <//>
    <${Section} title="Element" badge=${`${symbolOf(lab.element)} · ${ELEMENT_BY_Z[lab.element].name}`}>
      <div className="el-grid">
        ${QUICK_ELEMENTS.map((Z) => html`<${ElementChip} key=${Z} Z=${Z} on=${lab.element === Z} onClick=${() => lab.setElement(Z)} />`)}
      </div>
      <div className="btn-row"><button className="btn small" onClick=${onOpenTable}>Any element… (periodic table)</button></div>
    <//>
    <${Section} title="Bond type">
      <div className="seg" role="group" aria-label="Bond type">
        ${BOND_TYPES.map(([o, label, sym]) => html`<button key=${String(o)} data-bond=${String(o)} className=${lab.bondOrder === o ? 'on' : ''} onClick=${() => lab.setBondOrder(o)}>${sym} ${label}</button>`)}
      </div>
      <p className="hint">${lab.bondOrder === 'ionic'
        ? 'Ionic: one electron moves from the less to the more electronegative atom, giving ions (e.g. Na⁺ Cl⁻) that attract electrostatically.'
        : 'Covalent bonds share electron pairs: single (1 pair), double (2) or triple (3). Multiple bonds are shorter and stiffer.'}</p>
    <//>
    <${Section} title="Edit" badge=${`${sel.length} selected`}>
      <div className="btn-grid">
        <button className="btn small primary" onClick=${() => lab.autoArrange()} title="Arrange the selected (or all) molecules into realistic shapes: VSEPR bond angles and covalent bond lengths">Auto-arrange</button>
        <button className="btn small" onClick=${() => lab.undo()} disabled=${!lab.undoStack.length} title="Undo (Ctrl+Z)">↶ Undo</button>
        <button className="btn small" onClick=${() => lab.redo()} disabled=${!lab.redoStack.length} title="Redo (Ctrl+Y)">↷ Redo</button>
        <button className="btn small" onClick=${() => lab.duplicateSelection()} disabled=${!sel.length} title="Duplicate (Ctrl+D)">Duplicate</button>
        <button className="btn small" onClick=${() => lab.copySelection()} disabled=${!sel.length} title="Copy (Ctrl+C)">Copy</button>
        <button className="btn small" onClick=${() => lab.paste()} disabled=${!lab.clipboard} title="Paste (Ctrl+V)">Paste</button>
        <button className="btn small" onClick=${() => lab.selectAll()} title="Select all (Ctrl+A)">Select all</button>
        <button className="btn small danger" onClick=${() => lab.deleteSelection()} disabled=${!sel.length} title="Delete (Del)">Delete</button>
        <button className="btn small danger" onClick=${() => lab.clearScene()}>Clear scene</button>
      </div>
      <div className="rot-row">
        <span className="muted">Rotate 15°</span>
        ${['x', 'y', 'z'].map((ax) => html`<button key=${ax} className="btn small" onClick=${() => lab.rotateSelection(ax, 15)} disabled=${!sel.length}>${ax.toUpperCase()}↻</button>`)}
        ${['x', 'y', 'z'].map((ax) => html`<button key=${`-${ax}`} className="btn small" onClick=${() => lab.rotateSelection(ax, -15)} disabled=${!sel.length}>${ax.toUpperCase()}↺</button>`)}
      </div>
      <p className="hint">Select tool: drag a molecule to move it, <kbd>Alt</kbd>+drag to rotate it. Atom tool: drag an atom to reposition it.</p>
    <//>
    ${m && m.kind !== 'lj' && html`<${Section} title="Selected molecule" badge=${lab.formula(m)}>
      <div className="kv-grid">
        <div className="kv"><span>Formula</span><b>${lab.formula(m)}</b></div>
        <div className="kv"><span>Molecular mass</span><b>${lab.mass(m).toFixed(3)} u (g/mol) <${Tag} kind="data">data<//></b></div>
        <div className="kv"><span>Atoms / bonds</span><b>${m.atoms.length} / ${m.bonds.length}</b></div>
      </div>
      <div className="name-row">
        <input className="text" placeholder=${m.name} value=${name} maxLength="60" aria-label="Molecule name" onChange=${(e) => setName(e.target.value)} />
        <button className="btn small" onClick=${() => { lab.renameSelection(name); setName(''); }} disabled=${!name.trim()}>Rename</button>
      </div>
      <div className="btn-row wrap">
        <button className="btn small primary" onClick=${() => { lab.saveSelectedToCollection(name); setName(''); }}>★ Save to My molecules</button>
        <button className="btn small" onClick=${() => lab.exportSelection()}>Export JSON</button>
        <${FileButton} label="Import JSON" onFile=${(f) => lab.importFile(f)} />
      </div>
      <${ValenceList} lab=${lab} mol=${m} />
    <//>`}
    ${extra}
    ${!m && html`<${Section} title="Files">
      <div className="btn-row wrap">
        <button className="btn small" onClick=${() => lab.exportSelection()}>Export all as JSON</button>
        <${FileButton} label="Import molecules (JSON)" onFile=${(f) => lab.importFile(f)} />
      </div>
      <p className="hint">Molecule files use the format "nucleus-engine-molecules". Imported files are checked atom by atom; invalid entries are skipped.</p>
    <//>`}
  </div>`;
}

// ---------------------------------------------------------------- Library
export function MolLibraryPanel({ ctrl }) {
  const lab = ctrl.mol;
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('All');
  const cats = ['All', ...new Set(MOLECULE_LIBRARY.map((e) => e.category))];
  const ql = q.trim().toLowerCase();
  const match = (e) => (cat === 'All' || e.category === cat) && (!ql || e.name.toLowerCase().includes(ql) || e.formula.toLowerCase().includes(ql) || e.id.includes(ql) || (e.atoms && lab.formulaPlain({ atoms: e.atoms.map((s) => ({ Z: lab.zOf(s) })) }).toLowerCase().includes(ql.replace(/[₀-₉]/g, (c) => String(c.charCodeAt(0) - 8320)))));
  const list = MOLECULE_LIBRARY.filter(match);
  const launchIt = (src) => { lab.setLauncher('source', src); ctrl.setTab('leftTab', 'launch'); lab.setTool('aim'); };
  return html`<div className="panel-body">
    <${Section} title="Molecular library" badge=${`${MOLECULE_LIBRARY.length}`}>
      <input className="search wide" placeholder="Search name or formula (e.g. caffeine, H2O)" value=${q} onChange=${(e) => setQ(e.target.value)} aria-label="Search the molecular library" />
      <div className="chips">${cats.map((c) => html`<button key=${c} className=${`chip small ${cat === c ? 'on' : ''}`} onClick=${() => setCat(c)}>${c}</button>`)}</div>
      <div className="mol-list">
        ${list.length === 0 && html`<p className="muted">No match.</p>`}
        ${list.map((e) => html`<div key=${e.id} className="mol-item">
          <div className="mol-item-head"><b>${e.name}</b><span className="mol-formula">${e.formula}</span></div>
          <p>${e.description}</p>
          <div className="btn-row">
            <button className="btn small primary" data-add=${e.id} onClick=${() => lab.addLibrary(e.id)}>Add to chamber</button>
            ${!e.generator && html`<button className="btn small" onClick=${() => launchIt(`lib:${e.id}`)}>Launch…</button>`}
          </div>
        </div>`)}
      </div>
      <p className="hint">Geometries come from the built-in arranger (VSEPR angles, covalent radii) — close to real shapes for small molecules, approximate for rings. The library is a data file: <code>src/data/molecules.js</code>.</p>
    <//>
    <${Section} title="My molecules" badge=${`${lab.collection.length}`}>
      ${lab.collection.length === 0 && html`<p className="muted">Build a molecule, select it and press ★ Save in the Build tab. Saved molecules stay in this browser.</p>`}
      <div className="mol-list">
        ${lab.collection.map((e) => html`<div key=${e.id} className="mol-item mine">
          <div className="mol-item-head"><b>${e.name}</b><span className="mol-formula">${e.formula}</span></div>
          <div className="btn-row">
            <button className="btn small primary" onClick=${() => lab.addFromCollection(e.id)}>Add</button>
            <button className="btn small" onClick=${() => launchIt(`col:${e.id}`)}>Launch…</button>
            <button className="btn small danger" onClick=${() => lab.deleteFromCollection(e.id)} aria-label=${`Delete ${e.name}`}>Delete</button>
          </div>
        </div>`)}
      </div>
      <div className="btn-row wrap">
        <button className="btn small" onClick=${() => lab.exportCollection()} disabled=${!lab.collection.length}>Export collection</button>
        <${FileButton} label="Import into collection" onFile=${(f) => lab.importFile(f, { toCollection: true })} />
      </div>
    <//>
  </div>`;
}

// ---------------------------------------------------------------- Launcher
export function LauncherPanel({ ctrl }) {
  const lab = ctrl.mol;
  const L = lab.launcher;
  const s = lab.sim.settings;
  const target = L.targetId != null ? lab.sim.findMolecule(L.targetId) : null;
  const log = lab.sim.collisionLog.slice(-8).reverse();
  return html`<div className="panel-body">
    <${Section} title="Molecular launcher">
      <label className="select-row"><span>Projectile</span>
        <select value=${L.source} onChange=${(e) => lab.setLauncher('source', e.target.value)} aria-label="Projectile">
          ${lab.sourceOptions().map(([v, l]) => html`<option key=${v} value=${v}>${l}</option>`)}
        </select>
      </label>
      <${Slider} label="Launch speed" value=${L.speed} min=${5} max=${150} step=${1} onChange=${(v) => lab.setLauncher('speed', v)} format=${(v) => `${v.toFixed(0)} Å/s (sim units)`} />
      <${Slider} label="Number of projectiles" value=${L.count} min=${1} max=${12} step=${1} onChange=${(v) => lab.setLauncher('count', v)} format=${(v) => `${v}`} />
      <${Slider} label="Spread" value=${L.spread} min=${0.5} max=${5} step=${0.1} onChange=${(v) => lab.setLauncher('spread', v)} format=${(v) => `${v.toFixed(1)} Å`} />
      <div className="seg" role="group" aria-label="Aiming">
        <button className=${L.aimMode === 'mouse' ? 'on' : ''} onClick=${() => lab.setLauncher('aimMode', 'mouse')}>Aim with mouse</button>
        <button className=${L.aimMode === 'target' ? 'on' : ''} onClick=${() => lab.setLauncher('aimMode', 'target')} disabled=${!target}>At target</button>
      </div>
      <div className="btn-row wrap">
        <button className="btn small" onClick=${() => lab.setTargetFromSelection()} disabled=${L.source === 'self'}>Use selected molecule as target</button>
        <button className="btn small" data-aim-nearest onClick=${() => lab.aimAtNearest()}>Aim at nearest other molecule</button>
        ${target && html`<span className="muted">Target: ${target.name}</span>`}
      </div>
      ${L.source === 'self' && html`<p className="hint">The projectile is the selected molecule itself${lab.primary() ? ` (${lab.primary().name})` : ' — select one first'}: it is moved to the launch point and fired. Molecules built in the Compound Builder arrive here with "Send to Molecular Physics".</p>`}
      <div className="btn-row">
        <button className=${`btn ${lab.tool === 'aim' ? 'on-btn' : ''}`} onClick=${() => lab.setTool(lab.tool === 'aim' ? 'select' : 'aim')}>◎ ${lab.tool === 'aim' ? 'Aiming — click in the view' : 'Aim in the view'}</button>
        <button className="btn primary" data-launch onClick=${() => lab.launch()}>🚀 Launch</button>
      </div>
      <p className="hint">With the Aim tool the dashed line previews the path (including wall bounces and gravity). Click in the view to fire.</p>
    <//>
    <${Section} title="Impact settings">
      <${Slider} label="Collision elasticity" value=${s.restitution} min=${0} max=${1} step=${0.05} onChange=${(v) => lab.setSetting('restitution', v)}
        format=${(v) => (v >= 1 ? '1.00 (elastic)' : v <= 0 ? '0 (perfectly inelastic)' : v.toFixed(2))} hint="Coefficient of restitution for contacts between molecules. Momentum is always conserved." />
      <${Toggle} label="Slow-motion impact playback" checked=${L.slowMo} onChange=${(v) => lab.setLauncher('slowMo', v)} hint="Slows the simulation for a moment when a launched molecule hits something" />
      <${Toggle} label="Thermal bath (Brownian kicks)" checked=${s.thermostat} onChange=${(v) => lab.setSetting('thermostat', v)} hint="Turn off for clean collision experiments: the bath slowly brings every molecule to the set temperature" />
      <${Toggle} label="Gravity" checked=${s.gravity} onChange=${(v) => lab.setSetting('gravity', v)} />
    <//>
    <${Section} title="Collision events" badge=${`${lab.sim.counters.collisions} total`}>
      ${log.length === 0 && html`<p className="muted">No collisions between molecules yet.</p>`}
      <ul className="log">
        ${log.map((c, i) => html`<li key=${i} style=${{ '--c': c.launchedA || c.launchedB ? '#ffd166' : '#5ef0ff' }}>
          <span className="log-t">${c.t.toFixed(2)}s</span>
          <span className="log-x">${c.a} ↔ ${c.b} · ${c.rel.toFixed(0)} Å/s · ΔKE ${c.dA >= 0 ? '+' : ''}${c.dA.toFixed(0)} / ${c.dB >= 0 ? '+' : ''}${c.dB.toFixed(0)}${Math.abs(c.after - c.before) > 1 ? ` · ${c.after < c.before ? `${(c.before - c.after).toFixed(0)} into rotation/vibration${c.e < 1 ? ' & heat' : ''}` : `${(c.after - c.before).toFixed(0)} from rotation/vibration`}` : ''}</span>
        </li>`)}
      </ul>
      <p className="hint">ΔKE = change of each molecule's centre-of-mass kinetic energy (sim units, illustrative). Energy not in the centre-of-mass motion goes into rotation and bond vibration — or is lost as heat in inelastic contacts. Collisions use simplified contact physics; molecules never react here (reactions are in the Reaction Laboratory submode).</p>
    <//>
  </div>`;
}

// ---------------------------------------------------------------- States of matter
export function MatterPanel({ ctrl }) {
  const lab = ctrl.mol;
  const s = lab.sim.settings;
  const cur = lab.scene.kind === 'matter' ? lab.scene.id : null;
  const opts = lab.matterOpts || { density: 1, volume: 1 };
  const phase = lab.matter && lab.matter.phase;
  return html`<div className="panel-body">
    <${Section} title="States of matter" badge="illustrative">
      <div className="matter-grid">
        ${MATTER_DEMOS.map((d) => html`<button key=${d.id} data-matter=${d.id} className=${`btn small ${cur === d.id ? 'on-btn' : ''}`} onClick=${() => lab.loadMatter(d.id)} title=${d.about}>
          <span className="mg-icon">${d.icon}</span>${d.name}</button>`)}
      </div>
      ${cur && html`<p className="hint">${MATTER_BY_ID[cur].about}</p>`}
      ${cur === 'diffusion' && lab.sim.partition && html`<div className="btn-row"><button className="btn primary" onClick=${() => lab.removePartition()}>Remove the partition</button></div>`}
    <//>
    ${cur && html`<${Section} title="Readout">
      <div className="kv-grid">
        <div className="kv"><span>Phase (structural estimate)</span><b>${phase ? phase.label : '—'}</b></div>
        <div className="kv"><span>Mean close neighbours</span><b>${phase ? phase.coordination.toFixed(1) : '—'}</b></div>
        <div className="kv"><span>Temperature now / target</span><b>${lab.sim.temperature().toFixed(0)} / ${lab.sim.targetTemperature().toFixed(0)} K*</b></div>
        <div className="kv"><span>Particles</span><b>${lab.sim.atomCount()}</b></div>
      </div>
      ${lab.sim.ramp && html`<p className="hint">Temperature ramp running: ${lab.sim.ramp.from.toFixed(0)} → ${lab.sim.ramp.to.toFixed(0)} K* over ${lab.sim.ramp.dur.toFixed(0)} s.</p>`}
    <//>`}
    <${Section} title="Conditions">
      <${Slider} label="Temperature (target)" value=${s.temperature} min=${0} max=${800} step=${5} onChange=${(v) => lab.setSetting('temperature', v)} format=${(v) => `${v.toFixed(0)} K*`} hint="Setting it cancels a running ramp" />
      <${Toggle} label="Thermostat (heat bath)" checked=${s.thermostat} onChange=${(v) => lab.setSetting('thermostat', v)} />
      <${Slider} label="Thermostat strength" value=${s.friction} min=${0.05} max=${5} step=${0.05} onChange=${(v) => lab.setSetting('friction', v)} format=${(v) => `${v.toFixed(2)} /s`} />
      <${Slider} label="Attraction between particles" value=${s.attraction} min=${0} max=${2} step=${0.05} onChange=${(v) => lab.setSetting('attraction', v)} format=${(v) => `${v.toFixed(2)}×`} hint="Molecules only; the Lennard-Jones particles of these demos use a fixed argon-like attraction" />
      <${Slider} label="Chamber volume" value=${opts.volume} min=${0.6} max=${1.8} step=${0.05} onChange=${(v) => { lab.matterOpts = { ...opts, volume: v }; if (cur) lab.loadMatter(cur, { volume: v }); else lab.notify(); }} format=${(v) => `${v.toFixed(2)}× (${(lab.sim.volume() / 1000).toFixed(1)} nm³)`} hint="Rebuilds the current demonstration in a larger or smaller chamber" />
      <${Slider} label="Particle density" value=${opts.density} min=${0.4} max=${2.5} step=${0.05} onChange=${(v) => { lab.matterOpts = { ...opts, density: v }; if (cur) lab.loadMatter(cur, { density: v }); else lab.notify(); }} format=${(v) => `${v.toFixed(2)}×`} hint="Rebuilds the current demonstration with more or fewer particles" />
      <p className="hint"><${Tag} kind="illu">illustrative<//> Lennard-Jones particles with argon-like size (σ ≈ 3.4 Å). K* = illustrative kelvin (k<sub>B</sub> = 1 sim unit): the model melts near 200 K*, real argon at 84 K. Times, pressures and energies are simulation units, and the phase label is a structural estimate.</p>
    <//>
  </div>`;
}

// ---------------------------------------------------------------- Crystals
export function CrystalPanel({ ctrl }) {
  const lab = ctrl.mol;
  const o = lab.crystalOpts;
  const def = CRYSTALS[o.type];
  const mol = lab.sim.molecules.find((m) => m.kind === 'crystal');
  const els = Object.keys(def.elements);
  const el = o.element && def.elements[o.element] ? o.element : def.defaultEl;
  return html`<div className="panel-body">
    <${Section} title="Crystal generator">
      <div className="matter-grid">
        ${CRYSTAL_IDS.map((id) => html`<button key=${id} data-crystal=${id} className=${`btn small ${lab.scene.kind === 'crystal' && lab.scene.id === id ? 'on-btn' : ''}`} onClick=${() => lab.loadCrystal(id, { element: null })}>${CRYSTALS[id].name}</button>`)}
      </div>
      ${els.length > 1 && html`<label className="select-row"><span>Element</span>
        <select value=${el} onChange=${(e) => lab.loadCrystal(o.type, { element: e.target.value })}>${els.map((k) => html`<option key=${k} value=${k}>${k} (a = ${def.elements[k]} Å)</option>`)}</select>
      </label>`}
      <${Slider} label="Unit cells per edge" value=${o.cells} min=${1} max=${5} step=${1} onChange=${(v) => lab.loadCrystal(o.type, { cells: v })} format=${(v) => `${v} × ${v} × ${v}`} />
      <${Slider} label="Displayed atom size" value=${lab.view.atomScale} min=${0.5} max=${2} step=${0.05} onChange=${(v) => lab.setView('atomScale', v)} format=${(v) => `${v.toFixed(2)}×`} />
      <${Toggle} label="Auto-rotate the view" checked=${lab.view.autoRotate} onChange=${(v) => lab.setView('autoRotate', v)} />
      <div className="btn-row"><button className="btn primary" onClick=${() => lab.loadCrystal(o.type)}>${mol ? 'Rebuild' : 'Build'} ${def.name}</button></div>
    <//>
    <${Section} title=${def.name}>
      <div className="kv-grid">
        <div className="kv"><span>Lattice constant a</span><b>${def.elements[el]} Å <${Tag} kind="data">data<//></b></div>
        ${o.type === 'graphite' && html`<div className="kv"><span>Layer spacing</span><b>${def.layerSpacing} Å <${Tag} kind="data">data<//></b></div>`}
        <div className="kv"><span>Coordination number</span><b>${def.coordination}${mol && mol.crystal && mol.crystal.maxCoordination != null ? ` (found ${mol.crystal.maxCoordination})` : ''}</b></div>
        ${mol && mol.crystal && mol.crystal.nn && html`<div className="kv"><span>Nearest-neighbour distance</span><b>${mol.crystal.nn.toFixed(3)} Å</b></div>`}
        ${mol && html`<div className="kv"><span>Atoms shown</span><b>${mol.atoms.length}</b></div>`}
      </div>
      <p className="hint">${def.about}</p>
      <p className="hint">Click an atom (Select tool) to see its neighbour count in the Inspect tab. Lines join nearest neighbours: covalent bonds in diamond and graphite, geometry guides in metals and salts.</p>
    <//>
  </div>`;
}

// ---------------------------------------------------------------- View & physics settings
export function MolViewPanel({ ctrl }) {
  const lab = ctrl.mol;
  const v = lab.view;
  const s = lab.sim.settings;
  const b = lab.sim.box;
  const R = ctrl.renderer;
  const sel = lab.selected();
  // a camera button takes over from a demonstration's automatic camera
  const manual = (fn) => () => { if (lab.demo && lab.demoOpts.autoCamera) lab.setDemoOpt('autoCamera', false); fn(); };
  const frameSel = manual(() => lab.frameMolecules(sel.length ? sel : lab.sim.molecules));
  return html`<div className="panel-body">
    <${Section} title="Molecular rendering">
      <div className="seg" role="group" aria-label="Rendering style">
        ${VIEW_STYLES.map(([k, l]) => html`<button key=${k} data-style=${k} className=${v.style === k ? 'on' : ''} onClick=${() => lab.setView('style', k)}>${l}</button>`)}
      </div>
      <${Toggle} label="Electron cloud illustration" checked=${v.clouds} onChange=${(x) => lab.setView('clouds', x)} hint="Soft glow showing roughly where the electrons are (illustrative)" />
      <${Toggle} label="Element labels" checked=${v.labels} onChange=${(x) => lab.setView('labels', x)} />
      <${Toggle} label="Bond length labels" checked=${v.lengthLabels} onChange=${(x) => lab.setView('lengthLabels', x)} hint="For the selected molecules (or all, in small scenes)" />
      <${Toggle} label="Bond angle labels" checked=${v.angleLabels} onChange=${(x) => lab.setView('angleLabels', x)} />
      <${Toggle} label="Colour by temperature" checked=${v.colorMode === 'temperature'} onChange=${(x) => lab.setView('colorMode', x ? 'temperature' : 'cpk')} hint="Each atom coloured by its kinetic energy; off = standard CPK element colours" />
      <${Toggle} label="Velocity vectors" checked=${v.vectors} onChange=${(x) => lab.setView('vectors', x)} />
      <${Slider} label="Molecular trails" value=${v.trails} min=${0} max=${60} step=${1} onChange=${(x) => lab.setView('trails', x)} format=${(x) => (x < 2 ? 'off' : `${x} samples`)} />
      <${Slider} label="Atom size" value=${v.atomScale} min=${0.5} max=${2} step=${0.05} onChange=${(x) => lab.setView('atomScale', x)} format=${(x) => `${x.toFixed(2)}×`} />
      <div className="cpk-note">Colours: standard CPK scheme — <span style=${{ color: cpkCSS(6) }}>C</span> <span style=${{ color: cpkCSS(1) }}>H</span> <span style=${{ color: cpkCSS(8) }}>O</span> <span style=${{ color: cpkCSS(7) }}>N</span> <span style=${{ color: cpkCSS(16) }}>S</span> <span style=${{ color: cpkCSS(17) }}>Cl</span></div>
    <//>
    <${Section} title="Camera">
      <div className="btn-grid">
        <button className="btn small" onClick=${manual(() => R && R.frameMolecular(b))}>Fit chamber</button>
        <button className="btn small" onClick=${frameSel}>Zoom to ${sel.length ? 'selection' : 'molecules'}</button>
        <button className="btn small" onClick=${manual(() => R && R.axisView('front', [0, 0, 0], Math.max(b.x, b.y) * 2.6 + 6))}>Front</button>
        <button className="btn small" onClick=${manual(() => R && R.axisView('top', [0, 0, 0], Math.max(b.x, b.z) * 2.6 + 6))}>Top</button>
        <button className="btn small" onClick=${manual(() => R && R.axisView('side', [0, 0, 0], Math.max(b.y, b.z) * 2.6 + 6))}>Side</button>
        ${lab.demo && html`<button className=${`btn small ${lab.demoOpts.autoCamera ? 'on-btn' : ''}`} onClick=${() => lab.setDemoOpt('autoCamera', !lab.demoOpts.autoCamera)}>🎥 Auto camera</button>`}
      </div>
      <${Toggle} label="Auto-rotate" checked=${v.autoRotate} onChange=${(x) => lab.setView('autoRotate', x)} />
      <p className="hint">Left-drag (empty space): orbit · right-drag: pan · wheel: zoom · double-click a molecule: centre it.</p>
    <//>
    <${Section} title="Chamber" badge=${`${(lab.sim.volume() / 1000).toFixed(1)} nm³`}>
      <${Slider} label="Width" value=${b.x * 2} min=${8} max=${120} step=${1} onChange=${(x) => { lab.sim.setBox(x / 2, b.y, b.z); lab.touch(); lab.notify(); }} format=${(x) => `${x.toFixed(0)} Å`} />
      <${Slider} label="Height" value=${b.y * 2} min=${8} max=${120} step=${1} onChange=${(x) => { lab.sim.setBox(b.x, x / 2, b.z); lab.touch(); lab.notify(); }} format=${(x) => `${x.toFixed(0)} Å`} />
      <${Slider} label="Depth" value=${b.z * 2} min=${8} max=${120} step=${1} onChange=${(x) => { lab.sim.setBox(b.x, b.y, x / 2); lab.touch(); lab.notify(); }} format=${(x) => `${x.toFixed(0)} Å`} />
    <//>
    <${Section} title="Molecular physics" badge="simplified">
      <${Slider} label="Temperature (heat bath)" value=${s.temperature} min=${0} max=${1000} step=${5} onChange=${(x) => lab.setSetting('temperature', x)} format=${(x) => `${x.toFixed(0)} K*`} />
      <${Toggle} label="Thermal bath (Brownian motion)" checked=${s.thermostat} onChange=${(x) => lab.setSetting('thermostat', x)} />
      <${Slider} label="Bath strength" value=${s.friction} min=${0.05} max=${5} step=${0.05} onChange=${(x) => lab.setSetting('friction', x)} format=${(x) => `${x.toFixed(2)} /s`} />
      <${Slider} label="Intermolecular attraction" value=${s.attraction} min=${0} max=${3} step=${0.05} onChange=${(x) => lab.setSetting('attraction', x)} format=${(x) => `${x.toFixed(2)}×`} />
      <${Slider} label="Bond stiffness" value=${s.bondStiffness} min=${0.25} max=${3} step=${0.05} onChange=${(x) => lab.setSetting('bondStiffness', x)} format=${(x) => `${x.toFixed(2)}×`} hint="Softer bonds vibrate with larger, slower oscillations" />
      <${Slider} label="Ion attraction (Coulomb)" value=${s.coulomb} min=${0} max=${3} step=${0.05} onChange=${(x) => lab.setSetting('coulomb', x)} format=${(x) => `${x.toFixed(2)}×`} />
      <${Toggle} label="Gravity" checked=${s.gravity} onChange=${(x) => lab.setSetting('gravity', x)} />
      <p className="hint">Harmonic bonds, VSEPR angle springs, softened Lennard-Jones contacts and impulse collisions, integrated with velocity Verlet (1/480 s sub-steps). Lengths are real (Å); time, speed and energy are simulation units.</p>
    <//>
  </div>`;
}

// ---------------------------------------------------------------- Chemistry: reaction demonstrations
export function EnergyProfile({ dH }) {
  // reactants at 0, products at ΔH, an illustrative activation hump in between
  const W = 260, H = 110, pad = 14;
  const max = Math.max(Math.abs(dH), 1);
  const yR = dH < 0 ? 38 : 78, yP = dH < 0 ? 78 : 38;
  const peak = 14;
  const path = `M${pad},${yR} L70,${yR} C105,${yR} 110,${peak} 130,${peak} C150,${peak} 155,${yP} 190,${yP} L${W - pad},${yP}`;
  return html`<svg className="energy-profile" viewBox=${`0 0 ${W} ${H}`} role="img" aria-label=${`Energy profile: ΔH = ${dH} kJ`}>
    <path d=${path} fill="none" stroke="currentColor" strokeWidth="2" />
    <line x1="200" y1=${yR} x2="200" y2=${yP} stroke=${dH < 0 ? '#ff9a3c' : '#5aa7ff'} strokeWidth="2" markerEnd="" />
    <text x="206" y=${(yR + yP) / 2 + 4} className="ep-dh" fill=${dH < 0 ? '#ffb36b' : '#8cc4ff'}>ΔH ${dH > 0 ? '+' : ''}${dH}</text>
    <text x=${pad} y=${yR - 6} className="ep-t">reactants</text>
    <text x=${W - pad} y=${yP - 6} className="ep-t" textAnchor="end">products</text>
    <text x="130" y=${peak - 4} className="ep-t" textAnchor="middle">activation (illustrative)</text>
    <text x=${pad} y=${H - 4} className="ep-t">${dH < 0 ? 'exothermic: energy released' : 'endothermic: energy absorbed'} · |ΔH| = ${max} kJ</text>
  </svg>`;
}

export function ChemPanel({ ctrl }) {
  const lab = ctrl.mol;
  const [group, setGroup] = useState('All');
  const chem = lab.chem;
  const items = CHEM_REACTIONS.filter((r) => group === 'All' || r.group === group);
  const run = (id) => { lab.loadChem(id); ctrl.play(); };
  return html`<div className="panel-body">
    ${chem && html`<${Section} title="Current reaction" badge=${chem.phase === 'done' ? 'complete' : chem.phase === 'transition' ? 'bonds rearranging' : chem.phase === 'approach' ? (ctrl.state === 'playing' ? 'reactants approaching' : 'press Play') : ''}>
      <div className="chem-eq">${chem.equation}</div>
      <${EnergyProfile} dH=${chem.reaction.dH} />
      <p className="hint">${chem.reaction.about}</p>
      <${ConservationTable} chem=${chem} />
      <div className="btn-row">
        <button className="btn small primary" onClick=${() => run(chem.reaction.id)}>↻ Run again</button>
      </div>
    <//>`}
    <${Section} title="Reaction demonstrations" badge="predefined">
      <div className="chips">${['All', ...CHEM_GROUPS].map((g) => html`<button key=${g} className=${`chip small ${group === g ? 'on' : ''}`} onClick=${() => setGroup(g)}>${g}</button>`)}</div>
      <div className="lib">
        ${items.map((r) => html`<div key=${r.id} className="lib-item chem-item">
          <div className="lib-head static">
            <span className="lib-title">${r.title}</span>
            <span className="lib-eq">${equationText(r)}</span>
            <span className=${r.dH < 0 ? 'exo' : 'endo'}>ΔH ≈ ${r.dH > 0 ? '+' : ''}${r.dH} kJ ${r.dHNote ? `(${r.dHNote})` : ''} · ${r.dH < 0 ? 'exothermic' : 'endothermic'} <${Tag} kind="data">data<//></span>
          </div>
          <button className="btn small primary lib-run" data-chem=${r.id} onClick=${() => run(r.id)}>▶ Run</button>
        </div>`)}
      </div>
      <p className="hint"><b>Chemical</b> reactions rearrange electrons and bonds; every nucleus (and so every element) is unchanged, and energies are a few eV per bond (hundreds of kJ per mole). <b>Nuclear</b> reactions (Nuclear mode) change the nuclei themselves and release millions of times more energy per event.</p>
      <p className="hint">These are fixed, balanced textbook demonstrations — the engine does not predict reactions. The all-at-once bond rearrangement, timing and speeds are illustrative; ΔH values are rounded literature data.</p>
    <//>
  </div>`;
}

export function ConservationTable({ chem }) {
  const r = chem.reaction;
  const a = sideCounts(r.reactants), b = sideCounts(r.products);
  const syms = [...new Set([...a.keys(), ...b.keys()])];
  const measured = chem.result;
  return html`<table className="cons-table">
    <thead><tr><th>Element</th><th>Reactants</th><th>Products</th><th></th></tr></thead>
    <tbody>
      ${syms.map((s) => html`<tr key=${s}><td>${s}</td><td>${a.get(s) || 0}</td><td>${b.get(s) || 0}</td><td>${a.get(s) === b.get(s) ? '✓' : '✗'}</td></tr>`)}
    </tbody>
    <tfoot><tr><td colSpan="4">${measured ? (measured.conserved ? '✓ Counted in the simulation after the reaction: every atom conserved.' : '✗ Atom counts differ!') : 'Atoms are counted again in the simulation when the reaction completes.'}</td></tr></tfoot>
  </table>`;
}

export { superscriptCharge };
