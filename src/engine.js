// ichor engine: text in, html string out. no dom, no deps, so it runs in node too.
// a document is a list of chunks. a chunk renders on its own, which is why opening is proportional to the screen, not the file.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => /[&<>"']/.test(s) ? s.replace(/[&<>"']/g, c => ESC[c]) : s;
export const strip = h => h.replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|#39);/g, m => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" })[m]);

// only these schemes ever reach an href or src. everything else becomes "#".
export function safeUrl(u) {
  u = u.replace(/[\u0000-\u0020]+/g, '');
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(u);
  return !m || /^(https?|mailto|tel)$/i.test(m[1]) ? u : '#';
}

/* ---------- math ----------
   finds tex between $ $, $$ $$, \( \) and \[ \]. prices and shell names use the same sign, so what is inside has to look like math. */

const TEX = /\\\[([\s\S]{1,4000}?)\\\]|\\\(([\s\S]{1,1500}?)\\\)|\$\$([\s\S]{1,4000}?)\$\$|(?<![\\$\w])\$(?![\s$])((?:\\[\s\S]|[^$\\]){1,1500}?)(?<!\s)\$(?![\d$])/g;
const mathy = t => /\\[a-zA-Z]|[\^=]|[A-Za-z0-9})]_/.test(t) ? !/\n\s*\n/.test(t) && !/^[A-Z][A-Z0-9_]{2,}(?![({\\^])/.test(t) && !/^[a-z]{2,}(?:_[a-z]{2,})+\b/.test(t) : /^[A-Za-z]'{0,2}$/.test(t) || (/^[\w\s<>+\-*/|()[\],.:;!']+$/.test(t) && /[\w<>]/.test(t) && !/[A-Za-z]{3,}/.test(t));
// a plain string with nothing in it comes back as one piece
export function splitTex(s) {
  if (!/\$|\\[([]/.test(s)) return [s]; const out = []; let at = 0;
  for (const m of s.matchAll(TEX)) {
    const d = m[1] ?? m[3], t = d ?? m[2] ?? m[4]; if (!mathy(t)) continue;
    if (m.index > at) out.push(s.slice(at, m.index)); out.push({ t, d: d != null, raw: m[0] }); at = m.index + m[0].length;
  }
  if (at < s.length || !out.length) out.push(s.slice(at)); return out;
}
export const hasTex = s => splitTex(s).some(x => typeof x !== 'string');
const texSpan = (t, d) => `<span class="tex${d ? ' d' : ''}">${esc(t)}</span>`;
const SIGNS = Object.fromEntries('alpha α beta β gamma γ delta δ epsilon ε varepsilon ε zeta ζ eta η theta θ iota ι kappa κ lambda λ mu μ nu ν xi ξ pi π rho ρ sigma σ tau τ upsilon υ phi φ varphi φ chi χ psi ψ omega ω Gamma Γ Delta Δ Theta Θ Lambda Λ Xi Ξ Pi Π Sigma Σ Phi Φ Psi Ψ Omega Ω infty ∞ times × cdot · pm ± leq ≤ le ≤ geq ≥ ge ≥ neq ≠ ne ≠ approx ≈ sim ~ to → rightarrow → mapsto ↦ in ∈ subset ⊂ cup ∪ cap ∩ partial ∂ nabla ∇ sum ∑ prod ∏ int ∫ ell ℓ hbar ℏ otimes ⊗ oplus ⊕ forall ∀ exists ∃ ldots … dots … cdots … log log ln ln exp exp sin sin cos cos max max min min det det dim dim lim lim'.split(' ').reduce((a, x, i, l) => i % 2 ? a : [...a, [x, l[i + 1]]], []));
// tex as one plain line, for titles and for reading aloud
export function plainTex(t) {
  let s = t.replace(/\\(?:mathscr|mathcal|mathbb|mathbf|mathrm|mathfrak|mathsf|mathit|boldsymbol|operatorname|text|textbf|textit|textrm|mbox|overline|bar|hat|tilde|widetilde|widehat|vec|left|right|big|Big|displaystyle|rm|bf|it|cal)\*?(?![a-zA-Z])\s*/g, '').replace(/\\sqrt\s*\{([^{}]*)\}/g, '√($1)').replace(/\\d?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '$1/$2');
  s = s.replace(/\\([a-zA-Z]+)\s*/g, (_, n) => SIGNS[n] ? (SIGNS[n].length > 1 ? ` ${SIGNS[n]} ` : SIGNS[n]) : ` ${n} `).replace(/\\[,;:!> ]/g, ' ').replace(/\\([{}$%&#_|])/g, '$1');
  return s.replace(/~/g, ' ').replace(/\s+/g, ' ').trim();
}
export const plainTitle = t => splitTex(t).map(x => typeof x === 'string' ? x : plainTex(x.t).replace(/[{}]/g, '')).join('');

/* ---------- inline markdown ---------- */

const KEEP = new Set('b i em strong sub sup kbd mark small del ins br'.split(' '));
const TOKENS = /(`+)([\s\S]*?[^`])\1(?!`)|\\([!-\/:-@\[-`{-~])|<((?:https?:|mailto:)[^\s<>]+)>|<!--[\s\S]*?-->|<(\/?)([a-z][a-z0-9-]*)((?:\s[^<>]*)?)>/gi;
const LINK = /\[((?:[^\[\]]|\[[^\[\]]*\])*)\](?:\(\s*(?:&lt;)?([^\s()]*(?:\([^\s()]*\)[^\s()]*)*?)(?:&gt;)?(?:\s+(?:&quot;[^\n]*?&quot;|&#39;[^\n]*?&#39;))?\s*\)|\[([^\[\]]*)\])?/g;
const IMAGE = new RegExp('!' + LINK.source, 'g');

export function inline(src, refs) {
  const held = [];
  const hold = h => '\u0001' + (held.push(h) - 1) + '\u0002';
  let s = src;
  // math goes first, so the _ and * inside it are left alone. code goes before math
  if (/\$[^\s$]|\$\$|\\[([]/.test(s)) s = s.split(/((`+)(?:[\s\S]*?[^`])\2(?!`))/).map((x, i) => i % 3 === 0 ? splitTex(x).map(b => typeof b === 'string' ? b : hold(texSpan(b.t, b.d))).join('') : i % 3 === 1 ? x : '').join('');
  if (/[`\\<]/.test(s)) s = s.replace(TOKENS, (m, tick, code, ch, auto, close, tag, attrs) => {
    if (tick) return hold('<code>' + esc(code.replace(/\n/g, ' ').replace(/^ (.*[^ ].*) $/, '$1')) + '</code>');
    if (ch) return hold(esc(ch));
    if (auto) return hold(`<a href="${esc(safeUrl(auto))}">${esc(auto)}</a>`);
    if (!tag) return '';
    tag = tag.toLowerCase();
    if (KEEP.has(tag)) return hold(`<${close}${tag}>`);
    if (tag === 'img') {
      const at = n => (new RegExp(`\\b${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(attrs) || []).slice(1).find(Boolean) || '';
      return hold(img(at('src'), at('alt')));
    }
    return '';
  });
  s = esc(s);
  const dest = (url, ref, label) => {
    if (url != null) return url;
    const r = refs && refs[(ref || strip(label)).toLowerCase()];
    return r == null ? null : esc(r);
  };
  if (s.includes('](') || (refs && s.includes('['))) {
    s = s.replace(IMAGE, (m, alt, url, ref) => {
      const d = dest(url, ref, alt);
      return d == null ? m : hold(img(d, alt, true));
    });
    s = s.replace(LINK, (m, label, url, ref) => {
      const d = dest(url, ref, label);
      return d == null ? m : hold(`<a href="${safeUrl(d)}">${emph(label)}</a>`);
    });
  }
  if (s.includes('://')) s = s.replace(/\bhttps?:\/\/[^\s\u0001]*[^\s\u0001.,;:!?)*_]/g, u => hold(`<a href="${u}">${u}</a>`));
  s = emph(s).replace(/ {2,}\n/g, '<br>');
  const back = t => t.replace(/\u0001(\d+)\u0002/g, (_, n) => back(held[n]));
  return held.length ? back(s) : s;
}
const img = (src, alt, escaped) => `<img loading="lazy" decoding="async" src="${escaped ? safeUrl(src) : esc(safeUrl(src))}" alt="${escaped ? alt : esc(alt)}">`;

function emph(s) {
  if (s.includes('*')) s = s
    .replace(/\*\*\*(?=\S)([^*]*[^\s*])\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(?=\S)((?:[^*]|\*(?!\*))*\S)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(?=[^\s*])([^*]*[^\s*])\*/g, '<em>$1</em>');
  if (s.includes('_')) s = s
    .replace(/(^|[^\w])__(?=\S)([^_]*(?:_[^_]+)*\S)__(?!\w)/g, '$1<strong>$2</strong>')
    .replace(/(^|[^\w])_(?=\S)([^_]*[^\s_])_(?!\w)/g, '$1<em>$2</em>');
  if (s.includes('~~')) s = s.replace(/~~(?=\S)([^~]*\S)~~/g, '<del>$1</del>');
  if (s.includes('==')) s = s.replace(/==(?=[^\s=])([^=]*[^\s=])==/g, '<mark>$1</mark>');
  return s;
}

/* ---------- block markdown ---------- */

const RE = {
  fence: /^( {0,3})(`{3,}|~{3,})\s*([^\s`]*)[^`]*$/, head: /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/,
  hr: /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/, item: /^( {0,3})([-*+]|\d{1,9}[.)])(?:([ \t]+)(.*))?$/,
  delim: /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/, def: /^ {0,3}\[[^\]]+\]:\s*\S+/, quote: /^ {0,3}> ?/,
};
const blank = l => !l || !l.trim();
const cells = r => r.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));

export function md(src, refs) { return blocks(src.split('\n'), refs, 0, false); }

function blocks(L, refs, depth, tight) {
  let out = '', i = 0;
  const N = L.length;
  while (i < N) {
    let l = L[i], m;
    if (blank(l)) { i++; continue; }
    if ((m = RE.fence.exec(l))) {
      const end = new RegExp(`^ {0,3}${m[2][0] === '`' ? '`' : '~'}{${m[2].length},}\\s*$`), body = [];
      for (i++; i < N && !end.test(L[i]); i++) body.push(m[1] ? L[i].replace(new RegExp(`^ {0,${m[1].length}}`), '') : L[i]);
      i++; out += pre(body.join('\n'), m[3]); continue;
    }
    if (MATH.test(l)) {
      // a formula on its own lines. it may hold lines that look like lists or headings
      let j = i, all = l; const end = /^\s*\$\$/.test(l) ? /\$\$\s*[.,;]?\s*$/ : /^\s*\\\[/.test(l) ? /\\\]\s*[.,;]?\s*$/ : /\\end\{[a-z]+\*?\}\s*[.,;]?\s*$/;
      while (!(end.test(all) && all.trim().length > 4) && j + 1 < N && j - i < 80) all += '\n' + L[++j];
      const b = /^\s*(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|(\\begin\{[\s\S]+\\end\{[a-z]+\*?\}))\s*[.,;]?\s*$/.exec(all);
      if (b && !(b[1] || '').includes('$$')) { out += `<p>${texSpan(b[1] ?? b[2] ?? b[3], true)}</p>`; i = j + 1; continue; }
    }
    if (/^(?: {4}|\t)/.test(l)) {
      const body = [];
      while (i < N && (/^(?: {4}|\t)/.test(L[i]) || blank(L[i]))) body.push(L[i++].replace(/^(?: {4}|\t)/, ''));
      out += pre(body.join('\n').replace(/\s+$/, ''), ''); continue;
    }
    if ((m = RE.head.exec(l))) { out += `<h${m[1].length}>${inline(m[2] || '', refs)}</h${m[1].length}>`; i++; continue; }
    if (RE.hr.test(l)) { out += '<hr>'; i++; continue; }
    if (RE.quote.test(l)) {
      const body = [];
      while (i < N && !blank(L[i]) && (RE.quote.test(L[i]) || !starts(L[i]))) body.push(L[i++].replace(RE.quote, ''));
      const note = /^\[!(\w+)\]\s*$/.exec(body[0]);
      if (note) body[0] = `**${note[1].toLowerCase()}**\n`;
      out += `<blockquote>${depth > 12 ? esc(body.join(' ')) : blocks(note ? [...body[0].split('\n'), ...body.slice(1)] : body, refs, depth + 1, false)}</blockquote>`; continue;
    }
    if ((m = RE.item.exec(l))) { const r = list(L, i, refs, depth); out += r[0]; i = r[1]; continue; }
    if (l.includes('|') && i + 1 < N && L[i + 1].includes('-') && RE.delim.test(L[i + 1]) && cells(l).length === cells(L[i + 1]).length) {
      const al = cells(L[i + 1]).map(c => /^:.*:$/.test(c) ? ' class="c"' : /:$/.test(c) ? ' class="r"' : '');
      const row = (r, t) => { const c = cells(r); return '<tr>' + al.map((a, k) => `<${t}${a}>${inline(c[k] || '', refs)}</${t}>`).join('') + '</tr>'; };
      let t = `<thead>${row(l, 'th')}</thead><tbody>`;
      for (i += 2; i < N && !blank(L[i]) && L[i].includes('|'); i++) t += row(L[i], 'td');
      out += `<div class="scroll"><table>${t}</tbody></table></div>`; continue;
    }
    if (RE.def.test(l)) { i++; continue; }
    const p = [l]; let h = 0;
    for (i++; i < N && !blank(L[i]); i++) {
      const u = /^ {0,3}(=+|-+)[ \t]*$/.exec(L[i]);
      if (u) { h = u[1][0] === '=' ? 1 : 2; i++; break; }
      if (starts(L[i])) break;
      p.push(L[i]);
    }
    const body = inline(p.join('\n').replace(/\\\n/g, '  \n').replace(/\n[ \t]+/g, '\n').trim(), refs);
    if (!body.trim()) continue;
    out += h ? `<h${h}>${body}</h${h}>` : tight ? body + ' ' : `<p>${body}</p>`;
  }
  return out;
}
const MATH = /^ {0,3}(?:\$\$|\\\[|\\begin\{(?:equation|align|gather|multline|eqnarray|aligned|cases|[bpv]?matrix)\*?\})/;
const starts = l => MATH.test(l) || RE.head.test(l) || RE.fence.test(l) || RE.hr.test(l) || RE.quote.test(l) || /^ {0,3}(?:[-*+]|1[.)])[ \t]+\S/.test(l);

function list(L, i, refs, depth) {
  const first = RE.item.exec(L[i]), ord = /\d/.test(first[2]), mark = first[2].slice(-1), items = [];
  let loose = false;
  while (i < L.length) {
    const m = RE.item.exec(L[i]);
    if (!m || RE.hr.test(L[i]) || /\d/.test(m[2]) !== ord || m[2].slice(-1) !== mark) break;
    const pad = (m[3] || ' ').length, w = m[1].length + m[2].length + (pad > 4 ? 1 : pad), body = [m[4] || ''];
    const dent = new RegExp(`^(?: {1,${w}}|\\t)`);
    for (i++; i < L.length; i++) {
      const l = L[i];
      if (blank(l)) {
        let k = i; while (k < L.length && blank(L[k])) k++;
        if (k < L.length && L[k].search(/\S/) >= Math.min(w, 2)) { loose = loose || L[k].search(/\S/) <= w + 1 && !RE.item.test(L[k].slice(w)); body.push(''); continue; }
        if (k < L.length && RE.item.test(L[k]) && !RE.hr.test(L[k])) { loose = true; }
        i = k; break;
      }
      if (l.search(/\S/) >= Math.min(w, 2)) body.push(l.replace(dent, ''));
      else if (RE.item.test(l) || starts(l)) break;
      else body.push(l);
    }
    items.push(body);
  }
  const html = items.map(b => {
    const t = /^\[([ xX])\][ \t]+/.exec(b[0]);
    if (t) b[0] = b[0].slice(t[0].length);
    const inner = depth > 12 ? esc(b.join(' ')) : blocks(b, refs, depth + 1, !loose);
    return t ? `<li class="task${t[1] === ' ' ? '' : ' done'}">${inner}</li>` : `<li>${inner}</li>`;
  }).join('');
  const st = parseInt(first[2], 10);
  return [ord ? `<ol${st !== 1 ? ` start="${st}"` : ''}>${html}</ol>` : `<ul>${html}</ul>`, i];
}

/* ---------- code ---------- */

const WORDS = 'if else elif for while do loop match switch case default break continue return yield fn func function def lambda let const var mut move static struct enum union class interface trait impl type typedef using namespace import from export package module use pub priv private public protected extern unsafe async await try catch except finally throw raise with as in is not and or new delete this self super true false null nil None True False void int float double char bool string select where join group order by insert update set into create table end then local begin needs fails provide defer global section extends implements';
const KW = new Set(WORDS.split(' '));
const TOK = /(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|((?:^|(?<=\s))(?:#(?![0-9a-fA-F]{3,8}\b)|--|;)[^\n]*)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\[\s\S]|[^`\\])*`)|\b(0x[\da-fA-F_]+|\d[\d_.]*(?:e[+-]?\d+)?\w*)\b|([A-Za-z_]\w*)(?=(\s*\()?)/g;
const HASH = /^(py|python|sh|bash|zsh|fish|rb|ruby|yaml|yml|toml|r|pl|perl|make|makefile|dockerfile|ini|conf|cfg|nix|ex|exs|jl)$/i, DASH = /^(sql|lua|hs|haskell|ada|elm)$/i, SEMI = /^(s|asm|nasm|lisp|clj|scm|el|ini|ptx)$/i;

export function hl(code, lang) {
  if (!lang || /^(text|txt|plain|log|console|output)$/i.test(lang)) return esc(code);
  let out = '', at = 0;
  for (const m of code.matchAll(TOK)) {
    let c = '';
    if (m[1]) c = HASH.test(lang) && m[1][1] === '/' ? '' : 'co';
    else if (m[2]) { const h = m[2][0]; c = h === '#' && HASH.test(lang) || h === '-' && DASH.test(lang) || h === ';' && SEMI.test(lang) || h === '#' && SEMI.test(lang) ? 'co' : ''; }
    else if (m[3]) c = 'st';
    else if (m[4]) c = 'nu';
    else if (KW.has(m[5])) c = 'kw';
    else if (m[6]) c = 'fu';
    if (!c) continue;
    out += esc(code.slice(at, m.index)) + `<i class="${c}">${esc(m[0])}</i>`; at = m.index + m[0].length;
  }
  return out + esc(code.slice(at));
}
const pre = (code, lang) => `<pre tabindex="0"><code>${hl(code, lang)}</code></pre>`;

/* ---------- plain text ---------- */

const CHAPTER = /^(chapter|part|book|act|scene|section|prologue|epilogue|preface|introduction|afterword|appendix)\b.{0,70}$/i;
const isHead = p => !p.includes('\n') && p.length < 80 && (CHAPTER.test(p) || (p.length > 3 && /[A-Z]{3}/.test(p) && p === p.toUpperCase() && !/[.,;:]$/.test(p)));
export function txt(src) {
  return src.split(/\n[ \t]*\n+/).map(p => {
    p = p.replace(/^\n+|\s+$/g, '');
    if (!p) return '';
    if (isHead(p.trim())) return `<h2>${esc(p.trim())}</h2>`;
    if (/^\s*([*#\-_=~]\s*){3,}$/.test(p)) return '<hr>';
    const L = p.split('\n');
    // short lines on purpose (verse, addresses) keep their breaks. hard-wrapped prose gets joined.
    const wrapped = L.length > 1 && L.slice(0, -1).filter(x => x.trim().length > 48).length >= (L.length - 1) * .7;
    return `<p>${esc(L.map(x => x.trim()).join(wrapped ? ' ' : '\u0003')).replace(/\u0003/g, '<br>')}</p>`;
  }).join('');
}

/* ---------- splitting ---------- */

const SIZE = 3000, MAX = 24000;
const MARKS = /^ {0,3}(?:(`{3,}|~{3,})|(#{1,6})[ \t]+(.+?)[ \t#]*)$|^ {0,3}(`{3,}|~{3,})[^\n`]*$/gm;

export function splitMd(src, refs) {
  const chunks = [], toc = [];
  let at = 0; const N = src.length;
  while (at < N) {
    let end = at + SIZE, open = '';
    for (;;) {
      if (end >= N) { end = N; break; }
      const nl = src.indexOf('\n\n', end);
      if (nl < 0) { end = N; break; }
      end = nl + 2;
      while (src[end] === '\n') end++;
      if (end - at > MAX) break;
      // never cut inside a fence, a list or an indented block
      open = '';
      const part = src.slice(at, end);
      if (part.includes('```') || part.includes('~~~')) for (const m of part.matchAll(MARKS)) {
        const f = m[1] || m[4]; if (!f) continue;
        open = !open ? f : f[0] === open[0] && f.length >= open.length && m[1] ? '' : open;
      }
      if (!open && !/^(?:[ \t]|[-*+][ \t]|\d+[.)][ \t])/.test(src.slice(end, end + 12))) break;
    }
    const s = src.slice(at, end); open = '';
    if (s.includes('#')) for (const m of s.matchAll(MARKS)) {
      const f = m[1] || m[4];
      if (f) open = !open ? f : f[0] === open[0] && f.length >= open.length && m[1] ? '' : open;
      else if (!open) toc.push({ t: strip(inline(m[3], refs).replace(/<span class="tex[^"]*">([\s\S]*?)<\/span>/g, (_, t) => `$${t}$`)), l: m[2].length, c: chunks.length });
    }
    chunks.push({ k: 'md', s, n: s.length }); at = end;
  }
  return { chunks, toc };
}
function splitTxt(src) {
  const chunks = [], toc = [];
  for (let at = 0; at < src.length;) {
    let e = src.indexOf('\n\n', at + SIZE); e = e < 0 || e - at > MAX ? Math.min(src.length, at + (e < 0 ? Math.max(MAX, 0) : MAX)) : e + 2;
    if (src.length - at <= SIZE) e = src.length;
    else if (e < src.length && src[e - 1] !== '\n') { const nl = src.indexOf('\n', e); e = nl < 0 || nl - e > MAX ? e : nl + 1; }
    const s = src.slice(at, e);
    for (const m of s.matchAll(/(?:^|\n)[ \t]*\n[ \t]*([^\n]{4,80})\n[ \t]*(?=\n|$)/g)) if (isHead(m[1].trim())) toc.push({ t: m[1].trim(), l: 2, c: chunks.length });
    chunks.push({ k: 'txt', s, n: s.length }); at = e;
  }
  return { chunks, toc };
}
export function splitCode(src, lang) {
  const L = src.replace(/\n$/, '').split('\n'), chunks = [];
  for (let i = 0; i < L.length; i += 80) { const s = L.slice(i, i + 80).join('\n'); chunks.push({ k: 'code', s, lang, n: s.length, h: Math.min(80, L.length - i) }); }
  return { chunks, toc: [] };
}

/* ---------- text entry points ---------- */

export function parseCsv(s, sep) {
  sep = sep || [',', '\t', ';', '|'].map(d => [s.slice(0, 2000).split('\n')[0].split(d).length, d]).sort((a, b) => b[0] - a[0])[0][1];
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += c; i++; } else q = false; } else cell += c; }
    else if (c === '"' && !cell) q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.length > 1 || r[0]);
}
export function tableDoc(rows) {
  const n = rows.reduce((a, r) => Math.max(a, r.length), 0), head = rows[0] || [];
  const w = Array.from({ length: n }, (_, k) => Math.min(38, Math.max(6, ...rows.slice(0, 200).map(r => (r[k] || '').length + 2))));
  const num = w.map((_, k) => { const v = rows.slice(1, 60).map(r => r[k]).filter(Boolean); return v.length > 0 && v.every(x => /^[-+]?[$€£₹]?[\d.,]+%?$/.test(x.trim())); });
  const col = `<colgroup>${w.map(x => `<col style="width:${x}ch">`).join('')}</colgroup>`, tw = w.reduce((a, b) => a + b, 0);
  const tr = (r, t) => '<tr>' + w.map((_, k) => `<${t}${num[k] ? ' class="r"' : ''}>${esc(r[k] || '')}</${t}>`).join('') + '</tr>';
  const chunks = [];
  for (let i = 1; i < Math.max(rows.length, 2); i += 50) {
    const s = `<div class="scroll grid"><table style="width:${tw}ch">${col}${i === 1 ? `<thead>${tr(head, 'th')}</thead>` : ''}<tbody>${rows.slice(i, i + 50).map(r => tr(r, 'td')).join('')}</tbody></table></div>`;
    chunks.push({ k: 'html', s, n: strip(s).length, h: Math.min(50, rows.length - i) + 1 });
  }
  return { chunks, toc: [], wide: true };
}
const cues = s => s.replace(/^\uFEFF?WEBVTT[^\n]*\n/, '').split(/\n\s*\n/).map(b => b.split('\n').filter(l => !/-->/.test(l) && !/^\d+$/.test(l.trim()) && !/^(NOTE|STYLE)/.test(l)).join(' ').replace(/<[^>]+>|\{\\[^}]*\}/g, '').trim()).filter((t, i, a) => t && t !== a[i - 1]);

const MDISH = /^(#{1,6} \S|```|~~~|> |[-*+] \S|\d+\. \S|\|.*\|)/m, MDIN = /\*\*\S|\[[^\]\n]+\]\([^)\n]+\)|`[^`\n]+`/;
export const looksMd = t => { const s = t.slice(0, 20000); return MDISH.test(s) || MDIN.test(s); };
const CODE = new Set('js mjs cjs ts tsx jsx py rs c h cc cpp hpp cxx go java kt swift rb php cs scala sh bash zsh fish ps1 lua zig nim hs ml ex exs erl clj lisp el r jl dart sql css scss less toml yaml yml ini conf cfg env s asm nasm ptx cu cuh cl wgsl glsl hlsl metal wat blood v sv vhd nix vue svelte tex bib diff patch makefile dockerfile cmake xml plist proto graphql'.split(' '));

export function fromText(name, src) {
  src = src.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0003]/g, '');
  const ext = (/\.([^.\/]+)$/.exec(name || '') || [, (name || '').toLowerCase()])[1].toLowerCase();
  const title = (name || '').replace(/^.*[\/\\]/, '').replace(/\.(md|markdown|mdx|txt|text|srt|vtt|csv|tsv)$/i, '');
  const done = (kind, r, t) => ({ title: t || title || firstLine(src), kind, ...r });
  if (ext === 'csv' || ext === 'tsv') return done('table', tableDoc(parseCsv(src, ext === 'tsv' ? '\t' : '')));
  if (ext === 'srt' || ext === 'vtt') { const c = cues(src), p = []; for (let i = 0; i < c.length; i += 8) p.push(c.slice(i, i + 8).join(' ')); return done('transcript', splitTxt(p.join('\n\n'))); }
  if (/^(json|jsonl|ndjson|geojson)$/.test(ext) || (!name && /^\s*[\[{]/.test(src))) {
    try { const o = JSON.parse(src); return done('json', { ...splitCode(JSON.stringify(o, null, 2), 'json'), wide: true }, title || 'json'); } catch { if (name) return done('code', { ...splitCode(src, 'json'), wide: true }); }
  }
  if (CODE.has(ext) && name) return done(ext, { ...splitCode(src, ext), wide: true });
  if (/^(md|markdown|mdx)$/.test(ext) || looksMd(src)) {
    let t = '', by = '';
    const fm = /^---\n([\s\S]{0,4000}?)\n---\n/.exec(src);
    if (fm) { src = src.slice(fm[0].length); t = (/^title:\s*["']?(.+?)["']?\s*$/m.exec(fm[1]) || [])[1]; by = (/^author:\s*["']?(.+?)["']?\s*$/m.exec(fm[1]) || [])[1]; }
    let refs = null;
    if (src.includes(']:')) for (const m of src.matchAll(/^ {0,3}\[([^\]\n]+)\]:\s*<?(\S+?)>?(?:\s|$)/gm)) (refs ||= Object.create(null))[m[1].toLowerCase()] ??= m[2];
    const r = splitMd(src, refs);
    return { ...done('markdown', r, t || (r.toc.find(x => x.l === 1) || {}).t), refs, by };
  }
  return done('text', splitTxt(src));
}
const firstLine = s => { const l = (s.trim().split('\n')[0] || 'untitled').trim(); return l.length > 70 ? l.slice(0, 67).replace(/\s+\S*$/, '') + '…' : l; };

/* ---------- render, and the blood slot ---------- */

let wasm = null;
export function render(c, refs) {
  if (c.k === 'html') return c.s;
  if (c.k === 'code') return `<pre class="file"><code>${hl(c.s, c.lang)}\n</code></pre>`;
  if (c.k === 'txt') return txt(c.s);
  // reference links need the whole document, so those stay on the js path
  return wasm && !refs ? wasm(c.s) : md(c.s, refs);
}

// abi: ichor_md(src_ptr, src_len, out_ptr, out_cap) -> u32 bytes written, or 0xffffffff if it did not fit.
// see engine/blood. any module with these exports works. returns false and stays on js if anything is off.
export async function loadWasm(bytes, scrub = h => h) {
  try {
    const { instance: { exports: e } } = await WebAssembly.instantiate(bytes, {});
    e.__wasm_call_ctors?.();
    const enc = new TextEncoder(), dec = new TextDecoder();
    const run = s => {
      const b = enc.encode(s), cap = b.length * 6 + 4096, ip = e.blood_alloc(b.length || 1, 16) >>> 0, op = e.blood_alloc(cap, 16) >>> 0;
      if (!ip || !op) throw Error('wasm out of memory');
      new Uint8Array(e.memory.buffer).set(b, ip);
      const n = e.ichor_md(ip, b.length, op, cap) >>> 0;
      const h = n === 0xffffffff ? null : dec.decode(new Uint8Array(e.memory.buffer, op, n));
      e.blood_free(ip, b.length || 1); e.blood_free(op, cap);
      return h;
    };
    if (!/<h1[^>]*>ok<\/h1>/.test(run('# ok'))) return false;
    wasm = s => { try { const h = run(s); return h == null ? md(s) : scrub(h); } catch { wasm = null; return md(s); } };
    return true;
  } catch { return false; }
}
export const engineName = () => wasm ? 'blood (wasm)' : 'js';
