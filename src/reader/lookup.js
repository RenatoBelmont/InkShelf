// Dictionary / translation card for the readers' selection toolbar.
import { h, icon, popover, closeMenu, toast } from '../ui/ui.js';
import { state, setSetting } from '../lib/state.js';

const LANGS = { pt: 'Português', 'pt-BR': 'Português', en: 'Inglês', es: 'Espanhol', fr: 'Francês', it: 'Italiano', de: 'Alemão' };
const TARGETS = ['pt-BR', 'en', 'es', 'fr', 'it', 'de'];

export const isWord = (t) => {
  const s = String(t || '').trim();
  return s.length > 0 && s.length <= 40 && s.split(/\s+/).length <= 3 && /\p{L}/u.test(s);
};

function speak(text, lang) {
  const synth = window.speechSynthesis;
  if (!synth) return;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang === 'pt' ? 'pt-BR' : lang;
  const v = synth.getVoices().find((x) => x.lang.toLowerCase().startsWith(u.lang.toLowerCase().slice(0, 2)));
  if (v) u.voice = v;
  synth.speak(u);
}

const googleUrl = (text, to = 'pt') => `https://translate.google.com/?sl=auto&tl=${to.slice(0, 2)}&op=translate&text=${encodeURIComponent(text.slice(0, 4000))}`;
const ext = (url) => window.shelf.file.openExternal(url);

function card(anchor, ...children) {
  const el = h('div.lk-card', {}, ...children);
  popover(anchor, el, { className: 'lk-menu' });
  return el;
}

const loading = (label) => h('div.lk-loading', {}, h('div.spinner'), label);

/** anchor: {x, y} point under the selection. */
export async function showDefinition(anchor, raw) {
  const word = raw.trim();
  const body = h('div.lk-body', {}, loading('Procurando no dicionário…'));
  const el = card(anchor, body);
  const r = await window.shelf.lookup.define(word);
  if (!el.isConnected) return;
  if (!r.ok) {
    body.replaceChildren(h('div.lk-err', {}, icon('WifiOff'), h('div', {}, h('b', {}, 'Não consegui consultar o dicionário.'), h('small', {}, r.error))),
      footer(word, { anchor }));
    return;
  }
  const head = h('div.lk-head', {},
    h('div.lk-word', {}, r.word),
    h('button.icon-btn.sm', { title: 'Ouvir', onclick: () => speak(r.word, r.langs[0]?.lang === 'Inglês' ? 'en' : 'pt') }, icon('Volume2')),
  );
  if (!r.langs.length) {
    body.replaceChildren(head, h('p.lk-none', {}, 'Não encontrei esta palavra no Wikcionário.'), footer(word, { url: r.url, anchor }));
    return;
  }
  const blocks = [];
  const main = r.langs[0];
  const senses = (lang, list) => list.map((s) => h('div.lk-sense', {},
    h('div.lk-pos', {}, s.pos, lang ? h('span', {}, lang) : null),
    h('ol', {}, s.defs.map((d) => h('li', {}, d.text, d.example ? h('em', {}, d.example) : null)))));
  blocks.push(...senses(main.lang !== 'Português' ? main.lang : null, main.senses));
  if (r.lemma) {
    blocks.push(h('div.lk-lemma', {}, 'Forma de ', h('b', {}, r.lemma.word)), ...senses(null, r.lemma.senses));
  }
  const others = r.langs.slice(1).filter((l) => l.lang !== main.lang).slice(0, 2);
  if (others.length) blocks.push(h('details.lk-more', {}, h('summary', {}, `Também em ${others.map((l) => l.lang).join(', ')}`), others.flatMap((l) => senses(l.lang, l.senses.slice(0, 2)))));
  body.replaceChildren(head, h('div.lk-scroll', {}, blocks), footer(word, { url: r.url, anchor }));
}

export async function showTranslation(anchor, raw, to) {
  const text = raw.replace(/\s+/g, ' ').trim();
  const body = h('div.lk-body', {}, loading('Traduzindo…'));
  const el = card(anchor, body);
  to ||= state.settings.translateTo || undefined;
  const r = await window.shelf.lookup.translate(text, { to });
  if (!el.isConnected) return;
  if (!r.ok) {
    body.replaceChildren(
      h('div.lk-err', {}, icon(r.code === 'quota' ? 'Hourglass' : 'WifiOff'), h('div', {}, h('b', {}, 'Não consegui traduzir agora.'), h('small', {}, r.error))),
      h('button.btn.sm.coral', { onclick: () => ext(googleUrl(text, to || 'pt')) }, icon('ExternalLink'), 'Abrir no Google Tradutor'),
    );
    return;
  }
  const sel = h('select.lk-to', {
    onchange: (e) => {
      const v = e.target.value;
      if (r.from === 'pt' ? v !== 'pt-BR' : true) setSetting({ translateTo: v === 'pt-BR' ? null : v });
      showTranslation(anchor, raw, v);
    },
  }, TARGETS.filter((t) => t.slice(0, 2) !== r.from).map((t) => h('option', { value: t, selected: t === r.to }, LANGS[t])));
  body.replaceChildren(
    h('div.lk-langs', {}, h('span.lk-chip', {}, LANGS[r.from] || r.from), icon('ArrowRight'), sel),
    h('div.lk-src', {}, text.length > 220 ? text.slice(0, 220) + '…' : text),
    h('div.lk-tr', {}, r.text),
    h('div.lk-foot', {},
      h('button.icon-btn.sm', { title: 'Ouvir', onclick: () => speak(r.text, r.to.slice(0, 2)) }, icon('Volume2')),
      h('button.icon-btn.sm', { title: 'Copiar tradução', onclick: () => navigator.clipboard.writeText(r.text).then(() => toast('Tradução copiada')) }, icon('Copy')),
      isWord(text) ? h('button.lk-link', { onclick: () => showDefinition(anchor, text) }, icon('BookA'), 'Dicionário') : null,
      h('span.lk-via', {}, 'MyMemory'),
      h('button.lk-link', { title: 'Abrir no Google Tradutor', onclick: () => ext(googleUrl(text, r.to)) }, icon('ExternalLink')),
    ),
  );
}

function footer(word, { url, anchor }) {
  return h('div.lk-foot', {},
    anchor ? h('button.lk-link', { onclick: () => showTranslation(anchor, word) }, icon('Languages'), 'Traduzir') : null,
    h('span.lk-via', {}, 'Wikcionário'),
    h('button.lk-link', { title: 'Abrir no Wikcionário', onclick: () => ext(url || `https://pt.wiktionary.org/wiki/${encodeURIComponent(word)}`) }, icon('ExternalLink')),
  );
}

export { closeMenu };
