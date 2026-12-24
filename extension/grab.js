// runs inside the page you are on, once, when you press a button. it reads what is on screen and changes nothing.
// because it runs in your own browser, a page you have paid for is saved in full.
(async () => {
  const here = location.href;
  if (/pdf/.test(document.contentType)) {
    const b = new Uint8Array(await (await fetch(here, { credentials: 'include' })).arrayBuffer()); let s = '';
    for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
    return { url: here, pdf: btoa(s), name: decodeURIComponent(new URL(here).pathname.split('/').pop() || 'page.pdf') };
  }
  const copy = document.documentElement.cloneNode(true), twins = [...copy.querySelectorAll('*')];
  // things hidden on screen (popups, menus, "subscribe" walls that are closed) should stay out of the copy
  const from = [...document.documentElement.querySelectorAll('*')];
  for (let i = 0; i < from.length; i++) {
    const a = from[i], b = twins[i]; if (!b) break;
    if (a.localName === 'img') { const src = a.currentSrc || a.src; if (src) b.setAttribute('src', src); if (a.naturalWidth && a.naturalWidth < 24) b.setAttribute('width', a.naturalWidth); }
    else if (a.localName !== 'head' && a.parentElement?.localName !== 'head' && a.checkVisibility && !a.checkVisibility() && !a.closest('details,math,svg')) b.setAttribute('hidden', '');
  }
  for (const e of copy.querySelectorAll('script:not([type^="math/tex"]),style,noscript,iframe,template,link')) e.remove();
  // some sites build the page from pieces the clone cannot see into. put their words back
  const roots = from.filter(e => e.shadowRoot && e.shadowRoot.textContent.trim().length > 200 && !/^(video|audio)$/.test(e.localName)).slice(0, 40);
  for (const r of roots) { const t = twins[from.indexOf(r)]; if (t && !t.textContent.trim()) { const d = document.createElement('div'); for (const n of r.shadowRoot.childNodes) if (!/^(STYLE|SCRIPT|LINK)$/.test(n.nodeName)) d.append(n.cloneNode(true)); t.append(d); } }
  return { url: here, html: '<!doctype html>' + copy.outerHTML };
})();
