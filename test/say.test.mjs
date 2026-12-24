import test from 'node:test'; import assert from 'node:assert/strict'; import { spoken, skipsHeading, rank } from '../src/say.js';
test('spoken text leaves out the machinery', () => {
  for (const [a, b] of [
    ['attention has been used [5, 12-14] in many models [3].', 'attention has been used in many models.'], ['Telugu is spoken by many.[1][2][note 4] It is old.[citation needed]', 'Telugu is spoken by many. It is old.'],
    ['Sleep helps memory (Walker, 2017; Diekelmann & Born, 2010).', 'Sleep helps memory.'], ['as shown (Smith et al., 2019, p. 4) before', 'as shown before'], ['(see van Dijk 2004) and on', 'and on'],
    ['Orwell wrote it (1984) in 1948.', 'Orwell wrote it (1984) in 1948.'], ['the array a[3] is fine and x[i] too', 'the array a[3] is fine and x[i] too'], ['a long talk (In May 2019 we met)', 'a long talk (In May 2019 we met)'],
    ['12', ''], ['page 4 of 30', ''], ['- xii -', ''], ['In 1984', 'In 1984'], ['words end here.\u00b2 next', 'words end here. next'], ['m\u00b2 is an area', 'm\u00b2 is an area'],
    ['read https://www.example.com/a/b?c=1. ok', 'read example.com ok'], ['Vaswani et al. say', 'Vaswani and others say'], ['\u0c35\u0c3f\u0c1c\u0c2f\u0c35\u0c3e\u0c21[3] \u0c28\u0c17\u0c30\u0c02', '\u0c35\u0c3f\u0c1c\u0c2f\u0c35\u0c3e\u0c21 \u0c28\u0c17\u0c30\u0c02'],
  ]) assert.equal(spoken(a), b);
  for (const h of ['References', '7. References', 'Works cited:', 'NOTES']) assert.ok(skipsHeading(h), h); for (const h of ['Notes from underground', 'Sources of energy', '3 Results']) assert.ok(!skipsHeading(h), h);
  const t = Date.now(); spoken('(' + 'Aa, '.repeat(20000)); spoken('(' + 'Smith and '.repeat(5000)); assert.ok(Date.now() - t < 500, 'slow on odd text');
});
test('good voices come first', () => {
  const v = (name, lang, d) => ({ name, voiceURI: name, lang, default: !!d }), L = [v('Albert', 'en-US'), v('Fred', 'en-US', 1), v('Samantha', 'en-US'), v('Ava (Premium)', 'en-US'), v('Google UK English Female', 'en-GB'), v('Microsoft Mohan Online (Natural)', 'te-IN'), v('Google \u0c24', 'te_IN')];
  assert.equal(rank(L, 'en-US')[0].name, 'Ava (Premium)'); assert.match(rank(L, 'te-IN')[0].name, /Mohan/); assert.equal(rank(L, 'fr-FR').length, 0); assert.ok(rank(L, 'en-US').at(-1).name.match(/Albert|Fred/));
});
