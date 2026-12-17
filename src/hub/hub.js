import { feat } from '../lib/features.js';
import { h, icon, ic, esc, showMenu, confirm, prompt, toast, modal, fmtSize, fmtDate, pathUtil, debounce } from '../ui/ui.js';
import { state, on, emit, setSetting } from '../lib/state.js';
import { actions } from '../lib/actions.js';
import { bookEl, miniBook, GLYPHS, TYPE_LABEL, TYPE_COLOR, displayTitle, displayAuthor, isReadable } from './books.js';
import { enqueueCovers } from './coverjobs.js';
import { shelfChips, shelfMenu, shelfById, shelves, inShelf, removeFromShelf, dragItem, shelfOptions } from './shelves.js';
import { kindOf, isTransient, KINDS, BILL_LABEL, billStatus, fmtDay, fmtMoney } from '../lib/kinds.js';

const isDocs = (f) => f === 'docs' || f.startsWith('docs:');
const DOC_CHIPS = [
  { id: 'docs', label: 'Todos', icon: 'Files' },
  { id: 'docs:pdf', type: 'pdf', label: 'PDF', icon: 'FileText' },
  { id: 'docs:word', type: 'word', label: 'Word', icon: 'FileType' },
  { id: 'docs:inks', type: 'inks', label: 'InkShelf', icon: 'Feather' },
  { id: 'docs:md', type: 'md', label: 'Markdown', icon: 'FileCode' },
  { id: 'docs:txt', type: 'txt', label: 'Textos', icon: 'FileText' },
];
const FILE_ICON = { pdf: 'FileText', word: 'FileType', inks: 'Feather', md: 'FileCode', txt: 'FileText', epub: 'BookOpen', comic: 'BookImage' };

// full-page views inside the shelf (rail buttons), loaded on demand
const PAGES = {
  stats: () => import('./stats-view.js').then((m) => m.renderStats),
  notebook: () => import('./notebook-view.js').then((m) => m.renderNotebook),
  review: () => import('./review-view.js').then((m) => m.renderReview),
  find: () => import('./find-view.js').then((m) => m.renderFind),
  bills: () => import('./bills-view.js').then((m) => m.renderBills),
};

const CHIPS = [
  { id: 'all', label: 'Todos', color: '#e8505b', glyph: GLYPHS.all },
  { id: 'reading', label: 'Lendo', color: '#f2763a', glyph: GLYPHS.reading },
  { id: 'fav', label: 'Favoritos', color: '#f29bb6', glyph: GLYPHS.fav },
  { id: 'recent', label: 'Recentes', color: '#5b8bd9', glyph: GLYPHS.recent },
  { id: 'pdf', label: 'PDF', color: '#e8505b', glyph: GLYPHS.pdf },
  { id: 'epub', label: 'EPUB', color: '#8a7cc4', glyph: GLYPHS.epub },
  { id: 'comic', label: 'Quadrinhos', color: '#e0a12b', glyph: GLYPHS.comic },
  { id: 'later', label: 'Ler depois', color: '#3f9e98', glyph: GLYPHS.later },
  { id: 'md', label: 'Markdown', color: '#3d5a80', glyph: GLYPHS.md },
  { id: 'txt', label: 'Textos', color: '#5fa36a', glyph: GLYPHS.txt },
  { id: 'word', label: 'Word', color: '#2f6fc4', glyph: GLYPHS.word },
  { id: 'inks', label: 'InkShelf', color: '#f2763a', glyph: GLYPHS.inks },
];

export class Hub {
  constructor(root) {
    this.root = root;
    this.filter = 'all';
    this.query = '';
    this.selected = null;
    this.carouselIndex = 0;
    this.build();
    on('library', () => this.render());
    on('settings', (_s, patch) => ('keepOpened' in (patch || {}) || 'shelves' in (patch || {}) || 'features' in (patch || {})) && this.render());
    on('hub:filter', (f) => {
      this.filter = f;
      this.pageShown = null; // opening a page again refreshes it
      this.render();
    });
  }

  build() {
    this.root.classList.add('hub');
    this.search = h('input', { placeholder: 'Buscar livros, notas e documentos…', spellcheck: false });
    this.search.addEventListener(
      'input',
      debounce(() => {
        this.query = this.search.value.trim().toLowerCase();
        if (PAGES[this.filter]) this.filter = 'all';
        this.render();
      }, 120),
    );
    this.main = h('div.hub-main');
    this.side = h('aside.hub-side');
    const top = h(
      'div.hub-top',
      {},
      h('label.search', {}, icon('Search'), this.search, h('span.kbd', {}, 'Ctrl K')),
      (this.importBtn = h('button.icon-btn.raised.big', { title: 'Abrir ou importar arquivos', onclick: () => actions.openDialog() }, icon('FolderOpen'))),
    );
    this.chipsEl = h('div.chips');
    this.continueEl = h('section.hub-section.continue');
    this.bannerEl = h('section.banner');
    this.shelfEl = h('section.hub-section.shelf');
    this.pageEl = h('section.hub-page');
    this.main.append(top, this.chipsEl, this.continueEl, this.bannerEl, this.shelfEl, this.pageEl);
    this.root.append(this.main, this.side);
    this.root.addEventListener('keydown', (e) => {
      if (e.ctrlKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        this.search.focus();
      }
    });
    document.addEventListener('keydown', (e) => {
      if (this.root.classList.contains('active') && e.ctrlKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        this.search.focus();
      }
    });
    this.render();
  }

  focusSearch() {
    this.search.focus();
  }

  /** Everything kept on the shelf (not removed, not opened in passing). */
  visibleItems() {
    return state.items.filter((i) => !i.hidden && !isTransient(i, state.settings));
  }

  books(all = this.visibleItems()) {
    // saved web articles have their own list (Ler depois)
    return all.filter((i) => kindOf(i) === 'book' && !(i.article && feat('later')));
  }

  filtered() {
    const f = this.filter;
    let items = this.visibleItems();
    if (f === 'recent') items = state.items.filter((i) => !i.hidden && i.lastOpened).sort((a, b) => b.lastOpened - a.lastOpened).slice(0, 40);
    else if (f === 'fav') items = items.filter((i) => i.favorite);
    else if (f.startsWith('tag:')) items = items.filter((i) => (i.tags || []).includes(f.slice(4)));
    else if (f.startsWith('shelf:')) items = state.items.filter((i) => !i.hidden && inShelf(i, f.slice(6)));
    else if (isDocs(f)) items = items.filter((i) => kindOf(i) === 'doc' && (f === 'docs' || i.type === f.slice(5)));
    else if (this.query) {
      /* the search box looks everywhere */
    } else if (f === 'later') items = items.filter((i) => i.article);
    else if (f === 'reading') items = this.books(items).filter((i) => i.progress > 0.005 && i.progress < 0.995);
    else if (f === 'all') items = this.books(items);
    else items = this.books(items).filter((i) => i.type === f);
    if (this.query) {
      const q = this.query;
      items = items.filter((i) => `${i.title || ''} ${i.name} ${i.author || ''} ${i.excerpt || ''} ${(i.tags || []).join(' ')}`.toLowerCase().includes(q));
    }
    if (f !== 'recent') {
      const s = state.settings.sort || 'recent';
      const cmp = {
        recent: (a, b) => (b.lastOpened || 0) - (a.lastOpened || 0) || b.mtime - a.mtime,
        title: (a, b) => displayTitle(a).localeCompare(displayTitle(b), 'pt-BR'),
        added: (a, b) => b.addedAt - a.addedAt,
        modified: (a, b) => b.mtime - a.mtime,
        type: (a, b) => a.type.localeCompare(b.type) || displayTitle(a).localeCompare(displayTitle(b), 'pt-BR'),
      }[s];
      items = [...items].sort(cmp);
    }
    return items;
  }

  setFilter(f) {
    this.filter = f;
    this.render();
  }

  render() {
    const page = PAGES[this.filter];
    this.root.classList.toggle('paged', !!page);
    if (page) {
      const f = this.filter;
      // a library refresh while a page is open only redraws it when it asks to
      if (this.pageShown !== f || this.pageWantsLibrary) {
        this.pageShown = f;
        page().then((render) => this.filter === f && render(this.pageEl, this));
      }
      this.renderSide();
      return;
    }
    this.pageShown = null;
    this.pageWantsLibrary = false;
    const all = this.visibleItems();
    // read every file, including those only in Recentes, so each finds its place
    enqueueCovers(state.items.filter((i) => !i.hidden));
    this.renderChips(all);
    this.renderContinue(all);
    this.renderBanner(all);
    this.renderShelf();
    this.renderSide();
  }

  renderChips(all) {
    if (isDocs(this.filter)) {
      const docs = all.filter((i) => kindOf(i) === 'doc');
      const count = (c) => (c.type ? docs.filter((i) => i.type === c.type).length : docs.length);
      this.chipsEl.replaceChildren(
        ...DOC_CHIPS.filter((c) => !c.type || count(c)).map((c) =>
          h(
            'button.chip.doc-chip',
            { class: this.filter === c.id ? 'on' : '', onclick: () => ((this.filter = c.id), this.render()) },
            h('span.chip-ico.file', { style: { '--c': TYPE_COLOR[c.type] || 'var(--sky)' } }, icon(c.icon)),
            h('span.chip-label', {}, c.label),
            h('span.chip-count', {}, count(c)),
          ),
        ),
        ...shelfChips(this),
      );
      return;
    }
    const books = this.books(all);
    const count = (id) =>
      id === 'all'
        ? books.length
        : id === 'fav'
          ? all.filter((i) => i.favorite).length
          : id === 'reading'
            ? books.filter((i) => i.progress > 0.005 && i.progress < 0.995).length
            : id === 'recent'
              ? state.items.filter((i) => !i.hidden && i.lastOpened).length
              : id === 'later'
                ? all.filter((i) => i.article).length
                : books.filter((i) => i.type === id).length;
    this.chipsEl.replaceChildren(
      ...CHIPS.filter((c) => (c.id !== 'later' || feat('later')) && (['all', 'reading', 'fav', 'recent', 'later'].includes(c.id) || count(c.id) || this.filter === c.id)).map((c) =>
        h(
          'button.chip',
          { class: this.filter === c.id ? 'on' : '', onclick: () => ((this.filter = c.id), this.render()) },
          h('span.chip-ico', { html: miniBook(c.color, c.glyph) }),
          h('span.chip-label', {}, c.label),
          h('span.chip-count', {}, count(c.id)),
        ),
      ),
      ...shelfChips(this),
    );
  }

  renderContinue(all) {
    const reading = this.books(all)
      .filter((i) => i.lastOpened)
      .sort((a, b) => b.lastOpened - a.lastOpened)
      .slice(0, 12);
    if (this.query || this.filter !== 'all' || !reading.length) {
      this.continueEl.style.display = 'none';
      return;
    }
    this.continueEl.style.display = '';
    const track = h('div.carousel-track');
    for (const it of reading) track.append(this.bookCard(it));
    const scrollBy = (dir) => track.scrollBy({ left: dir * (track.clientWidth * 0.8), behavior: 'smooth' });
    this.continueEl.replaceChildren(
      h(
        'div.section-head',
        {},
        h('h2', {}, 'Continuar lendo'),
        h('button.btn.sm', { onclick: () => ((this.filter = 'recent'), this.render()) }, 'Ver tudo'),
        h('button.icon-btn.sm', { onclick: () => scrollBy(-1), title: 'Anterior' }, icon('ChevronLeft')),
        h('button.icon-btn.sm', { onclick: () => scrollBy(1), title: 'Próximo' }, icon('ChevronRight')),
      ),
      track,
    );
  }

  renderBanner(all) {
    if (this.query || this.filter !== 'all') {
      this.bannerEl.style.display = 'none';
      return;
    }
    this.bannerEl.style.display = '';
    const bookList = this.books(all);
    const books = bookList.length;
    const docs = all.filter((i) => kindOf(i) === 'doc').length;
    const bills = all.filter((i) => kindOf(i) === 'bill');
    const overdue = bills.filter((i) => billStatus(i).state === 'overdue').length;
    const soon = bills.filter((i) => billStatus(i).state === 'soon').length;
    const dueNote = [overdue && `${overdue} ${overdue === 1 ? 'vencida' : 'vencidas'}`, soon && `${soon} ${soon === 1 ? 'vencendo' : 'vencendo'}`].filter(Boolean).join(', ');
    const hl = bookList.filter((i) => i.progress >= 0.995).length;
    const stack = [
      ['#e8505b', 92, 0],
      ['#3d5a80', 80, 10],
      ['#8a7cc4', 88, -4],
      ['#5fa36a', 76, 6],
      ['#e8505b', 84, -8],
      ['#8a7cc4', 90, 2],
      ['#5fa36a', 80, 8],
    ];
    const illo = h(
      'div.stack',
      {},
      stack.map(([c, w, x], i) =>
        h('div.sb', { style: { '--c': c, width: w + '%', marginLeft: x + 'px', animationDelay: i * 60 + 'ms' } }, i === 2 ? h('i.lbl') : null, i % 3 === 0 ? h('i.rib') : null),
      ),
    );
    const card = (title, sub, svg, fn) =>
      h('button.action-card', { onclick: fn }, h('span.ac-ico', { html: svg }), h('span.ac-txt', {}, h('b', {}, title), h('small', {}, sub)));
    this.bannerEl.replaceChildren(
      illo,
      h(
        'div.banner-text',
        {},
        h('h2', {}, books ? `Sua estante tem ${books} ${books === 1 ? 'livro' : 'livros'}` : all.length ? 'Sua estante de livros' : 'Sua estante está esperando'),
        h(
          'p.banner-sub',
          {},
          all.length
            ? [
                hl ? `${hl} lido${hl > 1 ? 's' : ''} até o fim. ` : '',
                'Documentos e contas ficam separados: ',
                h('a', { onclick: () => emit('hub:open-page', 'docs') }, `${docs} ${docs === 1 ? 'documento' : 'documentos'}`),
                ' e ',
                h('a', { onclick: () => emit('hub:open-page', 'bills') }, `${bills.length} ${bills.length === 1 ? 'conta' : 'contas'}`),
                dueNote ? h('b.due-note', {}, ` (${dueNote})`) : '',
                '.',
              ]
            : 'Adicione uma pasta com seus livros e documentos, ou arraste arquivos para esta janela. O InkShelf separa sozinho livros, documentos e contas.',
        ),
        h('button.btn.coral.eye', { onclick: () => actions.openDialog() }, h('span.eye-ico', {}, icon('Eye')), 'Abrir arquivo'),
      ),
      h(
        'div.action-cards',
        {},
        card('Nova história', 'Capítulos, fichas, gaveta de personagens, anotações e metas num só livro.', ILLO.story, () => actions.newStory()),
        card('Novo a partir de modelo', 'Trabalho ABNT, relatório, carta, currículo, ata e artigo prontos para preencher.', ILLO.doc, () => actions.newFromTemplate()),
        card('Importar arquivos', 'PDF, EPUB, Word, MD e TXT direto para a estante.', ILLO.import, () => this.importFiles()),
        card('Acompanhar pasta', 'Tudo que estiver na pasta aparece aqui sozinho.', ILLO.folder, () => this.addFolder()),
      ),
    );
  }

  renderShelf() {
    const items = this.filtered();
    const view = state.settings.view || 'shelf';
    const docs = isDocs(this.filter);
    const shelf = this.filter.startsWith('shelf:') ? shelfById(this.filter.slice(6)) : null;
    if (this.filter.startsWith('shelf:') && !shelf) this.filter = 'all';
    const chipLabel = shelf ? shelf.name : docs ? 'Documentos' : this.filter.startsWith('tag:') ? `Etiqueta “${this.filter.slice(4)}”` : CHIPS.find((c) => c.id === this.filter)?.label;
    const title = this.query ? `Resultados para “${this.search.value.trim()}”` : this.filter === 'all' ? 'Livros' : chipLabel;
    const sort = h(
      'select.select',
      {
        onchange: (e) => {
          setSetting({ sort: e.target.value });
          this.renderShelf();
        },
      },
      [
        ['recent', 'Abertos recentemente'],
        ['modified', 'Modificados'],
        ['added', 'Adicionados'],
        ['title', 'Título (A–Z)'],
        ['type', 'Tipo'],
      ].map(([v, l]) => h('option', { value: v, selected: (state.settings.sort || 'recent') === v }, l)),
    );
    const viewSeg = h(
      'div.seg',
      {},
      h('button', { class: view === 'shelf' ? 'on' : '', title: 'Estante', onclick: () => (setSetting({ view: 'shelf' }), this.renderShelf()) }, icon('LayoutGrid')),
      h('button', { class: view === 'list' ? 'on' : '', title: 'Lista', onclick: () => (setSetting({ view: 'list' }), this.renderShelf()) }, icon('List')),
    );
    // the shelf search looks at names; offer the same words inside the files
    const inside = this.query
      ? h('button.btn.sm.raised.find-inside', { onclick: () => ((this.find = { q: this.search.value.trim(), all: false }), this.search.value = '', (this.query = ''), emit('hub:open-page', 'find')) }, icon('TextSearch'), `Buscar “${this.search.value.trim()}” dentro dos arquivos`)
      : null;
    const shelfBtn = shelf && !this.query ? h('button.icon-btn.sm', { title: 'Opções da estante', onclick: (e) => shelfOptions(e.currentTarget, shelf, () => ((this.filter = 'all'), this.render())) }, icon('Ellipsis')) : null;
    const later = this.filter === 'later' && !this.query;
    const fillBtn = this.filter === 'all' && !this.query && items.length && feat('openlib') ? h('button.icon-btn.sm', { title: 'Completar dados de todos os livros (sinopse, ano, capa) pelo Open Library', onclick: () => import('./book-meta.js').then((m) => m.fillAllBooks()) }, icon('BookOpenCheck')) : null;
    const laterBtn = later ? h('button.btn.sm.coral', { onclick: () => import('./articles.js').then((m) => m.addArticle()) }, icon('Link'), 'Salvar link') : null;
    const head = h('div.section-head', { class: shelf ? 'shelf-head' : '', style: shelf ? { '--c': shelf.color } : null }, h('h2', {}, shelf ? icon('LibraryBig') : null, title, h('span.count', {}, items.length)), shelfBtn, laterBtn, fillBtn, inside, sort, docs ? null : viewSeg);
    let body;
    if (!items.length) {
      body = h(
        'div.empty-shelf',
        {},
        h('div.empty-books', { html: [0, 1, 2].map((i) => miniBook(['#e8505b', '#8a7cc4', '#5fa36a'][i], '')).join('') }),
        h('h3', {}, later ? 'Nenhum artigo guardado' : shelf ? 'Estante vazia' : docs ? 'Nenhum documento por aqui' : state.items.length ? 'Nada por aqui' : 'Nenhum livro ainda'),
        h('p', {}, later ? 'Copie o link de uma notícia, artigo ou post e clique em Salvar link. O InkShelf guarda só o texto e as imagens, sem anúncios, para ler quando quiser, mesmo sem internet.' : shelf ? 'Arraste livros e documentos até o nome desta estante, lá em cima, ou clique com o botão direito em um item › Estantes.' : state.items.length ? 'Tente outro filtro ou outra busca.' : 'Adicione uma pasta ou arraste arquivos para esta janela.'),
        !state.items.length ? h('div.row', {}, h('button.btn.coral', { onclick: () => this.addFolder() }, icon('FolderPlus'), 'Acompanhar pasta'), h('button.btn.raised', { onclick: () => this.importFiles() }, icon('Upload'), 'Importar arquivos')) : null,
      );
    } else if (docs) {
      body = h('div.list.doc-list', {}, items.map((it) => this.docRow(it)));
    } else if (view === 'list') {
      body = h(
        'div.list',
        {},
        items.map((it) =>
          h(
            'div.list-row',
            {
              class: this.selected === it.id ? 'sel' : '',
              onclick: () => this.select(it.id),
              ondblclick: () => actions.openItem(it),
              oncontextmenu: (e) => (e.preventDefault(), this.contextMenu(it, e)),
            },
            bookEl(it, { size: 'xs' }),
            h('div.lr-title', {}, h('b', {}, displayTitle(it)), h('small', {}, it.author || it.name + it.ext)),
            kindOf(it) === 'book' ? h('span.type-chip', { style: { '--c': TYPE_COLOR[it.type] } }, TYPE_LABEL[it.type]) : h('span.type-chip.kind', {}, kindOf(it) === 'bill' ? BILL_LABEL[it.bill?.type] || 'Conta' : 'Documento'),
            h('span.lr-prog', {}, it.progress > 0.005 ? h('i', { style: { width: Math.round(it.progress * 100) + '%' } }) : null),
            h('span.lr-meta', {}, fmtSize(it.size)),
            h('span.lr-meta', {}, fmtDate(it.mtime)),
            h('button.icon-btn.sm.fav', { class: it.favorite ? 'on' : '', onclick: (e) => (e.stopPropagation(), this.toggleFav(it)), title: 'Favorito' }, icon('Heart')),
          ),
        ),
      );
    } else {
      body = h('div.grid', {}, items.map((it) => this.bookCard(it)));
    }
    if (view === 'list' && !docs && items.length) [...body.children].forEach((r, i) => items[i] && dragItem(r, items[i]));
    this.shelfEl.replaceChildren(head, body);
  }

  /** A document is a file, not a book: icon, name, folder, date. */
  docRow(it) {
    const row = this.docRow1(it);
    dragItem(row, it);
    return row;
  }
  docRow1(it) {
    const folder = pathUtil.dirname ? pathUtil.dirname(it.path) : it.path.replace(/[\\/][^\\/]*$/, '');
    return h(
      'div.list-row.doc-row',
      {
        class: this.selected === it.id ? 'sel' : '',
        dataset: { id: it.id },
        onclick: () => this.select(it.id),
        ondblclick: () => actions.openItem(it),
        oncontextmenu: (e) => (e.preventDefault(), this.contextMenu(it, e)),
      },
      h('span.file-ico', { style: { '--c': TYPE_COLOR[it.type] } }, icon(FILE_ICON[it.type] || 'File'), h('i', {}, it.ext.slice(1, 5))),
      h('div.lr-title', {}, h('b', {}, displayTitle(it)), h('small', { title: it.path }, (it.title ? it.name + it.ext + ' · ' : '') + folder.split(/[\\/]/).slice(-2).join('/'))),
      h('span.lr-tags', {}, (it.tags || []).slice(0, 3).map((t) => h('span.tag-chip', {}, '#' + t))),
      h('span.lr-meta', {}, it.pages ? `${it.pages} pág.` : ''),
      h('span.lr-meta', {}, fmtSize(it.size)),
      h('span.lr-meta', {}, fmtDate(it.mtime)),
      h('button.icon-btn.sm.fav', { class: it.favorite ? 'on' : '', onclick: (e) => (e.stopPropagation(), this.toggleFav(it)), title: 'Favorito' }, icon('Heart')),
    );
  }

  bookCard(it) {
    const card = h('div.book-card', { class: this.selected === it.id ? 'sel' : '' });
    const b = bookEl(it, {
      onClick: () => this.select(it.id),
      onContext: (i, e) => this.contextMenu(i, e),
    });
    b.addEventListener('dblclick', () => actions.openItem(it));
    card.append(b, h('div.bc-title', {}, displayTitle(it)), h('div.bc-author', { style: { color: TYPE_COLOR[it.type] } }, displayAuthor(it)));
    dragItem(card, it);
    return card;
  }

  select(id) {
    this.selected = id;
    this.root.querySelectorAll('.book-card.sel, .list-row.sel, .bill-row.sel').forEach((e) => e.classList.remove('sel'));
    this.root.querySelectorAll(`.book[data-id="${id}"]`).forEach((b) => b.closest('.book-card, .list-row')?.classList.add('sel'));
    this.root.querySelectorAll(`.doc-row[data-id="${id}"], .bill-row[data-id="${id}"]`).forEach((r) => r.classList.add('sel'));
    this.renderSide();
  }

  async toggleFav(it) {
    await window.shelf.library.update(it.id, { favorite: !it.favorite });
  }

  async importFiles() {
    const r = await window.shelf.library.import();
    if (r?.length) toast(`${r.length} ${r.length === 1 ? 'arquivo importado' : 'arquivos importados'}`);
  }

  async addFolder() {
    const before = state.folders.length;
    const r = await window.shelf.library.addFolder();
    if (r.folders.length > before) toast('Pasta adicionada. Os arquivos aparecem em instantes.');
  }

  contextMenu(it, e) {
    this.select(it.id);
    showMenu({ x: e.clientX, y: e.clientY }, [
      { label: 'Abrir', icon: 'BookOpen', onClick: () => actions.openItem(it) },
      feat('split') ? { label: 'Abrir ao lado', icon: 'Columns2', onClick: () => actions.openBeside(it.path) } : null,
      { label: it.favorite ? 'Remover dos favoritos' : 'Favoritar', icon: 'Heart', onClick: () => this.toggleFav(it) },
      kindOf(it) === 'bill' && it.bill?.line && feat('bills') ? { label: 'Copiar linha digitável', icon: 'Barcode', onClick: () => copyLine(it) } : null,
      kindOf(it) === 'bill' && it.bill?.type !== 'comprovante' ? { label: it.paid ? 'Marcar como não paga' : 'Marcar como paga', icon: it.paid ? 'CircleDashed' : 'CircleCheck', onClick: () => window.shelf.library.update(it.id, { paid: !it.paid }) } : null,
      isTransient(it, state.settings) ? { label: `Guardar em ${KINDS[kindOf(it)].area}`, icon: 'Pin', onClick: () => window.shelf.library.update(it.id, { source: 'manual' }).then(() => toast(`Guardado em ${KINDS[kindOf(it)].area}`)) } : null,
      it.type === 'pdf' && feat('pdftools') ? { label: 'Editar páginas, juntar, comprimir…', icon: 'Layers', onClick: () => actions.openPdfTools([it.path]) } : null,
      it.type === 'pdf' && feat('sign') ? { label: 'Preencher e assinar…', icon: 'Signature', onClick: () => import('../reader/pdf-sign.js').then((m) => m.openPdfSigner(it.path, displayTitle(it))).then((out) => out && actions.openPath(out)) } : null,
      kindOf(it) !== 'bill' && it.type !== 'comic' && feat('audiobook') ? { label: 'Gerar audiobook (MP3)…', icon: 'Headphones', onClick: () => import('../reader/audiobook.js').then((m) => m.openAudiobook(it)) } : null,
      it.type === 'pdf' && feat('ocr') ? { label: 'Reconhecer texto (OCR)…', icon: 'ScanText', onClick: () => import('../reader/pdf-ocr.js').then((m) => m.ocrPdf(it.path, { item: it })).then((out) => out && actions.openPath(out)) } : null,
      ['pdf', 'word', 'md', 'txt', 'inks'].includes(it.type) && feat('compare') ? { label: 'Comparar com outra versão…', icon: 'GitCompare', onClick: () => import('./compare.js').then((m) => m.pickCompare(it)) } : null,
      { label: 'Estantes', icon: 'LibraryBig', submenu: shelfMenu(it) },
      this.filter.startsWith('shelf:') && inShelf(it, this.filter.slice(6)) ? { label: `Tirar de “${shelfById(this.filter.slice(6))?.name}”`, icon: 'X', onClick: () => removeFromShelf(it, this.filter.slice(6)) } : null,
      { label: 'Mover para…', icon: 'FolderInput', submenu: this.moveMenu(it) },
      { sep: true },
      { label: 'Editar título e autor', icon: 'Type', onClick: () => this.editMeta(it) },
      kindOf(it) === 'book' && !it.article && feat('openlib') ? { label: 'Completar dados do livro…', icon: 'BookOpenCheck', onClick: () => import('./book-meta.js').then((m) => m.openBookMeta(it)) } : null,
      { label: 'Trocar capa…', icon: 'Image', onClick: () => window.shelf.library.customCover(it.id) },
      it.customCover ? { label: 'Restaurar capa original', icon: 'RotateCcw', onClick: () => window.shelf.library.customCover(it.id, true) } : null,
      isReadable(it) ? { label: 'Gerar capa novamente', icon: 'RefreshCw', onClick: () => window.shelf.library.update(it.id, { metaDone: false, cover: null }) } : null,
      it.progress > 0 ? { label: 'Marcar como não lido', icon: 'BookX', onClick: () => window.shelf.library.update(it.id, { progress: 0, position: null }) } : null,
      { sep: true },
      { label: 'Mostrar na pasta', icon: 'FolderSearch', onClick: () => window.shelf.file.showInFolder(it.path) },
      { label: 'Copiar caminho', icon: 'Copy', onClick: () => navigator.clipboard.writeText(it.path).then(() => toast('Caminho copiado')) },
      { sep: true },
      { label: 'Remover da estante', icon: 'Trash2', danger: true, onClick: () => this.removeItem(it) },
    ]);
  }

  moveMenu(it) {
    const cur = kindOf(it);
    const set = (k) => window.shelf.library.update(it.id, { kindManual: k, ...(it.source === 'opened' ? { source: 'manual' } : {}) }).then(() => toast(k ? `Movido para ${KINDS[k].area}` : 'Voltou para onde o InkShelf achou melhor'));
    return [
      ...Object.entries(KINDS).map(([k, v]) => ({ label: `${v.area} (${v.label.toLowerCase()})`, icon: cur === k ? 'Check' : v.icon, onClick: () => set(k) })),
      it.kindManual ? { sep: true } : null,
      it.kindManual ? { label: 'Deixar o InkShelf decidir', icon: 'Sparkles', onClick: () => set(null) } : null,
    ];
  }

  async editMeta(it) {
    const title = await prompt('Título', { label: 'Como este item aparece na estante', value: displayTitle(it), icon: 'Type' });
    if (title == null) return;
    const author = await prompt('Autor', { label: 'Autor ou subtítulo (opcional)', value: it.author || '', icon: 'User' });
    await window.shelf.library.update(it.id, { title: title.trim() || null, ...(author != null ? { author: author.trim() || null } : {}) });
  }

  async removeItem(it) {
    const r = await confirm('Remover da estante?', `“${displayTitle(it)}” sai da estante, mas o arquivo continua no seu computador.`, { ok: 'Remover', danger: true });
    if (r !== 'ok') return;
    if (it.source === 'folder') await window.shelf.library.update(it.id, { hidden: true });
    else await window.shelf.library.remove(it.id);
    if (this.selected === it.id) this.selected = null;
    toast('Removido da estante');
  }

  sideRows(it) {
    const rows = [
      ['info', 'Info', '#8a7cc4', 'Ver informações do arquivo', () => this.showInfo(it)],
      ['tags', 'Tag', '#f2763a', 'Adicionar tags e organização', () => this.editTags(it)],
      ['notes', 'NotebookPen', '#5fa36a', 'Acessar anotações e destaques', () => this.showAnnotations(it)],
    ];
    return h(
      'div.side-rows',
      {},
      rows.map(([id, ico, c, label, fn]) =>
        h(
          'button.side-row',
          { class: it ? '' : 'idle', dataset: { row: id }, style: { '--c': c }, onclick: () => (it ? fn() : toast('Selecione um item na estante primeiro', 'info')) },
          h('span.sr-ico', {}, icon(ico)),
          h('span.sr-label', {}, label),
          icon('ChevronRight', 'sr-chev'),
        ),
      ),
    );
  }

  async renderSide() {
    const it = state.items.find((i) => i.id === this.selected && !i.hidden);
    const head = h(
      'div.side-head',
      {},
      h('h2', {}, 'Sua estante'),
      it
        ? h('button.icon-btn.raised', { title: 'Fechar detalhes', onclick: () => this.select(null) }, icon('X'))
        : null,
    );
    if (!it) {
      this.side.replaceChildren(
        head,
        h(
          'div.side-body.side-empty',
          {},
          h('div.se-illo', { html: ILLO.shelf }),
          h('h3', {}, 'Nenhum item selecionado'),
          h('p', {}, 'Selecione um livro, nota ou documento na estante para ver os detalhes aqui.'),
          this.sideRows(null),
        ),
      );
      return;
    }
    const prog = Math.round((it.progress || 0) * 100);
    const kind = kindOf(it);
    const isBook = kind === 'book' && isReadable(it);
    const notes = h('div.bubbles');
    const big = bookEl(it, { size: 'lg', onClick: () => actions.openItem(it) });
    const tags = it.tags || [];
    this.side.replaceChildren(
      head,
      h(
        'div.side-body',
        {},
        h(
          'div.detail',
          {},
          big,
          h('h3', {}, displayTitle(it)),
          h('div.d-author', {}, it.author || it.name + it.ext),
          h('div.d-chips', {}, h('span.type-chip', { style: { '--c': TYPE_COLOR[it.type] } }, TYPE_LABEL[it.type]), h('button.type-chip.plain.kind-chip', { title: 'Mudar de lugar', onclick: (e) => showMenu(e.currentTarget, this.moveMenu(it)) }, icon(KINDS[kind].icon), kind === 'bill' ? BILL_LABEL[it.bill?.type] || 'Conta' : KINDS[kind].label), it.year ? h('span.type-chip.plain', { title: it.publisher || '' }, String(it.year)) : null, it.pages ? h('span.type-chip.plain', {}, `${it.pages} páginas`) : null, h('span.type-chip.plain', {}, fmtSize(it.size))),
          tags.length ? h('div.d-tags', {}, tags.map((t) => h('button.tag-chip', { title: 'Ver itens com esta etiqueta', onclick: () => this.filterTag(t) }, '#' + t))) : null,
          kind === 'bill' ? billBox(it) : null,
          isBook
            ? h('div.d-prog', {}, h('div.bar', {}, h('i', { style: { width: prog + '%' } })), h('span', {}, prog ? `${prog}% lido` : 'Ainda não aberto'))
            : null,
          it.description ? descBox(it.description) : it.excerpt ? h('p.d-excerpt', {}, it.excerpt.slice(0, 180) + (it.excerpt.length > 180 ? '…' : '')) : null,
          isBook && !it.olKey && !it.article && it.type !== 'comic' && feat('openlib') ? h('button.d-more-info', { onclick: () => import('./book-meta.js').then((m) => m.openBookMeta(it)) }, icon('Sparkles'), 'Buscar sinopse, ano e capa') : null,
          h(
            'div.d-actions',
            {},
            h('button.btn.coral.grow', { onclick: () => actions.openItem(it) }, icon(isReadable(it) ? 'BookOpen' : 'PenLine'), isReadable(it) ? (prog ? 'Continuar' : 'Ler agora') : 'Abrir'),
            h('button.icon-btn.raised.fav', { class: it.favorite ? 'on' : '', title: 'Favorito', onclick: () => this.toggleFav(it) }, icon('Heart')),
            h('button.icon-btn.raised', { title: 'Mais opções', onclick: (e) => this.contextMenu(it, e) }, icon('Ellipsis')),
          ),
        ),
        this.sideRows(it),
        notes,
      ),
    );
    if (isBook) {
      const ann = await window.shelf.ann.get(it.path);
      const hls = (ann.highlights || []).slice(-3).reverse();
      if (this.selected !== it.id) return;
      if (hls.length) {
        notes.append(h('div.bubbles-title', {}, icon('Highlighter'), 'Destaques recentes'));
        hls.forEach((hl, i) => {
          notes.append(h('div.bubble.you', { style: { animationDelay: i * 70 + 'ms', '--hl': hl.color } }, h('i.hl-dot'), `“${(hl.text || '').slice(0, 160)}”`));
          if (hl.note) notes.append(h('div.bubble.me', { style: { animationDelay: i * 70 + 40 + 'ms' } }, hl.note));
        });
      }
    }
  }

  filterTag(t) {
    this.filter = 'tag:' + t;
    this.render();
  }

  showInfo(it) {
    const row = (k, v, title) => [h('dt', {}, k), h('dd', { title: title || '' }, v)];
    const prog = Math.round((it.progress || 0) * 100);
    const body = h(
      'div.info-modal',
      {},
      h('div.im-head', {}, h('span.im-book', { html: miniBook(TYPE_COLOR[it.type], GLYPHS[it.type] || '') }), h('div', {}, h('b', {}, displayTitle(it)), h('small', {}, it.name + it.ext))),
      h(
        'dl.d-meta',
        {},
        row('Tipo', TYPE_LABEL[it.type].toUpperCase() === it.ext.slice(1).toUpperCase() ? TYPE_LABEL[it.type] : `${TYPE_LABEL[it.type]} (.${it.ext.slice(1)})`),
        row('Tamanho', fmtSize(it.size)),
        it.pages ? row('Páginas', String(it.pages)) : [],
        it.author ? row('Autor', it.author) : [],
        it.year ? row('Ano', String(it.year)) : [],
        it.publisher ? row('Editora', it.publisher) : [],
        it.isbn ? row('ISBN', it.isbn) : [],
        it.subjects?.length ? row('Assuntos', it.subjects.slice(0, 6).join(', ')) : [],
        isReadable(it) ? row('Progresso', prog ? `${prog}% lido` : 'Ainda não aberto') : [],
        row('Modificado', fmtDate(it.mtime)),
        row('Adicionado', it.addedAt ? fmtDate(it.addedAt) : '—'),
        row('Último acesso', it.lastOpened ? fmtDate(it.lastOpened) : 'nunca'),
        row('Onde fica', `${KINDS[kindOf(it)].area}${it.kindManual ? ' (escolhido por você)' : ''}`),
        row('Origem', it.source === 'folder' ? 'Pasta acompanhada' : it.source === 'opened' ? 'Aberto avulso' : 'Adicionado manualmente'),
        row('Local', h('span.im-path', {}, it.path), it.path),
      ),
    );
    modal({
      title: 'Informações do arquivo',
      icon: 'Info',
      body,
      actions: [
        { label: 'Copiar caminho', icon: 'Copy', value: 'copy' },
        { label: 'Mostrar na pasta', icon: 'FolderSearch', value: 'show' },
        { label: 'Fechar', primary: true, value: 'close' },
      ],
    }).then((v) => {
      if (v === 'copy') navigator.clipboard.writeText(it.path).then(() => toast('Caminho copiado'));
      if (v === 'show') window.shelf.file.showInFolder(it.path);
    });
  }

  async editTags(it) {
    let tags = [...(it.tags || [])];
    const all = [...new Set(state.items.flatMap((i) => i.tags || []))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const chips = h('div.tag-edit');
    const sugg = h('div.tag-sugg');
    const input = h('input.tag-input', { dataset: { ownEnter: '1' }, placeholder: 'Nova etiqueta e Enter (ex.: faculdade, ficção)…', spellcheck: false, maxlength: 32 });
    const draw = () => {
      chips.replaceChildren(
        ...(tags.length
          ? tags.map((t) => h('span.tag-chip.edit', {}, '#' + t, h('button', { title: 'Remover', onclick: () => ((tags = tags.filter((x) => x !== t)), draw()) }, icon('X'))))
          : [h('small.muted', {}, 'Nenhuma etiqueta ainda.')]),
      );
      const rest = all.filter((t) => !tags.includes(t));
      sugg.replaceChildren(...(rest.length ? [h('small.muted', {}, 'Usadas na estante:'), ...rest.map((t) => h('button.tag-chip.ghost', { onclick: () => add(t) }, '+ ' + t))] : []));
    };
    const add = (raw) => {
      const t = String(raw || '').trim().replace(/^#/, '').replace(/\s+/g, ' ').toLowerCase();
      if (t && !tags.includes(t)) tags.push(t);
      input.value = '';
      draw();
      input.focus();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        e.stopPropagation();
        if (input.value.trim()) add(input.value);
      }
      if (e.key === 'Backspace' && !input.value && tags.length) {
        tags.pop();
        draw();
      }
    });
    draw();
    const v = await modal({
      title: 'Tags e organização',
      icon: 'Tag',
      body: h('div.tags-modal', {}, h('p.muted', {}, `Etiquetas de “${displayTitle(it)}”. Elas aparecem nos detalhes e na busca da estante.`), chips, input, sugg),
      actions: [
        { label: 'Cancelar', value: null },
        { label: 'Salvar', primary: true, value: 'save' },
      ],
    });
    if (v !== 'save') return;
    if (input.value.trim()) add(input.value);
    await window.shelf.library.update(it.id, { tags });
    toast(tags.length ? 'Etiquetas salvas' : 'Etiquetas removidas');
  }

  async showAnnotations(it) {
    if (it.type !== 'pdf' && it.type !== 'epub' && it.type !== 'comic') {
      toast('Anotações e destaques ficam disponíveis em PDFs e EPUBs. Documentos você edita direto no editor.', 'info', 3600);
      return;
    }
    const ann = await window.shelf.ann.get(it.path);
    const hls = [...(ann.highlights || [])].sort((a, b) => (a.page || 0) - (b.page || 0) || a.created - b.created);
    const bms = ann.bookmarks || [];
    const where = (x) => (x.page ? `Página ${x.page}` : x.label || 'Trecho');
    const body = h(
      'div.ann-modal',
      {},
      !hls.length && !bms.length ? h('div.ann-empty', {}, icon('Highlighter'), h('p', {}, 'Nenhum destaque ou marcador ainda. No leitor, use o marca-texto (barra à direita) ou selecione um trecho para grifar.')) : null,
      hls.length ? h('h4', {}, icon('Highlighter'), `Destaques (${hls.length})`) : null,
      hls.map((hl) => h('div.ann-item', { style: { '--hl': hl.color } }, h('i.hl-dot'), h('div', {}, h('q', {}, (hl.text || '').slice(0, 400)), hl.note ? h('p.ann-note', {}, hl.note) : null, h('small', {}, where(hl))))),
      bms.length ? h('h4', {}, icon('Bookmark'), `Marcadores (${bms.length})`) : null,
      bms.map((b) => h('div.ann-item.bm', {}, icon('Bookmark'), h('div', {}, h('b', {}, b.label || where(b)), h('small', {}, fmtDate(b.created))))),
    );
    const v = await modal({
      title: 'Anotações e destaques',
      icon: 'NotebookPen',
      wide: true,
      body,
      actions: [
        { label: 'Fechar', value: null },
        { label: 'Abrir no leitor', icon: 'BookOpen', primary: true, value: 'open' },
      ],
    });
    if (v === 'open') actions.openItem(it);
  }
}

export function copyLine(it) {
  const digits = (it.bill?.line || '').replace(/\D/g, '');
  navigator.clipboard.writeText(digits).then(() => toast('Linha digitável copiada'));
}

/** Due date, amount and barcode line of a bill, for the details panel. */
export function billBox(it) {
  const b = it.bill || {};
  const st = billStatus(it);
  return h(
    'div.bill-box',
    { class: st.state },
    h('div.bb-row', {}, h('span.bill-state', { class: st.state }, st.label), b.amount != null ? h('b.bb-amount', {}, fmtMoney(b.amount)) : null),
    b.due ? h('small', {}, `Vencimento: ${fmtDay(b.due)}`) : b.issued ? h('small', {}, `Emitida em ${fmtDay(b.issued)}`) : b.paidOn ? h('small', {}, `Pago em ${fmtDay(b.paidOn)}`) : null,
    b.line ? h('code.bb-line', { title: 'Clique para copiar', onclick: () => copyLine(it) }, b.line) : null,
    h(
      'div.bb-actions',
      {},
      b.line ? h('button.btn.sm.raised', { onclick: () => copyLine(it) }, icon('Barcode'), 'Copiar código') : null,
      b.type !== 'comprovante' ? h('button.btn.sm.raised', { class: it.paid ? 'on' : '', onclick: () => window.shelf.library.update(it.id, { paid: !it.paid }) }, icon(it.paid ? 'CircleCheck' : 'Circle'), it.paid ? 'Paga' : 'Marcar como paga') : null,
    ),
  );
}

const ILLO = {
  story: `<svg viewBox="0 0 64 64"><ellipse cx="32" cy="56" rx="22" ry="3.5" fill="#d7c8b6"/><path d="M10 14a4 4 0 0 1 4-4h14c2 0 4 1.5 4 3.5V52c0-2-2-3.5-4-3.5H14a4 4 0 0 1-4-4z" fill="#fff" stroke="#e4d8c9" stroke-width="2"/><path d="M54 14a4 4 0 0 0-4-4H36c-2 0-4 1.5-4 3.5V52c0-2 2-3.5 4-3.5h14a4 4 0 0 0 4-4z" fill="#fff" stroke="#e4d8c9" stroke-width="2"/><rect x="15" y="17" width="12" height="3" rx="1.5" fill="#e8505b"/><rect x="15" y="24" width="12" height="2.6" rx="1.3" fill="#d7c8b6"/><rect x="15" y="30" width="10" height="2.6" rx="1.3" fill="#d7c8b6"/><circle cx="43" cy="22" r="5" fill="#f2763a"/><path d="M36 36c1.5-4.5 4.5-7 7-7s5.5 2.5 7 7z" fill="#8a7cc4"/><path d="M44 8v12l3-2.4 3 2.4V8z" fill="#f3b23b"/></svg>`,
  shelf: `<svg viewBox="0 0 220 170"><ellipse cx="112" cy="150" rx="86" ry="10" fill="#efe2d3"/><path d="M150 40a16 16 0 0 1 30-6 12 12 0 0 1 14 18h-48a10 10 0 0 1 4-12z" fill="#fbd6c6"/><path d="M40 70q2 8 10 10-8 2-10 10-2-8-10-10 8-2 10-10z" fill="#f3b23b"/><path d="M188 76q1.4 5 6 6-4.6 1-6 6-1-5-6-6 5-1 6-6z" fill="#8a7cc4"/><path d="M70 30q1.2 4 5 5-3.8 1-5 5-1-4-5-5 4-1 5-5z" fill="#f29bb6"/><rect x="54" y="118" width="116" height="26" rx="7" fill="#7d6a9e"/><rect x="54" y="118" width="116" height="6" rx="3" fill="#9583b6"/><rect x="64" y="128" width="96" height="4" rx="2" fill="#efe6f8" opacity=".7"/><rect x="66" y="92" width="100" height="26" rx="7" fill="#e8605b"/><rect x="66" y="92" width="100" height="6" rx="3" fill="#f07f78"/><rect x="76" y="102" width="80" height="4" rx="2" fill="#ffe2dd" opacity=".75"/><rect x="60" y="66" width="104" height="26" rx="7" fill="#5fa36a"/><rect x="60" y="66" width="104" height="6" rx="3" fill="#7cbb85"/><rect x="70" y="76" width="84" height="4" rx="2" fill="#e3f3e5" opacity=".75"/><path d="M136 66v34l7-6 7 6V66z" fill="#f6c044"/><rect x="88" y="52" width="40" height="14" rx="5" fill="#fff8ec" stroke="#e7d8c6" stroke-width="2"/></svg>`,
  doc: `<svg viewBox="0 0 64 64"><rect x="14" y="8" width="34" height="44" rx="5" fill="#fff" stroke="#e4d8c9" stroke-width="2"/><rect x="20" y="17" width="20" height="3" rx="1.5" fill="#8a7cc4"/><rect x="20" y="24" width="16" height="3" rx="1.5" fill="#d7c8b6"/><rect x="20" y="31" width="20" height="3" rx="1.5" fill="#d7c8b6"/><path d="M46 30l8 8-14 14h-8v-8z" fill="#f2763a"/><path d="M46 30l8 8 3-3-8-8z" fill="#e8505b"/><circle cx="16" cy="54" r="6" fill="#f3b23b"/></svg>`,
  import: `<svg viewBox="0 0 64 64"><rect x="10" y="22" width="12" height="32" rx="3" fill="#3d5a80"/><rect x="24" y="16" width="12" height="38" rx="3" fill="#e8505b"/><rect x="38" y="26" width="12" height="28" rx="3" fill="#5fa36a"/><path d="M44 4v14m-6-6 6 6 6-6" stroke="#8a7cc4" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/><rect x="6" y="54" width="50" height="4" rx="2" fill="#d7c8b6"/></svg>`,
  folder: `<svg viewBox="0 0 64 64"><ellipse cx="32" cy="54" rx="20" ry="4" fill="#d7c8b6"/><path d="M8 20a4 4 0 0 1 4-4h12l5 5h23a4 4 0 0 1 4 4v22a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4z" fill="#8a7cc4"/><path d="M8 27a4 4 0 0 1 4-4h40a4 4 0 0 1 4 4v20a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4z" fill="#a597d8"/><circle cx="46" cy="16" r="8" fill="#f3b23b"/><path d="M46 12v8m-4-4h8" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg>`,
};

export { ic, esc };

/** A synopsis that opens to full length on click. */
function descBox(text) {
  const long = text.length > 260;
  const p = h('p.d-excerpt.d-desc', { title: long ? 'Clique para ler tudo' : '' }, long ? text.slice(0, 240).replace(/\s+\S*$/, '') + '…' : text);
  if (long) p.addEventListener('click', () => p.classList.contains('open') ? ((p.textContent = text.slice(0, 240).replace(/\s+\S*$/, '') + '…'), p.classList.remove('open')) : ((p.textContent = text), p.classList.add('open')));
  return p;
}
