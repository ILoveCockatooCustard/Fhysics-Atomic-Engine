// Canvas charts with hover crosshair / tooltip.
// Palette: dark-mode categorical slots in fixed order (blue, orange, aqua, yellow).
import { html, useRef, useEffect, useState } from './lib.js';
import { ISOTOPES } from '../data/elements.js';
import { stableZ, semfBinding, bindingPerNucleon } from '../physics/nuclear.js';

export const SERIES_COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05'];
const INK_2 = '#9c9c9c';
const GRID = 'rgba(255,255,255,0.07)';
const AXIS = '#474747';

function setupCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  }
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  return { g, w, h };
}

function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

function shortNum(v) {
  if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(1) + 'M';
  if (Math.abs(v) >= 1e3) return (v / 1e3).toFixed(v >= 1e4 ? 0 : 1) + 'k';
  return String(Math.round(v * 10) / 10);
}

/** Time-series line chart. `series`: [{key, label, color}] — one shared y-axis. */
export function LineChart({ data, series, height = 104, unit = '', format = shortNum }) {
  const ref = useRef(null);
  const [hover, setHover] = useState(null);
  const pad = { l: 34, r: 8, t: 6, b: 16 };

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const { g, w, h } = setupCanvas(c);
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    let ymax = 0;
    for (const d of data) for (const s of series) ymax = Math.max(ymax, d[s.key]);
    ymax = niceMax(ymax * 1.1);
    const t0 = data.length ? data[0].t : 0, t1 = data.length ? data[data.length - 1].t : 1;
    const span = Math.max(1e-6, t1 - t0);
    const X = (t) => pad.l + ((t - t0) / span) * iw;
    const Y = (v) => pad.t + ih - (v / ymax) * ih;
    g.font = '10px system-ui, "Segoe UI", sans-serif';
    g.fillStyle = INK_2; g.textAlign = 'right'; g.textBaseline = 'middle';
    for (let i = 0; i <= 2; i++) {
      const v = (ymax * i) / 2, y = Y(v);
      g.strokeStyle = i === 0 ? AXIS : GRID; g.lineWidth = 1;
      g.beginPath(); g.moveTo(pad.l, Math.round(y) + 0.5); g.lineTo(w - pad.r, Math.round(y) + 0.5); g.stroke();
      g.fillText(format(v), pad.l - 5, y);
    }
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    if (data.length) {
      g.fillText(`${t0.toFixed(0)} s`, pad.l, h - 3);
      g.textAlign = 'right';
      g.fillText(`${t1.toFixed(0)} s`, w - pad.r, h - 3);
    }
    if (data.length < 2) {
      g.textAlign = 'center'; g.fillText('Press Play to record data', pad.l + iw / 2, pad.t + ih / 2);
      return;
    }
    g.lineJoin = 'round'; g.lineCap = 'round';
    for (const s of series) {
      g.strokeStyle = s.color; g.lineWidth = 2;
      g.beginPath();
      data.forEach((d, i) => { const x = X(d.t), y = Y(d[s.key]); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
      g.stroke();
    }
    if (hover != null && data[hover]) {
      const d = data[hover], x = X(d.t);
      g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(Math.round(x) + 0.5, pad.t); g.lineTo(Math.round(x) + 0.5, pad.t + ih); g.stroke();
      for (const s of series) {
        g.fillStyle = s.color; g.strokeStyle = '#0b1220'; g.lineWidth = 2;
        g.beginPath(); g.arc(x, Y(d[s.key]), 4, 0, Math.PI * 2); g.fill(); g.stroke();
      }
    }
  });

  const onMove = (e) => {
    if (data.length < 2) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    const t0 = data[0].t, t1 = data[data.length - 1].t;
    const t = t0 + ((x - pad.l) / Math.max(1, r.width - pad.l - pad.r)) * (t1 - t0);
    let best = 0;
    for (let i = 1; i < data.length; i++) if (Math.abs(data[i].t - t) < Math.abs(data[best].t - t)) best = i;
    setHover(best);
  };
  const hd = hover != null ? data[hover] : null;
  return html`
    <div className="chart">
      ${series.length > 1 && html`
        <div className="legend">
          ${series.map((s) => html`<span key=${s.key}><i style=${{ background: s.color }}></i>${s.label}</span>`)}
        </div>`}
      <div className="chart-box" style=${{ height: `${height}px` }}>
        <canvas ref=${ref} onMouseMove=${onMove} onMouseLeave=${() => setHover(null)}></canvas>
        ${hd && html`
          <div className="tooltip" style=${{ left: hover > data.length / 2 ? '8px' : 'auto', right: hover > data.length / 2 ? 'auto' : '8px' }}>
            <div className="tt-head">t = ${hd.t.toFixed(2)} s</div>
            ${series.map((s) => html`<div key=${s.key}><i style=${{ background: s.color }}></i>${s.label}: <b>${format(hd[s.key])}${unit}</b></div>`)}
          </div>`}
      </div>
    </div>`;
}

// ---------------------------------------------------------------- kinetic-energy histogram
/**
 * Histogram of particle kinetic energies with a Maxwell–Boltzmann reference curve.
 * In 3-D thermal equilibrium the energy distribution is f(E) = 2·√(E/π)·(kT)^(-3/2)·e^(-E/kT),
 * independent of the particles' masses — so atoms of different isotopes can share one curve.
 */
export function EnergyHistogram({ values, kT, height = 110, bins = 18 }) {
  const ref = useRef(null);
  const [hover, setHover] = useState(null);
  const pad = { l: 30, r: 8, t: 6, b: 16 };
  const sorted = values.slice().sort((a, b) => a - b);
  const p98 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.98))] : 0;
  const emax = Math.max(kT > 0 ? kT * 5 : 0, p98 * 1.05, 1e-3);
  const bw = emax / bins;
  const counts = new Array(bins).fill(0);
  for (const v of values) counts[Math.min(bins - 1, Math.floor(v / bw))]++;
  const N = values.length;
  const mb = (E) => (kT > 0 ? 2 * Math.sqrt(E / Math.PI) * Math.pow(kT, -1.5) * Math.exp(-E / kT) : 0);
  const expected = counts.map((_, i) => N * mb((i + 0.5) * bw) * bw);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const { g, w, h } = setupCanvas(c);
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    const ymax = niceMax(Math.max(1, ...counts, ...expected) * 1.1);
    const Y = (v) => pad.t + ih - (v / ymax) * ih;
    g.font = '10px system-ui, "Segoe UI", sans-serif';
    g.fillStyle = INK_2; g.textAlign = 'right'; g.textBaseline = 'middle';
    for (let i = 0; i <= 2; i++) {
      const v = (ymax * i) / 2, y = Y(v);
      g.strokeStyle = i === 0 ? AXIS : GRID; g.lineWidth = 1;
      g.beginPath(); g.moveTo(pad.l, Math.round(y) + 0.5); g.lineTo(w - pad.r, Math.round(y) + 0.5); g.stroke();
      g.fillText(shortNum(v), pad.l - 5, y);
    }
    g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    g.fillText('0', pad.l, h - 3);
    g.textAlign = 'right'; g.fillText(`${shortNum(emax)} (sim units)`, w - pad.r, h - 3);
    if (!N) { g.textAlign = 'center'; g.fillText('No atoms', pad.l + iw / 2, pad.t + ih / 2); return; }
    const colW = iw / bins;
    for (let i = 0; i < bins; i++) {
      if (!counts[i]) continue;
      const x = pad.l + i * colW + 1, bwPx = Math.max(1, colW - 2); // 2px gap between bars
      const y = Y(counts[i]), hh = pad.t + ih - y;
      g.fillStyle = hover === i ? '#5aa5f5' : SERIES_COLORS[0];
      const r = Math.min(4, bwPx / 2, hh);
      g.beginPath();
      g.moveTo(x, pad.t + ih); g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y);
      g.lineTo(x + bwPx - r, y); g.quadraticCurveTo(x + bwPx, y, x + bwPx, y + r); g.lineTo(x + bwPx, pad.t + ih);
      g.closePath(); g.fill();
    }
    if (kT > 0) {
      g.strokeStyle = SERIES_COLORS[1]; g.lineWidth = 2; g.lineJoin = 'round';
      g.beginPath();
      for (let k = 0; k <= 80; k++) {
        const E = (emax * k) / 80;
        const x = pad.l + (E / emax) * iw, y = Y(N * mb(Math.max(E, 1e-6)) * bw);
        if (k) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.stroke();
    }
  });

  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.floor(((e.clientX - r.left - pad.l) / (r.width - pad.l - pad.r)) * bins);
    setHover(i >= 0 && i < bins ? i : null);
  };
  return html`
    <div className="chart">
      <div className="legend">
        <span><i style=${{ background: SERIES_COLORS[0] }}></i>atoms per energy bin</span>
        ${kT > 0 && html`<span><i style=${{ background: SERIES_COLORS[1] }}></i>Maxwell–Boltzmann at set temperature</span>`}
      </div>
      <div className="chart-box" style=${{ height: `${height}px` }}>
        <canvas ref=${ref} onMouseMove=${onMove} onMouseLeave=${() => setHover(null)}></canvas>
        ${hover != null && html`<div className="tooltip" style=${{ left: hover > bins / 2 ? '34px' : 'auto', right: hover > bins / 2 ? 'auto' : '8px' }}>
          <div className="tt-head">E ${shortNum(hover * bw)} – ${shortNum((hover + 1) * bw)}</div>
          <div><i style=${{ background: SERIES_COLORS[0] }}></i>atoms: <b>${counts[hover]}</b></div>
          ${kT > 0 && html`<div><i style=${{ background: SERIES_COLORS[1] }}></i>equilibrium: <b>${expected[hover].toFixed(1)}</b></div>`}
        </div>`}
      </div>
    </div>`;
}

/** Frame-time sparkline for the performance monitor (16.7 ms = 60 FPS reference line). */
export function FrameGraph({ series, height = 46 }) {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const { g, w, h } = setupCanvas(c);
    const ymax = Math.max(40, ...series.map((v) => Math.min(v, 120)));
    const Y = (v) => h - 2 - (Math.min(v, ymax) / ymax) * (h - 4);
    for (const [ref60, label] of [[16.7, '60'], [33.3, '30']]) {
      if (ref60 > ymax) continue;
      g.strokeStyle = 'rgba(255,255,255,0.18)'; g.setLineDash([3, 3]); g.lineWidth = 1;
      g.beginPath(); g.moveTo(0, Math.round(Y(ref60)) + 0.5); g.lineTo(w, Math.round(Y(ref60)) + 0.5); g.stroke();
      g.setLineDash([]);
      g.fillStyle = INK_2; g.font = '9px system-ui, sans-serif'; g.textAlign = 'right';
      g.fillText(`${label} fps`, w - 2, Y(ref60) - 2);
    }
    if (series.length < 2) return;
    g.strokeStyle = SERIES_COLORS[2]; g.lineWidth = 1.5; g.lineJoin = 'round';
    g.beginPath();
    series.forEach((v, i) => { const x = (i / (series.length - 1)) * w; if (i) g.lineTo(x, Y(v)); else g.moveTo(x, Y(v)); });
    g.stroke();
  });
  return html`<div className="chart-box" style=${{ height: `${height}px` }}><canvas ref=${ref}></canvas></div>`;
}

// ---------------------------------------------------------------- Segrè chart (N vs Z)
const isoList = [...ISOTOPES.values()].filter((i) => !i.isomer);

export function SegreChart({ Z, N, stable, height = 150 }) {
  const ref = useRef(null);
  const [hover, setHover] = useState(null);
  const pad = { l: 26, r: 8, t: 6, b: 18 };
  const view = () => {
    // zoom around the nucleus, but keep context
    const nMax = Math.max(30, Math.min(180, Math.ceil((N + 20) / 10) * 10));
    const zMax = Math.max(20, Math.min(120, Math.ceil((Z + 14) / 10) * 10));
    return { nMax, zMax };
  };
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const { g, w, h } = setupCanvas(c);
    const { nMax, zMax } = view();
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    const X = (n) => pad.l + (n / nMax) * iw, Y = (z) => pad.t + ih - (z / zMax) * ih;
    g.font = '10px system-ui, "Segoe UI", sans-serif';
    g.strokeStyle = AXIS; g.lineWidth = 1;
    g.beginPath(); g.moveTo(pad.l, pad.t); g.lineTo(pad.l, pad.t + ih); g.lineTo(w - pad.r, pad.t + ih); g.stroke();
    // N = Z reference
    g.setLineDash([3, 3]); g.strokeStyle = 'rgba(255,255,255,0.25)';
    g.beginPath(); g.moveTo(X(0), Y(0)); const m = Math.min(nMax, zMax); g.lineTo(X(m), Y(m)); g.stroke();
    g.setLineDash([]);
    // valley of stability
    g.strokeStyle = 'rgba(51,140,237,0.55)'; g.lineWidth = 6;
    g.beginPath();
    for (let A = 1; A < 300; A++) { const z = stableZ(A); const n = A - z; if (n > nMax || z > zMax) break; if (A === 1) g.moveTo(X(n), Y(z)); else g.lineTo(X(n), Y(z)); }
    g.stroke();
    for (const iso of isoList) {
      if (iso.N > nMax || iso.Z > zMax) continue;
      g.fillStyle = iso.stable ? '#cfd8e3' : 'rgba(231,102,36,0.75)';
      g.fillRect(X(iso.N) - 1.2, Y(iso.Z) - 1.2, 2.4, 2.4);
    }
    // current nucleus
    g.fillStyle = stable ? '#5ef0ff' : '#ffb347';
    g.strokeStyle = '#0b1220'; g.lineWidth = 2;
    g.beginPath(); g.arc(X(N), Y(Z), 5, 0, Math.PI * 2); g.fill(); g.stroke();
    g.strokeStyle = stable ? '#5ef0ff' : '#ffb347'; g.lineWidth = 1;
    g.beginPath(); g.arc(X(N), Y(Z), 9, 0, Math.PI * 2); g.stroke();
    g.fillStyle = INK_2; g.textAlign = 'center';
    g.fillText(`N (neutrons) → ${nMax}`, pad.l + iw / 2, h - 4);
    g.save(); g.translate(10, pad.t + ih / 2); g.rotate(-Math.PI / 2); g.fillText(`Z → ${zMax}`, 0, 0); g.restore();
    if (hover) {
      g.strokeStyle = 'rgba(255,255,255,0.35)';
      g.beginPath(); g.arc(X(hover.N), Y(hover.Z), 4, 0, Math.PI * 2); g.stroke();
    }
  });
  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const { nMax, zMax } = view();
    const n = Math.round(((e.clientX - r.left - pad.l) / (r.width - pad.l - pad.r)) * nMax);
    const z = Math.round(((r.height - pad.b - (e.clientY - r.top)) / (r.height - pad.t - pad.b)) * zMax);
    let best = null, bd = 9;
    for (const iso of isoList) { const d = Math.abs(iso.N - n) + Math.abs(iso.Z - z); if (d < bd) { bd = d; best = iso; } }
    setHover(best && bd <= 3 ? best : null);
  };
  return html`
    <div className="chart">
      <div className="legend">
        <span><i style=${{ background: '#cfd8e3' }}></i>stable isotope</span>
        <span><i style=${{ background: '#e76624' }}></i>radioactive (table)</span>
        <span><i style=${{ background: '#338ced' }}></i>valley of stability</span>
      </div>
      <div className="chart-box" style=${{ height: `${height}px` }}>
        <canvas ref=${ref} onMouseMove=${onMove} onMouseLeave=${() => setHover(null)}></canvas>
        ${hover && html`<div className="tooltip" style=${{ right: '8px' }}>
          <div className="tt-head">${hover.symbol}-${hover.A}</div>
          <div>Z = ${hover.Z}, N = ${hover.N}</div>
          <div>${hover.stable ? 'stable' : 'radioactive'}</div></div>`}
      </div>
    </div>`;
}

// ---------------------------------------------------------------- binding energy per nucleon
const curve = [];
for (let A = 2; A <= 270; A++) {
  const Z = Math.max(1, Math.round(stableZ(A)));
  curve.push({ A, v: A < 20 ? null : semfBinding(Z, A - Z) / A });
}
const lightPoints = [[1, 2], [1, 3], [2, 3], [2, 4], [3, 6], [3, 7], [4, 9], [5, 10], [5, 11], [6, 12], [6, 13], [7, 14], [7, 15], [8, 16], [9, 19], [10, 20], [26, 56], [28, 62], [92, 235], [92, 238]]
  .map(([z, a]) => ({ A: a, Z: z, v: bindingPerNucleon(z, a - z) }));

export function BindingChart({ Z, N, height = 130 }) {
  const ref = useRef(null);
  const [hover, setHover] = useState(null);
  const pad = { l: 26, r: 8, t: 8, b: 18 };
  const A = Z + N;
  const cur = A > 1 ? bindingPerNucleon(Z, N) : 0;
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const { g, w, h } = setupCanvas(c);
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    const X = (a) => pad.l + (a / 270) * iw, Y = (v) => pad.t + ih - (Math.max(0, v) / 9.5) * ih;
    g.font = '10px system-ui, "Segoe UI", sans-serif';
    g.fillStyle = INK_2; g.textAlign = 'right'; g.textBaseline = 'middle';
    for (const v of [0, 4, 8]) {
      g.strokeStyle = v === 0 ? AXIS : GRID; g.lineWidth = 1;
      g.beginPath(); g.moveTo(pad.l, Math.round(Y(v)) + 0.5); g.lineTo(w - pad.r, Math.round(Y(v)) + 0.5); g.stroke();
      g.fillText(String(v), pad.l - 4, Y(v));
    }
    g.textBaseline = 'alphabetic';
    // fusion / fission regions
    g.fillStyle = 'rgba(255,170,51,0.07)'; g.fillRect(X(1), pad.t, X(56) - X(1), ih);
    g.fillStyle = 'rgba(255,92,240,0.06)'; g.fillRect(X(56), pad.t, X(270) - X(56), ih);
    g.fillStyle = INK_2; g.textAlign = 'left';
    g.fillText('fusion releases energy →', X(8), pad.t + ih - 6);
    g.textAlign = 'right';
    g.fillText('← fission releases energy', X(268), pad.t + ih - 6);
    g.strokeStyle = SERIES_COLORS[0]; g.lineWidth = 2; g.lineJoin = 'round';
    g.beginPath();
    let started = false;
    for (const p of curve) { if (p.v == null) continue; if (!started) { g.moveTo(X(p.A), Y(p.v)); started = true; } else g.lineTo(X(p.A), Y(p.v)); }
    g.stroke();
    for (const p of lightPoints) { g.fillStyle = '#cfd8e3'; g.beginPath(); g.arc(X(p.A), Y(p.v), 2, 0, Math.PI * 2); g.fill(); }
    // peak marker
    g.fillStyle = INK_2; g.textAlign = 'center';
    g.fillText('⁵⁶Fe / ⁶²Ni peak', X(60), Y(8.8) - 4);
    if (A > 1) {
      g.fillStyle = '#ffb347'; g.strokeStyle = '#0b1220'; g.lineWidth = 2;
      g.beginPath(); g.arc(X(A), Y(cur), 5, 0, Math.PI * 2); g.fill(); g.stroke();
    }
    g.fillStyle = INK_2; g.textAlign = 'center';
    g.fillText('mass number A', pad.l + iw / 2, h - 4);
    if (hover) {
      g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(Math.round(X(hover.A)) + 0.5, pad.t); g.lineTo(Math.round(X(hover.A)) + 0.5, pad.t + ih); g.stroke();
    }
  });
  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const a = Math.round(((e.clientX - r.left - pad.l) / (r.width - pad.l - pad.r)) * 270);
    if (a < 2 || a > 270) { setHover(null); return; }
    const z = Math.max(1, Math.round(stableZ(a)));
    setHover({ A: a, Z: z, v: bindingPerNucleon(z, a - z) });
  };
  return html`
    <div className="chart">
      <div className="chart-box" style=${{ height: `${height}px` }}>
        <canvas ref=${ref} onMouseMove=${onMove} onMouseLeave=${() => setHover(null)}></canvas>
        ${hover && html`<div className="tooltip" style=${{ left: hover.A > 135 ? '30px' : 'auto', right: hover.A > 135 ? 'auto' : '8px' }}>
          <div className="tt-head">A = ${hover.A}</div>
          <div>B/A ≈ <b>${hover.v.toFixed(2)} MeV</b></div>
          <div className="muted">${hover.A < 21 ? 'measured / SEMF' : 'SEMF estimate'}</div></div>`}
      </div>
    </div>`;
}
