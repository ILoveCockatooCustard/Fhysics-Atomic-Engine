// Timeline bar: rewind / replay the recorded simulation, step keyframe by keyframe, scrub,
// and see when reactions happened (coloured markers).
import { html } from './lib.js';

const MARK_COLORS = { fusion: '#ffaa33', fission: '#ff5cf0', decay: '#ffe14d', capture: '#9b8cff' };

const Icon = {
  first: html`<svg viewBox="0 0 24 24"><path d="M5 5h2.5v14H5zM19 5v14L8.5 12z"/></svg>`,
  rewind: html`<svg viewBox="0 0 24 24"><path d="M11.5 5v14L2 12zM22 5v14l-9.5-7z"/></svg>`,
  back: html`<svg viewBox="0 0 24 24"><path d="M5 5h3v14H5zM19 5v14L9 12z"/></svg>`,
  fwd: html`<svg viewBox="0 0 24 24"><path d="M16 5h3v14h-3zM5 5v14l10-7z"/></svg>`,
  replay: html`<svg viewBox="0 0 24 24"><path d="M2 5v14l9.5-7zM12.5 5v14l9.5-7z"/></svg>`,
};

export function TimelineBar({ ctrl, onOpenTable, tableOpen }) {
  const tl = ctrl.timeline;
  const n = tl.length;
  const has = n >= 2;
  const reviewing = tl.reviewing;
  const t0 = tl.startT, t1 = Math.max(tl.endT, t0 + 1e-6);
  const pos = reviewing ? tl.pos : Math.max(0, n - 1);
  const frac = has ? (reviewing ? (ctrl.sim.time - t0) / (t1 - t0) : 1) : 0;
  const marks = has ? (tl.saved ? tl.saved.reactions : ctrl.sim.reactions) : []; // full history while reviewing
  const shown = marks.filter((r) => r.t >= t0 && r.t <= t1).slice(-240);
  const pb = ctrl.playback;
  return html`
    <div className=${`timeline ${reviewing ? 'reviewing' : ''}`}>
      <div className="tl-buttons">
        <button className="tl-btn" onClick=${() => ctrl.seekPos(0)} disabled=${!has} title="Jump to the oldest recorded frame (Home)">${Icon.first}</button>
        <button className=${`tl-btn ${pb < 0 ? 'on' : ''}`} onClick=${() => ctrl.startPlayback(-1)} disabled=${!has} title="Rewind playback (B)">${Icon.rewind}</button>
        <button className="tl-btn" onClick=${() => ctrl.stepBack()} disabled=${!has && !reviewing} title="Step one frame back (, or ←)">${Icon.back}</button>
        <button className="tl-btn" onClick=${() => ctrl.stepFrame()} title="Step one frame forward (. or →)">${Icon.fwd}</button>
        <button className=${`tl-btn ${pb > 0 ? 'on' : ''}`} onClick=${() => ctrl.startPlayback(1)} disabled=${!reviewing} title="Replay the recorded frames forward">${Icon.replay}</button>
        <button className=${`tl-live ${reviewing ? '' : 'on'}`} onClick=${() => ctrl.goLive()} disabled=${!reviewing} title="Return to the newest state (L)">
          <span className="dot"></span>LIVE
        </button>
        <button className=${`tl-live replay ${ctrl.replay ? 'on' : ''}`} onClick=${() => ctrl.startReplay()} disabled=${!ctrl.canReplay() || !!ctrl.replay}
          title="Deterministic replay: rerun this run from its start with the same seed and inputs, then verify the result">⟲ REPLAY</button>
      </div>
      <div className="tl-track" title=${has ? 'Drag to scrub through the recorded simulation' : 'Press Play to start recording'}>
        <div className="tl-rail"><div className="tl-fill" style=${{ width: `${Math.max(0, Math.min(1, frac)) * 100}%` }}></div></div>
        ${shown.map((r) => html`<i key=${r.id} className="tl-mark" style=${{ left: `${((r.t - t0) / (t1 - t0)) * 100}%`, background: MARK_COLORS[r.type] }}></i>`)}
        <input type="range" min="0" max=${Math.max(1, n - 1)} step="0.01" value=${pos} disabled=${!has}
          onChange=${(e) => ctrl.seekPos(+e.target.value)} aria-label="Timeline position" />
      </div>
      <div className="tl-readout">
        ${has
          ? html`<b>${ctrl.sim.time.toFixed(2)} s</b><span>${reviewing ? `frame ${Math.round(pos) + 1} / ${n}` : `${n} frames`} · ${t0.toFixed(1)}–${tl.endT.toFixed(1)} s · seed ${ctrl.seed}</span>`
          : html`<span>Rewind buffer empty — press Play to record · seed ${ctrl.seed}</span>`}
      </div>
      <button className=${`tl-ptable ${tableOpen ? 'on' : ''}`} onClick=${onOpenTable} title="Periodic table (P)">▲ Periodic table</button>
    </div>`;
}
