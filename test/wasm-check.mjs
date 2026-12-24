// loads a module through the same door the page uses, then compares its words with the js engine.
import { readFile, stat } from 'node:fs/promises';
import { loadWasm, render, md, strip, engineName } from '../src/engine.js';
const file = process.argv[2]; if (!file) throw Error('usage: node test/wasm-check.mjs file.wasm');
if (!await loadWasm(await readFile(file))) { console.error('module did not load, or `# ok` did not come back as an h1'); process.exit(1); }
const words = h => strip(h).replace(/\s+/g, ' ').trim(), src = '# start here\n\nhello *you*, scroll it, **poke** it.\n\n## putting things in\n\n- one\n- two `code`\n\n> a quote\n\n| key | does |\n|---|---|\n| j, k | move |\n', a = words(render({ k: 'md', s: src })), b = words(md(src));
if (engineName() === 'js') { console.error('module trapped and the engine fell back to js'); process.exit(1); }
if (a.replace(/\W/g, '') !== b.replace(/\W/g, '')) { console.error('text differs from the js engine\nwasm:', a.slice(0, 300), '\njs:  ', b.slice(0, 300)); process.exit(1); }
const big = src.repeat(60), time = f => { f(); const t = performance.now(); for (let i = 0; i < 20; i++) f(); return ((performance.now() - t) / 20).toFixed(2); };
console.log(`ok. ${(await stat(file)).size} bytes. ${big.length / 1024 | 0} kb of markdown: wasm ${time(() => render({ k: 'md', s: big }))} ms, js ${time(() => md(big))} ms`);
