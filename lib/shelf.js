// the sync server. it is a dumb cupboard on purpose: it holds locked boxes and cannot open them.
// there are no accounts. a shelf's address is the hash of a long random key that only its devices hold,
// so knowing the key is the login, and the server never stores anything that could be used as one.
import { createHash, randomUUID } from 'node:crypto';

export const PART = 4.2e6, FULL = 250e6, JOIN_MS = 10 * 60e3;   // vercel caps a request at 4.5 mb
const KEY = /^[\w-]{43}$/, WHAT = /^(state|d\/\w{8,40}\/\d{1,2})$/, CODE = /^[0-9a-f]{32}$/;

/* ---------- where the boxes are kept. memory for tests and your own machine, vercel blob online ---------- */

export function memoryStore() {
  const box = new Map();
  return {
    async get(p) { return box.get(p) || null; },
    async put(p, body, { match, fresh } = {}) { const had = box.get(p); if (fresh ? had : match && had?.etag !== match) return null; const etag = randomUUID(); box.set(p, { body, etag }); return etag; },
    async del(ps) { for (const p of ps) box.delete(p); },
    async size(prefix) { let n = 0; for (const [p, x] of box) if (p.startsWith(prefix)) n += x.body.length; return n; },
    box,
  };
}
const plain = e => (e || '').replace(/^W\//, '').replace(/^"|"$/g, '');
// a store signs in with its own token, or with the short lived one vercel hands to each request
export function blobStore(token, id, ask = fetch) {
  id = /^vercel_blob_rw_([^_]+)_/.exec(token || '')?.[1] || (id || '').replace(/^store_/, ''); if (!id || !token) throw Error('sync is not set up on this server');
  const home = 'https://vercel.com/api/blob', url = p => `https://${id.toLowerCase()}.private.blob.vercel-storage.com/${p}`, auth = { authorization: `Bearer ${token}` };
  const api = async (q, init) => { const r = await ask(home + q, { ...init, headers: { ...auth, 'x-api-version': '13', 'x-vercel-blob-store-id': id, ...init.headers } }); return [r, await r.json().catch(() => ({}))]; };
  const fail = (r, j) => { const c = j?.error?.code; throw Error(c === 'store_suspended' ? 'sync is resting. this month\'s free space is used up.' : `the store answered ${r.status}${c ? ' ' + c : ''}`); };
  return {
    async get(p) { const r = await ask(url(p) + '?cache=0', { headers: auth }); if (r.status === 404) return null; if (!r.ok) fail(r, await r.json().catch(() => 0)); return { body: Buffer.from(await r.arrayBuffer()), etag: plain(r.headers.get('etag')) }; },
    async put(p, body, { match, fresh } = {}) {
      const [r, j] = await api('/?pathname=' + encodeURIComponent(p), { method: 'PUT', body, headers: { 'x-vercel-blob-access': 'private', 'x-add-random-suffix': '0', 'x-allow-overwrite': fresh ? '0' : '1', 'x-content-type': 'application/octet-stream', 'x-cache-control-max-age': '60', ...(match && { 'x-if-match': `"${match}"` }) } });
      if (r.ok) return plain(j.etag); const c = j.error?.code, m = j.error?.message || '';
      if (r.status === 412 || c === 'precondition_failed' || (fresh && (/exist/i.test(m) || r.status === 409))) return null; return fail(r, j);
    },
    async del(ps) { if (!ps.length) return; const [r, j] = await api('/delete', { method: 'POST', body: JSON.stringify({ urls: ps }), headers: { 'content-type': 'application/json' } }); if (!r.ok) fail(r, j); },
    async size(prefix) { let n = 0, cursor = ''; do { const [r, j] = await api(`?limit=1000&prefix=${encodeURIComponent(prefix)}${cursor && '&cursor=' + encodeURIComponent(cursor)}`, { method: 'GET' }); if (!r.ok) fail(r, j); for (const b of j.blobs) n += b.size; cursor = j.hasMore ? j.cursor : ''; } while (cursor); return n; },
  };
}

/* ---------- the door ---------- */

const read = req => new Promise((ok, no) => { const got = []; let n = 0; req.on('data', d => { n += d.length; if (n > PART) { no(Object.assign(Error('that part is too big'), { code: 413 })); req.destroy?.(); } else got.push(d); }).on('end', () => ok(Buffer.concat(got))).on('error', no); });
export async function shelf(req, res, store) {
  const end = (code, body = '', head = {}) => { res.writeHead(code, { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store', 'content-type': 'application/octet-stream', 'content-security-policy': 'sandbox', ...head }); res.end(body); };
  const no = (code, why) => end(code, '', { 'x-ichor-error': String(why).replace(/[^\x20-\x7e]/g, ' ').slice(0, 200) });
  const site = req.headers['sec-fetch-site']; if (site && site !== 'same-origin') return no(403, 'no');
  try {
    const q = new URL(req.url, 'http://x').searchParams, join = q.get('join'), key = req.headers['x-shelf'] || '';
    if (typeof store === 'function') store = store();
    if (join != null) {
      // a joining code works once, for ten minutes. the box behind it is locked with the code itself
      if (!CODE.test(join)) return no(400, 'that is not a code'); const p = `j/${join}`;
      if (req.method === 'GET') { const x = await store.get(p); if (!x) return no(404, 'no such code'); await store.del([p]); return x.body.length > 8 && Number(x.body.readBigUInt64BE()) > Date.now() ? end(200, x.body.subarray(8)) : no(404, 'that code is too old'); }
      if (req.method !== 'PUT' || !KEY.test(key)) return no(400, 'no'); const b = await read(req); if (b.length > 400) return no(413, 'too big');
      const t = Buffer.alloc(8); t.writeBigUInt64BE(BigInt(Date.now() + JOIN_MS)); await store.put(p, Buffer.concat([t, b])); return end(200);
    }
    if (!KEY.test(key)) return no(401, 'no key'); const what = q.get('k') || '', room = `s/${createHash('sha256').update(key).digest('hex')}/`;
    if (req.method === 'DELETE') { const list = JSON.parse(String(await read(req)) || '[]'); if (!Array.isArray(list) || list.length > 500 || !list.every(k => WHAT.test(k))) return no(400, 'no'); await store.del(list.map(k => room + k)); return end(200); }
    if (!WHAT.test(what)) return no(400, 'no');
    if (req.method === 'GET') { const x = await store.get(room + what); return x ? end(200, x.body, { 'x-tag': x.etag }) : no(404, 'nothing there'); }
    if (req.method !== 'PUT') return no(405, 'no'); const body = await read(req); if (!body.length) return no(400, 'empty');
    if (what === 'state') { const m = req.headers['x-match'] || '', tag = await store.put(room + what, body, m ? { match: m } : { fresh: true }); return tag ? end(200, '', { 'x-tag': tag }) : no(412, 'someone else wrote first'); }
    if (body.length > PART * .9 && await store.size(room) + body.length > FULL) return no(507, 'this shelf is full');
    await store.put(room + what, body); return end(200);
  } catch (e) { return no(e.code === 413 ? 413 : 502, e.message); }
}
