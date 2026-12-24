// how two copies of a shelf become one. no dom, no network, so it can be tested hard.
// three facts are kept apart, and that is the whole trick:
//   what you have read   only ever adds up, on every device
//   where you are now    the latest one wins, and looking at an endnote does not count
//   what is on the shelf the latest choice wins, kept lines and removals included
// "latest" is a counter plus a device name, never a wall clock, because phone clocks lie.

export const CELLS = 1024;                                   // a document is 1024 little cells, inked one by one
export const newInk = () => new Uint8Array(CELLS / 8);
export function mark(ink, a, b) {
  const from = Math.max(0, Math.floor(a * CELLS)), to = Math.min(CELLS, Math.ceil(b * CELLS)); let grew = false;
  for (let i = from; i < to; i++) { const bit = 1 << (i & 7); if (!(ink[i >> 3] & bit)) { ink[i >> 3] |= bit; grew = true; } }
  return grew;
}
export function share(ink) { let n = 0; for (let v of ink) while (v) { v &= v - 1; n++; } return n / CELLS; }
export const newer = (a, b) => !!a && (!b || a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]));

// older saves only knew one number. treat everything before it as read
export function upgrade(m) {
  if (m.ink) return false; m.ink = newInk(); m.x = m.p || 0; if (m.p) mark(m.ink, 0, m.p); return true;
}

const PLACE = ['c', 'f', 'x', 'view'];
const copy = (to, from, keys) => { for (const k of keys) if (from[k] === undefined) delete to[k]; else to[k] = from[k]; };
// changes "a" so it also knows everything "b" knows. says what moved.
export function merge(a, b) {
  const did = { ink: false, place: false, lines: false, shelf: false, body: false };
  if (newer(b.sh, a.sh)) { a.sh = b.sh; did.shelf = !!a.gone !== !!b.gone; if (b.gone) a.gone = 1; else delete a.gone; }
  if (b.ink) { a.ink ||= newInk(); for (let i = 0; i < a.ink.length; i++) if (b.ink[i] & ~a.ink[i]) { a.ink[i] |= b.ink[i]; did.ink = true; } }
  if (newer(b.ps, a.ps)) { copy(a, b, PLACE); a.ps = b.ps; did.place = true; }
  if (b.body && newer(b.body.s, a.body?.s)) { a.body = b.body; copy(a, b, ['title', 'by', 'kind', 'n', 'w']); did.body = true; }
  for (const k of b.k || []) {
    const mine = (a.k ||= []).find(x => x.t === k.t);
    if (!mine) { a.k.push({ ...k }); did.lines = true; } else if (newer(k.s, mine.s)) { Object.assign(mine, k); if (!k.off) delete mine.off; did.lines = true; }
  }
  if (did.lines) a.k.sort((x, y) => x.c - y.c || (x.t < y.t ? -1 : x.t > y.t ? 1 : 0));
  if ((b.at || 0) > (a.at || 0)) a.at = b.at;
  a.p = inked(a); return did;
}
// a cover, an index and a few blank pages are nobody's reading, so nearly all of it counts as all of it
export const inked = m => { const s = m.ink ? share(m.ink) : m.p || 0; return s >= .97 ? 1 : s; };
export const top = metas => { let n = 0; for (const m of metas) for (const s of [m.ps, m.sh, m.body?.s, ...(m.k || []).map(k => k.s)]) if (s && s[0] > n) n = s[0]; return n; };

/* ---------- to and from plain json ---------- */

const b64 = u => btoa(String.fromCharCode(...u)), un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const FIELDS = ['id', 'title', 'by', 'kind', 'n', 'w', 'd', 'at', 'c', 'f', 'x', 'view', 'ps', 'sh', 'gone', 'k', 'body', 'url'];
export function toJson(m) {
  if (m.gone) return { id: m.id, gone: 1, sh: m.sh, ...(m.body && { body: m.body }) };
  const o = {}; for (const k of FIELDS) if (m[k] !== undefined) o[k] = m[k]; if (m.ink) o.ink = b64(m.ink); return o;
}
// a backup or a synced shelf comes from outside, so take only what is understood and check its shape
const stamp = s => Array.isArray(s) && Number.isSafeInteger(s[0]) && s[0] >= 0 && typeof s[1] === 'string' ? [s[0], s[1].slice(0, 16)] : undefined;
const num = (v, lo = 0, hi = Infinity) => typeof v === 'number' && v >= lo && v <= hi ? v : lo, str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
export function fromJson(o) {
  if (!o || typeof o.id !== 'string' || !/^\w{2,40}$/.test(o.id)) return null;
  const body = o.body && stamp(o.body.s) && /^\w{8,40}$/.test(o.body.key) && Number.isInteger(o.body.parts) && o.body.parts > 0 && o.body.parts < 100 ? { s: stamp(o.body.s), key: o.body.key, parts: o.body.parts } : undefined;
  if (o.gone) return { id: o.id, gone: 1, sh: stamp(o.sh) || [0, ''], ...(body && { body }) };
  const m = { id: o.id, title: str(o.title, 200) || 'untitled', by: str(o.by, 200), kind: str(o.kind, 20) || 'text', n: num(o.n), at: num(o.at), c: num(o.c) | 0, f: num(o.f, 0, 1), x: num(o.x, 0, 1), d: num(o.d) | 0 };
  if (o.w) m.w = str(o.w, 40); if (o.view === 'text' || o.view === 'pages') m.view = o.view; if (typeof o.url === 'string' && /^https?:\/\//.test(o.url)) m.url = o.url.slice(0, 2000); if (body) m.body = body;
  for (const k of ['ps', 'sh']) if (stamp(o[k])) m[k] = stamp(o[k]);
  if (Array.isArray(o.k)) m.k = o.k.filter(k => k && typeof k.t === 'string').slice(0, 5000).map(k => ({ c: num(k.c) | 0, t: k.t.slice(0, 1200), ...(stamp(k.s) && { s: stamp(k.s) }), ...(k.off && { off: 1 }) }));
  try { const u = un64(o.ink); m.ink = u.length === CELLS / 8 ? u : newInk(); } catch { m.ink = newInk(); }
  m.p = inked(m); return m;
}

// one document as two devices know it. either side may have it, never had it, or have taken it off the shelf
export function meet(mine, theirs) {
  if (!mine) return { m: theirs, did: { shelf: true, fresh: true } };
  if (theirs.gone && mine.gone) { if (newer(theirs.sh, mine.sh)) mine.sh = theirs.sh; return { m: mine, did: {} }; }
  if (theirs.gone) return newer(theirs.sh, mine.sh) ? { m: { id: mine.id, gone: 1, sh: theirs.sh }, did: { shelf: true } } : { m: mine, did: {} };
  if (mine.gone) return newer(theirs.sh, mine.sh) ? { m: theirs, did: { shelf: true, fresh: true } } : { m: mine, did: {} };
  return { m: mine, did: merge(mine, theirs) };
}
