// Small reusable UI widgets.
import { html } from './lib.js';

export function Slider({ label, value, min, max, step = 0.01, onChange, format = (v) => v, hint, log = false }) {
  // optional logarithmic mapping for wide ranges (e.g. 0.1× … 10×)
  const toPos = (v) => (log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min));
  const fromPos = (p) => (log ? min * Math.pow(max / min, p) : min + p * (max - min));
  const pos = Math.min(1, Math.max(0, toPos(value)));
  const handle = (e) => {
    let v = fromPos(+e.target.value);
    if (!log) v = Math.round(v / step) * step;
    else v = +v.toPrecision(2);
    onChange(Math.min(max, Math.max(min, v)));
  };
  return html`
    <label className="slider" title=${hint || ''}>
      <div className="slider-head"><span>${label}</span><b>${format(value)}</b></div>
      <input type="range" min="0" max="1" step="0.001" value=${pos} onChange=${handle}
        style=${{ '--p': `${pos * 100}%` }} />
    </label>`;
}

export function Toggle({ label, checked, onChange, hint }) {
  return html`
    <label className="toggle" title=${hint || ''}>
      <input type="checkbox" checked=${!!checked} onChange=${(e) => onChange(e.target.checked)} />
      <span className="track"><span className="knob"></span></span>
      <span className="toggle-label">${label}</span>
    </label>`;
}

export function Section({ title, children, right, badge }) {
  return html`
    <section className="section">
      <header className="section-head">
        <h3>${title}${badge ? html`<span className="badge">${badge}</span>` : null}</h3>
        ${right || null}
      </header>
      ${children}
    </section>`;
}

export function Tag({ kind, children }) {
  return html`<span className=${`tag tag-${kind}`}>${children}</span>`;
}
