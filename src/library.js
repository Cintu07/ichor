// the panel that keeps your things safe: a copy of everything, and sync between your own devices.
import { meet, merge } from './merge.js';

let one = null; export const start = app => one ||= make(app);

function make(app) {
  const { $, el, cell, draw, NAMES, mem } = app, box = $('safe'), pic = n => { const s = cell('span', 'pic'); s.innerHTML = draw(NAMES.indexOf(n)); return s; };
  const big = (name, text, small, onclick) => el('button', { className: 'big', onclick }, pic(name), el('span', {}, el('b', { textContent: text }), ...(small ? [el('small', { textContent: small })] : [])));
  const note = t => el('p', { className: 'note', textContent: t }), row = (t, onclick, cls = '') => el('button', { className: 'item ' + cls, textContent: t, onclick });
  const status = el('p', { className: 'note', role: 'status' }); let S = null, me = null;
  const word = t => { status.textContent = t || ''; };
  const busy = async (t, f) => { word(t); try { return await f(); } catch (e) { word(e.message); return null; } };

  /* ---------- a copy of everything ---------- */

  async function save() {
    await busy('packing', async () => {
      const all = [...mem.meta.values()].sort((a, b) => b.at - a.at); if (!all.length) return word('nothing on the shelf yet.');
      const { backup } = await import('./pack.js'), file = await backup(all, app.peek, word), name = `ichor library ${new Date().toISOString().slice(0, 10)}.zip`;
      const url = URL.createObjectURL(file), a = el('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
      try { localStorage.ichorSaved = Date.now(); } catch { /* fine */ }
      word(`saved ${all.length} ${all.length === 1 ? 'document' : 'documents'}, ${file.size > 1e6 ? (file.size / 1e6).toFixed(1) + ' mb' : Math.ceil(file.size / 1e3) + ' kb'}. look in your downloads.`);
    });
  }
  // putting a copy back never overwrites. what you read since then stays read
  async function restore(buf, say = word) {
    const { unbackup } = await import('./pack.js'); let fresh = 0, known = 0;
    for await (const { meta, doc } of unbackup(buf)) {
      say(`putting back ${fresh + known + 1}`); const mine = mem.meta.get(meta.id); if (mine) { merge(mine, meta); await app.saveMeta(mine); known++; continue; }
      meta.sh = app.stamp(); delete meta.body; await app.saveDoc(meta.id, doc); mem.docs.delete(meta.id); await app.saveMeta(meta); fresh++;
    }
    app.shelf(); app.guard(); say(''); app.toast(`${fresh} put back${known ? `, ${known} already here` : ''}.`); me?.soon();
  }

  /* ---------- sync ---------- */

  const home = {
    all: () => [...mem.meta.values(), ...mem.gone.values()], get: id => mem.meta.get(id) || mem.gone.get(id), has: m => m.stale || m.got === m.body.key,
    put: m => m.gone ? app.bury(m.id, m) : app.saveMeta(m), doc: app.peek, stamp: app.stamp,
    async out(id, m) { if (app.cur()?.meta.id === id) { app.toast('this was taken off the shelf on another device.'); app.home(); await new Promise(ok => setTimeout(ok, 60)); } await app.bury(id, m); },
    async keep(id, doc, key) { await app.saveDoc(id, doc); if (app.cur()?.meta.id !== id) mem.docs.delete(id); const m = mem.meta.get(id); if (m) { m.got = key; await app.saveMeta(m); } },
    moved: (id, did) => app.moved(id, did),
  };
  class Me {
    constructor(secret) { this.s = new S.Sync(secret, home); this.secret = secret; this.at = 0; this.t = 0; this.word = 'syncing'; this.dirty = false; }
    say(w, why = '') { this.word = w; this.why = why; app.setSync(this); if ($('d-safe').open && box.dataset.view === 'main') show(); }
    async run(o) { clearTimeout(this.t); this.t = 0; this.dirty = false; this.say('syncing'); try { await this.s.run(o); this.at = Date.now(); this.say('in sync'); } catch (e) { this.dirty = true; this.say('sync waiting', e.message); if (me === this && !e.code && !document.hidden) this.t = setTimeout(() => this.run().catch(() => 0), 30000); throw e; } finally { if (!app.cur()) app.shelf(); } }
    // free storage has a limit on writes, so small changes wait a little and go together
    soon(ms = 4000) { this.dirty = true; if (!this.t) this.t = setTimeout(() => this.run().catch(() => 0), ms); }
    bring(m) { return this.s.bring(m); }
  }
  const load = async () => S ||= await import('./sync.js');
  async function turnOn(secret, o) { await load(); const m = new Me(secret); await m.run(o); me = m; app.setSync(me); await app.tx('docs', 'readwrite', s => s.put(secret, '~sync')); app.guard(); watch(); }
  async function resume() { const secret = await app.tx('docs', 'readonly', s => s.get('~sync')).catch(() => null); if (!secret || me) return; await load(); me = new Me(secret); app.setSync(me); watch(); me.run().catch(() => 0); }
  let watching = false; function watch() {
    if (watching) return; watching = true;
    document.addEventListener('visibilitychange', () => { if (!me) return; if (document.hidden) { if (me.dirty || app.cur()) me.run().catch(() => 0); } else if (Date.now() - me.at > 20000) me.run().catch(() => 0); });
    addEventListener('online', () => me?.run().catch(() => 0));
    setInterval(() => { if (me && !document.hidden && Date.now() - me.at > 180000) me.run().catch(() => 0); }, 60000);
  }
  async function turnOff() { me = null; app.setSync(null); await app.tx('docs', 'readwrite', s => s.delete('~sync')).catch(() => 0); for (const m of [...mem.meta.values()]) if (m.body || m.got) { delete m.body; delete m.got; await app.saveMeta(m); } }

  /* ---------- the panel ---------- */

  const view = (name, ...kids) => { box.dataset.view = name; box.replaceChildren(...kids); box.scrollTop = 0; };
  async function show() {
    const safe = await navigator.storage?.persisted?.().catch(() => false); let last = 0; try { last = +localStorage.ichorSaved || 0; } catch { /* fine */ }
    const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 2 ? 'just now' : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
    const file = el('input', { type: 'file', accept: '.zip,application/zip', hidden: true, onchange: async e => { const f = e.target.files[0]; e.target.value = ''; if (f) await busy('opening', async () => { const b = await f.arrayBuffer(); const { unzip } = await import('./import.js'); if (!(await unzip(b)).has('ichor/library.json')) throw Error('that is not an ichor copy.'); $('d-safe').close(); await restore(b, () => 0); }); } });
    view('main', big('house', 'save a copy of everything', last ? `last one ${ago(last)}` : 'one zip. opens in any browser, even without ichor', save), big('key', 'put a copy back', 'nothing you have now is overwritten', () => file.click()), file,
      ...(me ? [big('kite', 'synced with my devices', me.word === 'in sync' ? `in step, ${ago(me.at)}` : me.why || me.word, () => me.run().catch(() => 0)), row('add another device', add, 'on'), row('see my recovery drawings', () => sheet(false), 'on'), row('stop syncing', stop, 'on')]
        : [big('kite', 'sync my devices', 'no email, no password', begin)]),
      status, note(safe ? 'this browser has promised not to clear your shelf by itself.' : 'this browser may clear old sites when it runs out of space. installing ichor, saving a copy or turning on sync protects you.'),
      ...(matchMedia('(hover:hover) and (min-width:700px)').matches ? [row('save pages from chrome', extension, 'on')] : []));
  }
  function extension() {
    view('extension', note('a small button for chrome, edge or brave. it saves the page you are looking at, so pages you are signed in to come out in full. it is not in the chrome store yet, so it takes a minute to add.'),
      el('a', { className: 'item on', href: 'extension.zip', download: 'ichor extension.zip', textContent: '1. download it, then unzip it' }), el('p', { className: 'item', textContent: '2. type chrome://extensions in the address bar and turn on developer mode' }), el('p', { className: 'item', textContent: '3. press load unpacked and pick the folder "ichor extension"' }), back);
  }
  const back = row('back', () => show(), 'on');
  function begin() {
    view('begin', note('your shelf is locked on this device before it is sent. the server cannot read it, and there is nothing to sign up for.'),
      row('this is my first device', async () => { await load(); const secret = S.newSecret(); if (await busy('locking and sending', () => turnOn(secret).then(() => true))) sheet(true); }, 'on'),
      row('i already sync on another device', () => pad(8, 'on the other device, open your library and press "add another device". tap the 8 drawings it shows, in order.', async code => join(await S.accept(code))), 'on'),
      row('i only have my recovery drawings', () => pad(28, 'tap all 28 drawings in order, or paste their names.', async d => { const s = S.fromDrawings(d); if (!s) throw Error('those drawings do not fit together. check them once more.'); await join(s); }), 'on'), back, status); word('');
  }
  async function join(secret) {
    // the samples are on every device already, so untouched ones make way
    for (const m of [...mem.meta.values()]) if (m.sample && !(m.k || []).length && m.p < .5) await app.drop(m.id);
    await turnOn(secret, { mustExist: true }); await show(); word('this device is in. your shelf is here.');
  }
  const strip_ = list => cell('ol', 'sheet', ...list.map(i => { const li = el('li', { title: NAMES[i] }); li.innerHTML = draw(i); li.append(el('small', { textContent: NAMES[i] })); return li; }));
  async function pad(n, text, done) {
    await load(); const got = [], slots = el('p', { className: 'slots', role: 'status' }), typed = el('input', { placeholder: 'or type the names', autocomplete: 'off', autocapitalize: 'off', ariaLabel: 'drawing names' }); let going = false;
    const paint = () => { slots.innerHTML = got.map(i => draw(i)).join('') || ''; slots.append(el('span', { textContent: `${got.length} of ${n}` })); };
    const finish = async () => { if (going) return; going = true; const ok = await busy(n === 8 ? 'finding your other device' : 'finding your shelf', () => done([...got]).then(() => true)); going = false; if (!ok) { got.length = 0; paint(); } };
    const tap = i => { if (going || got.length >= n) return; got.push(i); paint(); if (got.length === n) finish(); };
    typed.oninput = () => { const w = (typed.value.toLowerCase().match(/[a-z]+/g) || []).map(x => NAMES.indexOf(x)); if (w.length === n && w.every(i => i >= 0)) { got.splice(0, got.length, ...w); typed.value = ''; paint(); finish(); } };
    const grid = cell('div', 'pad', ...NAMES.map((name, i) => { const b = el('button', { ariaLabel: name, title: name, onclick: () => tap(i) }); b.innerHTML = draw(i); return b; }));
    view('pad', note(text), slots, grid, cell('div', 'box', typed, el('button', { textContent: 'undo last', onclick: () => { if (!going) { got.pop(); paint(); } } })), status, row('back', begin, 'on')); word(''); paint();
  }
  async function add() {
    view('add', note('making a one time code'), status, back); const code = await busy('', () => S.invite(me.secret)); if (box.dataset.view !== 'add') return; if (!code) return;
    view('add', note('on the new device, open your library, press "sync my devices", then "i already sync on another device". tap these in order. they work once, for ten minutes.'), strip_(code), row('done', () => { me?.run().catch(() => 0); show(); }, 'on'), status);
  }
  function sheet(first) {
    const d = S.toDrawings(me.secret), names = d.map(i => NAMES[i]).join(' ');
    view('sheet', note(first ? 'you are syncing. now save these 28 drawings. if you lose every device, they are the only way back. nobody can reset them, not even us.' : 'these 28 drawings open your whole shelf. do not show them to anyone.'), strip_(d),
      row('copy the names', async () => { try { await navigator.clipboard.writeText(names); word('copied. keep them in your password manager or on paper.'); } catch { word('the browser blocked copying. write them down instead.'); } }, 'on'), row(first ? 'i saved them' : 'back', () => show(), 'on'), status); word('');
  }
  function stop() {
    view('stop', note('your documents stay on this device either way.'), row('stop on this device only', async () => { await turnOff(); show(); }, 'on'),
      row('stop and delete the online copy', async () => { const gone = await busy('deleting', async () => { await me.s.wipe(); await turnOff(); return true; }); if (gone) { await show(); word('the online copy is gone. other devices keep what they have.'); } }, 'on'), back, status); word('');
  }
  return { panel() { word(''); show(); $('d-safe').showModal(); }, restore, resume };
}
