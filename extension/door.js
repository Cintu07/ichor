// runs only on ichor itself. hands over a waiting page and reports back
(async () => {
  const all = await chrome.storage.local.get(), page = Object.entries(all).filter(([k]) => k.startsWith('page:')).map(x => x[1])[0]; if (!page) return;
  await chrome.storage.local.remove('page:' + page.id);
  for (let i = 0; i < 200 && !document.documentElement.dataset.ready; i++) await new Promise(ok => setTimeout(ok, 50));
  addEventListener('message', function heard(e) { if (e.source !== window || e.data?.ichor !== 'took' || e.data.id !== page.id) return; removeEventListener('message', heard); chrome.runtime.sendMessage({ do: 'took', id: page.id, ok: e.data.ok, why: e.data.why }).catch(() => 0); });
  const pdf = page.pdf && Uint8Array.from(atob(page.pdf), c => c.charCodeAt(0)).buffer;
  postMessage({ ichor: 'page', ...page, pdf }, location.origin);
})();
