// Story mode for the document editor: a book project kept inside one .inks file.
// Chapters (with scenes = "Título 2" headings), a card per chapter, a drawer of
// characters / places / objects / lore, a dated notes history, a board of chapter
// cards with a timeline, word goals and a focus mode. Everything shown about the
// text (words, dialogue share, who is on stage) is computed from the manuscript.
import { Plugin, PluginKey, EditorState, Selection, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { h, icon, showMenu, closeMenu, prompt, confirm, modal, toast, debounce, fileUrl, urlToDataUrl, esc } from '../ui/ui.js';

const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const fmtN = (n) => Number(n || 0).toLocaleString('pt-BR');
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const STATUS = [
  { id: 'idea', label: 'Ideia', color: '#8a7cc4' },
  { id: 'draft', label: 'Rascunho', color: '#f2763a' },
  { id: 'review', label: 'Revisão', color: '#5b8bd9' },
  { id: 'done', label: 'Pronto', color: '#5fa36a' },
];
const statusOf = (id) => STATUS.find((s) => s.id === id) || STATUS[1];
const CARD_COLORS = ['#e8505b', '#f2763a', '#f3b23b', '#5fa36a', '#2e8b8b', '#5b8bd9', '#8a7cc4', '#c4569a'];
const TAB_COLORS = ['#f6d77a', '#f2763a', '#e8505b', '#f29bb6', '#c4569a', '#8a7cc4', '#5b8bd9', '#2e8b8b', '#5fa36a', '#a3c45a', '#8a6a52', '#4a3b30'];
const NOTE_COLORS = ['#f3b23b', '#e8505b', '#5fa36a', '#5b8bd9', '#8a7cc4'];
const ROLES = ['Protagonista', 'Antagonista', 'Coadjuvante', 'Mentor', 'Interesse amoroso', 'Figurante', 'Outro'];

export const KINDS = {
  character: {
    label: 'Personagens',
    one: 'personagem',
    icon: 'UserRound',
    color: '#e8505b',
    fields: [
      ['age', 'Idade', false, 'ex.: 34 anos'],
      ['appearance', 'Aparência', true, 'Traços, roupas, voz, jeito de andar…'],
      ['personality', 'Personalidade', true, 'Temperamento, manias, virtudes e defeitos'],
      ['goal', 'Objetivo e motivação', true, 'O que quer e por quê'],
      ['conflict', 'Conflito e medos', true, 'O que está no caminho'],
      ['backstory', 'História pregressa', true, 'O que aconteceu antes da história'],
      ['notes', 'Anotações', true, ''],
    ],
  },
  place: {
    label: 'Lugares',
    one: 'lugar',
    icon: 'MapPin',
    color: '#5fa36a',
    fields: [
      ['type', 'Tipo', false, 'ex.: cidade, taverna, reino'],
      ['description', 'Descrição', true, 'Como é, onde fica'],
      ['atmosphere', 'Atmosfera e detalhes', true, 'Cheiros, sons, luz, gente'],
      ['notes', 'Anotações', true, ''],
    ],
  },
  object: {
    label: 'Objetos',
    one: 'objeto',
    icon: 'Gem',
    color: '#f2a51f',
    fields: [
      ['description', 'Descrição', true, ''],
      ['origin', 'Origem', true, 'De onde veio, quem fez'],
      ['importance', 'Importância na trama', true, ''],
      ['notes', 'Anotações', true, ''],
    ],
  },
  lore: {
    label: 'Lore',
    one: 'item de lore',
    icon: 'ScrollText',
    color: '#8a7cc4',
    fields: [
      ['category', 'Categoria', false, 'ex.: magia, religião, história'],
      ['description', 'Descrição', true, ''],
      ['rules', 'Regras e limites', true, 'O que pode e o que não pode'],
      ['notes', 'Anotações', true, ''],
    ],
  },
};

const newChapter = (title, html = '') => ({ id: uid(), title, html, synopsis: '', status: 'draft', pov: null, date: '', place: null, color: null, created: Date.now() });

// ---------------- text analysis (cached by html) ----------------
const parser = new DOMParser();
const cache = new Map();
const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
const countWords = (s) => (String(s).match(WORD) || []).length;
const isDialogue = (t) => /^\s*(?:[—–―]|-\s|["“«])/.test(t);
export function analyze(html) {
  html = html || '';
  if (cache.has(html)) return cache.get(html);
  const doc = parser.parseFromString(`<body>${html}</body>`, 'text/html');
  const blocks = [...doc.body.querySelectorAll('p, h1, h2, h3, h4')];
  let words = 0;
  let dlgWords = 0;
  let lines = 0;
  let paragraphs = 0;
  let opening = '';
  const scenes = [];
  const parts = [];
  for (const b of blocks) {
    const t = b.textContent || '';
    parts.push(t);
    const w = countWords(t);
    words += w;
    if (b.tagName === 'H2') scenes.push(t.trim() || 'Cena sem título');
    if (b.tagName !== 'P' || !t.trim()) continue;
    paragraphs++;
    if (!opening) opening = t.trim();
    if (isDialogue(t)) {
      lines++;
      dlgWords += w;
    }
  }
  const r = { words, dlgWords, lines, paragraphs, scenes, opening, text: parts.join('\n'), dialoguePct: words ? Math.round((dlgWords / words) * 100) : 0 };
  if (cache.size > 300) cache.clear();
  cache.set(html, r);
  return r;
}

const nameList = (e) => [e.name, ...String(e.aliases || '').split(',')].map((s) => s.trim()).filter((s) => s.length >= 2);
const reCache = new Map();
function mentionRe(e) {
  const key = nameList(e).join('|');
  if (!key) return null;
  if (!reCache.has(key)) reCache.set(key, new RegExp(`(?<![\\p{L}\\p{N}])(?:${nameList(e).sort((a, b) => b.length - a.length).map(reEsc).join('|')})(?![\\p{L}\\p{N}])`, 'giu'));
  return reCache.get(key);
}
const countMentions = (text, e) => {
  const re = mentionRe(e);
  return re ? (text.match(re) || []).length : 0;
};

// ---------------- names in the text (Ctrl+click opens the card) ----------------
const namesKey = new PluginKey('storyNames');
function namesPlugin(story) {
  const build = (doc) => {
    const ents = story.data.entities.filter((e) => nameList(e).length);
    if (!ents.length) return DecorationSet.empty;
    const byName = new Map();
    for (const e of ents) for (const n of nameList(e)) if (!byName.has(fold(n))) byName.set(fold(n), e);
    const names = [...byName.keys()].sort((a, b) => b.length - a.length);
    const all = ents.flatMap(nameList).sort((a, b) => b.length - a.length);
    const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${all.map(reEsc).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
    const decos = [];
    doc.descendants((node, pos) => {
      if (!node.isText) return;
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(node.text))) {
        const e = byName.get(fold(m[0])) || byName.get(names.find((n) => n === fold(m[0])));
        if (!e) continue;
        decos.push(Decoration.inline(pos + m.index, pos + m.index + m[0].length, { class: `st-name k-${e.kind}`, 'data-entity': e.id, title: `${e.name} · Ctrl+clique abre a ficha` }));
      }
    });
    return DecorationSet.create(doc, decos);
  };
  return new Plugin({
    key: namesKey,
    state: {
      init: (_c, st) => build(st.doc),
      apply: (tr, old) => (tr.docChanged || tr.getMeta(namesKey) ? build(tr.doc) : old),
    },
    props: {
      decorations(st) {
        return this.getState(st);
      },
      handleClick(_view, _pos, event) {
        if (!(event.ctrlKey || event.metaKey)) return false;
        const el = event.target.closest?.('[data-entity]');
        if (!el) return false;
        story.openEntity(el.dataset.entity);
        return true;
      },
    },
  });
}

// ---------------- the story mode ----------------
export class StoryMode {
  static blank() {
    const ch = newChapter('Capítulo 1');
    return { version: 1, chapters: [ch], current: ch.id, entities: [], notes: [], trash: [], goals: { total: 0, daily: 500 }, stats: { days: {}, base: null } };
  }

  /** Splits a document into chapters at each "Título 1". */
  static fromHtml(html) {
    const data = StoryMode.blank();
    const doc = parser.parseFromString(`<body>${html || ''}</body>`, 'text/html');
    const chapters = [];
    let cur = null;
    for (const node of [...doc.body.childNodes]) {
      if (node.nodeName === 'H1') {
        cur = newChapter(node.textContent.trim() || `Capítulo ${chapters.length + 1}`);
        chapters.push(cur);
        continue;
      }
      const piece = node.outerHTML ?? (node.textContent.trim() ? `<p>${esc(node.textContent)}</p>` : '');
      if (!piece) continue;
      if (!cur) {
        cur = newChapter('Capítulo 1');
        chapters.push(cur);
      }
      cur.html += piece;
    }
    if (chapters.length) {
      data.chapters = chapters;
      data.current = chapters[0].id;
    }
    return data;
  }

  constructor(ed, data) {
    this.ed = ed;
    this.data = data;
    const d = this.data;
    d.chapters = Array.isArray(d.chapters) && d.chapters.length ? d.chapters : [newChapter('Capítulo 1')];
    d.entities ||= [];
    d.notes ||= [];
    d.trash ||= [];
    d.goals ||= { total: 0, daily: 500 };
    d.stats ||= { days: {}, base: null };
    d.stats.days ||= {};
    if (!d.chapters.some((c) => c.id === d.current)) d.current = d.chapters[0].id;
    this.view = 'text'; // text | board
    this.boardMode = 'cards'; // cards | timeline
    this.drawerTab = null; // chapter | drawer | notes
    this.drawerKind = 'character';
    this.entityId = null;
    this.noteFilter = 'all';
    this.noteQuote = null;
    this.leftOpen = true;
    this.build();
    // words already in the book don't count as "written today"
    const d0 = today();
    if (!d.stats.base || d.stats.base.day !== d0) d.stats.base = { day: d0, total: this.totals().words - (d.stats.days[d0] || 0) };
  }

  // ---------- accessors ----------
  cur() {
    return this.data.chapters.find((c) => c.id === this.data.current);
  }
  htmlOf(ch) {
    return ch.id === this.data.current ? this.ed.editor.getHTML() : ch.html || '';
  }
  stat(ch) {
    return analyze(this.htmlOf(ch));
  }
  entity(id) {
    return this.data.entities.find((e) => e.id === id);
  }
  totals() {
    let words = 0;
    let scenes = 0;
    let dlg = 0;
    for (const ch of this.data.chapters) {
      const s = this.stat(ch);
      words += s.words;
      scenes += s.scenes.length;
      dlg += s.dlgWords;
    }
    return { words, scenes, chapters: this.data.chapters.length, dialoguePct: words ? Math.round((dlg / words) * 100) : 0 };
  }
  onStage(ch, limit = 99) {
    const text = this.stat(ch).text;
    return this.data.entities
      .map((e) => ({ e, n: countMentions(text, e) }))
      .filter((x) => x.n)
      .sort((a, b) => b.n - a.n)
      .slice(0, limit);
  }
  syncCurrent() {
    const ch = this.cur();
    if (ch) ch.html = this.ed.editor.getHTML();
  }
  dirty() {
    this.ed.markDirty();
  }

  /** The whole manuscript, one "Título 1" per chapter (export, reading mode, library). */
  fullHtml(htmlFor = (ch) => this.htmlOf(ch)) {
    return this.data.chapters
      .map((ch) => {
        const body = htmlFor(ch);
        return /^\s*<h1[\s>]/i.test(body) ? body : `<h1>${esc(ch.title)}</h1>${body}`;
      })
      .join('');
  }
  async serialize() {
    this.syncCurrent();
    const chapters = [];
    for (const ch of this.data.chapters) chapters.push({ ...ch, html: await this.ed.inlineImages(ch.html || '') });
    const inlined = new Map(chapters.map((c) => [c.id, c.html]));
    return { story: { ...this.data, chapters }, html: this.fullHtml((ch) => inlined.get(ch.id)) };
  }

  // ---------- layout ----------
  build() {
    const ed = this.ed;
    ed.root.classList.add('story');
    this.left = h('aside.st-left');
    this.board = h('section.st-board');
    this.drawer = h('aside.st-drawer');
    this.rail = h('nav.st-rail');
    this.mention = h('div.st-mention');
    ed.body.append(this.left, this.board, this.drawer, this.rail);
    // chapter tabs sticking out of the page's left edge
    this.tabs = h('nav.st-tabs', { 'aria-label': 'Capítulos' });
    ed.paper.prepend(this.tabs);
    document.body.append(this.mention);
    const tool = (id, ico, title, fn) => h('button.st-tool', { dataset: { id }, title, onclick: fn }, icon(ico));
    this.rail.append(
      tool('left', 'ListTree', 'Capítulos e cenas', () => this.toggleLeft()),
      tool('board', 'LayoutGrid', 'Quadro de capítulos e linha do tempo', () => this.setView(this.view === 'board' ? 'text' : 'board')),
      h('i.st-rail-sep'),
      tool('chapter', 'IdCard', 'Ficha do capítulo', () => this.openDrawer('chapter')),
      tool('drawer', 'Users', 'Gaveta: personagens, lugares, objetos e lore', () => this.openDrawer('drawer')),
      tool('notes', 'NotebookPen', 'Anotações (Ctrl+Shift+A anota o trecho selecionado)', () => this.openDrawer('notes')),
      h('i.st-rail-sep'),
      tool('goals', 'Target', 'Metas de escrita', () => this.goalsDialog()),
      tool('focus', 'Focus', 'Modo foco (Esc sai)', () => this.toggleFocus()),
    );
    this.focusExit = h('button.st-focus-exit', { onclick: () => this.toggleFocus(false) }, icon('Minimize2'), 'Sair do foco');
    ed.root.append(this.focusExit);

    ed.editor.registerPlugin(namesPlugin(this));
    this.onUpdate = () => {
      this.refreshSoon();
      this.trackSoon();
      this.checkMention();
    };
    ed.editor.on('update', this.onUpdate);
    ed.editor.on('selectionUpdate', () => this.checkMention());
    this.keyHandler = (e) => this.onKey(e);
    // Esc leaves focus mode wherever the keyboard focus is
    this.escHandler = (e) => {
      if (e.key === 'Escape' && this.ed.root.classList.contains('focus') && !this.mentionOpen() && !document.querySelector('.modal-back')) {
        e.preventDefault();
        this.toggleFocus(false);
      }
    };
    document.addEventListener('keydown', this.escHandler);
    ed.root.addEventListener('keydown', this.keyHandler, true);
    this.blurHide = () => setTimeout(() => this.hideMention(), 150);
    ed.editor.on('blur', this.blurHide);

    this.refreshSoon = debounce(() => {
      this.renderLeft();
      if (this.drawerTab === 'chapter') this.renderChapterStats();
    }, 700);
    this.trackSoon = debounce(() => this.track(), 1500);
    this.namesSoon = debounce(() => this.refreshNames(), 400);
    this.render();
  }

  render() {
    this.ed.root.classList.toggle('st-left-open', this.leftOpen);
    this.ed.root.classList.toggle('st-drawer-open', !!this.drawerTab);
    this.ed.root.dataset.storyView = this.view;
    this.rail.querySelectorAll('.st-tool').forEach((b) => {
      const id = b.dataset.id;
      b.classList.toggle('on', (id === 'left' && this.leftOpen) || (id === 'board' && this.view === 'board') || id === this.drawerTab || (id === 'focus' && document.body.classList.contains('st-focus')));
    });
    this.renderLeft();
    this.renderTabs();
    if (this.view === 'board') this.renderBoard();
    this.renderDrawer();
  }

  // ---------- chapter tabs on the page edge ----------
  renderTabs() {
    const ink = (c) => {
      if (!c) return '#3b2c22';
      const n = parseInt(c.slice(1), 16);
      const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
      return lum > 0.62 ? '#3b2c22' : '#fff';
    };
    const cur = this.data.current;
    const old = this.tabs.querySelector('.st-tabs-in');
    this.tabs.replaceChildren(
      h(
        'div.st-tabs-in',
        { onmouseenter: (e) => this.openTabs(e.currentTarget, true), onmouseleave: (e) => this.openTabs(e.currentTarget, false) },
        this.data.chapters.map((ch, i) =>
          h(
            'button.st-tab',
            {
              class: ch.id === cur ? 'on' : '',
              title: `${i + 1}. ${ch.title} · clique com o botão direito para mudar a cor`,
              style: { '--tc': ch.color || 'var(--yellow)', '--ti': ink(ch.color) },
              onclick: () => this.openChapter(ch.id),
              oncontextmenu: (e) => (e.preventDefault(), this.tabMenu(ch, { x: e.clientX, y: e.clientY })),
            },
            h('b.st-tab-num', {}, String(i + 1)),
            h('span.st-tab-full', {}, ch.title.toUpperCase()),
          ),
        ),
        h('button.st-tab.add', { title: 'Novo capítulo', onclick: () => this.addChapter(this.data.chapters.at(-1)) }, icon('Plus')),
      ),
    );
    const box = this.tabs.querySelector('.st-tabs-in');
    if (old) box.scrollTop = old.scrollTop;
    if (this.tabsOpen) {
      this.fitTabs(box);
      box.classList.add('open');
    }
  }
  /** Width of the expanded tabs, and the cascade delay of each one. */
  fitTabs(box) {
    // expanded tabs grow over the page; keep them inside the visible scroll area
    const left = box.getBoundingClientRect().left - this.ed.scroll.getBoundingClientRect().left;
    const max = Math.max(120, Math.min(200, this.ed.scroll.clientWidth - left - 24));
    box.style.setProperty('--tab-max', max + 'px');
    box.querySelectorAll('.st-tab').forEach((t, i) => t.style.setProperty('--d', Math.min(i, 12) * 22 + 'ms'));
  }
  openTabs(box, open) {
    // kept on the instance too: refresh() rebuilds the tabs under the mouse
    clearTimeout(this.tabsTimer);
    if (open) {
      this.tabsOpen = true;
      this.fitTabs(box);
      box.classList.add('open');
    } else
      this.tabsTimer = setTimeout(() => {
        this.tabsOpen = false;
        this.tabs.querySelector('.st-tabs-in')?.classList.remove('open');
      }, 160);
  }
  tabMenu(ch, at) {
    const pick = (c) => {
      ch.color = c;
      closeMenu();
      this.dirty();
      this.render();
    };
    const sw = h(
      'div.st-tab-colors',
      {},
      h('button.none', { title: 'Amarelo padrão', class: ch.color ? '' : 'on', onclick: () => pick(null) }),
      TAB_COLORS.map((c) => h('button', { title: c, class: ch.color === c ? 'on' : '', style: { background: c }, onclick: () => pick(c) })),
    );
    const custom = h('input', { type: 'color', value: ch.color || '#f3b23b', title: 'Outra cor' });
    custom.addEventListener('change', () => pick(custom.value));
    sw.append(h('label.st-tab-custom', { title: 'Outra cor' }, icon('Pipette'), custom));
    showMenu(at, [
      { header: `Cor da etiqueta · ${ch.title}` },
      { el: sw },
      { sep: true },
      { label: 'Abrir', icon: 'BookOpen', onClick: () => this.openChapter(ch.id) },
      { label: 'Renomear…', icon: 'Type', onClick: () => this.renameChapter(ch) },
      { label: 'Ficha do capítulo', icon: 'IdCard', onClick: () => (this.openChapter(ch.id, { focus: false }), (this.drawerTab = 'chapter'), this.render()) },
    ]);
  }

  /** Turns the page: a picture of the old page flips away, revealing the new chapter. */
  flipFrom(fromIndex, toIndex) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || this.view !== 'text' || this.ed.mode !== 'visual') return () => {};
    const scroll = this.ed.scroll;
    const paper = this.ed.paper;
    const forward = toIndex > fromIndex;
    const stage = h('div.st-flip');
    stage.style.left = scroll.offsetLeft + 'px';
    stage.style.width = scroll.clientWidth + 'px';
    stage.style.top = scroll.offsetTop + 'px';
    stage.style.height = scroll.clientHeight + 'px';
    const page = paper.cloneNode(true);
    page.querySelector('.st-tabs')?.remove();
    page.querySelectorAll('[contenteditable]').forEach((n) => n.removeAttribute('contenteditable'));
    page.classList.add('st-flip-page');
    page.style.width = paper.offsetWidth + 'px';
    page.style.height = Math.min(paper.offsetHeight, scroll.scrollTop + scroll.clientHeight - paper.offsetTop + 40) + 'px';
    page.style.left = paper.offsetLeft + 'px';
    page.style.top = paper.offsetTop - scroll.scrollTop + 'px';
    page.style.transformOrigin = forward ? 'left center' : 'right center';
    const shade = h('i.st-flip-shade', { style: { background: forward ? 'linear-gradient(90deg, transparent 40%, rgba(60,40,20,.28))' : 'linear-gradient(270deg, transparent 40%, rgba(60,40,20,.28))' } });
    page.append(shade);
    stage.append(page);
    this.ed.body.append(stage);
    // run once the new chapter is in place underneath
    return () => {
      const dir = forward ? -1 : 1;
      const anim = page.animate(
        [
          { transform: 'perspective(2200px) rotateY(0deg)', boxShadow: '0 10px 30px rgba(0,0,0,.08)' },
          { transform: `perspective(2200px) rotateY(${dir * 70}deg) skewY(${dir * -2}deg)`, boxShadow: `${dir * -30}px 20px 60px rgba(0,0,0,.25)`, offset: 0.6 },
          { transform: `perspective(2200px) rotateY(${dir * 96}deg)`, boxShadow: '0 0 0 rgba(0,0,0,0)', opacity: 0.2 },
        ],
        { duration: 620, easing: 'cubic-bezier(.45,.05,.35,1)' },
      );
      shade.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 620, easing: 'ease-in' });
      paper.animate([{ transform: `translateX(${forward ? 14 : -14}px)`, filter: 'brightness(.94)' }, { transform: 'none', filter: 'none' }], { duration: 620, easing: 'ease-out' });
      const done = () => stage.remove();
      anim.onfinish = done;
      anim.oncancel = done;
      setTimeout(done, 1200);
    };
  }

  toggleLeft() {
    this.leftOpen = !this.leftOpen;
    this.render();
  }
  setView(v) {
    if (v === 'board') this.syncCurrent();
    this.view = v;
    if (v === 'board' && this.ed.mode !== 'visual') this.ed.setMode('visual');
    this.render();
    if (v === 'text') setTimeout(() => this.ed.editor.commands.focus(), 30);
  }
  openDrawer(tab) {
    this.drawerTab = this.drawerTab === tab ? null : tab;
    if (this.drawerTab === 'notes' && this.view === 'text') this.noteQuote = this.selectionQuote();
    this.render();
  }
  toggleFocus(on) {
    const want = on ?? !document.body.classList.contains('st-focus');
    document.body.classList.toggle('st-focus', want);
    this.ed.root.classList.toggle('focus', want);
    if (want && this.view !== 'text') this.setView('text');
    this.render();
    if (want) setTimeout(() => this.ed.editor.commands.focus(), 40);
    setTimeout(() => window.dispatchEvent(new Event('resize')), 60);
  }

  onKey(e) {
    if (this.mentionOpen()) {
      const k = e.key;
      if (k === 'ArrowDown' || k === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        this.mentionIdx = (this.mentionIdx + (k === 'ArrowDown' ? 1 : -1) + this.mentionList.length) % this.mentionList.length;
        this.paintMention();
        return;
      }
      if (k === 'Enter' || k === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        this.insertMention(this.mentionList[this.mentionIdx]);
        return;
      }
      if (k === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.hideMention();
        return;
      }
    }
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && k === 'a') {
      e.preventDefault();
      e.stopPropagation();
      this.noteFromSelection();
    } else if (e.altKey && (e.key === 'PageDown' || e.key === 'PageUp')) {
      e.preventDefault();
      const i = this.data.chapters.indexOf(this.cur()) + (e.key === 'PageDown' ? 1 : -1);
      const ch = this.data.chapters[i];
      if (ch) this.openChapter(ch.id);
    }
  }

  // ---------- chapters ----------
  loadIntoEditor(html) {
    const ed = this.ed.editor;
    this.ed.suppress = true;
    ed.commands.setContent(html || '', { emitUpdate: false });
    this.ed.suppress = false;
    const st = ed.state;
    // a fresh state: undo history must not reach into the previous chapter
    ed.view.updateState(EditorState.create({ doc: st.doc, plugins: st.plugins, selection: Selection.atStart(st.doc) }));
    this.ed.scroll.scrollTop = 0;
    this.ed.refreshOutline();
    this.ed.refreshNotes?.();
    this.ed.renderStatusSoon();
  }
  openChapter(id, { find = null, focus = true } = {}) {
    if (id !== this.data.current) {
      this.syncCurrent();
      const list = this.data.chapters;
      const play = this.flipFrom(list.findIndex((c) => c.id === this.data.current), list.findIndex((c) => c.id === id));
      this.data.current = id;
      this.loadIntoEditor(this.cur().html);
      play();
    }
    if (this.view !== 'text') this.view = 'text';
    if (this.ed.mode === 'read') this.ed.setMode('visual');
    this.render();
    if (find) setTimeout(() => this.findInChapter(find), 60);
    else if (focus) setTimeout(() => this.ed.editor.commands.focus('start'), 40);
  }
  findInChapter(text) {
    const ed = this.ed.editor;
    const needle = fold(text).trim().slice(0, 120);
    if (!needle) return;
    let hit = null;
    ed.state.doc.descendants((node, pos) => {
      if (hit || !node.isTextblock) return !hit;
      const i = fold(node.textContent).indexOf(needle);
      if (i >= 0) hit = { from: pos + 1 + i, to: pos + 1 + i + needle.length };
      return false;
    });
    if (!hit) return toast('Trecho não encontrado neste capítulo (o texto pode ter mudado).', 'info');
    ed.chain().focus().setTextSelection(hit).scrollIntoView().run();
  }
  goToScene(index) {
    const ed = this.ed.editor;
    let n = -1;
    let at = null;
    ed.state.doc.descendants((node, pos) => {
      if (at != null) return false;
      if (node.type.name === 'heading' && node.attrs.level === 2 && ++n === index) at = pos;
      return node.isBlock && node.type.name !== 'heading';
    });
    if (at == null) return;
    ed.chain().focus().setTextSelection(at + 1).run();
    ed.view.nodeDOM(at)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  async addChapter(after = this.cur()) {
    const title = await prompt('Novo capítulo', { label: 'Título do capítulo', value: `Capítulo ${this.data.chapters.length + 1}`, icon: 'BookPlus', ok: 'Criar' });
    if (title == null) return;
    const ch = newChapter(title.trim() || `Capítulo ${this.data.chapters.length + 1}`);
    const i = this.data.chapters.indexOf(after);
    this.data.chapters.splice(i < 0 ? this.data.chapters.length : i + 1, 0, ch);
    this.dirty();
    this.openChapter(ch.id);
  }
  async renameChapter(ch) {
    const t = await prompt('Renomear capítulo', { label: 'Título do capítulo', value: ch.title, icon: 'Type' });
    if (t == null || !t.trim()) return;
    ch.title = t.trim();
    this.dirty();
    this.render();
  }
  duplicateChapter(ch) {
    this.syncCurrent();
    const copy = { ...newChapter(ch.title + ' (cópia)', ch.html), synopsis: ch.synopsis, status: ch.status, pov: ch.pov, date: ch.date, place: ch.place, color: ch.color };
    this.data.chapters.splice(this.data.chapters.indexOf(ch) + 1, 0, copy);
    this.dirty();
    this.render();
    toast('Capítulo duplicado');
  }
  async trashChapter(ch) {
    if (this.data.chapters.length === 1) return toast('O livro precisa de pelo menos um capítulo.', 'info');
    const r = await confirm('Mover para a lixeira?', `“${ch.title}” sai do manuscrito. Você pode restaurá-lo pela lixeira do livro.`, { ok: 'Mover para a lixeira', danger: true });
    if (r !== 'ok') return;
    this.syncCurrent();
    const i = this.data.chapters.indexOf(ch);
    this.data.chapters.splice(i, 1);
    this.data.trash.unshift({ type: 'chapter', item: ch, index: i, at: Date.now() });
    if (ch.id === this.data.current) {
      this.data.current = this.data.chapters[Math.max(0, i - 1)].id;
      this.loadIntoEditor(this.cur().html);
    }
    this.dirty();
    this.render();
    toast('Capítulo na lixeira');
  }
  addScene() {
    const ed = this.ed.editor;
    const n = this.stat(this.cur()).scenes.length + 1;
    ed.chain().focus('end').insertContent([{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: `Cena ${n}` }] }, { type: 'paragraph' }]).run();
  }
  moveChapter(id, targetId, after) {
    const list = this.data.chapters;
    const from = list.findIndex((c) => c.id === id);
    if (from < 0 || id === targetId) return;
    const [ch] = list.splice(from, 1);
    let to = list.findIndex((c) => c.id === targetId);
    if (to < 0) to = list.length;
    list.splice(after ? to + 1 : to, 0, ch);
    this.dirty();
    this.render();
  }
  chapterMenu(ch, anchor) {
    showMenu(anchor, [
      { label: 'Abrir', icon: 'PenLine', onClick: () => this.openChapter(ch.id) },
      { label: 'Ficha do capítulo', icon: 'IdCard', onClick: () => (this.openChapter(ch.id, { focus: false }), (this.drawerTab = 'chapter'), this.render()) },
      { label: 'Renomear…', icon: 'Type', onClick: () => this.renameChapter(ch) },
      { label: 'Novo capítulo depois deste', icon: 'BookPlus', onClick: () => this.addChapter(ch) },
      { label: 'Duplicar', icon: 'Copy', onClick: () => this.duplicateChapter(ch) },
      {
        label: 'Exportar só este capítulo',
        icon: 'Share',
        submenu: [
          { label: 'PDF', icon: 'FileType2', onClick: () => this.exportChapter(ch, 'pdf') },
          { label: 'Word (.docx)', icon: 'FileText', onClick: () => this.exportChapter(ch, 'docx') },
          { label: 'Markdown (.md)', icon: 'FileCode2', onClick: () => this.exportChapter(ch, 'md') },
        ],
      },
      { label: 'Imprimir este capítulo…', icon: 'Printer', onClick: () => this.exportChapter(ch, 'print') },
      { sep: true },
      { label: 'Mover para a lixeira', icon: 'Trash2', danger: true, onClick: () => this.trashChapter(ch) },
    ]);
  }
  async exportChapter(ch, kind) {
    const body = this.htmlOf(ch);
    this.ed.exportOverride = { html: /^\s*<h1[\s>]/i.test(body) ? body : `<h1>${esc(ch.title)}</h1>${body}`, name: ch.title };
    try {
      await (kind === 'print' ? this.ed.print() : this.ed.exportAs(kind));
    } finally {
      this.ed.exportOverride = null;
    }
  }

  // ---------- left panel ----------
  renderLeft() {
    const t = this.totals();
    const day = this.data.stats.days[today()] || 0;
    const goal = this.data.goals.daily || 0;
    const list = h('div.stl-list');
    this.data.chapters.forEach((ch, i) => {
      const s = this.stat(ch);
      const st = statusOf(ch.status);
      const isCur = ch.id === this.data.current;
      const row = h(
        'div.stl-ch',
        {
          class: isCur ? 'on' : '',
          draggable: 'true',
          dataset: { id: ch.id },
          style: { '--c': ch.color || st.color },
          onclick: () => this.openChapter(ch.id),
          oncontextmenu: (e) => (e.preventDefault(), this.chapterMenu(ch, { x: e.clientX, y: e.clientY })),
          ondblclick: () => this.renameChapter(ch),
        },
        h('span.stl-num', {}, String(i + 1).padStart(2, '0')),
        h('span.stl-title', {}, h('b', {}, ch.title), h('small', {}, `${fmtN(s.words)} palavras${s.scenes.length ? ` · ${s.scenes.length} ${s.scenes.length === 1 ? 'cena' : 'cenas'}` : ''}`)),
        h('i.stl-dot', { title: st.label }),
        h('button.stl-more', { title: 'Opções do capítulo', onclick: (e) => (e.stopPropagation(), this.chapterMenu(ch, e.currentTarget)) }, icon('Ellipsis')),
      );
      this.dragRow(row, ch.id);
      list.append(row);
      if (isCur && s.scenes.length) {
        list.append(h('div.stl-scenes', {}, s.scenes.map((sc, k) => h('button.stl-scene', { onclick: () => this.goToScene(k) }, icon('CornerDownRight'), h('span', {}, sc)))));
      }
    });
    const trashN = this.data.trash.length;
    this.left.replaceChildren(
      h(
        'div.stl-head',
        {},
        h('small', {}, 'Manuscrito'),
        h('b', { title: this.ed.title }, this.ed.title),
        h('span', {}, `${t.chapters} ${t.chapters === 1 ? 'capítulo' : 'capítulos'} · ${t.scenes} ${t.scenes === 1 ? 'cena' : 'cenas'} · ${fmtN(t.words)} palavras`),
      ),
      goal
        ? h(
            'button.stl-goal',
            { title: 'Metas de escrita', onclick: () => this.goalsDialog() },
            h('span', {}, icon('Flame'), `Hoje: ${fmtN(day)} de ${fmtN(goal)}`),
            h('i.bar', {}, h('i', { style: { width: Math.min(100, (day / goal) * 100) + '%' } })),
          )
        : null,
      list,
      h(
        'div.stl-foot',
        {},
        h('button.btn.coral.sm', { onclick: () => this.addChapter() }, icon('Plus'), 'Capítulo'),
        h('button.btn.sm.ghost', { title: 'Inserir uma cena (Título 2) no fim do capítulo', onclick: () => this.addScene() }, icon('Clapperboard'), 'Cena'),
        h('button.icon-btn.sm.stl-trash', { title: `Lixeira do livro${trashN ? ` (${trashN})` : ''}`, onclick: () => this.trashDialog() }, icon('Trash2'), trashN ? h('i.badge', {}, String(trashN)) : null),
      ),
    );
  }
  dragRow(row, id) {
    row.addEventListener('dragstart', (e) => {
      this.dragId = id;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('application/x-inkshelf-chapter', id);
      row.classList.add('dragging');
    });
    row.addEventListener('dragend', () => {
      this.dragId = null;
      row.classList.remove('dragging');
      document.querySelectorAll('.drop-before, .drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
    });
    row.addEventListener('dragover', (e) => {
      if (!this.dragId) return;
      e.preventDefault();
      const r = row.getBoundingClientRect();
      const horizontal = row.classList.contains('stb-card');
      const after = horizontal ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2;
      row.classList.toggle('drop-after', after);
      row.classList.toggle('drop-before', !after);
    });
    row.addEventListener('dragleave', () => row.classList.remove('drop-before', 'drop-after'));
    row.addEventListener('drop', (e) => {
      if (!this.dragId) return;
      e.preventDefault();
      const after = row.classList.contains('drop-after');
      row.classList.remove('drop-before', 'drop-after');
      this.moveChapter(this.dragId, id, after);
    });
  }

  // ---------- board ----------
  renderBoard() {
    this.syncCurrent();
    const t = this.totals();
    const seg = h(
      'div.seg',
      {},
      [
        ['cards', 'Cartões', 'LayoutGrid'],
        ['timeline', 'Linha do tempo', 'Milestone'],
      ].map(([id, label, ico]) => h('button', { class: this.boardMode === id ? 'on' : '', onclick: () => ((this.boardMode = id), this.renderBoard()) }, icon(ico), h('span', {}, label))),
    );
    const head = h(
      'div.stb-head',
      {},
      h('div', {}, h('h2', {}, 'Quadro do livro'), h('p', {}, `${t.chapters} capítulos · ${t.scenes} cenas · ${fmtN(t.words)} palavras · ${t.dialoguePct}% em diálogo`)),
      h('div.stb-spacer'),
      seg,
      h('button.btn.sm.coral', { onclick: () => this.addChapter(this.data.chapters.at(-1)) }, icon('Plus'), 'Capítulo'),
      h('button.btn.sm', { onclick: () => this.setView('text') }, icon('PenLine'), 'Voltar ao texto'),
    );
    this.board.replaceChildren(head, this.boardMode === 'cards' ? this.boardCards() : this.boardTimeline());
  }
  avatar(e, size = '') {
    const k = KINDS[e.kind] || KINDS.character;
    return h('span.st-av', { class: size, title: e.name, style: { '--c': e.color || k.color } }, e.photo ? h('img', { src: e.photo, alt: '' }) : (e.name || '?').trim().slice(0, 1).toUpperCase());
  }
  boardCards() {
    const grid = h('div.stb-grid');
    this.data.chapters.forEach((ch, i) => {
      const s = this.stat(ch);
      const st = statusOf(ch.status);
      const pov = ch.pov && this.entity(ch.pov);
      const place = ch.place && this.entity(ch.place);
      const cast = this.onStage(ch, 6).filter((x) => x.e.kind === 'character');
      const card = h(
        'article.stb-card',
        { draggable: 'true', style: { '--c': ch.color || st.color }, class: ch.id === this.data.current ? 'current' : '', ondblclick: () => this.openChapter(ch.id) },
        h('div.stb-top', {}, h('span.stb-num', {}, `Cap. ${i + 1}`), h('span.stb-status', {}, st.label), h('button.stl-more', { title: 'Opções', onclick: (e) => this.chapterMenu(ch, e.currentTarget) }, icon('Ellipsis'))),
        h('h3', {}, ch.title),
        ch.synopsis ? h('p.stb-syn', {}, ch.synopsis) : h('p.stb-open', {}, s.opening ? `“${s.opening.slice(0, 170)}${s.opening.length > 170 ? '…' : ''}”` : 'Capítulo vazio.'),
        h(
          'div.stb-meta',
          {},
          pov ? h('span', { title: 'Ponto de vista' }, icon('Eye'), pov.name) : null,
          place ? h('span', { title: 'Local' }, icon('MapPin'), place.name) : null,
          ch.date ? h('span', { title: 'Data na história' }, icon('CalendarDays'), ch.date) : null,
        ),
        h(
          'div.stb-stats',
          {},
          h('span', {}, h('b', {}, fmtN(s.words)), ' palavras'),
          h('span', {}, h('b', {}, fmtN(s.lines)), ' falas'),
          h('span.stb-dlg', { title: `${s.dialoguePct}% do texto em diálogo` }, h('i', { style: { width: s.dialoguePct + '%' } })),
        ),
        h('div.stb-foot', {}, h('div.stb-cast', {}, cast.map((x) => this.avatar(x.e, 'sm'))), h('button.btn.sm.ghost', { onclick: () => this.openChapter(ch.id) }, 'Abrir', icon('ArrowRight'))),
      );
      card.classList.add('stb-card');
      this.dragRow(card, ch.id);
      grid.append(card);
    });
    grid.append(h('button.stb-add', { onclick: () => this.addChapter(this.data.chapters.at(-1)) }, icon('Plus'), 'Novo capítulo'));
    return grid;
  }
  boardTimeline() {
    const parse = (d) => {
      const s = String(d || '').trim();
      let m;
      if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) return +m[1] * 10000 + +m[2] * 100 + +m[3];
      if ((m = /^(\d{1,2})\/(\d{1,2})\/(-?\d{1,4})/.exec(s))) return +m[3] * 10000 + +m[2] * 100 + +m[1];
      if ((m = /(-?\d+)/.exec(s))) return +m[1];
      return null;
    };
    const items = this.data.chapters.map((ch, i) => ({ ch, i, key: parse(ch.date) }));
    const dated = items.filter((x) => x.key != null && x.ch.date).sort((a, b) => a.key - b.key || a.i - b.i);
    const undated = items.filter((x) => !(x.key != null && x.ch.date));
    const row = ({ ch, i }) => {
      const st = statusOf(ch.status);
      const cast = this.onStage(ch, 8).filter((x) => x.e.kind === 'character');
      const pov = ch.pov && this.entity(ch.pov);
      return h(
        'div.stt-row',
        { style: { '--c': ch.color || st.color } },
        h('span.stt-date', {}, ch.date || '—'),
        h('i.stt-dot'),
        h(
          'button.stt-card',
          { onclick: () => this.openChapter(ch.id) },
          h('b', {}, `${i + 1}. ${ch.title}`),
          h('small', {}, [pov ? `Ponto de vista: ${pov.name}` : null, ch.synopsis ? ch.synopsis.slice(0, 110) : null].filter(Boolean).join(' · ') || 'Sem sinopse'),
          cast.length ? h('span.stb-cast', {}, cast.map((x) => this.avatar(x.e, 'sm'))) : null,
        ),
      );
    };
    return h(
      'div.stt',
      {},
      dated.length ? null : h('p.stt-hint', {}, icon('CalendarDays'), 'Preencha a “Data na história” na ficha de cada capítulo (ex.: 12/03/1998, 1998-03-12 ou Dia 3) para organizar a linha do tempo.'),
      h('div.stt-line', {}, dated.map(row)),
      undated.length ? h('h4', {}, 'Sem data') : null,
      undated.length ? h('div.stt-line.undated', {}, undated.map(row)) : null,
    );
  }

  // ---------- drawer ----------
  renderDrawer() {
    if (!this.drawerTab) return this.drawer.replaceChildren();
    const titles = { chapter: ['IdCard', 'Ficha do capítulo'], drawer: ['Users', 'Gaveta'], notes: ['NotebookPen', 'Anotações'] };
    const [ico, title] = titles[this.drawerTab];
    this.drawerBody = h('div.std-body');
    this.drawer.replaceChildren(h('div.std-head', {}, icon(ico), h('h3', {}, title), h('button.icon-btn.sm', { title: 'Fechar', onclick: () => this.openDrawer(this.drawerTab) }, icon('X'))), this.drawerBody);
    if (this.drawerTab === 'chapter') this.renderChapterCard();
    else if (this.drawerTab === 'drawer') this.entityId ? this.renderEntity() : this.renderEntities();
    else this.renderNotes();
  }

  field(label, input) {
    return h('label.std-field', {}, h('span', {}, label), input);
  }
  autoGrow(ta) {
    const fit = () => {
      ta.style.height = 'auto';
      ta.style.height = Math.min(360, ta.scrollHeight + 2) + 'px';
    };
    ta.addEventListener('input', fit);
    requestAnimationFrame(fit);
    return ta;
  }
  entitySelect(kind, value, onChange, empty) {
    const sel = h('select.select', {}, h('option', { value: '' }, empty), this.data.entities.filter((e) => e.kind === kind).map((e) => h('option', { value: e.id, selected: e.id === value }, e.name)));
    sel.addEventListener('change', () => onChange(sel.value || null));
    return sel;
  }

  renderChapterCard() {
    const ch = this.cur();
    const set = (k, v, rerender = false) => {
      ch[k] = v;
      this.dirty();
      if (rerender) this.render();
      else this.renderLeft();
    };
    const title = h('input.input', { value: ch.title });
    title.addEventListener('input', () => set('title', title.value.trim() || 'Sem título'));
    const syn = this.autoGrow(h('textarea.input', { rows: 3, placeholder: 'Em poucas linhas: o que acontece neste capítulo?' }, ch.synopsis || ''));
    syn.addEventListener('input', () => set('synopsis', syn.value));
    const date = h('input.input', { value: ch.date || '', placeholder: 'ex.: 12/03/1998 ou Dia 3' });
    date.addEventListener('input', () => set('date', date.value));
    const statusSeg = h(
      'div.std-status',
      {},
      STATUS.map((s) => h('button', { class: ch.status === s.id ? 'on' : '', style: { '--c': s.color }, onclick: () => set('status', s.id, true) }, h('i'), s.label)),
    );
    const colors = h(
      'div.std-colors',
      {},
      h('button.none', { class: ch.color ? '' : 'on', title: 'Cor do status', onclick: () => set('color', null, true) }, icon('X')),
      CARD_COLORS.map((c) => h('button', { class: ch.color === c ? 'on' : '', style: { background: c }, onclick: () => set('color', c, true) })),
    );
    const chars = this.data.entities.some((e) => e.kind === 'character');
    const places = this.data.entities.some((e) => e.kind === 'place');
    this.statsBox = h('div.std-xray');
    this.drawerBody.append(
      this.field('Título', title),
      this.field('Status', statusSeg),
      this.field('Sinopse', syn),
      this.field('Ponto de vista', chars ? this.entitySelect('character', ch.pov, (v) => set('pov', v), 'Nenhum (narrador)') : h('small.muted', {}, 'Cadastre personagens na Gaveta para escolher o ponto de vista.')),
      this.field('Local', places ? this.entitySelect('place', ch.place, (v) => set('place', v), 'Sem local definido') : h('small.muted', {}, 'Cadastre lugares na Gaveta para escolher.')),
      this.field('Data na história', date),
      this.field('Cor do cartão', colors),
      h('h4.std-sub', {}, icon('ScanSearch'), 'Raio-x do capítulo'),
      this.statsBox,
    );
    this.renderChapterStats();
  }
  renderChapterStats() {
    if (!this.statsBox?.isConnected) return;
    const s = this.stat(this.cur());
    const stage = this.onStage(this.cur(), 12);
    const box = (n, l) => h('div', {}, h('b', {}, n), h('small', {}, l));
    this.statsBox.replaceChildren(
      h('div.std-nums', {}, box(fmtN(s.words), 'palavras'), box(fmtN(s.paragraphs), 'parágrafos'), box(fmtN(s.lines), 'falas'), box(`${Math.max(1, Math.round(s.words / 230))} min`, 'de leitura')),
      h('div.std-ratio', {}, h('span', {}, `Diálogo ${s.dialoguePct}%`), h('i.bar', {}, h('i', { style: { width: s.dialoguePct + '%' } })), h('span', {}, `Narração ${100 - s.dialoguePct}%`)),
      h('h5', {}, 'Em cena'),
      stage.length
        ? h('div.std-stage', {}, stage.map(({ e, n }) => h('button.std-chip', { onclick: () => this.openEntity(e.id) }, this.avatar(e, 'xs'), e.name, h('small', {}, `${n}×`))))
        : h('small.muted', {}, 'Ninguém da gaveta aparece neste capítulo ainda. Os nomes (e apelidos) são reconhecidos no texto sozinhos.'),
    );
  }

  renderEntities() {
    const kinds = Object.entries(KINDS);
    const count = (k) => this.data.entities.filter((e) => e.kind === k).length;
    const seg = h(
      'div.std-kinds',
      {},
      kinds.map(([id, k]) => h('button', { class: this.drawerKind === id ? 'on' : '', style: { '--c': k.color }, title: k.label, onclick: () => ((this.drawerKind = id), this.renderDrawer()) }, icon(k.icon), h('span', {}, k.label), h('small', {}, String(count(id))))),
    );
    const q = h('input.input', { placeholder: 'Buscar em toda a gaveta…', value: this.drawerQuery || '' });
    const list = h('div.std-list');
    const paint = () => {
      const query = fold(q.value.trim());
      this.drawerQuery = q.value;
      const all = this.data.entities.filter((e) => (query ? fold(`${e.name} ${e.aliases} ${e.role} ${Object.values(e.fields || {}).join(' ')}`).includes(query) : e.kind === this.drawerKind));
      const text = this.data.chapters.map((c) => this.stat(c).text).join('\n');
      list.replaceChildren(
        ...(all.length
          ? all.map((e) =>
              h(
                'button.std-ent',
                { onclick: () => this.openEntity(e.id) },
                this.avatar(e),
                h('span', {}, h('b', {}, e.name || 'Sem nome'), h('small', {}, [e.role || e.fields?.type || e.fields?.category || (query ? KINDS[e.kind].one : ''), `${countMentions(text, e)} menções`].filter(Boolean).join(' · '))),
                icon('ChevronRight'),
              ),
            )
          : [h('div.std-empty', {}, icon(KINDS[this.drawerKind].icon), h('p', {}, query ? 'Nada encontrado.' : `Nenhum ${KINDS[this.drawerKind].one} ainda.`))]),
      );
    };
    q.addEventListener('input', debounce(paint, 120));
    this.drawerBody.append(seg, h('div.std-search', {}, icon('Search'), q), list, h('button.btn.coral.std-new', { onclick: () => this.newEntity(this.drawerKind) }, icon('Plus'), `Novo ${KINDS[this.drawerKind].one}`));
    paint();
  }
  async newEntity(kind, name) {
    name ??= await prompt(`Novo ${KINDS[kind].one}`, { label: 'Nome', icon: KINDS[kind].icon, ok: 'Criar' });
    if (name == null || !name.trim()) return;
    const e = { id: uid(), kind, name: name.trim(), aliases: '', role: kind === 'character' ? '' : undefined, photo: null, color: null, fields: {}, custom: [], created: Date.now() };
    this.data.entities.push(e);
    this.dirty();
    this.refreshNames();
    this.openEntity(e.id);
  }
  openEntity(id) {
    const e = this.entity(id);
    if (!e) return;
    this.drawerTab = 'drawer';
    this.drawerKind = e.kind;
    this.entityId = id;
    this.render();
  }
  renderEntity() {
    const e = this.entity(this.entityId);
    if (!e) {
      this.entityId = null;
      return this.renderDrawer();
    }
    const k = KINDS[e.kind];
    const touch = (names = false) => {
      this.dirty();
      if (names) this.namesSoon();
    };
    const name = h('input.std-name', { value: e.name, placeholder: 'Nome' });
    name.addEventListener('input', () => ((e.name = name.value), touch(true)));
    const aliases = h('input.input', { value: e.aliases || '', placeholder: 'Separe por vírgulas: Lena, a Ruiva' });
    aliases.addEventListener('input', () => ((e.aliases = aliases.value), touch(true)));
    const photo = h('button.std-photo', { title: 'Trocar foto', style: { '--c': e.color || k.color }, onclick: () => this.pickPhoto(e) }, e.photo ? h('img', { src: e.photo, alt: '' }) : icon(e.kind === 'character' ? 'Camera' : k.icon));
    const role =
      e.kind === 'character'
        ? (() => {
            const s = h('select.select', {}, h('option', { value: '' }, 'Papel na história…'), ROLES.map((r) => h('option', { selected: e.role === r }, r)));
            s.addEventListener('change', () => ((e.role = s.value), touch()));
            return s;
          })()
        : null;
    const fields = k.fields.map(([key, label, multi, ph]) => {
      e.fields ||= {};
      const inp = multi ? this.autoGrow(h('textarea.input', { rows: 2, placeholder: ph }, e.fields[key] || '')) : h('input.input', { value: e.fields[key] || '', placeholder: ph });
      inp.addEventListener('input', () => ((e.fields[key] = inp.value), touch()));
      return this.field(label, inp);
    });
    const custom = h('div.std-custom');
    const paintCustom = () => {
      e.custom ||= [];
      custom.replaceChildren(
        ...e.custom.map((c, i) => {
          const l = h('input.input.std-clabel', { value: c.label, placeholder: 'Campo' });
          const v = this.autoGrow(h('textarea.input', { rows: 1, placeholder: 'Valor' }, c.value || ''));
          l.addEventListener('input', () => ((c.label = l.value), touch()));
          v.addEventListener('input', () => ((c.value = v.value), touch()));
          return h('div.std-crow', {}, l, v, h('button.icon-btn.sm', { title: 'Remover campo', onclick: () => (e.custom.splice(i, 1), touch(), paintCustom()) }, icon('X')));
        }),
        h('button.btn.sm.ghost', { onclick: () => (e.custom.push({ label: '', value: '' }), touch(), paintCustom(), custom.querySelector('.std-crow:last-of-type .std-clabel')?.focus()) }, icon('Plus'), 'Campo personalizado'),
      );
    };
    paintCustom();

    // presence, computed from the text
    const pres = this.data.chapters.map((ch, i) => ({ ch, i, n: countMentions(this.stat(ch).text, e) }));
    const max = Math.max(1, ...pres.map((p) => p.n));
    const total = pres.reduce((a, p) => a + p.n, 0);
    const inChapters = pres.filter((p) => p.n);
    const together = new Map();
    for (const p of inChapters)
      for (const { e: o } of this.onStage(p.ch))
        if (o.id !== e.id && o.kind === 'character') together.set(o.id, (together.get(o.id) || 0) + 1);
    const presence = h(
      'div.std-presence',
      {},
      h('p.muted', {}, total ? `${total} menções em ${inChapters.length} de ${pres.length} capítulos${inChapters[0] ? ` · primeira aparição no capítulo ${inChapters[0].i + 1}` : ''}.` : 'Ainda não aparece no texto. Escreva o nome (ou um apelido) e ele é reconhecido sozinho.'),
      total
        ? h(
            'div.std-bars',
            {},
            pres.map((p) => h('button', { title: `${p.i + 1}. ${p.ch.title}: ${p.n} menções`, onclick: () => this.openChapter(p.ch.id, { find: p.n ? nameList(e)[0] : null }) }, h('i', { style: { height: Math.max(p.n ? 10 : 3, (p.n / max) * 100) + '%' } }))),
          )
        : null,
      together.size
        ? h(
            'div.std-with',
            {},
            h('small', {}, 'Divide capítulos com'),
            [...together.entries()]
              .sort((a, b) => b[1] - a[1])
              .slice(0, 8)
              .map(([id, n]) => {
                const o = this.entity(id);
                return h('button.std-chip', { onclick: () => this.openEntity(id) }, this.avatar(o, 'xs'), o.name, h('small', {}, `${n}`));
              }),
          )
        : null,
    );
    this.drawerBody.append(
      h('button.std-back', { onclick: () => ((this.entityId = null), this.renderDrawer()) }, icon('ArrowLeft'), k.label),
      h('div.std-hero', {}, photo, h('div', {}, name, role || h('small.muted', {}, k.one[0].toUpperCase() + k.one.slice(1)))),
      this.field('Apelidos e outros nomes', aliases),
      ...fields,
      custom,
      h('h4.std-sub', {}, icon('ChartNoAxesColumn'), 'Presença no livro'),
      presence,
      h(
        'div.std-actions',
        {},
        h('button.btn.sm', { title: 'Escreve o nome no ponto do cursor', onclick: () => this.insertName(e) }, icon('AtSign'), 'Inserir no texto'),
        e.photo ? h('button.btn.sm.ghost', { onclick: () => ((e.photo = null), touch(), this.renderDrawer()) }, icon('ImageOff'), 'Tirar foto') : null,
        h('button.btn.sm.ghost.danger', { onclick: () => this.trashEntity(e) }, icon('Trash2'), 'Lixeira'),
      ),
    );
  }
  async pickPhoto(e) {
    const files = await window.shelf.dialog.open('image', false);
    if (!files?.length) return;
    const src = await urlToDataUrl(fileUrl(files[0]));
    const img = new Image();
    img.src = src;
    await img.decode().catch(() => null);
    const s = Math.min(1, 320 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * s));
    c.height = Math.max(1, Math.round(img.naturalHeight * s));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    e.photo = c.toDataURL('image/jpeg', 0.86);
    this.dirty();
    this.renderDrawer();
  }
  insertName(e) {
    this.setView('text');
    this.ed.editor.chain().focus().insertContent({ type: 'text', text: e.name }).run();
  }
  async trashEntity(e) {
    const r = await confirm('Mover para a lixeira?', `A ficha de “${e.name}” sai da gaveta. O texto não muda, e você pode restaurá-la pela lixeira do livro.`, { ok: 'Mover para a lixeira', danger: true });
    if (r !== 'ok') return;
    this.data.entities = this.data.entities.filter((x) => x.id !== e.id);
    for (const ch of this.data.chapters) {
      if (ch.pov === e.id) ch.pov = null;
      if (ch.place === e.id) ch.place = null;
    }
    this.data.trash.unshift({ type: 'entity', item: e, at: Date.now() });
    this.entityId = null;
    this.dirty();
    this.refreshNames();
    this.render();
  }
  refreshNames() {
    const v = this.ed.editor?.view;
    if (v && !this.ed.editor.isDestroyed) v.dispatch(v.state.tr.setMeta(namesKey, true));
    this.refreshSoon();
  }

  // ---------- @ mentions ----------
  mentionOpen() {
    return this.mention.classList.contains('on') && this.mentionList?.length;
  }
  hideMention() {
    this.mention.classList.remove('on');
    this.mentionList = [];
  }
  checkMention() {
    const ed = this.ed.editor;
    const sel = ed.state.selection;
    if (!sel.empty || !this.data.entities.length || this.ed.mode !== 'visual') return this.hideMention();
    const $p = sel.$from;
    const before = $p.parent.textBetween(Math.max(0, $p.parentOffset - 32), $p.parentOffset, null, '￼');
    const m = /(?:^|[\s(“"—–-])@([\p{L}\p{N}][\p{L}\p{N} ]{0,23})?$/u.exec(before);
    if (!m) return this.hideMention();
    const q = fold(m[1] || '');
    const list = this.data.entities
      .filter((e) => !q || nameList(e).some((n) => fold(n).includes(q)))
      .sort((a, b) => (fold(a.name).startsWith(q) ? 0 : 1) - (fold(b.name).startsWith(q) ? 0 : 1))
      .slice(0, 7);
    if (!list.length) return this.hideMention();
    this.mentionList = list;
    this.mentionIdx = 0;
    this.mentionRange = { from: sel.from - (m[1] || '').length - 1, to: sel.from };
    const c = ed.view.coordsAtPos(sel.from);
    this.mention.style.left = Math.min(c.left, innerWidth - 270) + 'px';
    this.mention.style.top = Math.min(c.bottom + 6, innerHeight - 260) + 'px';
    this.mention.classList.add('on');
    this.paintMention();
  }
  paintMention() {
    this.mention.replaceChildren(
      h('small', {}, 'Gaveta · Enter insere'),
      ...this.mentionList.map((e, i) =>
        h(
          'button',
          { class: i === this.mentionIdx ? 'on' : '', onmousedown: (ev) => (ev.preventDefault(), this.insertMention(e)) },
          this.avatar(e, 'xs'),
          h('span', {}, e.name),
          h('small', {}, e.role || KINDS[e.kind].one),
        ),
      ),
    );
  }
  insertMention(e) {
    const r = this.mentionRange;
    this.hideMention();
    if (!e || !r) return;
    this.ed.editor.chain().focus().insertContentAt(r, { type: 'text', text: e.name + ' ' }).run();
  }

  // ---------- notes history ----------
  selectionQuote() {
    const ed = this.ed.editor;
    const { from, to, empty } = ed.state.selection;
    if (empty) return null;
    const t = ed.state.doc.textBetween(from, to, ' ').replace(/\s+/g, ' ').trim();
    return t ? t.slice(0, 400) : null;
  }
  noteFromSelection() {
    this.noteQuote = this.selectionQuote();
    this.drawerTab = 'notes';
    if (this.view !== 'text') this.view = 'text';
    this.render();
    setTimeout(() => this.drawer.querySelector('.stn-compose textarea')?.focus(), 40);
  }
  renderNotes() {
    let color = this.noteColor || NOTE_COLORS[0];
    const ta = this.autoGrow(h('textarea.input', { rows: 2, placeholder: 'Uma ideia, uma dúvida, algo para revisar…' }));
    const task = h('input', { type: 'checkbox' });
    const sw = h(
      'div.stn-colors',
      {},
      NOTE_COLORS.map((c) => h('button', { class: c === color ? 'on' : '', style: { background: c }, onclick: (ev) => ((color = this.noteColor = c), sw.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === ev.currentTarget))) })),
    );
    const add = () => {
      const text = ta.value.trim();
      if (!text && !this.noteQuote) return ta.focus();
      this.data.notes.unshift({ id: uid(), text, color, created: Date.now(), modified: null, chapterId: this.data.current, quote: this.noteQuote, task: task.checked, done: false });
      this.noteQuote = null;
      this.dirty();
      this.renderDrawer();
      toast('Anotação guardada');
    };
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        add();
      }
    });
    const quote = this.noteQuote
      ? h('div.stn-quote-pre', {}, icon('MessageSquareQuote'), h('span', {}, `“${this.noteQuote.slice(0, 160)}${this.noteQuote.length > 160 ? '…' : ''}”`), h('button.icon-btn.sm', { title: 'Não vincular ao trecho', onclick: () => ((this.noteQuote = null), this.renderDrawer()) }, icon('X')))
      : h('small.muted.stn-tip', {}, 'Selecione um trecho antes (ou use Ctrl+Shift+A) para vincular a anotação a ele.');
    const filters = h(
      'div.seg.stn-filter',
      {},
      [
        ['all', 'Todas'],
        ['chapter', 'Este capítulo'],
        ['tasks', 'Tarefas'],
      ].map(([id, l]) => h('button', { class: this.noteFilter === id ? 'on' : '', onclick: () => ((this.noteFilter = id), this.renderDrawer()) }, l)),
    );
    let notes = this.data.notes;
    if (this.noteFilter === 'chapter') notes = notes.filter((n) => n.chapterId === this.data.current);
    if (this.noteFilter === 'tasks') notes = notes.filter((n) => n.task).sort((a, b) => a.done - b.done);
    const pending = this.data.notes.filter((n) => n.task && !n.done).length;
    const list = h('div.stn-list');
    let lastDay = null;
    const dayLabel = (ts) => {
      const d = new Date(ts);
      const t0 = new Date();
      t0.setHours(0, 0, 0, 0);
      const diff = Math.round((t0 - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
      return diff === 0 ? 'Hoje' : diff === 1 ? 'Ontem' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: d.getFullYear() === t0.getFullYear() ? undefined : 'numeric' });
    };
    for (const n of notes) {
      const dl = dayLabel(n.created);
      if (this.noteFilter !== 'tasks' && dl !== lastDay) {
        list.append(h('h5.stn-day', {}, dl));
        lastDay = dl;
      }
      list.append(this.noteCard(n));
    }
    if (!notes.length) list.append(h('div.std-empty', {}, icon('NotebookPen'), h('p', {}, this.noteFilter === 'tasks' ? 'Nenhuma tarefa. Marque “Tarefa” ao anotar para lembrar de revisar.' : 'Nenhuma anotação ainda.')));
    this.drawerBody.append(
      h('div.stn-compose', {}, quote, ta, h('div.stn-row', {}, sw, h('label.stn-task', {}, task, 'Tarefa'), h('button.btn.sm.coral', { title: 'Guardar (Ctrl+Enter)', onclick: add }, icon('Plus'), 'Anotar'))),
      h('div.stn-bar', {}, filters, pending ? h('span.stn-pending', { title: 'Tarefas pendentes' }, icon('SquareCheck'), String(pending)) : null),
      list,
    );
  }
  noteCard(n) {
    const ch = this.data.chapters.find((c) => c.id === n.chapterId);
    const text = h('p.stn-text', { title: 'Clique para editar' }, n.text || h('i.muted', {}, 'sem texto'));
    text.addEventListener('click', () => {
      const ta = this.autoGrow(h('textarea.input', { rows: 2 }, n.text || ''));
      const done = () => {
        if (ta.value !== n.text) {
          n.text = ta.value.trim();
          n.modified = Date.now();
          this.dirty();
        }
        this.renderDrawer();
      };
      ta.addEventListener('blur', done);
      ta.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
          e.preventDefault();
          e.stopPropagation();
          ta.blur();
        }
      });
      text.replaceWith(ta);
      ta.focus();
    });
    const cb = n.task ? h('input', { type: 'checkbox', checked: n.done, title: 'Concluída' }) : null;
    cb?.addEventListener('change', () => ((n.done = cb.checked), this.dirty(), this.renderDrawer()));
    const time = new Date(n.created).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    return h(
      'div.stn-note',
      { class: n.done ? 'done' : '', style: { '--c': n.color } },
      h('div.stn-top', {}, cb, h('small', {}, `${time}${n.modified ? ' · editada' : ''}`), ch ? h('button.stn-ch', { title: 'Ir para o capítulo', onclick: () => this.openChapter(ch.id, { find: n.quote }) }, icon('BookOpen'), ch.title) : h('small.muted', {}, 'capítulo removido'), h('button.icon-btn.sm', { title: 'Apagar anotação', onclick: () => this.deleteNote(n) }, icon('Trash2'))),
      n.quote ? h('button.stn-quote', { title: 'Mostrar o trecho no texto', onclick: () => ch && this.openChapter(ch.id, { find: n.quote }) }, `“${n.quote.slice(0, 220)}${n.quote.length > 220 ? '…' : ''}”`) : null,
      text,
    );
  }
  async deleteNote(n) {
    const r = await confirm('Apagar anotação?', 'Ela vai para a lixeira do livro.', { ok: 'Apagar', danger: true });
    if (r !== 'ok') return;
    this.data.notes = this.data.notes.filter((x) => x.id !== n.id);
    this.data.trash.unshift({ type: 'note', item: n, at: Date.now() });
    this.dirty();
    this.renderDrawer();
  }

  // ---------- trash ----------
  async trashDialog() {
    const label = { chapter: 'Capítulo', entity: 'Ficha', note: 'Anotação' };
    const list = h('div.st-trash');
    const paint = () => {
      list.replaceChildren(
        ...(this.data.trash.length
          ? this.data.trash.map((t, i) =>
              h(
                'div.st-trash-row',
                {},
                icon(t.type === 'chapter' ? 'BookText' : t.type === 'entity' ? KINDS[t.item.kind]?.icon || 'UserRound' : 'NotebookPen'),
                h('span', {}, h('b', {}, t.item.title || t.item.name || (t.item.text || '').slice(0, 60) || 'Anotação'), h('small', {}, `${label[t.type]} · ${new Date(t.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`)),
                h('button.btn.sm', { onclick: () => (this.restore(i), paint()) }, icon('Undo2'), 'Restaurar'),
                h('button.icon-btn.sm', { title: 'Excluir de vez', onclick: () => (this.data.trash.splice(i, 1), this.dirty(), this.render(), paint()) }, icon('X')),
              ),
            )
          : [h('div.std-empty', {}, icon('Trash2'), h('p', {}, 'A lixeira do livro está vazia.'))]),
      );
    };
    paint();
    await modal({ title: 'Lixeira do livro', icon: 'Trash2', body: h('div', {}, h('p.muted', {}, 'Capítulos, fichas e anotações removidos ficam aqui até você excluir de vez.'), list), actions: [{ label: 'Fechar', primary: true }] });
  }
  restore(i) {
    const [t] = this.data.trash.splice(i, 1);
    if (t.type === 'chapter') this.data.chapters.splice(Math.min(t.index ?? this.data.chapters.length, this.data.chapters.length), 0, t.item);
    else if (t.type === 'entity') this.data.entities.push(t.item);
    else this.data.notes.unshift(t.item);
    this.dirty();
    if (t.type === 'entity') this.refreshNames();
    this.render();
    toast('Restaurado');
  }

  // ---------- goals ----------
  track() {
    const total = this.totals().words;
    const d = today();
    const st = this.data.stats;
    if (!st.base || st.base.day !== d) st.base = { day: d, total: total - (st.days[d] || 0) };
    const written = Math.max(0, total - st.base.total);
    if (written !== (st.days[d] || 0)) {
      st.days[d] = written;
      this.renderLeft();
      this.ed.renderStatusSoon();
    }
  }
  streak() {
    const goal = this.data.goals.daily || 1;
    let n = 0;
    const d = new Date();
    if ((this.data.stats.days[today()] || 0) < goal) d.setDate(d.getDate() - 1); // today still open
    for (;;) {
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if ((this.data.stats.days[k] || 0) >= goal) n++;
      else break;
      d.setDate(d.getDate() - 1);
    }
    return n;
  }
  async goalsDialog() {
    const g = this.data.goals;
    const total = h('input.input', { type: 'number', min: 0, step: 1000, value: g.total || '' , placeholder: 'ex.: 80000' });
    const daily = h('input.input', { type: 'number', min: 0, step: 50, value: g.daily || '', placeholder: 'ex.: 500' });
    const t = this.totals();
    const days = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      days.push({ k, n: this.data.stats.days[k] || 0, label: d.toLocaleDateString('pt-BR', { weekday: 'narrow' }), title: d.toLocaleDateString('pt-BR') });
    }
    const max = Math.max(g.daily || 1, ...days.map((d) => d.n));
    const best = Math.max(0, ...Object.values(this.data.stats.days));
    const pct = g.total ? Math.min(100, Math.round((t.words / g.total) * 100)) : 0;
    const body = h(
      'div.st-goals',
      {},
      h(
        'div.st-goal-nums',
        {},
        h('div', {}, h('b', {}, fmtN(this.data.stats.days[today()] || 0)), h('small', {}, 'palavras hoje')),
        h('div', {}, h('b', {}, String(this.streak())), h('small', {}, 'dias seguidos na meta')),
        h('div', {}, h('b', {}, fmtN(best)), h('small', {}, 'melhor dia')),
        h('div', {}, h('b', {}, fmtN(t.words)), h('small', {}, 'palavras no livro')),
      ),
      h('div.st-days', {}, days.map((d) => h('div', { title: `${d.title}: ${fmtN(d.n)} palavras`, class: g.daily && d.n >= g.daily ? 'hit' : '' }, h('i', { style: { height: Math.max(d.n ? 6 : 2, (d.n / max) * 100) + '%' } }), h('small', {}, d.label)))),
      g.total ? h('div.std-ratio', {}, h('span', {}, `Livro: ${pct}%`), h('i.bar', {}, h('i', { style: { width: pct + '%' } })), h('span', {}, `meta ${fmtN(g.total)}`)) : null,
      h('div.st-goal-form', {}, this.field('Meta do livro (palavras)', total), this.field('Meta diária (palavras)', daily)),
      h('small.muted', {}, 'As palavras do dia são contadas sozinhas enquanto você escreve neste livro.'),
    );
    const r = await modal({ title: 'Metas de escrita', icon: 'Target', body, actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar metas', primary: true, value: 'ok' }] });
    if (r !== 'ok') return;
    g.total = Math.max(0, parseInt(total.value, 10) || 0);
    g.daily = Math.max(0, parseInt(daily.value, 10) || 0);
    this.dirty();
    this.render();
  }

  /** Extra bits for the editor's status bar. */
  statusBits() {
    const ch = this.cur();
    const s = this.stat(ch);
    const t = this.totals();
    const day = this.data.stats.days[today()] || 0;
    const goal = this.data.goals.daily || 0;
    const p = goal ? Math.min(1, day / goal) : 0;
    return [
      h('span', {}, `${fmtN(s.words)} palavras no capítulo · ${fmtN(t.words)} no livro`),
      goal
        ? h(
            'button.st-ring',
            { title: `Hoje: ${fmtN(day)} de ${fmtN(goal)} palavras`, onclick: () => this.goalsDialog() },
            h('i', { style: { background: `conic-gradient(var(--coral) ${p * 360}deg, var(--line) 0)` } }),
            `${fmtN(day)}/${fmtN(goal)}`,
          )
        : null,
    ];
  }

  destroy() {
    this.refreshSoon.cancel();
    this.trackSoon.cancel();
    this.namesSoon.cancel();
    this.mention.remove();
    document.removeEventListener('keydown', this.escHandler);
    if (this.ed.root.classList.contains('focus')) document.body.classList.remove('st-focus');
  }
}

export { TextSelection };
