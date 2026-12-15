// Dictionary (pt.wiktionary.org, which explains words of many languages in Portuguese)
// and translation (MyMemory) for the readers' selection toolbar.
import { net } from 'electron';

const UA = 'InkShelf/1.0 (desktop reader)';
const cache = new Map();

const decode = (s) =>
  s.replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
const text = (html) => decode(String(html).replace(/<(style|script|sup)[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

async function getJson(url, { json429 = false } = {}) {
  const r = await net.fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
  if (r.status === 429 && json429) return r.json().catch(() => ({ responseStatus: 429 }));
  if (r.status === 429) throw new Error('O serviço está ocupado. Tente de novo em alguns segundos.');
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

/** Splits `html` at top-level <tag>…</tag> pairs (handles nesting). */
function topLevel(html, tag) {
  const out = [];
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
  let depth = 0;
  let start = -1;
  for (let m; (m = re.exec(html));) {
    if (!m[1]) {
      if (depth === 0) start = m.index + m[0].length;
      depth++;
    } else if (depth > 0) {
      depth--;
      if (depth === 0 && start >= 0) out.push(html.slice(start, m.index));
    }
  }
  return out;
}

/** Content of the first top-level <ol> in html. */
function firstList(html) {
  const i = html.search(/<ol\b/i);
  if (i < 0) return null;
  return topLevel(html.slice(i), 'ol')[0] ?? null;
}

async function wiktionary(word) {
  const url = `https://pt.wiktionary.org/w/api.php?action=parse&page=${encodeURIComponent(word)}&prop=text&format=json&formatversion=2&redirects=1&disableeditsection=1&origin=*`;
  let j;
  try {
    j = await getJson(url);
  } catch (e) {
    if (!/ocupado/.test(e.message)) throw e;
    await new Promise((r) => setTimeout(r, 2500)); // rate limited: one more try
    j = await getJson(url);
  }
  if (j.error) return null;
  const html = j.parse?.text || '';
  // language sections start at <h1>
  const langs = [];
  const parts = html.split(/<div class="mw-heading mw-heading1">/i).slice(1);
  for (const part of parts) {
    const lang = text(/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(part)?.[1] || '');
    const senses = [];
    const heads = [...part.matchAll(/<div class="mw-heading mw-heading[2-4]">\s*<h[2-4][^>]*>([\s\S]*?)<\/h[2-4]>/gi)];
    heads.forEach((hm, k) => {
      const pos = text(hm[1]);
      if (/^(etimologia|pronúncia|tradução|traduções|ver também|sinônimos|antônimos|referências|anagramas|fontes?|conjugação|expressões|termos derivados|notas?|cognatos|divisão silábica|descendentes|verbetes derivados|homófonos|parônimos|galeria)/i.test(pos)) return;
      const body = part.slice(hm.index + hm[0].length, heads[k + 1]?.index ?? part.length);
      const ol = firstList(body);
      if (!ol) return;
      const defs = [];
      let lemma = null;
      for (const li of topLevel(ol, 'li')) {
        const clean = li.replace(/<(ul|dl|ol)\b[\s\S]*$/i, ''); // drop examples / sub-lists
        const t = text(clean);
        if (!t) continue;
        const ex = /<dd\b[^>]*>([\s\S]*?)<\/dd>/i.exec(li) || /<ul\b[^>]*>\s*<li\b[^>]*>([\s\S]*?)<\/li>/i.exec(li);
        defs.push({ text: t, example: ex ? text(ex[1]).slice(0, 220) : null });
        if (!lemma && (/^forma/i.test(pos) || /^(\S+ pessoa|particípio|gerúndio|plural|feminino|masculino|diminutivo|aumentativo|superlativo|infinitivo|passado|presente)\b/i.test(t))) {
          const links = [...clean.matchAll(/<a\b[^>]*href="\/wiki\/([^"#?]+)[^"]*"[^>]*>/g)].map((x) => decodeURIComponent(x[1]).replace(/_/g, ' '));
          lemma = links.filter((l) => !/:/.test(l)).pop() || /(?:verbo|de|do|da)\s+(?:\(to\)\s+)?([\p{L}-]+)\W*$/u.exec(t)?.[1] || null;
        }
        if (defs.length >= 6) break;
      }
      if (defs.length) senses.push({ pos, defs, lemma });
    });
    if (senses.length) langs.push({ lang, senses });
  }
  return langs.length ? { word: j.parse.title, langs } : null;
}

export async function define(raw) {
  const word = String(raw || '').trim().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  if (!word) return null;
  const key = 'd:' + word;
  if (cache.has(key)) return cache.get(key);
  let r = await wiktionary(word);
  if (!r && word !== word.toLowerCase()) r = await wiktionary(word.toLowerCase());
  if (r) {
    // inflected form ("correu"): also bring the main entry ("correr")
    const main = r.langs[0];
    const lemma = main.senses.find((s) => s.lemma)?.lemma;
    if (lemma && lemma.toLowerCase() !== r.word.toLowerCase()) {
      try {
        const l = await wiktionary(lemma);
        const same = l?.langs.find((x) => x.lang === main.lang);
        if (same) r.lemma = { word: l.word, lang: same.lang, senses: same.senses.slice(0, 3) };
      } catch { /* only the form */ }
    }
  }
  r = r || { word, langs: [] };
  r.url = `https://pt.wiktionary.org/wiki/${encodeURIComponent(r.word)}`;
  cache.set(key, r);
  return r;
}

// ---------- translation ----------
const STOP = {
  pt: ['de', 'que', 'não', 'uma', 'para', 'com', 'os', 'do', 'da', 'em', 'é', 'você', 'ele', 'ela', 'mas', 'como', 'muito', 'são', 'está', 'foi', 'ao', 'nas', 'pelo', 'também', 'ção', 'isso'],
  en: ['the', 'and', 'of', 'to', 'is', 'that', 'it', 'was', 'for', 'with', 'he', 'she', 'you', 'this', 'are', 'not', 'but', 'have', 'from', 'they', 'his', 'her', 'be', 'at', 'on'],
  es: ['el', 'la', 'que', 'de', 'y', 'los', 'las', 'del', 'por', 'una', 'con', 'no', 'es', 'para', 'pero', 'muy', 'está', 'como', 'su', 'lo', 'yo', 'también', 'ción'],
  fr: ['le', 'la', 'les', 'et', 'des', 'est', 'une', 'que', 'dans', 'pour', 'pas', 'qui', 'sur', 'avec', 'il', 'elle', 'je', 'vous', 'nous', 'du', 'au', 'ce'],
  it: ['il', 'di', 'che', 'e', 'la', 'per', 'non', 'una', 'sono', 'del', 'della', 'con', 'gli', 'è', 'anche', 'questo', 'ma', 'come', 'nel', 'lo'],
  de: ['der', 'die', 'und', 'das', 'ist', 'nicht', 'ein', 'eine', 'zu', 'mit', 'den', 'auf', 'ich', 'sie', 'es', 'sich', 'von', 'auch', 'dem', 'wir'],
};

export function detectLang(s) {
  const words = String(s).toLowerCase().match(/\p{L}+/gu) || [];
  let best = 'pt';
  let bestScore = 0;
  for (const [lang, list] of Object.entries(STOP)) {
    const set = new Set(list);
    let score = words.reduce((n, w) => n + (set.has(w) ? 1 : 0), 0);
    if (lang === 'pt' && /[ãõç]/.test(s)) score += 2;
    if (lang === 'es' && /[ñ¿¡]/.test(s)) score += 2;
    if (lang === 'de' && /[äöüß]/.test(s)) score += 2;
    if (lang === 'fr' && /[èêàù]|\b(l|d|qu)'/.test(s)) score += 1;
    if (score > bestScore) { best = lang; bestScore = score; }
  }
  return best;
}

function pieces(s, max = 450) {
  const out = [];
  let cur = '';
  for (const part of s.match(/[^.!?;\n]+[.!?;\n]*\s*/g) || [s]) {
    if (cur && cur.length + part.length > max) { out.push(cur); cur = ''; }
    if (part.length > max) { for (let i = 0; i < part.length; i += max) out.push(part.slice(i, i + max)); continue; }
    cur += part;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

export async function translate(raw, { from, to } = {}) {
  const src = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 3000);
  if (!src) return null;
  from = from || detectLang(src);
  to = to || (from === 'pt' ? 'en' : 'pt-BR');
  if (from === to.slice(0, 2)) to = from === 'pt' ? 'en' : 'pt-BR';
  const key = `t:${from}:${to}:${src}`;
  if (cache.has(key)) return cache.get(key);
  const out = [];
  for (const p of pieces(src)) {
    const j = await getJson(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(p)}&langpair=${from}|${to}`, { json429: true });
    if (j.responseStatus === 429 || /MYMEMORY WARNING/i.test(j.responseData?.translatedText || '')) {
      const e = new Error('O limite diário gratuito de traduções acabou.');
      e.code = 'quota';
      throw e;
    }
    if (+j.responseStatus !== 200) throw new Error(j.responseDetails || 'tradução indisponível');
    out.push(decode(j.responseData.translatedText || ''));
  }
  const r = { from, to, text: out.join(' ').replace(/\s+/g, ' ').trim() };
  cache.set(key, r);
  return r;
}
