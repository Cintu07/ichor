import test from 'node:test'; import assert from 'node:assert/strict'; import http from 'node:http';
import { meet, merge, mark, newInk, share, newer, toJson, fromJson, top, upgrade } from '../src/merge.js';
import { shelf, memoryStore, blobStore, PART } from '../lib/shelf.js';
import { NAMES } from '../src/doodles.js';

// what the cleaner needs from a browser is tested in a browser. here it only has to exist
let seed = 7; const R = n => { seed = (seed * 48271) % 2147483647; return seed % n; };
const flat = d => JSON.stringify([...d.docs.values()].map(m => toJson(fromJson(toJson(m)))).sort((a, b) => a.id < b.id ? -1 : 1).map(({ at, ...m }) => m));

class Dev {
  constructor(id) { this.id = id; this.docs = new Map(); }
  stamp() { return [top(this.docs.values()) + 1, this.id]; }
  take(t) { t = fromJson(JSON.parse(JSON.stringify(t))); const { m } = meet(this.docs.get(t.id), t); this.docs.set(t.id, m); }
}
const fresh = id => ({ id, title: 'a ' + id, by: '', kind: 'note', n: 9000, at: 1, c: 0, f: 0, x: 0, d: 1, ink: newInk(), p: 0, sh: [0, ''] });

test('devices that edit offline always end up equal', () => {
  for (let round = 0; round < 150; round++) {
    const D = Array.from({ length: 2 + R(5) }, (_, i) => new Dev('d' + i)); for (const d of D) for (let i = 0; i < 3; i++) d.docs.set('doc' + i, fresh('doc' + i));
    for (let k = 0; k < 120; k++) {
      const d = D[R(D.length)], m = d.docs.get('doc' + R(3)), act = R(6);
      if (act === 5) { const o = D[R(D.length)]; for (const x of o.docs.values()) d.take(toJson(x)); continue; }
      if (m.gone) { if (act === 4) { d.docs.set(m.id, { ...fresh(m.id), sh: d.stamp() }); } continue; }
      if (act < 2) { const a = R(900) / 1000; mark(m.ink, a, a + .03); Object.assign(m, { c: R(50), f: .5, x: a, ps: d.stamp() }); }
      else if (act === 2) { m.k ||= []; const t = 'line ' + R(6), had = m.k.find(x => x.t === t), s = d.stamp(); if (had) { had.s = s; if (R(2)) had.off = 1; else delete had.off; } else m.k.push({ c: +t.slice(5), t, s }); m.k.sort((x, y) => x.c - y.c || (x.t < y.t ? -1 : 1)); }
      else if (act === 3 && !R(6)) d.docs.set(m.id, { id: m.id, gone: 1, sh: d.stamp() });
    }
    for (let i = 0; i < 2; i++) for (const a of D) for (const b of D) for (const x of b.docs.values()) a.take(toJson(x));
    // ink on a removed and re-added document can differ by design, the winner's copy is what counts
    for (const d of D) assert.equal(flat(d), flat(D[0]), 'round ' + round);
  }
});
test('the endnotes problem', () => {
  // laptop reads a third of the book, phone (offline) opens an endnote near the end and closes it
  const a = fresh('book'), b = fromJson(toJson(a)); mark(a.ink, 0, .33); Object.assign(a, { c: 33, x: .33, ps: [5, 'laptop'] }); mark(b.ink, .97, .975);
  merge(a, b); assert.equal(a.c, 33); assert.ok(a.p > .32 && a.p < .35); assert.equal(share(b.ink) < .01, true);
});
test('old saves keep their progress', () => { const m = { id: 'x1', p: .5, c: 4, f: 0 }; assert.ok(upgrade(m)); assert.ok(Math.abs(share(m.ink) - .5) < .002); assert.equal(m.x, .5); assert.equal(upgrade(m), false); });
test('json from outside is checked', () => {
  assert.equal(fromJson({ id: '../x' }), null); assert.equal(fromJson(null), null);
  const m = fromJson({ id: 'ok1', title: 5, n: 'x', c: -4, f: 99, view: '<b>', ink: '***', ps: ['a', 1], k: [{ t: 'yes', c: 1 }, { t: 5 }, null], body: { s: [1, 'a'], key: '../../etc', parts: 2 } });
  assert.equal(m.title, 'untitled'); assert.equal(m.c, 0); assert.equal(m.f, 0); assert.equal(m.view, undefined); assert.equal(m.ps, undefined); assert.equal(m.body, undefined); assert.equal(m.k.length, 1); assert.equal(m.ink.length, 128);
  assert.ok(newer([2, 'a'], [1, 'z'])); assert.ok(newer([1, 'b'], [1, 'a'])); assert.ok(!newer([1, 'a'], [1, 'a']));
});

const serve = async (t, store) => { const s = http.createServer((q, r) => shelf(q, r, store)); await new Promise(ok => s.listen(0, '127.0.0.1', ok)); t.after(() => s.close()); return (path, o) => fetch(`http://127.0.0.1:${s.address().port}/${path}`, o); };
const K = 'a'.repeat(43), K2 = 'b'.repeat(43);
test('the server keeps shelves apart and says no', async t => {
  const store = memoryStore(), ask = await serve(t, store), put = (k, body, h) => ask('sync?k=' + k, { method: 'PUT', body, headers: { 'x-shelf': K, ...h } });
  assert.equal((await ask('sync?k=state')).status, 401); assert.equal((await ask('sync?k=state', { headers: { 'x-shelf': 'short' } })).status, 401);
  assert.equal((await ask('sync?k=state', { headers: { 'x-shelf': K, 'sec-fetch-site': 'cross-site' } })).status, 403);
  const r = await put('state', 'one'); assert.equal(r.status, 200); const tag = r.headers.get('x-tag');
  assert.equal((await put('state', 'two')).status, 412); assert.equal((await put('state', 'two', { 'x-match': 'wrong' })).status, 412); assert.equal((await put('state', 'two', { 'x-match': tag })).status, 200);
  assert.equal((await ask('sync?k=state', { headers: { 'x-shelf': K2 } })).status, 404);
  for (const bad of ['../state', 'd/../../x/0', 'd/abc/0', 'j/x', '']) assert.equal((await put(bad, 'x')).status, 400, bad);
  assert.equal((await ask('sync', { method: 'DELETE', body: '["../../s"]', headers: { 'x-shelf': K } })).status, 400);
  assert.ok(![...store.box.keys()].some(p => p.includes(K)), 'the key itself must never be written down');
  assert.ok([413, 0].includes(await put('d/abcdefgh/0', new Uint8Array(PART + 10)).then(x => x.status, () => 0)));
});
test('a joining code works once and grows old', async t => {
  const store = memoryStore(), ask = await serve(t, store), id = 'c'.repeat(32);
  assert.equal((await ask('sync?join=' + id, { method: 'PUT', body: 'box', headers: { 'x-shelf': K } })).status, 200);
  const r = await ask('sync?join=' + id); assert.equal(await r.text(), 'box'); assert.equal((await ask('sync?join=' + id)).status, 404);
  await ask('sync?join=' + id, { method: 'PUT', body: 'box', headers: { 'x-shelf': K } }); store.box.get('j/' + id).body.writeBigUInt64BE(1n); assert.equal((await ask('sync?join=' + id)).status, 404);
  assert.equal((await ask('sync?join=zz')).status, 400); assert.equal((await ask('sync?join=' + id, { method: 'PUT', body: 'x'.repeat(500), headers: { 'x-shelf': K } })).status, 413);
});
test('vercel blob requests look right', async () => {
  const seen = [], back = [[200, { etag: '"t1"' }], [412, { error: { code: 'precondition_failed' } }], [400, { error: { code: 'bad_request', message: 'This blob already exists' } }], [403, { error: { code: 'store_suspended' } }]];
  const s = blobStore('vercel_blob_rw_AbC_secret', '', async (u, o) => { seen.push([u, o]); const [status, j] = back.shift(); return new Response(JSON.stringify(j), { status }); });
  assert.equal(await s.put('s/x/state', Buffer.from('a'), { match: 'e' }), 't1'); assert.equal(seen[0][1].headers['x-if-match'], '"e"'); assert.equal(seen[0][1].headers['x-vercel-blob-access'], 'private');
  assert.equal(await s.put('s/x/state', Buffer.from('a'), { match: 'e' }), null); assert.equal(await s.put('s/x/state', Buffer.from('a'), { fresh: true }), null); await assert.rejects(s.put('p', Buffer.from('a')), /free space/);
  assert.throws(() => blobStore(), /not set up/);
});

/* the real client. import.js wants a DOMParser only when it cleans html, and these documents have none */
const { Sync, toDrawings, fromDrawings, newSecret, newCode, invite, accept, SHEET, CODE } = await import('../src/sync.js');
const { fromText } = await import('../src/engine.js');
class Home {
  constructor(id) { this.id = id; this.m = new Map(); this.d = new Map(); this.news = []; }
  add(id, text) { this.d.set(id, fromText('a.md', text)); this.m.set(id, { ...fresh(id), title: id }); return this.m.get(id); }
  all() { return [...this.m.values()]; } get(id) { return this.m.get(id); } has(m) { return m.stale || m.got === m.body.key; } async put(m) { this.m.set(m.id, m); } async out(id, m) { this.m.set(id, m); this.d.delete(id); }
  async doc(id) { return this.d.get(id); } async keep(id, d, key) { this.d.set(id, d); this.m.get(id).got = key; } stamp() { return [top(this.all()) + 1, this.id]; } moved(id, did) { this.news.push([id, did]); }
}
test('two devices, for real, locked', async t => {
  const store = memoryStore(), ask = await serve(t, store), secret = newSecret(), A = new Home('A'), B = new Home('B'), a = new Sync(secret, A, ask);
  A.add('one', '# one\n\nthe secret sentence'); const big = Array.from({ length: 900000 }, () => Math.random().toString(36).slice(2)).join(' '); A.add('two', big); await a.run();
  assert.ok([...store.box.keys()].filter(k => k.includes('/d/')).length >= 3, 'the big one should be in parts'); assert.ok(![...store.box.values()].some(x => x.body.includes('secret sentence')));
  const code = await invite(secret, ask); assert.equal(code.length, CODE); await assert.rejects(accept(code.map(x => (x + 1) % 24), ask), /no device/); const got = await accept(code, ask); assert.deepEqual(got, secret); await assert.rejects(accept(code, ask));
  const b = new Sync(got, B, ask); await b.run({ mustExist: true }); assert.match(B.d.get('one').chunks.map(c => c.s).join(''), /secret sentence/); assert.equal(B.d.get('two').chunks.map(c => c.s).join('').length, A.d.get('two').chunks.map(c => c.s).join('').length);
  // both change things while apart, then write at the same moment
  mark(A.get('one').ink, 0, .2); mark(B.get('one').ink, .5, .6); Object.assign(B.get('one'), { c: 0, x: .6, ps: B.stamp() }); B.add('three', 'from b'); await A.out('two', { id: 'two', gone: 1, sh: A.stamp(), body: A.get('two').body });
  await Promise.all([a.run(), b.run()]); await a.run(); await b.run(); await a.run();
  assert.equal(flat({ docs: A.m }), flat({ docs: B.m })); assert.ok(Math.abs(share(A.get('one').ink) - .3) < .005); assert.ok(A.d.has('three')); assert.ok(!B.d.has('two')); assert.ok(B.get('two').gone);
  const boxes = [...store.box.keys()].filter(k => k.includes('/d/')).length; assert.equal(boxes, 2, 'boxes of removed documents are thrown away');
  // nothing changed, nothing written
  const tag = [...store.box].find(([k]) => k.endsWith('/state'))[1].etag; await a.run(); await b.run(); assert.equal([...store.box].find(([k]) => k.endsWith('/state'))[1].etag, tag);
  // a repaired document replaces the old one everywhere
  A.d.set('one', fromText('a.md', '# one\n\nrepaired')); A.get('one').stale = 1; await a.run(); await b.run(); assert.match(B.d.get('one').chunks[0].s, /repaired/);
  await assert.rejects(new Sync(newSecret(), new Home('C'), ask).run({ mustExist: true }), /no shelf/);
  await a.wipe(); assert.equal(store.box.size, 0);
});
test('a bad connection only makes it slower', async t => {
  const store = memoryStore(), real = await serve(t, store); let n = 0; const ask = (u, o) => { n++; if (n % 3 === 1) return Promise.reject(new TypeError('Failed to fetch')); if (n % 3 === 2 && o.method === 'PUT') return real(u, o).then(() => { throw new TypeError('lost the answer'); }); return real(u, o); };
  const s = newSecret(), A = new Home('A'), B = new Home('B'); A.add('one', 'hello'); A.add('two', 'there'); await new Sync(s, A, ask).run(); await new Sync(s, B, ask).run({ mustExist: true }); assert.equal(flat({ docs: A.m }), flat({ docs: B.m })); assert.equal(B.d.size, 2);
  await assert.rejects(new Sync(s, A, () => Promise.reject(new TypeError('x'))).run(), /connection dropped/);
});
test('a server that lies is caught', async t => {
  const store = memoryStore(), ask = await serve(t, store), s = newSecret(), A = new Home('A'); A.add('one', 'x'); A.add('two', 'y'); await new Sync(s, A, ask).run();
  const d = [...store.box.keys()].filter(k => k.includes('/d/')); const [p, q] = d.map(k => store.box.get(k)); store.box.set(d[0], q); store.box.set(d[1], p); await assert.rejects(new Sync(s, new Home('B'), ask).run());
});
test('secrets as drawings', () => {
  for (let i = 0; i < 500; i++) { const s = newSecret(), d = toDrawings(s); assert.equal(d.length, SHEET); assert.ok(d.every(x => x >= 0 && x < NAMES.length)); assert.deepEqual(fromDrawings(d), s); }
  assert.deepEqual(fromDrawings(toDrawings(new Uint8Array(16))), new Uint8Array(16)); assert.equal(fromDrawings(Array(28).fill(23)), null); assert.equal(fromDrawings([1, 2]), null);
  const n = Array(24).fill(0); for (let i = 0; i < 6000; i++) for (const x of newCode()) n[x]++; assert.ok(Math.min(...n) > 1800 && Math.max(...n) < 2200);
});
