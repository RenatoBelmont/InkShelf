import { feat } from '../lib/features.js';
import { ReadAloud } from './tts.js';
import { ReadingTracker } from './tracker.js';
import { h, icon, showMenu, popover, closeMenu, prompt, toast, debounce, fileUrl, esc, modal } from '../ui/ui.js';
import { state, setSetting } from '../lib/state.js';
import { displayTitle, TYPE_LABEL } from '../hub/books.js';

export const HL_COLORS = [
  { id: 'yellow', c: '#f7d84a', name: 'Amarelo' },
  { id: 'green', c: '#8fd18f', name: 'Verde' },
  { id: 'pink', c: '#f29bb6', name: 'Rosa' },
  { id: 'blue', c: '#8cc1f0', name: 'Azul' },
  { id: 'purple', c: '#b9a8f0', name: 'Lilás' },
];

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/**
 * Shared reader chrome: soft yellow top bar, rounded page stage, tool column,
 * coral player-like bottom bar and a side panel (contents, notes, bookmarks, search).
 */
export class ReaderBase {
  constructor(root, { path, item, onTitle }) {
    this.root = root;
    this.path = path;
    this.item = item;
    this.onTitle = onTitle;
    this.ann = { highlights: [], bookmarks: [] };
    this.sideTab = 'toc';
    this.sideOpen = false;
    this.tool = 'hand';
    this.hlColor = HL_COLORS[0].c;
    this.saveAnn = debounce(() => window.shelf.ann.set(this.path, this.ann), 400);
    this.saveProgress = debounce((patch) => this.item && window.shelf.library.update(this.item.id, patch), 800);
    this.tts = new ReadAloud(this);
  }

  get title() {
    return this.item ? displayTitle(this.item) : this.path.split(/[\\/]/).pop();
  }

  modes() {
    return [
      { id: 'spread', label: 'Página dupla', icon: 'BookOpen' },
      { id: 'flip', label: 'Livro 3D', icon: 'BookOpenText' },
      { id: 'scroll', label: 'Rolagem', icon: 'ScrollText' },
    ];
  }

  buildChrome() {
    const r = this.root;
    r.classList.add('reader');
    r.dataset.rtheme = state.settings.readerTheme || 'paper';
    this.mode = state.settings.readerMode || 'spread';
    if (!this.modes().find((m) => m.id === this.mode && !m.disabled)) this.mode = 'spread';

    this.modeSeg = h(
      'div.r-seg',
      {},
      this.modes().map((m) =>
        h('button', { class: m.id === this.mode ? 'on' : '', title: m.disabled ? m.disabled : m.label, disabled: !!m.disabled, onclick: () => this.setMode(m.id), dataset: { mode: m.id } }, icon(m.icon), h('span', {}, m.label)),
      ),
    );
    this.themeSeg = h(
      'div.r-swatches',
      {},
      [
        ['paper', 'Papel'],
        ['sepia', 'Sépia'],
        ['night', 'Noite'],
      ].map(([id, label]) => h('button', { class: 'sw-' + id + (r.dataset.rtheme === id ? ' on' : ''), title: label, onclick: () => this.setTheme(id) })),
    );
    this.bmBtn = h('button.r-btn', { title: 'Marcar esta página (B)', onclick: () => this.toggleBookmark() }, icon('Bookmark'));
    this.zoomLabel = h('span.r-zoom-label', {}, '100%');
    const top = h(
      'div.r-top',
      {},
      h('button.r-btn', { title: 'Painel lateral', onclick: () => this.toggleSide() }, icon('PanelLeft')),
      h('div.r-search', { onclick: () => this.openSide('search') }, icon('Search'), h('span', {}, 'Buscar no texto, sumário ou notas')),
      h('div.r-spacer'),
      h('div.r-card', {}, this.modeSeg, h('i.r-card-sep'), h('div.r-zoom', {}, h('button.r-btn.sm', { title: 'Diminuir (Ctrl -)', onclick: () => this.zoom(-1) }, icon('Minus')), this.zoomLabel, h('button.r-btn.sm', { title: 'Aumentar (Ctrl +)', onclick: () => this.zoom(1) }, icon('Plus'))), h('i.r-card-sep'), this.themeSeg),
      h('button.r-btn', { title: 'Imprimir (Ctrl+P)', onclick: () => this.printDialog() }, icon('Printer')),
      this.bmBtn,
    );

    this.sideTabs = h('div.r-side-tabs');
    this.sideBody = h('div.r-side-body');
    this.side = h('aside.r-side', {}, this.sideTabs, this.sideBody);
    this.stage = h('div.r-stage', { tabindex: 0 });
    const tool = (id, ico, title) => h('button.r-tool', { title, dataset: { tool: id }, onclick: () => this.setTool(id) }, icon(ico));
    this.toolsCol = h(
      'div.r-tools',
      {},
      tool('hand', 'Hand', 'Navegar: arraste ou role o mouse para virar a página'),
      tool('select', 'TextCursor', 'Selecionar texto (para copiar, grifar ou comentar)'),
      tool('highlight', 'Highlighter', 'Grifar ao selecionar'),
      (this.toolColor = h('button.r-tool.color', { title: 'Cor do grifo', onclick: (e) => this.pickColor(e.currentTarget) }, h('i', { style: { background: this.hlColor } }))),
      (this.ttsBtn = feat('tts') ? h('button.r-tool', { title: 'Ler em voz alta (L)', onclick: () => this.tts.toggle() }, icon('AudioLines')) : null),
      (this.aidsBtn = feat('aids') ? h('button.r-tool', { title: 'Ajudas de leitura: régua, leitura dinâmica, letra para dislexia', onclick: (e) => this.aidsMenu(e.currentTarget) }, icon('Glasses')) : null),
      this.extraTools?.() || null,
    );
    const body = h('div.r-body', {}, this.side, h('div.r-stage-wrap', {}, this.stage), this.toolsCol);

    const it = this.item;
    const cover = it?.customCover || it?.cover;
    this.slider = h('input.r-slider', { type: 'range', min: 0, max: 1000, value: 0 });
    this.slider.addEventListener('input', () => this.onSlider(this.slider.value / 1000, false));
    this.slider.addEventListener('change', () => this.onSlider(this.slider.value / 1000, true));
    this.pageLabel = h('span.r-page');
    this.pctLabel = h('span.r-pct');
    this.pageBig = h('button.r-big', { title: 'Ir para a página…', onclick: () => this.askPage() }, h('b', {}, '1'));
    const sideBtn = (tab, ico, title) => h('button.r-btn', { title, onclick: () => (this.sideOpen && this.sideTab === tab ? this.toggleSide(false) : this.openSide(tab)) }, icon(ico));
    const bottom = h(
      'div.r-bottom',
      {},
      h(
        'div.r-left',
        {},
        h('div.r-cover', {}, cover ? h('img', { src: fileUrl(cover) }) : h('span', {}, TYPE_LABEL[it?.type] || '')),
        h('div.r-info', {}, h('b', {}, this.title), h('small', {}, it?.author ? 'Por ' + it.author : TYPE_LABEL[it?.type] || '', it?.author ? h('span.r-dim', {}, '  |  ' + (TYPE_LABEL[it?.type] || '')) : '')),
      ),
      h(
        'div.r-center',
        {},
        h(
          'div.r-controls',
          {},
          h('button.r-play', { title: 'Início', onclick: () => this.goToFraction(0) }, icon('ChevronsLeft')),
          h('button.r-play', { title: 'Página anterior (←)', onclick: () => this.prev() }, icon('ChevronLeft')),
          this.pageBig,
          h('button.r-play', { title: 'Próxima página (→)', onclick: () => this.next() }, icon('ChevronRight')),
          h('button.r-play', { title: 'Fim', onclick: () => this.goToFraction(1) }, icon('ChevronsRight')),
        ),
        h('div.r-track', {}, this.slider),
      ),
      h('div.r-right', {}, h('div.r-meta', {}, this.pageLabel, this.pctLabel), sideBtn('toc', 'ListTree', 'Sumário'), sideBtn('notes', 'NotebookPen', 'Notas e grifos'), sideBtn('marks', 'Bookmark', 'Marcadores'), h('button.r-btn', { title: 'Tela cheia (F11)', onclick: () => this.fullscreen() }, icon('Maximize2'))),
    );
    r.append(top, body, bottom);
    this.tracker = new ReadingTracker(this);
    this.setTool(state.settings.readerTool === 'select' ? 'select' : 'hand');
    this.onActivate();
    this.renderSideTabs();
    this.setupGestures();
    this.stage.addEventListener('keydown', (e) => this.onKey(e));
    r.addEventListener('keydown', (e) => {
      if (e.target === this.stage || e.target.closest?.('input, textarea')) return;
      this.onKey(e);
    });
  }

  aidsMenu(anchor) {
    import('./aids.js').then((m) => (m.ensureReadingFonts(), m.aidsMenu(this, anchor)));
  }

  onTtsChange(on) {
    this.ttsBtn?.classList.toggle('on', on);
  }

  async askPage() {
    const total = this.totalPages?.();
    const v = await prompt('Ir para a página', { label: total ? `Página de 1 a ${total}` : 'Número da página', value: '', placeholder: 'Ex.: 12', ok: 'Ir', icon: 'BookOpen' });
    const n = parseInt(v, 10);
    if (n) this.goToPage?.(n);
  }

  /** Mouse wheel and drag turn pages (hand tool); Ctrl + wheel zooms. */
  setupGestures() {
    let acc = 0;
    let lastTurn = 0;
    let accReset;
    this.stage.addEventListener(
      'wheel',
      (e) => {
        if (e.ctrlKey) {
          e.preventDefault();
          if (performance.now() - lastTurn > 120) {
            lastTurn = performance.now();
            this.zoom(e.deltaY < 0 ? 1 : -1);
          }
          return;
        }
        if (this.mode === 'scroll') return;
        e.preventDefault();
        this.wheelTurn(e.deltaY || e.deltaX);
      },
      { passive: false },
    );
    this.wheelTurn = (delta) => {
      clearTimeout(accReset);
      accReset = setTimeout(() => (acc = 0), 220);
      acc += delta;
      if (Math.abs(acc) < 50 || performance.now() - lastTurn < 420) return;
      lastTurn = performance.now();
      const dir = acc > 0 ? 1 : -1;
      acc = 0;
      dir > 0 ? this.next() : this.prev();
    };

    let drag = null;
    this.stage.addEventListener('dragstart', (e) => this.tool === 'hand' && e.preventDefault());
    this.stage.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || this.tool !== 'hand' || this.mode === 'flip') return;
      if (e.target.closest('button, input, .hl-note, a')) return;
      drag = { x: e.clientX, y: e.clientY, top: this.stage.scrollTop, moved: false, id: e.pointerId };
    });
    this.stage.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > 6) {
        drag.moved = true;
        this.stage.setPointerCapture(e.pointerId);
        this.root.classList.add('dragging');
      }
      if (!drag.moved) return;
      if (this.mode === 'scroll') this.stage.scrollTop = drag.top - dy;
      else this.dragFeedback?.(dx);
    });
    const end = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x;
      const moved = drag.moved;
      drag = null;
      this.root.classList.remove('dragging');
      this.dragFeedback?.(0);
      if (!moved || this.mode === 'scroll') return;
      this.suppressClick = performance.now() + 300;
      if (dx < -50) this.next();
      else if (dx > 50) this.prev();
    };
    this.stage.addEventListener('pointerup', end);
    this.stage.addEventListener('pointercancel', end);
  }

  onKey(e) {
    if (e.target.closest?.('input, textarea, [contenteditable]') && e.target !== this.stage) return;
    const k = e.key;
    if (k === 'ArrowRight' || k === 'PageDown' || (k === ' ' && this.mode !== 'scroll')) {
      e.preventDefault();
      this.next();
    } else if (k === 'ArrowLeft' || k === 'PageUp') {
      e.preventDefault();
      this.prev();
    } else if (k === 'Home') {
      e.preventDefault();
      this.goToFraction(0);
    } else if (k === 'End') {
      e.preventDefault();
      this.goToFraction(1);
    } else if (e.ctrlKey && (k === '=' || k === '+')) {
      e.preventDefault();
      this.zoom(1);
    } else if (e.ctrlKey && k === '-') {
      e.preventDefault();
      this.zoom(-1);
    } else if (e.ctrlKey && k.toLowerCase() === 'p') {
      e.preventDefault();
      this.printDialog();
    } else if (e.ctrlKey && k.toLowerCase() === 'f') {
      e.preventDefault();
      this.openSide('search');
    } else if ((k === 'ArrowDown' || k === 'ArrowUp') && this.ruler?.on && this.mode !== 'scroll') {
      e.preventDefault();
      this.ruler.step(k === 'ArrowDown' ? 1 : -1);
    } else if (k.toLowerCase() === 'r' && !e.ctrlKey && !e.altKey && feat('aids')) {
      import('./aids.js').then((m) => m.toggleRuler(this));
    } else if (k.toLowerCase() === 'b' && !e.ctrlKey) {
      this.toggleBookmark();
    } else if (k.toLowerCase() === 'h' && !e.ctrlKey) {
      this.setTool('hand');
    } else if (k.toLowerCase() === 't' && !e.ctrlKey) {
      this.setTool('select');
    } else if (k.toLowerCase() === 'l' && !e.ctrlKey && feat('tts')) {
      if (!this.tts.active) this.tts.start();
      else if (this.tts.playing) this.tts.pause();
      else this.tts.play();
    }
  }

  /**
   * Asks what to print (whole book, current page or chapter, a page range),
   * then opens the print window with them. Readers implement
   * printScopes() and printHtml(scope, onProgress).
   */
  async printDialog() {
    if (this.printing || this.printAsking) return;
    const scopes = this.printScopes?.() || [];
    if (!scopes.length) return;
    let pick = scopes[0].id;
    const range = h('input.input', { placeholder: 'Ex.: 1-5, 8, 11-13', style: { marginTop: '8px' }, oninput: () => setPick('range') });
    const rows = scopes.map((sc) =>
      h(
        'label.print-opt',
        { dataset: { id: sc.id }, onclick: () => setPick(sc.id) },
        h('input', { type: 'radio', name: 'print-scope', checked: sc.id === pick }),
        h('span', {}, h('b', {}, sc.label), sc.hint ? h('small', {}, sc.hint) : null),
      ),
    );
    const setPick = (id) => {
      pick = id;
      rows.forEach((r) => (r.querySelector('input').checked = r.dataset.id === id));
    };
    const body = h('div.print-opts', {}, rows, scopes.some((sc) => sc.id === 'range') ? range : null, h('p.print-note', {}, 'Em seguida você vê a prévia e escolhe a impressora, o papel, as margens e as cópias.'));
    this.printAsking = true;
    const ok = await modal({ title: 'Imprimir', icon: 'Printer', body, actions: [{ label: 'Cancelar', value: null }, { label: 'Continuar', primary: true, value: 'ok', icon: 'Printer' }] });
    this.printAsking = false;
    if (ok !== 'ok') return;
    const scope = { id: pick, range: range.value };
    this.printing = true;
    const note = toast('Preparando a impressão…', 'info', 60000);
    try {
      const doc = await this.printHtml(scope, (done, total) => note && (note.lastChild.textContent = `Preparando a impressão… ${done} de ${total}`));
      if (!doc) return;
      note?.remove?.();
      const { openPrintDialog, picturesHtml, withGeo, nearestPaper } = await import('../lib/print-dialog.js');
      const near = doc.size && nearestPaper(doc.size.w, doc.size.h);
      await openPrintDialog({
        title: this.title,
        header: false,
        docSize: near?.docSize,
        // pictures of pages already have their margins
        base: doc.pics ? { size: near?.size, orient: near?.orient, margins: Array(4).fill(near ? 0 : 10) } : {},
        build: (geo) => (doc.pics ? picturesHtml(doc.pics, geo, this.title) : withGeo(doc.html, geo)),
      });
    } catch (e) {
      console.error(e);
      toast('Não foi possível imprimir: ' + (e?.message || e), 'err', 5000);
    } finally {
      note?.remove?.();
      this.printing = false;
    }
  }

  /** "1-5, 8" → [1,2,3,4,5,8], kept within 1..max. */
  parseRange(text, max) {
    const out = new Set();
    for (const part of String(text || '').split(/[,;\s]+/)) {
      const m = part.match(/^(\d+)(?:-(\d+))?$/);
      if (!m) continue;
      let a = +m[1];
      let b = m[2] ? +m[2] : a;
      if (a > b) [a, b] = [b, a];
      for (let i = Math.max(1, a); i <= Math.min(max, b); i++) out.add(i);
    }
    return [...out].sort((x, y) => x - y);
  }

  setTool(t) {
    this.tool = t;
    this.toolsCol.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
    this.root.classList.toggle('tool-text', t !== 'hand');
    this.root.classList.toggle('tool-hand', t === 'hand');
    if (t === 'hand') window.getSelection()?.removeAllRanges();
    this.onToolChange?.(t);
  }

  pickColor(anchor) {
    const box = h(
      'div.hl-pop',
      {},
      HL_COLORS.map((c) =>
        h('button.hl-sw', {
          style: { background: c.c },
          class: this.hlColor === c.c ? 'on' : '',
          title: c.name,
          onclick: () => {
            closeMenu();
            this.hlColor = c.c;
            this.toolColor.firstChild.style.background = c.c;
            if (this.tool === 'hand') this.setTool('highlight');
          },
        }),
      ),
    );
    popover(anchor, box, { className: 'hl-menu', align: 'end' });
  }

  setTheme(id) {
    this.root.dataset.rtheme = id;
    this.themeSeg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.classList.contains('sw-' + id)));
    setSetting({ readerTheme: id });
    this.onThemeChange?.(id);
  }

  setMode(id) {
    if (id === this.mode) return;
    this.mode = id;
    this.modeSeg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.mode === id));
    setSetting({ readerMode: id });
    this.applyMode();
  }

  fullscreen() {
    window.shelf.win.fullscreen();
  }

  toggleSide(force) {
    this.sideOpen = force ?? !this.sideOpen;
    this.root.classList.toggle('side-open', this.sideOpen);
    if (this.sideOpen) this.renderSide();
    setTimeout(() => this.onResize?.(), 260);
  }

  openSide(tab) {
    this.sideTab = tab;
    this.renderSideTabs();
    this.toggleSide(true);
    if (tab === 'search') setTimeout(() => this.sideBody.querySelector('input')?.focus(), 50);
  }

  renderSideTabs() {
    const tabs = [
      ['toc', 'Sumário', 'ListTree'],
      ['notes', 'Notas', 'Highlighter'],
      ['marks', 'Marcadores', 'Bookmark'],
      ['search', 'Busca', 'Search'],
    ];
    this.sideTabs.replaceChildren(
      ...tabs.map(([id, label, ico]) =>
        h(
          'button',
          {
            class: this.sideTab === id ? 'on' : '',
            title: label,
            onclick: () => {
              this.sideTab = id;
              this.renderSideTabs();
              this.renderSide();
            },
          },
          icon(ico),
          h('span', {}, label),
        ),
      ),
    );
  }

  renderSide() {
    if (!this.sideOpen) return;
    const t = this.sideTab;
    if (t === 'toc') this.renderToc();
    else if (t === 'notes') this.renderNotes();
    else if (t === 'marks') this.renderMarks();
    else this.renderSearch();
  }

  async renderToc() {
    const items = await this.getToc();
    if (!items?.length) {
      this.sideBody.replaceChildren(h('div.r-empty', {}, icon('ListTree'), 'Este arquivo não tem sumário.'));
      return;
    }
    const build = (list, depth = 0) =>
      list.map((it) => [
        h('button.r-toc', { style: { paddingLeft: 12 + depth * 14 + 'px' }, onclick: () => this.goToTocItem(it) }, h('span', {}, it.title), it.pageLabel ? h('small', {}, it.pageLabel) : null),
        it.items?.length ? build(it.items, depth + 1) : null,
      ]);
    this.sideBody.replaceChildren(h('div.r-list', {}, build(items)));
  }

  renderNotes() {
    const hls = [...this.ann.highlights].sort((a, b) => this.compareLoc(a, b));
    if (!hls.length) {
      this.sideBody.replaceChildren(h('div.r-empty', {}, icon('Highlighter'), 'Selecione um trecho do texto e escolha uma cor para grifar.'));
      return;
    }
    const exportBtn = h('button.r-mini', { onclick: () => this.exportNotes() }, icon('Download'), 'Exportar notas (.md)');
    this.sideBody.replaceChildren(
      exportBtn,
      h(
        'div.r-list',
        {},
        hls.map((hl) =>
          h(
            'div.r-note',
            { style: { '--hl': hl.color }, onclick: () => this.goToHighlight(hl) },
            h('div.r-note-head', {}, h('i'), h('small', {}, this.locLabel(hl)), h('button.r-x', { title: 'Editar nota', onclick: (e) => (e.stopPropagation(), this.editNote(hl)) }, icon('MessageSquarePlus')), h('button.r-x', { title: 'Apagar', onclick: (e) => (e.stopPropagation(), this.deleteHighlight(hl)) }, icon('Trash2'))),
            h('p', {}, hl.text),
            hl.note ? h('div.r-note-note', {}, hl.note) : null,
          ),
        ),
      ),
    );
  }

  renderMarks() {
    const bms = [...this.ann.bookmarks].sort((a, b) => this.compareLoc(a, b));
    this.sideBody.replaceChildren(
      h('button.r-mini', { onclick: () => this.toggleBookmark() }, icon('BookmarkPlus'), 'Marcar posição atual'),
      bms.length
        ? h(
            'div.r-list',
            {},
            bms.map((b) =>
              h('div.r-mark', { onclick: () => this.goToBookmark(b) }, icon('Bookmark'), h('span', {}, b.label), h('button.r-x', { title: 'Remover', onclick: (e) => (e.stopPropagation(), this.removeBookmark(b)) }, icon('X'))),
            ),
          )
        : h('div.r-empty', {}, icon('Bookmark'), 'Nenhum marcador ainda. Aperte B para marcar a página.'),
    );
  }

  renderSearch() {
    const input = h('input.r-input', { placeholder: 'Buscar no texto…', value: this.lastQuery || '' });
    const results = h('div.r-list');
    const run = async () => {
      const q = input.value.trim();
      this.lastQuery = q;
      if (q.length < 2) {
        results.replaceChildren();
        return;
      }
      results.replaceChildren(h('div.r-empty', {}, h('div.spinner'), 'Procurando…'));
      const token = (this.searchToken = {});
      const hits = [];
      const flush = () => {
        if (this.searchToken !== token) return;
        results.replaceChildren(
          h('div.r-count', {}, `${hits.length} ${hits.length === 1 ? 'resultado' : 'resultados'}`),
          ...hits.slice(0, 300).map((hit) =>
            h('button.r-hit', { onclick: () => this.goToSearchHit(hit, q) }, h('small', {}, hit.label), h('span', { html: highlightTerm(hit.excerpt, q) })),
          ),
        );
      };
      await this.search(q, (found) => {
        hits.push(...found);
      }, token);
      flush();
    };
    input.addEventListener('keydown', (e) => e.key === 'Enter' && run());
    input.addEventListener('input', debounce(run, 500));
    this.sideBody.replaceChildren(h('div.r-search-box', {}, icon('Search'), input), results);
    if (this.lastQuery) run();
  }

  // ---------- annotations ----------
  async loadAnnotations() {
    this.ann = await window.shelf.ann.get(this.path);
    this.ann.highlights ||= [];
    this.ann.bookmarks ||= [];
  }

  addHighlight(data) {
    const hl = { id: uid(), color: this.hlColor, created: Date.now(), note: '', ...data };
    this.ann.highlights.push(hl);
    this.saveAnn();
    this.onAnnotationsChanged();
    return hl;
  }

  async editNote(hl) {
    const v = await prompt('Nota do grifo', { label: `“${(hl.text || '').slice(0, 90)}${hl.text?.length > 90 ? '…' : ''}”`, value: hl.note || '', placeholder: 'Escreva sua nota…', ok: 'Salvar', icon: 'MessageSquare' });
    if (v == null) return;
    hl.note = v.trim();
    hl.updated = Date.now();
    this.saveAnn();
    this.onAnnotationsChanged();
  }

  deleteHighlight(hl) {
    this.ann.highlights = this.ann.highlights.filter((x) => x.id !== hl.id);
    this.saveAnn();
    this.onAnnotationsChanged(hl);
  }

  recolor(hl, color) {
    hl.color = color;
    hl.updated = Date.now();
    this.saveAnn();
    this.onAnnotationsChanged();
  }

  onAnnotationsChanged() {
    this.renderHighlights?.();
    if (this.sideOpen && this.sideTab === 'notes') this.renderNotes();
  }

  toggleBookmark() {
    const loc = this.currentBookmarkLoc();
    if (!loc) return;
    const existing = this.ann.bookmarks.find((b) => this.sameBookmark(b, loc));
    if (existing) {
      this.removeBookmark(existing);
      toast('Marcador removido', 'info');
    } else {
      this.ann.bookmarks.push({ id: uid(), created: Date.now(), ...loc });
      this.saveAnn();
      toast('Página marcada');
    }
    this.updateBookmarkBtn();
    if (this.sideOpen && this.sideTab === 'marks') this.renderMarks();
  }

  removeBookmark(b) {
    this.ann.bookmarks = this.ann.bookmarks.filter((x) => x.id !== b.id);
    this.saveAnn();
    this.updateBookmarkBtn();
    if (this.sideOpen && this.sideTab === 'marks') this.renderMarks();
  }

  updateBookmarkBtn() {
    const loc = this.currentBookmarkLoc();
    const on = !!(loc && this.ann.bookmarks.find((b) => this.sameBookmark(b, loc)));
    this.bmBtn.classList.toggle('on', on);
    this.root.classList.toggle('bookmarked', on);
  }

  /** Floating toolbar shown after a selection, or when clicking an existing highlight. */
  selectionPopover(rect, { onColor, onNote, onCopy, existing, text }) {
    const anchor = { x: rect.left + rect.width / 2 - 120, y: rect.bottom + 10 };
    const cardAt = { x: Math.max(12, rect.left + rect.width / 2 - 190), y: rect.bottom + 10 };
    const word = text && text.length <= 40 && text.split(/\s+/).length <= 3 && /\p{L}/u.test(text);
    const look = (kind) => {
      closeMenu();
      import('./lookup.js').then((m) => (kind === 'dict' ? m.showDefinition(cardAt, text) : m.showTranslation(cardAt, text)));
    };
    const el = h(
      'div.hl-pop',
      {},
      HL_COLORS.map((c) =>
        h('button.hl-sw', {
          style: { background: c.c },
          class: existing?.color === c.c ? 'on' : '',
          title: c.name,
          onclick: () => {
            closeMenu();
            onColor(c.c);
          },
        }),
      ),
      h('i.hl-sep'),
      h('button.hl-act', { title: existing ? 'Editar nota' : 'Grifar e comentar', onclick: () => (closeMenu(), onNote()) }, icon('MessageSquarePlus')),
      onCopy ? h('button.hl-act', { title: 'Copiar', onclick: () => (closeMenu(), onCopy()) }, icon('Copy')) : null,
      word && feat('dict') ? h('button.hl-act', { title: 'Dicionário', onclick: () => look('dict') }, icon('BookA')) : null,
      text && text.length <= 3000 && feat('dict') ? h('button.hl-act', { title: 'Traduzir', onclick: () => look('tr') }, icon('Languages')) : null,
      existing ? h('button.hl-act.danger', { title: 'Apagar grifo', onclick: () => (closeMenu(), this.deleteHighlight(existing)) }, icon('Trash2')) : null,
    );
    popover(anchor, el, { className: 'hl-menu' });
  }

  async exportNotes() {
    const hls = [...this.ann.highlights].sort((a, b) => this.compareLoc(a, b));
    let md = `# Notas — ${this.title}\n\n`;
    for (const hl of hls) {
      md += `> ${hl.text.replace(/\n/g, ' ')}\n\n— *${this.locLabel(hl)}*\n\n`;
      if (hl.note) md += `${hl.note}\n\n`;
      md += '---\n\n';
    }
    const out = await window.shelf.dialog.save({ defaultPath: `Notas - ${this.title}.md`, filters: [{ name: 'Markdown', extensions: ['md'] }] });
    if (!out) return;
    await window.shelf.file.writeText(out, md);
    toast('Notas exportadas');
  }

  updateProgress(fraction, label, pctText, big) {
    this.slider.value = Math.round(fraction * 1000);
    this.slider.style.setProperty('--p', fraction * 100 + '%');
    this.pageLabel.textContent = label;
    this.pctLabel.textContent = pctText ?? Math.round(fraction * 100) + '%';
    this.pageBig.firstChild.textContent = big ?? String(label).split(/[\s/–]/)[0];
    this.updateBookmarkBtn();
    this.tracker?.progress(fraction);
  }

  isDirty() {
    return false;
  }

  onActivate() {
    setTimeout(() => this.stage?.focus({ preventScroll: true }), 30);
  }
}

export function highlightTerm(text, q) {
  const t = esc(text);
  const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  return t.replace(re, (m) => `<mark>${m}</mark>`);
}
