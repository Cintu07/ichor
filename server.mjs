// static files plus one endpoint, /fetch?url=, because a browser may not read other sites by itself.
// this file is for running it yourself. on vercel, vercel.json and api/fetch.js do the same job.
import http from 'node:http'; import zlib from 'node:zlib'; import { answer } from './lib/pull.js'; import { shelf, memoryStore } from './lib/shelf.js';
import { readFile } from 'node:fs/promises'; import { join, extname, normalize, sep } from 'node:path'; import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url)), PORT = +process.env.PORT || 4100, HOST = process.env.HOST || '127.0.0.1', LIMIT = 60e6;
const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.zip': 'application/zip', '.wasm': 'application/wasm', '.woff2': 'font/woff2' };
const PUBLIC = /^(index\.html|manifest\.json|sw\.js|extension\.zip|src\/[\w.-]+|vendor\/[\w.-]+|icons\/[\w.-]+|fonts\/[\w.-]+|engine\/blood\/ichor\.wasm)$/;
const CSP = "default-src 'self'; img-src * data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self' blob: data:; font-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

// sync on your own machine keeps its boxes in memory, so it forgets them when this stops
const packed = new Map(), cupboard = memoryStore();
export const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), end = (code, head, body) => { res.writeHead(code, { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', ...head }); res.end(body); };
  if (u.pathname === '/fetch') {
    if (HOST === '127.0.0.1' && !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host || '')) return end(403, {}, 'no');
    return answer(req, res, u.searchParams.get('url'), LIMIT);
  }
  if (u.pathname === '/sync') return shelf(req, res, cupboard);
  const p = normalize(decodeURIComponent(u.pathname)).split(sep).join('/').replace(/^\/+/, '') || 'index.html';
  if (!PUBLIC.test(p)) return end(404, {}, 'not here');
  try {
    const type = TYPE[extname(p)] || 'application/octet-stream', raw = await readFile(join(ROOT, p)), zip = /gzip/.test(req.headers['accept-encoding'] || '') && !/png|woff/.test(type);
    let body = raw; if (zip) { const k = p + raw.length + raw.subarray(0, 64).toString('latin1'); body = packed.get(k) || zlib.gzipSync(raw, { level: 9 }); if (/vendor/.test(p)) packed.set(k, body); }
    end(200, { 'content-type': type, 'cache-control': 'no-cache', 'server-timing': 'ichor-links', 'content-security-policy': CSP, ...(zip && { 'content-encoding': 'gzip', vary: 'accept-encoding' }) }, body);
  } catch { end(404, {}, 'not here'); }
});
if (process.argv[1] === fileURLToPath(import.meta.url)) server.listen(PORT, HOST, () => console.log(`ichor on http://localhost:${PORT}`));
