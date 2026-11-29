// Custom experiment editor: title, description, objectives (with automatic checks) and sharing.
import { html, useState } from './lib.js';
import { OBJECTIVE_KINDS } from '../app/experiment.js';
import { ELEMENT_BY_Z, nuclideLabel } from '../data/elements.js';

const blankObjective = () => ({ text: '', check: { kind: 'counter', key: 'fusion', min: 1 } });

function ObjectiveRow({ o, onChange, onRemove, index }) {
  const c = o.check;
  const setCheck = (patch) => onChange({ ...o, check: { ...c, ...patch } });
  const kind = (k) => {
    const defaults = { counter: { key: 'fusion', min: 1 }, nuclide: { Z: 2, A: 4, min: 1 }, released: { min: 10 }, time: { min: 10 }, manual: {} };
    onChange({ ...o, check: { kind: k, ...defaults[k] } });
  };
  return html`
    <div className="obj-row">
      <span className="obj-n">${index + 1}</span>
      <div className="obj-fields">
        <input className="text" value=${o.text} placeholder="e.g. Produce three helium-4 nuclei" aria-label=${`Objective ${index + 1} text`}
          maxLength="200" onChange=${(e) => onChange({ ...o, text: e.target.value })} />
        <div className="obj-check">
          <select value=${c.kind} onChange=${(e) => kind(e.target.value)} aria-label="Check type">
            ${Object.entries(OBJECTIVE_KINDS).map(([k, v]) => html`<option key=${k} value=${k}>${v.label}</option>`)}
          </select>
          ${c.kind === 'counter' && html`
            <select value=${c.key} onChange=${(e) => setCheck({ key: e.target.value })} aria-label="Event">
              ${OBJECTIVE_KINDS.counter.keys.map((k) => html`<option key=${k} value=${k}>${k}</option>`)}
            </select>`}
          ${c.kind === 'nuclide' && html`
            <label>Z <input type="number" min="1" max="118" value=${c.Z} onChange=${(e) => setCheck({ Z: +e.target.value })} /></label>
            <label>A <input type="number" min="1" max="320" value=${c.A} onChange=${(e) => setCheck({ A: +e.target.value })} /></label>
            <span className="muted">${ELEMENT_BY_Z[c.Z] ? nuclideLabel(c.Z, c.A) : '?'}</span>`}
          ${c.kind !== 'manual' && html`
            <label>≥ <input type="number" min="0" step="any" value=${c.min} onChange=${(e) => setCheck({ min: +e.target.value })} aria-label="Target value" /></label>`}
        </div>
      </div>
      <button className="iconbtn small" onClick=${onRemove} aria-label=${`Remove objective ${index + 1}`}>✕</button>
    </div>`;
}

export function ExperimentEditor({ ctrl, onClose }) {
  const m = ctrl.meta || { title: '', author: '', description: '', objectives: [] };
  const [draft, setDraft] = useState(() => ({
    title: m.title, author: m.author, description: m.description,
    objectives: m.objectives.map(({ text, check }) => ({ text, check: { ...check } })),
  }));
  const [importText, setImportText] = useState('');
  const [status, setStatus] = useState('');
  const set = (k) => (e) => setDraft({ ...draft, [k]: e.target.value });
  const setObj = (i, o) => setDraft({ ...draft, objectives: draft.objectives.map((x, j) => (j === i ? o : x)) });
  const apply = () => { ctrl.setMeta(draft); setStatus('Saved to the current experiment.'); };
  const copy = async (text, what) => {
    try { await navigator.clipboard.writeText(text); setStatus(`${what} copied to the clipboard.`); }
    catch { setImportText(text); setStatus(`Clipboard unavailable — ${what.toLowerCase()} placed in the box below; copy it from there.`); }
  };
  const shareLink = async () => {
    apply();
    const { url, length } = await ctrl.shareLink();
    await copy(url, 'Share link');
    if (length > 32000) setStatus((s) => `${s} The link is long (${Math.round(length / 1000)} kB) — for big scenes, share the JSON file instead.`);
  };
  const doImport = () => {
    const ok = ctrl.loadExperimentText(importText, 'pasted JSON');
    if (ok) onClose(); else setStatus('That text is not a valid experiment (see the message at the top).');
  };
  return html`
    <div className="modal-back" onClick=${onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="ed-title" onClick=${(e) => e.stopPropagation()}>
        <header><h2 id="ed-title">Experiment editor</h2><button className="iconbtn" onClick=${onClose} aria-label="Close">✕</button></header>
        <div className="modal-body editor">
          <p className="hint">Describe the current scene as an experiment for students or colleagues. The particles, settings, seed and camera are saved with it; objectives are checked live while the simulation runs.</p>
          <label className="field"><span>Title</span><input className="text" value=${draft.title} maxLength="120" onChange=${set('title')} placeholder="e.g. Ignite D–T fusion" /></label>
          <label className="field"><span>Author (optional)</span><input className="text" value=${draft.author} maxLength="80" onChange=${set('author')} /></label>
          <label className="field"><span>Description & instructions</span>
            <textarea rows="4" maxLength="2000" value=${draft.description} onChange=${set('description')} placeholder="What should the learner try, and what should they look for?"></textarea></label>
          <h3>Objectives</h3>
          ${draft.objectives.map((o, i) => html`<${ObjectiveRow} key=${i} index=${i} o=${o} onChange=${(x) => setObj(i, x)}
            onRemove=${() => setDraft({ ...draft, objectives: draft.objectives.filter((_, j) => j !== i) })} />`)}
          <button className="btn small" onClick=${() => setDraft({ ...draft, objectives: [...draft.objectives, blankObjective()] })} disabled=${draft.objectives.length >= 12}>+ Add objective</button>
          <div className="btn-row wrap">
            <button className="btn primary" onClick=${apply}>Apply</button>
            <button className="btn" onClick=${() => { apply(); ctrl.saveExperiment(); }}>Download JSON</button>
            <button className="btn" onClick=${() => { apply(); copy(ctrl.experimentJSON(), 'Experiment JSON'); }}>Copy JSON</button>
            <button className="btn" onClick=${shareLink}>Copy share link</button>
          </div>
          <h3>Import</h3>
          <textarea rows="3" value=${importText} onChange=${(e) => setImportText(e.target.value)} placeholder="Paste experiment JSON here" aria-label="Experiment JSON to import"></textarea>
          <div className="btn-row"><button className="btn" onClick=${doImport} disabled=${!importText.trim()}>Load pasted JSON</button></div>
          <p className="hint">Share links keep the whole experiment in the part of the URL after “#”, which browsers do not send to any server.</p>
          ${status && html`<p className="ed-status" role="status">${status}</p>`}
        </div>
      </div>
    </div>`;
}

/** Live objective tracker shown in the viewport while an experiment has a description or objectives. */
export function ObjectivesCard({ ctrl }) {
  const m = ctrl.meta;
  const [open, setOpen] = useState(true);
  if (!m) return null;
  const done = m.objectives.filter((o) => ctrl.objectiveDone.has(o.id)).length;
  return html`
    <div className=${`objectives ${open ? '' : 'collapsed'}`} role="region" aria-label="Experiment objectives">
      <button className="obj-title" onClick=${() => setOpen(!open)} aria-expanded=${open}>
        <span>🎯 ${m.title || 'Experiment'}</span>
        ${m.objectives.length > 0 && html`<span className="obj-count">${done}/${m.objectives.length}</span>`}
      </button>
      ${open && html`
        ${m.author && html`<div className="muted">by ${m.author}</div>`}
        ${m.description && html`<p className="obj-desc">${m.description}</p>`}
        <ul>
          ${m.objectives.map((o) => {
            const ok = ctrl.objectiveDone.has(o.id);
            const p = ctrl.objectiveProgress(o);
            return html`<li key=${o.id} className=${ok ? 'done' : ''}>
              ${o.check.kind === 'manual'
                ? html`<button className="obj-tick" onClick=${() => ctrl.toggleObjective(o.id)} aria-pressed=${ok} aria-label=${`Mark "${o.text}" done`}>${ok ? '✓' : ''}</button>`
                : html`<span className="obj-tick" aria-hidden="true">${ok ? '✓' : ''}</span>`}
              <span>${o.text}${o.check.kind !== 'manual' && !ok ? html` <small className="muted">(${Number.isInteger(p.value) ? p.value : p.value.toFixed(1)} / ${p.target})</small>` : null}</span>
            </li>`;
          })}
        </ul>
        <button className="linkbtn" onClick=${() => ctrl.setEditorOpen(true)}>edit experiment</button>`}
    </div>`;
}
