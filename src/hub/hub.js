import { h, icon, ic, esc, showMenu, confirm, prompt, toast, fmtSize, fmtDate, pathUtil, debounce } from '../ui/ui.js';
import { state, on, setSetting } from '../lib/state.js';
import { actions } from '../lib/actions.js';
import { bookEl, miniBook, GLYPHS, TYPE_LABEL, TYPE_COLOR, displayTitle, displayAuthor } from './books.js';
import { enqueueCovers } from './coverjobs.js';

const CHIPS = [
  { id: 'all', label: 'Todos', color: '#e8505b', glyph: GLYPHS.all },
  { id: 'reading', label: 'Lendo', color: '#f2763a', glyph: GLYPHS.reading },
  { id: 'fav', label: 'Favoritos', color: '#f29bb6', glyph: GLYPHS.fav },
  { id: 'recent', label: 'Recentes', color: '#5b8bd9', glyph: GLYPHS.recent },
  { id: 'pdf', label: 'PDF', color: '#e8505b', glyph: GLYPHS.pdf },
  { id: 'epub', label: 'EPUB', color: '#8a7cc4', glyph: GLYPHS.epub },
  { id: 'md', label: 'Markdown', color: '#3d5a80', glyph: GLYPHS.md },
  { id: 'txt', label: 'Textos', color: '#5fa36a', glyph: GLYPHS.txt },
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
    on('hub:filter', (f) => {
      this.filter = f;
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
        this.render();
      }, 120),
    );
    this.main = h('div.hub-main');
    this.side = h('aside.hub-side');
    const top = h(
      'div.hub-top',
      {},
      h('label.search', {}, icon('Search'), this.search, h('span.kbd', {}, 'Ctrl K')),
      h('button.btn.rainbow.big', { onclick: () => actions.newDocument() }, icon('PenLine'), 'Novo documento'),
      (this.importBtn = h('button.icon-btn.raised.big', { title: 'Abrir ou importar arquivos', onclick: () => actions.openDialog() }, icon('FolderOpen'))),
    );
    this.chipsEl = h('div.chips');
    this.continueEl = h('section.hub-section.continue');
    this.bannerEl = h('section.banner');
    this.shelfEl = h('section.hub-section.shelf');
    this.main.append(top, this.chipsEl, this.continueEl, this.bannerEl, this.shelfEl);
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

  visibleItems() {
    return state.items.filter((i) => !i.hidden);
  }

  filtered() {
    let items = this.visibleItems();
    const f = this.filter;
    if (f === 'fav') items = items.filter((i) => i.favorite);
    else if (f === 'reading') items = items.filter((i) => i.progress > 0.005 && i.progress < 0.995);
    else if (f === 'recent') items = items.filter((i) => i.lastOpened).sort((a, b) => b.lastOpened - a.lastOpened).slice(0, 40);
    else if (f !== 'all') items = items.filter((i) => i.type === f);
    if (this.query) {
      const q = this.query;
      items = items.filter((i) => `${i.title || ''} ${i.name} ${i.author || ''} ${i.excerpt || ''}`.toLowerCase().includes(q));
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

  render() {
    const all = this.visibleItems();
    enqueueCovers(all);
    this.renderChips(all);
    this.renderContinue(all);
    this.renderBanner(all);
    this.renderShelf();
    this.renderSide();
  }

  renderChips(all) {
    const count = (id) =>
      id === 'all' ? all.length : id === 'fav' ? all.filter((i) => i.favorite).length : id === 'reading' ? all.filter((i) => i.progress > 0.005 && i.progress < 0.995).length : id === 'recent' ? all.filter((i) => i.lastOpened).length : all.filter((i) => i.type === id).length;
    this.chipsEl.replaceChildren(
      ...CHIPS.map((c) =>
        h(
          'button.chip',
          { class: this.filter === c.id ? 'on' : '', onclick: () => ((this.filter = c.id), this.render()) },
          h('span.chip-ico', { html: miniBook(c.color, c.glyph) }),
          h('span.chip-label', {}, c.label),
          h('span.chip-count', {}, count(c.id)),
        ),
      ),
    );
  }

  renderContinue(all) {
    const reading = all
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
    const books = all.filter((i) => i.type === 'pdf' || i.type === 'epub').length;
    const docs = all.length - books;
    const hl = all.filter((i) => i.progress >= 0.995).length;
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
        h('h2', {}, all.length ? `Sua estante tem ${all.length} ${all.length === 1 ? 'item' : 'itens'}` : 'Sua estante está esperando'),
        h(
          'p',
          {},
          all.length
            ? `${books} ${books === 1 ? 'livro' : 'livros'} (PDF/EPUB) e ${docs} ${docs === 1 ? 'documento' : 'documentos'}${hl ? `, ${hl} lido${hl > 1 ? 's' : ''} até o fim` : ''}. Arraste arquivos para cá ou acompanhe uma pasta.`
            : 'Adicione uma pasta com seus PDFs, EPUBs e notas, ou arraste arquivos para esta janela.',
        ),
        h('button.btn.coral.eye', { onclick: () => actions.openDialog() }, h('span.eye-ico', {}, icon('Eye')), 'Abrir arquivo'),
      ),
      h(
        'div.action-cards',
        {},
        card('Novo documento', 'Escreva em Markdown, texto ou formato InkShelf com cores e fontes.', ILLO.doc, () => actions.newDocument()),
        card('Importar arquivos', 'PDF, EPUB, MD e TXT direto para a estante.', ILLO.import, () => this.importFiles()),
        card('Acompanhar pasta', 'Tudo que estiver na pasta aparece aqui sozinho.', ILLO.folder, () => this.addFolder()),
      ),
    );
  }

  renderShelf() {
    const items = this.filtered();
    const view = state.settings.view || 'shelf';
    const chipLabel = CHIPS.find((c) => c.id === this.filter)?.label;
    const title = this.query ? `Resultados para “${this.search.value.trim()}”` : this.filter === 'all' ? 'Toda a estante' : chipLabel;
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
    const head = h('div.section-head', {}, h('h2', {}, title, h('span.count', {}, items.length)), sort, viewSeg);
    let body;
    if (!items.length) {
      body = h(
        'div.empty-shelf',
        {},
        h('div.empty-books', { html: [0, 1, 2].map((i) => miniBook(['#e8505b', '#8a7cc4', '#5fa36a'][i], '')).join('') }),
        h('h3', {}, state.items.length ? 'Nada por aqui' : 'Nenhum livro ainda'),
        h('p', {}, state.items.length ? 'Tente outro filtro ou outra busca.' : 'Adicione uma pasta ou arraste arquivos para esta janela.'),
        !state.items.length ? h('div.row', {}, h('button.btn.coral', { onclick: () => this.addFolder() }, icon('FolderPlus'), 'Acompanhar pasta'), h('button.btn.raised', { onclick: () => this.importFiles() }, icon('Upload'), 'Importar arquivos')) : null,
      );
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
            h('span.type-chip', { style: { '--c': TYPE_COLOR[it.type] } }, TYPE_LABEL[it.type]),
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
    this.shelfEl.replaceChildren(head, body);
  }

  bookCard(it) {
    const card = h('div.book-card', { class: this.selected === it.id ? 'sel' : '' });
    const b = bookEl(it, {
      onClick: () => this.select(it.id),
      onContext: (i, e) => this.contextMenu(i, e),
    });
    b.addEventListener('dblclick', () => actions.openItem(it));
    card.append(b, h('div.bc-title', {}, displayTitle(it)), h('div.bc-author', { style: { color: TYPE_COLOR[it.type] } }, displayAuthor(it)));
    return card;
  }

  select(id) {
    this.selected = id;
    this.root.querySelectorAll('.book-card.sel, .list-row.sel').forEach((e) => e.classList.remove('sel'));
    this.root.querySelectorAll(`.book[data-id="${id}"]`).forEach((b) => b.closest('.book-card, .list-row')?.classList.add('sel'));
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
      { label: it.favorite ? 'Remover dos favoritos' : 'Favoritar', icon: 'Heart', onClick: () => this.toggleFav(it) },
      { sep: true },
      { label: 'Editar título e autor', icon: 'Type', onClick: () => this.editMeta(it) },
      { label: 'Trocar capa…', icon: 'Image', onClick: () => window.shelf.library.customCover(it.id) },
      it.customCover ? { label: 'Restaurar capa original', icon: 'RotateCcw', onClick: () => window.shelf.library.customCover(it.id, true) } : null,
      it.type === 'pdf' || it.type === 'epub' ? { label: 'Gerar capa novamente', icon: 'RefreshCw', onClick: () => window.shelf.library.update(it.id, { metaDone: false, cover: null }) } : null,
      it.progress > 0 ? { label: 'Marcar como não lido', icon: 'BookX', onClick: () => window.shelf.library.update(it.id, { progress: 0, position: null }) } : null,
      { sep: true },
      { label: 'Mostrar na pasta', icon: 'FolderSearch', onClick: () => window.shelf.file.showInFolder(it.path) },
      { label: 'Copiar caminho', icon: 'Copy', onClick: () => navigator.clipboard.writeText(it.path).then(() => toast('Caminho copiado')) },
      { sep: true },
      { label: 'Remover da estante', icon: 'Trash2', danger: true, onClick: () => this.removeItem(it) },
    ]);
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

  async renderSide() {
    const it = state.items.find((i) => i.id === this.selected && !i.hidden);
    const head = h('div.side-head', {}, h('h2', {}, it ? 'Detalhes' : 'Sua estante'), h('button.icon-btn.raised.dots', { title: 'Configurações', onclick: () => actions.openSettings() }, h('span.dots4', { html: '<i></i><i></i><i></i><i></i>' })));
    if (!it) {
      const folders = state.folders;
      const recentNotes = h('div.bubbles');
      this.side.replaceChildren(
        head,
        h(
          'div.side-body',
          {},
          h(
            'button.side-card',
            { onclick: () => this.addFolder() },
            h('span', {}, h('b', {}, 'Pastas acompanhadas'), h('small', {}, folders.length ? `${folders.length} ${folders.length === 1 ? 'pasta' : 'pastas'} sincronizando` : 'Nenhuma pasta ainda')),
            h('span.round', {}, icon('Plus')),
          ),
          h(
            'div.folders',
            {},
            folders.map((f) =>
              h(
                'div.folder-row',
                {},
                icon('Folder'),
                h('span', { title: f }, pathUtil.basename(f) || f),
                h('button.icon-btn.sm', { title: 'Parar de acompanhar', onclick: () => window.shelf.library.removeFolder(f) }, icon('X')),
              ),
            ),
          ),
          recentNotes,
        ),
      );
      const tips = [
        ['me', 'Como eu leio um PDF como livro?'],
        ['you', 'É só dar dois cliques na capa. No leitor você escolhe entre página dupla, livro 3D e rolagem.'],
        ['me', 'E as minhas anotações?'],
        ['you', 'Selecione um trecho e escolha uma cor para grifar. As notas aparecem aqui quando você seleciona o livro.'],
        ['me', 'Atalhos?'],
        ['you', 'Ctrl+N novo documento · Ctrl+O abrir · Ctrl+S salvar · Ctrl+F buscar · Ctrl+W fechar aba.'],
      ];
      recentNotes.append(...tips.map(([who, t], i) => h('div.bubble', { class: who, style: { animationDelay: i * 70 + 'ms' } }, t)));
      return;
    }
    const prog = Math.round((it.progress || 0) * 100);
    const notes = h('div.bubbles');
    const big = bookEl(it, { size: 'lg', onClick: () => actions.openItem(it) });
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
          h('div.d-chips', {}, h('span.type-chip', { style: { '--c': TYPE_COLOR[it.type] } }, TYPE_LABEL[it.type]), it.pages ? h('span.type-chip.plain', {}, `${it.pages} páginas`) : null, h('span.type-chip.plain', {}, fmtSize(it.size))),
          it.type !== 'md' && it.type !== 'txt' && it.type !== 'inks'
            ? h('div.d-prog', {}, h('div.bar', {}, h('i', { style: { width: prog + '%' } })), h('span', {}, prog ? `${prog}% lido` : 'Ainda não aberto'))
            : null,
          it.excerpt ? h('p.d-excerpt', {}, it.excerpt.slice(0, 180) + (it.excerpt.length > 180 ? '…' : '')) : null,
          h(
            'div.d-actions',
            {},
            h('button.btn.coral.grow', { onclick: () => actions.openItem(it) }, icon(it.type === 'pdf' || it.type === 'epub' ? 'BookOpen' : 'PenLine'), it.type === 'pdf' || it.type === 'epub' ? (prog ? 'Continuar' : 'Ler agora') : 'Abrir'),
            h('button.icon-btn.raised.fav', { class: it.favorite ? 'on' : '', title: 'Favorito', onclick: () => this.toggleFav(it) }, icon('Heart')),
            h('button.icon-btn.raised', { title: 'Mais opções', onclick: (e) => this.contextMenu(it, e) }, icon('Ellipsis')),
          ),
          h(
            'dl.d-meta',
            {},
            h('dt', {}, 'Modificado'),
            h('dd', {}, fmtDate(it.mtime)),
            h('dt', {}, 'Aberto'),
            h('dd', {}, it.lastOpened ? fmtDate(it.lastOpened) : 'nunca'),
            h('dt', {}, 'Local'),
            h('dd', { title: it.path }, pathUtil.dirname(it.path)),
          ),
        ),
        notes,
      ),
    );
    if (it.type === 'pdf' || it.type === 'epub') {
      const ann = await window.shelf.ann.get(it.path);
      const hls = (ann.highlights || []).slice(-4).reverse();
      if (this.selected !== it.id) return;
      if (hls.length) {
        notes.append(h('div.bubbles-title', {}, icon('Highlighter'), `${ann.highlights.length} ${ann.highlights.length === 1 ? 'grifo' : 'grifos'} · ${(ann.bookmarks || []).length} marcadores`));
        hls.forEach((hl, i) => {
          notes.append(h('div.bubble.you', { style: { animationDelay: i * 70 + 'ms', '--hl': hl.color } }, h('i.hl-dot'), `“${(hl.text || '').slice(0, 160)}”`));
          if (hl.note) notes.append(h('div.bubble.me', { style: { animationDelay: i * 70 + 40 + 'ms' } }, hl.note));
        });
      }
    }
  }
}

const ILLO = {
  doc: `<svg viewBox="0 0 64 64"><rect x="14" y="8" width="34" height="44" rx="5" fill="#fff" stroke="#e4d8c9" stroke-width="2"/><rect x="20" y="17" width="20" height="3" rx="1.5" fill="#8a7cc4"/><rect x="20" y="24" width="16" height="3" rx="1.5" fill="#d7c8b6"/><rect x="20" y="31" width="20" height="3" rx="1.5" fill="#d7c8b6"/><path d="M46 30l8 8-14 14h-8v-8z" fill="#f2763a"/><path d="M46 30l8 8 3-3-8-8z" fill="#e8505b"/><circle cx="16" cy="54" r="6" fill="#f3b23b"/></svg>`,
  import: `<svg viewBox="0 0 64 64"><rect x="10" y="22" width="12" height="32" rx="3" fill="#3d5a80"/><rect x="24" y="16" width="12" height="38" rx="3" fill="#e8505b"/><rect x="38" y="26" width="12" height="28" rx="3" fill="#5fa36a"/><path d="M44 4v14m-6-6 6 6 6-6" stroke="#8a7cc4" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/><rect x="6" y="54" width="50" height="4" rx="2" fill="#d7c8b6"/></svg>`,
  folder: `<svg viewBox="0 0 64 64"><ellipse cx="32" cy="54" rx="20" ry="4" fill="#d7c8b6"/><path d="M8 20a4 4 0 0 1 4-4h12l5 5h23a4 4 0 0 1 4 4v22a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4z" fill="#8a7cc4"/><path d="M8 27a4 4 0 0 1 4-4h40a4 4 0 0 1 4 4v20a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4z" fill="#a597d8"/><circle cx="46" cy="16" r="8" fill="#f3b23b"/><path d="M46 12v8m-4-4h8" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg>`,
};

export { ic, esc };
