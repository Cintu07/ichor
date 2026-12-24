// offline copy of the app. serve from cache at once, refresh the cache behind it.
const V = 'ichor-7', CORE = ['./', 'index.html', 'src/app.js', 'src/engine.js', 'src/import.js', 'src/samples.js', 'src/doodles.js', 'src/look.js', 'src/merge.js', 'src/say.js', 'src/pack.js', 'src/sync.js', 'src/library.js', 'src/math.js', 'fonts/hand.woff2', 'fonts/mono.woff2', 'fonts/read-400-normal.woff2', 'fonts/read-400-italic.woff2', 'fonts/read-600-normal.woff2', 'manifest.json', 'icons/icon.svg', 'icons/192.png'];
addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' })))).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil((async () => {
  const old = (await caches.keys()).filter(x => x.startsWith('ichor-') && x !== V && x !== 'ichor-shared'); for (const x of old) await caches.delete(x);
  await clients.claim();
  // the first release could not refresh itself, so its open pages are reloaded once from here
  if (old.includes('ichor-1')) for (const c of await clients.matchAll({ type: 'window' })) c.navigate(c.url).catch(() => 0);
})()));
addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (u.origin !== location.origin) return;
  if (e.request.method === 'POST' && u.pathname.endsWith('/share')) return e.respondWith(share(e.request));
  if (e.request.method !== 'GET' || /\/(fetch|sync|extension\.zip)$/.test(u.pathname)) return;
  e.respondWith((async () => {
    const c = await caches.open(V), hit = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then(r => { if (r.ok && r.status === 200) c.put(u.origin + u.pathname, r.clone()); return r; });
    if (hit) { e.waitUntil(net.catch(() => 0)); return hit; } return net;
  })());
});
async function share(req) {
  const f = await req.formData(), c = await caches.open('ichor-shared'); let i = 0;
  for (const x of f.getAll('files')) if (x.size) await c.put('shared/' + i++, new Response(x, { headers: { 'x-name': encodeURIComponent(x.name) } }));
  const t = f.get('url') || f.get('text') || ''; if (!i && t) await c.put('shared/0', new Response((/https?:\/\/\S+$/.exec(t.trim()) || [t])[0]));
  return Response.redirect('./?shared=1', 303);
}
