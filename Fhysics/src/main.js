// Entry point.
import { createRoot } from 'react-dom/client';
import { html } from './ui/lib.js';
import { App } from './ui/App.js';
import { Controller } from './app/controller.js';

const ctrl = new Controller();
window.nucleus = ctrl; // handy for debugging in the browser console

function showFatal(err) {
  const root = document.getElementById('root');
  root.innerHTML = `<div class="boot error"><h2>Nucleus Engine failed to start</h2><pre>${String(err && (err.stack || err.message || err))}</pre>
  <p>WebGL and a modern browser (Chrome, Edge, Firefox, Safari 16.4+) are required. The page must be served over http(s) — see README.md.</p></div>`;
}

try {
  const canvasTest = document.createElement('canvas');
  if (!canvasTest.getContext('webgl2') && !canvasTest.getContext('webgl')) throw new Error('WebGL is not available in this browser.');
  createRoot(document.getElementById('root')).render(html`<${App} ctrl=${ctrl} />`);
} catch (err) {
  console.error(err);
  showFatal(err);
}
window.addEventListener('error', (e) => { if (!document.querySelector('.app')) showFatal(e.error || e.message); });
