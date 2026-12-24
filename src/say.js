// what a person reading to you would leave out. plain text in, plain text out, so it can be tested.

const REFS = /^(references|bibliography|works cited|literature cited|citations|sources|notes|footnotes|endnotes|further reading|external links|see also)$/i;
export const skipsHeading = t => REFS.test(t.replace(/^[\d.\s]+/, '').replace(/[:.\s]+$/, '').trim());
// [3], [3, 4], [3-7], [12a], [citation needed], [note 4]
const SQUARE = /(?<!(?:^|[^\p{L}])[a-z])\s*\[(?:\d{1,3}[a-z]?(?:\s*[,;\u2013\u2014-]\s*\d{1,3}[a-z]?)*|(?:note|nb|a|fn)\s?\d{1,3}|citation needed|edit)\]/giu;
// (smith, 2019), (smith et al., 2019; jones and lee 2020a, p. 4), (see smith 2019). a year alone, like (1984), stays
const NAME = "(?:\\p{Lu}[\\p{L}'\u2019-]+|(?:van|von|de|der|la)\\s\\p{Lu}[\\p{L}'\u2019-]+)", ONE = `(?:(?:see|e\\.g\\.,?|cf\\.|also)\\s+)*${NAME}(?:\\s+et\\s+al\\.?|(?:,?\\s+(?:and|&)\\s+|,\\s+)${NAME})*,?\\s+(?:1[6-9]|20)\\d\\d[a-z]?(?:\\s*,\\s*(?:1[6-9]|20)\\d\\d[a-z]?)*(?:,\\s*pp?\\.\\s*[\\d\u2013-]+)?`;
const ROUND = new RegExp(`\\s*\\((?:${ONE})(?:\\s*;\\s*${ONE})*\\)`, 'gu');
export function spoken(t) {
  if (/^[^\p{L}\p{N}]*(?:page\s+)?(?:\d{1,4}|[ivxlc]{2,6})(?:\s+(?:of|\/)\s+\d{1,4})?[^\p{L}\p{N}]*$/iu.test(t)) return '';     // a page number on its own line
  return t.replace(SQUARE, '').replace(ROUND, '')
    .replace(/(\p{L}{3,}[.,;:!?]?["'\u201d\u2019)]?)[\u00b9\u00b2\u00b3\u2070-\u2079]+/gu, '$1')         // raised numbers after a word
    .replace(/\bhttps?:\/\/(?:www\.)?([^\s/)\]]+)[^\s)\]]*/gi, (_, host) => host.replace(/[.,;]+$/, '')).replace(/\bdoi:\s*\S+/gi, '')
    .replace(/\bet al\./g, 'and others').replace(/\be\.g\.,?/g, 'for example').replace(/\bi\.e\.,?/g, 'that is')
    .replace(/[*\u2020\u2021](?=\s|$)/g, '').replace(/\s+([.,;:!?])/g, '$1').replace(/\s{2,}/g, ' ').trim();
}

// devices ship a mix of old robots and good voices, and usually pick the robot. put the good ones first
export function rank(voices, lang) {
  const want = (lang || 'en').toLowerCase().replace('_', '-'), base = want.split('-')[0], bad = /eloquence|espeak|compact|albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|kathy|ralph|grandma|grandpa|rocko|shelley|flo\b|reed|sandy|eddy/i;
  const score = v => { const n = v.name + ' ' + v.voiceURI, l = v.lang.toLowerCase().replace('_', '-'); return (l === want ? 4 : 0) + (/natural|neural|online|studio|wavenet|journey/i.test(n) ? 40 : /premium/i.test(n) ? 36 : /enhanced|siri/i.test(n) ? 28 : /google/i.test(n) ? 20 : 0) + (v.default ? 3 : 0) - (bad.test(n) ? 50 : 0); };
  return voices.filter(v => v.lang.toLowerCase().replace('_', '-').split('-')[0] === base).map((v, i) => [v, score(v), i]).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map(x => x[0]);
}
