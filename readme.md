# ichor

live at [ichor-reader.vercel.app](https://ichor-reader.vercel.app)

a quiet reader for anything readable. one codebase: a web page, and an installable app on android, ios, windows, mac, linux and chromeos.

it looks like a library card. every document gets its own small drawing, which starts as a faint sketch and is inked in as you read.

- opens epub, pdf, docx, odt, pptx, fb2, rtf, html, markdown, text, csv, json, notebooks, subtitles, comics and code
- opens links, and strips the page down to the article
- reads aloud with the voices already on the device
- keeps lines you select, with one button to copy them all
- remembers your place, works offline, keeps the screen awake while reading
- uploads nothing, and has no account

the page is 33 kb of gzipped code with zero dependencies, plus 13 kb for file importers when needed and 88 kb of fonts, cached after the first visit. pdf.js (vendored, 1.8 mb) loads only when a pdf is opened.

## run

```sh
node server.mjs        # http://localhost:4100, no npm install
npm test               # engine, server guard and wasm loader
npm run bench          # needs python playwright and chrome (see the top of test/bench.py)
```

to install it as an app, open it over https (or localhost) and pick "install" or "add to home screen". it then works offline, takes files from "open with", and on android shows up in the share sheet.

## deploy to vercel

```sh
npx vercel@latest --prod
```

no build step. `vercel.json` sets the headers and `api/fetch.js` is the link fetcher (4.3 mb per page, vercel's own limit is 4.5). it only answers ichor's own page, but a script can fake that, so watch usage or add a rate limit if the site gets popular.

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
| `src/app.js` | shelf, reader, storage, kept lines, reading aloud |
| `art/doodles.mjs` | the drawings, as points. writes `src/doodles.js` |
| `fonts/` | nanum pen script, sometype mono, literata. all under the open font license |
| `lib/pull.js` | the link fetcher, with private addresses blocked |
| `api/fetch.js`, `vercel.json` | vercel |
| `server.mjs` | the same thing on your own machine |
| `engine/blood/` | the same markdown engine in blood, as a wasm module |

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

imported html is never copied through. it is parsed, then every allowed tag and attribute is written out again by hand. links and images can only use http, https, mailto and tel. pdf.js runs with eval off.

## not supported

drm books, kindle files, old .doc, excel (export csv), and ocr. scanned pdfs show as page images.
