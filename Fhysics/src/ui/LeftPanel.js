// Left sidebar: Spawn (element/isotope/projectiles), Presets, Environment.
import { html, useState } from './lib.js';
import { Slider, Toggle, Section, Tag } from './widgets.js';
import { ELEMENT_BY_Z, CATEGORY_LABELS, formatHalfLife, MODE_LABELS, nuclideLabel } from '../data/elements.js';
import { PRESETS } from '../data/presets.js';
import { CATEGORY_COLORS } from './PeriodicTable.js';
import { AtomBuilder } from './AtomBuilder.js';
import { StellarSection } from './Stellar.js';
import { MolBuilderPanel, MolLibraryPanel, LauncherPanel, MatterPanel, CrystalPanel, MolViewPanel } from './MolPanels.js';
import { SubmodeSelector, ReactionLabPanel, DemosPanel, BuilderSend } from './ChemWorkshop.js';

function isoTag(iso) {
  if (iso.stable) return html`<${Tag} kind="stable">stable<//>`;
  const mode = iso.modes.map((m) => MODE_LABELS[m.mode]).join(' / ');
  return html`<${Tag} kind="radio">${mode} · ${formatHalfLife(iso.halfLife)}<//>`;
}

function SpawnPanel({ ctrl, onOpenTable, tableOpen }) {
  const sel = ctrl.selection;
  const el = ELEMENT_BY_Z[sel.Z];
  return html`
    <div className="panel-body">
      <${Section} title="Element">
        <button className="element-card" onClick=${onOpenTable} style=${{ '--c': CATEGORY_COLORS[el.category] }} title="Open the periodic table">
          <div className="ec-z">${el.Z}</div>
          <div className="ec-sym">${el.symbol}</div>
          <div className="ec-name">${el.name}</div>
          <div className="ec-w">${el.weightLabel} u</div>
          <div className="ec-cat">${CATEGORY_LABELS[el.category]}</div>
          <div className="ec-open">${tableOpen ? 'Periodic table open ▾' : 'Choose element ▸'}</div>
        </button>
      <//>
      <${Section} title="Isotope" badge=${`${el.isotopes.length}`}>
        <div className="iso-list">
          ${el.isotopes.map((iso) => html`
            <button key=${iso.key}
              className=${`iso ${sel.A === iso.A && sel.isomer === iso.isomer ? 'sel' : ''}`}
              onClick=${() => ctrl.setSelection({ A: iso.A, isomer: iso.isomer })}>
              <span className="iso-name">${nuclideLabel(iso.Z, iso.A, iso.isomer)}</span>
              <span className="iso-np">${iso.Z}p · ${iso.N}n</span>
              ${isoTag(iso)}
            </button>`)}
        </div>
      <//>
      <${Section} title="Spawn">
        <${Toggle} label="Spawn as bare nucleus (fully ionised)" checked=${sel.ionized}
          onChange=${(v) => ctrl.setSelection({ ionized: v })}
          hint="Bare nuclei have no electrons, carry charge +Z and feel Coulomb repulsion" />
        <div className="btn-row">
          <button className="btn primary" onClick=${() => ctrl.spawnSelected(1)}>Spawn atom</button>
          <button className="btn" onClick=${() => ctrl.spawnSelected(5)}>×5</button>
          <button className="btn" onClick=${() => ctrl.populate()} title="Spawn a batch sized by the Particle density slider">Populate</button>
        </div>
        <p className="hint">Tip: <kbd>Shift</kbd> + click in the scene to place an atom at the cursor. Drag atoms to move or throw them.</p>
      <//>
      <${Section} title="Projectiles" badge=${ctrl.selectedBody() ? 'at selected' : 'at centre'}>
        <div className="proj-grid">
          <button className="btn proj n" onClick=${() => ctrl.fire('slowNeutron')} title="Thermal neutron — best for splitting U-235 / Pu-239">Slow neutron</button>
          <button className="btn proj n" onClick=${() => ctrl.fire('fastNeutron')} title="Fast neutron (~2 MeV) — can split U-238">Fast neutron</button>
          <button className="btn proj p" onClick=${() => ctrl.fire('proton')}>Proton</button>
          <button className="btn proj p" onClick=${() => ctrl.fire('deuteron')}>Deuteron</button>
          <button className="btn proj a" onClick=${() => ctrl.fire('alpha')}>α particle</button>
        </div>
      <//>
      <${Section} title="Scene">
        <div className="btn-row">
          <button className="btn danger" onClick=${() => ctrl.deleteSelected()} disabled=${!ctrl.selectedBody()}>Delete selected</button>
          <button className="btn danger" onClick=${() => ctrl.clearScene()}>Clear scene</button>
        </div>
      <//>
    </div>`;
}

function PresetsPanel({ ctrl }) {
  return html`
    <div className="panel-body">
      <${StellarSection} ctrl=${ctrl} />
      <p className="hint">Loading a preset replaces the scene. The simulation stays paused until you press <b>Play</b>.</p>
      ${PRESETS.map((p) => html`
        <div key=${p.id} className=${`preset ${ctrl.presetId === p.id ? 'sel' : ''}`} style=${{ '--c': p.color }}>
          <div className="preset-head">
            <span className="preset-icon">${p.icon}</span>
            <h4>${p.name}</h4>
            <button className="btn small primary" onClick=${() => ctrl.loadPreset(p.id)}>Load</button>
          </div>
          <p>${p.description}</p>
        </div>`)}
    </div>`;
}

function DeterminismSection({ ctrl }) {
  const s = ctrl.sim.settings;
  const [seedText, setSeedText] = useState(String(ctrl.seed));
  const lr = ctrl.lastReplay;
  return html`<${Section} title="Deterministic replay">
    <label className="select-row">
      <span>Random seed</span>
      <span className="seed-row">
        <input className="text seed" inputMode="numeric" value=${seedText} aria-label="Random seed"
          onChange=${(e) => setSeedText(e.target.value.replace(/[^0-9]/g, '').slice(0, 10))} />
        <button className="btn small" onClick=${() => ctrl.setSeedValue(Number(seedText || 0))} title="Reload the scene with this seed">Use</button>
        <button className="btn small" onClick=${() => { ctrl.randomizeSeed(); setSeedText(String(ctrl.seed)); }} title="Pick a new random seed">🎲</button>
      </span>
    </label>
    <${Toggle} label="Fixed time step (frame-rate independent)" checked=${s.fixedStep} onChange=${(v) => ctrl.set('fixedStep', v)}
      hint="Every physics step is exactly the chosen time step, so the same seed and inputs give the same run on any computer. Motion can look steppy at very low speeds." />
    <div className="btn-row">
      <button className="btn primary" onClick=${() => ctrl.startReplay()} disabled=${!ctrl.canReplay() || !!ctrl.replay}>⟲ Replay this run</button>
    </div>
    ${lr && html`<p className=${`hint ${lr.ok ? 'ok-text' : 'warn-text'}`} role="status">${lr.ok ? `✓ Last replay matched exactly (${lr.steps} steps, hash ${lr.hash}).` : `Last replay diverged (hash ${lr.hash} ≠ ${lr.expected}).`}</p>`}
    <p className="hint">All physics randomness comes from a seeded generator. Your actions (spawning, dragging, firing, setting changes) are recorded with the exact step at which they happened, so a replay reproduces the run bit for bit and checks it with a state hash.</p>
  <//>`;
}

function AccessibilitySection({ ctrl }) {
  const p = ctrl.prefs;
  return html`<${Section} title="Interface & accessibility">
    <${Slider} label="Interface scale" value=${p.uiScale} min=${0.75} max=${1.6} step=${0.05} onChange=${(v) => ctrl.setPref('uiScale', v)}
      format=${(v) => `${Math.round(v * 100)}%`} hint="Scales panels, buttons and text (the 3D view keeps its full resolution)" />
    <${Toggle} label="Larger text" checked=${p.largeText} onChange=${(v) => ctrl.setPref('largeText', v)} />
    <${Toggle} label="High contrast" checked=${p.highContrast} onChange=${(v) => ctrl.setPref('highContrast', v)} />
    <${Toggle} label="Reduce motion" checked=${p.reducedMotion} onChange=${(v) => ctrl.setPref('reducedMotion', v)}
      hint="No camera shake or auto-orbit, shorter camera transitions, no pulsing indicators" />
    <div className="btn-row"><button className="btn small" onClick=${() => ctrl.openTutorial(0)}>Restart the tutorial</button></div>
    <p className="hint">Preferences are stored in this browser only. Reactions are announced to screen readers.</p>
  <//>`;
}

function EnvironmentPanel({ ctrl }) {
  const s = ctrl.sim.settings;
  const set = (k) => (v) => ctrl.set(k, v);
  return html`
    <div className="panel-body">
      <${Section} title="Thermal" badge="illustrative">
        <${Slider} label="Temperature" value=${s.temperature} min=${0} max=${100} step=${1} onChange=${set('temperature')}
          format=${(v) => `${v.toFixed(0)} (×10⁶ K, illustrative)`} hint="Target for the thermal bath and speed of newly spawned atoms" />
        <${Toggle} label="Thermal bath (Langevin thermostat)" checked=${s.thermalBath} onChange=${set('thermalBath')}
          hint="Continuously nudges atoms toward the chosen temperature" />
        <${Slider} label="Plasma confinement" value=${s.confinement} min=${0} max=${6} step=${0.1} onChange=${set('confinement')}
          format=${(v) => (v <= 0 ? 'off' : v.toFixed(1))}
          hint="Illustrative central restoring force on charged particles (like a magnetic bottle or a star's gravity). Neutral atoms and neutrons are not confined." />
        <${Slider} label="Particle movement speed" value=${s.movementSpeed} min=${0.25} max=${3} step=${0.05} onChange=${set('movementSpeed')}
          format=${(v) => `${v.toFixed(2)}×`} hint="Scales thermal, launch and emission speeds (faster particles collide harder)" />
        <${Slider} label="Particle density" value=${s.density} min=${0.25} max=${3} step=${0.05} onChange=${set('density')}
          format=${(v) => `${v.toFixed(2)}×`} hint="How many particles presets and Populate create" />
      <//>
      <${Section} title="Forces & collisions">
        <${Slider} label="Electrostatic strength" value=${s.electroStrength} min=${0} max=${3} step=${0.05} onChange=${set('electroStrength')}
          format=${(v) => `${v.toFixed(2)}×`} hint="Coulomb repulsion between charged ions" />
        <${Toggle} label="Show electrostatic forces" checked=${s.showField} onChange=${set('showField')}
          hint="Draws a line between interacting ions — brighter = stronger force (orange: repulsive, blue: attractive)" />
        <${Slider} label="Force line opacity" value=${s.fieldOpacity} min=${0.05} max=${1} step=${0.05} onChange=${set('fieldOpacity')}
          format=${(v) => `${Math.round(v * 100)}%`} />
        <${Slider} label="Collision elasticity" value=${s.restitution} min=${0} max=${1} step=${0.05} onChange=${set('restitution')}
          format=${(v) => (v >= 1 ? '1.00 (elastic)' : v <= 0 ? '0 (perfectly inelastic)' : v.toFixed(2))}
          hint="Coefficient of restitution for ordinary atom–atom collisions. Momentum is always conserved." />
        <${Toggle} label="Neutron-reflecting walls" checked=${s.reflectNeutrons} onChange=${set('reflectNeutrons')}
          hint="If off, neutrons that reach the walls escape" />
      <//>
      <${Section} title="Radioactivity">
        <${Toggle} label="Natural radioactive decay" checked=${s.naturalDecay} onChange=${set('naturalDecay')} />
        <${Slider} label="Decay clock acceleration" value=${s.decayAccel} min=${0.1} max=${10} log=${true} onChange=${set('decayAccel')}
          format=${(v) => `${v.toFixed(v < 1 ? 2 : 1)}×`} hint="Real half-lives are log-compressed into seconds; this speeds the clock further" />
      <//>
      <${Section} title="Motion visualisation">
        <label className="select-row">
          <span>Colour particles by <kbd>M</kbd></span>
          <select value=${s.colorMode} onChange=${(e) => ctrl.set('colorMode', e.target.value)}>
            <option value="natural">Protons / neutrons</option>
            <option value="speed">Speed</option>
            <option value="energy">Kinetic energy</option>
          </select>
        </label>
        <label className="select-row">
          <span>Force & velocity vectors <kbd>V</kbd></span>
          <select value=${s.vectorScope} onChange=${(e) => ctrl.set('vectorScope', e.target.value)}>
            <option value="off">Off</option>
            <option value="selected">Selected particle</option>
            <option value="all">All particles</option>
          </select>
        </label>
        <${Toggle} label="Velocity arrows (green, length ∝ speed)" checked=${s.showVelocity} onChange=${set('showVelocity')} />
        <${Toggle} label="Net force arrows (orange, length ∝ log acceleration)" checked=${s.showForce} onChange=${set('showForce')}
          hint="Sum of the model forces: softened Coulomb, plasma confinement and gravity. Contact impulses are not included." />
      <//>
      <${Section} title="Visuals">
        <${Slider} label="Trail length" value=${s.trailLength} min=${0} max=${80} step=${1} onChange=${set('trailLength')}
          format=${(v) => (v < 2 ? 'off' : `${v.toFixed(0)} samples`)} />
        <${Toggle} label="Glow ribbon trails" checked=${s.ribbonTrails} onChange=${set('ribbonTrails')}
          hint="Tapered, camera-facing trails (Medium and above). Off = thin lines." />
        <${Slider} label="Visual effects intensity" value=${s.fxIntensity} min=${0} max=${2} step=${0.05} onChange=${set('fxIntensity')}
          format=${(v) => `${Math.round(v * 100)}%`} />
        <${Slider} label="Bloom strength" value=${s.bloom} min=${0} max=${2} step=${0.05} onChange=${set('bloom')}
          format=${(v) => (v <= 0 ? 'off' : `${Math.round(v * 100)}%`)} hint="Glow around bright particles (not available on the Low preset)" />
        <${Toggle} label="Electron probability clouds" checked=${s.showClouds} onChange=${set('showClouds')} />
        <${Toggle} label="Orbiting electrons" checked=${s.showElectrons} onChange=${set('showElectrons')} />
        <${Slider} label="Sound volume" value=${s.volume} min=${0} max=${1} step=${0.05} onChange=${set('volume')}
          format=${(v) => `${Math.round(v * 100)}%`} />
      <//>
      <${Section} title="Integrator">
        <label className="select-row">
          <span>Physics time step</span>
          <select value=${String(s.dt)} onChange=${(e) => ctrl.set('dt', +e.target.value)}>
            <option value=${String(1 / 240)}>1/240 s (precise)</option>
            <option value=${String(1 / 120)}>1/120 s (default)</option>
            <option value=${String(1 / 60)}>1/60 s (fast)</option>
          </select>
        </label>
        <p className="hint">Semi-implicit Euler with fixed sub-steps (max 16 per frame), softened Coulomb forces, speed limits and overlap correction keep the integration stable.</p>
      <//>
      <${Section} title="Quantum & microscope">
        <${Toggle} label="Quantum view: s, p, d, f orbitals (Q)" checked=${s.quantumMode} onChange=${set('quantumMode')}
          hint="Electron clouds sampled from real orbital shapes instead of the simple shell picture. Select an atom to explore its subshells." />
        <label className="select-row">
          <span>Show orbitals</span>
          <select value=${['all', 's', 'p', 'd', 'f'].includes(s.orbitalFilter) ? s.orbitalFilter : 'all'} onChange=${(e) => ctrl.set('orbitalFilter', e.target.value)}>
            <option value="all">All</option><option value="s">s only</option><option value="p">p only</option><option value="d">d only</option><option value="f">f only</option>
          </select>
        </label>
        <div className="seg" role="group" aria-label="Microscope scale (Z)">
          ${[['chamber', 'Chamber'], ['atomic', 'Atom'], ['nuclear', 'Nucleus']].map(([k, l]) => html`
            <button key=${k} className=${ctrl.viewScale === k ? 'on' : ''} onClick=${() => ctrl.setViewScale(k)}>${l}</button>`)}
        </div>
        <p className="hint">Microscope (<kbd>Z</kbd>): fly smoothly from the whole chamber into a single atom and down to its nucleus.</p>
      <//>
      <${Section} title="Cloud chamber">
        <${Toggle} label="Cloud-chamber tracks (K)" checked=${s.cloudChamber} onChange=${set('cloudChamber')}
          hint="Charged particles leave persistent condensation trails. Density follows the z²/v² trend of ionisation; neutral particles leave none." />
        <${Slider} label="Track persistence" value=${s.trackPersistence} min=${1} max=${30} step=${1} onChange=${set('trackPersistence')}
          format=${(v) => `${v.toFixed(0)} s`} />
        <div className="btn-row"><button className="btn small" onClick=${() => ctrl.renderer && ctrl.renderer.clearTracks()}>Clear tracks</button></div>
      <//>
      <${Section} title="Labels & size">
        <label className="select-row">
          <span>Labels above atoms (T)</span>
          <select value=${s.labels} onChange=${(e) => ctrl.set('labels', e.target.value)}>
            <option value="off">Off</option><option value="element">Element</option><option value="isotope">Isotope & charge</option>
          </select>
        </label>
        <${Slider} label="Visual particle size" value=${s.visualScale} min=${0.5} max=${3} step=${0.05} onChange=${set('visualScale')}
          format=${(v) => `${v.toFixed(2)}×`} hint="Changes only how big nuclei and particles are drawn. Collision radii and all physics stay the same." />
        <${Toggle} label="Frame newly spawned atoms" checked=${s.autoFrame} onChange=${set('autoFrame')}
          hint="Moves the camera so a new atom is visible, and marks it with a ring" />
      <//>
      <${Section} title="Rendering">
        <${Toggle} label="Soft shadows (Medium and above)" checked=${s.shadows} onChange=${set('shadows')} />
        <p className="hint">Anti-aliasing: ${ctrl.renderer && ctrl.renderer.dynamic && ctrl.renderer.dynamic.msaa ? `${ctrl.renderer.dynamic.msaa}× MSAA through the post-processing pipeline` : 'native canvas MSAA'} (set by the graphics preset).</p>
      <//>
      <${Section} title="Performance">
        <${Toggle} label="Adaptive resolution" checked=${s.autoResolution} onChange=${set('autoResolution')}
          hint="Renders fewer pixels (down to 55%) when frames take longer than ~21 ms, and restores them when there is headroom" />
        <p className="hint">Open the performance monitor with the FPS readout or <kbd>F2</kbd>.</p>
      <//>
      <${DeterminismSection} ctrl=${ctrl} />
      <${AccessibilitySection} ctrl=${ctrl} />
    </div>`;
}

/** Left-panel tabs per workspace (Nuclear, each Chemistry Workshop submode, Sandbox): only the relevant tools. */
export const LEFT_TABS = {
  nuclear: [['spawn', 'Spawn'], ['build', 'Build'], ['presets', 'Presets'], ['env', 'Environment']],
  molecular: [['launch', 'Launch'], ['mlib', 'Library'], ['mview', 'View & physics']],
  builder: [['mbuild', 'Build'], ['mlib', 'Library'], ['mview', 'View']],
  reactions: [['chem', 'Reactions'], ['mview', 'View']],
  demos: [['demos', 'Demonstrations'], ['mview', 'View']],
  matter: [['matter', 'Matter'], ['mview', 'View']],
  crystal: [['crystal', 'Crystals'], ['mview', 'View']],
  sandbox: [['spawn', 'Nuclear'], ['mlib', 'Molecules'], ['mbuild', 'Build'], ['launch', 'Launch'], ['mview', 'View'], ['env', 'Env']],
};

export function LeftPanel({ ctrl, onOpenTable, tableOpen }) {
  const tabs = LEFT_TABS[ctrl.wsId] || LEFT_TABS.nuclear;
  const tab = tabs.some(([k]) => k === ctrl.ui.leftTab) ? ctrl.ui.leftTab : tabs[0][0];
  const setTab = (k) => ctrl.setTab('leftTab', k);
  return html`
    <aside className="sidebar left" aria-label="Scene controls">
      ${ctrl.mode === 'chemistry' && html`<${SubmodeSelector} ctrl=${ctrl} />`}
      <nav className=${`tabs ${tabs.length > 4 ? 'many' : ''}`} role="tablist" aria-label="Left panel">
        ${tabs.map(([k, label]) => html`
          <button key=${k} role="tab" aria-selected=${tab === k} data-tab=${k} className=${tab === k ? 'on' : ''} onClick=${() => setTab(k)}>${label}</button>`)}
      </nav>
      ${tab === 'spawn' && html`<${SpawnPanel} ctrl=${ctrl} onOpenTable=${onOpenTable} tableOpen=${tableOpen} />`}
      ${tab === 'build' && html`<${AtomBuilder} ctrl=${ctrl} />`}
      ${tab === 'presets' && html`<${PresetsPanel} ctrl=${ctrl} />`}
      ${tab === 'env' && html`<${EnvironmentPanel} ctrl=${ctrl} />`}
      ${tab === 'mbuild' && html`<${MolBuilderPanel} ctrl=${ctrl} onOpenTable=${onOpenTable} extra=${ctrl.wsId === 'builder' ? html`<${BuilderSend} ctrl=${ctrl} />` : null} />`}
      ${tab === 'mlib' && html`<${MolLibraryPanel} ctrl=${ctrl} />`}
      ${tab === 'launch' && html`<${LauncherPanel} ctrl=${ctrl} />`}
      ${tab === 'matter' && html`<${MatterPanel} ctrl=${ctrl} />`}
      ${tab === 'crystal' && html`<${CrystalPanel} ctrl=${ctrl} />`}
      ${tab === 'mview' && html`<${MolViewPanel} ctrl=${ctrl} />`}
      ${tab === 'chem' && html`<${ReactionLabPanel} ctrl=${ctrl} />`}
      ${tab === 'demos' && html`<${DemosPanel} ctrl=${ctrl} />`}
    </aside>`;
}
