import { h, icon, toast, showMenu } from '../ui/ui.js';
import { state, setSetting } from '../lib/state.js';
import { synthesize, loadVoice } from './piper/neural.js';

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
    this.src = null; // natural voice: the passage playing now
    this.busy = false;
    this.cache = new Map();
    this.nvoices = [];
  }

  /** The chosen natural voice, when one is chosen and downloaded. */
  neuralId() {
    const v = state.settings.ttsVoice;
    if (!v?.startsWith('piper:')) return null;
    const id = v.slice(6);
    return this.nvoices.some((x) => x.id === id && x.installed) ? id : null;
  }

  async refreshVoices() {
    try {
      this.nvoices = (await window.shelf.voices?.list()) || [];
    } catch {
      this.nvoices = [];
    }
  }

  get active() {
    return !!this.bar;
  }

  async toggle() {
    if (this.active) return this.stop();
    return this.start();
  }

  async start() {
    await this.refreshVoices();
    const neural = this.neuralId();
    if (!neural && synth) await voicesReady();
    if (!neural && !voices().length) {
      if (this.nvoices.length) {
        // no Windows voice, but a natural one can be downloaded right here
        this.showBar();
        this.renderBar();
        toast('Escolha uma voz natural para baixar (uma vez só).', 'ok', 5000);
        return this.voiceMenu(this.bar.querySelector('.tts-chip.voice'));
      }
      toast('Nenhuma voz instalada. No Windows: Configurações → Hora e idioma → Fala → Adicionar vozes (Português).', 'err', 7000);
      return;
    }
    if (!neural && this.nvoices.some((v) => !v.installed) && !state.settings.ttsNaturalHint) {
      setSetting({ ttsNaturalHint: true });
      toast('Dica: no botão da voz há vozes naturais, bem menos robóticas, para baixar.', 'ok', 7000);
    }
    this.showBar();
    if (await this.loadFirst()) this.play();
  }

  async loadFirst() {
    try {
      this.block = await this.r.ttsFirst();
    } catch (e) {
      console.warn('tts', e);
      this.block = null;
    }
    this.i = 0;
    if (!this.block) {
      toast('Não encontrei texto para ler aqui (o PDF pode ser só imagem).', 'err', 4000);
      this.stop();
      return false;
    }
    return true;
  }

  voice() {
    const list = voices();
    return list.find((v) => v.voiceURI === state.settings.ttsVoice) || list.find((v) => v.lang.startsWith('pt-BR')) || list[0];
  }

  async play() {
    if (!this.block && !(await this.loadFirst())) return;
    this.playing = true;
    this.renderBar();
    // a natural voice paused mid-passage carries on from the same syllable
    if (this.src && this.ctx?.state === 'suspended') {
      this.ctx.resume();
      return;
    }
    this.speak();
  }

  pause() {
    this.playing = false;
    if (this.src && this.ctx) {
      this.ctx.suspend();
      this.renderBar();
      return;
    }
    this.gen++;
    synth?.cancel();
    this.renderBar();
  }

  stopAudio() {
    const s = this.src;
    this.src = null;
    if (s) {
      s.onended = null;
      try {
        s.stop();
      } catch {
        /* never started */
      }
    }
  }

  async speak() {
    const gen = ++this.gen;
    synth?.cancel();
    this.stopAudio();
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
    if (this.neuralId()) return this.speakNeural(gen);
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

  /** Audio for sentence i of the current block (cached, so the next ones can be prepared ahead). */
  clip(i) {
    const id = this.neuralId();
    if (this.cacheFor !== this.block || this.cacheVoice !== id || this.cacheRate !== this.rate) {
      this.cache = new Map();
      this.cacheFor = this.block;
      this.cacheVoice = id;
      this.cacheRate = this.rate;
    }
    const s = this.block?.sentences[i];
    if (!s) return null;
    if (!this.cache.has(i)) {
      const p = synthesize(id, s.text, this.rate);
      p.catch(() => {});
      this.cache.set(i, p);
    }
    for (const k of this.cache.keys()) if (k < i - 1) this.cache.delete(k);
    return this.cache.get(i);
  }

  async speakNeural(gen) {
    const i = this.i;
    await this.block.show(i);
    if (gen !== this.gen || !this.playing) return;
    const ready = this.cacheFor === this.block && this.cache.has(i);
    if (!ready) ((this.busy = true), this.renderBar());
    let clip;
    try {
      clip = await this.clip(i);
    } catch (e) {
      console.warn('natural voice', e);
      if (gen !== this.gen) return;
      this.busy = false;
      toast('Não consegui usar a voz natural; voltei para a voz do Windows.', 'err', 5000);
      setSetting({ ttsVoice: null });
      this.renderBar();
      return this.speak();
    }
    if (this.busy) ((this.busy = false), this.renderBar());
    if (gen !== this.gen || !this.playing) return;
    // prepare what comes next while this one plays
    this.clip(i + 1);
    this.clip(i + 2);
    const ctx = (this.ctx ||= new AudioContext());
    if (ctx.state === 'suspended') await ctx.resume();
    const buf = ctx.createBuffer(1, clip.pcm.length, clip.sampleRate);
    buf.copyToChannel(clip.pcm, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.onended = () => {
      if (this.src !== src) return;
      this.src = null;
      if (gen !== this.gen || !this.playing) return;
      this.i = i + 1;
      this.speak();
    };
    this.src = src;
    src.start(ctx.currentTime + 0.04);
  }

  skip(dir) {
    if (!this.block) return;
    this.stopAudio();
    this.i = Math.max(0, Math.min(this.block.sentences.length, this.i + dir));
    if (this.playing) this.speak();
    else this.block.show(Math.min(this.i, this.block.sentences.length - 1));
  }

  setRate(r) {
    this.rate = r;
    setSetting({ ttsRate: r });
    this.renderBar();
    this.stopAudio();
    if (this.playing) this.speak();
  }

  stop() {
    this.gen++;
    this.playing = false;
    this.busy = false;
    synth?.cancel();
    this.stopAudio();
    this.ctx?.close();
    this.ctx = null;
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
    const nid = this.neuralId();
    const v = nid ? null : this.voice();
    const label = nid ? this.nvoices.find((x) => x.id === nid)?.name : v ? shortName(v) : 'Voz';
    const b = (ic, title, fn, cls = '') => h('button.tts-btn', { title, onclick: fn, class: cls }, icon(ic));
    this.bar.replaceChildren(
      this.busy ? h('span.tts-wave.busy', { title: 'Preparando a voz…' }, h('span.spinner.sm')) : h('span.tts-wave', { class: this.playing ? 'on' : '' }, h('i'), h('i'), h('i'), h('i')),
      b('SkipBack', 'Frase anterior', () => this.skip(-1)),
      this.playing ? b('Pause', 'Pausar (L)', () => this.pause(), 'main') : b('Play', 'Continuar (L)', () => this.play(), 'main'),
      b('SkipForward', 'Próxima frase', () => this.skip(1)),
      h('button.tts-chip', { title: 'Velocidade', onclick: (e) => this.rateMenu(e.currentTarget) }, `${String(this.rate).replace('.', ',')}×`),
      h('button.tts-chip.voice', { title: 'Voz', onclick: (e) => this.voiceMenu(e.currentTarget) }, icon(nid ? 'Sparkles' : 'AudioLines'), h('span', {}, this.dl ? `Baixando ${this.dl.name} ${this.dl.pct}%` : label)),
      b('X', 'Parar leitura', () => this.stop()),
    );
  }

  rateMenu(anchor) {
    showMenu(
      anchor,
      [0.75, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2].map((r) => ({ label: `${String(r).replace('.', ',')}×`, icon: r === this.rate ? 'Check' : null, onClick: () => this.setRate(r) })),
    );
  }

  async voiceMenu(anchor) {
    await this.refreshVoices();
    const nid = this.neuralId();
    const cur = nid ? null : this.voice();
    const choose = (value) => {
      setSetting({ ttsVoice: value });
      this.renderBar();
      this.stopAudio();
      if (this.playing) this.speak();
    };
    const natural = this.nvoices.map((v) => ({
      label: `${v.name} · voz ${v.gender}`,
      icon: v.id === nid ? 'Check' : v.installed ? 'Sparkles' : 'Download',
      hint: v.installed ? '' : this.dl?.id === v.id ? `${this.dl.pct}%` : '≈ 60 MB',
      onClick: () => (v.installed ? choose(`piper:${v.id}`) : this.download(v)),
    }));
    const installed = this.nvoices.filter((v) => v.installed);
    const system = voices().slice(0, 30).map((v) => ({
      label: `${shortName(v)} · ${v.lang}${v.localService ? '' : ' (online)'}`,
      icon: v.voiceURI === cur?.voiceURI ? 'Check' : null,
      onClick: () => choose(v.voiceURI),
    }));
    showMenu(anchor, [
      natural.length && { header: 'Vozes naturais · funcionam sem internet' },
      ...natural,
      installed.length && {
        label: 'Apagar voz baixada',
        icon: 'Trash2',
        submenu: installed.map((v) => ({
          label: v.name,
          onClick: async () => {
            if (v.id === nid) choose(null);
            await window.shelf.voices.remove(v.id);
            await this.refreshVoices();
            this.renderBar();
            toast(`Voz ${v.name} apagada`);
          },
        })),
      },
      natural.length && system.length && { sep: true },
      system.length && { header: 'Vozes do Windows' },
      ...system,
    ]);
  }

  async download(v) {
    if (this.dl) return toast('Espere a outra voz terminar de baixar.');
    this.dl = { id: v.id, name: v.name, pct: 0 };
    this.renderBar();
    const off = window.shelf.voices.onProgress((id, loaded, total) => {
      if (id !== v.id || !this.dl) return;
      this.dl.pct = Math.min(100, Math.round((loaded / total) * 100));
      this.renderBar();
    });
    try {
      await window.shelf.voices.download(v.id);
      await this.refreshVoices();
      setSetting({ ttsVoice: `piper:${v.id}` });
      toast(`Voz ${v.name} pronta`);
      loadVoice(v.id).catch(() => {});
      this.stopAudio();
      if (this.playing) this.speak();
    } catch (e) {
      toast(`Não consegui baixar a voz: ${String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`, 'err', 6000);
    } finally {
      off?.();
      this.dl = null;
      this.renderBar();
    }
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
