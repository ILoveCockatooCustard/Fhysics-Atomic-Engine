// Viewport overlays: performance monitor, colour / vector legends, toast, cinematic HUD,
// and the keyboard-shortcut sheet.
import { html } from './lib.js';
import { FrameGraph } from './Charts.js';
import { HEAT_CSS, GRAPHICS_PRESETS } from '../render/renderer.js';
import { PRESET_BY_ID } from '../data/presets.js';
import { Tag } from './widgets.js';

export function PerfHUD({ ctrl }) {
  const r = ctrl.renderer;
  const ps = ctrl.perfStats();
  if (!r || !ps) return null;
  const fi = r.frameInfo;
  const rs = r.renderStats || {};
  const c = ctrl.counts();
  const gpu = r.gpu;
  const mem = performance.memory ? `${Math.round(performance.memory.usedJSHeapSize / 1048576)} MB` : 'n/a';
  const pxRatio = r.renderer.getPixelRatio();
  const fpsColor = ps.fpsAvg >= 55 ? 'var(--green)' : ps.fpsAvg >= 30 ? 'var(--yellow)' : 'var(--red)';  return html`
    <div className="perf-hud" role="status" aria-label="Performance monitor">
      <div className="perf-top">
        <div><span className="perf-big" style=${{ color: fpsColor }}>${Math.round(ps.fpsAvg)}</span> FPS</div>
        <div className="perf-sub">1% low ${Math.round(ps.low1)} · worst ${ps.worst.toFixed(0)} ms</div>
        <button className="iconbtn small" onClick=${() => ctrl.togglePerf()} title="Close (F2)">✕</button>
      </div>
      <${FrameGraph} series=${ps.series} />
      <div className="perf-grid">
        <span>Frame time</span><b>${ps.avg.toFixed(1)} ms</b>
        <span>Physics (CPU)</span><b>${ctrl.perf.physMs.toFixed(2)} ms · ${ctrl.perf.subSteps} sub-steps</b>
        <span>Render submit (CPU)</span><b>${ctrl.perf.renderMs.toFixed(2)} ms</b>
        <span>Draw calls</span><b>${fi.calls}</b>
        <span>Triangles</span><b>${fi.triangles.toLocaleString()}</b>
        <span>Point sprites · lines</span><b>${fi.points.toLocaleString()} · ${fi.lines.toLocaleString()}</b>
        <span>Instanced nucleons · e⁻</span><b>${(rs.nucleons || 0).toLocaleString()} · ${(rs.electrons || 0).toLocaleString()}</b>
        <span>Bodies (atoms/n/rad)</span><b>${c.atoms} / ${c.neutrons} / ${c.radiation}</b>
        <span>Resolution</span><b>${Math.round(r.resScale * 100)}% · ×${pxRatio.toFixed(2)}${ctrl.sim.settings.autoResolution ? ' auto' : ''}</b>
        <span>Graphics preset</span><b>${GRAPHICS_PRESETS[ctrl.graphics].label}</b>
        <span>JS heap</span><b>${mem}</b>
        <span>Timeline buffer</span><b>${ctrl.timeline.length} frames</b>
      </div>
      <div className="perf-gpu" title=${gpu.vendor}>
        ${gpu.webgl2 ? 'WebGL 2' : 'WebGL 1'} · ${gpu.instancing ? 'GPU instancing' : 'no instancing'} · ${gpu.software ? html`<b className="warn">software renderer</b>` : 'hardware GPU'}
        <div className="muted">${gpu.renderer}</div>
      </div>
    </div>`;
}

export function ColorLegend({ ctrl }) {
  const s = ctrl.sim.settings;
  const vec = s.vectorScope !== 'off';
  const col = s.colorMode !== 'natural';
  if (!vec && !col) return null;
  const scale = ctrl.renderer ? ctrl.renderer.colorScale : 0;
  return html`
    <div className="viz-legend">
      ${col && html`<div>
        <div className="vl-title">${s.colorMode === 'speed' ? 'Speed' : 'Kinetic energy'} <${Tag} kind="illu">sim units<//></div>
        <div className="vl-bar" style=${{ background: HEAT_CSS }}></div>
        <div className="vl-scale"><span>0</span><span>${s.colorMode === 'speed' ? `${scale.toFixed(1)} u/s` : scale.toFixed(0)}${s.colorMode === 'energy' ? ' (√ scale)' : ''}</span></div>
      </div>`}
      ${vec && html`<div className="vl-vec">
        ${s.showVelocity && html`<span><i style=${{ background: '#40ff9e' }}></i>velocity (∝ speed)</span>`}
        ${s.showForce && html`<span><i style=${{ background: '#ff9e38' }}></i>net force (∝ log a)</span>`}
        <span className="muted">${s.vectorScope === 'all' ? 'all particles' : 'selected particle'}</span>
      </div>`}
    </div>`;
}

export function Toast({ ctrl }) {
  const t = ctrl.toast;
  if (!t) return null;
  return html`<div key=${t.id} className=${`toast ${t.kind}`} role="status">${t.text}</div>`;
}

export function CinematicHUD({ ctrl }) {
  // Chemistry Workshop: the demonstration's title, stage caption and equation
  const d = ctrl.molOnly && ctrl.molOnly() ? ctrl.mol.demo : null;
  if (ctrl.molOnly && ctrl.molOnly()) {
    return html`
      <div className="cine-hud">
        <div className="cine-bar top"></div>
        <div className="cine-bar bottom"></div>
        <div className="cine-title">
          <div className="cine-brand">CHEMISTRY<span>WORKSHOP</span></div>
          <div className="cine-name">${d ? d.title : ctrl.workspaceLabel(ctrl.wsId)}</div>
        </div>
        ${d && html`<div className="cine-caption" aria-live="polite">
          <div className="cine-stage">${d.finished ? 'Complete' : `${d.stageIndex + 1} / ${d.stages.length} · ${d.stage.title}`}</div>
          <div className="cine-eq">${d.equation}</div>
          <div className="cine-text">${d.finished ? '' : d.stage.text}</div>
        </div>`}
        <button className="cine-exit" onClick=${() => ctrl.setCinematic(false)}>Exit cinematic <kbd>C</kbd> / <kbd>Esc</kbd></button>
      </div>`;
  }
  const preset = PRESET_BY_ID[ctrl.presetId];
  const title = ctrl.demo?.title || preset?.name || 'Nucleus Engine';
  const c = ctrl.sim.counters;
  return html`
    <div className="cine-hud">
      <div className="cine-bar top"></div>
      <div className="cine-bar bottom"></div>
      <div className="cine-title">
        <div className="cine-brand">NUCLEUS<span>ENGINE</span></div>
        <div className="cine-name">${title}</div>
      </div>
      <div className="cine-stats">
        <span>t ${ctrl.sim.time.toFixed(1)} s</span>
        <span style=${{ color: '#ffaa33' }}>fusion ${c.fusion}</span>
        <span style=${{ color: '#ff5cf0' }}>fission ${c.fission}</span>
        <span style=${{ color: '#ffe14d' }}>decay ${c.decay}</span>
      </div>
      <button className="cine-exit" onClick=${() => ctrl.setCinematic(false)}>Exit cinematic <kbd>C</kbd> / <kbd>Esc</kbd></button>
    </div>`;
}

export const SHORTCUTS = [
  ['Simulation', [
    ['Space', 'Play / pause'], ['Timeline ⟲', 'Deterministic replay'], ['.', 'Step one frame forward'], [',', 'Step one frame back'],
    ['← / →', 'Frame back / forward'], ['Shift + ← / →', 'Jump 1 s back / forward'], ['B', 'Rewind playback'],
    ['L', 'Return to live'], ['Home', 'Oldest recorded frame'], ['R', 'Reset preset'], ['[ / ]', 'Slower / faster'], ['G', 'Gravity'],
  ]],
  ['Selection & scene', [
    ['Click', 'Select a particle'], ['Tab / Shift + Tab', 'Next / previous particle'], ['F', 'Follow selected'],
    ['Double-click', 'Focus camera'], ['Shift + click', 'Place atom'], ['N', 'Fire a slow neutron at the selection'],
    ['Del / Backspace', 'Delete selected'], ['Esc', 'Deselect / close'],
  ]],
  ['View', [
    ['V', 'Vectors: off → selected → all'], ['M', 'Colour: natural → speed → energy'], ['Q', 'Quantum orbital view'],
    ['Z', 'Microscope: chamber → atom → nucleus'], ['K', 'Cloud-chamber tracks'], ['T', 'Labels: off → element → isotope'],
    ['+ / −', 'Visual particle size'], ['C', 'Cinematic fullscreen'], ['P', 'Periodic table'], ['F2', 'Performance monitor'],
  ]],
  ['Molecular & Chemistry modes', [
    ['1 – 6', 'Tools: select, atom, bond, erase, measure, aim'], ['Ctrl + Z / Ctrl + Y', 'Undo / redo'], ['Ctrl + C / Ctrl + V', 'Copy / paste molecules'],
    ['Ctrl + D', 'Duplicate selection'], ['Ctrl + A', 'Select all molecules'], ['Shift + click', 'Add to the selection'], ['Alt + drag', 'Rotate the selection'],
    ['Del', 'Delete selected molecules'], ['M', 'Measure tool'], ['T', 'Element labels'], ['Enter', 'Launch (aim tool)'], ['P', 'Periodic table → Atom tool'],
  ]],
  ['Files & help', [
    ['Ctrl + S', 'Save experiment'], ['Ctrl + O', 'Load experiment'], ['E', 'Experiment editor'], ['Shift + S', 'Screenshot'],
    ['H', 'Guided tutorial'], ['?', 'This sheet'],
  ]],
];

export function ShortcutsModal({ onClose }) {
  return html`
    <div className="modal-back" onClick=${onClose}>
      <div className="modal narrow" onClick=${(e) => e.stopPropagation()} role="dialog" aria-label="Keyboard shortcuts">
        <header><h2>Keyboard shortcuts</h2><button className="iconbtn" onClick=${onClose}>✕</button></header>
        <div className="modal-body shortcuts">
          ${SHORTCUTS.map(([group, list]) => html`
            <div key=${group}>
              <h3>${group}</h3>
              <dl>${list.map(([k, d]) => html`<div key=${k}><dt><kbd>${k}</kbd></dt><dd>${d}</dd></div>`)}</dl>
            </div>`)}
        </div>
      </div>
    </div>`;
}
