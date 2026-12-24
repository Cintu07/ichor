// everything that needs a dom, a zip or a pdf parser. loaded only when such a file is opened.
// each importer turns its format into the same thing: { title, by, kind, chunks, toc, anchors, assets }.
import { esc, safeUrl, fromText, md, hl, strip } from './engine.js';

const SIZE = 3000;

/* ---------- html to clean html ----------
   nothing is copied through. every tag and attribute below is written out by hand from a parsed tree. */

const DROP = new Set('script style noscript template iframe object embed form input button select textarea nav footer aside dialog svg canvas video audio link meta head annotation annotation-xml'.split(' '));
const INLINE = new Set('a b i em strong u s del ins sub sup code kbd samp var mark small q cite abbr span br img time dfn font label bdi bdo tt big strike wbr math image'.split(' '));
const KEEP = new Set('b i em strong u s del ins sub sup code kbd samp var mark small q cite br ul ol li dl dt dd table thead tbody tfoot tr td th caption pre blockquote figure figcaption hr h1 h2 h3 h4 h5 h6 p math mrow mi mn mo msup msub msubsup mfrac msqrt mroot mtable mtr mtd mover munder munderover mtext mspace mstyle'.split(' '));
const BLOCK = new Set('p h1 h2 h3 h4 h5 h6 ul ol dl table pre blockquote figure hr'.split(' '));
const tagOf = n => n.localName.toLowerCase();

// a table that only places things on the page is not data. walk into it instead of drawing it
const forLayout = t => t.getAttribute('role') === 'presentation' || (t.querySelector('table') && !t.querySelector('th')) || [...t.querySelectorAll('td')].some(c => c.textContent.length > 700) || [...t.querySelectorAll('tr')].every(r => r.children.length < 2);
const speck = n => ['width', 'height'].some(a => { const v = n.getAttribute(a); return v && /^\d+(px)?$/.test(v) && parseInt(v) < 24; });

// many sites put a fake one pixel picture in src and the real address in a data field, and swap them while you scroll
const FAKE = /^\s*(data:|about:|$)|(?:^|[\/_-])(blank|spacer|placeholder|loading|loader|lazy|pixel|transparent|dflazy)[\w-]*\.(gif|png|svg|jpe?g|webp)/i;
const REAL = ['data-src', 'data-lazy-src', 'data-original', 'data-original-src', 'data-cfsrc', 'data-url', 'data-lazy', 'data-full', 'data-image', 'data-srcset', 'data-lazy-srcset', 'src', 'srcset'];
function picture(n) {
  for (const a of REAL) {
    let v = n.getAttribute(a); if (!v || !(v = v.trim())) continue;
    if (/srcset/.test(a) || /\s\d+(\.\d+)?[wx]\s*(,|$)/.test(v)) {           // several sizes: the smallest one that is still sharp on a phone
      const c = v.split(/,\s+|,(?=https?:)/).map(x => x.trim().split(/\s+/)).map(([u, w]) => [u, parseFloat(w) * (/x$/.test(w || '') ? 800 : 1) || 0]).sort((x, y) => x[1] - y[1]); v = (c.find(x => x[1] >= 1000) || c[c.length - 1])[0];
    }
    if (!FAKE.test(v)) return v;
  }
  const no = n.nextElementSibling; return no?.localName === 'noscript' && no.querySelector('img') ? picture(no.querySelector('img')) : '';
}

/* ---------- picture stories ----------
   a page that is a column of big pictures with next to no words is a comic, not an article */

const BAD = /(^|[\s_-])(nav|menu|sidebar|footer|header|comments?|share|social|related|promo|ads?|avatar|logo|thumb(nail)?s?|cookie|banner)([\s_-]|$)/i;
function comicOf(d, base) {
  const full = u => { try { const x = new URL(u, base || undefined).href; return /^https?:/.test(x) ? x : ''; } catch { return ''; } }, groups = new Map();
  for (const n of d.body.querySelectorAll('img')) {
    const u = full(picture(n)); if (!u || speck(n)) continue; const link = n.closest('a[href]'); if (link && !/\.(jpe?g|png|webp|avif|gif)(\?|$)/i.test(link.getAttribute('href')) && !/^(#|javascript)/i.test(link.getAttribute('href'))) continue;
    if (n.closest('nav,header,footer,aside')) continue;
    let e = n; while (e.parentElement && e.parentElement !== d.body && e.parentElement.querySelectorAll('img').length < 2) e = e.parentElement;
    let box = e.parentElement || d.body; if (BAD.test(`${box.getAttribute('class') || ''} ${box.id}`)) continue;
    if (!groups.has(box)) groups.set(box, []); const w = parseInt(n.getAttribute('width')), h = parseInt(n.getAttribute('height')); groups.get(box).push({ u, r: w > 50 && h > 50 ? [w, h] : null });
  }
  let [box, list] = [...groups].sort((a, b) => b[1].length - a[1].length)[0] || [null, []];
  if (list.length >= 5 && box.textContent.replace(/\s+/g, ' ').trim().length > list.length * 60) return null;
  // some readers keep the whole list of pictures in a script and draw it later
  if (list.length < 5) {
    const words = [...d.querySelectorAll('p')].reduce((a, p) => a + p.textContent.trim().length, 0); if (words > 1500) return null; list = [];
    for (const s of d.querySelectorAll('script:not([src])')) for (const m of s.textContent.matchAll(/\[\s*(?:"(?:https?:)?\\?\/\\?\/[^"\s]+?\.(?:jpe?g|png|webp|avif)[^"\s]*"\s*,?\s*){5,400}\]/gi)) { try { const a = JSON.parse(m[0].replace(/,\s*\]$/, ']')).map(full).filter(Boolean); if (a.length > list.length) list = a.map(u => ({ u, r: null })); } catch { /* not a list after all */ } }
    if (list.length < 5) return null;
  }
  const seen = new Set(); list = list.filter(x => !seen.has(x.u) && seen.add(x.u)); if (list.length < 5) return null;
  const turn = (word, rel) => {
    const here = base && new URL(base), ok = h => { const u = full(h); if (!u || !here) return ''; const x = new URL(u); return x.hostname === here.hostname && x.href.split('#')[0] !== here.href.split('#')[0] && x.pathname !== '/' ? x.href : ''; };
    for (const a of d.querySelectorAll(`link[rel~=${rel}],a[rel~=${rel}]`)) { const u = ok(a.getAttribute('href')); if (u) return u; }
    const says = new RegExp(`^\\W*${word}(\\s+(chapter|episode|ep|part|page))?\\W*$`, 'i'), named = new RegExp(`(^|[\\s_-])${word}([\\s_-]|$)`, 'i');
    for (const by of [a => says.test(a.textContent.trim() || a.getAttribute('title') || a.getAttribute('aria-label') || ''), a => named.test(a.getAttribute('class') || '') || named.test(a.id)]) for (const a of d.querySelectorAll('a[href]')) if (by(a)) { const u = ok(a.getAttribute('href')); if (u) return u; }
    for (const s of d.querySelectorAll('script:not([src])')) { const m = new RegExp(`"${word}(?:Url|_url|Chapter)?"\\s*:\\s*"(https?:[^"]+)"`, 'i').exec(s.textContent); const u = m && ok(m[1].replace(/\\\//g, '/')); if (u) return u; }
    return '';
  };
  const next = turn('next', 'next'), prev = turn('prev(?:ious)?', 'prev');
  return { list, next, prev };
}

class Build {
  constructor(o = {}) { this.chunks = []; this.toc = []; this.anchors = {}; this.buf = ''; this.n = 0; this.o = o; this.fresh = false; }
  push(html, n) { this.buf += html; this.n += n ?? strip(html).length; if (this.n > SIZE) this.cut(); }
  cut() { if (!this.buf) return; this.chunks.push({ k: 'html', s: this.buf, n: this.n, ...(this.fresh && { ch: 1 }) }); this.buf = ''; this.n = 0; this.fresh = false; }
  chapter() { this.cut(); this.fresh = this.chunks.length > 0; }
  mark(id) { this.anchors[id] ??= this.chunks.length; }
  done(kind, title, by, more) { this.cut(); return { title, by, kind, chunks: this.chunks, toc: this.toc, anchors: this.anchors, ...more }; }

  ser(n) {
    if (n.nodeType === 3 || n.nodeType === 4) return esc(n.data);
    if (n.nodeType !== 1) return '';
    const t = tagOf(n);
    if (t === 'svg') { const im = [...n.getElementsByTagName('*')].find(x => tagOf(x) === 'image'); return im ? this.ser(im) : ''; }
    if (DROP.has(t) || n.hasAttribute('hidden')) return '';
    const nm = n.id || (t === 'a' && n.getAttribute('name')); let id = this.o.id && nm ? this.o.id(nm) : ''; if (id) { this.mark(id); id = ` data-i="${esc(id)}"`; }
    if (t === 'img' || t === 'image') {
      const src = picture(n) || n.getAttribute('xlink:href') || n.getAttribute('href') || '', alt = esc(n.getAttribute('alt') || '');
      if (speck(n) || n.hasAttribute('usemap') || (alt && this.o.title && alt === esc(this.o.title))) return '';
      const a = this.o.asset && this.o.asset(src);
      return a ? `<img loading="lazy" decoding="async" data-a="${esc(a)}" alt="${alt}">` : /^https?:/i.test(this.url(src)) ? `<img loading="lazy" decoding="async" src="${esc(this.url(src))}" alt="${alt}">` : alt;
    }
    if (t === 'pre') return `<pre tabindex="0"><code>${esc(n.textContent.replace(/^\n|\s+$/g, ''))}</code></pre>`;
    if (t === 'span' && n.hasAttribute('data-ichor-tex')) return `<span class="tex${n.getAttribute('data-ichor-tex')}">${esc(n.textContent)}</span>`;
    const kids = this.kids(n);
    if (t === 'a') {
      const h = n.getAttribute('href'); if (h == null || !kids.trim()) return id ? `<span${id}>${kids}</span>` : kids;
      const go = this.o.link && this.o.link(h);
      return go ? `<a${id} href="#" data-go="${esc(go)}">${kids}</a>` : `<a${id} href="${esc(safeUrl(this.url(h)))}">${kids}</a>`;
    }
    if (!KEEP.has(t)) return id ? `<span${id}>${kids}</span>` : kids;
    if (t === 'br' || t === 'hr') return `<${t}>`;
    if (t === 'table') return `<div class="scroll"><table${id}>${kids}</table></div>`;
    const span = t === 'td' || t === 'th' ? ['colspan', 'rowspan'].map(a => +n.getAttribute(a) > 1 ? ` ${a}="${+n.getAttribute(a) | 0}"` : '').join('') : t === 'ol' && +n.getAttribute('start') ? ` start="${+n.getAttribute('start') | 0}"` : '';
    return `<${t}${id}${span}>${kids}</${t}>`;
  }
  kids(n) { let s = ''; for (const c of n.childNodes) s += this.ser(c); return s; }
  url(u) { if (!this.o.base) return u; try { return new URL(u, this.o.base).href; } catch { return u; } }

  walk(root) {
    let run = '';
    const even = h => { const n = {}; for (const m of h.matchAll(/<(\/?)([a-z]+)[^>]*>/g)) if (!/^(br|img|wbr)$/.test(m[2])) n[m[2]] = (n[m[2]] || 0) + (m[1] ? -1 : 1); return Object.values(n).every(x => !x); };
    const flush = () => {
      // old pages have no paragraphs, only double line breaks. split there when it does not cut a tag in half
      let bits = run.split(/(?:\s*<br>\s*){2,}/); if (bits.length > 1 && !bits.every(even)) bits = [run]; run = '';
      for (let b of bits) { b = b.replace(/^(?:\s|<br>)+|(?:\s|<br>)+$/g, ''); if (b && (strip(b).trim() || b.includes('<img'))) this.push(`<p>${b}</p>`); }
    };
    const step = el => {
      for (const n of el.childNodes) {
        if (n.nodeType === 3 || n.nodeType === 4) { run += esc(n.data); continue; }
        if (n.nodeType !== 1) continue;
        const t = tagOf(n);
        if (t === 'svg' || INLINE.has(t) && !(t === 'a' || t === 'span' || t === 'font') || (INLINE.has(t) && !n.querySelector('p,div,h1,h2,h3,h4,ul,ol,table,section,article'))) { run += this.ser(n); continue; }
        if (DROP.has(t) || n.hasAttribute('hidden')) continue;
        flush();
        if (BLOCK.has(t) && !(t === 'table' && forLayout(n))) {
          const h = this.ser(n), text = strip(h).trim();
          if (!text && !h.includes('<img') && t !== 'hr') continue;
          const m = /^h([1-6])$/.exec(t); if (m && this.o.toc !== false) this.toc.push({ t: text.replace(/\s+/g, ' '), l: +m[1], c: this.chunks.length });
          // very long lists and tables are split so one chunk never gets huge
          this.push(h);
        } else { if (this.o.id && n.id) this.mark(this.o.id(n.id)); step(n); flush(); }
      }
    };
    step(root); flush();
  }
}

function mainOf(d) {
  const junk = /(^|[\s_-])(nav|menu|sidebar|footer|header|comments?|share|social|related|promo|advert|ads?|cookie|banner|subscribe|newsletter|breadcrumbs?|toc|modal|popup)([\s_-]|$)/i;
  const size = e => { let n = 0; for (const p of e.querySelectorAll('p,pre,li,h2,h3,td,blockquote')) n += p.textContent.length; return n; };
  const total = size(d.body) || 1;
  for (const e of [...d.body.querySelectorAll('nav,header,footer,aside,[role=navigation],[role=banner],[aria-hidden=true],div,section,ul')]) {
    const t = tagOf(e), named = junk.test(`${e.getAttribute('class') || ''} ${e.id}`);
    if ((/nav|header|footer|aside/.test(t) || e.getAttribute('role') || named || e.getAttribute('aria-hidden')) && !e.querySelector('h1') && size(e) < total * .3) e.remove();
  }
  let best = d.body, top = 0;
  for (const e of d.querySelectorAll('article,main,[role=main],[itemprop=articleBody],.markdown-body,#content,.content,.post')) { const s = size(e); if (s > top * 1.15) { top = s; best = e; } }
  return top > total * .4 ? best : d.body;
}

// katex and mathjax draw every formula twice or more. keep one, as its own source when the page still has it
function formulas(d) {
  const put = (e, tex, big) => { const s = d.createElement('span'); s.setAttribute('data-ichor-tex', big ? ' d' : ''); s.textContent = tex.trim(); e.replaceWith(s); };
  for (const e of d.querySelectorAll('.katex')) { const a = e.querySelector('annotation[encoding*="tex" i]'), big = e.closest('.katex-display'); if (a) put(big?.contains(e) ? big : e, a.textContent, big); }
  if (d.querySelector('script[type^="math/tex"]')) { for (const e of d.querySelectorAll('.MathJax_Preview,.MathJax_Display,.MathJax,.MathJax_SVG,.MathJax_SVG_Display,.MathJax_CHTML')) e.remove(); for (const e of d.querySelectorAll('script[type^="math/tex"]')) put(e, e.textContent, /display/.test(e.type)); }
  for (const e of d.querySelectorAll('mjx-container')) { const m = e.querySelector('math'); m ? e.replaceWith(m) : e.remove(); }
}
// loose: take everything on the page instead of guessing which part is the article
export function fromHtml(src, name, base, loose) {
  const d = new DOMParser().parseFromString(src, 'text/html'); if (/katex|mathjax|math\/tex|mjx-/i.test(src)) formulas(d);
  const meta = n => d.querySelector(`meta[property="${n}"],meta[name="${n}"]`)?.getAttribute('content')?.trim();
  let title = meta('og:title') || d.title.trim() || d.querySelector('h1')?.textContent.trim() || name;
  // "vijayawada - wikipedia" becomes "vijayawada" when the page heading says so
  const h1 = d.querySelector('h1')?.textContent.replace(/\s+/g, ' ').trim(); if (h1 && h1.length > 2 && title.startsWith(h1)) title = h1;
  const by = meta('author') || meta('article:author') || (base ? new URL(base).hostname.replace(/^www\./, '') : '');
  const strip_ = !loose && comicOf(d, base);
  if (strip_) {
    const { list, next, prev } = strip_; title = (title || '').replace(/\s+[|·–—-]\s+[^|·–—]{2,40}$/, '').replace(/^read\s+/i, '');
    return { title: title || 'untitled', by, kind: 'comic', strip: true, toc: [], chunks: list.map((x, i) => ({ k: 'html', s: `<img class="full" src="${esc(x.u)}" alt="page ${i + 1}">`, n: 400, ...(x.r && { r: x.r }) })), ...(base && { from: base }), ...(next && { next }), ...(prev && { prev }), assets: { '~raw': new Blob([src], { type: 'text/html' }) } };
  }
  const root = loose ? d.body : mainOf(d), b = new Build({ base, title: (title || '').trim(), id: i => i, link: h => h[0] === '#' && h.length > 1 ? decodeURIComponent(h.slice(1)) : '' });
  b.walk(root);
  // "story | site name" becomes "story"
  title = (title || '').replace(/\s+[|·–—]\s+[^|·–—]{2,30}$/, '');
  const doc = b.done('page', title || strip(b.chunks[0]?.s || '').trim().slice(0, 70) || 'untitled', by, { ...(base && { from: base }), assets: { '~raw': new Blob([src], { type: 'text/html' }) } });
  if (!doc.chunks.length) throw Error('no readable text found on that page. it may build itself with scripts.');
  return doc;
}

// chunks that come back from a backup or another device were clean when they left, but a file can be edited.
// so they are read again and only what this file itself writes is let through.
const ATTR = new Set('class colspan rowspan start alt loading decoding tabindex data-a data-go data-i dir lang aria-hidden aria-label'.split(' ')), MORE = new Set('a img span div details summary input label section col colgroup'.split(' '));
export function scrub(html) {
  const d = new DOMParser().parseFromString('<body>' + html, 'text/html');
  for (const e of [...d.body.querySelectorAll('*')]) {
    const t = tagOf(e); if (!KEEP.has(t) && !MORE.has(t)) { if (DROP.has(t)) e.remove(); else e.replaceWith(...e.childNodes); continue; }
    for (const a of [...e.attributes]) {
      if (ATTR.has(a.name) || (a.name === 'style' && /^width:\d+ch$/.test(a.value)) || (t === 'input' && /^(type|checked|disabled)$/.test(a.name))) continue;
      if (a.name === 'href' && t === 'a') { const u = safeUrl(a.value); if (u !== a.value) e.setAttribute('href', u || '#'); } else if (a.name === 'src' && t === 'img' && /^https?:/i.test(a.value)) continue; else e.removeAttribute(a.name);
    }
    if (t === 'input') { e.setAttribute('type', 'checkbox'); e.setAttribute('disabled', ''); }
  }
  return d.body.innerHTML;
}

/* ---------- zip ---------- */

export async function unzip(buf) {
  const v = new DataView(buf), u = new Uint8Array(buf), files = new Map();
  let e = buf.byteLength - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw Error('this file is damaged or cut short.');
  const dec = new TextDecoder();
  for (let i = 0, p = v.getUint32(e + 16, true), n = v.getUint16(e + 10, true); i < n; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const nl = v.getUint16(p + 28, true), name = dec.decode(u.subarray(p + 46, p + 46 + nl));
    files.set(name, { m: v.getUint16(p + 10, true), c: v.getUint32(p + 20, true), s: v.getUint32(p + 24, true), at: v.getUint32(p + 42, true) });
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  const bytes = async name => {
    const f = files.get(name); if (!f) return null;
    if (f.s > 3e8) throw Error('a part of this file is too big to open.');
    const at = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true), raw = u.subarray(at, at + f.c);
    if (!f.m) return raw;
    return new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  };
  return { names: [...files.keys()], has: n => files.has(n), bytes, text: async n => { const b = await bytes(n); return b && dec.decode(b); } };
}
const xml = s => { const d = new DOMParser().parseFromString(s.replace(/^\uFEFF/, ''), 'application/xml'); if (d.getElementsByTagName('parsererror').length) throw Error('bad xml'); return d; };
const tags = (n, t) => [...n.getElementsByTagNameNS('*', t)];
const tag1 = (n, t) => n.getElementsByTagNameNS('*', t)[0];
const att = (n, a) => { for (const x of n.attributes) if (x.localName === a) return x.value; return null; };
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', avif: 'image/avif' };
const ext = n => (/\.([a-z0-9]+)$/i.exec(n) || [, ''])[1].toLowerCase();
const join = (dir, rel) => { const out = []; for (const p of (rel[0] === '/' ? rel.slice(1) : dir + rel).split('/')) p === '..' ? out.pop() : p !== '.' && p && out.push(p); return out.join('/'); };
const uri = s => { try { return decodeURIComponent(s); } catch { return s; } };
async function grab(z, names) { const a = {}; for (const n of names) { const b = await z.bytes(n); if (b && MIME[ext(n)]) a[n] = new Blob([b], { type: MIME[ext(n)] }); } return a; }

async function epub(z, step) {
  const box = xml(await z.text('META-INF/container.xml')), opfPath = att(tag1(box, 'rootfile'), 'full-path'), dir = opfPath.replace(/[^/]*$/, ''), opf = xml(await z.text(opfPath));
  const items = {}; for (const i of tags(opf, 'item')) items[att(i, 'id')] = { href: join(dir, uri(att(i, 'href'))), type: att(i, 'media-type'), props: att(i, 'properties') || '' };
  const spine = tags(opf, 'itemref').map(r => items[att(r, 'idref')]).filter(Boolean);
  const lock = z.has('META-INF/encryption.xml') ? await z.text('META-INF/encryption.xml') : '';
  if (/URI="[^"]+\.x?html?"/i.test(lock)) throw Error('this book is locked with drm. ichor only opens books without it.');
  const used = new Set(), ids = new Set(spine.map(s => s.href)), b = new Build({ toc: false });
  for (let i = 0; i < spine.length; i++) {
    const { href } = spine[i], here = href.replace(/[^/]*$/, ''), src = await z.text(href); if (!src) continue;
    step?.(`chapter ${i + 1} of ${spine.length}`);
    let d; try { d = new DOMParser().parseFromString(src, 'application/xhtml+xml'); if (d.getElementsByTagName('parsererror').length) throw 0; } catch { d = new DOMParser().parseFromString(src, 'text/html'); }
    b.o = { toc: false, id: x => href + '#' + x,
      asset: s => { const p = join(here, uri(s.split('#')[0])); return z.has(p) && MIME[ext(p)] ? (used.add(p), p) : ''; },
      link: h => { if (/^[a-z][a-z0-9+.-]*:/i.test(h)) return ''; const [f, x] = h.split('#'), p = f ? join(here, uri(f)) : href; return ids.has(p) ? p + (x ? '#' + uri(x) : '') : ''; } };
    b.chapter(); b.mark(href); const body = tag1(d, 'body'); if (body) b.walk(body);
  }
  b.cut();
  const toc = [], at = (h, base) => { const [f, x] = h.split('#'), p = join(base, uri(f)); return b.anchors[x ? p + '#' + uri(x) : p] ?? b.anchors[p]; };
  const nav = Object.values(items).find(i => /\bnav\b/.test(i.props)), ncx = Object.values(items).find(i => i.type === 'application/x-dtbncx+xml');
  try {
    if (nav) {
      const d = xml((await z.text(nav.href)).replace(/&nbsp;/g, ' ').replace(/<!DOCTYPE[^>]*>/i, '')), n = tags(d, 'nav').find(x => att(x, 'type') === 'toc') || tag1(d, 'nav'), base = nav.href.replace(/[^/]*$/, '');
      for (const a of tags(n, 'a')) { let l = 0, p = a; while ((p = p.parentNode) && p !== n) if (p.localName === 'ol') l++; const c = at(att(a, 'href') || '', base); if (c != null) toc.push({ t: a.textContent.trim().replace(/\s+/g, ' '), l, c }); }
    } else if (ncx) {
      const d = xml(await z.text(ncx.href)), base = ncx.href.replace(/[^/]*$/, '');
      for (const p of tags(d, 'navPoint')) { let l = 1, q = p; while ((q = q.parentNode)) if (q.localName === 'navPoint') l++; const c = at(att(tag1(p, 'content'), 'src') || '', base); if (c != null) toc.push({ t: tag1(p, 'text').textContent.trim(), l, c }); }
    }
  } catch { /* a broken contents file should not stop the book */ }
  return b.done('epub', tag1(opf, 'title')?.textContent.trim(), tag1(opf, 'creator')?.textContent.trim(), { toc, assets: await grab(z, used) });
}

async function docx(z) {
  const d = xml(await z.text('word/document.xml')), rel = {}, used = new Set(), b = new Build();
  if (z.has('word/_rels/document.xml.rels')) for (const r of tags(xml(await z.text('word/_rels/document.xml.rels')), 'Relationship')) rel[att(r, 'Id')] = att(r, 'Target');
  const fmt = {};
  if (z.has('word/numbering.xml')) { const n = xml(await z.text('word/numbering.xml')), abs = {}; for (const a of tags(n, 'abstractNum')) abs[att(a, 'abstractNumId')] = tags(a, 'lvl').map(l => att(tag1(l, 'numFmt') || l, 'val')); for (const x of tags(n, 'num')) fmt[att(x, 'numId')] = abs[att(tag1(x, 'abstractNumId'), 'val')]; }
  const run = r => {
    let s = '';
    for (const c of r.childNodes) {
      if (c.localName === 't') s += esc(c.textContent); else if (c.localName === 'br' || c.localName === 'cr') s += '<br>'; else if (c.localName === 'tab') s += ' ';
      else if (c.localName === 'drawing' || c.localName === 'pict') { const e = tag1(c, 'blip') || tag1(c, 'imagedata'), t = e && rel[att(e, 'embed') || att(e, 'id')], p = t && join('word/', t); if (p && z.has(p) && MIME[ext(p)]) { used.add(p); s += `<img loading="lazy" data-a="${esc(p)}" alt="">`; } }
    }
    const p = [...r.childNodes].find(c => c.localName === 'rPr'); if (!p || !s) return s;
    const on = t => { const e = [...p.childNodes].find(c => c.localName === t); return e && !/^(0|false|none)$/.test(att(e, 'val') || ''); };
    if (on('b')) s = `<strong>${s}</strong>`; if (on('i')) s = `<em>${s}</em>`; if (on('strike')) s = `<del>${s}</del>`;
    const v = tag1(p, 'vertAlign'), w = v && att(v, 'val'); return w === 'superscript' ? `<sup>${s}</sup>` : w === 'subscript' ? `<sub>${s}</sub>` : s;
  };
  const para = p => { let s = ''; for (const c of p.childNodes) s += c.localName === 'r' ? run(c) : c.localName === 'hyperlink' ? (rel[att(c, 'id')] ? `<a href="${esc(safeUrl(rel[att(c, 'id')]))}">${para(c)}</a>` : para(c)) : /^(ins|smartTag|sdt|sdtContent)$/.test(c.localName) ? para(c) : ''; return s; };
  let li = [];
  let ln = '';
  const lists = () => {
    if (!li.length) return; let s = ''; const st = [];
    for (const [lv, ord, h] of li) { while (st.length > lv + 1) s += `</li></${st.pop()}>`; if (st.length === lv + 1) s += '</li>'; while (st.length < lv + 1) { const t = ord ? 'ol' : 'ul'; if (st.length && !/<li>$|<li>[\s\S]*$/.test(s)) s += '<li>'; s += `<${t}>`; st.push(t); if (st.length < lv + 1) s += '<li>'; } s += `<li>${h}`; }
    while (st.length) s += `</li></${st.pop()}>`; b.push(s); li = [];
  };
  const step = el => { for (const n of el.childNodes) {
    if (n.localName === 'sdt') { const c = [...n.childNodes].find(x => x.localName === 'sdtContent'); if (c) step(c); continue; }
    if (n.localName === 'tbl') { lists(); const cell = c => [...c.childNodes].filter(x => x.localName === 'p').map(para).join('<br>'); b.push('<div class="scroll"><table>' + [...n.childNodes].filter(x => x.localName === 'tr').map((r, i) => '<tr>' + [...r.childNodes].filter(x => x.localName === 'tc').map(c => i ? `<td>${cell(c)}</td>` : `<th>${cell(c)}</th>`).join('') + '</tr>').join('') + '</table></div>'); continue; }
    if (n.localName !== 'p') continue;
    const h = para(n), style = tag1(n, 'pStyle'), st = style ? att(style, 'val') : '', num = tag1(n, 'numPr'); if (!h.trim()) continue;
    if (num && !/^heading/i.test(st)) { const lv = Math.min(8, +(tag1(num, 'ilvl') ? att(tag1(num, 'ilvl'), 'val') : 0) || 0), nid = tag1(num, 'numId') ? att(tag1(num, 'numId'), 'val') : '', f = fmt[nid]; if (nid !== ln) lists(); ln = nid; li.push([lv, f && f[lv] && f[lv] !== 'bullet', h]); continue; }
    if (/^List(Bullet|Number)/i.test(st)) { li.push([(+(/\d$/.exec(st) || [1])[0] || 1) - 1, /number/i.test(st), h]); continue; }
    lists(); const m = /^heading\s*(\d)/i.exec(st), l = m ? Math.min(6, +m[1]) : /^title$/i.test(st) ? 1 : 0;
    if (l) { b.toc.push({ t: strip(h).trim(), l, c: b.chunks.length }); b.push(`<h${l}>${h}</h${l}>`); } else b.push(/quote/i.test(st) ? `<blockquote><p>${h}</p></blockquote>` : `<p>${h}</p>`);
  } };
  step(tag1(d, 'body')); lists();
  let core = null; try { core = z.has('docProps/core.xml') && xml(await z.text('docProps/core.xml')); } catch { /* optional */ }
  return b.done('docx', core && tag1(core, 'title')?.textContent.trim() || b.toc.find(t => t.l === 1)?.t, core && tag1(core, 'creator')?.textContent.trim(), { assets: await grab(z, used) });
}

async function odt(z) {
  const d = xml(await z.text('content.xml')), b = new Build();
  const txt = n => { let s = ''; for (const c of n.childNodes) s += c.nodeType === 3 ? esc(c.data) : c.localName === 'line-break' ? '<br>' : c.localName === 's' || c.localName === 'tab' ? ' ' : c.localName === 'note' || c.localName === 'annotation' ? '' : c.localName === 'a' ? `<a href="${esc(safeUrl(att(c, 'href') || ''))}">${txt(c)}</a>` : c.nodeType === 1 ? txt(c) : ''; return s; };
  const lst = n => '<ul>' + [...n.children].map(i => '<li>' + [...i.children].map(c => c.localName === 'list' ? lst(c) : txt(c)).join(' ') + '</li>').join('') + '</ul>';
  const step = el => { for (const n of el.children) {
    const h = n.localName === 'h' || n.localName === 'p' ? txt(n) : '';
    if (n.localName === 'h') { const l = Math.min(6, +att(n, 'outline-level') || 1); b.toc.push({ t: strip(h), l, c: b.chunks.length }); b.push(`<h${l}>${h}</h${l}>`); } else if (n.localName === 'p') { if (h.trim()) b.push(`<p>${h}</p>`); } else if (n.localName === 'list') b.push(lst(n));
    else if (n.localName === 'table') b.push('<div class="scroll"><table>' + tags(n, 'table-row').map(r => '<tr>' + tags(r, 'table-cell').map(c => `<td>${txt(c)}</td>`).join('') + '</tr>').join('') + '</table></div>'); else step(n);
  } };
  step(tag1(d, 'text') || d.documentElement);
  return b.done('odt', b.toc[0]?.t);
}
async function pptx(z) {
  const b = new Build(), used = new Set(), num = s => +/(\d+)\.xml$/.exec(s)[1], slides = z.names.filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, c) => num(a) - num(c));
  for (const [i, s] of slides.entries()) {
    const d = xml(await z.text(s)), rf = s.replace('slides/', 'slides/_rels/') + '.rels', rel = {}; if (z.has(rf)) for (const r of tags(xml(await z.text(rf)), 'Relationship')) rel[att(r, 'Id')] = att(r, 'Target');
    let head = ''; const body = [];
    for (const sp of tags(d, 'sp')) { const ps = tags(sp, 'p').map(p => tags(p, 't').map(t => t.textContent).join('')).filter(t => t.trim()), ph = tag1(sp, 'ph'); if (ph && /title/i.test(att(ph, 'type') || '') && !head) head = ps.join(' '); else body.push(...ps); }
    b.chapter(); head ||= `slide ${i + 1}`; b.toc.push({ t: head, l: 1, c: b.chunks.length }); b.push(`<h2>${esc(head)}</h2>` + (body.length > 1 ? `<ul>${body.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : body.map(t => `<p>${esc(t)}</p>`).join('')));
    for (const e of tags(d, 'blip')) { const t = rel[att(e, 'embed')], p = t && join('ppt/slides/', t); if (p && z.has(p) && MIME[ext(p)]) { used.add(p); b.push(`<p><img loading="lazy" data-a="${esc(p)}" alt=""></p>`, 200); } }
  }
  return b.done('pptx', '', '', { assets: await grab(z, used) });
}
async function cbz(z) {
  const n = z.names.filter(f => MIME[ext(f)] && !/__MACOSX|\/\./.test(f)).sort((a, c) => a.localeCompare(c, undefined, { numeric: true }));
  if (!n.length) throw Error('nothing readable inside this zip.');
  return { kind: 'comic', toc: [], chunks: n.map((f, i) => ({ k: 'html', s: `<img class="full" data-a="${esc(f)}" alt="page ${i + 1}">`, n: 400, h: 24 })), assets: await grab(z, n) };
}

/* ---------- other text containers ---------- */

function fb2(src) {
  const d = xml(src), b = new Build(), assets = {};
  for (const x of tags(d, 'binary')) { try { assets[x.id || att(x, 'id')] = new Blob([Uint8Array.from(atob(x.textContent.replace(/\s/g, '')), c => c.charCodeAt(0))], { type: att(x, 'content-type') || 'image/jpeg' }); } catch { /* skip a bad picture */ } }
  const MAP = { emphasis: 'em', strong: 'strong', strikethrough: 'del', sub: 'sub', sup: 'sup', code: 'code' };
  const t = n => { let s = ''; for (const c of n.childNodes) s += c.nodeType === 3 ? esc(c.data) : c.nodeType !== 1 ? '' : c.localName === 'image' ? pic(c) : MAP[c.localName] ? `<${MAP[c.localName]}>${t(c)}</${MAP[c.localName]}>` : t(c); return s; };
  const pic = n => { const h = (att(n, 'href') || '').slice(1); return assets[h] ? `<img loading="lazy" data-a="${esc(h)}" alt="">` : ''; };
  const step = (n, l) => { for (const c of n.children) {
    if (c.localName === 'section') step(c, l + 1);
    else if (c.localName === 'title') { const s = [...c.children].map(t).filter(Boolean).join(' '), k = Math.min(6, l); if (l <= 2) b.chapter(); b.toc.push({ t: strip(s), l: k, c: b.chunks.length }); b.push(`<h${k}>${s}</h${k}>`); }
    else if (c.localName === 'p') b.push(`<p>${t(c)}</p>`); else if (c.localName === 'image') b.push(`<p>${pic(c)}</p>`); else if (c.localName === 'empty-line') continue; else if (c.localName === 'subtitle') b.push(`<h4>${t(c)}</h4>`);
    else if (c.localName === 'v') b.push(`${t(c)}<br>`); else if (/cite|epigraph/.test(c.localName)) b.push(`<blockquote>${[...c.children].map(p => `<p>${t(p)}</p>`).join('')}</blockquote>`); else step(c, l);
  } };
  for (const x of tags(d, 'body')) step(x, 1);
  const a = tag1(d, 'author'); return b.done('fb2', tag1(d, 'book-title')?.textContent, a && ['first-name', 'last-name'].map(k => tag1(a, k)?.textContent).filter(Boolean).join(' '), { assets });
}
function ipynb(src) {
  const nb = JSON.parse(src), b = new Build(), assets = {}, lang = nb.metadata?.kernelspec?.language || 'python', str = s => Array.isArray(s) ? s.join('') : s || ''; let k = 0;
  for (const c of nb.cells || []) {
    const s = str(c.source); if (!s.trim() && !c.outputs?.length) continue;
    if (c.cell_type === 'markdown') { const h = md(s); for (const m of h.matchAll(/<h([1-6])>(.*?)<\/h\1>/g)) b.toc.push({ t: strip(m[2]), l: +m[1], c: b.chunks.length }); b.push(h); continue; }
    if (s.trim()) b.push(`<pre tabindex="0"><code>${c.cell_type === 'code' ? hl(s, lang) : esc(s)}</code></pre>`);
    for (const o of c.outputs || []) {
      const t = str(o.text) || str(o.data?.['text/plain']) || (o.traceback ? `${o.ename}: ${o.evalue}` : ''), im = str(o.data?.['image/png']);
      if (im) { const id = 'o' + k++; try { assets[id] = new Blob([Uint8Array.from(atob(im.replace(/\s/g, '')), x => x.charCodeAt(0))], { type: 'image/png' }); b.push(`<p><img loading="lazy" data-a="${id}" alt="cell output"></p>`, 300); } catch { /* skip */ } } else if (t.trim()) b.push(`<pre class="out" tabindex="0"><code>${esc(t.slice(0, 20000))}</code></pre>`);
    }
  }
  return b.done('notebook', b.toc[0]?.t, '', { assets });
}
function rtf(s) {
  let out = '', skip = 0, depth = 0; const re = /\\([a-z]+)(-?\d+)? ?|\\'([0-9a-f]{2})|\\([^a-z])|([{}])|[\r\n]+|([^\\{}\r\n]+)/gi, w = new TextDecoder('windows-1252');
  for (let m, u = 0; (m = re.exec(s));) {
    if (m[5] === '{') { depth++; if (/^\{\\(\*|fonttbl|colortbl|stylesheet|info|pict|header|footer)/.test(s.slice(m.index, m.index + 14)) && !skip) skip = depth; } else if (m[5] === '}') { if (skip === depth) skip = 0; depth--; }
    else if (skip) continue; else if (m[1] === 'par' || m[1] === 'sect') out += '\n\n'; else if (m[1] === 'line') out += '\n'; else if (m[1] === 'tab') out += ' '; else if (m[1] === 'u') { out += String.fromCharCode((+m[2] + 65536) % 65536); u = 1; } else if (m[3]) { if (u) u = 0; else out += w.decode(new Uint8Array([parseInt(m[3], 16)])); } else if (m[4] && /[\\{}~]/.test(m[4])) out += m[4] === '~' ? ' ' : m[4]; else if (m[6]) { out += u && m[6][0] === '?' ? m[6].slice(1) : m[6]; u = 0; }
  }
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

/* ---------- pdf ---------- */

let pdfjs;
export async function pdfLib() {
  if (!pdfjs) { pdfjs = await import('../vendor/pdf.js'); pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.js', import.meta.url).href; }
  return pdfjs;
}
export const openPdf = async buf => (await pdfLib()).getDocument({ data: buf, isEvalSupported: false }).promise;

// the title is the biggest text on the first page. later pages can have bigger letters inside figures
function front(lines, body) {
  const one = lines.filter(l => l.pg === 1 && l.s.length < 140 && /\p{L}{2}/u.test(l.s)), top = Math.max(0, ...one.map(l => l.z)); if (top < body * 1.12) return '';
  const i = one.findIndex(l => l.z === top); let t = one[i].s; for (let k = i + 1; k < one.length && one[k].z === top && one[k - 1].y - one[k].y < top * 1.9; k++) t += ' ' + one[k].s; return t;
}
// a pdf stores words in whatever order the program that made it liked. these are two other guesses at the order
function reorder(L, w, { columns }) {
  const S = L.filter(l => l.s).sort((a, b) => Math.abs(a.y - b.y) < Math.max(a.z, b.z) * .5 ? a.x - b.x : b.y - a.y);
  if (!columns) { const out = []; for (const l of S) { const p = out[out.length - 1]; if (p && Math.abs(p.y - l.y) < Math.max(p.z, l.z) * .5) { p.s += '  ' + l.s; p.x1 = Math.max(p.x1, l.x1); } else out.push(l); } return out; }
  const out = []; let left = [], right = []; const flush = () => { out.push(...left, ...right); left = []; right = []; };
  for (const l of S) if (l.x1 < w * .54) left.push(l); else if (l.x > w * .46) right.push(l); else { flush(); out.push(l); } flush(); return out;
}
async function pdf(buf, step, o = {}) {
  step?.('waking the pdf engine');
  const blob = new Blob([buf], { type: 'application/pdf' }), p = await openPdf(new Uint8Array(buf.slice(0))), pages = [], dims = []; let chars = 0;
  for (let i = 1; i <= p.numPages; i++) {
    if (i % 5 === 1) step?.(`page ${i} of ${p.numPages}`);
    const pg = await p.getPage(i), vp = pg.getViewport({ scale: 1 }), { items } = await pg.getTextContent(), L = []; dims.push([Math.round(vp.width), Math.round(vp.height)]);
    let cur = null;
    for (const t of items) {
      if (t.str == null) continue; const [a, b, , , x, y] = t.transform, z = Math.hypot(a, b) || t.height || 1;
      if (Math.abs(b) > Math.abs(a)) continue; // sideways text such as arxiv stamps
      if (t.str.trim()) {
        const same = cur && Math.abs(y - cur.y) < Math.max(z, cur.z) * .55 && x > cur.x1 - z * 2 && x - cur.x1 < z * 2.2;
        if (!same) L.push(cur = { s: '', x, y, z, x1: x, pg: i, w: {} });
        if (cur.s && x - cur.x1 > z * .18 && !/\s$/.test(cur.s) && !/^\s/.test(t.str)) cur.s += ' ';
        cur.s += t.str; cur.x1 = x + t.width; cur.w[z.toFixed(1)] = (cur.w[z.toFixed(1)] || 0) + t.str.length; chars += t.str.length;
      } else if (cur && t.str && !/\s$/.test(cur.s)) cur.s += ' ';
    }
    for (const l of L) { l.s = l.s.trim(); l.z = +Object.entries(l.w).sort((a, b) => b[1] - a[1])[0][0]; l.edge = l.y / vp.height > .92 ? 't' : l.y / vp.height < .08 ? 'b' : ''; }
    pages.push(o.across || o.columns ? reorder(L, vp.width, o) : L); pg.cleanup();
  }
  const info = await p.getMetadata().catch(() => null), title = info?.info?.Title?.trim(), by = info?.info?.Author?.trim(); await p.destroy();
  const more = { assets: { pdf: blob }, dims };
  if (chars < p.numPages * 25) return { title, by, kind: 'pdf', chunks: [], toc: [], view: 'pages', scan: true, ...more };

  // drop running heads and page numbers
  const seen = {}, key = l => l.edge + l.s.replace(/\d+/g, '#'); for (const L of pages) for (const l of L) if (l.edge) seen[key(l)] = (seen[key(l)] || 0) + 1;
  const lines = pages.flat().filter(l => l.s && !(l.edge && (seen[key(l)] > 2 || /^[-–\s]*(\d{1,4}|[ivxlc]{1,6})[-–\s]*$/i.test(l.s))));
  const sizes = {}; for (const l of lines) sizes[l.z] = (sizes[l.z] || 0) + l.s.length;
  const body = +Object.entries(sizes).sort((a, b) => b[1] - a[1])[0][0];
  const gaps = {}; for (let i = 1; i < lines.length; i++) { const g = Math.round((lines[i - 1].y - lines[i].y) * 2) / 2; if (g > body * .8 && g < body * 2.4) gaps[g] = (gaps[g] || 0) + 1; }
  const gap = +(Object.entries(gaps).sort((a, b) => b[1] - a[1])[0] || [body * 1.2])[0];
  const rights = {}; for (const l of lines) if (Math.abs(l.z - body) < .6) { const k = l.pg + ':' + Math.round(l.x / 30); rights[k] = Math.max(rights[k] || 0, l.x1); }
  const b = new Build(), LV = [...new Set(lines.filter(l => l.z > body * 1.12 && l.s.length < 140).map(l => l.z))].sort((a, c) => c - a);
  let cur = '', prev = null, kind = '', lv = 0;
  const flush = () => { const s = cur.trim(); cur = ''; if (!s) return; if (kind === 'h' && /[\p{L}]{2}/u.test(s)) { b.toc.push({ t: s, l: lv, c: b.chunks.length }); b.push(`<h${lv}>${esc(s)}</h${lv}>`); } else b.push(kind === 'li' ? `<ul><li>${esc(s)}</li></ul>` : `<p>${esc(s)}</p>`); };
  for (const l of lines) {
    const h = l.z > body * 1.12 && l.s.length < 140, li = /^[•▪◦‣●]\s*/.exec(l.s), s = li ? l.s.slice(li[0].length) : l.s;
    const jump = prev && (l.pg !== prev.pg || l.y > prev.y + 2), full = prev && prev.x1 > (rights[prev.pg + ':' + Math.round(prev.x / 30)] || 0) - body * 3, ends = prev && /[.!?:"”')\]]$/.test(prev.s);
    const brk = !prev || !!li || h !== (kind === 'h') || (h && Math.abs(l.z - prev.z) > .5) || (h ? prev.y - l.y > l.z * 1.9 || jump : jump ? ends && !(full && /^[a-z(]/.test(s)) : prev.y - l.y > gap * 1.45 || (!full && ends) || (l.x - prev.x > body * .8 && l.x - prev.x < body * 4 && ends));
    if (brk) { flush(); kind = h ? 'h' : li ? 'li' : 'p'; if (h) lv = Math.min(4, LV.indexOf(l.z) + 1); }
    cur = !cur ? s : /\p{Ll}[-\u00ad\u2010]\s*$/u.test(cur) && /^\p{Ll}/u.test(s) ? cur.replace(/.\s*$/u, '') + s : cur + ' ' + s; prev = l;
  }
  flush();
  return b.done('pdf', title && !/^(untitled|about:|microsoft word|.*\.(docx?|tex|dvi|html?|indd|pages)$)/i.test(title) ? title : front(lines, body) || b.toc.find(t => t.l === 1)?.t, by, more);
}

/* ---------- front door ---------- */

export async function fromFile(name, buf, step, how) {
  const e = ext(name), u = new Uint8Array(buf), sig = String.fromCharCode(...u.subarray(0, 8)), base = name.replace(/\.[^.]+$/, '');
  const name_ = d => ({ ...d, title: d.title || base || 'untitled' });
  if (sig.startsWith('%PDF') || e === 'pdf') return name_(await pdf(buf, step, how).catch(x => { throw Error(x.name === 'PasswordException' ? 'this pdf needs a password. remove it first, then open it here.' : 'could not read this pdf. ' + x.message); }));
  if (sig.startsWith('PK')) {
    const z = await unzip(buf);
    if (z.has('ichor/library.json')) return { backup: true };
    if (z.has('META-INF/container.xml')) return name_(await epub(z, step)); if (z.has('word/document.xml')) return name_(await docx(z)); if (z.has('ppt/presentation.xml')) return name_(await pptx(z));
    if (z.has('xl/workbook.xml')) throw Error('excel files are not supported yet. export it as csv and open that.'); if (z.has('content.xml')) return name_(await odt(z)); return name_(await cbz(z));
  }
  if (MIME[e] && e !== 'svg') return name_({ kind: 'image', toc: [], chunks: [{ k: 'html', s: '<img class="full" data-a="i" alt="">', n: 1, h: 24 }], assets: { i: new Blob([buf], { type: MIME[e] }) } });
  if (/^BOOKMOBI/.test(String.fromCharCode(...u.subarray(60, 68)))) throw Error('kindle files are not supported. convert it to epub first (calibre does this).');
  if (sig.startsWith('\xd0\xcf\x11\xe0')) throw Error('this is the old .doc format. save it as .docx and open that.');
  let text; const bom = u[0] === 0xff && u[1] === 0xfe ? 'utf-16le' : u[0] === 0xfe && u[1] === 0xff ? 'utf-16be' : '';
  if (!bom && u.subarray(0, 4000).includes(0)) throw Error(`.${e || 'this'} is not a format ichor can read.`);
  try { text = new TextDecoder(bom || 'utf-8', { fatal: true }).decode(u); } catch { const cs = /encoding=["']([\w-]+)/.exec(sig + String.fromCharCode(...u.subarray(8, 200))); try { text = new TextDecoder(cs ? cs[1] : 'windows-1252').decode(u); } catch { text = new TextDecoder().decode(u); } }
  if (sig.startsWith('{\\rtf')) return name_({ ...fromText('', rtf(text)), kind: 'rtf' });
  if (e === 'fb2') return name_(fb2(text)); if (e === 'ipynb') return name_(ipynb(text));
  if (/^x?html?$/.test(e)) return fromHtml(text, base);
  return fromText(name, text);
}
