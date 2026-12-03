import { h, icon, showMenu, popover, closeMenu, prompt, toast, debounce, fileUrl, esc } from '../ui/ui.js';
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
 * Shared reader chrome (inspired by the brutalist reading mock-up):
 * yellow top bar, page stage, tool column, orange progress bar and side panel.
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
    this.tool = 'select';
    this.hlColor = HL_COLORS[0].c;
    this.saveAnn = debounce(() => window.shelf.ann.set(this.path, this.ann), 400);
    this.saveProgress = debounce((patch) => this.item && window.shelf.library.update(this.item.id, patch), 800);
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
      this.modeSeg,
      h('div.r-zoom', {}, h('button.r-btn', { title: 'Diminuir (Ctrl -)', onclick: () => this.zoom(-1) }, icon('Minus')), this.zoomLabel, h('button.r-btn', { title: 'Aumentar (Ctrl +)', onclick: () => this.zoom(1) }, icon('Plus'))),
      this.themeSeg,
      this.bmBtn,
      h('button.r-btn', { title: 'Tela cheia (F11)', onclick: () => this.fullscreen() }, icon('Maximize')),
    );

    this.sideTabs = h('div.r-side-tabs');
    this.sideBody = h('div.r-side-body');
    this.side = h('aside.r-side', {}, this.sideTabs, this.sideBody);
    this.stage = h('div.r-stage', { tabindex: 0 });
    this.toolsCol = h(
      'div.r-tools',
      {},
      (this.toolSelect = h('button.r-tool.on', { title: 'Selecionar texto', onclick: () => this.setTool('select') }, icon('MousePointer2'))),
      (this.toolHl = h('button.r-tool', { title: 'Grifar ao selecionar', onclick: () => this.setTool('highlight') }, icon('Highlighter'))),
      (this.toolColor = h('button.r-tool.color', { title: 'Cor do grifo', onclick: (e) => this.pickColor(e.currentTarget) }, h('i', { style: { background: this.hlColor } }))),
      this.extraTools?.() || null,
    );
    const body = h('div.r-body', {}, this.side, h('div.r-stage-wrap', {}, this.stage, this.toolsCol));

    const it = this.item;
    const cover = it?.customCover || it?.cover;
    this.slider = h('input.r-slider', { type: 'range', min: 0, max: 1000, value: 0 });
    this.slider.addEventListener('input', () => this.onSlider(this.slider.value / 1000, false));
    this.slider.addEventListener('change', () => this.onSlider(this.slider.value / 1000, true));
    this.pageLabel = h('span.r-page');
    this.pctLabel = h('span.r-pct');
    const bottom = h(
      'div.r-bottom',
      {},
      h('div.r-cover', {}, cover ? h('img', { src: fileUrl(cover) }) : h('span', {}, TYPE_LABEL[it?.type] || '')),
      h('div.r-info', {}, h('b', {}, this.title), h('small', {}, it?.author ? 'Por: ' : '', it?.author ? h('u', {}, it.author) : '', it?.author ? ' | ' : '', TYPE_LABEL[it?.type] || '')),
      h('button.r-play', { title: 'Página anterior (←)', onclick: () => this.prev() }, icon('ChevronLeft')),
      h('div.r-track', {}, this.slider, this.pageLabel),
      h('button.r-play', { title: 'Próxima página (→)', onclick: () => this.next() }, icon('ChevronRight')),
      this.pctLabel,
    );
    r.append(top, body, bottom);
    this.onActivate();
    this.renderSideTabs();
    this.stage.addEventListener('keydown', (e) => this.onKey(e));
    r.addEventListener('keydown', (e) => {
      if (e.target === this.stage || e.target.closest?.('input, textarea')) return;
      this.onKey(e);
    });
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
    } else if (e.ctrlKey && k.toLowerCase() === 'f') {
      e.preventDefault();
      this.openSide('search');
    } else if (k.toLowerCase() === 'b' && !e.ctrlKey) {
      this.toggleBookmark();
    }
  }

  setTool(t) {
    this.tool = t;
    this.toolSelect.classList.toggle('on', t === 'select');
    this.toolHl.classList.toggle('on', t === 'highlight');
  }

  pickColor(anchor) {
    showMenu(
      anchor,
      HL_COLORS.map((c) => ({
        label: c.name,
        labelStyle: { display: 'flex', alignItems: 'center', gap: '10px' },
        icon: 'Circle',
        onClick: () => {
          this.hlColor = c.c;
          this.toolColor.firstChild.style.background = c.c;
        },
      })),
      { align: 'end' },
    );
    document.querySelectorAll('.menu .menu-item svg').forEach((s, i) => {
      s.style.fill = HL_COLORS[i].c;
      s.style.color = HL_COLORS[i].c;
    });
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

  async fullscreen() {
    const on = await window.shelf.win.fullscreen();
    document.body.classList.toggle('fullscreen', on);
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
  }

  /** Floating toolbar shown after a selection, or when clicking an existing highlight. */
  selectionPopover(rect, { onColor, onNote, onCopy, existing }) {
    const anchor = { x: rect.left + rect.width / 2 - 120, y: rect.bottom + 10 };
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

  updateProgress(fraction, label, pctText) {
    this.slider.value = Math.round(fraction * 1000);
    this.pageLabel.textContent = label;
    this.pctLabel.textContent = pctText ?? Math.round(fraction * 100) + '%';
    this.updateBookmarkBtn();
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
