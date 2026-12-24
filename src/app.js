import { fromText, render, strip, engineName, loadWasm, splitTex, hasTex, plainTex, plainTitle } from './engine.js';
import { NAMES, STROKES, BLOB } from './doodles.js';
import { newInk, mark, inked, upgrade, top } from './merge.js';

const $ = id => document.getElementById(id), root = document.documentElement, art = $('art');
const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const heavy = () => import('./import.js');

/* ---------- storage: small facts in one store, whole documents in another, memory if both are blocked ---------- */

const mem = { meta: new Map(), docs: new Map(), gone: new Map() };        // gone: what was taken off the shelf, so other devices hear about it
const db = new Promise(ok => { try { const r = indexedDB.open('ichor', 1); r.onupgradeneeded = () => { r.result.createObjectStore('meta', { keyPath: 'id' }); r.result.createObjectStore('docs'); }; r.onsuccess = () => ok(r.result); r.onerror = r.onblocked = () => ok(null); } catch { ok(null); } });
const tx = async (store, mode, fn) => { const d = await db; if (!d) return null; return new Promise((ok, no) => { const t = d.transaction(store, mode), r = fn(t.objectStore(store)); if (mode === 'readonly') r.onsuccess = () => ok(r.result); else t.oncomplete = () => ok(true); t.onerror = t.onabort = () => no(t.error); }); };
const saveMeta = m => { mem.meta.set(m.id, m); mem.gone.delete(m.id); return tx('meta', 'readwrite', s => s.put(m)).catch(() => 0); };
const saveDoc = (id, d) => { mem.docs.set(id, d); return tx('docs', 'readwrite', s => s.put(d, id)); };
const loadDoc = async id => mem.docs.get(id) || await tx('docs', 'readonly', s => s.get(id)).then(d => (d && mem.docs.set(id, d), d), () => null);
// read a document without keeping it in memory, for backups and sync
const peek = async id => mem.docs.get(id) || await tx('docs', 'readonly', s => s.get(id)).catch(() => null);
const drop = async id => { mem.meta.delete(id); mem.gone.delete(id); mem.docs.delete(id); await tx('meta', 'readwrite', s => s.delete(id)).catch(() => 0); await tx('docs', 'readwrite', s => s.delete(id)).catch(() => 0); };
const bury = async (id, m) => { mem.meta.delete(id); mem.docs.delete(id); mem.gone.set(id, m); await tx('meta', 'readwrite', s => s.put(m)).catch(() => 0); await tx('docs', 'readwrite', s => s.delete(id)).catch(() => 0); };
// browsers may clear a site's files when the disk is full. this asks them not to
const guard = () => navigator.storage?.persisted?.().then(y => y || navigator.storage.persist()).catch(() => false);

/* a counter and a device name, used to tell which of two changes came last. clocks on phones cannot be trusted */
let dev = Math.random().toString(36).slice(2, 8); try { dev = localStorage.ichorDevice ||= dev; } catch { /* storage blocked */ }
let count = 0; const stamp = () => [count = Math.max(count, top([...mem.meta.values(), ...mem.gone.values()])) + 1, dev];

/* ---------- drawings ----------
   a drawing starts as a faint sketch. each stroke gets inked in as you read, so a finished book is a finished drawing. */

const path = (d, x) => x == null ? `<path d="${d}"/>` : x <= 0 ? '' : `<path d="${d}" pathLength="1" stroke-dasharray="${Math.min(1, x).toFixed(3)} 2"/>`;
const draw = (i, p = 1) => { const S = STROKES[i % STROKES.length], n = S.length; return `<svg class="dd" viewBox="0 0 64 64" aria-hidden="true">${p < 1 ? `<g class="faint">${S.map(d => path(d)).join('')}</g>` : ''}<g>${S.map((d, k) => path(d, p >= 1 ? null : p * n - k)).join('')}</g></svg>`; };
const PLUS = `<svg class="dd" viewBox="0 0 64 64" aria-hidden="true"><path d="${BLOB}"/><path d="M32 21C31 28 32 36 32 44M21 33C28 32 36 32 43 32"/></svg>`;
// give each new document the drawing that is used least right now
const pickDrawing = () => { const n = NAMES.map(() => 0); for (const m of mem.meta.values()) n[m.d]++; const low = Math.min(...n), free = n.map((x, i) => i).filter(i => n[i] === low); return free[Math.random() * free.length | 0]; };

/* ---------- look ---------- */

const look = { paper: 'day', face: 'serif', fs: innerWidth < 600 ? 18 : 20, w: 34, lh: 1.62 }, dark = matchMedia('(prefers-color-scheme:dark)');
try { Object.assign(look, JSON.parse(localStorage.ichorLook2 || '{}')); } catch { /* storage blocked */ }
function dress(keepPlace) {
  const at = keepPlace && cur ? where() : null, s = root.style;
  root.dataset.paper = look.paper === 'auto' ? (dark.matches ? 'night' : 'day') : look.paper;
  s.setProperty('--face', `var(--${look.face})`); s.setProperty('--fs', look.fs + 'px'); s.setProperty('--lh', look.lh);
  for (const b of document.querySelectorAll('[data-set]')) b.setAttribute('aria-pressed', String(look[b.dataset.set]) === b.dataset.v);
  try { localStorage.ichorLook2 = JSON.stringify(look); } catch { /* fine */ }
  document.querySelector('[name=theme-color]').content = getComputedStyle(document.body).backgroundColor;
  if (at) go(at.c, at.f);
}
dark.addEventListener('change', () => dress());
const set = (k, v) => { look[k] = v; dress(k !== 'paper'); };
const opt = (box, key, list) => $(box).append(...list.map(([label, v]) => { const b = el('button', { textContent: label, onclick: () => set(key, v) }); b.dataset.set = key; b.dataset.v = v; return b; }));
const PAPERS = ['day', 'cream', 'night', 'auto'];
opt('papers', 'paper', PAPERS.map(p => [p, p]));
opt('faces', 'face', [['book', 'serif'], ['plain', 'sans'], ['typed', 'mono']]);
opt('s-lh', 'lh', [['tight', 1.42], ['normal', 1.62], ['open', 1.85]]);
const size = d => set('fs', Math.max(13, Math.min(34, look.fs + d)));
$('s-fs').append(...[['smaller', -1], ['bigger', 1]].map(([t, d]) => el('button', { textContent: t, onclick: () => size(d) })));

/* ---------- reader ----------
   every chunk gets an empty shell with a guessed height. shells fill when they come near the screen,
   and the browser skips layout for the ones far away (content-visibility). */

let cur = null, urls = [], shells = [], made = 0, live = 0, hold = 0, mounted = 0;
const near = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) fill(e.target); }, { rootMargin: '1400px 0px' });

const chunksOf = d => cur.view === 'pages' ? d.dims.map((x, i) => ({ k: 'page', p: i + 1, r: x, n: 1800 })) : d.chunks;
function guess(c) {
  if (cur?.doc.strip) { const r = c.r || cur.ratio || [2, 3]; return Math.min(innerWidth, 800) * r[1] / r[0]; }
  const w = Math.min(innerWidth - 44, look.w * look.fs), line = look.fs * look.lh;
  if (c.k === 'page') return Math.min(innerWidth, 980) * c.r[1] / c.r[0] + 14;
  if (c.h) return c.h * (c.k === 'code' ? look.fs * 1.3 : look.fs * 2.1);
  return Math.max(line, c.n / (w / (look.fs * .47)) * line * 1.22);
}
function shell(i) {
  const c = cur.chunks[i], s = document.createElement('section'); s.dataset.n = i; s.style.containIntrinsicSize = `auto ${guess(c) | 0}px`; if (cur.doc.strip) s.style.aspectRatio = (c.r || cur.ratio || [2, 3]).join('/');
  if (c.ch) s.className = 'ch'; if (!i) s.classList.add('first');
  shells[i] = s; return s;
}
function shellsTo(n) { if (n <= made) return; const f = document.createDocumentFragment(); while (made < n) f.append(shell(made++)); art.append(f); }
function fill(s) {
  if (s.dataset.full || !cur) return; s.dataset.full = 1; near.unobserve(s);
  const c = cur.chunks[s.dataset.n];
  if (c.k === 'page') return page(s, c);
  if (cur.doc.strip) return frame(s, c);
  s.innerHTML = render(c, cur.doc.refs);
  // the card on top already says the title, so do not say it twice
  if (s.dataset.n === '0') { const h = s.firstElementChild; if (h && /^H[12]$/.test(h.tagName) && same(h.textContent, cur.meta.title)) h.hidden = true; }
  if (c.k !== 'code' && !cur.doc.wide) maths(s);
  if (s.querySelector('img')) for (const im of s.querySelectorAll('img[data-a]')) { const b = cur.doc.assets?.[im.dataset.a]; if (b) { const u = URL.createObjectURL(b); urls.push(u); im.src = u; } }
  for (const k of linesOf(cur.meta)) if (k.c === +s.dataset.n) light(s, k.t);
}
// math is drawn after the words are up the first time, and at once from then on
let M = null;
function maths(s) {
  const t = s.textContent; if (!s.querySelector('.tex') && !hasTex(t)) return; if (M?.ready()) return M.dress(s);
  import('./math.js').then(async m => { await m.load(); M = m; if (s.isConnected) { m.dress(s); if (cur && linesOf(cur.meta).length) relight(); } }).catch(() => 0);
}
// a title as nodes, so x_2 comes out with a small 2
const rich = t => splitTex(t).flatMap(b => typeof b === 'string' ? [b] : plainTex(b.t).split(/([_^](?:\{[^{}]*\}|.))/).filter(Boolean).map(x => /^[_^]./.test(x) ? el(x[0] === '_' ? 'sub' : 'sup', { textContent: x.slice(1).replace(/[{}]/g, '') }) : x.replace(/[{}]/g, '')));
/* ---------- picture stories ----------
   the picture you are looking at always goes first, then the ones after it, so scrolling never has to wait.
   on a slow line only two load at a time, because ten at once means none of them finishes. */

let lane = null;
function frame(s, c) {
  const im = el('img', { className: 'full', alt: `page ${+s.dataset.n + 1}`, decoding: 'async', referrerPolicy: 'no-referrer' }); s.append(im); s.classList.add('wait');
}
const addressOf = c => /src="([^"]+)"/.exec(c.s)?.[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'") || '';
function runStrip() { lane = { token: mounted, on: 0, cap: 2, state: [], tries: [], bad: 0, good: 0 }; pump(); }
function pump() {
  const L = lane; if (!L || !cur?.doc.strip || L.token !== mounted) return; const N = cur.chunks.length, here = Math.min(N - 1, cur.at?.c ?? cur.meta.c ?? 0);
  while (L.on < L.cap) {
    let i = here; while (i < N && L.state[i]) i++; if (i >= N) { i = here - 1; while (i >= 0 && L.state[i]) i--; if (i < 0) break; }
    grab(L, i, Math.abs(i - here) < 3);
  }
}
function grab(L, i, soon) {
  shellsTo(Math.min(cur.chunks.length, i + 1)); fill(shells[i]); const s = shells[i], im = s.querySelector('img'), c = cur.chunks[i], t = performance.now(); if (!im) { L.state[i] = 2; return; }
  L.state[i] = 1; L.on++; im.fetchPriority = soon ? 'high' : 'low';
  const free = () => { L.on--; pump(); };
  im.onload = () => {
    im.onload = im.onerror = null; if (L.token !== mounted) return; L.state[i] = 2; L.good++; s.classList.remove('wait');
    if (im.naturalWidth) { c.r = [im.naturalWidth, im.naturalHeight]; if (!cur.ratio) { cur.ratio = c.r; for (const o of shells) if (o && !cur.chunks[o.dataset.n].r) { o.style.containIntrinsicSize = `auto ${guess(cur.chunks[o.dataset.n]) | 0}px`; o.style.aspectRatio = c.r.join('/'); } } s.style.aspectRatio = c.r.join('/'); cur.learned = true; }
    const ms = performance.now() - t; L.cap = ms < 700 ? Math.min(6, L.cap + 1) : ms > 3000 ? 2 : L.cap; free();
  };
  im.onerror = () => {
    im.onload = im.onerror = null; if (L.token !== mounted) return; const n = L.tries[i] = (L.tries[i] || 0) + 1; im.removeAttribute('src');
    if (n < 4) { setTimeout(() => { if (L.token === mounted) { L.state[i] = 0; pump(); } }, 700 * n * n); return free(); }
    L.bad++; s.classList.remove('wait'); const b = el('button', { className: 'again', textContent: 'this picture did not load. tap to try again', onclick: () => { b.remove(); im.hidden = false; L.tries[i] = 0; L.state[i] = 0; s.classList.add('wait'); pump(); } }); im.hidden = true; s.append(b);
    if (!L.good && L.bad === 2) toast('this site keeps its pictures for its own pages.', cur.doc.from ? 'open it there' : 'ok', () => cur?.doc.from && window.open(cur.doc.from, '_blank', 'noopener')); free();
  };
  im.src = addressOf(c);
}
// the next chapter is fetched while you finish this one, so it opens at once
let ahead = null;
function peekAhead() { const u = cur?.doc.next; if (!u || ahead?.u === u || cur.meta.p < .5) return; ahead = { u, doc: fetchDoc(u).catch(() => null) }; ahead.doc.then(d => { if (d?.strip) for (const c of d.chunks.slice(0, 2)) Object.assign(new Image(), { referrerPolicy: 'no-referrer', fetchPriority: 'low', src: addressOf(c) }); }); }
async function turn(u) {
  const old = cur.meta, b = $('turn'); if (b) b.querySelectorAll('button').forEach(x => { x.disabled = true; }); toast('opening');
  const have = [...mem.meta.values()].find(m => m.url === u); if (have) { location.hash = 'r-' + have.id; return; }
  let d = ahead?.u === u ? await ahead.doc : null; ahead = null; try { d ||= await fetchDoc(u); } catch (e) { b?.querySelectorAll('button').forEach(x => { x.disabled = false; }); return toast(e.message, 'open it there', () => window.open(u, '_blank', 'noopener')); }
  if (cur?.meta !== old) return; $('toast').hidden = true; const m = await add(d, performance.now()); m.d = old.d; saveMeta(m);
  // one story takes one place on the shelf: the chapter you are on
  if (!linesOf(old).length) await bury(old.id, { id: old.id, gone: 1, sh: stamp(), ...(old.body && { body: old.body }) }); changed();
}
function turns() {
  $('turn')?.remove(); const { next, prev } = cur.doc; if (!cur.doc.strip || !(next || prev)) return;
  art.append(el('div', { id: 'turn' }, ...(prev ? [el('button', { textContent: 'previous chapter', onclick: () => turn(prev) })] : []), ...(next ? [el('button', { className: 'go', textContent: 'next chapter', onclick: () => turn(next) })] : [])));
}

async function page(s, c) {
  const id = cur.meta.id, box = el('div', { className: 'pg' }); box.style.aspectRatio = c.r.join('/'); s.append(box);
  try {
    cur.pdf ||= cur.doc.assets.pdf.arrayBuffer().then(async b => (await heavy()).openPdf(new Uint8Array(b)));
    const pg = await (await cur.pdf).getPage(c.p); if (cur?.meta.id !== id) return;
    const w = box.clientWidth * Math.min(devicePixelRatio || 1, 2.5), vp = pg.getViewport({ scale: w / pg.getViewport({ scale: 1 }).width }), cv = el('canvas', { width: vp.width, height: vp.height });
    await pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise; box.append(cv);
  } catch { box.textContent = `could not draw page ${c.p}`; }
}

function mount(doc, meta, t0 = performance.now()) {
  unmount(); const token = ++mounted;
  $('home').hidden = true; $('read').hidden = false;
  cur = { doc, meta, view: meta.view || doc.view || 'text' }; away = null; seen = null; calm = 0; nudged = false; $('b-back').hidden = true; cur.chunks = chunksOf(doc);
  cur.sum = [0]; for (const c of cur.chunks) cur.sum.push(cur.sum[cur.sum.length - 1] + c.n);
  art.className = cur.view === 'pages' ? 'pages' : doc.wide ? 'wide' : doc.strip ? 'strip' : ''; cur.ratio = doc.strip ? doc.chunks.find(c => c.r)?.r : null;
  document.title = plainTitle(meta.title);
  const at = Math.min(meta.c || 0, Math.max(0, cur.chunks.length - 1));
  art.append(card(doc, meta));
  shellsTo(Math.min(cur.chunks.length, at + 6));
  for (let i = at, h = 0; i < made && h < innerHeight * 1.1; i++) { h += guess(cur.chunks[i]); fill(shells[i]); }
  meta.c || meta.f ? go(at, meta.f || 0) : scrollTo(0, 0);
  $('b-find').hidden = $('b-say').hidden = doc.kind === 'comic' || doc.kind === 'image'; if (!synth) $('b-say').hidden = true; if (doc.strip) runStrip();
  void art.offsetHeight;                                   // force layout so the number below is honest
  const ms = performance.now() - t0; cur.ms = ms;
  // everything after this line happens once the first screen is already up
  setTimeout(() => { if (token !== mounted) return; rest(token); shown = -1; tick(); look_(); $('bar').classList.remove('up'); $('tools').classList.remove('up'); navigator.wakeLock?.request('screen').then(w => { cur ? awake = w : w.release(); }, () => 0); }, 0);
  return ms;
}
function rest(token) {
  if (token !== mounted) return; const end = performance.now() + 4;
  while (made < cur.chunks.length && performance.now() < end) shellsTo(Math.min(cur.chunks.length, made + 60));
  if (made < cur.chunks.length) return void setTimeout(rest, 0, token);
  for (const s of shells) if (!s.dataset.full) near.observe(s);
  turns();
  if (cur.view !== 'pages' && cur.chunks.length < 3000) idle(token, 0); // so the browser's own find works too
}
const later = window.requestIdleCallback || (f => setTimeout(f, 30, { timeRemaining: () => 4 }));
const idle = (token, i) => later(t => { if (token !== mounted) return; while (i < shells.length && t.timeRemaining() > 2) fill(shells[i++]); if (i < shells.length) idle(token, i); });
const lines = d => { const n = d.chunks.reduce((a, c) => a + (c.h || 0), 0) - (d.kind === 'table'); return `${n.toLocaleString()} ${d.kind === 'table' ? 'row' : 'line'}${n === 1 ? '' : 's'}`; };
const label = k => ({ markdown: 'note', notebook: 'lab', transcript: 'talk' })[k] || k;
const bare = s => s.replace(/\$/g, '').replace(/\s+/g, ' ').trim().toLowerCase(), same = (a, b) => bare(a) === bare(b);
const cell = (tag, cls, ...kids) => el(tag, { className: cls }, ...kids);
function card(d, m) {
  const pic = cell('div', 'pic'); pic.innerHTML = draw(m.d, 1); const n = cur.chunks.length;
  const from = d.by || (d.from && new URL(d.from).hostname.replace(/^www\./, '')) || '', long = cur.view === 'pages' || d.kind === 'comic' ? `${n} page${n > 1 ? 's' : ''}` : d.wide ? lines(d) : span(Math.max(1, Math.ceil(m.n / 1250)));
  return cell('dl', 'card', cell('dt', '', 'title'), cell('dd', '', el('h1', {}, ...rich(m.title))), pic, ...(from ? [cell('dt', 'ln', 'from'), cell('dd', 'ln w', from)] : []), cell('dt', 'ln', label(d.kind)), cell('dd', 'ln w', long));
}
function unmount() {
  if (!cur) return; if (fix && !fix.hold) endFix(); if (cur.learned && !fix) { cur.learned = false; tx('docs', 'readwrite', s => s.put(cur.doc, cur.meta.id)).catch(() => 0); } lane = null; settle(); keep(); if (!fix) changed(); cur.pdf?.then(p => p.destroy(), () => 0); near.disconnect(); art.textContent = ''; urls.forEach(URL.revokeObjectURL); urls = []; hush(); awake?.release?.(); awake = null; kept.clear?.(); shells = []; made = 0; mounted++; cur = null; $('hits').textContent = ''; $('q').value = ''; globalThis.CSS?.highlights?.delete('find');
}

const TOP = 66;
function where() {
  let s = null; for (const y of [TOP + 4, TOP + 40, TOP + 110]) { s = document.elementFromPoint(innerWidth / 2, y)?.closest?.('#art section'); if (s) break; }
  if (!s) return scrollY < 200 ? { c: 0, f: 0 } : { c: cur.meta.c || 0, f: cur.meta.f || 0 };
  const r = s.getBoundingClientRect(); return { c: +s.dataset.n, f: Math.max(0, Math.min(1, (TOP - r.top) / (r.height || 1))) };
}
function go(c, f = 0, find) {
  shellsTo(Math.min(cur.chunks.length, c + 4)); for (let i = c; i < Math.min(c + 3, made); i++) { fill(shells[i]); }
  const s = shells[c]; if (!s) return; shells[live]?.classList.remove('live'); live = c; s.classList.add('live'); hold = performance.now() + 250;
  let node = find && find(s); if (node?.hidden) node = null;
  // layout above can settle once real heights replace guesses, so aim twice
  const aim = () => scrollTo({ top: node ? scrollY + node.getBoundingClientRect().top - TOP - 10 : c || f ? scrollY + s.getBoundingClientRect().top + f * s.offsetHeight - TOP : 0, behavior: 'instant' });
  aim(); aim(); const t = mounted; requestAnimationFrame(() => t === mounted && performance.now() < hold && (aim(), tick()));
}

const span = m => m < 60 ? `${m} min` : m < 600 && m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.round(m / 60)} h`;
let last = 0, due = 0, saveAt = 0, shown = -1, awake = null;
function tick() {
  if (!cur) return; const p = where(), m = cur.meta, max = root.scrollHeight - innerHeight, total = cur.sum[cur.sum.length - 1] || 1;
  let x = (cur.sum[p.c] + (cur.chunks[p.c]?.n || 0) * p.f) / total; const screen = Math.min(1, innerHeight / Math.max(1, root.scrollHeight - innerHeight * .4));
  if (max < 8 || scrollY >= max - innerHeight * .32) x = 1; else x = Math.min(1, x / Math.max(.05, 1 - screen * .9));
  cur.at = { ...p, x }; if (cur.doc.strip) { pump(); peekAhead(); } if (Math.abs(m.p - shown) > .004 || (m.p === 1 && shown !== 1)) { shown = m.p; $('prog').innerHTML = draw(m.d, m.p); }
  const min = Math.ceil(total * (1 - x) / 1250); $('mins').textContent = cur.view === 'pages' ? `${Math.min(p.c + 1, cur.chunks.length)} of ${cur.chunks.length}` : x >= 1 ? 'the end' : cur.doc.kind === 'comic' ? `${Math.min(p.c + 1, cur.chunks.length)} of ${cur.chunks.length}` : doc_wide() ? `${Math.round(x * 100)}%` : `${span(min)} left`;
}
const doc_wide = () => cur.doc.wide || cur.doc.kind === 'comic' || cur.doc.kind === 'image';
function keep() { clearTimeout(saveAt); if (cur) saveMeta(cur.meta); }

/* what you have read and where you are are two different things.
   once a second, the part on screen is marked as read. a jump (contents, find, an endnote, a wild fling) is not reading,
   so your place stays where it was until you have really started reading in the new spot. */
let away = null, seen = null, calm = 0, nudged = false;    // nudged: the reader moved the page, not us
const fracAt = y => { const s = document.elementFromPoint(innerWidth / 2, y)?.closest?.('#art section'); if (!s) return null; const r = s.getBoundingClientRect(), c = +s.dataset.n; return (cur.sum[c] + cur.chunks[c].n * Math.max(0, Math.min(1, (y - r.top) / (r.height || 1)))) / (cur.sum[cur.sum.length - 1] || 1); };
function settle() {                                          // the place on screen becomes your place
  if (!cur?.at || away || fix || !nudged) return; const m = cur.meta, { c, f, x } = cur.at; if (m.c === c && Math.abs((m.f || 0) - f) < .002) return;
  Object.assign(m, { c, f, x, ps: stamp() }); if (cur.view !== (cur.doc.view || 'text')) m.view = cur.view; clearTimeout(saveAt); saveAt = setTimeout(keep, 400);
}
function look_() {                                           // one look at the page
  if (!cur || fix || document.hidden || document.querySelector('dialog[open]')) return; const m = cur.meta, y = scrollY, end = root.scrollHeight - innerHeight, was = seen, moved = was ? Math.abs(y - was.y) : 0;
  const a = y < 30 ? 0 : fracAt(TOP + 4) ?? fracAt(TOP + 60), b = y >= end - 4 ? 1 : fracAt(innerHeight - 70) ?? fracAt(innerHeight - 160); seen = { y, a, b };
  if (was && moved > innerHeight * 4 && !away && performance.now() > hold) leave();
  if (!was || a == null || b == null) return;
  if (moved <= innerHeight * 2.5) {
    if (away && (calm += moved + innerHeight / 25) > innerHeight * 1.3) arrive();
    if (mark(m.ink, Math.min(a, was.a ?? a), Math.max(b, was.b ?? b))) { m.p = inked(m); shown !== m.p && tick(); clearTimeout(saveAt); saveAt = setTimeout(keep, 400); }
    settle();
  }
}
setInterval(look_, 1000);
function leave() { const m = cur.meta; away = { c: m.c || 0, f: m.f || 0 }; calm = 0; $('b-back').hidden = false; $('bar').classList.remove('up'); }
function arrive() { away = null; nudged = true; $('b-back').hidden = true; settle(); }
// every jump inside a document goes through here
function leap(c, f, find) { if (!away) { settle(); leave(); } calm = 0; go(c, f, find); seen = null; }
$('b-back').onclick = () => { const p = away; away = null; $('b-back').hidden = true; if (p) { go(p.c, p.f); seen = null; } };
addEventListener('scroll', () => {
  if (!cur || due) return; due = requestAnimationFrame(() => { due = 0; if (!cur) return; const y = scrollY, d = y - last; if (performance.now() > hold) nudged = true; if (Math.abs(d) > 6) { const up = d > 0 && y > 120 && performance.now() > hold; $('bar').classList.toggle('up', up); $('tools').classList.toggle('up', up && !talk); last = y; } tick(); });
}, { passive: true });
const leaving = () => { settle(); keep(); }; addEventListener('pagehide', leaving); document.addEventListener('visibilitychange', () => document.hidden && leaving());

/* ---------- getting things in ---------- */

const HINT = $('say').textContent, say = t => { $('say').textContent = t || HINT; };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
async function add(doc, t0, open = true, part = false, id = newId()) {
  if (!doc.chunks.length && !doc.dims) throw Error('that is empty. nothing to read.');
  const n = doc.chunks.reduce((a, c) => a + c.n, 0), meta = { id, title: (doc.title || 'untitled').slice(0, 200), by: doc.by || '', kind: doc.kind, n, at: Date.now(), c: 0, f: 0, x: 0, p: 0, ink: newInk(), sh: stamp(), d: pickDrawing(), ...(doc.wide && { w: lines(doc) }), ...((doc.strip || doc.kind === 'comic') && { w: `${doc.chunks.length} pages` }), ...(doc.from && { url: doc.from }) };
  mem.docs.set(meta.id, doc); mem.meta.set(meta.id, meta);
  if (open) { $('d-add').close(); mount(doc, meta, t0); location.hash = 'r-' + meta.id; }
  if (!part) { saveMeta(meta); saveDoc(meta.id, doc).then(changed, full); guard(); }
  return meta;
}
// a big text file: show the start of it now, split the rest right after the first screen is up.
// splitting always gives the same chunks for the same start, so the two versions line up.
const HEAD = 16000;
async function addBig(name, head, all, t0) {
  const meta = await add(fromText(name, head.slice(0, head.lastIndexOf('\n\n') + 2 || head.length)), t0, true, true);
  await new Promise(r => setTimeout(r, 0));
  let doc; try { doc = fromText(name, all()); } catch (e) { mem.meta.delete(meta.id); mem.docs.delete(meta.id); if (cur?.meta === meta) { cur = null; mounted++; art.textContent = ''; shells = []; made = 0; } throw e; }
  meta.n = doc.chunks.reduce((a, c) => a + c.n, 0); mem.docs.set(meta.id, doc);
  if (cur?.meta === meta) {
    let k = 0; while (k < cur.chunks.length && cur.chunks[k].s === doc.chunks[k]?.s) k++;
    if (doc.refs) for (const s of shells) { near.unobserve(s); s.dataset.full = ''; }
    for (const s of shells.splice(k)) { near.unobserve(s); s.remove(); } made = Math.min(made, k);
    cur.doc = doc; cur.chunks = chunksOf(doc); cur.sum = [0]; for (const c of cur.chunks) cur.sum.push(cur.sum[cur.sum.length - 1] + c.n);
    if (doc.refs) shells.slice(0, 6).forEach(fill); rest(++mounted); tick();
  }
  saveMeta(meta); saveDoc(meta.id, doc).then(changed, full); guard();
}
const full = () => toast('this browser is out of space, so this one will not be saved.');
export async function openFiles(files) {
  files = [...files]; if (!files.length) return;
  for (const f of files) {
    try {
      say(`opening ${f.name}`);
      const solo = files.length === 1, plain = /\.(md|markdown|mdx|txt|text)$/i.test(f.name) && f.size < 3e7;
      if (plain) {
        const buf = await f.arrayBuffer(), t0 = performance.now(); let enc = 'utf-8'; const read = (b, o) => new TextDecoder(enc, { fatal: enc === 'utf-8' }).decode(b, o);
        try {
          if (solo && buf.byteLength > 1.5 * HEAD) await addBig(f.name, read(new Uint8Array(buf, 0, HEAD), { stream: true }), () => read(buf), t0);
          else await add(fromText(f.name, read(buf)), t0, solo);
        } catch (e) { if (!(e instanceof TypeError)) throw e; enc = 'windows-1252'; await add(fromText(f.name, read(buf)), t0, solo); }
      }
      else { const buf = await f.arrayBuffer(), d = await (await heavy()).fromFile(f.name, buf, say); if (d.backup) await (await library()).restore(buf, say); else await add(d, performance.now(), solo); }
      say('');
    } catch (e) { say(''); toast(`${f.name}: ${e.message}`); }
  }
  if (!cur) { $('d-add').close(); shelf(); }
}
const LINK = /^https?:\/\/\S+$/i;
async function openText(text, html) {
  const t0 = performance.now(), s = text.trim(); if (!s && !html) return;
  try {
    if (LINK.test(s)) return await openLink(s);
    const rich = html && /<(p|h[1-6]|li|table|article|br)\b/i.test(html) && !/vscode|data-pm-slice="0 0 \[\]"/.test(html.slice(0, 600)) && !/^(#{1,6} |```|\|.*\|)/m.test(s.slice(0, 4000));
    if (rich) await add((await heavy()).fromHtml(html, '', null), performance.now());
    else if (/^\s*(<!doctype html|<html|<article|<body)/i.test(s)) await add((await heavy()).fromHtml(s, '', null), performance.now());
    else if (text.length > 1.5 * HEAD && !/^\s*[\[{]/.test(text)) await addBig('', text.slice(0, HEAD), () => text, t0);
    else await add(fromText('', text), t0);
    $('paste').value = ''; say('');
  } catch (e) { say(''); toast(e.message); }
}
async function openLink(u) {
  const known = () => [...mem.meta.values()].find(m => m.url === u); let d = null;
  if (!known()) { say('fetching the page'); d = await fetchDoc(u); u = d.from || u; }
  // the same link twice is the same document, so open the one that is already here
  const m = known(); $('paste').value = ''; say(''); if (m) { $('d-add').close(); location.hash = 'r-' + m.id; return; }
  await add(d, performance.now());
}
async function fetchDoc(u, loose) {
  let r; try { r = await fetch('fetch?url=' + encodeURIComponent(u)); } catch { r = null; }
  const from = r?.headers.get('x-ichor-url');
  if (!from && /answered with (401|403|429|503)/.test(r?.headers.get('x-ichor-error'))) throw Error('that site turns away other apps. on a computer, the ichor chrome extension can save it. or open the page, select all, copy, and paste it here.');
  if (!from) throw Error(r && r.status !== 404 && r.status !== 405 && r.headers.get('x-ichor-error') || 'that link did not open. open the page, select all, copy, and paste it here.');
  const type = (r.headers.get('content-type') || '').split(';')[0], name = decodeURIComponent(new URL(from).pathname.split('/').pop() || '');
  if (/html/.test(type)) return (await heavy()).fromHtml(await r.text(), new URL(from).hostname, from, loose);
    const d = await (await heavy()).fromFile(/\.\w+$/.test(name) ? name : name + (/pdf/.test(type) ? '.pdf' : /epub/.test(type) ? '.epub' : '.txt'), await r.arrayBuffer(), say);
    // a hundred files called readme help nobody, so add the repo or folder name
    const seg = new URL(from).pathname.split('/').filter(Boolean); if (/^(readme|index)$/i.test(d.title) && seg.length > 1) d.title = `${from.includes('raw.githubusercontent.com') ? seg[1] : seg[seg.length - 2]} ${d.title.toLowerCase()}`;
    return d;
}

for (const [id, n] of [['pick', 'envelope'], ['clip', 'feather']]) $(id).firstElementChild.innerHTML = draw(NAMES.indexOf(n));
$('pick').onclick = () => $('file').click();
$('clip').onclick = async () => {
  try {
    let t = '', h = ''; if (navigator.clipboard.read) for (const it of await navigator.clipboard.read()) { if (it.types.includes('text/html')) h = await (await it.getType('text/html')).text(); if (it.types.includes('text/plain')) t = await (await it.getType('text/plain')).text(); } else t = await navigator.clipboard.readText();
    if (!t.trim() && !h) return say('nothing copied yet.'); await openText(t, h);
  } catch { say('the browser said no. hold on the box below and paste there.'); $('paste').focus(); }
};
$('file').onchange = e => { openFiles(e.target.files); e.target.value = ''; };
$('read-it').onclick = () => $('paste').value.trim() ? openText($('paste').value) : $('paste').focus();
$('paste').onkeydown = e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || LINK.test(e.target.value.trim()))) { e.preventDefault(); openText(e.target.value); } };
addEventListener('paste', e => {
  if (e.target === $('q')) return; const d = e.clipboardData; if (!d) return;
  if (d.files.length) { e.preventDefault(); return openFiles(d.files); }
  const t = d.getData('text/plain'), h = d.getData('text/html'); if (!t.trim() && !h) return;
  if (e.target === $('paste') && ($('paste').value.trim() || (t.length < 60 && !LINK.test(t.trim())))) return; // still typing, let it be a normal paste
  e.preventDefault(); openText(t, h);
});
let depth = 0; const hasFile = e => [...(e.dataTransfer?.types || [])].some(t => t === 'Files' || t === 'text/plain');
addEventListener('dragenter', e => { if (hasFile(e)) { depth++; $('drop').hidden = false; } });
addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; $('drop').hidden = true; } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); depth = 0; $('drop').hidden = true; e.dataTransfer.files.length ? openFiles(e.dataTransfer.files) : openText(e.dataTransfer.getData('text/plain'), e.dataTransfer.getData('text/html')); });
window.launchQueue?.setConsumer(async p => { if (p.files?.length) openFiles(await Promise.all(p.files.map(f => f.getFile()))); });

/* ---------- shelf ---------- */

const left = m => m.w || m.kind === 'image' ? m.w || '' : span(Math.max(1, Math.ceil(m.n / 1250)));
const status = m => m.p >= 1 ? '' : m.p > .01 ? m.w ? `${Math.max(1, Math.round((1 - m.p) * 100))}% left` : `${span(Math.max(1, Math.ceil(m.n * (1 - m.p) / 1250)))} left` : left(m);
const open = m => () => { location.hash = 'r-' + m.id; };
const about = m => [KINDS[m.kind] || m.kind, m.by, status(m)].filter(Boolean).join(', ');
const KINDS = { page: 'web page', markdown: 'note', text: 'text', notebook: 'lab', transcript: 'talk', epub: 'book', fb2: 'book', docx: 'document', odt: 'document', rtf: 'document', pptx: 'slides' };
let showDone = false, query = '';
function shelf() {
  const all = [...mem.meta.values()].sort((a, b) => b.at - a.at), q = query.toLowerCase(), hits = q ? all.filter(m => `${plainTitle(m.title)} ${m.by}`.toLowerCase().includes(q)) : all;
  const reading = hits.filter(m => m.p > .01 && m.p < 1), fresh = hits.filter(m => !(m.p > .01)), done = hits.filter(m => m.p >= 1), now = !q && reading[0];
  $('home').className = all.length ? '' : 'empty'; $('look-for').hidden = all.length < 8 && !q;
  $('now').hidden = !now; if (now) { $('now').innerHTML = draw(now.d, now.p); $('now').append(el('span', {}, el('small', { textContent: 'keep reading' }), el('b', {}, ...rich(now.title)), el('small', { textContent: about(now) }))); $('now').onclick = open(now); }
  const row = m => { const pic = cell('span', 'pic'); pic.innerHTML = draw(m.d, m.p || 0); return cell('div', 'row', el('button', { className: 'open', onclick: open(m) }, pic, el('span', {}, el('b', {}, ...rich(m.title)), el('small', { textContent: about(m) }))), el('button', { className: 'more', ariaLabel: `more for ${plainTitle(m.title)}`, textContent: '...', onclick: () => more(m) })); };
  const part = (name, list) => list.length ? [el('h2', {}, el('span', { textContent: name }), el('span', { textContent: list.length })), ...list.map(row)] : [];
  $('shelf').replaceChildren(...part('also reading', reading.filter(m => m !== now)).map((x, i) => (i || now || !x.firstChild ? x : (x.firstChild.textContent = 'reading', x))), ...part('not started', fresh),
    ...(done.length ? [el('h2', {}, el('button', { textContent: `${showDone || q ? 'hide' : 'show'} finished`, hidden: !!q, onclick: () => { showDone = !showDone; shelf(); } }), ...(q ? [el('span', { textContent: 'finished' })] : []), el('span', { textContent: done.length })), ...(showDone || q ? done.map(row) : [])] : []),
    ...(q && !hits.length ? [el('p', { className: 'note', textContent: 'nothing on the shelf by that name.' })] : []));
}
$('look-for').oninput = e => { query = e.target.value.trim(); shelf(); };
function more(m) {
  const act = (t, f) => el('button', { className: 'item on', textContent: t, onclick: () => { $('d-item').close(); f(); } });
  $('item-name').replaceChildren(...rich(m.title)); $('item').replaceChildren(el('p', { className: 'note', textContent: about(m) || 'finished' }), act('open', open(m)), ...(m.p < 1 ? [act('mark as finished', () => { m.ink = newInk().fill(255); m.p = 1; saveMeta(m); shelf(); changed(); })] : []), ...(m.url ? [act('open the original page', () => window.open(m.url, '_blank', 'noopener'))] : []), act('take it off the shelf', () => takeOff(m)));
  $('d-item').showModal();
}
async function takeOff(m) {
  const d = await peek(m.id); await bury(m.id, { id: m.id, gone: 1, sh: stamp(), ...(m.body && { body: m.body }) }); if (!cur) shelf(); changed();
  toast(`removed ${plainTitle(m.title).slice(0, 40)}`, 'undo', async () => { delete m.body; delete m.got; m.sh = stamp(); mem.meta.set(m.id, m); if (!cur) shelf(); await saveMeta(m); if (d) await saveDoc(m.id, d).catch(() => 0); changed(); });
}
function adding() { say(''); $('d-add').showModal(); }
$('plus').innerHTML = PLUS; $('plus').append(el('span', { textContent: 'add something to read' })); $('plus').onclick = adding;
let ask = null; addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; $('install').hidden = false; }); addEventListener('appinstalled', () => { $('install').hidden = true; });
$('do-install').onclick = () => { ask?.prompt(); $('install').hidden = true; };
function home() { unmount(); $('read').hidden = true; $('home').hidden = false; document.title = 'ichor'; shelf(); dress(); scrollTo(0, 0); }

async function route() {
  for (const d of document.querySelectorAll('dialog[open]')) d.close(); $('toast').hidden = true;
  const id = /^#r-(\w+)$/.exec(location.hash)?.[1]; if (!id) return home(); if (cur?.meta.id === id) return;
  let t0 = performance.now(), m = mem.meta.get(id), d = m && await loadDoc(id);
  if (m && !d && sync && m.body) { toast('bringing it over from your other device.'); d = await sync.bring(m).catch(() => null); if (location.hash !== '#r-' + id) return; if (d) { $('toast').hidden = true; mem.docs.set(id, d); t0 = performance.now(); } }
  if (!d) { if (m) toast('that document is no longer stored here.'); history.replaceState(null, '', '#'); return home(); }
  m.at = Date.now(); mount(d, m, t0); sync?.soon();
}
addEventListener('hashchange', route);
$('back').onclick = () => { location.hash = ''; };

/* ---------- panels ---------- */

for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-x]')) d.close(); });
$('b-toc').onclick = () => {
  const t = cur.view === 'pages' ? cur.chunks.map((c, i) => ({ t: `page ${i + 1}`, l: 1, c: i })) : cur.doc.toc, base = Math.min(...t.map(x => x.l)), at = where().c; let on = -1; t.forEach((x, i) => { if (x.c <= at) on = i; });
  const jump = x => () => { $('d-toc').close(); leap(x.c, 0, s => [...s.querySelectorAll('h1,h2,h3,h4,h5,h6')].find(h => same(h.textContent, x.t))); }, K = linesOf(cur.meta);
  $('toc-list').replaceChildren(
    ...(K.length ? [el('p', { className: 'note', textContent: 'lines you kept' }), ...K.map(k => el('div', { className: 'kept' }, el('button', { className: 'item', textContent: k.t, onclick: () => { $('d-toc').close(); if (cur.view === 'pages') return toast('switch to clean text to jump there.'); leap(k.c, 0, s => spot(s, k.t)); } }), el('button', { textContent: 'drop', onclick: () => { k.off = 1; k.s = stamp(); saveMeta(cur.meta); changed(); relight(); $('b-toc').click(); } }))),
      el('button', { className: 'item on', textContent: 'copy them all', onclick: () => navigator.clipboard.writeText(K.map(k => k.t).join('\n\n')).then(() => toast('copied'), () => toast('the browser blocked copying.')) }), el('p', { className: 'note', textContent: 'headings' })] : []),
    ...(t.length ? t.map((x, i) => { const b = el('button', { textContent: plainTitle(x.t), className: 'item' + (i === on ? ' on' : ''), onclick: jump(x) }); b.style.paddingInlineStart = 20 + Math.min(4, x.l - base) * 16 + 'px'; return b; }) : [el('p', { className: 'note', textContent: 'no headings in this one.' })]));
  if ($('d-toc').open) return;
  $('d-toc').showModal(); $('toc-list').querySelector('.item.on:not(:first-child)')?.scrollIntoView({ block: 'center' });
};
$('b-find').onclick = () => { $('d-find').showModal(); $('q').select(); };
let qt; $('q').oninput = () => { clearTimeout(qt); qt = setTimeout(find, 90); };
function find() {
  const q = $('q').value.toLowerCase().trim(), out = []; if (q.length < 2) return $('hits').replaceChildren();
  const L = cur.doc.chunks; for (let i = 0; i < L.length && out.length < 150; i++) { const t = L[i].k === 'html' ? strip(L[i].s) : L[i].s, low = t.toLowerCase(); let k = -1, n = 0; while ((k = low.indexOf(q, k + 1)) >= 0 && out.length < 150) out.push([i, n++, t.slice(Math.max(0, k - 34), k), t.slice(k, k + q.length), t.slice(k + q.length, k + 70)]); }
  $('hits').replaceChildren(...(out.length ? out.map(([c, n, a, b, z]) => el('button', { className: 'item', onclick: () => { $('d-find').close(); if (cur.view === 'pages') return toast('switch to clean text to jump to a match.'); leap(c, 0, s => found(s, q, n)); } }, a, el('b', { textContent: b }), z)) : [el('p', { className: 'note', textContent: 'nothing found.' })]));
}
function found(s, q, n) {
  const w = document.createTreeWalker(s, NodeFilter.SHOW_TEXT), rs = []; let t; while ((t = w.nextNode())) { const low = t.data.toLowerCase(); let k = -1; while ((k = low.indexOf(q, k + 1)) >= 0) { const r = new Range(); r.setStart(t, k); r.setEnd(t, k + q.length); rs.push(r); } }
  if (globalThis.Highlight && globalThis.CSS?.highlights) CSS.highlights.set('find', new Highlight(...rs)); return rs[Math.min(n, rs.length - 1)];
}
$('h-look').onclick = () => { $('about').hidden = $('views').hidden = true; $('d-set').showModal(); };
$('b-set').onclick = () => {
  $('about').hidden = false;
  const d = cur.doc, words = Math.round(cur.meta.n / 5.8); $('views').hidden = !d.dims || !!d.scan;
  $('s-view').replaceChildren(...['text', 'pages'].map(v => { const b = el('button', { textContent: v === 'pages' ? 'original pages' : 'clean text', onclick: () => { settle(); const m = cur.meta, x = m.x || 0; m.view = v; m.c = m.f = 0; m.ps = stamp(); $('d-set').close(); mount(d, m); if (x) go(Math.min(cur.chunks.length - 1, v === 'pages' ? Math.floor(x * cur.chunks.length) : cur.sum.findIndex(k => k >= x * cur.sum[cur.sum.length - 1])), 0); } }); b.setAttribute('aria-pressed', cur.view === v); return b; }));
  $('stats').textContent = `${d.kind}${cur.meta.n > 200 && !doc_wide() ? `, about ${words.toLocaleString()} words` : ''}${d.from ? `, from ${new URL(d.from).hostname}` : ''}`;
  $('speed').textContent = `first screen ready in ${cur.ms < 10 ? cur.ms.toFixed(1) : Math.round(cur.ms)} ms, engine: ${engineName()}`; $('d-set').showModal();
};
$('gone').onclick = () => { const m = cur.meta; $('d-set').close(); history.replaceState(null, '', '#'); home(); takeOff(m); };
let tt; function toast(t, act, fn) { clearTimeout(tt); const b = $('toast'); b.replaceChildren(el('span', { textContent: t }), el('button', { textContent: act || 'ok', onclick: () => { b.hidden = true; fn?.(); } })); b.hidden = false; (document.querySelector('dialog[open]') || document.body).append(b); /* stays above an open sheet */ tt = setTimeout(() => { b.hidden = true; }, 7000); }

art.addEventListener('click', e => { const a = e.target.closest('a'); if (!a) return; const h = a.dataset.go ?? (a.getAttribute('href')?.[0] === '#' ? a.getAttribute('href').slice(1) : null); if (h == null) { a.target = '_blank'; a.rel = 'noopener noreferrer'; return; }
  e.preventDefault(); const c = cur.doc.anchors?.[h]; if (c != null) return leap(c, 0, s => s.querySelector(`[data-i="${CSS.escape(h)}"]`));
  const slug = s => s.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-'), t = cur.doc.toc.find(x => slug(x.t) === decodeURIComponent(h).toLowerCase()); if (t) leap(t.c, 0, s => [...s.querySelectorAll('h1,h2,h3,h4,h5,h6')].find(x => x.textContent.trim() === t.t.trim())); });
art.addEventListener('error', e => { if (e.target.tagName === 'IMG' && !cur?.doc.strip) { const s = el('span', { className: 'gone', textContent: e.target.alt || 'image not available' }); s.className = 'gone'; e.target.replaceWith(s); } }, true);

addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA)$/.test(e.target.tagName) || document.querySelector('dialog[open]') || !cur) return;
  const by = y => scrollBy({ top: y, behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'instant' : 'smooth' });
  const k = { j: () => by(90), k: () => by(-90), t: () => $('b-toc').click(), '/': () => $('b-find').click(), '+': () => size(1), '=': () => size(1), '-': () => size(-1), Escape: () => $('back').click(), l: () => $('b-say').click(), p: () => set('paper', PAPERS[(PAPERS.indexOf(look.paper) + 1) % PAPERS.length]) }[e.key];
  if (k) { e.preventDefault(); k(); }
});

/* ---------- keeping lines ---------- */

const kept = globalThis.Highlight && CSS.highlights ? new Highlight() : new Set(); if (globalThis.Highlight && CSS.highlights) CSS.highlights.set('kept', kept);
// find a passage again by its letters alone, so spacing and line breaks do not matter
function spot(s, text) {
  const w = document.createTreeWalker(s, NodeFilter.SHOW_TEXT), at = []; let all = '', t; while ((t = w.nextNode())) for (let i = 0; i < t.length; i++) if (!/\s/.test(t.data[i])) { all += t.data[i]; at.push([t, i]); }
  const q = text.replace(/\s+/g, ''), k = q ? all.indexOf(q) : -1; if (k < 0) return null;
  const r = new Range(); r.setStart(...at[k]); const e = at[k + q.length - 1]; r.setEnd(e[0], e[1] + 1); return r;
}
const light = (s, t) => { const r = spot(s, t); if (r) kept.add(r); };
const linesOf = m => (m.k || []).filter(k => !k.off);
const relight = () => { kept.clear(); for (const k of linesOf(cur.meta)) if (shells[k.c]?.dataset.full) light(shells[k.c], k.t); };
let picked = null;
document.addEventListener('selectionchange', () => {
  const s = getSelection(), t = s.toString().trim(), a = s.anchorNode, sec = cur && t.length > 1 && s.rangeCount && s.getRangeAt(0).startContainer.parentElement?.closest('#art section');
  picked = sec && a ? { c: +sec.dataset.n, t: t.slice(0, 1200) } : null; $('keep').hidden = !picked;
});
$('keep').onpointerdown = e => e.preventDefault();
$('keep').onclick = () => { if (!picked) return; const k = (cur.meta.k ||= []), had = k.find(x => x.t === picked.t), s = stamp(); if (had) { had.s = s; delete had.off; } else k.push({ ...picked, s }); k.sort((a, b) => a.c - b.c); saveMeta(cur.meta); changed(); relight(); getSelection().removeAllRanges(); toast('kept. find it under contents.'); };

/* ---------- reading aloud ----------
   uses the voices already on the device. one paragraph at a time, in short pieces, because some phones cut long ones off.
   it skips what a person would skip: citations, footnote marks, page numbers and the list of references. */

let talk = null, rate = 1, voiceFor = {}, plainTalk = false; const synth = globalThis.speechSynthesis; if (!synth) $('b-say').hidden = true;
try { ({ rate = 1, voiceFor = {}, plainTalk = false } = JSON.parse(localStorage.ichorVoice || '{}')); } catch { /* fine */ }
const keepVoice = () => { try { localStorage.ichorVoice = JSON.stringify({ rate, voiceFor, plainTalk }); } catch { /* fine */ } $('say-rate').textContent = `speed ${rate}`; }; keepVoice();
const LANG = [[/[\u0c00-\u0c7f]/, 'te-IN'], [/[\u0900-\u097f]/, 'hi-IN'], [/[\u0b80-\u0bff]/, 'ta-IN'], [/[\u0400-\u04ff]/, 'ru-RU'], [/[\u3040-\u30ff]/, 'ja-JP'], [/[\u4e00-\u9fff]/, 'zh-CN']];
const langOf = t => LANG.find(x => x[0].test(t))?.[1] || (/^en/i.test(navigator.language) ? navigator.language : 'en-US');
let S = null; const sayer = async () => S ||= await import('./say.js'); synth?.getVoices();
const mute = n => n.nodeType === 1 && !plainTalk && ((n.localName === 'sup' && /^[\s[(]*(\d{1,3}|[a-z*\u2020\u2021])[\s\])]*$/i.test(n.textContent)) || (n.localName === 'a' && (n.dataset.go || n.getAttribute('href')?.[0] === '#') && /^[[(]?\d{1,3}[\])]?$/.test(n.textContent.trim())));
const words = n => n.nodeType === 3 ? n.data : n.dataset?.tex ? ' ' + plainTex(n.dataset.tex).replace(/[{}_]/g, ' ').replace(/\^/g, ' to the ') + ' ' : mute(n) ? '' : /^(BR|LI|P)$/.test(n.nodeName) ? n.textContent + ' ' : n.querySelector?.('sup,a,.tex') ? [...n.childNodes].map(words).join('') : n.textContent;
const own = e => { const t = [...e.childNodes].filter(n => !/^(UL|OL|P|TABLE|PRE)$/.test(n.nodeName)).map(words).join('').replace(/\s+/g, ' ').trim(); return plainTalk || !S ? t : S.spoken(t); };
const parts = s => [...s.querySelectorAll('p,li,h1,h2,h3,h4,h5,h6,dd,dt')].filter(e => !e.hidden && e.textContent.trim());
const level = e => +/^H([1-6])$/.exec(e.nodeName)?.[1] || 0;
function hush() { if (!talk) return; talk.el?.classList.remove('said'); talk = null; synth.cancel(); $('t-main').hidden = false; $('t-say').hidden = true; }
function speak(t) {
  if (talk !== t) return; t.el?.classList.remove('said'); let e, text = '';
  while (!text) {
    while (!t.list.length) { if (++t.c >= cur.chunks.length) return hush(); shellsTo(Math.min(cur.chunks.length, t.c + 3)); fill(shells[t.c]); t.list = parts(shells[t.c]); }
    e = t.list.shift(); const l = level(e);
    if (!plainTalk) { if (l && t.skip && l <= t.skip) t.skip = 0; if (l && !t.skip && S.skipsHeading(e.textContent.trim())) t.skip = l; if (t.skip) continue; }
    text = own(e); if (!/[\p{L}\p{N}]/u.test(text)) text = '';
  }
  t.el = e; const bits = text.match(/[^.!?\u0964]{1,180}(?:[.!?\u0964]+["'\u201d)]*\s*|\s|$)|\S{1,180}/g) || [text]; e.classList.add('said');
  const r = e.getBoundingClientRect(); if (r.top < 80 || r.bottom > innerHeight - 90) scrollTo({ top: scrollY + r.top - innerHeight * .28, behavior: 'smooth' });
  const lang = t.lang = langOf(text), list = S.rank(synth.getVoices(), lang), voice = list.find(v => v.voiceURI === voiceFor[lang.slice(0, 2)]) || list[0];
  bits.forEach((b, i) => { const u = new SpeechSynthesisUtterance(b.trim()); u.rate = rate; u.lang = voice?.lang || lang; if (voice) u.voice = voice; if (i === bits.length - 1) { u.onend = () => speak(t); u.onerror = x => { if (!/interrupted|canceled/.test(x.error) && talk === t) { hush(); toast('this device has no voice for that.'); } }; } t.u = u; synth.speak(u); });
}
$('b-say').onclick = async () => {
  if (cur.view === 'pages') return toast('switch to clean text to listen.'); if (cur.doc.wide || cur.doc.kind === 'comic') return toast('nothing to read aloud in this one.');
  const c = where().c; fill(shells[c]); synth.cancel(); const t = talk = { c, list: parts(shells[c]).filter(e => e.getBoundingClientRect().bottom > TOP + 6) }; $('t-main').hidden = true; $('t-say').hidden = false; $('tools').classList.remove('up');
  // started inside the references on purpose? then read them
  await sayer(); if (talk === t) speak(t);
};
const again = () => { if (!talk) return; const t = talk; if (t.el) t.list.unshift(t.el); talk = { c: t.c, list: t.list, skip: t.skip }; t.el?.classList.remove('said'); synth.cancel(); speak(talk); };
$('say-stop').onclick = hush;
$('say-rate').onclick = () => { rate = { 1: 1.25, 1.25: 1.5, 1.5: 2, 2: .8, .8: 1 }[rate] || 1; keepVoice(); again(); };
$('say-voice').onclick = () => {
  const lang = talk?.lang || langOf(''), code = lang.slice(0, 2), list = S.rank(synth.getVoices(), lang), on = list.find(v => v.voiceURI === voiceFor[code]) || list[0];
  const tidy = v => v.name.toLowerCase().replace(/^microsoft /, '').replace(/ - .*$/, '').replace(/ online \(natural\)/, ', natural');
  $('voices').replaceChildren(...(list.length ? list.slice(0, 40).map(v => el('button', { className: 'item' + (v === on ? ' on' : ''), textContent: tidy(v) + (v.localService ? '' : ', needs internet'), onclick: () => { voiceFor[code] = v.voiceURI; keepVoice(); $('d-voice').close(); again(); } })) : [el('p', { className: 'note', textContent: 'this device has no voice for this language. you can add one in the phone settings, under text to speech.' })]));
  for (const [id, v] of [['skip-on', false], ['skip-off', true]]) $(id).setAttribute('aria-pressed', plainTalk === v); $('d-voice').showModal();
};
for (const [id, v] of [['skip-on', false], ['skip-off', true]]) $(id).onclick = () => { plainTalk = v; keepVoice(); $('d-voice').close(); again(); };

/* ---------- "this looks broken" ----------
   tries the same document another way and lets you compare. the old version is only replaced when you say so. */

let fix = null;
const lettersIn = d => d.chunks.reduce((a, c) => a + c.n, 0);
function waysFor(d) {
  const w = [], raw = d.assets?.['~raw'];
  if (raw) w.push(['everything on the page', async () => (await heavy()).fromHtml(await raw.text(), cur.meta.title, d.from, true)]);
  if (d.from && /^(page|comic)$/.test(d.kind)) w.push(['a fresh copy', () => fetchDoc(d.from)], ['a fresh copy, with everything', () => fetchDoc(d.from, true)]);
  if (d.assets?.pdf && !d.scan) w.push(['column by column', async () => (await heavy()).fromFile('a.pdf', await d.assets.pdf.arrayBuffer(), null, { columns: true })], ['read straight across', async () => (await heavy()).fromFile('a.pdf', await d.assets.pdf.arrayBuffer(), null, { across: true })]);
  return w;
}
const alike = (a, b) => a.chunks.length === b.chunks.length && a.chunks.every((c, i) => c.s === b.chunks[i].s);
const PLACE = ['c', 'f', 'x', 'view', 'ps'];
// leaving a trial puts the old place back. nothing was saved, so there is nothing else to undo
function endFix() { if (!fix) return; const f = fix; fix = null; $('t-fix').hidden = true; $('t-main').hidden = false; for (const k of PLACE) if (f.place[k] === undefined) delete f.meta[k]; else f.meta[k] = f.place[k]; return f; }
const chunkAt = (d, x) => { const total = lettersIn(d) || 1; let c = 0, at = 0; while (c < d.chunks.length - 1 && at + d.chunks[c].n <= x * total) at += d.chunks[c++].n; return c; };
const show = (d, m) => { if (fix) fix.hold = true; mount(d, m); if (fix) fix.hold = false; };
async function tryNext() {
  const f = fix; $('fix-word').textContent = 'looking for a better way';
  while (f.i < f.ways.length) {
    const [name, make] = f.ways[f.i++]; let d = null; try { d = await make(); } catch { /* this way did not work, go on */ }
    if (fix !== f || !cur || cur.meta !== f.meta) return; if (!d || f.tried.some(t => alike(t, d)) || lettersIn(d) < 40) continue;
    f.tried.push(d); f.now = d; Object.assign(f.meta, { c: chunkAt(d, f.place.x || 0), f: 0, view: 'text' }); show(d, f.meta); $('fix-word').textContent = name; $('t-main').hidden = true; $('t-fix').hidden = false; return;
  }
  const changedView = f.now; endFix(); if (changedView) show(f.old, f.meta); original(f.old);
}
function original(d) {
  if (d.dims) { if (cur.view !== 'pages') { const m = cur.meta; Object.assign(m, { view: 'pages', c: Math.min(d.dims.length - 1, Math.floor((m.x || 0) * d.dims.length)), f: 0, ps: stamp() }); mount(d, m); } return toast('no better version. these are the original pages.'); }
  if (d.from) return toast('no better version.', 'open the original', () => window.open(d.from, '_blank', 'noopener'));
  toast('there is no other way to read this one.');
}
$('broken').onclick = () => { settle(); const d = cur.doc; $('d-set').close(); const ways = waysFor(d); if (!ways.length) return original(d); hush(); fix = { ways, i: 0, old: d, tried: [d], meta: cur.meta, place: Object.fromEntries(PLACE.map(k => [k, cur.meta[k]])) }; $('t-main').hidden = true; $('t-fix').hidden = false; $('tools').classList.remove('up'); tryNext(); };
$('fix-next').onclick = tryNext;
$('fix-no').onclick = () => { const f = endFix(); if (f?.now) mount(f.old, f.meta); };
$('fix-yes').onclick = async () => {
  const at = cur.at || cur.meta, f = endFix(), m = f?.meta, d = f?.now; if (!d) return; d.title = m.title; d.by ||= f.old.by; m.n = lettersIn(d); m.kind = d.kind; Object.assign(m, { c: at.c || 0, f: at.f || 0, x: at.x || 0, view: 'text', ps: stamp(), stale: 1 }); if (!d.dims) delete m.view;
  for (const k of m.k || []) { const q = k.t.replace(/\s+/g, ' ').slice(0, 60), c = d.chunks.findIndex(x => (x.k === 'html' ? strip(x.s) : x.s).replace(/\s+/g, ' ').includes(q)); if (c >= 0) k.c = c; }
  await saveMeta(m); await saveDoc(m.id, d).catch(full); toast('kept this version.'); changed();
};

/* ---------- keeping the shelf safe ----------
   backup, sync and the panel for both live in their own file and load when first needed */

let sync = null; const library = () => import('./library.js').then(l => l.start(app)), changed = () => sync?.soon();
const app = { $, el, cell, draw, NAMES, mem, tx, saveMeta, saveDoc, peek, drop, bury, stamp, guard, toast, shelf, home: () => { location.hash = ''; }, dev: () => dev, cur: () => cur, setSync: s => { sync = s; $('h-safe').textContent = s ? s.word : 'keep safe'; },
  // news from another device about the document on screen. it never moves the page by itself
  moved(id, did) {
    if (!cur || cur.meta.id !== id) return; if (did.lines) relight(); if (did.ink || did.place) tick();
    if (did.place) { const m = cur.meta; cur.at = null; seen = null; nudged = false; toast('you were somewhere else on another device.', 'go there', () => { away = null; $('b-back').hidden = true; if (m.view && m.view !== cur.view) mount(cur.doc, m); else go(m.c || 0, m.f || 0); seen = null; }); }
  } };
$('h-safe').onclick = async () => (await library()).panel();

/* the extension hands a page over like this. only messages from this very window count */
addEventListener('message', async e => {
  if (e.source !== window || e.origin !== location.origin || e.data?.ichor !== 'page') return; const { html, url, open, id, pdf, name } = e.data; let ok = true, why = '';
  try { if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) throw Error('no page'); const h = await heavy(); const d = pdf ? { ...await h.fromFile(name || 'a.pdf', pdf), from: url } : h.fromHtml(String(html), new URL(url).hostname, url); await add(d, performance.now(), !!open); if (!cur) shelf(); } catch (x) { ok = false; why = x.message; if (open) toast(why); }
  postMessage({ ichor: 'took', id, ok, why }, location.origin);
});

/* ---------- warm up ----------
   the first open would pay for jit, fonts and first-time styles. do that once, unseen, while the shelf is idle. */

function warm() {
  if (cur) return; const r = $('read'), s = fromText('w.md', '# a\n\nb **c** `d` [e](https://f.g)\n\n- h\n- i\n\n| j | k |\n|---|---|\n| l | m |\n\n> n\n\n```js\nlet o = 1\n```\n\n'.repeat(12));
  r.style.cssText = 'position:fixed;inset:0;visibility:hidden;overflow:hidden;contain:strict'; r.hidden = false;
  const p = 'Some words on a line, to warm the text path.\n\n'.repeat(160);
  for (let i = 0; i < 5; i++) { const x = document.createElement('section'); x.innerHTML = s.chunks.concat(fromText('w.txt', p).chunks).map(c => render(c)).join(''); art.replaceChildren(x); void art.offsetHeight; guess(s.chunks[0]); }
  art.textContent = ''; r.hidden = true; r.style.cssText = '';
}

/* ---------- start ---------- */

dress();
(async () => {
  const m = await tx('meta', 'readonly', s => s.getAll()).catch(() => null); for (const x of m || []) x.gone ? mem.gone.set(x.id, x) : mem.meta.set(x.id, x);
  // earlier versions put a few examples on the shelf. take them away, unless a line was kept in one
  for (const x of [...mem.meta.values()]) if (x.sample) { if (linesOf(x).length) { delete x.sample; saveMeta(x); } else bury(x.id, { id: x.id, gone: 1, sh: stamp(), ...(x.body && { body: x.body }) }); }
  for (const x of mem.meta.values()) if (upgrade(x) | (x.d == null)) { x.d ??= pickDrawing(); saveMeta(x); }
  await route(); later(warm);
  document.documentElement.dataset.ready = 1;                    // tells the extension it can hand pages over
  if (await tx('docs', 'readonly', s => s.get('~sync')).catch(() => null)) later(async () => (await library()).resume());
  // saves from before links were remembered
  later(async () => { for (const m of mem.meta.values()) if (m.url === undefined && /^(page|pdf|comic|epub)$/.test(m.kind)) { const d = await peek(m.id); m.url = d?.from || ''; saveMeta(m); } });
  const shared = new URLSearchParams(location.search).has('shared');
  if (shared) { const c = await caches.open('ichor-shared'); for (const r of await c.keys()) { const x = await c.match(r); const n = decodeURIComponent(x.headers.get('x-name') || ''); await c.delete(r); n ? await openFiles([new File([await x.blob()], n)]) : await openText(await x.text()); } history.replaceState(null, '', './' + location.hash); }
  if (document.querySelector('meta[name=ichor-engine][content=blood]')) { const r = await fetch('engine/blood/ichor.wasm').catch(() => 0); if (r?.ok) await loadWasm(await r.arrayBuffer()); }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') { const had = navigator.serviceWorker.controller; navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !cur) location.reload(); }); navigator.serviceWorker.register('sw.js').catch(() => 0); }
})();
Object.assign(window, { ichor: { open: (name, text) => add(fromText(name, text), performance.now()), ms: () => cur?.ms, openFiles, state: () => cur } });
