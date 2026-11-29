// Interactive periodic table of all 118 elements.
import { html, memo, useState } from './lib.js';
import { ELEMENTS, CATEGORY_LABELS } from '../data/elements.js';

export const CATEGORY_COLORS = {
  alkali: '#ff6b6b', alkaline: '#ffa94d', transition: '#ffd43b', post: '#8ce99a', metalloid: '#63e6be',
  nonmetal: '#4dabf7', halogen: '#748ffc', noble: '#da77f2', lanthanide: '#f783ac', actinide: '#e599f7', unknown: '#adb5bd',
};

function PeriodicTableImpl({ selectedZ, onSelect, onClose }) {
  const [hover, setHover] = useState(null);
  const [filter, setFilter] = useState('');
  const q = filter.trim().toLowerCase();
  const match = (el) => !q || el.symbol.toLowerCase() === q || el.name.toLowerCase().includes(q) || String(el.Z) === q;
  const info = hover || ELEMENTS[selectedZ - 1];
  return html`
    <div className="ptable-wrap">
      <div className="ptable-head">
        <h3>Periodic Table <small>— click an element, then choose an isotope</small></h3>
        <input className="search" placeholder="Search: name, symbol or Z" value=${filter} onChange=${(e) => setFilter(e.target.value)} />
        <div className="ptable-info">
          ${info && html`
            <b style=${{ color: CATEGORY_COLORS[info.category] }}>${info.Z} ${info.symbol}</b>
            <span>${info.name}</span>
            <span className="muted">${CATEGORY_LABELS[info.category]} · ${info.weightLabel} u</span>`}
        </div>
        <button className="iconbtn" onClick=${onClose} title="Close periodic table">✕</button>
      </div>
      <div className="ptable">
        ${ELEMENTS.map((el) => html`
          <button key=${el.Z}
            className=${`pcell ${selectedZ === el.Z ? 'sel' : ''} ${match(el) ? '' : 'dim'}`}
            style=${{ gridColumn: el.col, gridRow: el.row >= 9 ? el.row + 0 : el.row, '--c': CATEGORY_COLORS[el.category] }}
            onClick=${() => onSelect(el.Z)}
            onMouseEnter=${() => setHover(el)} onMouseLeave=${() => setHover(null)}
            title=${`${el.name} (Z=${el.Z}) — ${el.weightLabel} u`}>
            <span className="pz">${el.Z}</span>
            <span className="ps">${el.symbol}</span>
          </button>`)}
        <div className="pgap" style=${{ gridColumn: 3, gridRow: 6 }}>57–71</div>
        <div className="pgap" style=${{ gridColumn: 3, gridRow: 7 }}>89–103</div>
        <div className="plegend" style=${{ gridColumn: '4 / 13', gridRow: '1 / 3' }}>
          ${Object.entries(CATEGORY_LABELS).map(([k, label]) => html`
            <span key=${k}><i style=${{ background: CATEGORY_COLORS[k] }}></i>${label}</span>`)}
        </div>
      </div>
    </div>`;
}

export const PeriodicTable = memo(PeriodicTableImpl);
