// Stellar-evolution demonstration: stage picker (Presets tab) and the guided stage card (viewport).
import { html } from './lib.js';
import { Section, Tag } from './widgets.js';
import { STAGES } from '../data/stellar.js';

export function StellarSection({ ctrl }) {
  const cur = ctrl.stellar ? ctrl.stellar.index : -1;
  return html`<${Section} title="Stellar evolution" badge="guided demo">
    <p className="hint">Follow a star's nuclear burning stages from hydrogen to iron and beyond. Each stage loads a plasma and launches its key reactions every few seconds.</p>
    <ol className="stage-list">
      ${STAGES.map((s, i) => html`
        <li key=${s.id}>
          <button className=${`stage-btn ${cur === i ? 'on' : ''}`} onClick=${() => ctrl.runStellar(i)} aria-current=${cur === i ? 'step' : undefined}>
            <span className="stage-n">${i + 1}</span>
            <span><b>${s.title}</b><small>${s.star}</small></span>
          </button>
        </li>`)}
    </ol>
  <//>`;
}

export function StellarCard({ ctrl }) {
  if (!ctrl.stellar) return null;
  const i = ctrl.stellar.index;
  const s = STAGES[i];
  return html`
    <div className="stellar-card" role="region" aria-label="Stellar evolution stage">
      <div className="sc-head">
        <span className="sc-step">Stage ${i + 1} / ${STAGES.length}</span>
        <button className="iconbtn small" onClick=${() => ctrl.stopStellar()} title="Leave the stellar demo" aria-label="Leave the stellar demo">✕</button>
      </div>
      <h3>${s.title}</h3>
      <div className="sc-star">${s.star}</div>
      <p>${s.text}</p>
      <div className="sc-eqs">
        ${s.equations.map((e) => html`<div key=${e.text}>${e.text}${e.q != null ? html` <span className="muted">Q = ${e.q.toFixed(2)} MeV</span> <${Tag} kind="data">tabulated<//>` : null}</div>`)}
      </div>
      <dl className="sc-facts">
        ${s.facts.map(([k, v]) => html`<div key=${k}><dt>${k}</dt><dd>${v}</dd></div>`)}
      </dl>
      <div className="sc-note"><${Tag} kind="data">approx. literature<//> temperatures & durations (massive-star values: 25 M☉ model, Woosley, Heger & Weaver 2002).
        <${Tag} kind="illu">illustrative<//> on-screen plasma, rates and timing; showcase reactions are forced on contact (demo).</div>
      <div className="btn-row">
        <button className="btn" onClick=${() => ctrl.runStellar(i - 1)} disabled=${i === 0}>◀ Previous</button>
        <button className="btn" onClick=${() => ctrl.runStellar(i)}>Restart</button>
        <button className="btn primary" onClick=${() => ctrl.runStellar(i + 1)} disabled=${i === STAGES.length - 1}>Next stage ▶</button>
      </div>
    </div>`;
}
