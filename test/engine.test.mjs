import test from 'node:test';
import assert from 'node:assert/strict';
import { md, fromText, render, inline, safeUrl, splitMd, parseCsv } from '../src/engine.js';
const eq = (a, b) => assert.equal(md(a), b);
const all = d => d.chunks.map(c => render(c, d.refs)).join('');

test('blocks', () => {
  eq('# hi *there*', '<h1>hi <em>there</em></h1>');
  eq('a\nb', '<p>a\nb</p>');
  eq('Title\n===\ntext', '<h1>Title</h1><p>text</p>');
  eq('> a\n> b', '<blockquote><p>a\nb</p></blockquote>');
  eq('---', '<hr>');
  eq('```js\na < b\n```', '<pre tabindex="0"><code>a &lt; b</code></pre>');
});
test('lists', () => {
  eq('- a\n- b', '<ul><li>a </li><li>b </li></ul>');
  eq('- a\n  - b\n- c', '<ul><li>a <ul><li>b </li></ul></li><li>c </li></ul>');
  eq('3. a\n4. b', '<ol start="3"><li>a </li><li>b </li></ol>');
  eq('- [x] a\n- [ ] b', '<ul><li class="task done">a </li><li class="task">b </li></ul>');
  eq('- a\n\n- b', '<ul><li><p>a</p></li><li><p>b</p></li></ul>');
  eq('- a\n\npara', '<ul><li>a </li></ul><p>para</p>');
});
test('tables', () => {
  const h = md('| a | b |\n|---|--:|\n| 1 | 2 |');
  assert.match(h, /<th>a<\/th><th class="r">b<\/th>/); assert.match(h, /<td class="r">2<\/td>/);
});
test('inline', () => {
  assert.equal(inline('**b** _i_ ~~d~~ `x*y*`'), '<strong>b</strong> <em>i</em> <del>d</del> <code>x*y*</code>');
  assert.equal(inline('snake_case_name 2*3*4'), 'snake_case_name 2<em>3</em>4');
  assert.equal(inline('[a](http://x.y/z_(1)) .'), '<a href="http://x.y/z_(1)">a</a> .');
  assert.equal(inline('\\*no\\*'), '*no*');
  assert.match(inline('[![alt](i.png)](http://l)'), /^<a href="http:\/\/l"><img [^>]*src="i.png" alt="alt"><\/a>$/);
  assert.match(inline('see https://a.b/c.'), /<a href="https:\/\/a.b\/c">https:\/\/a.b\/c<\/a>\.$/);
});
test('nothing hostile gets through', () => {
  for (const s of ['<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '<img src="x" onerror="alert(1)">', '[x](javascript:alert(1))', '[x](JaVa\tscript:alert(1))',
    '![x](data:text/html,<script>)', '<a href="javascript:1">x</a>', '[x](" onmouseover="alert(1))', '![" onerror="alert(1)](x)', '<svg/onload=alert(1)>', '`<script>`', '```\n</code><script>\n```',
    '[a]: javascript:alert(1)\n\n[a]', '<b onclick=alert(1)>x</b>', '<https://x"onmouseover="alert(1)>']) {
    const h = all(fromText('x.md', s));
    assert.doesNotMatch(h, /<script|<svg|(?:href|src)="\s*(?:javascript|data|vbscript):/i, s + ' -> ' + h);
    // attribute values are quoted and escaped, so drop them, then no handler may remain
    assert.doesNotMatch(h.replace(/"[^"]*"/g, '""'), /<[^>]*\son\w+\s*=/i, s + ' -> ' + h);
  }
  assert.equal(safeUrl('vbscript:x'), '#');
});
test('split never cuts a fence and loses nothing', () => {
  const src = ('para '.repeat(80) + '\n\n').repeat(9) + '```\n' + '# not a heading\n\n'.repeat(400) + '```\n\n# real\n\ntail';
  const { chunks, toc } = splitMd(src);
  assert.equal(chunks.map(c => c.s).join(''), src);
  assert.deepEqual(toc.map(t => t.t), ['real']);
  assert.equal(md(chunks[toc[0].c].s).includes('<h1>real</h1>'), true);
});
test('text', () => {
  const d = fromText('b.txt', 'CHAPTER I\n\n' + 'It was a very long hard wrapped line of plain prose here\n'.repeat(3) + '\nshort\nverse');
  const h = all(d);
  assert.match(h, /<h2>CHAPTER I<\/h2>/); assert.match(h, /here It was/); assert.match(h, /short<br>verse/);
});
test('big text split is lossless', () => {
  for (const s of ['x'.repeat(100000), 'word\n'.repeat(30000), 'a b c\n\n'.repeat(20000)]) assert.equal(fromText('a.txt', s).chunks.map(c => c.s).join(''), s);
});
test('csv, json, srt', () => {
  assert.deepEqual(parseCsv('a,b\n"x,1","y""z"\n'), [['a', 'b'], ['x,1', 'y"z']]);
  assert.equal(fromText('a.json', '{"a":1}').kind, 'json');
  assert.match(all(fromText('a.srt', '1\n00:00:01 --> 00:00:02\nhello\n\n2\n00:00:02 --> 00:00:03\nworld')), /hello world/);
});
test('no pathological input takes seconds', () => {
  for (const s of ['*'.repeat(20000), '['.repeat(20000), '`'.repeat(9999) + 'a', '_a'.repeat(9000), '![['.repeat(6000), '<a '.repeat(6000), '> '.repeat(3000), '**a '.repeat(6000), '- '.repeat(4000), '~~a'.repeat(6000), '(('.repeat(5000)]) {
    const t = performance.now(); all(fromText('x.md', s)); const ms = performance.now() - t;
    assert.ok(ms < 700, `${s.slice(0, 8)} took ${ms | 0} ms`);
  }
});
