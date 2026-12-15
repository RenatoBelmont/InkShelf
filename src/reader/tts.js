import { h, icon, toast, showMenu } from '../ui/ui.js';
import { state, setSetting } from '../lib/state.js';

/**
 * Read aloud for the PDF and EPUB readers, with the system's voices (on
 * Windows: Maria, Daniel, Francisca… for Portuguese). The reader supplies
 * "blocks" of text (a PDF page, an EPUB chapter) split into sentences; each
 * sentence is highlighted while it is spoken and the book follows along.
 *
 * Reader interface:
 *   ttsFirst() → block | null          (starting where the reader is now)
 *   block = { sentences: [{ text }], show(i), clear(), next() → block | null }
 */

const synth = window.speechSynthesis;
/** Characters per utterance: long enough to flow, short enough to resume quickly. */
const CHUNK = 600;
/** Voices that sound less robotic (Windows natural/online voices) come first. */
const quality = (v) => (/natural|neural|online/i.test(v.name) ? 0 : 1);

/** Sentences of a text, with their character offsets. */
export function sentencesOf(text, lang = 'pt') {
  const out = [];
  const seg = new Intl.Segmenter(lang, { granularity: 'sentence' });
  for (const s of seg.segment(text)) {
    const raw = s.segment;
    const lead = raw.length - raw.trimStart().length;
    const t = raw.trim();
    if (!/[\p{L}\p{N}]/u.test(t)) continue;
    // very long "sentences" (lists, tables) are cut at commas/semicolons so the highlight stays useful
    if (t.length > 320) {
      let off = s.index + lead;
      for (const part of t.split(/(?<=[;:,])\s+/)) {
        const at = text.indexOf(part, off);
        out.push({ text: part, start: at, end: at + part.length });
        off = at + part.length;
      }
    } else out.push({ text: t, start: s.index + lead, end: s.index + lead + t.length });
  }
  return out;
}

export function voices() {
  const all = synth?.getVoices() || [];
  const ui = (navigator.language || 'pt-BR').slice(0, 2);
  return [...all].sort((a, b) => {
    const pa = a.lang.startsWith('pt-BR') ? 0 : a.lang.startsWith(ui) ? 1 : 2;
    const pb = b.lang.startsWith('pt-BR') ? 0 : b.lang.startsWith(ui) ? 1 : 2;
    return pa - pb || quality(a) - quality(b) || a.name.localeCompare(b.name);
  });
}

export class ReadAloud {
  constructor(reader) {
    this.r = reader;
    this.block = null;
    this.i = 0;
    this.playing = false;
    this.rate = state.settings.ttsRate || 1;
    this.gen = 0;
    this.bar = null;
  }

  get active() {
    return !!this.bar;
  }

  async toggle() {
    if (this.active) return this.stop();
    return this.start();
  }

  async start() {
    if (!synth) return toast('Este computador não oferece leitura em voz alta.', 'err');
    await voicesReady();
    if (!voices().length) {
      toast('Nenhuma voz instalada. No Windows: Configurações → Hora e idioma → Fala → Adicionar vozes (Português).', 'err', 7000);
      return;
    }
    this.showBar();
    try {
      this.block = await this.r.ttsFirst();
    } catch (e) {
      console.warn('tts', e);
      this.block = null;
    }
    this.i = 0;
    if (!this.block) {
      toast('Não encontrei texto para ler aqui (o PDF pode ser só imagem).', 'err', 4000);
      return this.stop();
    }
    this.play();
  }

  voice() {
    const list = voices();
    return list.find((v) => v.voiceURI === state.settings.ttsVoice) || list.find((v) => v.lang.startsWith('pt-BR')) || list[0];
  }

  play() {
    this.playing = true;
    this.renderBar();
    this.speak();
  }

  pause() {
    this.playing = false;
    this.gen++;
    synth.cancel();
    this.renderBar();
  }

  async speak() {
    const gen = ++this.gen;
    synth.cancel();
    // move on to the next page/chapter when this one is done
    while (this.block && this.i >= this.block.sentences.length) {
      this.block.clear();
      this.block = await this.block.next();
      this.i = 0;
      if (gen !== this.gen) return;
    }
    if (!this.block) {
      this.stop();
      toast('Leitura concluída');
      return;
    }
    // Several sentences go into one utterance: the voice keeps its rhythm
    // instead of stopping after every period, and the word-boundary events
    // move the highlight from sentence to sentence.
    const list = this.block.sentences;
    const first = this.i;
    const starts = [];
    let text = '';
    let j = first;
    while (j < list.length && (j === first || text.length + list[j].text.length < CHUNK)) {
      if (text) text += ' ';
      starts.push(text.length);
      text += list[j].text;
      j++;
    }
    await this.block.show(first);
    if (gen !== this.gen || !this.playing) return;
    const u = new SpeechSynthesisUtterance(text);
    const v = this.voice();
    if (v) ((u.voice = v), (u.lang = v.lang));
    u.rate = this.rate;
    u.onboundary = (e) => {
      if (gen !== this.gen) return;
      let k = 0;
      while (k + 1 < starts.length && starts[k + 1] <= e.charIndex) k++;
      if (first + k !== this.i) {
        this.i = first + k;
        this.block.show(this.i);
      }
    };
    u.onend = () => {
      if (gen !== this.gen || !this.playing) return;
      this.i = j;
      this.speak();
    };
    u.onerror = (e) => {
      if (gen !== this.gen || e.error === 'interrupted' || e.error === 'canceled') return;
      console.warn('tts error', e.error);
      this.i = j;
      this.speak();
    };
    synth.speak(u);
  }

  skip(dir) {
    if (!this.block) return;
    this.i = Math.max(0, Math.min(this.block.sentences.length, this.i + dir));
    if (this.playing) this.speak();
    else this.block.show(Math.min(this.i, this.block.sentences.length - 1));
  }

  setRate(r) {
    this.rate = r;
    setSetting({ ttsRate: r });
    this.renderBar();
    if (this.playing) this.speak();
  }

  stop() {
    this.gen++;
    this.playing = false;
    synth?.cancel();
    this.block?.clear();
    this.block = null;
    this.bar?.remove();
    this.bar = null;
    this.r.root.classList.remove('tts-on');
    this.r.onTtsChange?.(false);
  }

  showBar() {
    if (this.bar) return;
    this.bar = h('div.tts-bar');
    this.r.root.querySelector('.r-stage-wrap')?.append(this.bar);
    this.r.root.classList.add('tts-on');
    this.r.onTtsChange?.(true);
    this.renderBar();
  }

  renderBar() {
    if (!this.bar) return;
    const v = this.voice();
    const b = (ic, title, fn, cls = '') => h('button.tts-btn', { title, onclick: fn, class: cls }, icon(ic));
    this.bar.replaceChildren(
      h('span.tts-wave', { class: this.playing ? 'on' : '' }, h('i'), h('i'), h('i'), h('i')),
      b('SkipBack', 'Frase anterior', () => this.skip(-1)),
      this.playing ? b('Pause', 'Pausar (L)', () => this.pause(), 'main') : b('Play', 'Continuar (L)', () => this.play(), 'main'),
      b('SkipForward', 'Próxima frase', () => this.skip(1)),
      h('button.tts-chip', { title: 'Velocidade', onclick: (e) => this.rateMenu(e.currentTarget) }, `${String(this.rate).replace('.', ',')}×`),
      h('button.tts-chip.voice', { title: 'Voz', onclick: (e) => this.voiceMenu(e.currentTarget) }, icon('AudioLines'), h('span', {}, v ? shortName(v) : 'Voz')),
      b('X', 'Parar leitura', () => this.stop()),
    );
  }

  rateMenu(anchor) {
    showMenu(
      anchor,
      [0.75, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2].map((r) => ({ label: `${String(r).replace('.', ',')}×`, icon: r === this.rate ? 'Check' : null, onClick: () => this.setRate(r) })),
    );
  }

  voiceMenu(anchor) {
    const cur = this.voice();
    const list = voices();
    showMenu(
      anchor,
      list.slice(0, 40).map((v) => ({
        label: `${shortName(v)} · ${v.lang}${v.localService ? '' : ' (online)'}`,
        icon: v === cur ? 'Check' : null,
        onClick: () => {
          setSetting({ ttsVoice: v.voiceURI });
          this.renderBar();
          if (this.playing) this.speak();
        },
      })),
    );
  }
}

const shortName = (v) => v.name.replace(/^Microsoft\s+/i, '').replace(/\s+-\s+.*$/, '').replace(/\s*\(.*\)$/, '');

function voicesReady() {
  if (synth.getVoices().length) return Promise.resolve();
  return new Promise((res) => {
    const t = setTimeout(res, 1500);
    synth.addEventListener('voiceschanged', () => (clearTimeout(t), res()), { once: true });
  });
}

/**
 * Sentence ranges over the text nodes of a DOM subtree, starting at an
 * optional (node, offset). Returns [{ text, range }].
 */
export function domSentences(root, from = null, lang = 'pt') {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest('script,style,noscript,rt') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const nodes = [];
  let text = '';
  let lastBlock = null;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const blk = n.parentElement?.closest('p,div,li,h1,h2,h3,h4,h5,h6,blockquote,td,th,pre,section,article,dt,dd,figcaption,tr');
    // a sentence never runs across paragraphs (titles have no final period)
    if (lastBlock && blk !== lastBlock) text += /[.!?…:;]\s*$/.test(text) ? '\u2029' : '.\u2029';
    lastBlock = blk;
    nodes.push({ n, at: text.length });
    text += n.data;
  }
  if (!nodes.length) return [];
  let startAt = 0;
  if (from?.node) {
    const hit = from.node.nodeType === 3 ? nodes.find((x) => x.n === from.node) : null;
    if (hit) startAt = hit.at + from.offset;
    else {
      const first = nodes.find((x) => from.node.contains?.(x.n) || from.node.compareDocumentPosition(x.n) & Node.DOCUMENT_POSITION_FOLLOWING);
      startAt = first ? first.at : 0;
    }
  }
  const at = (pos) => {
    let lo = 0;
    let hi = nodes.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (nodes[mid].at <= pos) lo = mid;
      else hi = mid - 1;
    }
    const x = nodes[lo];
    return { node: x.n, offset: Math.max(0, Math.min(x.n.data.length, pos - x.at)) };
  };
  const out = [];
  for (const s of sentencesOf(text, lang)) {
    if (s.end <= startAt) continue;
    const clean = s.text.replace(/\u2029/g, ' ').trim();
    if (!/[\p{L}\p{N}]/u.test(clean)) continue;
    try {
      const a = at(Math.max(s.start, startAt));
      const b = at(s.end - (text[s.end - 1] === '\u2029' ? 1 : 0));
      const range = doc.createRange();
      range.setStart(a.node, a.offset);
      range.setEnd(b.node, b.offset);
      out.push({ text: clean.replace(/^\.\s*/, ''), range });
    } catch {
      /* text moved under us */
    }
  }
  return out;
}
