// Reading aids for PDFs and EPUBs: a ruler that follows the line, speed reading
// (one word at a time), PDF pages shown as plain reflowed text, and fonts made
// for easier reading (OpenDyslexic, Atkinson Hyperlegible, Lexend).
import { h, icon, showMenu, toast } from '../ui/ui.js';
import { state, setSetting } from '../lib/state.js';

export const READ_FONTS = [
  ['OpenDyslexic', 'OpenDyslexic', 'Letras com base pesada, para dislexia'],
  ['Atkinson Hyperlegible', 'Atkinson Hyperlegible', 'Letras bem distintas, para baixa visão'],
  ['Lexend', 'Lexend', 'Mais espaçada, para ler com fluidez'],
];

const FACES = [
  ['OpenDyslexic', 'opendyslexic-latin-400-normal', 400, 'normal'],
  ['OpenDyslexic', 'opendyslexic-latin-700-normal', 700, 'normal'],
  ['OpenDyslexic', 'opendyslexic-latin-400-italic', 400, 'italic'],
  ['Atkinson Hyperlegible', 'atkinson-hyperlegible-latin-400-normal', 400, 'normal'],
  ['Atkinson Hyperlegible', 'atkinson-hyperlegible-latin-ext-400-normal', 400, 'normal', 'U+0100-024F'],
  ['Atkinson Hyperlegible', 'atkinson-hyperlegible-latin-700-normal', 700, 'normal'],
  ['Atkinson Hyperlegible', 'atkinson-hyperlegible-latin-400-italic', 400, 'italic'],
  ['Lexend', 'lexend-latin-400-normal', 400, 'normal'],
  ['Lexend', 'lexend-latin-ext-400-normal', 400, 'normal', 'U+0100-024F'],
  ['Lexend', 'lexend-latin-700-normal', 700, 'normal'],
];

/** @font-face rules with absolute addresses, so they also work inside EPUB pages. */
export function readingFontCss() {
  const base = new URL('./fonts/read/', location.href).href;
  return FACES.map(([fam, file, w, st, range]) => `@font-face{font-family:'${fam}';src:url('${base}${file}.woff2') format('woff2');font-weight:${w};font-style:${st};font-display:swap;${range ? `unicode-range:${range};` : ''}}`).join('\n');
}

export function ensureReadingFonts(doc = document) {
  if (doc.getElementById('inkshelf-readfonts')) return;
  const st = doc.createElement('style');
  st.id = 'inkshelf-readfonts';
  st.textContent = readingFontCss();
  (doc.head || doc.documentElement).append(st);
}

// ---------------------------------------------------------------- menu
export function aidsMenu(r, anchor) {
  const pdf = !!r.pdf;
  const rh = state.settings.rulerSize || 'md';
  showMenu(
    anchor,
    [
      { header: 'Ajudas de leitura' },
      { label: 'Régua de leitura', hint: 'R', icon: r.ruler?.on ? 'Check' : 'Ruler', onClick: () => toggleRuler(r) },
      {
        label: 'Altura da régua',
        icon: 'MoveVertical',
        submenu: [
          ['sm', 'Uma linha'],
          ['md', 'Duas linhas'],
          ['lg', 'Um parágrafo'],
        ].map(([id, label]) => ({ label, icon: rh === id ? 'Check' : 'Dot', onClick: () => (setSetting({ rulerSize: id }), r.ruler?.size(), r.ruler?.on || toggleRuler(r)) })),
      },
      { label: 'Leitura dinâmica (uma palavra por vez)…', icon: 'Zap', onClick: () => openSpeedReader(r) },
      pdf ? { label: r.reflow ? 'Voltar às páginas do PDF' : 'Ver como texto corrido', icon: r.reflow ? 'Check' : 'WrapText', onClick: () => toggleReflow(r) } : null,
      pdf && !r.reflow ? null : { sep: true },
      pdf && !r.reflow ? null : { header: 'Letra para leitura' },
      ...(pdf && !r.reflow
        ? []
        : [['', 'Padrão']].concat(READ_FONTS).map(([fam, label]) => ({
            label,
            labelStyle: fam ? { fontFamily: `'${fam}'` } : null,
            icon: (r.readFont?.() || '') === fam ? 'Check' : 'Dot',
            onClick: () => r.setReadFont?.(fam),
          }))),
      pdf && !r.reflow ? null : { label: 'Letras mais espaçadas', icon: state.settings.readSpacing ? 'Check' : 'Dot', onClick: () => (setSetting({ readSpacing: !state.settings.readSpacing }), r.applyReadSpacing?.()) },
    ].filter(Boolean),
    { align: 'end' },
  );
}

// ---------------------------------------------------------------- ruler
const RULER_H = { sm: 40, md: 64, lg: 120 };

export function toggleRuler(r) {
  r.ruler ||= new Ruler(r);
  r.ruler.toggle();
  toast(r.ruler.on ? 'Régua ligada: ela acompanha o mouse (↑ e ↓ também movem)' : 'Régua desligada', 'info', 2200);
}

class Ruler {
  constructor(r) {
    this.r = r;
    this.wrap = r.stage.parentElement;
    this.el = h('div.r-ruler');
    this.y = this.wrap.clientHeight / 3;
    this.on = false;
    this.move = (e) => this.on && this.at(e.clientY - this.wrap.getBoundingClientRect().top);
    this.wrap.addEventListener('pointermove', this.move, { capture: true, passive: true });
    this.size();
  }

  size() {
    this.h = RULER_H[state.settings.rulerSize || 'md'];
    this.el.style.height = this.h + 'px';
    this.at(this.y);
  }

  toggle(force) {
    this.on = force ?? !this.on;
    if (this.on) this.wrap.append(this.el);
    else this.el.remove();
    this.r.root.classList.toggle('ruler-on', this.on);
  }

  /** y inside the stage, in pixels: the band is centred on it. */
  at(y) {
    this.y = Math.max(this.h / 2, Math.min(this.wrap.clientHeight - this.h / 2, y));
    this.el.style.transform = `translateY(${Math.round(this.y - this.h / 2)}px)`;
  }

  /** Mouse moves inside an EPUB page (an iframe) report here. */
  fromFrame(e, frame) {
    if (!this.on || !frame) return;
    const fr = frame.getBoundingClientRect();
    this.at(e.clientY + fr.top - this.wrap.getBoundingClientRect().top);
  }

  step(dir) {
    this.at(this.y + dir * this.h * 0.8);
  }

  destroy() {
    this.wrap.removeEventListener('pointermove', this.move, { capture: true });
    this.el.remove();
  }
}

// ---------------------------------------------------------------- speed reading
const ORP = (len) => (len <= 1 ? 0 : len <= 5 ? 1 : len <= 9 ? 2 : len <= 13 ? 3 : 4);

export async function openSpeedReader(r) {
  if (r.speed) return;
  if (r.tts?.active) r.tts.stop?.();
  let wpm = state.settings.rsvpWpm || 300;
  let block = null;
  let words = []; // [{ w, s }] s = sentence index in the block
  let wi = 0;
  let playing = false;
  let timer = null;
  let shownSentence = -1;

  const left = h('span.rs-l');
  const pivot = h('span.rs-p');
  const right = h('span.rs-r');
  const line = h('div.rs-line');
  const speed = h('b', {}, `${wpm}`);
  const playBtn = h('button.rs-play', { title: 'Ler / pausar (espaço)', onclick: () => (playing ? pause() : play()) }, icon('Play'));
  const where = h('small.rs-where');
  const panel = h(
    'div.rsvp',
    { tabindex: 0 },
    h('div.rs-top', {}, h('span', {}, icon('Zap'), 'Leitura dinâmica'), where, h('button.rs-x', { title: 'Fechar (Esc)', onclick: () => close() }, icon('X'))),
    h('div.rs-stage', {}, h('i.rs-tick.t'), h('div.rs-word', {}, left, pivot, right), h('i.rs-tick.b')),
    line,
    h(
      'div.rs-ctl',
      {},
      h('button.rs-btn', { title: 'Frase anterior (←)', onclick: () => jumpSentence(-1) }, icon('Rewind')),
      playBtn,
      h('button.rs-btn', { title: 'Próxima frase (→)', onclick: () => jumpSentence(1) }, icon('FastForward')),
      h('div.rs-speed', {}, h('button.rs-btn.sm', { title: 'Mais devagar (↓)', onclick: () => setWpm(wpm - 25) }, icon('Minus')), h('span', {}, speed, ' palavras/min'), h('button.rs-btn.sm', { title: 'Mais rápido (↑)', onclick: () => setWpm(wpm + 25) }, icon('Plus'))),
    ),
    h('p.rs-hint', {}, 'Olhe para a letra vermelha: os olhos ficam parados e as palavras vêm até você. Espaço pausa, setas mudam de frase e de velocidade.'),
  );
  const fam = r.readFont?.() || state.settings.readFont;
  if (fam) panel.style.setProperty('--rs-font', `'${fam}', sans-serif`);
  r.speed = { close: () => close() };
  r.stage.parentElement.append(panel);
  panel.focus();

  const setWpm = (v) => {
    wpm = Math.max(100, Math.min(1000, Math.round(v / 25) * 25));
    speed.textContent = wpm;
    setSetting({ rsvpWpm: wpm });
  };

  const load = async (b) => {
    block = b;
    words = [];
    if (!block) return;
    block.sentences.forEach((s, si) => s.text.split(/\s+/).filter(Boolean).forEach((w) => words.push({ w, s: si })));
    wi = 0;
    shownSentence = -1;
  };

  const show = () => {
    const cur = words[wi];
    if (!cur) return;
    const w = cur.w;
    const core = w.replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, '');
    const lead = w.indexOf(core.charAt(0));
    const p = Math.max(0, lead) + ORP(core.length || w.length);
    left.textContent = w.slice(0, p);
    pivot.textContent = w.charAt(p);
    right.textContent = w.slice(p + 1);
    if (cur.s !== shownSentence) {
      shownSentence = cur.s;
      line.textContent = block.sentences[cur.s].text;
      block.show?.(cur.s);
      where.textContent = r.pageLabel?.textContent || '';
    }
  };

  const delay = (w) => {
    let ms = 60000 / wpm;
    if (/[.!?…]["»”)]*$/.test(w)) ms *= 2.3;
    else if (/[,;:—–]["»”)]*$/.test(w)) ms *= 1.6;
    if (w.length > 8) ms *= 1 + (w.length - 8) * 0.06;
    return ms;
  };

  const tick = async () => {
    if (!playing) return;
    if (wi >= words.length) {
      block?.clear?.();
      await load(await block?.next?.());
      if (!words.length) {
        pause();
        line.textContent = 'Fim do texto.';
        return;
      }
    }
    show();
    const w = words[wi].w;
    wi++;
    timer = setTimeout(tick, delay(w));
  };

  const play = () => {
    if (!words.length) return;
    playing = true;
    playBtn.replaceChildren(icon('Pause'));
    tick();
  };
  const pause = () => {
    playing = false;
    clearTimeout(timer);
    playBtn.replaceChildren(icon('Play'));
  };

  const jumpSentence = (dir) => {
    const cur = words[Math.max(0, Math.min(words.length - 1, wi - 1))]?.s ?? 0;
    const target = Math.max(0, Math.min(block.sentences.length - 1, cur + dir));
    wi = words.findIndex((x) => x.s === target);
    if (wi < 0) wi = 0;
    show();
    wi++;
  };

  const close = () => {
    pause();
    block?.clear?.();
    panel.remove();
    r.speed = null;
    r.stage.focus({ preventScroll: true });
  };

  panel.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') close();
    else if (e.key === ' ') (e.preventDefault(), playing ? pause() : play());
    else if (e.key === 'ArrowLeft') (e.preventDefault(), jumpSentence(-1));
    else if (e.key === 'ArrowRight') (e.preventDefault(), jumpSentence(1));
    else if (e.key === 'ArrowUp') (e.preventDefault(), setWpm(wpm + 25));
    else if (e.key === 'ArrowDown') (e.preventDefault(), setWpm(wpm - 25));
  });

  line.textContent = 'Preparando o texto…';
  try {
    await load(await r.ttsFirst());
  } catch (e) {
    console.warn(e);
  }
  if (!words.length) {
    line.textContent = 'Não encontrei texto a partir desta página' + (r.pdf ? ' (se for um PDF escaneado, use “Reconhecer texto”).' : '.');
    return;
  }
  show();
  wi = 0;
  line.textContent = block.sentences[0].text;
}

// ---------------------------------------------------------------- PDF as reflowed text
export async function toggleReflow(r) {
  if (r.reflow) {
    r.reflow.el.remove();
    r.reflow = null;
    r.root.classList.remove('reflow-on');
    r.onPageChange = null;
    r.readFont = r.setReadFont = r.applyReadSpacing = null;
    return;
  }
  ensureReadingFonts();
  const body = h('article.rf-body');
  const size = h('b', {}, '');
  const el = h(
    'div.reflow',
    {},
    h(
      'div.rf-bar',
      {},
      h('span.rf-title', {}, icon('WrapText'), 'Texto corrido'),
      h('div.rf-size', {}, h('button.rs-btn.sm', { title: 'Letra menor', onclick: () => setSize(-2) }, icon('Minus')), size, h('button.rs-btn.sm', { title: 'Letra maior', onclick: () => setSize(2) }, icon('Plus'))),
      h('button.btn.sm.raised', { onclick: () => toggleReflow(r) }, icon('FileText'), 'Ver páginas'),
    ),
    h('div.rf-scroll', {}, body),
  );
  const setSize = (d) => {
    const v = Math.max(14, Math.min(40, (state.settings.reflowSize || 20) + d));
    setSetting({ reflowSize: v });
    apply();
  };
  const apply = () => {
    const v = state.settings.reflowSize || 20;
    size.textContent = v + ' px';
    el.style.setProperty('--rf-size', v + 'px');
    el.style.setProperty('--rf-font', state.settings.readFont ? `'${state.settings.readFont}', var(--font-ui)` : "Literata, Georgia, serif");
    el.classList.toggle('spaced', !!state.settings.readSpacing);
  };
  r.reflow = { el, apply };
  r.readFont = () => state.settings.readFont || '';
  r.setReadFont = (fam) => (setSetting({ readFont: fam }), apply());
  r.applyReadSpacing = apply;
  apply();
  r.stage.parentElement.append(el);
  r.root.classList.add('reflow-on');
  const render = async (n) => {
    const token = (r.reflow.token = {});
    // in two-page view both pages of the spread are shown
    const nums = r.mode === 'spread' ? r.spreadOf(n).filter(Boolean) : [n];
    const parts = await Promise.all(nums.map((k) => pageHtml(r, k)));
    if (!r.reflow || r.reflow.token !== token) return;
    const first = nums[0];
    const last = nums[nums.length - 1];
    body.replaceChildren(
      ...nums.flatMap((k, i) => [
        h('div.rf-page', {}, `Página ${k} de ${r.n}`),
        h('div', { html: parts[i] || '<p class="rf-empty">Esta página não tem texto. Se for escaneada, use “Reconhecer texto (OCR)”.</p>' }),
      ]),
      h(
        'div.rf-nav',
        {},
        first > 1 ? h('button.btn.sm.raised', { onclick: () => r.prev() }, icon('ChevronLeft'), 'Anterior') : h('span'),
        last < r.n ? h('button.btn.sm.coral', { onclick: () => r.next() }, 'Próxima', icon('ChevronRight')) : h('span'),
      ),
    );
    el.querySelector('.rf-scroll').scrollTop = 0;
  };
  r.onPageChange = (n) => render(n);
  render(r.current || 1);
}

/** One PDF page's text as paragraphs and headings, rebuilt from where the words sit. */
async function pageHtml(r, n) {
  const page = await r.pdf.getPage(n);
  const tc = await page.getTextContent();
  const lines = [];
  let cur = null;
  for (const it of tc.items) {
    if (typeof it.str !== 'string') continue;
    const y = it.transform[5];
    const hgt = Math.abs(it.transform[3]) || it.height || 10;
    if (!cur || Math.abs(y - cur.y) > hgt * 0.5) {
      if (cur && cur.text.trim()) lines.push(cur);
      cur = { y, x: it.transform[4], h: hgt, text: '' };
    }
    cur.text += it.str;
    cur.h = Math.max(cur.h, hgt);
    if (it.hasEOL) {
      if (cur.text.trim()) lines.push(cur);
      cur = null;
    }
  }
  if (cur?.text.trim()) lines.push(cur);
  if (!lines.length) return '';
  const sorted = lines.map((l) => l.h).sort((a, b) => a - b);
  const bodyH = sorted[Math.floor(sorted.length / 2)];
  const gaps = [];
  for (let i = 1; i < lines.length; i++) gaps.push(Math.abs(lines[i - 1].y - lines[i].y));
  const gs = gaps.filter((g) => g > 0).sort((a, b) => a - b);
  const lineGap = gs[Math.floor(gs.length / 2)] || bodyH * 1.2;
  const minX = Math.min(...lines.map((l) => l.x));
  const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const out = [];
  let para = '';
  let prev = null;
  const flush = () => {
    if (para.trim()) out.push(`<p>${esc(para.trim())}</p>`);
    para = '';
  };
  for (const l of lines) {
    const text = l.text.replace(/\s+/g, ' ').trim();
    // a lone page number at the top or bottom
    if (/^\d{1,4}$/.test(text) && (l === lines[0] || l === lines[lines.length - 1])) continue;
    if (l.h > bodyH * 1.25 && text.length < 160) {
      flush();
      out.push(`<h3>${esc(text)}</h3>`);
      prev = null;
      continue;
    }
    const gap = prev ? Math.abs(prev.y - l.y) : 0;
    const indent = l.x - minX > bodyH * 1.2;
    const endsSentence = prev && /[.!?:…]["»”)]?$/.test(prev.text.trim());
    if (prev && (gap > lineGap * 1.45 || (indent && endsSentence))) flush();
    if (para.endsWith('-') && /^\p{Ll}/u.test(text)) para = para.slice(0, -1) + text;
    else para += (para ? ' ' : '') + text;
    prev = l;
  }
  flush();
  return out.join('');
}
