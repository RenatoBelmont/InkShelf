import { feat } from '../lib/features.js';
import { WritingTracker, onWords, writingChips } from './writing.js';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TextStyleKit } from '@tiptap/extension-text-style';
import Highlight from '@tiptap/extension-highlight';
import TextAlign from '@tiptap/extension-text-align';
import { ImageBox, FIGURE_CSS } from './image-ext.js';
import { bakeLook } from './image-look.js';
import { TableKit } from '@tiptap/extension-table';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import { Placeholder, CharacterCount } from '@tiptap/extensions';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { createLowlight, common } from 'lowlight';
import { EditorView as CMView, basicSetup } from 'codemirror';
import { EditorState as CMState } from '@codemirror/state';
import { markdown as cmMarkdown } from '@codemirror/lang-markdown';
import { languages as cmLanguages } from '@codemirror/language-data';
import { oneDark } from '@codemirror/theme-one-dark';

import { h, icon, showMenu, popover, closeMenu, prompt, confirm, modal, toast, debounce, pathUtil, fileUrl, urlToPath, urlToDataUrl, esc } from '../ui/ui.js';
import { state, setSetting, effectiveDark, on as onState } from '../lib/state.js';
import { actions } from '../lib/actions.js';
import { SearchReplace } from './search-ext.js';
import { mdToHtml, htmlToMd, txtToHtml, richFeatures, splitFrontMatter } from './markdown.js';
import { fontPicker, cssFamily, EMBEDDED } from './fonts.js';
import { StoryMode } from './story.js';
import { shapeDialog, chartDialog, graphicAttrs, svgToPng } from './graphics.js';
import { staticSvgSrc } from './chart-kit.js';
import { Toc, tocEntries, refreshTocs, tocToHtml, TOC_CSS, docxToc } from './toc.js';
import { Citation, Bibliography, citationDialog, refreshBibliography, BIB_CSS } from './citations.js';
import { Footnote, footnoteDialog, collectNotes, renderNotesList, endnotesHtml, ENDNOTES_CSS, docxFootnotes } from './footnotes.js';
import { PageView, PageBreak, ColumnBreak, defaultPage, pageSetupDialog, pageCss, docxOptions, htmlForPrint, metrics as pageMetrics, SHEET_GAP } from './page.js';

const lowlight = createLowlight(common);

const TEXT_COLORS = ['#2f2622', '#6f5e51', '#a08f80', '#e8505b', '#f2763a', '#d69420', '#5fa36a', '#2e8b8b', '#3d5a80', '#5b8bd9', '#8a7cc4', '#c4569a'];
const HL_COLORS = ['#fdf1a6', '#ffd8b0', '#ffc9cf', '#d6f2c8', '#c9ecf2', '#d4e0fb', '#e4dafb', '#f6d6ec'];
const SIZES = [10, 11, 12, 13, 14, 15, 16, 17, 18, 20, 22, 24, 28, 32, 36, 42, 48, 60, 72];
const BLOCKS = [
  { id: 'p', label: 'Parágrafo', cmd: (c) => c.setParagraph(), active: (e) => e.isActive('paragraph') },
  { id: 'h1', label: 'Título 1', cmd: (c) => c.toggleHeading({ level: 1 }), active: (e) => e.isActive('heading', { level: 1 }) },
  { id: 'h2', label: 'Título 2', cmd: (c) => c.toggleHeading({ level: 2 }), active: (e) => e.isActive('heading', { level: 2 }) },
  { id: 'h3', label: 'Título 3', cmd: (c) => c.toggleHeading({ level: 3 }), active: (e) => e.isActive('heading', { level: 3 }) },
  { id: 'h4', label: 'Título 4', cmd: (c) => c.toggleHeading({ level: 4 }), active: (e) => e.isActive('heading', { level: 4 }) },
  { id: 'quote', label: 'Citação', cmd: (c) => c.toggleBlockquote(), active: (e) => e.isActive('blockquote') },
  { id: 'code', label: 'Bloco de código', cmd: (c) => c.toggleCodeBlock(), active: (e) => e.isActive('codeBlock') },
];
const FORMAT_LABEL = { md: 'Markdown', txt: 'Texto', inks: 'InkShelf', docx: 'Word', doc: 'Word 97', null: 'Novo' };
const VISUAL_ONLY = new Set(['inks', 'docx', 'doc']);
const WIDTHS = { narrow: 640, normal: 780, wide: 980 };

let untitledCounter = 1;

export class DocEditor {
  constructor(root, { path, onTitle, onDirty, story = false, template = null }) {
    this.root = root;
    this.path = path || null;
    this.onTitle = onTitle;
    this.onDirty = onDirty;
    this.format = path ? this.formatOf(path) : null;
    this.dirty = false;
    this.mode = 'visual';
    this.front = '';
    this.docSettings = {};
    this.untitled = path ? null : story ? `Nova história ${untitledCounter++}` : `Sem título ${untitledCounter++}`;
    this.storyData = story && !path ? StoryMode.blank() : null;
    this.template = !path && !story ? template : null;
    if (this.template) {
      this.docSettings = this.template.settings || {};
      this.preferInks = true;
      this.untitled = this.template.name;
    }
    this.autosave = debounce(() => this.save({ silent: true, auto: true }), 1800);
  }

  formatOf(p) {
    const e = pathUtil.ext(p);
    return e === '.txt' ? 'txt' : e === '.inks' ? 'inks' : e === '.docx' ? 'docx' : e === '.doc' ? 'doc' : 'md';
  }

  get title() {
    return this.path ? pathUtil.stem(this.path) : this.untitled;
  }

  async readHtml() {
    if (this.format === 'inks') {
      const doc = await window.shelf.file.readInks(this.path);
      this.docSettings = doc.settings || {};
      this.meta = { title: doc.title, author: doc.author, created: doc.created };
      if (doc.story) {
        this.storyData = doc.story;
        const cur = doc.story.chapters?.find((c) => c.id === doc.story.current) || doc.story.chapters?.[0];
        return cur?.html || '';
      }
      return doc.html || '';
    }
    if (this.format === 'docx' || this.format === 'doc') {
      const r = await window.shelf.file.readWord(this.path);
      if (r.page && !this.docSettings.page) this.docSettings.page = { ...defaultPage(), ...r.page };
      return r.html ?? txtToHtml(r.text || '');
    }
    const text = await window.shelf.file.readText(this.path);
    if (this.format === 'txt') return txtToHtml(text);
    const { front, body } = splitFrontMatter(text);
    this.front = front;
    return mdToHtml(body, this.path);
  }

  // ---------------- load ----------------
  async load() {
    let html = '';
    if (this.path) {
      try {
        html = await this.readHtml();
      } catch (e) {
        this.root.append(h('div.empty', {}, icon('FileWarning'), h('p', {}, 'Não foi possível abrir o arquivo.'), h('small', {}, String(e?.message || e))));
        return;
      }
    }
    if (!this.path && this.storyData) html = this.storyData.chapters[0].html;
    if (!this.path && this.template) html = this.template.html;
    this.build(html);
    if (this.storyData) this.enableStory(this.storyData);
    const item = state.items.find((i) => i.path === this.path);
    if (item) window.shelf.library.update(item.id, { lastOpened: Date.now() });
    // the file as it was before this session's edits
    if (this.path && this.format !== 'doc') this.keepVersion('open');
  }

  // ---------------- build ----------------
  build(html) {
    const r = this.root;
    r.classList.add('doc-editor');
    this.toolbar = h('div.ed-toolbar');
    this.tableBar = h('div.ed-tablebar');
    this.findBar = h('div.ed-findbar');
    this.paper = h('div.ed-paper');
    this.outline = h('nav.ed-outline');
    this.scroll = h('div.ed-scroll', {}, this.outline, this.paper);
    this.source = h('div.ed-source');
    this.reading = h('div.ed-read');
    this.status = h('div.ed-status');
    this.body = h('div.ed-body', {}, this.scroll, this.source, this.reading);
    r.append(h('div.ed-top', {}, this.toolbar, this.tableBar, this.findBar), this.body, this.status);

    const editorEl = h('div.ed-content');
    this.notesEl = h('aside.ed-notes', { hidden: true });
    this.paper.append(editorEl, this.notesEl);
    this.editor = new Editor({
      element: editorEl,
      content: html,
      extensions: [
        StarterKit.configure({
          codeBlock: false,
          heading: { levels: [1, 2, 3, 4] },
          link: { openOnClick: false, autolink: true, linkOnPaste: true, HTMLAttributes: { title: 'Ctrl + clique para abrir' } },
        }),
        TextStyleKit,
        Highlight.configure({ multicolor: true }),
        TextAlign.configure({ types: ['heading', 'paragraph'] }),
        ImageBox.configure({ allowBase64: true, onEditGraphic: (node, pos) => this.editGraphic(node, pos), onEditImage: (node, pos, shown) => this.editImage(node, pos, shown) }),
        PageBreak,
        ColumnBreak,
        Footnote.configure({ onEdit: (pos) => this.editFootnote(pos) }),
        Citation.configure({ onEdit: (pos) => this.editCitation(pos) }),
        Bibliography,
        Toc.configure({ pageOf: (dom) => this.pageOf(dom), onEdit: (pos) => this.editToc(pos) }),
        TableKit.configure({ table: { resizable: true } }),
        TaskList,
        TaskItem.configure({ nested: true }),
        Placeholder.configure({
          placeholder: ({ node }) => (node.type.name === 'heading' ? 'Título…' : 'Comece a escrever… use # para títulos, - para listas, [ ] para tarefas.'),
        }),
        Subscript,
        Superscript,
        CodeBlockLowlight.configure({ lowlight, defaultLanguage: null }),
        CharacterCount,
        SearchReplace,
      ],
      editorProps: {
        attributes: { spellcheck: String(state.settings.spellcheck !== false) },
        handlePaste: (view, event) => {
          const files = [...(event.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
          if (!files.length) return false;
          files.forEach((f) => this.insertImageFile(f));
          return true;
        },
        handleDrop: (view, event, _slice, moved) => {
          if (moved) return false;
          const files = [...(event.dataTransfer?.files || [])];
          if (!files.length) return false;
          const imgs = files.filter((f) => f.type.startsWith('image/'));
          const others = files.filter((f) => !f.type.startsWith('image/'));
          const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
          imgs.forEach((f) => this.insertImageFile(f, pos));
          others.forEach((f) => {
            const p = window.shelf.file.pathFor(f);
            if (p) actions.openPath(p);
          });
          return true;
        },
      },
      onUpdate: ({ transaction }) => this.changed(transaction),
      onSelectionUpdate: () => this.refreshToolbar(),
      onTransaction: () => this.refreshToolbarSoon(),
    });
    this.editor.on('searchUpdate', (s) => this.updateFindCount(s));
    editorEl.addEventListener('click', (e) => {
      const a = e.target.closest('a[href]');
      if (a && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        window.shelf.file.openExternal(a.getAttribute('href'));
      }
    });
    this.scroll.addEventListener('mousedown', (e) => {
      if (e.target === this.scroll || e.target === this.paper) {
        e.preventDefault();
        this.editor.commands.focus('end');
      }
    });
    r.addEventListener('keydown', (e) => this.onKey(e), true);
    this.pageView = new PageView(this);
    this.applyAppearance();
    this.buildToolbar();
    this.buildFindBar();
    this.renderStatus();
    this.refreshOutline();
    this.refreshNotes();
    this.unsub = onState('settings', (_s, patch) => {
      if ('theme' in patch) this.cm?.dispatch({});
      if ('editorFont' in patch || 'editorFontSize' in patch || 'editorWidth' in patch) this.applyAppearance();
    });
    setTimeout(() => this.editor.commands.focus('start'), 60);
  }

  // ---------------- story mode ----------------
  enableStory(data) {
    this.story = new StoryMode(this, data);
    this.buildToolbar();
    this.renderStatus();
  }
  /** Turns the current document into a book: each "Título 1" starts a chapter. */
  async convertToStory() {
    if (this.story) return;
    const html = this.editor.getHTML();
    const data = StoryMode.fromHtml(html);
    const n = data.chapters.length;
    const r = await confirm(
      'Transformar em história?',
      `O documento vira um livro com ${n} ${n === 1 ? 'capítulo' : 'capítulos'} (cada “Título 1” começa um capítulo), com fichas, gaveta de personagens, anotações e metas. Ele passa a ser salvo como documento InkShelf (.inks).`,
      { ok: 'Transformar' },
    );
    if (r !== 'ok') return;
    this.suppress = true;
    this.editor.commands.setContent(data.chapters[0].html, { emitUpdate: false });
    this.suppress = false;
    this.enableStory(data);
    this.markDirty();
    toast('Pronto! Os capítulos estão na lateral esquerda.');
  }
  /** What exports and the reading mode show: the whole book in story mode. */
  exportHtml() {
    if (this.exportOverride) return this.exportOverride.html;
    return this.story ? this.story.fullHtml() : this.editor.getHTML();
  }
  exportText() {
    if (!this.story && !this.exportOverride) return this.editor.getText({ blockSeparator: '\n' });
    const doc = new DOMParser().parseFromString(`<body>${this.exportHtml()}</body>`, 'text/html');
    return [...doc.body.querySelectorAll('h1,h2,h3,h4,p,li > p,td > p,figcaption')].map((n) => n.textContent).join('\n');
  }

  // ---------------- appearance ----------------
  baseFont() {
    return this.docSettings.font || state.settings.editorFont || 'Literata';
  }
  baseSize() {
    return this.docSettings.size || state.settings.editorFontSize || 17;
  }
  baseWidth() {
    const w = this.docSettings.width || state.settings.editorWidth || 780;
    return typeof w === 'string' ? WIDTHS[w] || 780 : w;
  }
  applyAppearance() {
    const font = this.format === 'txt' && !this.docSettings.font && !state.settings.editorFontTxt ? state.settings.editorFont || 'Literata' : this.baseFont();
    this.paper.style.setProperty('--doc-font', `${cssFamily(font)}, Georgia, serif`);
    this.paper.style.setProperty('--doc-size', this.baseSize() + 'px');
    this.paper.style.setProperty('--doc-width', this.baseWidth() + 'px');
    this.reading.style.setProperty('--doc-font', `${cssFamily(font)}, Georgia, serif`);
    this.reading.style.setProperty('--doc-size', this.baseSize() + 'px');
    this.pageView?.apply(this.page());
    this.refreshToolbarSoon?.();
    this.refreshNotesSoon?.();
  }

  // ---------------- page layout ----------------
  /** The page layout (size, orientation, columns, header…), or null for the continuous sheet. */
  page() {
    return this.docSettings.page || null;
  }
  async pageDialog(focus) {
    const keeps = this.format === 'inks' || this.format === 'docx' || !this.format;
    const scopeNote = keeps
      ? this.format === 'docx'
        ? 'Gravado no arquivo do Word ao salvar.'
        : 'Salvo dentro deste documento. Também vale para PDF, impressão e Word.'
      : `Arquivos .${this.format} não guardam o layout da página: ele vale para PDF, impressão e Word enquanto o documento estiver aberto. Para manter, salve como .inks.`;
    const r = await pageSetupDialog(this.page(), { scopeNote, focus });
    if (r === undefined) return;
    if (r) this.docSettings.page = r;
    else delete this.docSettings.page;
    if (keeps) this.markDirty();
    this.applyAppearance();
    this.editor.commands.focus();
  }

  /** Inserts a page or column break and leaves the cursor on the line after it. */
  insertBreak(type) {
    const ed = this.editor;
    ed.chain().focus().insertContent({ type }).run();
    const { selection, doc } = ed.state;
    if (selection.node?.type.name !== type) return;
    const after = selection.to;
    if (doc.nodeAt(after)?.isTextblock) ed.commands.setTextSelection(after + 1);
    else ed.chain().insertContentAt(after, { type: 'paragraph' }).setTextSelection(after + 1).run();
  }

  // ---------------- shapes & charts ----------------
  /** Width of one text column, so charts are drawn at the size they are shown. */
  columnWidth() {
    const p = this.page();
    if (p) {
      const m = pageMetrics(p);
      return Math.floor((m.contentW - (m.cols - 1) * m.gap) / m.cols);
    }
    const pm = this.editor.view.dom;
    const cs = getComputedStyle(pm);
    return Math.floor(pm.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) || 600;
  }
  fitChart(g) {
    const max = this.columnWidth();
    if (g.kind !== 'chart' || g.w <= max) return g;
    return { ...g, h: Math.round((g.h * max) / g.w), w: max };
  }
  async insertGraphic(kind) {
    let g = kind === 'chart' ? await chartDialog(null, this.columnWidth()) : await shapeDialog();
    if (!g) return;
    g = this.fitChart(g);
    const { to, empty } = this.editor.state.selection;
    const ch = this.editor.chain().focus();
    if (!empty) ch.setTextSelection(to);
    ch.insertContent({ type: 'image', attrs: { ...graphicAttrs(g), layout: 'center' } }).run();
  }
  async editGraphic(node, pos) {
    let g;
    try {
      g = JSON.parse(node.attrs.graphic);
    } catch {
      return;
    }
    let r = g.kind === 'chart' ? await chartDialog(g) : await shapeDialog(g);
    if (!r) return;
    r = this.fitChart(r);
    const cur = this.editor.state.doc.nodeAt(pos);
    if (!cur || cur.type.name !== 'image') return;
    const attrs = graphicAttrs(r);
    // keep a size set with the corner handle unless the dialog changed the size
    const sameSize = r.w === g.w && r.h === g.h;
    const tr = this.editor.state.tr.setNodeMarkup(pos, undefined, { ...cur.attrs, ...attrs, width: sameSize && cur.attrs.width ? cur.attrs.width : attrs.width });
    this.editor.view.dispatch(tr);
  }

  /** Crop, rotate, mirror, colours, background and hidden areas; the result replaces the picture (Ctrl+Z brings it back). */
  async editImage(node, pos, shownW) {
    let r;
    try {
      const { imageEditor } = await import('./image-edit.js');
      r = await imageEditor(node.attrs.src);
    } catch (e) {
      console.error(e);
      return toast('Não foi possível abrir esta imagem para edição', 'err');
    }
    if (!r || this.destroyed) return;
    const cur = this.editor.state.doc.nodeAt(pos);
    if (!cur || cur.type.name !== 'image' || cur.attrs.src !== node.attrs.src) return;
    let src = r.src;
    if (this.path && this.format === 'md') {
      const [head, data] = r.src.split(',');
      const bytes = Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0));
      src = fileUrl(await window.shelf.file.saveAsset(this.path, bytes, /image\/(\w+)/.exec(head)[1].replace('jpeg', 'jpg')));
    }
    const attrs = { ...cur.attrs, src };
    if (r.resized) {
      // what is left keeps the size, and in free position the place, it had on the page
      const k = shownW / r.naturalWidth;
      attrs.width = Math.max(24, Math.min(this.columnWidth(), Math.round(r.w * k)));
      if (attrs.layout === 'free') Object.assign(attrs, { x: Math.round((attrs.x || 0) + r.x * k), y: Math.round((attrs.y || 0) + r.y * k) });
    }
    const { tr } = this.editor.state;
    this.editor.view.dispatch(tr.setNodeMarkup(pos, undefined, attrs));
    this.editor.chain().focus().setNodeSelection(pos).run();
  }

  // ---------------- toolbar ----------------
  tb(iconName, title, run, isActive) {
    const b = h('button.tb', { title, onmousedown: (e) => e.preventDefault(), onclick: (e) => run(e.currentTarget) }, icon(iconName));
    if (isActive) this.actives.push([b, isActive]);
    return b;
  }

  buildToolbar() {
    this.actives = [];
    const e = () => this.editor;
    const c = () => this.editor.chain().focus();

    const fileIco = this.format === 'txt' ? 'FileText' : this.format === 'inks' ? 'Droplet' : this.format === 'docx' || this.format === 'doc' ? 'FileType' : 'FileCode2';
    this.fileBtn = h(
      'div.tb-file',
      { class: 'f-' + (this.format || 'new') },
      h('button.tb-file-ico', { title: 'Arquivo', onclick: () => this.fileMenu(this.fileBtn) }, icon(fileIco)),
      h('span.tb-file-name', { title: 'Clique para renomear', onclick: () => this.editTitle() }),
      h('button.tb-file-chev', { title: 'Menu do arquivo', onclick: () => this.fileMenu(this.fileBtn) }, icon('ChevronDown')),
    );
    this.blockBtn = h('button.tb-drop.tb-block', { onmousedown: (ev) => ev.preventDefault(), onclick: (ev) => this.blockMenu(ev.currentTarget) }, h('span', {}, 'Parágrafo'), icon('ChevronDown'));
    this.fontBtn = h('button.tb-drop.tb-font', { onmousedown: (ev) => ev.preventDefault(), onclick: (ev) => this.pickFont(ev.currentTarget) }, h('span', {}, this.baseFont()), icon('ChevronDown'));
    this.sizeInput = h('input.tb-size', { value: this.baseSize(), title: 'Tamanho da fonte' });
    this.sizeInput.addEventListener('change', () => this.setSize(parseInt(this.sizeInput.value, 10)));
    this.sizeInput.addEventListener('keydown', (ev) => ev.key === 'Enter' && (ev.preventDefault(), this.setSize(parseInt(this.sizeInput.value, 10)), this.editor.commands.focus()));
    const sizeGroup = h(
      'div.tb-size-group',
      {},
      h('button.tb.sm', { title: 'Diminuir fonte', onmousedown: (ev) => ev.preventDefault(), onclick: () => this.stepSize(-1) }, icon('Minus')),
      this.sizeInput,
      h('button.tb.sm', { title: 'Aumentar fonte', onmousedown: (ev) => ev.preventDefault(), onclick: () => this.stepSize(1) }, icon('Plus')),
    );
    this.colorBtn = h('button.tb.tb-color', { title: 'Cor do texto', onmousedown: (ev) => ev.preventDefault(), onclick: (ev) => this.colorMenu(ev.currentTarget, 'text') }, icon('Baseline'), h('i.cbar'));
    this.hlBtn = h('button.tb.tb-color', { title: 'Marca-texto', onmousedown: (ev) => ev.preventDefault(), onclick: (ev) => this.colorMenu(ev.currentTarget, 'hl') }, icon('Highlighter'), h('i.cbar', { style: { background: '#fdf1a6' } }));
    this.alignBtn = h('button.tb.tb-drop-ico', { title: 'Alinhamento', onmousedown: (ev) => ev.preventDefault(), onclick: (ev) => this.alignMenu(ev.currentTarget) }, icon('TextAlignStart'), icon('ChevronDown', 'chev'));

    this.modeSeg = h(
      'div.seg.ed-modes',
      {},
      [
        ['visual', 'Visual', 'PenLine'],
        ['source', this.format === 'txt' ? 'Texto puro' : 'Markdown', this.format === 'txt' ? 'FileText' : 'Code'],
        ['read', 'Leitura', 'BookOpen'],
      ].map(([id, label, ico]) =>
        h('button', { class: id === this.mode ? 'on' : '', dataset: { mode: id }, disabled: id === 'source' && (VISUAL_ONLY.has(this.format) || this.story) ? true : null, title: id === 'source' && (VISUAL_ONLY.has(this.format) || this.story) ? 'Este formato usa só o modo visual' : label, onclick: () => this.setMode(id) }, icon(ico), h('span', {}, label)),
      ),
    );

    const g = (...items) => h('div.tb-group', {}, ...items);
    this.toolbar.replaceChildren(
      this.fileBtn,
      g(this.tb('Undo2', 'Desfazer (Ctrl+Z)', () => c().undo().run()), this.tb('Redo2', 'Refazer (Ctrl+Y)', () => c().redo().run())),
      g(this.blockBtn),
      g(this.fontBtn, sizeGroup),
      g(
        this.tb('Bold', 'Negrito (Ctrl+B)', () => c().toggleBold().run(), () => e().isActive('bold')),
        this.tb('Italic', 'Itálico (Ctrl+I)', () => c().toggleItalic().run(), () => e().isActive('italic')),
        this.tb('Underline', 'Sublinhado (Ctrl+U)', () => c().toggleUnderline().run(), () => e().isActive('underline')),
        this.colorBtn,
        this.hlBtn,
        this.tb('Ellipsis', 'Mais formatação', (b) => this.moreFormatMenu(b)),
      ),
      g(
        this.alignBtn,
        this.tb('List', 'Lista com marcadores', () => c().toggleBulletList().run(), () => e().isActive('bulletList')),
        this.tb('ListOrdered', 'Lista numerada', () => c().toggleOrderedList().run(), () => e().isActive('orderedList')),
      ),
      g(
        this.tb('Link', 'Link (Ctrl+K)', () => this.editLink(), () => e().isActive('link')),
        this.tb('ImagePlus', 'Inserir imagem', (b) => this.imageMenu(b)),
        this.tb('Table', 'Inserir tabela', (b) => this.tableChooser(b)),
        this.tb('Shapes', 'Inserir forma (setas, caixas, balões…)', () => this.insertGraphic('shape')),
        this.tb('ChartColumn', 'Inserir gráfico', () => this.insertGraphic('chart')),
        this.tb('Plus', 'Inserir…', (b) => this.insertMenu(b)),
      ),
      h('div.tb-spacer'),
      (this.pageBtn = h('button.tb', { title: 'Configurar página: tamanho, orientação, margens, colunas, cabeçalho, rodapé e número de página', onclick: () => this.pageDialog() }, icon('FileCog'))),
      h('button.tb', { title: 'Localizar e substituir (Ctrl+F)', onclick: () => this.toggleFind(true) }, icon('Search')),
    );
    this.refreshToolbar();
  }

  refreshToolbarSoon = () => {
    if (this._rt) return;
    this._rt = requestAnimationFrame(() => {
      this._rt = null;
      this.refreshToolbar();
    });
  };

  refreshToolbar() {
    if (!this.editor || !this.actives) return;
    const e = this.editor;
    for (const [b, fn] of this.actives) b.classList.toggle('on', !!fn());
    const block = BLOCKS.find((b) => b.active(e)) || BLOCKS[0];
    this.blockBtn.firstChild.textContent = block.label;
    const ts = e.getAttributes('textStyle');
    const fam = (ts.fontFamily || '').replace(/["']/g, '').split(',')[0].trim();
    this.fontBtn.firstChild.textContent = fam || this.baseFont();
    this.fontBtn.firstChild.style.fontFamily = `${cssFamily(fam || this.baseFont())}, var(--font-body)`;
    if (document.activeElement !== this.sizeInput) this.sizeInput.value = ts.fontSize ? parseInt(ts.fontSize, 10) : this.baseSize();
    this.colorBtn.querySelector('.cbar').style.background = ts.color || 'var(--text)';
    const al = ['left', 'center', 'right', 'justify'].find((a) => e.isActive({ textAlign: a })) || 'left';
    const alIcon = { left: 'TextAlignStart', center: 'TextAlignCenter', right: 'TextAlignEnd', justify: 'TextAlignJustify' }[al];
    this.alignBtn.firstChild.replaceWith(icon(alIcon));
    if (!this.fileBtn.classList.contains('editing')) this.fileBtn.querySelector('.tb-file-name').textContent = this.title + (this.path ? pathUtil.ext(this.path) : '');
    this.tableBar.classList.toggle('on', e.isActive('table') && this.mode === 'visual');
    if (e.isActive('table') && !this.tableBar.childElementCount) this.buildTableBar();
    this.renderStatusSoon();
  }

  blockMenu(anchor) {
    showMenu(
      anchor,
      BLOCKS.map((b) => ({
        label: b.label,
        icon: { p: 'Pilcrow', h1: 'Heading1', h2: 'Heading2', h3: 'Heading3', h4: 'Heading4', quote: 'Quote', code: 'SquareCode' }[b.id],
        labelStyle: b.id.startsWith('h') ? { fontWeight: 700, fontSize: { h1: '19px', h2: '17px', h3: '15px', h4: '14px' }[b.id] } : b.id === 'code' ? { fontFamily: 'var(--font-mono)' } : {},
        onClick: () => b.cmd(this.editor.chain().focus()).run(),
      })),
    );
  }

  pickFont(anchor) {
    const ts = this.editor.getAttributes('textStyle');
    const cur = (ts.fontFamily || '').replace(/["']/g, '').split(',')[0].trim() || this.baseFont();
    fontPicker(anchor, cur, (family) => {
      const { empty } = this.editor.state.selection;
      if (empty && this.editor.isEmpty) {
        this.setDocAppearance({ font: family });
        return;
      }
      this.editor.chain().focus().setFontFamily(cssFamily(family)).run();
    });
  }

  setSize(px) {
    if (!px || px < 6 || px > 200) return;
    this.editor.chain().focus().setFontSize(px + 'px').run();
  }
  stepSize(dir) {
    const cur = parseInt(this.editor.getAttributes('textStyle').fontSize, 10) || this.baseSize();
    let i = SIZES.findIndex((s) => s >= cur);
    if (i < 0) i = SIZES.length - 1;
    const next = dir > 0 ? SIZES[Math.min(SIZES.length - 1, SIZES[i] > cur ? i : i + 1)] : SIZES[Math.max(0, i - 1)];
    this.setSize(next);
  }

  colorMenu(anchor, kind) {
    const colors = kind === 'text' ? TEXT_COLORS : HL_COLORS;
    const apply = (col) => {
      closeMenu();
      const ch = this.editor.chain().focus();
      if (kind === 'text') (col ? ch.setColor(col) : ch.unsetColor()).run();
      else (col ? ch.setHighlight({ color: col }) : ch.unsetHighlight()).run();
      if (kind === 'hl' && col) this.hlBtn.querySelector('.cbar').style.background = col;
    };
    const custom = h('input', { type: 'color', value: kind === 'text' ? '#e8505b' : '#fdf1a6' });
    custom.addEventListener('change', () => apply(custom.value));
    const box = h(
      'div.color-pop',
      {},
      h('div.menu-label', {}, kind === 'text' ? 'Cor do texto' : 'Marca-texto'),
      h('div.swatches', {}, colors.map((col) => h('button.swatch', { style: { background: col }, title: col, onclick: () => apply(col) }))),
      h('div.color-row', {}, h('label.custom-color', {}, custom, h('span', {}, 'Personalizada')), h('button.btn.sm.ghost', { onclick: () => apply(null) }, icon('Eraser'), 'Remover')),
    );
    popover(anchor, box);
  }

  alignMenu(anchor) {
    const set = (a) => this.editor.chain().focus().setTextAlign(a).run();
    showMenu(anchor, [
      { label: 'Esquerda', icon: 'TextAlignStart', hint: 'Ctrl+L', onClick: () => set('left') },
      { label: 'Centro', icon: 'TextAlignCenter', hint: 'Ctrl+E', onClick: () => set('center') },
      { label: 'Direita', icon: 'TextAlignEnd', hint: 'Ctrl+R', onClick: () => set('right') },
      { label: 'Justificado', icon: 'TextAlignJustify', hint: 'Ctrl+J', onClick: () => set('justify') },
    ]);
  }

  moreFormatMenu(anchor) {
    const c = () => this.editor.chain().focus();
    showMenu(anchor, [
      { label: 'Tachado', icon: 'Strikethrough', hint: 'Ctrl+Shift+X', onClick: () => c().toggleStrike().run() },
      { label: 'Código em linha', icon: 'Code', onClick: () => c().toggleCode().run() },
      { label: 'Sobrescrito', icon: 'Superscript', hint: 'Ctrl+Shift++', onClick: () => c().toggleSuperscript().run() },
      { label: 'Subscrito', icon: 'Subscript', hint: 'Ctrl+=', onClick: () => c().toggleSubscript().run() },
      { sep: true },
      { label: 'Aumentar recuo da lista', icon: 'IndentIncrease', hint: 'Tab', onClick: () => c().sinkListItem(this.editor.isActive('taskItem') ? 'taskItem' : 'listItem').run() },
      { label: 'Diminuir recuo da lista', icon: 'IndentDecrease', hint: 'Shift+Tab', onClick: () => c().liftListItem(this.editor.isActive('taskItem') ? 'taskItem' : 'listItem').run() },
      { sep: true },
      { label: 'Copiar formatação', icon: 'Paintbrush', hint: 'Ctrl+Shift+C', onClick: () => this.copyFormat() },
      { label: 'Colar formatação', icon: 'PaintbrushVertical', hint: 'Ctrl+Shift+V', onClick: () => this.pasteFormat() },
      { label: 'Limpar formatação', icon: 'RemoveFormatting', hint: 'Ctrl+Espaço', onClick: () => c().unsetAllMarks().clearNodes().run() },
      { sep: true },
      { label: 'Atalhos de teclado…', icon: 'Keyboard', onClick: () => this.shortcutsDialog() },
    ]);
  }

  insertMenu(anchor) {
    const c = () => this.editor.chain().focus();
    showMenu(anchor, [
      { label: 'Linha divisória', icon: 'Minus', onClick: () => c().setHorizontalRule().run() },
      { label: 'Citação', icon: 'Quote', onClick: () => c().toggleBlockquote().run() },
      { label: 'Bloco de código', icon: 'SquareCode', onClick: () => c().toggleCodeBlock().run() },
      { label: 'Lista de tarefas', icon: 'ListTodo', onClick: () => c().toggleTaskList().run() },
      { label: 'Tabela 3 × 3', icon: 'Table', onClick: () => this.insertTable(3, 3) },
      { label: 'Forma ou seta…', icon: 'Shapes', onClick: () => this.insertGraphic('shape') },
      { label: 'Gráfico…', icon: 'ChartColumn', onClick: () => this.insertGraphic('chart') },
      { sep: true },
      { label: 'Quebra de linha', icon: 'CornerDownLeft', hint: 'Shift+Enter', onClick: () => c().setHardBreak().run() },
      { label: 'Sumário', icon: 'ListTree', onClick: () => this.insertBreak('toc') },
      { label: 'Nota de rodapé', icon: 'MessageSquareQuote', hint: 'Ctrl+Alt+F', onClick: () => this.insertFootnote() },
      feat('citations') ? { label: 'Citação de obra (ABNT)…', icon: 'BookMarked', onClick: () => this.insertCitation() } : null,
      feat('citations') ? { label: 'Referências bibliográficas', icon: 'Library', onClick: () => this.insertBibliography() } : null,
      { label: 'Quebra de página', icon: 'SeparatorHorizontal', hint: 'Ctrl+Enter', onClick: () => this.insertBreak('pageBreak') },
      { label: 'Quebra de coluna', icon: 'Columns2', onClick: () => this.insertBreak('columnBreak') },
      { label: 'Cabeçalho e rodapé…', icon: 'PanelTop', onClick: () => this.pageDialog('header') },
      { label: 'Número de página…', icon: 'Hash', onClick: () => this.pageDialog('num') },
      { sep: true },
      { label: 'Data de hoje', icon: 'Calendar', onClick: () => c().insertContent(new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' })).run() },
      { label: 'Data e hora', icon: 'Clock', onClick: () => c().insertContent(new Date().toLocaleString('pt-BR')).run() },
      {
        label: 'Símbolo especial',
        icon: 'Omega',
        submenu: ['—', '–', '…', '“”', '‘’', '«»', '©', '®', '™', '§', '¶', '°', '±', '×', '÷', '≠', '≤', '≥', '→', '←', '↑', '↓', '★', '✓', '•', '€', '£'].map((s) => ({ label: s, onClick: () => c().insertContent(s).run() })),
      },
    ]);
  }

  tableChooser(anchor) {
    const N = 8;
    const label = h('div.tc-label', {}, 'Inserir tabela');
    const grid = h('div.tc-grid');
    let rr = 0,
      cc = 0;
    for (let r = 1; r <= N; r++)
      for (let c = 1; c <= N; c++) {
        const cell = h('i', { dataset: { r, c } });
        cell.addEventListener('mouseenter', () => {
          rr = r;
          cc = c;
          grid.querySelectorAll('i').forEach((x) => x.classList.toggle('on', x.dataset.r <= r && x.dataset.c <= c));
          label.textContent = `${r} × ${c}`;
        });
        cell.addEventListener('click', () => {
          closeMenu();
          this.insertTable(rr, cc);
        });
        grid.append(cell);
      }
    popover(anchor, h('div.table-chooser', {}, label, grid));
  }

  /** Inserts a table after the selection (never replacing the selected text). */
  insertTable(rows, cols) {
    const { to, empty } = this.editor.state.selection;
    const ch = this.editor.chain().focus();
    if (!empty) ch.setTextSelection(to);
    ch.insertTable({ rows, cols, withHeaderRow: true }).run();
  }

  /** Inline rename: for a saved file this renames it on disk. */
  editTitle() {
    const nameEl = this.fileBtn.querySelector('.tb-file-name');
    if (nameEl.querySelector('input')) return;
    const input = h('input.tb-file-input', { value: this.title, spellcheck: false });
    nameEl.replaceChildren(input);
    this.fileBtn.classList.add('editing');
    input.focus();
    input.select();
    let done = false;
    const finish = async (commit) => {
      if (done) return;
      done = true;
      this.fileBtn.classList.remove('editing');
      const v = input.value.replace(/[\\/:*?"<>|]+/g, '').trim();
      if (commit && v && v !== this.title) await this.rename(v);
      this.refreshToolbar();
      if (this.mode === 'visual') this.editor.commands.focus();
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') (e.preventDefault(), finish(true));
      if (e.key === 'Escape') (e.preventDefault(), finish(false));
    });
    input.addEventListener('blur', () => finish(true));
  }

  async rename(name) {
    if (!this.path) {
      this.untitled = name;
      this.onTitle?.(this.title, null);
      return;
    }
    const target = pathUtil.join(pathUtil.dirname(this.path), name + pathUtil.ext(this.path));
    try {
      await window.shelf.file.rename(this.path, target);
      this.path = target;
      this.onTitle?.(this.title, this.path);
      toast('Arquivo renomeado');
    } catch (e) {
      toast('Não foi possível renomear: ' + (e?.message || e).toString().replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'err', 4000);
    }
    this.renderStatus();
  }

  buildTableBar() {
    const c = () => this.editor.chain().focus();
    const b = (ico, label, fn, danger) => h('button.tbb', { class: danger ? 'danger' : '', onmousedown: (e) => e.preventDefault(), onclick: fn }, icon(ico), h('span', {}, label));
    this.tableBar.replaceChildren(
      h('span.tbb-title', {}, icon('Table'), 'Tabela'),
      b('ArrowUpToLine', 'Linha acima', () => c().addRowBefore().run()),
      b('ArrowDownToLine', 'Linha abaixo', () => c().addRowAfter().run()),
      b('ArrowLeftToLine', 'Coluna à esq.', () => c().addColumnBefore().run()),
      b('ArrowRightToLine', 'Coluna à dir.', () => c().addColumnAfter().run()),
      b('TableCellsMerge', 'Mesclar', () => c().mergeOrSplit().run()),
      b('PanelTop', 'Cabeçalho', () => c().toggleHeaderRow().run()),
      b('Rows3', 'Apagar linha', () => c().deleteRow().run(), true),
      b('Columns3', 'Apagar coluna', () => c().deleteColumn().run(), true),
      b('Trash2', 'Apagar tabela', () => c().deleteTable().run(), true),
    );
  }

  async editLink() {
    const prev = this.editor.getAttributes('link').href || '';
    const url = await prompt(prev ? 'Editar link' : 'Inserir link', { label: 'Endereço (URL)', value: prev, placeholder: 'https://…', icon: 'Link' });
    if (url == null) return;
    const chain = this.editor.chain().focus().extendMarkRange('link');
    if (!url.trim()) return chain.unsetLink().run();
    const href = /^[a-z]+:/i.test(url.trim()) ? url.trim() : 'https://' + url.trim();
    if (this.editor.state.selection.empty && !prev) {
      this.editor.chain().focus().insertContent(`<a href="${esc(href)}">${esc(url.trim())}</a> `).run();
    } else chain.setLink({ href }).run();
  }

  imageMenu(anchor) {
    showMenu(anchor, [
      { label: 'Do computador…', icon: 'HardDrive', onClick: () => this.insertImageFromDisk() },
      {
        label: 'Da internet (URL)…',
        icon: 'Globe',
        onClick: async () => {
          const u = await prompt('Imagem da internet', { label: 'Endereço da imagem', placeholder: 'https://…/imagem.png', icon: 'Globe' });
          if (u?.trim()) this.editor.chain().focus().setImage({ src: u.trim() }).run();
          this.cursorAfterImage();
        },
      },
      { label: 'Colar da área de transferência', icon: 'ClipboardPaste', hint: 'Ctrl+V', onClick: () => this.pasteImage() },
    ]);
  }

  async pasteImage() {
    try {
      const items = await navigator.clipboard.read();
      for (const it of items) {
        const type = it.types.find((t) => t.startsWith('image/'));
        if (type) {
          const blob = await it.getType(type);
          return this.insertImageFile(new File([blob], 'colado.' + type.split('/')[1], { type }));
        }
      }
      toast('Nenhuma imagem na área de transferência', 'info');
    } catch {
      toast('Não foi possível ler a área de transferência', 'err');
    }
  }

  async insertImageFromDisk() {
    const files = await window.shelf.dialog.open('image', true);
    for (const p of files) {
      let src;
      if (this.path && this.format === 'md') src = fileUrl(p);
      else src = await urlToDataUrl(fileUrl(p));
      this.editor.chain().focus().setImage({ src, alt: pathUtil.stem(p) }).run();
      this.cursorAfterImage();
    }
  }

  /** After inserting an image keep typing on the next line (typing must not replace it). */
  cursorAfterImage() {
    const sel = this.editor.state.selection;
    if (sel.node?.type.name === 'image') this.editor.chain().focus().createParagraphNear().run();
  }

  async insertImageFile(file, pos) {
    const ext = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg');
    let src;
    if (this.path && this.format === 'md') {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const abs = await window.shelf.file.saveAsset(this.path, bytes, ext);
      src = fileUrl(abs);
    } else {
      src = await new Promise((res) => {
        const fr = new FileReader();
        fr.onload = () => res(fr.result);
        fr.readAsDataURL(file);
      });
    }
    const chain = this.editor.chain().focus();
    if (pos != null) chain.insertContentAt(pos, { type: 'image', attrs: { src, alt: file.name.replace(/\.[^.]+$/, '') } }).run();
    else chain.setImage({ src, alt: file.name.replace(/\.[^.]+$/, '') }).run();
    this.cursorAfterImage();
  }

  // ---------------- file menu ----------------
  fileMenu(anchor) {
    showMenu(anchor, [
      { label: 'Novo documento', icon: 'FilePlus2', hint: 'Ctrl+N', onClick: () => actions.newDocument() },
      { label: 'Novo a partir de modelo…', icon: 'LayoutTemplate', onClick: () => actions.newFromTemplate() },
      { label: 'Abrir…', icon: 'FolderOpen', hint: 'Ctrl+O', onClick: () => actions.openDialog() },
      { sep: true },
      { label: 'Salvar', icon: 'Save', hint: 'Ctrl+S', onClick: () => this.save() },
      { label: 'Salvar como…', icon: 'SaveAll', hint: 'Ctrl+Shift+S', onClick: () => this.saveAs() },
      {
        label: 'Exportar como',
        icon: 'Share',
        submenu: [
          { label: 'PDF', icon: 'FileType2', onClick: () => this.exportAs('pdf') },
          { label: 'Word (.docx)', icon: 'FileText', onClick: () => this.exportAs('docx') },
          { label: 'Livro digital (.epub)…', icon: 'BookUp', onClick: () => this.exportEpub() },
          { label: 'Página web (.html)', icon: 'Globe', onClick: () => this.exportAs('html') },
          { label: 'Markdown (.md)', icon: 'FileCode2', onClick: () => this.exportAs('md') },
          { label: 'Texto puro (.txt)', icon: 'FileText', onClick: () => this.exportAs('txt') },
        ],
      },
      { sep: true },
      this.story
        ? { label: 'Quadro do livro', icon: 'LayoutGrid', onClick: () => this.story.setView('board') }
        : { label: 'Transformar em história (capítulos)…', icon: 'BookHeart', onClick: () => this.convertToStory() },
      { label: 'Nova história', icon: 'BookPlus', onClick: () => actions.newStory() },
      { sep: true },
      { label: 'Configurar página…', icon: 'FileCog', onClick: () => this.pageDialog() },
      { label: 'Aparência do documento…', icon: 'Palette', onClick: () => this.appearanceDialog() },
      this.path ? { label: 'Mostrar na pasta', icon: 'FolderSearch', onClick: () => window.shelf.file.showInFolder(this.path) } : null,
      this.path ? { label: 'Recarregar do disco', icon: 'RefreshCw', onClick: () => this.reload() } : null,
      { label: 'Histórico de versões…', icon: 'History', onClick: () => this.historyDialog() },
      { sep: true },
      { label: 'Imprimir…', icon: 'Printer', hint: 'Ctrl+P', onClick: () => this.print() },
    ]);
  }

  async appearanceDialog() {
    const fontSel = h('button.btn.raised', { style: { justifyContent: 'space-between', width: '100%' } }, h('span', { style: { fontFamily: `${cssFamily(this.baseFont())}` } }, this.baseFont()), icon('ChevronDown'));
    let font = this.baseFont();
    fontSel.onclick = () =>
      fontPicker(fontSel, font, (f) => {
        font = f;
        fontSel.firstChild.textContent = f;
        fontSel.firstChild.style.fontFamily = cssFamily(f);
      });
    const size = h('input.input', { type: 'number', min: 10, max: 40, value: this.baseSize() });
    const wsel = h(
      'select.select',
      { style: { width: '100%', height: '40px' } },
      Object.entries({ narrow: 'Estreita (640px)', normal: 'Normal (780px)', wide: 'Larga (980px)' }).map(([k, l]) => h('option', { value: WIDTHS[k], selected: this.baseWidth() === WIDTHS[k] }, l)),
    );
    const scope = this.format === 'inks' ? 'Salvo dentro deste documento.' : 'Para .md e .txt, vale como padrão do editor (o arquivo não guarda fontes).';
    const r = await modal({
      title: 'Aparência do documento',
      icon: 'Palette',
      body: h('div', {}, h('div.field', {}, h('label', {}, 'Fonte do texto'), fontSel), h('div.field', {}, h('label', {}, 'Tamanho base (px)'), size), h('div.field', {}, h('label', {}, 'Largura da página'), wsel), h('small', { style: { color: 'var(--muted)' } }, scope)),
      actions: [
        { label: 'Cancelar', value: null },
        { label: 'Aplicar', value: 'ok', primary: true },
      ],
    });
    if (r === 'ok') this.setDocAppearance({ font, size: parseInt(size.value, 10) || 17, width: parseInt(wsel.value, 10) });
  }

  setDocAppearance({ font, size, width }) {
    if (this.format === 'inks' || !this.format) {
      Object.assign(this.docSettings, font ? { font } : {}, size ? { size } : {}, width ? { width } : {});
      this.markDirty();
    } else {
      setSetting({ ...(font ? { editorFont: font } : {}), ...(size ? { editorFontSize: size } : {}), ...(width ? { editorWidth: width } : {}) });
    }
    this.applyAppearance();
  }

  // ---------------- find & replace ----------------
  buildFindBar() {
    this.findInput = h('input.input.sm', { placeholder: 'Localizar…' });
    this.replInput = h('input.input.sm', { placeholder: 'Substituir por…' });
    this.findCount = h('span.find-count', {}, '0/0');
    const caseBtn = h('button.tb', { title: 'Diferenciar maiúsculas', onclick: () => {
      caseBtn.classList.toggle('on');
      this.editor.commands.setSearchCase(caseBtn.classList.contains('on'));
    } }, icon('CaseSensitive'));
    this.findInput.addEventListener('input', () => {
      this.editor.commands.setSearchTerm(this.findInput.value);
    });
    this.findInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.editor.commands.gotoMatch(e.shiftKey ? -1 : 1);
      }
      if (e.key === 'Escape') this.toggleFind(false);
    });
    this.replInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.editor.commands.replaceCurrent(this.replInput.value);
      }
      if (e.key === 'Escape') this.toggleFind(false);
    });
    this.findBar.append(
      icon('Search'),
      this.findInput,
      this.findCount,
      caseBtn,
      h('button.tb', { title: 'Anterior (Shift+Enter)', onclick: () => this.editor.commands.gotoMatch(-1) }, icon('ChevronUp')),
      h('button.tb', { title: 'Próximo (Enter)', onclick: () => this.editor.commands.gotoMatch(1) }, icon('ChevronDown')),
      h('i.find-sep'),
      icon('Replace'),
      this.replInput,
      h('button.btn.sm.raised', { onclick: () => this.editor.commands.replaceCurrent(this.replInput.value) }, 'Substituir'),
      h('button.btn.sm.raised', {
        onclick: () => {
          const n = this.editor.storage.searchReplace.results.length;
          if (this.editor.commands.replaceAll(this.replInput.value)) toast(`${n} ${n === 1 ? 'ocorrência substituída' : 'ocorrências substituídas'}`);
        },
      }, 'Substituir tudo'),
      h('button.tb', { title: 'Fechar (Esc)', onclick: () => this.toggleFind(false) }, icon('X')),
    );
  }
  toggleFind(on) {
    if (this.mode !== 'visual') this.setMode('visual');
    this.findBar.classList.toggle('on', on);
    if (on) {
      const { from, to } = this.editor.state.selection;
      const sel = this.editor.state.doc.textBetween(from, to, ' ');
      if (sel && sel.length < 80) this.findInput.value = sel;
      this.findInput.focus();
      this.findInput.select();
      this.editor.commands.setSearchTerm(this.findInput.value);
    } else {
      this.editor.commands.setSearchTerm('');
      this.editor.commands.focus();
    }
  }
  updateFindCount({ count, index }) {
    if (this.findCount) this.findCount.textContent = count ? `${index + 1}/${count}` : '0/0';
  }

  // ---------------- modes ----------------
  setMode(m) {
    if (m === this.mode) return;
    const prev = this.mode;
    if (prev === 'source') this.syncFromSource();
    this.mode = m;
    this.modeSeg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
    this.root.dataset.mode = m;
    if (m === 'source') this.showSource();
    if (m === 'read') this.showReading();
    if (m === 'visual') setTimeout(() => this.editor.commands.focus(), 30);
    this.refreshToolbar();
  }

  sourceText() {
    if (this.format === 'txt') return this.editor.getText({ blockSeparator: '\n' });
    return this.front + htmlToMd(this.editor.getHTML(), this.path);
  }

  showSource() {
    const text = this.sourceText();
    this.sourceOriginal = text;
    const dark = effectiveDark();
    const theme = CMView.theme(
      {
        '&': { height: '100%', fontSize: '14px', backgroundColor: 'transparent', maxWidth: '1040px', margin: '0 auto' },
        '.cm-content': { fontFamily: 'var(--font-mono)', padding: '28px 0' },
        '.cm-gutters': { backgroundColor: 'transparent', border: 'none' },
        '.cm-scroller': { fontFamily: 'var(--font-mono)' },
      },
      { dark },
    );
    const exts = [basicSetup, CMView.lineWrapping, theme, CMView.updateListener.of((u) => u.docChanged && this.markDirty())];
    if (this.format !== 'txt') exts.push(cmMarkdown({ codeLanguages: cmLanguages }));
    if (dark) exts.push(oneDark);
    this.cm?.destroy();
    this.cm = new CMView({ state: CMState.create({ doc: text, extensions: exts }), parent: this.source });
    setTimeout(() => this.cm.focus(), 30);
  }

  syncFromSource() {
    if (!this.cm) return;
    const text = this.cm.state.doc.toString();
    if (text !== this.sourceOriginal) {
      let html;
      if (this.format === 'txt') html = txtToHtml(text);
      else {
        const { front, body } = splitFrontMatter(text);
        this.front = front;
        html = mdToHtml(body, this.path);
      }
      this.editor.commands.setContent(html, { emitUpdate: false });
      this.sourceOriginal = text;
      this.refreshOutline();
      this.refreshNotes();
    }
    this.cm.destroy();
    this.cm = null;
    this.source.replaceChildren();
  }

  showReading() {
    const content = h('article.read-content.ed-prose', { html: endnotesHtml(tocToHtml(this.exportHtml())) });
    content.querySelectorAll('[contenteditable]').forEach((n) => n.removeAttribute('contenteditable'));
    content.querySelectorAll('input').forEach((n) => (n.disabled = true));
    const pageLabel = h('span.read-page');
    const viewport = h('div.read-viewport', {}, content);
    const book = h('div.read-book', {}, h('div.read-head', {}, h('span', {}, this.title), h('span', {}, FORMAT_LABEL[this.format])), viewport, h('div.read-foot', {}, pageLabel));
    const nav = (d) => {
      const step = viewport.clientWidth + 64;
      viewport.scrollBy({ left: d * step, behavior: 'smooth' });
    };
    const prevB = h('button.read-nav.prev', { title: 'Anterior (←)', onclick: () => nav(-1) }, icon('ChevronLeft'));
    const nextB = h('button.read-nav.next', { title: 'Próxima (→)', onclick: () => nav(1) }, icon('ChevronRight'));
    this.reading.replaceChildren(prevB, book, nextB);
    const update = () => {
      const step = viewport.clientWidth + 64;
      const total = Math.max(1, Math.round((viewport.scrollWidth + 64) / step));
      const cur = Math.min(total, Math.round(viewport.scrollLeft / step) + 1);
      pageLabel.textContent = `${String(cur * 2 - 1).padStart(2, '0')}–${String(Math.min(cur * 2, total * 2)).padStart(2, '0')}  ·  ${cur} / ${total}`;
    };
    viewport.addEventListener('scroll', debounce(update, 50));
    // mouse wheel and drag turn the pages, like in the reader
    let acc = 0;
    let last = 0;
    this.reading.onwheel = (e) => {
      if (e.ctrlKey) return;
      e.preventDefault();
      acc += e.deltaY || e.deltaX;
      if (Math.abs(acc) < 50 || performance.now() - last < 420) return;
      last = performance.now();
      nav(acc > 0 ? 1 : -1);
      acc = 0;
    };
    let dragX = null;
    book.addEventListener('pointerdown', (e) => {
      if (e.button === 0) dragX = e.clientX;
    });
    book.addEventListener('pointerup', (e) => {
      if (dragX == null) return;
      const dx = e.clientX - dragX;
      dragX = null;
      if (dx < -50) nav(1);
      else if (dx > 50) nav(-1);
    });
    book.style.cursor = 'grab';
    this.readKeys = (e) => {
      if (this.mode !== 'read') return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') (e.preventDefault(), nav(1));
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') (e.preventDefault(), nav(-1));
    };
    this.reading.tabIndex = 0;
    this.reading.onkeydown = this.readKeys;
    setTimeout(() => {
      update();
      this.reading.focus();
    }, 60);
  }

  // ---------------- state ----------------
  changed(tr) {
    if (this.suppress) return;
    this.trackWriting(tr);
    this.markDirty();
    this.refreshOutlineSoon();
    this.refreshNotesSoon();
  }

  // ---------------- writing goal ----------------
  wordCount() {
    if (this.destroyed || !this.editor || this.editor.isDestroyed) return NaN;
    return this.story ? this.story.totals().words : this.editor.storage.characterCount?.words() ?? NaN;
  }
  trackWriting(tr) {
    try {
      if (!this.writing) {
        const cc = this.editor.storage.characterCount;
        const now = this.wordCount();
        // the words that were there before this first edit are the day's baseline
        const before = !this.story && tr?.before && cc ? cc.words({ node: tr.before }) : null;
        const base = before != null ? now - (cc.words() - before) : now;
        this.writing = new WritingTracker({ id: 'w:' + (this.path || 'novo-' + Math.random().toString(36).slice(2)), title: () => this.title, count: () => this.wordCount(), base });
        this.offWords = onWords(() => this.renderStatusSoon());
      }
      this.writing.changed();
    } catch (e) {
      console.warn('writing', e);
    }
  }

  // ---------------- footnotes ----------------
  /** Page (1, 2…) an element of the text falls on, in the paged view; null without a page layout. */
  pageOf(dom) {
    const p = this.page();
    if (!p || !dom?.getBoundingClientRect || this.mode !== 'visual') return null;
    const m = pageMetrics(p);
    const top = dom.getBoundingClientRect().top - this.paper.getBoundingClientRect().top;
    return Math.max(1, Math.floor(top / (m.h + SHEET_GAP)) + 1);
  }
  /** Page numbers of the headings for exports (same order as in the HTML); null when unknown. */
  headingPages() {
    if (this.story || !this.page()) return null;
    return tocEntries(this.editor, 4, (d) => this.pageOf(d)).map((e) => e.page);
  }
  async editToc(pos) {
    const node = this.editor.state.doc.nodeAt(pos);
    if (node?.type.name !== 'toc') return;
    const title = h('input.input', { value: node.attrs.title, placeholder: 'Sem título' });
    const depth = h('select.select', { style: { width: '100%', height: '40px' } }, [[1, 'Só Título 1'], [2, 'Títulos 1 e 2'], [3, 'Títulos 1 a 3'], [4, 'Títulos 1 a 4']].map(([v, l]) => h('option', { value: v, selected: node.attrs.depth === v }, l)));
    const r = await modal({ title: 'Sumário', icon: 'ListTree', body: h('div', { style: { display: 'grid', gap: '12px', minWidth: '340px' } }, h('div.field', {}, h('label', {}, 'Título'), title), h('div.field', {}, h('label', {}, 'Mostrar'), depth)), actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    this.editor.view.dispatch(this.editor.state.tr.setNodeMarkup(pos, undefined, { title: title.value.trim(), depth: Number(depth.value) }));
  }
  refreshNotes() {
    if (!this.editor || !this.notesEl) return;
    refreshTocs(this.editor);
    refreshBibliography(this.editor);
    renderNotesList(this.notesEl, collectNotes(this.editor.state.doc), (pos) => {
      this.editor.chain().focus().setNodeSelection(pos).run();
      this.editor.view.nodeDOM(pos)?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    });
  }
  refreshNotesSoon = debounce(() => this.refreshNotes(), 250);
  async insertFootnote() {
    const at = this.editor.state.selection.to;
    const text = await footnoteDialog('', { isNew: true });
    if (!text) return this.editor.commands.focus();
    this.editor.chain().focus().insertContentAt(at, { type: 'footnote', attrs: { text } }).setTextSelection(at + 1).run();
    this.refreshNotes();
  }
  async insertCitation() {
    const at = this.editor.state.selection.to;
    const r = await citationDialog(this.editor);
    if (!r || r === 'remove') return this.editor.commands.focus();
    this.editor.chain().focus().insertContentAt(at, { type: 'citation', attrs: r }).setTextSelection(at + 1).run();
    this.refreshNotes();
    let has = false;
    let cites = 0;
    this.editor.state.doc.descendants((n) => (n.type.name === 'bibliography' && (has = true), n.type.name === 'citation' && cites++, true));
    if (!has && cites === 1) toast('Citação inserida. Para listar as obras no fim, use Inserir › Referências bibliográficas.', 'info', 5000);
  }
  async editCitation(pos) {
    const node = this.editor.state.doc.nodeAt(pos);
    if (node?.type.name !== 'citation') return;
    const r = await citationDialog(this.editor, node.attrs);
    if (!r) return this.editor.commands.focus();
    const tr = this.editor.state.tr;
    if (r === 'remove') tr.delete(pos, pos + node.nodeSize);
    else tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...r });
    this.editor.view.dispatch(tr);
    this.editor.commands.focus();
    this.refreshNotes();
  }
  insertBibliography() {
    const { doc } = this.editor.state;
    let found = -1;
    doc.descendants((n, pos) => (n.type.name === 'bibliography' && found < 0 && (found = pos), found < 0));
    if (found >= 0) {
      this.editor.chain().focus().setNodeSelection(found).run();
      this.editor.view.nodeDOM(found)?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      return toast('O documento já tem a lista de referências.', 'info');
    }
    // at the end of the document, as ABNT asks, after a page break
    const end = doc.content.size;
    this.editor.chain().focus().insertContentAt(end, [{ type: 'pageBreak' }, { type: 'bibliography' }]).run();
    this.refreshNotes();
    let pos = -1;
    this.editor.state.doc.descendants((n, p) => (n.type.name === 'bibliography' && (pos = p), true));
    if (pos >= 0) this.editor.view.nodeDOM(pos)?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }
  async editFootnote(pos) {
    const node = this.editor.state.doc.nodeAt(pos);
    if (node?.type.name !== 'footnote') return;
    const text = await footnoteDialog(node.attrs.text);
    if (text === null) return this.editor.commands.focus();
    const tr = this.editor.state.tr;
    if (text === '') tr.delete(pos, pos + node.nodeSize);
    else tr.setNodeMarkup(pos, undefined, { ...node.attrs, text });
    this.editor.view.dispatch(tr);
    this.editor.commands.focus();
    this.refreshNotes();
  }
  markDirty() {
    if (!this.dirty) {
      this.dirty = true;
      this.onDirty?.(true);
    }
    this.renderStatusSoon();
    if (state.settings.autosave !== false && this.path && !this.needsConfirm()) this.autosave();
  }
  isDirty() {
    return this.dirty;
  }
  needsConfirm() {
    if (this.lossAccepted) return false;
    if (this.story) return this.format !== 'inks';
    if (this.format === 'md') return richFeatures(this.editor.getHTML()).length > 0;
    if (this.format === 'txt') return this.txtLoses();
    return false;
  }
  txtLoses() {
    let rich = false;
    this.editor.state.doc.descendants((n) => {
      if (rich) return false;
      if (!['doc', 'paragraph', 'text', 'hardBreak'].includes(n.type.name) || n.marks.length) rich = true;
      return !rich;
    });
    return rich;
  }

  renderStatusSoon = debounce(() => this.renderStatus(), 120);
  renderStatus() {
    if (this.destroyed || !this.editor || this.editor.isDestroyed || !this.editor.storage?.characterCount) return;
    const words = this.editor.storage.characterCount.words();
    const chars = this.editor.storage.characterCount.characters();
    const mins = Math.max(1, Math.round(words / 200));
    const saved = this.saving ? 'Salvando…' : this.dirty ? (this.path ? 'Alterações não salvas' : 'Ainda não salvo') : 'Salvo';
    this.status.replaceChildren(
      this.modeSeg,
      h('span.st-badge', { class: 'f-' + (this.format || 'new') }, FORMAT_LABEL[this.format]),
      h('span.st-path', { title: this.path || '' }, this.path || 'Documento novo, escolha onde salvar'),
      h('span.st-spacer'),
      h('button.st-btn', { title: 'Sumário do documento', class: this.root.classList.contains('outline-on') ? 'on' : '', onclick: () => this.toggleOutline() }, icon('ListTree'), 'Sumário'),
      ...(this.story ? this.story.statusBits() : [h('span', {}, `${words.toLocaleString('pt-BR')} palavras`), h('span', {}, `${chars.toLocaleString('pt-BR')} caracteres`)]),
      h('span', {}, `~${mins} min de leitura`),
      ...writingChips(),
      h('button.st-save', { class: this.dirty ? 'dirty' : 'ok', title: 'Salvar (Ctrl+S)', onclick: () => this.save() }, h('i'), saved, this.dirty ? h('span.st-save-btn', {}, icon('Save'), 'Salvar') : null),
    );
  }

  toggleOutline() {
    this.root.classList.toggle('outline-on');
    this.refreshOutline();
    this.refreshNotes();
    this.renderStatus();
  }
  refreshOutlineSoon = debounce(() => this.refreshOutline(), 400);
  refreshOutline() {
    if (this.destroyed || !this.editor || this.editor.isDestroyed || !this.root.classList.contains('outline-on')) return;
    const items = [];
    this.editor.state.doc.descendants((n, pos) => {
      if (n.type.name === 'heading') items.push({ level: n.attrs.level, text: n.textContent, pos });
      return n.type.name !== 'heading';
    });
    this.outline.replaceChildren(
      h('div.menu-label', {}, 'Sumário'),
      ...(items.length
        ? items.map((it) =>
            h('button.ol-item', {
              style: { paddingLeft: 8 + (it.level - 1) * 12 + 'px' },
              class: 'l' + it.level,
              onclick: () => {
                this.editor.chain().focus().setTextSelection(it.pos + 1).run();
                const dom = this.editor.view.nodeDOM(it.pos);
                dom?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
              },
            }, it.text || 'Sem título'),
          )
        : [h('small.ol-empty', {}, 'Use títulos (#) para criar o sumário.')]),
    );
  }

  onKey(e) {
    const k = e.key.toLowerCase();
    // writing an image caption: only save and print apply
    if (e.target.classList?.contains('img-cap') && !((e.ctrlKey || e.metaKey) && (k === 's' || k === 'p'))) return;
    if (!(e.ctrlKey || e.metaKey)) {
      if (e.key === 'F3' && e.shiftKey && this.mode === 'visual') (e.preventDefault(), e.stopPropagation(), this.changeCase());
      if (e.key === 'Escape' && this.findBar.classList.contains('on')) this.toggleFind(false);
      return;
    }
    const stop = () => (e.preventDefault(), e.stopPropagation());
    if (k === 's' && e.shiftKey) (stop(), this.saveAs());
    else if (k === 's') (stop(), this.save());
    else if (k === 'f' && !e.altKey) (stop(), this.toggleFind(true));
    else if (k === 'h') (stop(), this.toggleFind(true), setTimeout(() => this.replInput.focus(), 20));
    else if (k === 'k' && this.mode === 'visual') (stop(), this.editLink());
    else if (k === 'p') (stop(), this.print());
    else if (e.key === 'Enter' && this.mode === 'visual') (stop(), this.insertBreak('pageBreak'));
    else if (k === 'f' && e.altKey && this.mode === 'visual') (stop(), this.insertFootnote());
    else if (this.mode === 'visual' && !e.altKey && this.wordKey(e, k)) stop();
  }

  /** Word's formatting shortcuts; returns true when the key was handled. */
  wordKey(e, k) {
    const c = () => this.editor.chain().focus();
    const code = e.code;
    const cur = () => parseInt(this.editor.getAttributes('textStyle').fontSize, 10) || this.baseSize();
    if (e.shiftKey && (e.key === '>' || code === 'Period')) this.stepSize(1);
    else if (e.shiftKey && (e.key === '<' || code === 'Comma')) this.stepSize(-1);
    else if (!e.shiftKey && e.key === ']') this.setSize(cur() + 1);
    else if (!e.shiftKey && e.key === '[') this.setSize(Math.max(6, cur() - 1));
    else if (!e.shiftKey && k === 'e') c().setTextAlign('center').run();
    else if (!e.shiftKey && k === 'l') c().setTextAlign('left').run();
    else if (!e.shiftKey && k === 'r') c().setTextAlign('right').run();
    else if (!e.shiftKey && k === 'j') c().setTextAlign('justify').run();
    else if (e.key === ' ' || code === 'Space') c().unsetAllMarks().run();
    else if (e.shiftKey && (e.key === '+' || code === 'Equal')) c().toggleSuperscript().run();
    else if (!e.shiftKey && (e.key === '=' || code === 'Equal')) c().toggleSubscript().run();
    else if (e.shiftKey && k === 'c') this.copyFormat();
    else if (e.shiftKey && k === 'v') this.pasteFormat();
    else if (e.shiftKey && k === 'n') c().setParagraph().run();
    else if (e.shiftKey && k === 'l') c().toggleBulletList().run();
    else if (e.shiftKey && k === 'a') this.changeCase();
    else if (k === 'm' && !e.shiftKey) c().sinkListItem(this.editor.isActive('taskItem') ? 'taskItem' : 'listItem').run();
    else if (k === 'm' && e.shiftKey) c().liftListItem(this.editor.isActive('taskItem') ? 'taskItem' : 'listItem').run();
    else return false;
    return true;
  }

  /** Ctrl+Shift+C: remembers the marks and alignment at the cursor. */
  copyFormat() {
    const { state } = this.editor;
    const { $from, empty } = state.selection;
    const marks = empty ? state.storedMarks || $from.marks() : $from.marksAcross(state.selection.$to) || $from.marks();
    const para = $from.parent;
    this.formatClip = { marks: marks.map((m) => ({ type: m.type.name, attrs: { ...m.attrs } })), align: para.attrs?.textAlign ?? null };
    toast('Formatação copiada. Selecione um texto e use Ctrl+Shift+V.');
  }

  /** Ctrl+Shift+V: applies the remembered format to the selection. */
  pasteFormat() {
    const f = this.formatClip;
    if (!f) return toast('Copie uma formatação antes (Ctrl+Shift+C).');
    let ch = this.editor.chain().focus().unsetAllMarks();
    for (const m of f.marks) ch = ch.setMark(m.type, m.attrs);
    if (f.align) ch = ch.setTextAlign(f.align);
    ch.run();
  }

  /** Shift+F3 / Ctrl+Shift+A: cycles UPPER, lower and Title Case on the selection. */
  changeCase() {
    const { state, view } = this.editor;
    const { from, to, empty } = state.selection;
    if (empty) return;
    const text = state.doc.textBetween(from, to, '\n');
    const title = (t) => t.toLocaleLowerCase('pt-BR').replace(/(^|\s)(\p{L})/gu, (_, a, b) => a + b.toLocaleUpperCase('pt-BR'));
    const next = text === text.toLocaleUpperCase('pt-BR') ? text.toLocaleLowerCase('pt-BR') : text === text.toLocaleLowerCase('pt-BR') ? title(text) : text.toLocaleUpperCase('pt-BR');
    const tr = state.tr;
    // replace text node by node so marks stay where they were
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isText) return;
      const a = Math.max(from, pos);
      const b = Math.min(to, pos + node.nodeSize);
      const off = state.doc.textBetween(from, a, '\n').length;
      const piece = next.slice(off, off + (b - a));
      if (piece && piece !== node.text.slice(a - pos, b - pos)) tr.replaceWith(tr.mapping.map(a), tr.mapping.map(b), state.schema.text(piece, node.marks));
    });
    tr.setSelection(state.selection.map(tr.doc, tr.mapping));
    view.dispatch(tr);
  }

  shortcutsDialog() {
    const groups = [
      ['Texto', [['Ctrl+B / Ctrl+I / Ctrl+U', 'Negrito, itálico, sublinhado'], ['Ctrl+Shift+>', 'Aumentar o tamanho da fonte'], ['Ctrl+Shift+<', 'Diminuir o tamanho da fonte'], ['Ctrl+] / Ctrl+[', 'Fonte 1 ponto maior / menor'], ['Ctrl+=', 'Subscrito'], ['Ctrl+Shift++', 'Sobrescrito'], ['Ctrl+Shift+X', 'Tachado'], ['Ctrl+Shift+A ou Shift+F3', 'MAIÚSCULAS / minúsculas / Iniciais'], ['Ctrl+Espaço', 'Limpar formatação'], ['Ctrl+Shift+C / Ctrl+Shift+V', 'Copiar / colar formatação']]],
      ['Parágrafo', [['Ctrl+L / Ctrl+E / Ctrl+R / Ctrl+J', 'Alinhar à esquerda, centro, direita, justificar'], ['Ctrl+Alt+1, 2, 3', 'Título 1, 2, 3'], ['Ctrl+Shift+N', 'Texto normal'], ['Ctrl+Shift+L', 'Lista com marcadores'], ['Ctrl+M / Ctrl+Shift+M', 'Aumentar / diminuir recuo da lista']]],
      ['Documento', [['Ctrl+Enter', 'Quebra de página'], ['Ctrl+K', 'Inserir link'], ['Ctrl+F / Ctrl+H', 'Localizar / substituir'], ['Ctrl+Z / Ctrl+Y', 'Desfazer / refazer'], ['Ctrl+S / Ctrl+Shift+S', 'Salvar / salvar como'], ['Ctrl+P', 'Imprimir']]],
    ];
    const body = h('div.kbd-list', {}, groups.map(([t, rows]) => [h('div.kbd-group', {}, t), rows.map(([k, d]) => h('div.kbd-row', {}, h('span', {}, d), h('kbd', {}, k)))]));
    modal({ title: 'Atalhos de teclado', icon: 'Keyboard', body, actions: [{ label: 'Fechar', value: null, primary: true }] });
  }

  // ---------------- saving ----------------
  async prepareHtmlForMd(targetPath) {
    // move pasted (data:) images into an assets folder next to the document
    const replacements = [];
    this.editor.state.doc.descendants((n, pos) => {
      if (n.type.name === 'image' && n.attrs.src?.startsWith('data:')) replacements.push({ pos, src: n.attrs.src });
    });
    if (!replacements.length) return;
    const tr = this.editor.state.tr;
    for (const r of replacements) {
      const m = /^data:image\/([\w+]+);base64,(.*)$/.exec(r.src);
      if (!m) continue;
      const bytes = Uint8Array.from(atob(m[2]), (ch) => ch.charCodeAt(0));
      const ext = m[1].replace('jpeg', 'jpg').replace('svg+xml', 'svg');
      const abs = await window.shelf.file.saveAsset(targetPath, bytes, ext);
      const node = tr.doc.nodeAt(r.pos);
      if (node) tr.setNodeMarkup(r.pos, undefined, { ...node.attrs, src: fileUrl(abs) });
    }
    tr.setMeta('addToHistory', false);
    this.suppress = true;
    this.editor.view.dispatch(tr);
    this.suppress = false;
  }

  async inlineImages(html) {
    const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
    for (const img of doc.querySelectorAll('img')) {
      const src = img.getAttribute('src');
      if (src?.startsWith('shelf://')) {
        try {
          img.setAttribute('src', await urlToDataUrl(src));
        } catch { /* keep */ }
      }
    }
    return doc.body.innerHTML;
  }

  async save({ silent = false, auto = false } = {}) {
    if (this.mode === 'source') {
      const text = this.cm.state.doc.toString();
      const { front, body } = this.format === 'txt' ? { front: '', body: text } : splitFrontMatter(text);
      this.front = front;
      this.suppress = true;
      this.editor.commands.setContent(this.format === 'txt' ? txtToHtml(body) : mdToHtml(body, this.path), { emitUpdate: false });
      this.suppress = false;
      this.sourceOriginal = text;
    }
    if (!this.path) return auto ? false : this.saveAs();
    if (this.saving) return false;
    if (this.story && this.format !== 'inks') return auto ? false : this.saveAs('inks');
    if (this.format === 'doc') {
      if (auto) return false;
      const r = await confirm('Salvar como .docx', 'O formato .doc (Word 97-2003) não pode ser gravado. O documento será salvo como .docx, o formato atual do Word, na mesma pasta.', { ok: 'Salvar como .docx', cancel: 'Cancelar' });
      if (r !== 'ok') return false;
      return this.saveTo(pathUtil.join(pathUtil.dirname(this.path), pathUtil.stem(this.path) + '.docx'));
    }
    if (!auto && this.needsConfirm()) {
      const feats = this.format === 'md' ? richFeatures(this.editor.getHTML()).join(', ') : 'formatação (negrito, títulos, imagens, listas…)';
      const r = await confirm(
        this.format === 'md' ? 'O Markdown não guarda tudo' : 'Texto puro não guarda formatação',
        `Este documento usa ${feats}. Salvando como .${this.format}, isso se perde. Quer salvar como documento InkShelf (.inks), que mantém tudo?`,
        { ok: 'Salvar como .inks', extra: `Manter .${this.format}`, cancel: 'Cancelar' },
      );
      if (r === 'cancel') return false;
      if (r === 'ok') return this.saveAs('inks');
      this.lossAccepted = true;
    } else if (auto && this.needsConfirm()) return false;
    this.saving = true;
    this.renderStatus();
    try {
      await this.writeTo(this.path, this.format);
      this.dirty = false;
      this.onDirty?.(false);
      this.keepVersion(auto ? 'auto' : 'manual');
      if (!silent) toast('Documento salvo');
      return true;
    } catch (e) {
      toast('Erro ao salvar: ' + (e?.message || e), 'err', 4000);
      return false;
    } finally {
      this.saving = false;
      this.renderStatus();
    }
  }

  async saveTo(target) {
    this.saving = true;
    try {
      await this.writeTo(target, this.formatOf(target));
    } catch (e) {
      toast('Erro ao salvar: ' + (e?.message || e), 'err', 4000);
      return false;
    } finally {
      this.saving = false;
    }
    this.path = target;
    this.format = this.formatOf(target);
    this.untitled = null;
    this.dirty = false;
    this.onDirty?.(false);
    this.onTitle?.(this.title, this.path);
    window.shelf.library.upsert(target);
    this.keepVersion('manual');
    this.buildToolbar();
    this.renderStatus();
    toast('Documento salvo');
    return true;
  }

  // ---------------- version history ----------------
  keepVersion(kind) {
    if (this.path) window.shelf.versions.snapshot(this.path, kind).catch(() => {});
  }
  async historyDialog() {
    if (!this.path) return toast('Salve o documento para começar o histórico de versões.');
    const list = h('div.vh-list');
    const fmtDate = (t) => {
      const d = new Date(t);
      const today = new Date();
      const yest = new Date(Date.now() - 864e5);
      const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      if (d.toDateString() === today.toDateString()) return `Hoje, ${time}`;
      if (d.toDateString() === yest.toDateString()) return `Ontem, ${time}`;
      return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' }) + `, ${time}`;
    };
    const fileLabel = (t) => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(/[/:]/g, '-').replace(',', '');
    const kb = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
    const KIND = { manual: 'Salvo por você', auto: 'Salvamento automático', restore: 'Antes de restaurar', open: 'Ao abrir o arquivo' };
    let close;
    const draw = async () => {
      const items = await window.shelf.versions.list(this.path);
      list.replaceChildren();
      if (!items.length) return list.append(h('p.vh-empty', {}, 'Ainda não há versões. A cada salvamento uma cópia é guardada aqui (no automático, no máximo uma a cada 10 minutos).'));
      items.forEach((it, i) =>
        list.append(
          h(
            'div.vh-row',
            {},
            h('div.vh-dot', { class: it.kind }),
            h('div.vh-info', {}, h('b', {}, fmtDate(it.time)), h('small', {}, `${i === 0 ? 'Versão atual · ' : ''}${KIND[it.kind] || ''} · ${kb(it.size)}`)),
            h('button.btn.sm.ghost', { title: 'Abrir esta versão numa nova aba, sem mexer no documento', onclick: async () => {
              const p = await window.shelf.versions.openCopy(this.path, it.file, fileLabel(it.time));
              close?.();
              actions.openPath(p);
            } }, icon('ExternalLink'), 'Abrir cópia'),
            i === 0
              ? null
              : h('button.btn.sm', { onclick: async () => {
                  const ok = await confirm('Restaurar esta versão?', `O documento volta a ficar como estava em ${fmtDate(it.time).toLowerCase()}. A versão atual continua guardada no histórico.`, { ok: 'Restaurar' });
                  if (ok !== 'ok') return;
                  await window.shelf.versions.restore(this.path, it.file);
                  this.dirty = false;
                  this.onDirty?.(false);
                  await this.reloadQuiet();
                  toast('Versão restaurada');
                  close?.();
                } }, icon('History'), 'Restaurar'),
          ),
        ),
      );
    };
    await draw();
    const p = modal({ title: 'Histórico de versões', icon: 'History', body: h('div.vh', {}, h('p.vh-note', {}, 'Cópias guardadas a cada salvamento (até 60 por documento). Restaurar não apaga nada: a versão atual também fica no histórico.'), list), actions: [{ label: 'Fechar', value: null, primary: true }] });
    close = () => document.querySelector('.modal-back:last-of-type .modal-head .icon-btn')?.click();
    await p;
  }
  /** Opens the file again without asking (after a restore). */
  async reloadQuiet() {
    this.dirty = false;
    this.onDirty?.(false);
    await actions.reopenPath(this.path);
  }

  async writeTo(path, format) {
    if (format === 'docx') await this.writeDocx(this.editor.getHTML(), path);
    else if (format === 'md') {
      await this.prepareHtmlForMd(path);
      await window.shelf.file.writeText(path, this.front + htmlToMd(this.editor.getHTML(), path));
    } else if (format === 'txt') {
      await window.shelf.file.writeText(path, this.editor.getText({ blockSeparator: '\n' }));
    } else {
      const packed = this.story ? await this.story.serialize() : null;
      const html = packed ? packed.html : await this.inlineImages(this.editor.getHTML());
      const firstH = !packed && this.editor.state.doc.firstChild?.type.name === 'heading' ? this.editor.state.doc.firstChild.textContent : null;
      await window.shelf.file.writeInks(path, {
        format: 'inkshelf',
        version: 1,
        title: firstH || pathUtil.stem(path),
        author: this.meta?.author || null,
        html,
        ...(packed ? { story: packed.story } : {}),
        settings: this.docSettings,
        created: this.meta?.created || Date.now(),
        modified: Date.now(),
      });
    }
  }

  async saveAs(forceFormat) {
    const rich = richFeatures(this.editor.getHTML()).length > 0;
    let fmt = this.story ? 'inks' : forceFormat || (!this.path && (rich || this.preferInks) ? 'inks' : this.format || 'md');
    if (fmt === 'doc') fmt = 'docx';
    const filters = {
      md: { name: 'Markdown', extensions: ['md'] },
      inks: { name: 'Documento InkShelf (mantém cores, fontes e imagens)', extensions: ['inks'] },
      docx: { name: 'Documento do Word', extensions: ['docx'] },
      txt: { name: 'Texto puro', extensions: ['txt'] },
    };
    const order = this.story ? ['inks'] : [fmt, ...['md', 'inks', 'docx', 'txt'].filter((f) => f !== fmt)];
    const base = this.path ? pathUtil.join(pathUtil.dirname(this.path), pathUtil.stem(this.path) + '.' + fmt) : this.suggestName() + '.' + fmt;
    let out = await window.shelf.dialog.save({ defaultPath: base, filters: order.map((f) => filters[f]) });
    if (!out) return false;
    // a book keeps chapters, cards and notes: only .inks can hold it (export covers the rest)
    if (this.story && this.formatOf(out) !== 'inks') out = pathUtil.join(pathUtil.dirname(out), pathUtil.stem(out) + '.inks');
    if (this.formatOf(out) === 'doc') return this.saveAs('docx');
    const newFormat = this.formatOf(out);
    const oldPath = this.path;
    // re-resolve relative images when moving a markdown doc
    this.path = out;
    this.format = newFormat;
    this.lossAccepted = false;
    let target = out;
    if (newFormat !== 'inks' && newFormat !== 'docx' && this.needsConfirm()) {
      const feats = newFormat === 'md' ? richFeatures(this.editor.getHTML()).join(', ') : 'formatação (negrito, títulos, imagens, listas…)';
      const r = await confirm('Parte da formatação vai se perder', `Este documento usa ${feats}, que o formato .${newFormat} não guarda. Quer salvar como documento InkShelf (.inks), que mantém tudo?`, { ok: 'Salvar como .inks', extra: `Manter .${newFormat}`, cancel: 'Cancelar' });
      if (r === 'cancel') {
        this.path = oldPath;
        this.format = oldPath ? this.formatOf(oldPath) : null;
        return false;
      }
      if (r === 'ok') {
        target = pathUtil.join(pathUtil.dirname(out), pathUtil.stem(out) + '.inks');
        this.path = target;
        this.format = 'inks';
      } else this.lossAccepted = true;
    }
    this.saving = true;
    try {
      await this.writeTo(target, this.format);
    } catch (e) {
      toast('Erro ao salvar: ' + (e?.message || e), 'err', 4000);
      return false;
    } finally {
      this.saving = false;
    }
    this.untitled = null;
    this.dirty = false;
    this.onDirty?.(false);
    this.onTitle?.(this.title, this.path);
    this.buildToolbar();
    this.applyAppearance();
    this.renderStatus();
    toast('Documento salvo');
    return true;
  }

  suggestName() {
    const first = this.editor.state.doc.firstChild?.textContent?.trim();
    return (first || this.title).replace(/[\\/:*?"<>|]+/g, '').slice(0, 60) || 'Documento';
  }

  async reload() {
    if (this.dirty) {
      const r = await confirm('Recarregar do disco?', 'As alterações não salvas serão perdidas.', { ok: 'Recarregar', danger: true });
      if (r !== 'ok') return;
    }
    const html = await this.readHtml();
    this.suppress = true;
    this.editor.commands.setContent(html, { emitUpdate: false });
    this.suppress = false;
    this.dirty = false;
    this.onDirty?.(false);
    this.renderStatus();
    this.refreshOutline();
    this.refreshNotes();
  }

  // ---------------- export ----------------
  fontFaceCss(html) {
    const used = new Set([this.baseFont().toLowerCase()]);
    for (const m of html.matchAll(/font-family:\s*((?:&quot;[^&]*&quot;|'[^']*'|[^;"])+)/g)) used.add(m[1].split(',')[0].replace(/&quot;|["']/g, '').trim().toLowerCase());
    let css = '';
    for (const sheet of document.styleSheets) {
      let rules;
      try {
        rules = sheet.cssRules;
      } catch {
        continue;
      }
      for (const rule of rules) {
        if (rule.constructor.name !== 'CSSFontFaceRule') continue;
        const fam = rule.style.getPropertyValue('font-family').replace(/["']/g, '').trim().toLowerCase();
        if (!used.has(fam)) continue;
        const base = sheet.href || location.href;
        css += rule.cssText.replace(/url\(["']?([^"')]+)["']?\)/g, (_m, u) => `url("${new URL(u, base).href}")`) + '\n';
      }
    }
    return css;
  }

  /** geo: paper, margins and scale chosen in the print window (see lib/print-dialog.js). */
  standaloneHtml(html, { withFonts = false, geo = null } = {}) {
    const font = this.baseFont();
    const fonts = withFonts ? this.fontFaceCss(html) : '';
    const layout = withFonts ? this.page() : null;
    const live = !this.story && !this.exportOverride && this.mode !== 'source';
    html = endnotesHtml(tocToHtml(html, this.headingPages()));
    // printed charts are drawn in their final state (no motion)
    if (withFonts) html = html.replace(/src="(data:image\/svg\+xml[^"]*)"/g, (m, src) => `src="${staticSvgSrc(src.replace(/&amp;/g, '&'))}"`);
    let paged = '';
    if (withFonts) {
      const pm = this.editor.view.dom;
      const top = pm.getBoundingClientRect().top;
      const secTops = !layout && live && pm.clientWidth ? [0, ...[...pm.querySelectorAll(':scope > .pg-break')].map((b) => (b.nextElementSibling || b).getBoundingClientRect().top - top)] : null;
      html = htmlForPrint(html, layout, secTops);
      const page = { ...(layout || { size: 'a4', orient: 'portrait', margins: [20, 20, 20, 20], cols: 1, num: 'none' }), ...(geo ? { paper: geo.paper, orient: geo.orient, margins: geo.margins } : {}) };
      if (geo?.header) {
        if (!page.header?.text?.trim()) page.header = { text: this.title, align: 'center' };
        if (!page.footer?.text?.trim()) page.footer = { text: new Date().toLocaleDateString('pt-BR'), align: 'left' };
        if (!page.num || page.num === 'none') Object.assign(page, { num: 'footer-right', numFormat: 'n-of' });
      }
      const m = pageMetrics(page);
      let zoom = (geo?.scale || 100) / 100;
      let width = '';
      // images placed by hand only stay in place if the text breaks where it does on screen:
      // keep the editor's text width and shrink the whole when the paper is narrower
      if (/data-layout="free"/.test(html)) {
        const w = layout ? pageMetrics(layout).contentW : (live && pm.clientWidth) || this.baseWidth() - 152;
        if (Math.abs(w - m.contentW) > 1) {
          zoom *= Math.min(1, m.contentW / w);
          width = `width:${w}px;`;
        }
      }
      // the printed text follows the editor's spacing, so everything falls in the same places
      paged = `${pageCss(page, `${cssFamily(font)},Georgia,serif`)}
      .doc{line-height:1.75;${width}zoom:${zoom}}.doc p{margin:0 0 .85em}.doc h1,.doc h2,.doc h3,.doc h4{line-height:1.22;margin:1.5em 0 .55em}
      .doc h1{font-size:2.15em;letter-spacing:-.01em}.doc h4{font-size:1.1em;text-transform:uppercase;letter-spacing:.05em}
      .doc blockquote{margin:1.2em 0;padding:.6em 1.3em;border-left-width:5px}.doc blockquote p:last-child{margin-bottom:0}.doc pre{margin:1.2em 0;padding:16px 20px;font-size:.82em;line-height:1.6}.doc pre code{font-size:1em}
      .doc hr{height:20px;margin:1.6em 0;border:0;background:linear-gradient(#d7c8b6,#d7c8b6) center/100% 2px no-repeat}.doc :not(pre)>code{font-size:.86em}
      .doc ul,.doc ol{padding-left:1.5em;margin:0 0 .9em}.doc li>p{margin:.15em 0}.doc ul[data-type=taskList]{padding-left:.2em}.doc ul[data-type=taskList] li{gap:10px}
      .doc table{margin:1.2em 0;table-layout:fixed;font-size:.92em}.doc td,.doc th{border-width:1.5px;padding:7px 11px}.doc td p,.doc th p{margin:0}
      .doc-sec>:first-child{margin-top:0}
      .doc-sec>img{display:block;margin:.8em 0}.doc-sec>img[data-layout=center]{margin:.8em auto}.doc img{border-radius:12px}.doc img[data-graphic]{border-radius:0}
      .doc-sec>[data-layout=free]{margin:0}.doc-sec:last-child>p:empty:last-child:not(:first-child){display:none}`;
    }
    return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(this.title)}</title><style>${fonts}
      body{margin:0;background:#fff;color:#2f2622}${ENDNOTES_CSS}${TOC_CSS}${BIB_CSS}${FIGURE_CSS}
      .doc{position:relative;max-width:${withFonts ? 'none' : this.baseWidth() + 'px'};margin:0 auto;padding:${withFonts ? '0' : '48px 24px'};font-family:${cssFamily(font)},Georgia,serif;font-size:${this.baseSize()}px;line-height:1.7}
      h1,h2,h3,h4{line-height:1.25;margin:1.4em 0 .5em}h1{font-size:2.1em}h2{font-size:1.6em}h3{font-size:1.3em}
      p{margin:0 0 .8em}img{max-width:100%;height:auto;border-radius:6px}
      blockquote{margin:1em 0;padding:.4em 1.2em;border-left:4px solid #e8505b;background:#fbf4ea;border-radius:0 10px 10px 0}
      pre{background:#2f2622;color:#f3e9da;padding:14px 18px;border-radius:10px;overflow:auto;font-size:.85em}
      code{font-family:'JetBrains Mono',Consolas,monospace;font-size:.9em}:not(pre)>code{background:#f1e9de;padding:.1em .35em;border-radius:5px}
      table{border-collapse:collapse;width:100%;margin:1em 0}td,th{border:1px solid #d7c8b6;padding:6px 10px;vertical-align:top}th{background:#f1e9de;text-align:left}
      td p,th p{margin:0}.doc::after{content:'';display:block;clear:both}hr{border:0;border-top:2px dashed #d7c8b6;margin:2em 0}
      ul[data-type=taskList]{list-style:none;padding-left:4px}ul[data-type=taskList] li{display:flex;gap:8px}ul[data-type=taskList] li>label{flex:none}
      p:empty::before,h1:empty::before,h2:empty::before,h3:empty::before,h4:empty::before{content:'\\200b'}
      mark{border-radius:3px;padding:0 2px}a{color:#c4452f}
      .hljs-keyword,.hljs-built_in{color:#f29bb6}.hljs-string{color:#8fd18f}.hljs-number,.hljs-literal{color:#f7d84a}.hljs-comment{color:#a08f80;font-style:italic}.hljs-title,.hljs-function{color:#8cc1f0}
      ${paged}
    </style></head><body><article class="doc">${html}</article></body></html>`;
  }

  /** Paper for PDF and print: the page layout's, or the default A4 portrait. */
  printOptions() {
    return { landscape: this.page()?.orient === 'landscape' };
  }

  /** Opens the print window, with a preview of the real pages. */
  async print() {
    if (this.mode === 'source') this.setMode('visual');
    if (this.printing) return;
    this.printing = true;
    try {
      const { openPrintDialog } = await import('../lib/print-dialog.js');
      const html = this.exportHtml();
      await openPrintDialog({ title: this.title, base: this.page() || {}, build: (geo) => this.standaloneHtml(html, { withFonts: true, geo }) });
    } catch (e) {
      console.error(e);
      toast('Não foi possível imprimir: ' + (e?.message || e), 'err', 5000);
    } finally {
      this.printing = false;
      if (this.mode === 'visual') this.editor?.commands.focus();
    }
  }

  async exportEpub() {
    if (this.mode === 'source') this.setMode('visual');
    const { exportEpub } = await import('./epub-export.js');
    await exportEpub(this);
  }

  async exportAs(kind) {
    if (this.mode === 'source') this.setMode('visual');
    const ext = { pdf: 'pdf', docx: 'docx', html: 'html', md: 'md', txt: 'txt' }[kind];
    const names = { pdf: 'PDF', docx: 'Documento do Word', html: 'Página web', md: 'Markdown', txt: 'Texto' };
    const stem = this.exportOverride?.name ? this.exportOverride.name.replace(/[\\/:*?"<>|]+/g, '-') : null;
    const base = this.path ? pathUtil.join(pathUtil.dirname(this.path), (stem || pathUtil.stem(this.path)) + '.' + ext) : (stem || this.suggestName()) + '.' + ext;
    const out = await window.shelf.dialog.save({ defaultPath: base, filters: [{ name: names[kind], extensions: [ext] }] });
    if (!out) return;
    try {
      const html = this.exportHtml();
      if (kind === 'md') await window.shelf.file.writeText(out, htmlToMd(html, out));
      else if (kind === 'txt') await window.shelf.file.writeText(out, this.exportText());
      else if (kind === 'html') await window.shelf.file.writeText(out, this.standaloneHtml(await this.inlineImages(html)));
      else if (kind === 'pdf') {
        toast('Gerando PDF…', 'info', 1500);
        await window.shelf.exporter.pdf(this.standaloneHtml(html, { withFonts: true }), out, this.printOptions());
      } else if (kind === 'docx') await this.writeDocx(html, out);
      toast(`Exportado: ${pathUtil.basename(out)}`);
      if (kind === 'pdf' || kind === 'md' || kind === 'txt') window.shelf.library.upsert(out);
    } catch (e) {
      console.error(e);
      toast('Falha ao exportar: ' + (e?.message || e), 'err', 5000);
    }
  }

  /** Word file with images inlined, shapes and charts as PNG, and the page layout. */
  async writeDocx(html, out) {
    const inl = await this.inlineImages(html);
    const page = this.page();
    const { html: withNotes, notes } = docxFootnotes(await this.docxHtml(inl));
    const pages = this.headingPages();
    const heads = [...new DOMParser().parseFromString(`<body>${withNotes}</body>`, 'text/html').body.querySelectorAll('h1,h2,h3,h4')].map((hd, i) => ({ level: Number(hd.nodeName[1]), text: hd.textContent.trim(), page: pages?.[i] ?? '' }));
    const { html: body, toc } = docxToc(withNotes, heads);
    await window.shelf.exporter.docx(body, out, this.title, page ? docxOptions(page, esc) : null, { footnotes: notes, toc });
  }

  async docxHtml(html) {
    const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
    // Word needs bitmaps: draw shapes and charts (SVG) as PNG at their shown size
    for (const img of doc.querySelectorAll('img[src^="data:image/svg"]')) {
      try {
        const w = parseInt(img.getAttribute('width'), 10) || null;
        const png = await svgToPng(img.getAttribute('src'), w);
        img.setAttribute('src', png.src);
        img.setAttribute('width', png.w);
        img.setAttribute('height', png.h);
      } catch { /* keep the SVG */ }
    }
    for (const img of doc.querySelectorAll('img[data-look]')) {
      try {
        const r = await bakeLook(img.getAttribute('src'), img.getAttribute('data-look'), parseInt(img.getAttribute('width'), 10) || null);
        img.setAttribute('src', r.src);
        img.setAttribute('width', r.w);
        img.removeAttribute('height');
      } catch { /* goes without it */ }
      img.removeAttribute('data-look');
      img.removeAttribute('style');
    }
    doc.querySelectorAll('img').forEach((img) => img.removeAttribute('data-graphic'));
    // a captioned image becomes two paragraphs that stay together
    for (const fig of doc.querySelectorAll('figure.img-fig')) {
      const align = { center: 'center', right: 'right' }[fig.getAttribute('data-layout')] || 'left';
      const para = (kids, extra = '') => {
        const p = doc.createElement('p');
        p.setAttribute('style', `text-align:${align}${extra}`);
        p.append(...kids);
        return p;
      };
      fig.replaceWith(para([fig.querySelector('img')]), para([...fig.querySelector('figcaption').childNodes], ';font-size:10pt'));
    }
    doc.querySelectorAll('.col-break').forEach((d) => d.remove());
    // the Word converter's own page-break marker
    doc.querySelectorAll('.pg-break').forEach((d) => d.replaceWith(Object.assign(doc.createElement('div'), { className: 'page-break' })));
    doc.querySelectorAll('li[data-type="taskItem"]').forEach((li) => {
      const checked = li.getAttribute('data-checked') === 'true';
      li.querySelector('label')?.remove();
      li.insertAdjacentText('afterbegin', checked ? '☑ ' : '☐ ');
    });
    doc.querySelectorAll('colgroup').forEach((c) => c.remove());
    doc.querySelectorAll('pre').forEach((p) => (p.style.fontFamily = 'Consolas, monospace'));
    return `<!doctype html><html><head><meta charset="utf-8"></head><body style="font-family:${cssFamily(this.baseFont())};font-size:${Math.round(this.baseSize() * 0.75)}pt">${doc.body.innerHTML}</body></html>`;
  }

  // ---------------- lifecycle ----------------
  onActivate() {
    setTimeout(() => (this.mode === 'visual' ? this.editor?.commands.focus() : null), 30);
  }
  destroy() {
    this.writing?.destroy();
    this.offWords?.();
    this.destroyed = true;
    this.story?.destroy();
    this.pageView?.destroy();
    this.autosave.cancel();
    this.renderStatusSoon.cancel?.();
    this.refreshOutlineSoon.cancel?.();
    this.unsub?.();
    this.cm?.destroy();
    this.editor?.destroy();
  }
}

export { EMBEDDED };
