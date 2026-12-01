// Top bar: branding, simulation transport controls, speed, gravity, graphics preset.
import { html, useState } from './lib.js';
import { Slider } from './widgets.js';
import { GRAPHICS_PRESETS } from '../render/renderer.js';
import { VERSION } from '../app/controller.js';
import { ModeSwitch, WorkspacePanel } from './MolOverlays.js';

function ScreenshotMenu({ ctrl, onClose }) {
  const [transparent, setTransparent] = useState(false);
  const [scale, setScale] = useState(1);
  return html`
    <div className="popover" role="dialog" aria-label="Screenshot options">
      <label className="toggle"><input type="checkbox" checked=${transparent} onChange=${(e) => setTransparent(e.target.checked)} />
        <span className="track"><span className="knob"></span></span><span>Transparent background</span></label>
      <label className="select-row"><span>Resolution</span>
        <select value=${scale} onChange=${(e) => setScale(+e.target.value)}>
          <option value="1">1× (screen)</option><option value="2">2× (sharper)</option><option value="3">3×</option>
        </select>
      </label>
      <p className="hint">${transparent ? 'No background, fog or chamber — ideal for slides. Bloom glow is not included.' : 'Exactly what you see, with bloom.'}</p>
      <div className="btn-row">
        <button className="btn primary" onClick=${() => { ctrl.screenshot({ transparent, scale }); onClose(); }}>Save PNG</button>
        <button className="btn" onClick=${onClose}>Cancel</button>
      </div>
    </div>`;
}

export function TopBar({ ctrl, onHelp, onShortcuts, onLoad }) {
  const [shotOpen, setShotOpen] = useState(false);
  const [wsOpen, setWsOpen] = useState(false);
  const s = ctrl.sim.settings;
  const st = ctrl.state;
  const molOnly = ctrl.molOnly();
  const ms = ctrl.mol.sim.settings;
  const gravityOn = molOnly ? ms.gravity : s.gravity;
  const toggleGravity = () => { if (molOnly) ctrl.mol.setSetting('gravity', !ms.gravity); else ctrl.set('gravity', !s.gravity); };
  return html`
    <header className="topbar">
      <div className="brand">
        <div className="logo">
          <svg viewBox="0 0 40 40" width="30" height="30" aria-hidden="true">
            <ellipse cx="20" cy="20" rx="17" ry="6.5" fill="none" stroke="#5ef0ff" strokeWidth="1.4"/>
            <ellipse cx="20" cy="20" rx="17" ry="6.5" fill="none" stroke="#5ef0ff" strokeWidth="1.4" transform="rotate(60 20 20)"/>
            <ellipse cx="20" cy="20" rx="17" ry="6.5" fill="none" stroke="#5ef0ff" strokeWidth="1.4" transform="rotate(120 20 20)"/>
            <circle cx="18.3" cy="19" r="3" fill="#ff4545"/><circle cx="21.7" cy="21" r="3" fill="#3f7bff"/>
          </svg>
        </div>
        <div>
          <div className="brand-name">NUCLEUS<span>ENGINE</span><em className="ver">${VERSION}</em></div>
          <div className="brand-sub">Interactive atomic sandbox</div>
        </div>
      </div>
      <${ModeSwitch} ctrl=${ctrl} />
      <span className="pop-anchor">
        <button className=${`iconbtn ${wsOpen ? 'on' : ''}`} data-workspaces onClick=${() => setWsOpen(!wsOpen)}
          title="Workspaces: status of every mode, transfer molecules, clear all" aria-label="Workspaces" aria-expanded=${wsOpen}>
          <svg viewBox="0 0 24 24"><rect x="3" y="4" width="8" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.8"/><rect x="13" y="4" width="8" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.8"/><rect x="3" y="13" width="8" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.8"/><rect x="13" y="13" width="8" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.8"/></svg>
        </button>
        ${wsOpen && html`<${WorkspacePanel} ctrl=${ctrl} onClose=${() => setWsOpen(false)} />`}
      </span>

      <div className="transport">
        <button className=${`tbtn play ${st === 'playing' ? 'active' : ''}`} onClick=${() => ctrl.play()} title="Play (Space)">
          <svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg><span>Play</span>
        </button>
        <button className=${`tbtn pause ${st === 'paused' ? 'active' : ''}`} onClick=${() => ctrl.pause()} disabled=${st !== 'playing'} title="Pause (Space)">
          <svg viewBox="0 0 24 24"><path d="M6 4h4.5v16H6zM13.5 4H18v16h-4.5z"/></svg>
        </button>
        <button className=${`tbtn stop ${st === 'stopped' ? 'active' : ''}`} onClick=${() => ctrl.stop()} title="Stop — halt and return to the scene as it was before Play">
          <svg viewBox="0 0 24 24"><rect x="5" y="5" width="14" height="14" rx="1.5"/></svg>
        </button>
        <button className="tbtn step" onClick=${() => ctrl.stepFrame()} title="Advance a single frame (.)">
          <svg viewBox="0 0 24 24"><path d="M5 5v14l10-7zM16 5h3v14h-3z"/></svg>
        </button>
        <button className="tbtn reset" onClick=${() => ctrl.reset()} title="Reset — reload the current preset and clear statistics (R)">
          <svg viewBox="0 0 24 24"><path d="M12 5a7 7 0 1 1-6.6 4.7l1.9.6A5 5 0 1 0 12 7v3L7.5 6 12 2z"/></svg><span>Reset</span>
        </button>
        <div className="speed">
          <${Slider} label="Speed" value=${ctrl.speedValue()} min=${0.1} max=${10} log=${true}
            onChange=${(v) => ctrl.setSpeed(v)} format=${(v) => `${v.toFixed(v < 1 ? 2 : 1)}×`}
            hint="Simulation speed of this workspace (0.1× – 10×)" />
        </div>
        <button className=${`chip ${gravityOn ? 'on' : ''}`} onClick=${toggleGravity} title=${molOnly ? 'Gravity in the molecular chamber' : 'Sandbox gravity (pulls particles to the floor)'}>
          <span className="chip-dot"></span>Gravity
        </button>
        ${molOnly
          ? html`<button className=${`chip ${ctrl.mol.launcher.slowMo ? 'on' : ''}`} onClick=${() => ctrl.mol.setLauncher('slowMo', !ctrl.mol.launcher.slowMo)} title="Slow motion when a launched molecule hits something">
              <span className="chip-dot"></span>Slow-mo
            </button>`
          : html`<button className=${`chip ${s.slowMo ? 'on' : ''}`} onClick=${() => ctrl.set('slowMo', !s.slowMo)} title="Cinematic slow motion when fusion/fission happens">
              <span className="chip-dot"></span>Slow-mo
            </button>`}
        <button className=${`chip ${s.sound ? 'on' : ''}`} onClick=${() => ctrl.set('sound', !s.sound)} title="Sound effects">
          <span className="chip-dot"></span>Sound
        </button>
        ${molOnly
          ? html`<button className=${`chip ${ms.thermostat ? 'on' : ''}`} onClick=${() => ctrl.mol.setSetting('thermostat', !ms.thermostat)} title="Thermal bath: Brownian motion at the set temperature" aria-pressed=${ms.thermostat}>
              <span className="chip-dot"></span>Heat bath
            </button>`
          : html`
            <button className=${`chip ${s.quantumMode ? 'on' : ''}`} data-quantum onClick=${() => ctrl.set('quantumMode', !s.quantumMode)} title="Quantum view: s, p, d, f orbitals (Q)" aria-pressed=${s.quantumMode}>
              <span className="chip-dot"></span>Quantum
            </button>
            <button className=${`chip ${s.cloudChamber ? 'on' : ''}`} onClick=${() => ctrl.set('cloudChamber', !s.cloudChamber)} title="Cloud-chamber tracks (K)" aria-pressed=${s.cloudChamber}>
              <span className="chip-dot"></span>Chamber
            </button>`}
      </div>

      <div className="topright">
        <div className="gfx" role="group" aria-label="Graphics preset">
          ${Object.entries(GRAPHICS_PRESETS).map(([k, p]) => html`
            <button key=${k} className=${ctrl.graphics === k ? 'on' : ''} onClick=${() => ctrl.setGraphics(k)}>${p.label}</button>`)}
        </div>
        <button className=${`fps ${ctrl.perfOpen ? 'on' : ''}`} onClick=${() => ctrl.togglePerf()} title="Performance monitor (F2)"
          style=${{ color: ctrl.fps >= 55 ? 'var(--green)' : ctrl.fps >= 30 ? 'var(--yellow)' : 'var(--red)' }}>${ctrl.fps} FPS</button>
        <div className="icon-group">
          <button className="iconbtn" onClick=${() => ctrl.saveExperiment()} title="Save experiment as JSON (Ctrl+S)" aria-label="Save experiment">
            <svg viewBox="0 0 24 24"><path d="M5 3h11l3 3v15H5zM8 3v6h7V3M8 21v-7h8v7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"/></svg>
          </button>
          <button className="iconbtn" onClick=${onLoad} title="Load experiment from a JSON file (Ctrl+O) — or drop a file on the scene" aria-label="Load experiment">
            <svg viewBox="0 0 24 24"><path d="M3 6h7l2 2h9v11H3zM12 11v6M9 14l3-3 3 3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"/></svg>
          </button>
          <button className="iconbtn" onClick=${() => ctrl.setEditorOpen(true)} title="Experiment editor: description, objectives, sharing (E)" aria-label="Experiment editor">
            <svg viewBox="0 0 24 24"><path d="M5 3h10l4 4v14H5zM8 9h8M8 13h8M8 17h5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"/></svg>
          </button>
          <span className="pop-anchor">
            <button className=${`iconbtn ${shotOpen ? 'on' : ''}`} onClick=${() => setShotOpen(!shotOpen)} title="Screenshot (Shift+S)" aria-label="Screenshot" aria-expanded=${shotOpen}>
              <svg viewBox="0 0 24 24"><path d="M4 7h4l2-2h4l2 2h4v12H4z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"/><circle cx="12" cy="13" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.8"/></svg>
            </button>
            ${shotOpen && html`<${ScreenshotMenu} ctrl=${ctrl} onClose=${() => setShotOpen(false)} />`}
          </span>
          <button className=${`iconbtn ${ctrl.cinematic ? 'on' : ''}`} onClick=${() => ctrl.setCinematic(!ctrl.cinematic)} title="Cinematic fullscreen (C)" aria-label="Cinematic fullscreen">
            <svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" strokeWidth="1.8"/></svg>
          </button>
          <button className="iconbtn" onClick=${onShortcuts} title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts">
            <svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8"/><path d="M7 10h1M11 10h1M15 10h2M7 14h10" stroke="currentColor" strokeWidth="1.8"/></svg>
          </button>
          <a className="iconbtn" href="versions.html" target="_blank" rel="noopener" data-version-status
            title="Version status: releases, changelogs and known issues (opens in a new tab)" aria-label="Version status">
            <svg viewBox="0 0 24 24"><path d="M3 12V4h8l10 10-8 8z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"/><circle cx="7.5" cy="8.5" r="1.6" fill="currentColor"/></svg>
          </a>
          <button className="iconbtn" onClick=${onHelp} title="Help & physics model">?</button>
        </div>
      </div>
    </header>`;
}
