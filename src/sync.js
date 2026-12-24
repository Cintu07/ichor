// one shelf on every device. everything is locked here before it leaves, and the server only ever sees noise.
//   secret      16 random bytes, shown as 28 drawings. it is the only thing worth protecting
//   address     made from the secret, so the server can find the shelf without learning the secret
//   lock        made from the secret too, and never sent anywhere
// the shelf is one small locked list plus one locked box per document. two devices writing at once is fine:
// the second one is told "someone wrote first", merges, and tries again.
import { meet, toJson, fromJson } from './merge.js';
import { pack, unpack } from './pack.js';
import { NAMES } from './doodles.js';

const PART = 4e6, BIG = 60e6, C = crypto.subtle, enc = new TextEncoder(), N = BigInt(NAMES.length);
export const SHEET = 28, CODE = 8;
const hex = u => [...u].map(x => x.toString(16).padStart(2, '0')).join('');

/* ---------- secrets as drawings ---------- */

export const toDrawings = u => { let v = BigInt('0x' + hex(u)); const out = []; for (let i = 0; i < SHEET; i++) { out.unshift(Number(v % N)); v /= N; } return out; };
export const fromDrawings = d => { let v = 0n; for (const x of d) v = v * N + BigInt(x); if (d.length !== SHEET || v >> 128n) return null; const h = v.toString(16).padStart(32, '0'); return Uint8Array.from({ length: 16 }, (_, i) => parseInt(h.slice(i * 2, i * 2 + 2), 16)); };
export const newSecret = () => crypto.getRandomValues(new Uint8Array(16));
// even picks. a plain remainder would favour the first few drawings
export const newCode = () => { const out = []; while (out.length < CODE) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 240 && out.length < CODE) out.push(b % NAMES.length); return out; };

/* ---------- locks ---------- */

async function keysOf(secret) {
  const k = await C.importKey('raw', secret, 'HKDF', false, ['deriveBits', 'deriveKey']), how = info => ({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('ichor sync 1'), info: enc.encode(info) });
  const a = new Uint8Array(await C.deriveBits(how('address'), k, 256));
  return { address: btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, ''), lock: await C.deriveKey(how('lock'), k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']) };
}
// the label is sealed in, so the server cannot hand back one box in place of another
const close = async (lock, u, name) => { const iv = crypto.getRandomValues(new Uint8Array(12)), c = await C.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(name) }, lock, u); const out = new Uint8Array(12 + c.byteLength); out.set(iv); out.set(new Uint8Array(c), 12); return out; };
const openBox = async (lock, u, name) => new Uint8Array(await C.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12), additionalData: enc.encode(name) }, lock, u.subarray(12)));
const through = async (u, s) => new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(s)).arrayBuffer());
// eight drawings are guessable by someone with the box in hand, so make each guess slow. the box lives ten minutes
async function codeKeys(code) {
  const base = await C.importKey('raw', enc.encode('ichor join ' + code.join('.')), 'PBKDF2', false, ['deriveBits']), b = new Uint8Array(await C.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('ichor join 1'), iterations: 900000 }, base, 384));
  return { id: hex(b.subarray(0, 16)), lock: await C.importKey('raw', b.subarray(16), 'AES-GCM', false, ['encrypt', 'decrypt']) };
}

/* ---------- talking to the cupboard ---------- */

async function call(q, o = {}, ask = fetch) {
  // phone connections drop. every request here is safe to send twice, except taking a joining code, which works once
  let r; const tries = q.startsWith('join=') && !o.method ? 1 : 3, limit = q.startsWith('k=d') ? 300000 : 45000;
  for (let i = 1; !r; i++) try { r = await ask('sync?' + q, { ...o, signal: AbortSignal.timeout(limit) }); r = new Response(r.status === 200 ? await r.arrayBuffer() : null, { status: r.status, headers: r.headers }); } catch { r = null; if (i >= tries) throw Object.assign(Error('the connection dropped. it will catch up by itself.'), { code: 0 }); await new Promise(ok => setTimeout(ok, 500 * i * i)); }
  if (r.ok || r.status === 404 && r.headers.get('x-ichor-error') || r.status === 412) return r;
  throw Object.assign(Error(r.headers.get('x-ichor-error') || 'sync is not available right now.'), { code: r.status });
}
export async function invite(secret, ask) {
  const code = newCode(), { id, lock } = await codeKeys(code), { address } = await keysOf(secret);
  await call('join=' + id, { method: 'PUT', body: await close(lock, secret, 'join'), headers: { 'x-shelf': address } }, ask); return code;
}
export async function accept(code, ask) {
  const { id, lock } = await codeKeys(code), r = await call('join=' + id, {}, ask); if (r.status === 404) throw Error('no device is waiting with those drawings. they work once, for ten minutes.');
  return openBox(lock, new Uint8Array(await r.arrayBuffer()), 'join');
}

/* ---------- one device ----------
   "home" is how this file touches the app: all(), get(id), has(meta), put(meta), out(id, meta), doc(id), keep(id, doc, key), stamp(), moved(id, did) */

export class Sync {
  constructor(secret, home, ask) { this.home = home; this.ask = ask; this.secret = secret; this.keys = keysOf(secret); this.busy = null; this.again = false; this.tag = ''; this.last = ''; this.big = new Set(); }
  async head(h) { return { 'x-shelf': (await this.keys).address, ...h }; }
  async state() {
    const r = await call('k=state', { headers: await this.head() }, this.ask); if (r.status === 404) { this.tag = ''; return null; }
    const { lock } = await this.keys, u = await openBox(lock, new Uint8Array(await r.arrayBuffer()), 'state'); this.tag = r.headers.get('x-tag');
    const s = JSON.parse(new TextDecoder().decode(await through(u, new DecompressionStream('gzip')))); if (s.v !== 1) throw Error('another device has a newer ichor. reload this one.');
    return s.docs.map(fromJson).filter(Boolean);
  }
  // the same facts always print the same way, so "did anything change" is one comparison
  print(list) { return JSON.stringify(list.map(m => toJson(fromJson(toJson(m)))).sort((a, b) => a.id < b.id ? -1 : 1)); }
  run(o) { if (this.busy) { this.again = true; return this.busy; } return this.busy = this.round(o).finally(() => { this.busy = null; if (this.again) { this.again = false; return this.run(); } }); }
  async round({ mustExist } = {}) {
    const { home } = this;
    for (let turn = 0; turn < 8; turn++) {
      const far = await this.state(); if (!far && mustExist) throw Error('no shelf found for those drawings. check them once more.');
      for (const t of far || []) { const { m, did } = meet(home.get(t.id), t); if (did.shelf && m.gone) await home.out(t.id, m); else if (Object.values(did).some(Boolean)) await home.put(m); if (Object.values(did).some(Boolean)) home.moved(t.id, did); }
      await this.send(); const mine = this.print(home.all());
      if (far && mine === this.print(far)) break;
      const { lock } = await this.keys, body = await close(lock, await through(enc.encode(`{"v":1,"docs":${mine}}`), new CompressionStream('gzip')), 'state');
      const r = await call('k=state', { method: 'PUT', body, headers: await this.head(this.tag ? { 'x-match': this.tag } : {}) }, this.ask);
      if (r.status !== 412) { if (!r.ok) throw Error('sync is not available right now.'); this.tag = r.headers.get('x-tag'); break; }
      await new Promise(ok => setTimeout(ok, 40 + Math.random() * 400));
    }
    await this.fetchAll();
  }
  // documents go up once. only the small list changes after that
  async send() {
    for (const m of this.home.all()) {
      if (m.gone) { if (m.body) { await this.erase(m.body); delete m.body; await this.home.put(m); } continue; }
      if ((m.body && !m.stale) || this.big.has(m.id)) continue; const doc = await this.home.doc(m.id); if (!doc) continue;
      const u = new Uint8Array(await (await pack(doc)).arrayBuffer()); if (u.length > BIG) { this.big.add(m.id); continue; }
      const key = hex(crypto.getRandomValues(new Uint8Array(12))), parts = Math.ceil(u.length / PART), { lock } = await this.keys;
      for (let i = 0; i < parts; i++) { const r = await call(`k=d/${key}/${i}`, { method: 'PUT', body: await close(lock, u.subarray(i * PART, (i + 1) * PART), `${key}/${i}/${parts}`), headers: await this.head() }, this.ask); if (!r.ok) throw Error('sync is not available right now.'); }
      const now = this.home.get(m.id), old = now?.body; if (!now || now.gone) { await this.erase({ key, parts }); continue; }
      now.body = { s: this.home.stamp(), key, parts }; now.got = key; delete now.stale; await this.home.put(now); if (old) await this.erase(old).catch(() => 0);
    }
  }
  async bring(m) {
    const { key, parts } = m.body, { lock } = await this.keys, got = [];
    for (let i = 0; i < parts; i++) { const r = await call(`k=d/${key}/${i}`, { headers: await this.head() }, this.ask); if (r.status === 404) return null; got.push(await openBox(lock, new Uint8Array(await r.arrayBuffer()), `${key}/${i}/${parts}`)); }
    const doc = await unpack(await new Blob(got).arrayBuffer()); await this.home.keep(m.id, doc, key); return doc;
  }
  async fetchAll() { for (const m of [...this.home.all()]) if (!m.gone && m.body && !await this.home.has(m)) await this.bring(m); }
  async erase(body) { await call('', { method: 'DELETE', body: JSON.stringify(Array.from({ length: body.parts }, (_, i) => `d/${body.key}/${i}`)), headers: await this.head() }, this.ask); }
  async wipe() {
    const keys = ['state']; for (const m of this.home.all()) if (m.body) for (let i = 0; i < m.body.parts; i++) keys.push(`d/${m.body.key}/${i}`);
    for (let i = 0; i < keys.length; i += 400) await call('', { method: 'DELETE', body: JSON.stringify(keys.slice(i, i + 400)), headers: await this.head() }, this.ask);
  }
}
