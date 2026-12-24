// reads a public web page for the reader. private addresses are refused at connect time,
// so nobody can use it to poke at the network it runs in.
import http from 'node:http'; import https from 'node:https'; import dns from 'node:dns'; import net from 'node:net'; import zlib from 'node:zlib';

const closed = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) closed.addSubnet(a, n, 'ipv4');
for (const [a, n] of [['::', 127], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) closed.addSubnet(a, n, 'ipv6');
export const isPrivate = ip => { const f = net.isIP(ip); return !f || /^::ffff:/i.test(ip) || closed.check(ip, f === 6 ? 'ipv6' : 'ipv4'); };
const lookup = (host, o, cb) => dns.lookup(host, { ...o, all: true }, (e, list) => {
  if (e) return cb(e); const ok = list.filter(x => !isPrivate(x.address)); if (!ok.length) return cb(Error('that address is private'));
  o.all ? cb(null, ok) : cb(null, ok[0].address, ok[0].family);
});
export const pull = (url, limit, hops = 0) => new Promise((ok, no) => {
  let u; try { u = new URL(url); } catch { return no(Error('that is not a link')); }
  const host = u.hostname.replace(/^\[|\]$/g, ''); if (!/^https?:$/.test(u.protocol) || (net.isIP(host) && isPrivate(host))) return no(Error('that address is not allowed'));
  const q = (u.protocol === 'https:' ? https : http).get(u, { lookup, timeout: 15000, headers: { 'user-agent': 'Mozilla/5.0 (compatible; ichor reader)', accept: 'text/html,application/xhtml+xml,application/pdf,*/*;q=0.8', 'accept-encoding': 'gzip, br' } }, r => {
    if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) { r.resume(); return hops > 5 ? no(Error('too many redirects')) : pull(new URL(r.headers.location, u).href, limit, hops + 1).then(ok, no); }
    if (r.statusCode >= 400) { r.resume(); return no(Error(`that site answered with ${r.statusCode}`)); }
    const enc = r.headers['content-encoding'], s = enc === 'gzip' ? r.pipe(zlib.createGunzip()) : enc === 'br' ? r.pipe(zlib.createBrotliDecompress()) : r, parts = []; let n = 0;
    s.on('data', d => { n += d.length; if (n > limit) { q.destroy(); no(Error('that page is too big')); } else parts.push(d); }).on('end', () => ok({ url: u.href, type: r.headers['content-type'] || '', body: Buffer.concat(parts) })).on('error', no);
  }); q.on('timeout', () => q.destroy(Error('that site took too long'))).on('error', no);
});

export async function answer(req, res, link, limit) {
  const end = (code, head, body) => { res.writeHead(code, { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store', ...head }); res.end(body); };
  // only the reader's own page may call this. browsers set this header and pages cannot fake it.
  const site = req.headers['sec-fetch-site']; if (site && site !== 'same-origin') return end(403, {}, 'no');
  try { const r = await pull(link || '', limit); end(200, { 'content-type': r.type || 'application/octet-stream', 'content-security-policy': 'sandbox', 'x-ichor-url': r.url }, r.body); }
  catch (e) { end(502, { 'x-ichor-error': String(e.message).replace(/[^\x20-\x7e]/g, ' ').slice(0, 200) }, ''); }
}
