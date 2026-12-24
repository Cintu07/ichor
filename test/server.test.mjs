import test from 'node:test'; import assert from 'node:assert/strict'; import http from 'node:http'; import { server } from '../server.mjs'; import { isPrivate } from '../lib/pull.js'; import handler from '../api/fetch.js';
const ask = (path, headers = {}) => new Promise(ok => http.get({ port: server.address().port, host: '127.0.0.1', path, headers }, r => { let b = ''; r.on('data', d => b += d).on('end', () => ok({ code: r.statusCode, h: r.headers, b })); }));
test('server', async t => {
  await new Promise(ok => server.listen(0, '127.0.0.1', ok)); t.after(() => server.close());
  assert.equal((await ask('/')).code, 200);
  for (const p of ['/server.mjs', '/package.json', '/../package.json', '/%2e%2e/etc/passwd', '/src/../server.mjs', '/test/engine.test.mjs']) assert.equal((await ask(p)).code, 404, p);
  for (const u of ['http://127.0.0.1:22/', 'http://localhost/', 'http://[::1]/', 'http://169.254.169.254/', 'http://10.0.0.1/', 'http://[::ffff:127.0.0.1]/', 'http://2130706433/', 'file:///etc/passwd', 'nope']) { const r = await ask('/fetch?url=' + encodeURIComponent(u)); assert.equal(r.code, 502, u); assert.ok(r.h['x-ichor-error']); }
  assert.equal((await ask('/fetch?url=http://example.com', { 'sec-fetch-site': 'cross-site' })).code, 403);
  assert.equal((await ask('/fetch?url=http://example.com', { host: 'evil.test' })).code, 403);
  assert.equal(isPrivate('8.8.8.8'), false); assert.equal(isPrivate('192.168.1.4'), true); assert.equal(isPrivate('::ffff:10.0.0.1'), true);
});
test('vercel function', async t => {
  const s = http.createServer(handler); await new Promise(ok => s.listen(0, '127.0.0.1', ok)); t.after(() => s.close());
  const go = (q, headers = {}) => new Promise(ok => http.get({ port: s.address().port, host: '127.0.0.1', path: '/api/fetch' + q, headers }, r => { r.resume(); ok(r); }));
  const r = await go('?url=' + encodeURIComponent('http://169.254.169.254/latest')); assert.equal(r.statusCode, 502); assert.match(r.headers['x-ichor-error'], /not allowed/);
  assert.equal((await go('?url=http://example.com', { 'sec-fetch-site': 'cross-site' })).statusCode, 403);
  assert.equal((await go('')).statusCode, 502);
});
