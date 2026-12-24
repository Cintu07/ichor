// turns tex like $\frac{a}{b}$ into real math the browser draws itself. loaded only when a document has some.
// the work is done by temml (vendored, mit). if it cannot read a formula, the source stays as it was.
import { splitTex } from './engine.js';

let lib = null, going = null; const done = new Map();
export const ready = () => !!lib;
export const load = () => going ||= (async () => {
  if (typeof document !== 'undefined') document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('../vendor/math.css', import.meta.url).href }));
  lib = (await import('../vendor/math.js')).default;
})().catch(e => { going = null; throw e; });
function draw(tex, display) {
  const k = (display ? 'd' : 'i') + tex; let h = done.get(k); if (h !== undefined) return h;
  try { h = lib.renderToString(tex.trim(), { displayMode: display, throwOnError: true, trust: false, maxExpand: 500, maxSize: [40, 40] }); } catch { h = ''; }
  if (done.size > 4000) done.clear(); done.set(k, h); return h;
}
function put(node, tex, display) {
  const h = draw(tex, display); if (!h) return false;
  node.className = display ? 'tex d' : 'tex'; node.dataset.tex = tex; node.innerHTML = h; return true;
}
export function dress(root) {
  for (const n of root.querySelectorAll('.tex:not([data-tex])')) { const d = n.classList.contains('d'), t = n.textContent; if (!put(n, t, d)) { n.className = ''; n.textContent = d ? `$$${t}$$` : `$${t}$`; n.dataset.no = 1; } }
  const doc = root.ownerDocument || root, walk = doc.createTreeWalker(root, 4), todo = []; let t;
  while ((t = walk.nextNode())) if (/[$\\]/.test(t.data) && !t.parentElement?.closest('pre,code,kbd,samp,math,.tex,[data-no]')) todo.push(t);
  for (const t of todo) {
    const bits = splitTex(t.data); if (bits.length < 2 && typeof bits[0] === 'string') continue;
    t.replaceWith(...bits.map(b => { if (typeof b === 'string') return b; const s = doc.createElement('span'); return put(s, b.t, b.d) ? s : b.raw; }));
  }
}
