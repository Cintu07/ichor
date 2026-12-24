import { HOME } from './home.js';
// carries one page from the tab you are on to ichor. the page waits in this browser's own storage and is deleted once ichor has it.
const mark = (text, tabId) => { chrome.action.setBadgeBackgroundColor({ color: '#1f12b8' }); chrome.action.setBadgeText({ text, tabId }).catch(() => 0); if (text) setTimeout(() => chrome.action.setBadgeText({ text: '', tabId }).catch(() => 0), 5000); };
const later = new Map();
async function take({ tabId, url, open }) {
  let page = null;
  try { [{ result: page }] = await chrome.scripting.executeScript({ target: { tabId }, files: ['grab.js'] }); } catch { throw Error('chrome does not let extensions read this page.'); }
  if (!page) throw Error('nothing to read here.'); const id = crypto.randomUUID();
  await chrome.storage.local.set({ ['page:' + id]: { ...page, open, id } });
  const done = new Promise((ok, no) => { later.set(id, { ok, no }); setTimeout(() => { if (later.delete(id)) no(Error('ichor took too long to open.')); }, 40000); });
  const tab = await chrome.tabs.create({ url: HOME, active: !!open });
  try { await done; mark('ok', tabId); } finally { if (!open) chrome.tabs.remove(tab.id).catch(() => 0); chrome.storage.local.remove('page:' + id); }
}
chrome.runtime.onMessage.addListener((m, from, reply) => {
  if (from.id !== chrome.runtime.id) return;
  if (m.do === 'take') { take(m).then(() => reply({ ok: true }), e => { mark('!', m.tabId); reply({ ok: false, why: e.message }); }); return true; }
  if (m.do === 'took') { const w = later.get(m.id); later.delete(m.id); m.ok ? w?.ok() : w?.no(Error(m.why || 'ichor could not read that page.')); }
});
// pages left behind by a crash are thrown away
chrome.runtime.onStartup.addListener(async () => { const k = Object.keys(await chrome.storage.local.get()).filter(x => x.startsWith('page:')); if (k.length) chrome.storage.local.remove(k); });
