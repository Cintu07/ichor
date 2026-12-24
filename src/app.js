import { fromText, render, strip, engineName, loadWasm } from './engine.js';
import { NAMES, STROKES, BLOB } from './doodles.js';

const $ = id => document.getElementById(id), root = document.documentElement, art = $('art');
const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const heavy = () => import('./import.js');

/* ---------- storage: small facts in one store, whole documents in another, memory if both are blocked ---------- */

const mem = { meta: new Map(), docs: new Map() };
const db = new Promise(ok => { try { const r = indexedDB.open('ichor', 1); r.onupgradeneeded = () => { r.result.createObjectStore('meta', { keyPath: 'id' }); r.result.createObjectStore('docs'); }; r.onsuccess = () => ok(r.result); r.onerror = r.onblocked = () => ok(null); } catch { ok(null); } });
const tx = async (store, mode, fn) => { const d = await db; if (!d) return null; return new Promise((ok, no) => { const t = d.transaction(store, mode), r = fn(t.objectStore(store)); if (mode === 'readonly') r.onsuccess = () => ok(r.result); else t.oncomplete = () => ok(true); t.onerror = t.onabort = () => no(t.error); }); };
const saveMeta = m => { mem.meta.set(m.id, m); return tx('meta', 'readwrite', s => s.put(m)).catch(() => 0); };
const saveDoc = (id, d) => { mem.docs.set(id, d); return tx('docs', 'readwrite', s => s.put(d, id)); };
const loadDoc = async id => mem.docs.get(id) || await tx('docs', 'readonly', s => s.get(id)).then(d => (d && mem.docs.set(id, d), d), () => null);
const drop = async id => { mem.meta.delete(id); mem.docs.delete(id); await tx('meta', 'readwrite', s => s.delete(id)).catch(() => 0); await tx('docs', 'readwrite', s => s.delete(id)).catch(() => 0); };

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
  const w = Math.min(innerWidth - 44, look.w * look.fs), line = look.fs * look.lh;
  if (c.k === 'page') return Math.min(innerWidth, 980) * c.r[1] / c.r[0] + 14;
  if (c.h) return c.h * (c.k === 'code' ? look.fs * 1.3 : look.fs * 2.1);
  return Math.max(line, c.n / (w / (look.fs * .47)) * line * 1.22);
}
function shell(i) {
  const c = cur.chunks[i], s = document.createElement('section'); s.dataset.n = i; s.style.containIntrinsicSize = `auto ${guess(c) | 0}px`;
  if (c.ch) s.className = 'ch'; if (!i) s.classList.add('first');
  shells[i] = s; return s;
}
function shellsTo(n) { if (n <= made) return; const f = document.createDocumentFragment(); while (made < n) f.append(shell(made++)); art.append(f); }
function fill(s) {
  if (s.dataset.full || !cur) return; s.dataset.full = 1; near.unobserve(s);
  const c = cur.chunks[s.dataset.n];
  if (c.k === 'page') return page(s, c);
  s.innerHTML = render(c, cur.doc.refs);
  // the card on top already says the title, so do not say it twice
  if (s.dataset.n === '0') { const h = s.firstElementChild; if (h && /^H[12]$/.test(h.tagName) && same(h.textContent, cur.meta.title)) h.hidden = true; }
  if (cur.meta.k) for (const k of cur.meta.k) if (k.c === +s.dataset.n) light(s, k.t);
  if (s.querySelector('img')) for (const im of s.querySelectorAll('img[data-a]')) { const b = cur.doc.assets?.[im.dataset.a]; if (b) { const u = URL.createObjectURL(b); urls.push(u); im.src = u; } }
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
  cur = { doc, meta, view: meta.view || doc.view || 'text' }; cur.chunks = chunksOf(doc);
  cur.sum = [0]; for (const c of cur.chunks) cur.sum.push(cur.sum[cur.sum.length - 1] + c.n);
  art.className = cur.view === 'pages' ? 'pages' : doc.wide ? 'wide' : '';
  document.title = meta.title;
  const at = Math.min(meta.c || 0, Math.max(0, cur.chunks.length - 1));
  art.append(card(doc, meta));
  shellsTo(Math.min(cur.chunks.length, at + 6));
  for (let i = at, h = 0; i < made && h < innerHeight * 1.1; i++) { h += guess(cur.chunks[i]); fill(shells[i]); }
  meta.c || meta.f ? go(at, meta.f || 0) : scrollTo(0, 0);
  void art.offsetHeight;                                   // force layout so the number below is honest
  const ms = performance.now() - t0; cur.ms = ms;
  // everything after this line happens once the first screen is already up
  setTimeout(() => { if (token !== mounted) return; rest(token); inked = -1; tick(); $('bar').classList.remove('up'); $('tools').classList.remove('up'); navigator.wakeLock?.request('screen').then(w => { cur ? awake = w : w.release(); }, () => 0); }, 0);
  return ms;
}
function rest(token) {
  if (token !== mounted) return; const end = performance.now() + 4;
  while (made < cur.chunks.length && performance.now() < end) shellsTo(Math.min(cur.chunks.length, made + 60));
  if (made < cur.chunks.length) return void setTimeout(rest, 0, token);
  for (const s of shells) if (!s.dataset.full) near.observe(s);
  if (cur.view !== 'pages' && cur.chunks.length < 3000) idle(token, 0); // so the browser's own find works too
}
const later = window.requestIdleCallback || (f => setTimeout(f, 30, { timeRemaining: () => 4 }));
const idle = (token, i) => later(t => { if (token !== mounted) return; while (i < shells.length && t.timeRemaining() > 2) fill(shells[i++]); if (i < shells.length) idle(token, i); });
const lines = d => { const n = d.chunks.reduce((a, c) => a + (c.h || 0), 0) - (d.kind === 'table'); return `${n.toLocaleString()} ${d.kind === 'table' ? 'row' : 'line'}${n === 1 ? '' : 's'}`; };
const label = k => ({ markdown: 'note', notebook: 'lab', transcript: 'talk' })[k] || k;
const same = (a, b) => a.replace(/\s+/g, ' ').trim().toLowerCase() === b.trim().toLowerCase();
const cell = (tag, cls, ...kids) => el(tag, { className: cls }, ...kids);
function card(d, m) {
  const pic = cell('div', 'pic'); pic.innerHTML = draw(m.d, 1); const n = cur.chunks.length;
  const from = d.by || (d.from && new URL(d.from).hostname.replace(/^www\./, '')) || '', long = cur.view === 'pages' || d.kind === 'comic' ? `${n} page${n > 1 ? 's' : ''}` : d.wide ? lines(d) : span(Math.max(1, Math.ceil(m.n / 1250)));
  return cell('dl', 'card', cell('dt', '', 'title'), cell('dd', '', el('h1', { textContent: m.title })), pic, ...(from ? [cell('dt', 'ln', 'from'), cell('dd', 'ln w', from)] : []), cell('dt', 'ln', label(d.kind)), cell('dd', 'ln w', long));
}
function unmount() {
  if (!cur) return; keep(); cur.pdf?.then(p => p.destroy(), () => 0); near.disconnect(); art.textContent = ''; urls.forEach(URL.revokeObjectURL); urls = []; hush(); awake?.release?.(); awake = null; kept.clear?.(); shells = []; made = 0; mounted++; cur = null; $('hits').textContent = ''; $('q').value = ''; globalThis.CSS?.highlights?.delete('find');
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
let last = 0, due = 0, saveAt = 0, inked = -1, awake = null;
function tick() {
  if (!cur) return; const p = where(), m = cur.meta, max = root.scrollHeight - innerHeight, total = cur.sum[cur.sum.length - 1] || 1;
  let x = (cur.sum[p.c] + (cur.chunks[p.c]?.n || 0) * p.f) / total; const screen = Math.min(1, innerHeight / Math.max(1, root.scrollHeight - innerHeight * .4));
  if (max < 8 || scrollY >= max - innerHeight * .32) x = 1; else x = Math.min(1, x / Math.max(.05, 1 - screen * .9));
  Object.assign(m, p, { p: x });
  if (Math.abs(x - inked) > .004 || x === 1) { inked = x; $('prog').innerHTML = draw(m.d, x); }
  const min = Math.ceil(total * (1 - x) / 1250); $('mins').textContent = cur.view === 'pages' ? `${Math.min(p.c + 1, cur.chunks.length)} of ${cur.chunks.length}` : x >= 1 ? 'the end' : doc_wide() ? `${Math.round(x * 100)}%` : `${span(min)} left`;
  clearTimeout(saveAt); saveAt = setTimeout(keep, 400);
}
const doc_wide = () => cur.doc.wide || cur.doc.kind === 'comic' || cur.doc.kind === 'image';
function keep() { clearTimeout(saveAt); if (cur) saveMeta(cur.meta); }
addEventListener('scroll', () => {
  if (!cur || due) return; due = requestAnimationFrame(() => { due = 0; if (!cur) return; const y = scrollY, d = y - last; if (Math.abs(d) > 6) { const up = d > 0 && y > 120 && performance.now() > hold; $('bar').classList.toggle('up', up); $('tools').classList.toggle('up', up && !talk); last = y; } tick(); });
}, { passive: true });
addEventListener('pagehide', keep); document.addEventListener('visibilitychange', () => document.hidden && keep());

/* ---------- getting things in ---------- */

const HINT = $('say').textContent, say = t => { $('say').textContent = t || HINT; };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
async function add(doc, t0, open = true, part = false) {
  if (!doc.chunks.length && !doc.dims) throw Error('that is empty. nothing to read.');
  const n = doc.chunks.reduce((a, c) => a + c.n, 0), meta = { id: newId(), title: (doc.title || 'untitled').slice(0, 200), by: doc.by || '', kind: doc.kind, n, at: Date.now(), c: 0, f: 0, p: 0, d: pickDrawing(), ...(doc.wide && { w: lines(doc) }) };
  mem.docs.set(meta.id, doc); mem.meta.set(meta.id, meta);
  if (open) { $('d-add').close(); mount(doc, meta, t0); location.hash = 'r-' + meta.id; }
  if (!part) { saveMeta(meta); saveDoc(meta.id, doc).catch(full); }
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
  saveMeta(meta); saveDoc(meta.id, doc).catch(full);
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
      else { const buf = await f.arrayBuffer(), d = await (await heavy()).fromFile(f.name, buf, say); await add(d, performance.now(), solo); }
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
  say('fetching the page');
  let r; try { r = await fetch('fetch?url=' + encodeURIComponent(u)); } catch { r = null; }
  const from = r?.headers.get('x-ichor-url');
  if (!from) throw Error(r && r.status !== 404 && r.status !== 405 && r.headers.get('x-ichor-error') || 'that link did not open. open the page, select all, copy, and paste it here.');
  const type = (r.headers.get('content-type') || '').split(';')[0], name = decodeURIComponent(new URL(from).pathname.split('/').pop() || '');
  if (/html/.test(type)) await add((await heavy()).fromHtml(await r.text(), new URL(from).hostname, from), performance.now());
  else {
    const d = await (await heavy()).fromFile(/\.\w+$/.test(name) ? name : name + (/pdf/.test(type) ? '.pdf' : /epub/.test(type) ? '.epub' : '.txt'), await r.arrayBuffer(), say);
    // a hundred files called readme help nobody, so add the repo or folder name
    const seg = new URL(from).pathname.split('/').filter(Boolean); if (/^(readme|index)$/i.test(d.title) && seg.length > 1) d.title = `${from.includes('raw.githubusercontent.com') ? seg[1] : seg[seg.length - 2]} ${d.title.toLowerCase()}`;
    await add(d, performance.now());
  }
  $('paste').value = ''; say('');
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

const status = m => m.p >= 1 ? 'finished' : m.p > .01 ? `${span(Math.max(1, Math.ceil(m.n * (1 - m.p) / 1250)))} left` : m.w || /comic|image/.test(m.kind) ? m.w || '' : span(Math.max(1, Math.ceil(m.n / 1250)));
const open = m => () => { location.hash = 'r-' + m.id; };
function shelf() {
  const all = [...mem.meta.values()].sort((a, b) => b.at - a.at), now = all.find(m => m.p > .01 && m.p < 1), hero = $('hero');
  hero.className = now ? '' : 'new'; hero.innerHTML = now ? draw(now.d, now.p) : PLUS; hero.onclick = now ? open(now) : adding; $('plus').hidden = !now;
  hero.append(el('b', { textContent: now ? now.title : 'add something to read' }), ...(now ? [el('span', { textContent: `keep reading, ${status(now)}` })] : []));
  $('shelf').hidden = !all.length;
  $('shelf').replaceChildren(...all.filter(m => m !== now).map(m => {
    const pic = cell('span', 'pic'); pic.innerHTML = draw(m.d, m.p || 0);
    return el('button', { className: 'row', onclick: open(m) }, el('span', { textContent: label(m.kind) }), el('span', {}, el('b', { textContent: m.title }), el('small', { textContent: [m.by, status(m)].filter(Boolean).join(', ') || 'not opened yet' })), pic);
  }));
}
function adding() { say(''); $('d-add').showModal(); }
// the small button steps in only when the big one is scrolled away, or is showing a book instead
new IntersectionObserver(([e]) => { $('plus').hidden = $('hero').className === 'new' && e.isIntersecting; }, { rootMargin: '-60px 0px 0px' }).observe($('hero'));
$('plus').innerHTML = PLUS; $('plus').onclick = adding;
let ask = null; addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; $('install').hidden = false; }); addEventListener('appinstalled', () => { $('install').hidden = true; });
$('do-install').onclick = () => { ask?.prompt(); $('install').hidden = true; };
function home() { unmount(); $('read').hidden = true; $('home').hidden = false; document.title = 'ichor'; shelf(); dress(); scrollTo(0, 0); }

async function route() {
  for (const d of document.querySelectorAll('dialog[open]')) d.close(); $('toast').hidden = true;
  const id = /^#r-(\w+)$/.exec(location.hash)?.[1]; if (!id) return home(); if (cur?.meta.id === id) return;
  const t0 = performance.now(), m = mem.meta.get(id), d = m && await loadDoc(id);
  if (!d) { if (m) toast('that document is no longer stored here.'); history.replaceState(null, '', '#'); return home(); }
  m.at = Date.now(); mount(d, m, t0);
}
addEventListener('hashchange', route);
$('back').onclick = () => { location.hash = ''; };

/* ---------- panels ---------- */

for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-x]')) d.close(); });
$('b-toc').onclick = () => {
  const t = cur.view === 'pages' ? cur.chunks.map((c, i) => ({ t: `page ${i + 1}`, l: 1, c: i })) : cur.doc.toc, base = Math.min(...t.map(x => x.l)), at = where().c; let on = -1; t.forEach((x, i) => { if (x.c <= at) on = i; });
  const jump = x => () => { $('d-toc').close(); go(x.c, 0, s => [...s.querySelectorAll('h1,h2,h3,h4,h5,h6')].find(h => same(h.textContent, x.t))); }, K = cur.meta.k || [];
  $('toc-list').replaceChildren(
    ...(K.length ? [el('p', { className: 'note', textContent: 'lines you kept' }), ...K.map((k, i) => el('div', { className: 'kept' }, el('button', { className: 'item', textContent: k.t, onclick: () => { $('d-toc').close(); if (cur.view === 'pages') return toast('switch to clean text to jump there.'); go(k.c, 0, s => spot(s, k.t)); } }), el('button', { textContent: 'drop', onclick: () => { K.splice(i, 1); saveMeta(cur.meta); relight(); $('b-toc').click(); } }))),
      el('button', { className: 'item on', textContent: 'copy them all', onclick: () => navigator.clipboard.writeText(K.map(k => k.t).join('\n\n')).then(() => toast('copied'), () => toast('the browser blocked copying.')) }), el('p', { className: 'note', textContent: 'headings' })] : []),
    ...(t.length ? t.map((x, i) => { const b = el('button', { textContent: x.t, className: 'item' + (i === on ? ' on' : ''), onclick: jump(x) }); b.style.paddingInlineStart = 20 + Math.min(4, x.l - base) * 16 + 'px'; return b; }) : [el('p', { className: 'note', textContent: 'no headings in this one.' })]));
  if ($('d-toc').open) return;
  $('d-toc').showModal(); $('toc-list').querySelector('.item.on:not(:first-child)')?.scrollIntoView({ block: 'center' });
};
$('b-find').onclick = () => { $('d-find').showModal(); $('q').select(); };
let qt; $('q').oninput = () => { clearTimeout(qt); qt = setTimeout(find, 90); };
function find() {
  const q = $('q').value.toLowerCase().trim(), out = []; if (q.length < 2) return $('hits').replaceChildren();
  const L = cur.doc.chunks; for (let i = 0; i < L.length && out.length < 150; i++) { const t = L[i].k === 'html' ? strip(L[i].s) : L[i].s, low = t.toLowerCase(); let k = -1, n = 0; while ((k = low.indexOf(q, k + 1)) >= 0 && out.length < 150) out.push([i, n++, t.slice(Math.max(0, k - 34), k), t.slice(k, k + q.length), t.slice(k + q.length, k + 70)]); }
  $('hits').replaceChildren(...(out.length ? out.map(([c, n, a, b, z]) => el('button', { className: 'item', onclick: () => { $('d-find').close(); if (cur.view === 'pages') return toast('switch to clean text to jump to a match.'); go(c, 0, s => found(s, q, n)); } }, a, el('b', { textContent: b }), z)) : [el('p', { className: 'note', textContent: 'nothing found.' })]));
}
function found(s, q, n) {
  const w = document.createTreeWalker(s, NodeFilter.SHOW_TEXT), rs = []; let t; while ((t = w.nextNode())) { const low = t.data.toLowerCase(); let k = -1; while ((k = low.indexOf(q, k + 1)) >= 0) { const r = new Range(); r.setStart(t, k); r.setEnd(t, k + q.length); rs.push(r); } }
  if (globalThis.Highlight && globalThis.CSS?.highlights) CSS.highlights.set('find', new Highlight(...rs)); return rs[Math.min(n, rs.length - 1)];
}
$('h-look').onclick = () => { $('about').hidden = $('views').hidden = true; $('d-set').showModal(); };
$('b-set').onclick = () => {
  $('about').hidden = false;
  const d = cur.doc, words = Math.round(cur.meta.n / 5.8); $('views').hidden = !d.dims || !!d.scan;
  $('s-view').replaceChildren(...['text', 'pages'].map(v => { const b = el('button', { textContent: v === 'pages' ? 'original pages' : 'clean text', onclick: () => { const m = cur.meta, x = m.p; m.view = v; m.c = m.f = 0; $('d-set').close(); mount(d, m); if (x) go(Math.min(cur.chunks.length - 1, v === 'pages' ? Math.floor(x * cur.chunks.length) : cur.sum.findIndex(k => k >= x * cur.sum[cur.sum.length - 1])), 0); } }); b.setAttribute('aria-pressed', cur.view === v); return b; }));
  $('stats').textContent = `${d.kind}${cur.meta.n > 200 && !doc_wide() ? `, about ${words.toLocaleString()} words` : ''}${d.from ? `, from ${new URL(d.from).hostname}` : ''}`;
  $('speed').textContent = `first screen ready in ${cur.ms < 10 ? cur.ms.toFixed(1) : Math.round(cur.ms)} ms, engine: ${engineName()}`; $('d-set').showModal();
};
$('gone').onclick = async () => { const m = cur.meta, d = cur.doc; $('d-set').close(); history.replaceState(null, '', '#'); home(); await drop(m.id); shelf(); toast(`removed ${m.title.slice(0, 40)}`, 'undo', async () => { mem.meta.set(m.id, m); shelf(); await saveMeta(m); await saveDoc(m.id, d).catch(() => 0); }); };
let tt; function toast(t, act, fn) { clearTimeout(tt); const b = $('toast'); b.replaceChildren(el('span', { textContent: t }), el('button', { textContent: act || 'ok', onclick: () => { b.hidden = true; fn?.(); } })); b.hidden = false; (document.querySelector('dialog[open]') || document.body).append(b); /* stays above an open sheet */ tt = setTimeout(() => { b.hidden = true; }, 7000); }

art.addEventListener('click', e => { const a = e.target.closest('a'); if (!a) return; const h = a.dataset.go ?? (a.getAttribute('href')?.[0] === '#' ? a.getAttribute('href').slice(1) : null); if (h == null) { a.target = '_blank'; a.rel = 'noopener noreferrer'; return; }
  e.preventDefault(); const c = cur.doc.anchors?.[h]; if (c != null) return go(c, 0, s => s.querySelector(`[data-i="${CSS.escape(h)}"]`));
  const slug = s => s.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-'), t = cur.doc.toc.find(x => slug(x.t) === decodeURIComponent(h).toLowerCase()); if (t) go(t.c, 0, s => [...s.querySelectorAll('h1,h2,h3,h4,h5,h6')].find(x => x.textContent.trim() === t.t.trim())); });
art.addEventListener('error', e => { if (e.target.tagName === 'IMG') { const s = el('span', { className: 'gone', textContent: e.target.alt || 'image not available' }); s.className = 'gone'; e.target.replaceWith(s); } }, true);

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
const relight = () => { kept.clear(); for (const k of cur.meta.k || []) if (shells[k.c]?.dataset.full) light(shells[k.c], k.t); };
let picked = null;
document.addEventListener('selectionchange', () => {
  const s = getSelection(), t = s.toString().trim(), a = s.anchorNode, sec = cur && t.length > 1 && s.rangeCount && s.getRangeAt(0).startContainer.parentElement?.closest('#art section');
  picked = sec && a ? { c: +sec.dataset.n, t: t.slice(0, 1200) } : null; $('keep').hidden = !picked;
});
$('keep').onpointerdown = e => e.preventDefault();
$('keep').onclick = () => { if (!picked) return; const k = (cur.meta.k ||= []); if (!k.some(x => x.t === picked.t)) k.push(picked); k.sort((a, b) => a.c - b.c); saveMeta(cur.meta); relight(); getSelection().removeAllRanges(); toast('kept. find it under contents.'); };

/* ---------- reading aloud ----------
   uses the voices already on the device. one paragraph at a time, in short pieces, because some phones cut long ones off. */

let talk = null, rate = 1; const synth = globalThis.speechSynthesis; if (!synth) $('b-say').hidden = true;
const LANG = [[/[\u0c00-\u0c7f]/, 'te-IN'], [/[\u0900-\u097f]/, 'hi-IN'], [/[\u0b80-\u0bff]/, 'ta-IN'], [/[\u0400-\u04ff]/, 'ru-RU'], [/[\u3040-\u30ff]/, 'ja-JP'], [/[\u4e00-\u9fff]/, 'zh-CN']];
const own = e => [...e.childNodes].filter(n => !/^(UL|OL|P|TABLE|PRE)$/.test(n.nodeName)).map(n => n.textContent).join('').replace(/\s+/g, ' ').trim();
const parts = s => [...s.querySelectorAll('p,li,h1,h2,h3,h4,h5,h6,dd,dt')].filter(e => !e.hidden && own(e));
function hush() { if (!talk) return; talk.el?.classList.remove('said'); talk = null; synth.cancel(); $('t-main').hidden = false; $('t-say').hidden = true; }
function speak(t) {
  if (talk !== t) return; t.el?.classList.remove('said');
  while (!t.list.length) { if (++t.c >= cur.chunks.length) return hush(); shellsTo(Math.min(cur.chunks.length, t.c + 3)); fill(shells[t.c]); t.list = parts(shells[t.c]); }
  const e = t.el = t.list.shift(), text = own(e), bits = text.match(/[^.!?\u0964]{1,180}(?:[.!?\u0964]+["'\u201d)]*\s*|\s|$)|\S{1,180}/g) || [text]; e.classList.add('said');
  const r = e.getBoundingClientRect(); if (r.top < 80 || r.bottom > innerHeight - 90) scrollTo({ top: scrollY + r.top - innerHeight * .28, behavior: 'smooth' });
  const lang = LANG.find(x => x[0].test(text))?.[1];
  bits.forEach((b, i) => { const u = new SpeechSynthesisUtterance(b.trim()); u.rate = rate; if (lang) u.lang = lang; if (i === bits.length - 1) { u.onend = () => speak(t); u.onerror = x => { if (!/interrupted|canceled/.test(x.error)) { hush(); toast('this device has no voice for that.'); } }; } t.u = u; synth.speak(u); });
}
$('b-say').onclick = () => {
  if (cur.view === 'pages') return toast('switch to clean text to listen.'); if (cur.doc.wide || cur.doc.kind === 'comic') return toast('nothing to read aloud in this one.');
  const c = where().c; fill(shells[c]); synth.cancel(); talk = { c, list: parts(shells[c]).filter(e => e.getBoundingClientRect().bottom > TOP + 6) }; $('t-main').hidden = true; $('t-say').hidden = false; $('tools').classList.remove('up'); speak(talk);
};
$('say-stop').onclick = hush;
$('say-rate').onclick = () => { rate = { 1: 1.25, 1.25: 1.5, 1.5: 2, 2: .8, .8: 1 }[rate]; $('say-rate').textContent = `speed ${rate}`; if (talk) { const t = talk; if (t.el) t.list.unshift(t.el); talk = { c: t.c, list: t.list }; t.el?.classList.remove('said'); synth.cancel(); speak(talk); } };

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
  const m = await tx('meta', 'readonly', s => s.getAll()).catch(() => null); for (const x of m || []) mem.meta.set(x.id, x);
  let seen = 0; try { seen = localStorage.ichorSeen; } catch { /* fine */ }
  const old = [...mem.meta.values()].filter(x => x.sample);
  if (seen !== '2' && (old.length || !mem.meta.size)) {
    for (const x of old) await drop(x.id);
    const { SAMPLES } = await import('./samples.js');
    const base = Date.now();
    for (const [i, [n, s, pic]] of SAMPLES.entries()) { const k = await add(fromText(n, s), 0, false); k.sample = 1; k.at = base - i; k.d = NAMES.indexOf(pic); saveMeta(k); }
  }
  try { localStorage.ichorSeen = 2; } catch { /* fine */ }
  for (const x of mem.meta.values()) if (x.d == null) { x.d = pickDrawing(); saveMeta(x); }
  await route(); later(warm);
  const shared = new URLSearchParams(location.search).has('shared');
  if (shared) { const c = await caches.open('ichor-shared'); for (const r of await c.keys()) { const x = await c.match(r); const n = decodeURIComponent(x.headers.get('x-name') || ''); await c.delete(r); n ? await openFiles([new File([await x.blob()], n)]) : await openText(await x.text()); } history.replaceState(null, '', './' + location.hash); }
  if (document.querySelector('meta[name=ichor-engine][content=blood]')) { const r = await fetch('engine/blood/ichor.wasm').catch(() => 0); if (r?.ok) await loadWasm(await r.arrayBuffer()); }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') { const had = navigator.serviceWorker.controller; navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !cur) location.reload(); }); navigator.serviceWorker.register('sw.js').catch(() => 0); }
})();
Object.assign(window, { ichor: { open: (name, text) => add(fromText(name, text), performance.now()), ms: () => cur?.ms, openFiles, state: () => cur } });
