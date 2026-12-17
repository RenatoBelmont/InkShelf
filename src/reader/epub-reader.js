import { feat } from '../lib/features.js';
import ePub from 'epubjs';
import { h, icon, debounce, toast, showMenu, esc } from '../ui/ui.js';
import { state, setSetting } from '../lib/state.js';
import { ReaderBase } from './reader-base.js';
import { domSentences } from './tts.js';
import { ensureReadingFonts, READ_FONTS } from './aids.js';

const THEMES = {
  paper: { color: '#1f1a17', bg: '#fcf3e1' },
  sepia: { color: '#4a3524', bg: '#f1dfbf' },
  night: { color: '#e9dfcf', bg: '#221c18' },
};
const FONTS = [
  ['', 'Original do livro'],
  ['Georgia, serif', 'Georgia'],
  ["'Palatino Linotype', Palatino, serif", 'Palatino'],
  ["'Book Antiqua', 'Times New Roman', serif", 'Clássica'],
  ["'Segoe UI', system-ui, sans-serif", 'Segoe UI'],
  ['Verdana, sans-serif', 'Verdana'],
  ["Consolas, 'Courier New', monospace", 'Mono'],
  ["'OpenDyslexic', sans-serif", 'OpenDyslexic (dislexia)'],
  ["'Atkinson Hyperlegible', sans-serif", 'Atkinson Hyperlegible'],
  ["'Lexend', sans-serif", 'Lexend'],
];
const ZOOMS = [0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.35, 1.5, 1.75, 2];

export class EpubReader extends ReaderBase {
  constructor(root, opts) {
    super(root, opts);
    this.zoomIdx = ZOOMS.indexOf(state.settings.epubZoom || 1);
    if (this.zoomIdx < 0) this.zoomIdx = 3;
    this.font = state.settings.epubFont || '';
    this.lineHeight = state.settings.epubLineHeight || 1.6;
  }

  modes() {
    return [
      { id: 'spread', label: 'Página dupla', icon: 'BookOpen' },
      { id: 'flip', label: 'Livro 3D', icon: 'BookOpenText', disabled: 'O livro 3D está disponível para PDFs. EPUBs usam a página dupla.' },
      { id: 'scroll', label: 'Rolagem', icon: 'ScrollText' },
    ];
  }

  extraTools() {
    return [
      h('button.r-tool', { title: 'Fonte e espaçamento', onclick: (e) => this.typeMenu(e.currentTarget) }, icon('Type')),
      feat('audiobook') ? h('button.r-tool', { title: 'Gerar audiobook (MP3)', onclick: () => this.item && import('./audiobook.js').then((m) => m.openAudiobook(this.item)) }, icon('Headphones')) : null,
    ];
  }

  async load() {
    this.buildChrome();
    this.stage.append(h('div.r-loading', {}, h('div.spinner'), 'Abrindo livro…'));
    await this.loadAnnotations();
    try {
      const data = await window.shelf.file.read(this.path);
      this.book = ePub(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
      await this.book.ready;
    } catch (e) {
      this.stage.replaceChildren(h('div.r-empty', {}, icon('FileWarning'), 'Não foi possível abrir este EPUB.', h('small', {}, String(e?.message || e))));
      return;
    }
    this.toc = this.book.navigation?.toc || [];
    this.cfi = this.item?.position || this.ann.position || undefined;
    this.applyMode();
    this.ro = new ResizeObserver(debounce(() => this.rendition?.resize(), 200));
    this.ro.observe(this.stage);
    if (this.item) window.shelf.library.update(this.item.id, { lastOpened: Date.now() });
    this.prepareLocations();
  }

  async prepareLocations() {
    try {
      if (this.ann.locations) this.book.locations.load(this.ann.locations);
      else {
        await this.book.locations.generate(1400);
        this.ann.locations = this.book.locations.save();
        this.saveAnn();
      }
      this.locationsReady = true;
      if (this.lastLoc) this.onRelocated(this.lastLoc);
    } catch (e) {
      console.warn('locations', e);
    }
  }

  applyMode() {
    const cfi = this.lastLoc?.start?.cfi || this.cfi;
    this.rendition?.destroy();
    this.stage.replaceChildren();
    this.stage.dataset.mode = this.mode;
    this.host = h('div.epub-host');
    this.frame = h('div.epub-book', { class: this.mode }, this.host);
    this.stage.append(this.frame);
    const scroll = this.mode === 'scroll';
    this.rendition = this.book.renderTo(this.host, {
      width: '100%',
      height: '100%',
      flow: scroll ? 'scrolled' : 'paginated',
      manager: scroll ? 'continuous' : 'default',
      spread: scroll ? 'none' : 'auto',
      minSpreadWidth: 560,
      allowScriptedContent: false,
      gap: 80,
    });
    this.registerThemes();
    this.rendition.on('relocated', (loc) => this.onRelocated(loc));
    this.rendition.on('selected', (cfiRange, contents) => this.onSelected(cfiRange, contents));
    this.rendition.on('keyup', (e) => this.onKey(e));
    this.rendition.hooks.content.register((contents) => {
      const doc = contents.document;
      ensureReadingFonts(doc);
      doc.addEventListener('mousemove', (e) => this.ruler?.fromFrame(e, contents.window.frameElement), { passive: true });
      const st = doc.createElement('style');
      st.textContent = 'html.hand, html.hand * { user-select: none !important; -webkit-user-select: none !important; -webkit-user-drag: none !important; cursor: grab; } html.hand.grabbing * { cursor: grabbing; }';
      doc.head.append(st);
      doc.documentElement.classList.toggle('hand', this.tool === 'hand');
      doc.addEventListener(
        'wheel',
        (e) => {
          if (e.ctrlKey) {
            e.preventDefault();
            this.zoom(e.deltaY < 0 ? 1 : -1);
            return;
          }
          if (this.mode === 'scroll') return;
          e.preventDefault();
          this.wheelTurn(e.deltaY || e.deltaX);
        },
        { passive: false },
      );
      doc.addEventListener('dragstart', (e) => this.tool === 'hand' && e.preventDefault());
      let down = null;
      doc.addEventListener('mousedown', (e) => {
        if (e.button === 0 && this.tool === 'hand' && this.mode !== 'scroll') {
          down = e.screenX;
          doc.documentElement.classList.add('grabbing');
        }
      });
      doc.addEventListener('mouseup', (e) => {
        doc.documentElement.classList.remove('grabbing');
        if (down == null) return;
        const dx = e.screenX - down;
        down = null;
        if (dx < -50) this.next();
        else if (dx > 50) this.prev();
      });
    });
    this.rendition.display(cfi || undefined).catch(() => this.rendition.display());
    this.renderHighlights();
  }

  totalPages() {
    return this.locationsReady ? this.book.locations.length() : 0;
  }
  goToPage(n) {
    if (!this.locationsReady) return;
    const cfi = this.book.locations.cfiFromLocation(Math.max(0, n - 1));
    if (cfi) this.rendition.display(cfi);
  }
  onToolChange(t) {
    for (const c of this.rendition?.getContents?.() || []) c.document.documentElement.classList.toggle('hand', t === 'hand');
  }

  registerThemes() {
    for (const [id, t] of Object.entries(THEMES)) {
      this.rendition.themes.register(id, {
        'html, body': { color: `${t.color} !important`, background: 'transparent !important' },
        'p, li, span, div, h1, h2, h3, h4, h5, h6, blockquote': { color: `${t.color} !important` },
        a: { color: id === 'night' ? '#f7c76a !important' : '#c4452f !important' },
        '::selection': { background: 'rgba(242,118,58,.35)' },
        img: { 'max-width': '100% !important' },
      });
    }
    this.applyTypography();
  }

  applyTypography() {
    if (!this.rendition) return;
    this.rendition.themes.select(this.root.dataset.rtheme || 'paper');
    this.rendition.themes.fontSize(Math.round(ZOOMS[this.zoomIdx] * 100) + '%');
    if (this.font) this.rendition.themes.override('font-family', this.font, true);
    else this.rendition.themes.override('font-family', '');
    this.rendition.themes.override('line-height', String(this.lineHeight), true);
    const spaced = !!state.settings.readSpacing;
    this.rendition.themes.override('letter-spacing', spaced ? '0.05em' : '', spaced);
    this.rendition.themes.override('word-spacing', spaced ? '0.16em' : '', spaced);
    this.updateZoomLabel();
  }

  onThemeChange() {
    this.applyTypography();
  }

  updateZoomLabel() {
    this.zoomLabel.textContent = Math.round(ZOOMS[this.zoomIdx] * 100) + '%';
  }

  zoom(dir) {
    this.zoomIdx = Math.min(ZOOMS.length - 1, Math.max(0, this.zoomIdx + dir));
    setSetting({ epubZoom: ZOOMS[this.zoomIdx] });
    this.applyTypography();
  }

  /** Reading aids menu: which reading font is on, and switching to one. */
  readFont() {
    return READ_FONTS.find(([fam]) => this.font.includes(`'${fam}'`))?.[0] || '';
  }

  setReadFont(fam) {
    this.font = fam ? `'${fam}', sans-serif` : '';
    setSetting({ epubFont: this.font });
    this.applyTypography();
  }

  applyReadSpacing() {
    this.applyTypography();
  }

  typeMenu(anchor) {
    ensureReadingFonts();
    showMenu(
      anchor,
      [
        { header: 'Fonte' },
        ...FONTS.map(([f, label]) => ({
          label,
          labelStyle: { fontFamily: f || 'inherit' },
          icon: this.font === f ? 'Check' : 'Dot',
          onClick: () => {
            this.font = f;
            setSetting({ epubFont: f });
            this.applyTypography();
          },
        })),
        { sep: true },
        { header: 'Entrelinha' },
        ...[1.3, 1.6, 1.9, 2.2].map((lh) => ({
          label: { 1.3: 'Compacta', 1.6: 'Normal', 1.9: 'Arejada', 2.2: 'Bem aberta' }[lh],
          icon: this.lineHeight === lh ? 'Check' : 'Dot',
          onClick: () => {
            this.lineHeight = lh;
            setSetting({ epubLineHeight: lh });
            this.applyTypography();
          },
        })),
      ],
      { align: 'end' },
    );
  }

  chapterOf(href) {
    const clean = (s) => (s || '').split('#')[0].replace(/^.*\//, '');
    const target = clean(href);
    let found = null;
    const walk = (items) => {
      for (const it of items) {
        if (clean(it.href) === target) found = it;
        if (it.subitems?.length) walk(it.subitems);
      }
    };
    walk(this.toc);
    return found?.label?.trim() || '';
  }

  onRelocated(loc) {
    this.lastLoc = loc;
    this.frame?.classList.toggle('single', this.rendition?.manager?.layout?.divisor === 1);
    const start = loc.start;
    const chapter = this.chapterOf(start.href);
    this.chapter = chapter;
    this.curSection = start.index;
    let frac = 0;
    if (this.locationsReady) frac = this.book.locations.percentageFromCfi(start.cfi) || 0;
    else frac = start.percentage || 0;
    if (loc.atEnd) frac = 1;
    const pg = start.displayed ? `${start.displayed.page}/${start.displayed.total}` : '';
    const label = [chapter, pg && `pág. ${pg}`].filter(Boolean).join(' · ') || '—';
    const big = this.locationsReady ? String((this.book.locations.locationFromCfi(start.cfi) || 0) + 1) : String(start.displayed?.page || '·');
    this.updateProgress(frac, label, this.locationsReady || loc.atEnd ? Math.round(frac * 100) + '%' : '…', big);
    this.slider.disabled = !this.locationsReady;
    this.ann.position = start.cfi;
    if (this.locationsReady) {
      // a "page" is one of the book's locations (about 1400 characters)
      const a = this.book.locations.locationFromCfi(start.cfi);
      const b = this.book.locations.locationFromCfi(loc.end?.cfi || start.cfi);
      const list = [];
      for (let i = a; i <= Math.max(a, b) && i - a < 12; i++) list.push(i);
      this.tracker?.pages(list);
    }
    this.saveProgress({ progress: frac, position: start.cfi, lastOpened: Date.now() });
  }

  async next() {
    if (!this.rendition) return;
    this.turnAnim(1);
    await this.rendition.next();
  }
  async prev() {
    if (!this.rendition) return;
    this.turnAnim(-1);
    await this.rendition.prev();
  }
  turnAnim(dir) {
    if (this.mode === 'scroll') return;
    this.frame.classList.remove('turn-next', 'turn-prev');
    void this.frame.offsetWidth;
    this.frame.classList.add(dir > 0 ? 'turn-next' : 'turn-prev');
  }
  goToFraction(f) {
    if (!this.locationsReady) {
      if (f === 0) this.rendition.display(0);
      return;
    }
    const cfi = this.book.locations.cfiFromPercentage(f);
    this.rendition.display(cfi);
  }
  onSlider(f, commit) {
    this.pctLabel.textContent = Math.round(f * 100) + '%';
    if (commit) this.goToFraction(f);
  }

  // ---------- highlights ----------
  onSelected(cfiRange, contents) {
    if (this.tool === 'hand') return;
    const range = contents.range(cfiRange);
    const text = range.toString().replace(/\s+/g, ' ').trim();
    if (!text) return;
    const frame = contents.document.defaultView.frameElement.getBoundingClientRect();
    const r = range.getBoundingClientRect();
    const box = { left: frame.left + r.left, width: r.width, bottom: frame.top + r.bottom, top: frame.top + r.top };
    const make = (color) => {
      if (color) this.hlColor = color;
      const hl = this.addHighlight({ cfi: cfiRange, text, label: this.chapter || 'Trecho', color: this.hlColor });
      contents.window.getSelection().removeAllRanges();
      return hl;
    };
    if (this.tool === 'highlight') {
      make();
      return;
    }
    this.selectionPopover(box, {
      onColor: (c) => make(c),
      onNote: () => this.editNote(make()),
      onCopy: () => navigator.clipboard.writeText(text).then(() => toast('Texto copiado')),
      text,
    });
  }

  renderHighlights(removed) {
    if (!this.rendition) return;
    const shown = (this.shown ||= new Map());
    if (removed && shown.has(removed.id)) {
      this.rendition.annotations.remove(removed.cfi, 'highlight');
      shown.delete(removed.id);
    }
    for (const hl of this.ann.highlights) {
      const prev = shown.get(hl.id);
      if (prev && prev.color === hl.color && prev.rendition === this.rendition) continue;
      if (prev) this.rendition.annotations.remove(hl.cfi, 'highlight');
      this.rendition.annotations.highlight(
        hl.cfi,
        { id: hl.id },
        (e) => {
          this.selectionPopover(
            { left: e.clientX - 10, width: 20, bottom: e.clientY + 6 },
            { existing: hl, text: hl.text, onColor: (c) => this.recolor(hl, c), onNote: () => this.editNote(hl), onCopy: () => navigator.clipboard.writeText(hl.text) },
          );
        },
        'epub-hl',
        { fill: hl.color, 'fill-opacity': '0.42', 'mix-blend-mode': 'multiply' },
      );
      shown.set(hl.id, { color: hl.color, rendition: this.rendition });
    }
  }
  onAnnotationsChanged(removed) {
    this.renderHighlights(removed);
    if (this.sideOpen && this.sideTab === 'notes') this.renderNotes();
  }
  deleteHighlight(hl) {
    this.ann.highlights = this.ann.highlights.filter((x) => x.id !== hl.id);
    this.saveAnn();
    this.onAnnotationsChanged(hl);
  }
  goToHighlight(hl) {
    this.rendition.display(hl.cfi);
  }
  compareLoc(a, b) {
    try {
      return new ePub.CFI().compare(a.cfi, b.cfi);
    } catch {
      return 0;
    }
  }
  locLabel(x) {
    return x.label || 'Trecho';
  }
  currentBookmarkLoc() {
    const s = this.lastLoc?.start;
    if (!s) return null;
    const pct = this.locationsReady ? ` · ${Math.round((this.book.locations.percentageFromCfi(s.cfi) || 0) * 100)}%` : '';
    return { cfi: s.cfi, label: (this.chapter || 'Posição') + pct };
  }
  sameBookmark(a) {
    const loc = this.lastLoc;
    if (!loc || !a.cfi) return false;
    try {
      const c = new ePub.CFI();
      return c.compare(a.cfi, loc.start.cfi) >= 0 && c.compare(a.cfi, loc.end.cfi) <= 0;
    } catch {
      return a.cfi === loc.start.cfi;
    }
  }
  goToBookmark(b) {
    this.rendition.display(b.cfi);
  }

  // ---------- toc / search ----------
  async getToc() {
    const map = (list) => list.map((t) => ({ title: (t.label || '').trim(), href: t.href, items: t.subitems?.length ? map(t.subitems) : [] }));
    return map(this.toc);
  }
  goToTocItem(it) {
    this.rendition.display(it.href);
  }
  async search(q, add, token) {
    for (const item of this.book.spine.spineItems) {
      if (this.searchToken !== token) return;
      try {
        await item.load(this.book.load.bind(this.book));
        const found = item.find(q) || [];
        const label = this.chapterOf(item.href) || 'Capítulo';
        if (found.length) add(found.slice(0, 30).map((f) => ({ cfi: f.cfi, excerpt: f.excerpt, label })));
        item.unload();
      } catch { /* ignore */ }
    }
  }
  goToSearchHit(hit) {
    this.rendition.display(hit.cfi).then(() => {
      try {
        this.rendition.annotations.highlight(hit.cfi, {}, null, 'search-flash', { fill: '#f2763a', 'fill-opacity': '0.4' });
        setTimeout(() => this.rendition.annotations.remove(hit.cfi, 'highlight'), 3000);
      } catch { /* ignore */ }
    });
  }

  // ---------- printing ----------
  // ---------- read aloud ----------
  async ttsFirst() {
    const start = this.lastLoc?.start || this.rendition.currentLocation()?.start;
    if (!start) return null;
    return this.ttsSection(start.index, start.cfi);
  }
  contentsOf(index) {
    return this.rendition.getContents().find((c) => c.sectionIndex === index);
  }
  async ttsSection(index, fromCfi = null) {
    for (; index < this.book.spine.length; index++, fromCfi = null) {
      const section = this.book.spine.get(index);
      if (!section || section.linear === false || section.properties?.includes?.('nav')) continue;
      let contents = this.contentsOf(index);
      if (!contents) {
        await this.rendition.display(section.href);
        contents = this.contentsOf(index);
      }
      if (!contents) continue;
      let from = null;
      if (fromCfi) {
        try {
          const r = contents.range(fromCfi);
          from = { node: r.startContainer, offset: r.startOffset };
        } catch { /* start of the chapter */ }
      }
      const sentences = domSentences(contents.document.body, from, this.book.packaging?.metadata?.language || 'pt');
      if (!sentences.length) continue;
      return this.ttsBlock(index, contents, sentences);
    }
    return null;
  }
  ttsBlock(index, contents, sentences) {
    const win = contents.window;
    const doc = contents.document;
    if (!doc.getElementById('inkshelf-tts')) {
      const st = doc.createElement('style');
      st.id = 'inkshelf-tts';
      st.textContent = '::highlight(inkshelf-tts){background-color:rgba(255,190,60,.55);color:inherit}';
      doc.head.append(st);
    }
    const clear = () => win.CSS?.highlights?.delete('inkshelf-tts');
    return {
      sentences,
      show: async (i) => {
        const s = sentences[i];
        // the chapter may have been re-rendered (page turn in scroll mode, resize): reacquire
        if (!s.range.startContainer.isConnected) return;
        if (win.Highlight && win.CSS?.highlights) win.CSS.highlights.set('inkshelf-tts', new win.Highlight(s.range));
        // turn the page when the sentence starts past what is shown
        try {
          const cfi = contents.cfiFromRange(s.range);
          const loc = this.lastLoc;
          const cmp = new ePub.CFI();
          const before = loc && loc.start.index === index && cmp.compare(cfi, loc.start.cfi) < 0;
          const after = !loc || loc.end.index !== index || cmp.compare(cfi, loc.end.cfi) > 0;
          if (before || after) {
            const startCfi = contents.cfiFromRange(collapsed(s.range));
            await this.rendition.display(startCfi);
          }
        } catch { /* keep reading */ }
      },
      clear,
      next: async () => {
        clear();
        return this.ttsSection(index + 1);
      },
    };
  }

  printScopes() {
    return [
      { id: 'all', label: 'Livro inteiro' },
      { id: 'current', label: 'Capítulo atual', hint: this.chapter || '' },
    ];
  }
  /** Resolves a path inside the book (relative to `base`) to a data: URL, or null. */
  async archiveData(src, base) {
    if (!src || /^(data|https?|blob):/i.test(src) || src.startsWith('#')) return null;
    try {
      const p = decodeURIComponent(new URL(src, 'http://book' + encodeURI(base)).pathname);
      return (await this.book.archive?.getBase64(encodeURI(p))) || null;
    } catch {
      return null;
    }
  }
  /** Archive path of a file referenced from `base`. */
  archivePath(src, base) {
    return decodeURIComponent(new URL(src, 'http://book' + encodeURI(base)).pathname);
  }
  /**
   * One of the book's stylesheets, ready for the print page: @imports pulled in,
   * fonts and images in url() embedded, and rules for html/body redirected to
   * each chapter's wrapper (all chapters share one page when printed).
   */
  async printCss(text, base, seen) {
    let css = String(text || '').replace(/\/\*[\s\S]*?\*\//g, '');
    // @import "x.css";  /  @import url(x.css);
    const imports = [];
    css = css.replace(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?[^;]*;/gi, (_m, href) => (imports.push(href), ''));
    let out = '';
    for (const href of imports) {
      const path = this.archivePath(href, base);
      if (seen.has(path)) continue;
      seen.add(path);
      const t = await this.book.archive?.getText(encodeURI(path)).catch(() => null);
      if (t) out += await this.printCss(t, path, seen);
    }
    // embed url(...) references (fonts, backgrounds, list images)
    const urls = [...new Set([...css.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)].map((m) => m[1]))];
    const found = new Map();
    for (const u of urls) found.set(u, await this.archiveData(u, base));
    css = css.replace(/url\(\s*["']?([^"')]+)["']?\s*\)/gi, (m, u) => (found.get(u) ? `url("${found.get(u)}")` : m));
    // body/html selectors -> the chapter wrapper; parsed by the browser so declarations stay intact
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      const fix = (rules) => {
        for (const r of rules) {
          if (r.selectorText) r.selectorText = r.selectorText.replace(/(^|[\s,>+~(])(html|body)(?=$|[\s.#:[>+~,)])/gi, (_m, pre, tag) => pre + (tag.toLowerCase() === 'body' ? '.ch' : '.ch-root'));
          if (r.cssRules && !(r instanceof CSSFontFaceRule)) fix(r.cssRules);
        }
      };
      fix(sheet.cssRules);
      out += [...sheet.cssRules].map((r) => r.cssText).join('\n');
    } catch {
      out += css;
    }
    return out + '\n';
  }

  /** Rebuilds the chosen chapters as one printable page, keeping the book's own styles. */
  async printHtml(scope, progress) {
    const items = this.book.spine.spineItems.filter((it) => it.linear !== false && it.linear !== 'no');
    const cur = this.book.spine.get(this.curSection ?? 0);
    const list = scope.id === 'current' && cur ? [cur] : items;
    const parts = [];
    const sheets = [];
    const seen = new Set();
    for (const [k, item] of list.entries()) {
      progress?.(k + 1, list.length);
      try {
        await item.load(this.book.load.bind(this.book));
        const doc = item.document;
        const body = doc?.body || doc?.querySelector('body');
        if (!body) continue;
        const base = item.url || '/' + item.href;
        // the chapter's stylesheets, in document order
        for (const node of doc.querySelectorAll('link[rel~="stylesheet"][href], style')) {
          if (node.tagName.toLowerCase() === 'style') {
            const t = node.textContent;
            const key = 'inline:' + t;
            if (!seen.has(key)) (seen.add(key), sheets.push(await this.printCss(t, base, seen)));
            continue;
          }
          const path = this.archivePath(node.getAttribute('href'), base);
          if (seen.has(path)) continue;
          seen.add(path);
          const t = await this.book.archive?.getText(encodeURI(path)).catch(() => null);
          if (t) sheets.push(await this.printCss(t, path, seen));
        }
        const el = document.importNode(body, true);
        el.querySelectorAll('script, style, link, iframe, object, embed').forEach((x) => x.remove());
        el.querySelectorAll('*').forEach((x) => {
          for (const a of [...x.attributes]) if (/^on/i.test(a.name)) x.removeAttribute(a.name);
        });
        for (const m of el.querySelectorAll('img[src], image')) {
          const attr = m.tagName.toLowerCase() === 'img' ? 'src' : m.hasAttribute('href') ? 'href' : 'xlink:href';
          const src = m.getAttribute(attr);
          if (!src || /^(data|https?):/i.test(src)) continue;
          const data = await this.archiveData(src, base);
          if (data) m.setAttribute(attr, data);
          else m.remove();
        }
        el.querySelectorAll('a[href]').forEach((a) => a.removeAttribute('href'));
        const cls = ['ch', doc.documentElement.getAttribute('class') || '', body.getAttribute('class') || ''].join(' ').trim();
        const id = body.getAttribute('id');
        const lang = doc.documentElement.getAttribute('lang') || doc.documentElement.getAttribute('xml:lang');
        parts.push(`<section class="${esc(cls)}"${id ? ` id="${esc(id)}"` : ''}${lang ? ` lang="${esc(lang)}"` : ''}>${el.innerHTML}</section>`);
        item.unload();
      } catch (e) {
        console.warn('print section', item.href, e);
      }
    }
    if (!parts.length) {
      toast('Não foi possível ler o conteúdo deste livro para imprimir.', 'err', 4000);
      return null;
    }
    const title = esc(String(this.title || ''));
    const html = `<!doctype html><html class="ch-root"><head><meta charset="utf-8"><title>${title}</title>
    <style>
      /* fallback for books without styles: zero specificity, so the book's own CSS wins */
      :where(html) { font-family: Georgia, 'Times New Roman', serif; font-size: 11.5pt; line-height: 1.5 }
      :where(p) { margin: 0 0 0.6em }
      :where(h1, h2, h3, h4) { line-height: 1.25 }
      :where(table) { border-collapse: collapse }
    </style>
    <style>${sheets.join('\n')}</style>
    <style>
      /* paper corrections over the book's styles */
      @page { size: A4; margin: 20mm 18mm }
      html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; color: #111 }
      .ch { display: block !important; break-before: page; height: auto !important; min-height: 0 !important; max-height: none !important; width: auto !important; max-width: none !important;
        overflow: visible !important; color: #111 !important; columns: auto !important; column-count: auto !important; position: static !important; background: transparent !important; transform: none !important }
      .ch:first-child { break-before: auto }
      h1, h2, h3, h4, h5, h6 { break-after: avoid }
      p { orphans: 2; widows: 2 }
      img, svg, figure { max-width: 100% !important; break-inside: avoid }
      img { height: auto; max-height: 245mm }
      pre { white-space: pre-wrap }
      a { text-decoration: none; color: inherit }
    </style></head><body>${parts.join('')}</body></html>`;
    return { html };
  }

  destroy() {
    this.speed?.close();
    this.tts.stop();
    this.tracker?.stop();
    this.ro?.disconnect();
    this.saveAnn.flush?.();
    try {
      this.rendition?.destroy();
      this.book?.destroy();
    } catch { /* ignore */ }
  }
}

function collapsed(range) {
  const r = range.cloneRange();
  r.collapse(true);
  return r;
}
