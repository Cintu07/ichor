# ichor

live at [ichor-reader.vercel.app](https://ichor-reader.vercel.app)

a quiet reader for anything readable. one codebase: a web page, and an installable app on android, ios, windows, mac, linux and chromeos.

it looks like a library card. every document gets its own small drawing, which starts as a faint sketch and is inked in as you read.

- opens epub, pdf, docx, odt, pptx, fb2, rtf, html, markdown, text, csv, json, notebooks, subtitles, comics and code
- draws math written as tex (`$x^2$`), in notes, web pages and titles
- opens links, and strips the page down to the article
- reads comic and webtoon pages as one clean strip. the picture you are on loads first, the next ones load ahead, and the next chapter opens at once
- reads aloud with the best voice on the device, and skips citations, footnote marks, page numbers and reference lists
- keeps lines you select, with one button to copy them all
- remembers your place, and a peek at the endnotes does not move it. works offline, keeps the screen awake while reading
- saves everything to one plain zip that opens in any browser, and puts it back
- syncs your devices with no account. everything is locked before it leaves the device
- has a "this looks broken" button that reads the same thing another way, side by side with the old version
- comes with a chrome extension that saves the page you see, so pages you are signed in to come out in full
- uploads nothing unless you turn on sync

the first load is small and has zero dependencies. importers, backup and sync load only when used. pdf.js (vendored, 1.8 mb) loads only when a pdf is opened.

## run

```sh
node server.mjs        # http://localhost:4100, no npm install
npm test               # engine, merge rules, sync with real locks, server guards, listening
python3 test/e2e.py    # the whole app in a real browser, two devices included
python3 test/comic.py  # a picture story with fake lazy pictures, a failing one and a next chapter
npm run bench          # needs python playwright and chrome (see the top of test/bench.py)
```

to install it as an app, open it over https (or localhost) and pick "install" or "add to home screen". it then works offline, takes files from "open with", and on android shows up in the share sheet.

## deploy to vercel

```sh
npx vercel@latest --prod
```

sync needs a private blob store connected to the project (vercel dashboard, storage, blob). without one everything else still works. no build step. `vercel.json` sets the headers and `api/fetch.js` is the link fetcher (4.3 mb per page, vercel's own limit is 4.5). it only answers ichor's own page, but a script can fake that, so watch usage or add a rate limit if the site gets popular.

other static hosts work too, minus opening links by url.

## how it stays fast

- a file is split into chunks of about 3 kb. splitting is cheap, parsing is not, so only the chunks on screen get parsed.
- the rest are empty shells with a guessed height. they fill when you scroll near them or when the browser is idle. `content-visibility` skips layout for the ones far away.
- files over 24 kb show their first 16 kb before the rest is even decoded.
- books and pdfs are converted once, on import, and stored as clean chunks in indexeddb. after that they open like a note.

first-screen time is measured from the file's bytes being in memory to text laid out. it does not include the display's own refresh (16.7 ms at 60 hz) or converting a pdf or epub the first time.

## layout

| file | job |
|---|---|
| `src/engine.js` | text to html, splitting, highlighting. no dom, runs in node |
| `src/import.js` | html, epub, docx, odt, pptx, fb2, rtf, ipynb, cbz, pdf. loaded on demand |
| `src/app.js` | shelf, reader, your place, kept lines, reading aloud, repair |
| `src/merge.js` | the rules that make two shelves one |
| `src/library.js` | the backup and sync panel |
| `src/pack.js` | zip writer, backup and restore |
| `src/sync.js` | locks, drawings as keys, the sync client |
| `src/math.js` | finds math and has temml (vendored, mit) draw it. loads only when there is some |
| `src/say.js` | what to leave out when reading aloud, and which voice is best |
| `extension/` | the chrome extension. `python3 extension/pack.py` makes `extension.zip` |
| `art/doodles.mjs` | the drawings, as points. writes `src/doodles.js` |
| `fonts/` | nanum pen script, sometype mono, literata. all under the open font license |
| `lib/pull.js` | the link fetcher, with private addresses blocked |
| `lib/shelf.js` | the sync server. it stores locked boxes and cannot open them |
| `api/`, `vercel.json` | vercel |
| `server.mjs` | the same thing on your own machine |
| `engine/blood/` | the same markdown engine in blood, as a wasm module |

## how sync works

- your shelf has one random 128 bit secret. it is shown to you as 28 drawings. there is no account, no email and no reset.
- two keys are made from it with hkdf. one is the address, which the server only stores as a hash. the other is the lock (aes-gcm 256) and never leaves the device.
- the server holds one small locked list per shelf and one locked box per document. it sees sizes and times, never titles or text.
- adding a device takes 8 drawings (about 37 bits) that work once, for ten minutes. they lock the secret with 900,000 rounds of pbkdf2, so someone who copied that box in those ten minutes would still have a very long guess ahead.
- three facts are kept apart. what you have read only adds up. where you are is the latest place you really read, not the last place you jumped to. what is on the shelf is the latest choice. order comes from a counter, not from clocks.
- two devices writing at once is normal. the slower one is told, merges, and tries again.
- a document over 60 mb stays on its device. a shelf can hold about 250 mb.
- lose every device and the drawings, and the shelf is gone. nobody can bring it back.

vercel's free plan allows 2,000 blob writes a month, shared by everyone using the site. ichor groups small changes so one person uses a few hundred. past the limit sync rests and nothing is billed.

## the blood engine

`engine/blood/ichor.blood` wraps blood's own `md` package and exports one function:

```
ichor_md(src_ptr, src_len, out_ptr, out_cap) -> bytes written, or 0xffffffff if it did not fit
```

**status: written against blood 0.0.22's source and docs, never compiled.** the compiler could not be downloaded where this was built. the js side of the contract is tested with a small c module that has the same exports.

```sh
sh engine/blood/build.sh   # compiles, runs its tests, compares it with the js engine, then switches the page over
```

if the module is missing or traps, the page goes back to js by itself. "look" shows which engine is running.

## safety

restored and synced documents are cleaned again on the way in. imported html is never copied through. it is parsed, then every allowed tag and attribute is written out again by hand. links and images can only use http, https, mailto and tel. pdf.js runs with eval off.

## not supported

drm books, kindle files, old .doc, excel (export csv), and ocr. scanned pdfs show as page images.
