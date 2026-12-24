// turns documents into files and back. used for the backup you can keep, and for what sync sends.
// a backup is a plain zip: open library.html in any browser and everything is there, with no ichor needed.
import { render, esc, hasTex, plainTitle } from './engine.js';
import { unzip, scrub } from './import.js';
import { toJson, fromJson } from './merge.js';

/* ---------- writing a zip ---------- */

const CRC = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc = u => { let c = -1; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
const enc = new TextEncoder();
const squeeze = async u => new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
export class Zip {
  constructor() { this.parts = []; this.list = []; this.at = 0; this.names = new Set(); }
  free(name) { let n = name, i = 2; while (this.names.has(n.toLowerCase())) n = name.replace(/(\.\w+)?$/, ` ${i++}$1`); return n; }
  async put(name, data) {
    const blob = data instanceof Blob, u = blob ? new Uint8Array(await data.arrayBuffer()) : typeof data === 'string' ? enc.encode(data) : data;
    const packed = /^(image\/(?!svg)|application\/pdf)/.test(blob ? data.type : '') || u.length < 200 ? null : await squeeze(u), z = packed && packed.length < u.length ? packed : null, body = z || u;
    const n = enc.encode(name), h = new DataView(new ArrayBuffer(30)); if (this.at + body.length > 4.2e9 || this.list.length > 65000) throw Error('this library is too big for one file.');
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(8, z ? 8 : 0, true); h.setUint16(12, 0x5b98, true); h.setUint32(14, crc(u), true); h.setUint32(18, body.length, true); h.setUint32(22, u.length, true); h.setUint16(26, n.length, true);
    this.list.push([h, n, this.at]); this.names.add(name.toLowerCase());
    this.parts.push(h, n, z ? new Blob([z]) : blob ? data : new Blob([u])); this.at += 30 + n.length + body.length;
  }
  done() {
    const start = this.at; let size = 0;
    for (const [h, n, at] of this.list) { const c = new Uint8Array(46), v = new DataView(c.buffer); v.setUint32(0, 0x02014b50, true); v.setUint16(4, 20, true); c.set(new Uint8Array(h.buffer, 4, 26), 6); v.setUint32(42, at, true); this.parts.push(c, n); size += 46 + n.length; }
    const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, this.list.length, true); e.setUint16(10, this.list.length, true); e.setUint32(12, size, true); e.setUint32(16, start, true);
    return new Blob([...this.parts, e], { type: 'application/zip' });
  }
}

/* ---------- one document ---------- */

async function putDoc(z, dir, doc, where = {}) {
  const { assets, ...plain } = doc, map = {}; let i = 0;
  for (const [k, b] of Object.entries(assets || {})) { let path = where[k]; if (!path) { path = `${dir}/${i++}`; await z.put(path, b); } map[k] = [path, b.type]; }
  await z.put(`${dir}/doc.json`, JSON.stringify({ ...plain, ...(assets && { assets: map }) }));
}
async function getDoc(z, dir) {
  const o = JSON.parse(await z.text(`${dir}/doc.json`)); if (!o || !Array.isArray(o.chunks)) throw Error('a document in this backup is damaged.');
  const doc = { title: String(o.title || ''), by: String(o.by || ''), kind: String(o.kind || 'text'), toc: [], chunks: o.chunks.map(c => ({ ...c, s: c.k === 'html' ? scrub(String(c.s)) : String(c.s), n: +c.n || 0, ...(c.lang && { lang: String(c.lang) }), ...(Array.isArray(c.r) && { r: [+c.r[0] || 1, +c.r[1] || 1] }) })) };
  if (Array.isArray(o.toc)) doc.toc = o.toc.map(t => ({ t: String(t.t), l: +t.l || 1, c: +t.c || 0 }));
  for (const k of ['anchors', 'refs']) if (o[k]) doc[k] = Object.assign(Object.create(null), o[k]);
  if (Array.isArray(o.dims)) doc.dims = o.dims.map(d => [+d[0] || 1, +d[1] || 1]);
  if (o.wide) doc.wide = o.wide; if (o.scan) doc.scan = true; if (o.view === 'pages') doc.view = 'pages'; for (const k of ['from', 'next', 'prev']) if (/^https?:\/\//.test(o[k])) doc[k] = String(o[k]); if (o.strip) doc.strip = true;
  if (o.assets) { doc.assets = {}; for (const [k, [path, type]] of Object.entries(o.assets)) { const b = await z.bytes(path); if (b) doc.assets[k] = new Blob([b.slice()], { type: String(type) }); } }
  return doc;
}
export async function pack(doc) { const z = new Zip(); await putDoc(z, 'd', doc); return z.done(); }
export async function unpack(buf) { return getDoc(await unzip(buf), 'd'); }

/* ---------- the whole shelf ---------- */

const LOOK = `body{margin:0 auto;padding:40px 22px 90px;max-width:34em;background:#e2e0e4;color:#1b1740;font:18px/1.62 Charter,Georgia,serif;overflow-wrap:anywhere}a{color:#1f12b8}h1,h2,h3{line-height:1.2}img{max-width:100%;height:auto}pre{overflow-x:auto;font-size:14px;line-height:1.5}table{border-collapse:collapse}td,th{border:1px solid #1f12b84d;padding:4px 8px;text-align:start}li{margin:.4em 0}.tex.d{display:block;overflow-x:auto}`;
const sheet = (title, body) => `<!DOCTYPE html>\n<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${LOOK}</style>\n${body}\n</html>\n`;
const tidy = s => s.replace(/[\\/:*?"<>|#%&{}$!'@+`=\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '') || 'untitled';
export async function backup(metas, load, step) {
  const z = new Zip(), rows = [], quotes = [], kept = []; let k = 0;
  const withMath = async h => { if (!h.includes('class="tex') && !hasTex(h)) return h; const m = await import('./math.js'); await m.load(); const d = document.implementation.createHTMLDocument(''); d.body.innerHTML = h; m.dress(d.body); return d.body.innerHTML; };
  for (const m of metas) {
    step?.(`packing ${++k} of ${metas.length}`); const doc = await load(m.id); if (!doc) continue; kept.push(toJson({ ...m, body: undefined }));
    const name = tidy(plainTitle(m.title)), dir = `ichor/${m.id}`, where = {}, links = [];
    if (doc.assets?.pdf) { where.pdf = z.free(`books/${name}.pdf`); await z.put(where.pdf, doc.assets.pdf); links.push([where.pdf, 'original pdf']); }
    let i = 0; for (const [a, b] of Object.entries(doc.assets || {})) if (!where[a]) { where[a] = `${dir}/${i++}`; await z.put(where[a], b); }
    if (doc.chunks.length) {
      const file = z.free(`books/${name}.html`); let html = ''; for (const c of doc.chunks) html += (c.k === 'code' || doc.wide ? render(c, doc.refs) : await withMath(render(c, doc.refs))) + '\n';
      html = html.replace(/ data-a="([^"]*)"/g, (_, a) => { const p = where[a.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')]; return p ? ` src="../${p}"` : ''; }).replace(/ data-i="/g, ' id="').replace(/ href="#" data-go="/g, ' href="#');
      await z.put(file, sheet(plainTitle(m.title), (/^\s*<h1/.test(html) ? '' : `<h1>${esc(plainTitle(m.title))}</h1>\n`) + html)); links.unshift([file, 'read']);
    }
    await putDoc(z, dir, doc, where);
    rows.push(`<li>${esc(plainTitle(m.title))}${m.by ? `, ${esc(m.by)}` : ''}<br>${links.map(([f, t]) => `<a href="${esc(f.split('/').map(encodeURIComponent).join('/'))}">${t}</a>`).join(' &nbsp; ')}</li>`);
    const K = (m.k || []).filter(x => !x.off); if (K.length) quotes.push(`# ${plainTitle(m.title)}\n\n${K.map(x => '> ' + x.t.replace(/\n/g, '\n> ')).join('\n\n')}\n`);
  }
  if (quotes.length) await z.put('kept lines.md', quotes.join('\n'));
  await z.put('library.html', sheet('my library', `<h1>my library</h1><p>everything from ichor. unzip this first, then open any of these in a browser. to put it all back, give the zip to ichor.</p>${quotes.length ? '<p><a href="kept%20lines.md">lines i kept</a></p>' : ''}<ul>${rows.join('')}</ul>`));
  await z.put('ichor/library.json', JSON.stringify({ ichor: 1, docs: kept })); return z.done();
}
// hands back one document at a time, so a big library never has to sit in memory twice
export async function* unbackup(buf) {
  const z = await unzip(buf), list = JSON.parse(await z.text('ichor/library.json')); if (list?.ichor !== 1 || !Array.isArray(list.docs)) throw Error('this backup is from a newer ichor.');
  for (const o of list.docs) { const m = fromJson(o); if (m && !m.gone && z.has(`ichor/${m.id}/doc.json`)) yield { meta: m, doc: await getDoc(z, `ichor/${m.id}`) }; }
}
