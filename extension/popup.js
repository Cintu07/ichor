import { HOME } from './home.js';
const $ = id => document.getElementById(id), [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
$('say').textContent = tab?.title?.slice(0, 90) || 'this page';
$('shelf').onclick = () => { chrome.tabs.create({ url: HOME }); close(); };
const go = open => async () => {
  $('now').disabled = $('later').disabled = true; $('say').textContent = open ? 'taking the page' : 'saving';
  const r = await chrome.runtime.sendMessage({ do: 'take', tabId: tab.id, open }).catch(e => ({ ok: false, why: e.message }));
  if (r?.ok) { $('say').textContent = 'on your shelf.'; setTimeout(close, 900); } else { $('say').textContent = r?.why || 'that did not work.'; $('now').disabled = $('later').disabled = false; }
};
$('now').onclick = go(true); $('later').onclick = go(false);
