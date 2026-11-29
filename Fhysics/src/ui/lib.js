// React + htm (JSX-like tagged templates, no build step required).
import React from 'react';
import htm from 'htm';

export const html = htm.bind(React.createElement);
export const { useState, useEffect, useRef, useMemo, useCallback, memo, Fragment } = React;
export default React;

/** Re-render the calling component whenever the controller notifies. */
export function useController(ctrl) {
  const [, setV] = useState(0);
  useEffect(() => {
    const unsub = ctrl.subscribe(setV);
    setV(ctrl.version); // catch notifications that happened before subscribing
    return unsub;
  }, [ctrl]);
  return ctrl;
}

export function fmt(n, digits = 0) {
  if (!isFinite(n)) return '—';
  if (Math.abs(n) >= 1e5) return n.toExponential(2);
  return n.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

export function formatTime(t) {
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`;
}
