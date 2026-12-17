// Comic books (CBZ/CBR): one page, two pages side by side or a long vertical
// strip; manga order (right to left); zoom with the wheel or a double click.
import { ReaderBase } from './reader-base.js';
import { h, icon, toast, debounce } from '../ui/ui.js';
import { state, setSetting } from '../lib/state.js';

const ZOOMS = [1, 1.25, 1.5, 2, 2.5, 3, 4];
const KEEP = 30; // decoded pages kept in memory

export class ComicReader extends ReaderBase {
  constructor(root, opts) {
    super(root, opts);
    this.index = 0;
    this.zoomIdx = 0;
    this.pages = new Map(); // index → { url, w, h }
    this.loading = new Map();
    this.manga = !!opts.item?.manga;
  }

  modes() {
    return [
      { id: 'single', label: 'Uma página', icon: 'RectangleVertical' },
      { id: 'spread', label: 'Página dupla', icon: 'BookOpen' },
      { id: 'scroll', label: 'Rolagem', icon: 'ScrollText' },
    ];
  }

  extraTools() {
    this.mangaBtn = h('button.r-tool', { title: 'Modo mangá: ler da direita para a esquerda', onclick: () => this.toggleManga() }, icon('ArrowLeftRight'));
    this.fitBtn = h('button.r-tool', { title: 'Ajustar à largura', onclick: () => this.toggleFitWidth() }, icon('MoveHorizontal'));
    return [this.mangaBtn, this.fitBtn];
  }

  async load() {
    this.buildChrome();
    this.root.classList.add('comic');
    this.setTool('hand');
    // what a comic reader doesn't need: text tools and reading aloud
    this.toolsCol.querySelectorAll('[data-tool="select"], [data-tool="highlight"]').forEach((b) => b.remove());
    this.toolColor.remove();
    this.ttsBtn?.remove();
    this.aidsBtn?.remove();
    this.mode = state.settings.comicMode || 'single';
    this.modeSeg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.mode === this.mode));
    this.fitWidth = !!state.settings.comicFitWidth;
    this.mangaBtn.classList.toggle('on', this.manga);
    this.fitBtn.classList.toggle('on', this.fitWidth);
    this.stage.append(h('div.r-loading', {}, h('div.spinner'), 'Abrindo quadrinho…'));
    await this.loadAnnotations();
    try {
      this.info = await window.shelf.comic.info(this.path);
    } catch (e) {
      this.stage.replaceChildren(h('div.r-empty', {}, icon('FileWarning'), 'Não foi possível abrir este quadrinho.', h('small', {}, String(e?.message || e))));
      return;
    }
    this.count = this.info.count;
    if (!this.count) {
      this.stage.replaceChildren(h('div.r-empty', {}, icon('ImageOff'), 'Este arquivo não tem imagens.'));
      return;
    }
    if (this.item?.manga == null && this.info.meta?.manga) this.manga = true;
    this.mangaBtn.classList.toggle('on', this.manga);
    const pos = Number(this.item?.position ?? this.ann.position);
    this.index = Number.isFinite(pos) ? Math.max(0, Math.min(this.count - 1, pos)) : 0;
    this.ro = new ResizeObserver(debounce(() => this.layout(), 120));
    this.ro.observe(this.stage);
    this.setupComicGestures();
    this.applyMode();
    if (this.item) window.shelf.library.update(this.item.id, { lastOpened: Date.now(), ...(this.item.pages !== this.count ? { pages: this.count } : {}) });
  }

  // ---------- pages ----------
  page(i) {
    if (i < 0 || i >= this.count) return Promise.resolve(null);
    const have = this.pages.get(i);
    if (have) {
      this.pages.delete(i);
      this.pages.set(i, have);
      return Promise.resolve(have);
    }
    if (this.loading.has(i)) return this.loading.get(i);
    const p = (async () => {
      const r = await window.shelf.comic.page(this.path, i);
      if (!r || this.dead) return null;
      const url = URL.createObjectURL(new Blob([r.data], { type: r.mime }));
      const img = new Image();
      img.src = url;
      try {
        await img.decode();
      } catch {
        /* a broken page still takes its place */
      }
      const pg = { url, w: img.naturalWidth || 800, h: img.naturalHeight || 1200 };
      this.pages.set(i, pg);
      this.loading.delete(i);
      this.trim();
      return pg;
    })();
    this.loading.set(i, p);
    p.catch(() => this.loading.delete(i));
    return p;
  }

  trim() {
    const keep = new Set(this.visible || []);
    while (this.pages.size > KEEP) {
      const old = [...this.pages.keys()].find((k) => !keep.has(k) && Math.abs(k - this.index) > 6);
      if (old == null) break;
      URL.revokeObjectURL(this.pages.get(old).url);
      this.pages.delete(old);
      if (this.mode === 'scroll') this.unloadStripPage(old);
    }
  }

  wide(i) {
    const p = this.pages.get(i);
    return !!p && p.w > p.h * 1.05;
  }

  /** The pages shown together from index i: pairs 2-3, 4-5… (the cover and wide pages stand alone). */
  async spreadAt(i) {
    if (this.mode !== 'spread') return [i];
    await Promise.all([this.page(i), this.page(i + 1)]);
    if (i % 2 === 0 || this.wide(i) || i + 1 >= this.count || this.wide(i + 1)) return [i];
    return [i, i + 1];
  }

  /** Where the pair holding page i starts. */
  async spreadStart(i) {
    if (this.mode !== 'spread' || i <= 0) return Math.max(0, i);
    await Promise.all([this.page(i - 1), this.page(i)]);
    if (i % 2 === 0 && i - 1 > 0 && !this.wide(i) && !this.wide(i - 1)) return i - 1;
    return i;
  }

  // ---------- layout ----------
  applyMode() {
    this.stage.replaceChildren();
    this.stage.dataset.mode = this.mode;
    this.root.classList.toggle('manga', this.manga);
    this.strip = null;
    this.stripObserver?.disconnect();
    if (this.mode === 'scroll') this.buildStrip();
    else {
      this.spreadEl = h('div.cm-spread');
      this.stage.append(this.spreadEl);
      this.show(this.index);
    }
  }

  async show(i, { keepScroll = false } = {}) {
    i = Math.max(0, Math.min(this.count - 1, i));
    if (this.mode === 'scroll') return this.scrollToPage(i);
    const token = (this.showToken = {});
    i = await this.spreadStart(i);
    const list = await this.spreadAt(i);
    const pages = await Promise.all(list.map((k) => this.page(k)));
    if (this.showToken !== token || this.dead) return;
    this.index = i;
    this.visible = list;
    const imgs = pages.map((p, k) => h('img.cm-page', { src: p?.url || '', alt: `Página ${list[k] + 1}`, draggable: false, dataset: { i: list[k] } }));
    this.spreadEl.replaceChildren(...(this.manga ? imgs.reverse() : imgs));
    this.spreadEl.classList.toggle('two', list.length === 2);
    this.layout();
    if (!keepScroll) {
      this.stage.scrollTop = 0;
      this.stage.scrollLeft = this.manga ? this.stage.scrollWidth : 0;
    }
    this.afterMove();
    // read ahead (and behind) so turning pages is instant
    for (const k of [i + list.length, i + list.length + 1, i + list.length + 2, i - 1, i - 2]) this.page(k);
  }

  layout() {
    if (this.mode === 'scroll') return this.layoutStrip();
    const el = this.spreadEl;
    if (!el) return;
    const imgs = [...el.querySelectorAll('img')];
    const dims = imgs.map((im) => this.pages.get(+im.dataset.i) || { w: 800, h: 1200 });
    if (!dims.length) return;
    const pad = 24;
    const W = this.stage.clientWidth - pad * 2;
    const H = this.stage.clientHeight - pad * 2;
    // pages of one spread share a height
    const hh = Math.max(...dims.map((d) => d.h));
    const totalW = dims.reduce((s, d) => s + (d.w * hh) / d.h, 0);
    const fit = this.fitWidth ? W / totalW : Math.min(W / totalW, H / hh);
    const scale = fit * ZOOMS[this.zoomIdx];
    imgs.forEach((im, k) => {
      const d = dims[k];
      im.style.height = Math.round(hh * scale) + 'px';
      im.style.width = Math.round(((d.w * hh) / d.h) * scale) + 'px';
    });
    const big = this.zoomIdx > 0 || this.fitWidth;
    this.stage.classList.toggle('cm-pan', big);
    this.zoomLabel.textContent = this.fitWidth && !this.zoomIdx ? 'Largura' : Math.round(ZOOMS[this.zoomIdx] * 100) + '%';
  }

  // ---------- vertical strip ----------
  buildStrip() {
    this.strip = h('div.cm-strip');
    this.stripItems = [];
    for (let i = 0; i < this.count; i++) {
      const slot = h('div.cm-slot', { dataset: { i } });
      this.stripItems.push(slot);
      this.strip.append(slot);
    }
    this.stage.append(this.strip);
    this.stripObserver = new IntersectionObserver(
      (entries) => {
        for (const en of entries) if (en.isIntersecting) this.fillStripPage(+en.target.dataset.i);
      },
      { root: this.stage, rootMargin: '1200px 0px' },
    );
    this.stripItems.forEach((s) => this.stripObserver.observe(s));
    this.layoutStrip();
    this.scrollToPage(this.index, true);
    this.stage.onscroll = debounce(() => this.onStripScroll(), 80);
  }

  stripWidth() {
    return Math.min(this.stage.clientWidth - 48, this.fitWidth ? 4000 : 820) * ZOOMS[this.zoomIdx];
  }

  layoutStrip() {
    if (!this.strip) return;
    const anchor = this.index;
    const w = this.stripWidth();
    this.stripItems.forEach((slot, i) => {
      const p = this.pages.get(i);
      slot.style.width = w + 'px';
      slot.style.height = Math.round(w * (p ? p.h / p.w : 1.5)) + 'px';
    });
    this.zoomLabel.textContent = Math.round(ZOOMS[this.zoomIdx] * 100) + '%';
    this.stage.classList.toggle('cm-pan', this.zoomIdx > 0);
    if (this.stripReady) this.scrollToPage(anchor, true);
  }

  async fillStripPage(i) {
    const slot = this.stripItems?.[i];
    if (!slot || slot.firstChild) return;
    const p = await this.page(i);
    if (!p || slot.firstChild || !this.strip) return;
    const top = this.stage.scrollTop;
    const before = slot.offsetTop < top ? slot.offsetHeight : 0;
    slot.append(h('img.cm-page', { src: p.url, alt: `Página ${i + 1}`, draggable: false }));
    slot.style.height = Math.round(this.stripWidth() * (p.h / p.w)) + 'px';
    // a page above the view that changes height must not push the reading position
    if (before) this.stage.scrollTop = top + (slot.offsetHeight - before);
  }

  unloadStripPage(i) {
    this.stripItems?.[i]?.replaceChildren();
  }

  scrollToPage(i, instant) {
    const slot = this.stripItems?.[i];
    if (!slot) return;
    this.stage.scrollTop = slot.offsetTop - 12;
    this.index = i;
    this.stripReady = true;
    if (!instant) this.afterMove();
    else this.afterMove();
  }

  onStripScroll() {
    const top = this.stage.scrollTop + this.stage.clientHeight * 0.3;
    let i = this.stripItems.findIndex((s) => s.offsetTop + s.offsetHeight > top);
    if (i < 0) i = this.count - 1;
    if (i !== this.index) {
      this.index = i;
      this.afterMove();
    }
  }

  // ---------- moving ----------
  afterMove() {
    const shown = this.mode === 'scroll' ? [this.index] : this.visible || [this.index];
    const last = shown[shown.length - 1];
    const frac = this.count > 1 ? last / (this.count - 1) : 1;
    const label = shown.length > 1 ? `${shown[0] + 1}–${last + 1} de ${this.count}` : `${this.index + 1} de ${this.count}`;
    this.updateProgress(frac, label, undefined, String(this.index + 1));
    this.tracker?.pages(shown.map((k) => k + 1));
    this.ann.position = this.index;
    this.saveProgress({ progress: frac, position: this.index, lastOpened: Date.now() });
    if (this.sideOpen && this.sideTab === 'toc') this.markThumb();
  }

  next() {
    if (this.mode === 'scroll') return this.scrollToPage(Math.min(this.count - 1, this.index + 1));
    const step = this.visible?.length || 1;
    if (this.index + step < this.count) this.show(this.index + step);
  }

  prev() {
    if (this.mode === 'scroll') return this.scrollToPage(Math.max(0, this.index - 1));
    if (this.index > 0) this.show(this.index - 1);
  }

  goToPage(n) {
    this.show(n - 1);
  }

  totalPages() {
    return this.count;
  }

  goToFraction(f) {
    this.show(Math.round(f * (this.count - 1)));
  }

  onSlider(f, commit) {
    const i = Math.round(f * (this.count - 1));
    this.pageBig.firstChild.textContent = String(i + 1);
    if (commit) this.show(i);
  }

  zoom(dir, at) {
    const old = ZOOMS[this.zoomIdx];
    this.zoomIdx = Math.max(0, Math.min(ZOOMS.length - 1, this.zoomIdx + dir));
    this.applyZoom(old, at);
  }

  applyZoom(old, at) {
    const st = this.stage;
    const rect = st.getBoundingClientRect();
    const ax = at ? at.x - rect.left : st.clientWidth / 2;
    const ay = at ? at.y - rect.top : st.clientHeight / 2;
    const fx = (st.scrollLeft + ax) / (st.scrollWidth || 1);
    const fy = (st.scrollTop + ay) / (st.scrollHeight || 1);
    this.layout();
    if (this.mode !== 'scroll' && ZOOMS[this.zoomIdx] !== old) {
      st.scrollLeft = fx * st.scrollWidth - ax;
      st.scrollTop = fy * st.scrollHeight - ay;
    }
  }

  toggleFitWidth() {
    this.fitWidth = !this.fitWidth;
    this.fitBtn.classList.toggle('on', this.fitWidth);
    setSetting({ comicFitWidth: this.fitWidth });
    this.layout();
  }

  toggleManga() {
    this.manga = !this.manga;
    this.mangaBtn.classList.toggle('on', this.manga);
    this.root.classList.toggle('manga', this.manga);
    if (this.item) window.shelf.library.update(this.item.id, { manga: this.manga });
    toast(this.manga ? 'Modo mangá: da direita para a esquerda' : 'Leitura da esquerda para a direita', 'info');
    if (this.mode !== 'scroll') this.show(this.index);
  }

  setMode(id) {
    if (id === this.mode) return;
    this.mode = id;
    this.modeSeg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.mode === id));
    setSetting({ comicMode: id });
    this.zoomIdx = 0;
    this.applyMode();
  }

  /** Arrows follow the reading direction: in a manga the left arrow goes forward. */
  onKey(e) {
    if (e.target.closest?.('input, textarea, [contenteditable]') && e.target !== this.stage) return;
    const k = e.key;
    const zoomed = this.stage.classList.contains('cm-pan');
    if (k === 'ArrowLeft' || k === 'ArrowRight') {
      e.preventDefault();
      if (zoomed && this.mode !== 'scroll' && this.panToEdge(k === 'ArrowRight' ? 1 : -1)) return;
      (k === 'ArrowRight') !== this.manga ? this.next() : this.prev();
      return;
    }
    if (this.mode !== 'scroll' && zoomed && (k === 'ArrowDown' || k === 'ArrowUp')) return; // native scroll
    if (k === ' ' && this.mode !== 'scroll') {
      e.preventDefault();
      // space reads down the page first, then turns it
      const st = this.stage;
      if (zoomed && st.scrollTop + st.clientHeight < st.scrollHeight - 4) st.scrollBy({ top: st.clientHeight * 0.85, behavior: 'smooth' });
      else this.next();
      return;
    }
    if (k === '0' && !e.ctrlKey) {
      this.zoomIdx = 0;
      this.layout();
      return;
    }
    if (!e.ctrlKey && /^[ltrLTR]$/.test(k)) return;
    super.onKey(e);
  }

  /** While zoomed in, the side arrows first move across the page. */
  panToEdge(dir) {
    const st = this.stage;
    const max = st.scrollWidth - st.clientWidth;
    if (max <= 2) return false;
    const target = st.scrollLeft + dir * st.clientWidth * 0.8;
    if ((dir > 0 && st.scrollLeft >= max - 2) || (dir < 0 && st.scrollLeft <= 2)) return false;
    st.scrollTo({ left: Math.max(0, Math.min(max, target)), behavior: 'smooth' });
    return true;
  }

  /** Replaces the base gestures: wheel and drag pan a zoomed page, a click on a side turns it. */
  setupGestures() {}

  setupComicGestures() {
    const st = this.stage;
    let acc = 0;
    let lastTurn = 0;
    let reset;
    st.addEventListener(
      'wheel',
      (e) => {
        if (e.ctrlKey) {
          e.preventDefault();
          if (performance.now() - lastTurn > 100) {
            lastTurn = performance.now();
            this.zoom(e.deltaY < 0 ? 1 : -1, { x: e.clientX, y: e.clientY });
          }
          return;
        }
        if (this.mode === 'scroll') return;
        if (st.classList.contains('cm-pan')) {
          // scroll the big page; at its end the next wheel turns it
          const atEnd = e.deltaY > 0 ? st.scrollTop + st.clientHeight >= st.scrollHeight - 2 : st.scrollTop <= 2;
          if (!atEnd) return;
        }
        e.preventDefault();
        clearTimeout(reset);
        reset = setTimeout(() => (acc = 0), 220);
        acc += e.deltaY || e.deltaX;
        if (Math.abs(acc) < 50 || performance.now() - lastTurn < 380) return;
        lastTurn = performance.now();
        acc > 0 ? this.next() : this.prev();
        acc = 0;
      },
      { passive: false },
    );

    let drag = null;
    st.addEventListener('dragstart', (e) => e.preventDefault());
    st.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button, input')) return;
      drag = { x: e.clientX, y: e.clientY, left: st.scrollLeft, top: st.scrollTop, moved: false, id: e.pointerId };
    });
    st.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > 6) {
        drag.moved = true;
        st.setPointerCapture(e.pointerId);
        this.root.classList.add('dragging');
      }
      if (!drag.moved) return;
      if (st.classList.contains('cm-pan') || this.mode === 'scroll') {
        st.scrollLeft = drag.left - dx;
        st.scrollTop = drag.top - dy;
      }
    });
    const end = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag;
      drag = null;
      this.root.classList.remove('dragging');
      const dx = e.clientX - d.x;
      if (d.moved) {
        // a swipe turns the page when the page is not zoomed in
        if (!st.classList.contains('cm-pan') && this.mode !== 'scroll' && Math.abs(dx) > 50) (dx < 0) !== this.manga ? this.next() : this.prev();
        return;
      }
      if (e.type !== 'pointerup' || this.mode === 'scroll') return;
      // a click on the outer thirds turns the page; double click zooms (handled below)
      clearTimeout(this.clickTimer);
      const x = (e.clientX - st.getBoundingClientRect().left) / st.clientWidth;
      if (x > 0.3 && x < 0.7) return;
      this.clickTimer = setTimeout(() => ((x >= 0.7) !== this.manga ? this.next() : this.prev()), 230);
    };
    st.addEventListener('pointerup', end);
    st.addEventListener('pointercancel', end);
    st.addEventListener('dblclick', (e) => {
      clearTimeout(this.clickTimer);
      const old = ZOOMS[this.zoomIdx];
      this.zoomIdx = this.zoomIdx ? 0 : ZOOMS.indexOf(2.5);
      this.applyZoom(old, { x: e.clientX, y: e.clientY });
    });
  }

  dragFeedback() {}

  // ---------- side panel: page thumbnails and bookmarks ----------
  renderSideTabs() {
    const tabs = [
      ['toc', 'Páginas', 'LayoutGrid'],
      ['marks', 'Marcadores', 'Bookmark'],
    ];
    if (!['toc', 'marks'].includes(this.sideTab)) this.sideTab = 'toc';
    this.sideTabs.replaceChildren(
      ...tabs.map(([id, label, ico]) =>
        h('button', { class: this.sideTab === id ? 'on' : '', title: label, onclick: () => ((this.sideTab = id), this.renderSideTabs(), this.renderSide()) }, icon(ico), h('span', {}, label)),
      ),
    );
  }

  openSide(tab) {
    super.openSide(tab === 'search' || tab === 'notes' ? 'toc' : tab);
  }

  renderSide() {
    if (!this.sideOpen) return;
    if (this.sideTab === 'marks') return this.renderMarks();
    this.renderThumbs();
  }

  renderThumbs() {
    this.thumbObserver?.disconnect();
    const grid = h('div.cm-thumbs');
    const cells = [];
    for (let i = 0; i < this.count; i++) {
      const cell = h('button.cm-thumb', { dataset: { i }, title: `Página ${i + 1}`, onclick: () => this.show(i) }, h('span', {}, i + 1));
      cells.push(cell);
      grid.append(cell);
    }
    this.thumbObserver = new IntersectionObserver(
      (entries) => {
        for (const en of entries) {
          if (!en.isIntersecting) continue;
          const cell = en.target;
          this.thumbObserver.unobserve(cell);
          this.thumbUrl(+cell.dataset.i).then((url) => url && cell.prepend(h('img', { src: url, alt: '' })));
        }
      },
      { root: this.sideBody, rootMargin: '300px 0px' },
    );
    cells.forEach((c) => this.thumbObserver.observe(c));
    this.sideBody.replaceChildren(grid);
    this.markThumb(true);
  }

  /** Small copies for the side panel, so they don't hold full pages in memory. */
  async thumbUrl(i) {
    this.thumbs ||= new Map();
    if (this.thumbs.has(i)) return this.thumbs.get(i);
    const kept = this.pages.has(i);
    const p = await this.page(i);
    if (!p) return null;
    const img = new Image();
    img.src = p.url;
    await img.decode().catch(() => {});
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = Math.round((160 * p.h) / p.w);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const url = await new Promise((r) => c.toBlob((b) => r(b ? URL.createObjectURL(b) : null), 'image/jpeg', 0.8));
    this.thumbs.set(i, url);
    if (!kept && Math.abs(i - this.index) > 6) {
      URL.revokeObjectURL(p.url);
      this.pages.delete(i);
    }
    return url;
  }

  markThumb(scroll) {
    const shown = new Set(this.mode === 'scroll' ? [this.index] : this.visible || [this.index]);
    this.sideBody.querySelectorAll('.cm-thumb').forEach((c) => {
      const on = shown.has(+c.dataset.i);
      c.classList.toggle('on', on);
      if (on && scroll) c.scrollIntoView({ block: 'center' });
    });
  }

  getToc() {
    return [];
  }

  // ---------- bookmarks ----------
  currentBookmarkLoc() {
    if (!this.count) return null;
    return { page: this.index + 1, label: `Página ${this.index + 1}` };
  }

  sameBookmark(a, b) {
    return a.page === b.page;
  }

  goToBookmark(b) {
    this.show(b.page - 1);
  }

  compareLoc(a, b) {
    return (a.page || 0) - (b.page || 0);
  }

  locLabel(x) {
    return `Página ${x.page}`;
  }

  // ---------- print ----------
  printScopes() {
    return [
      { id: 'current', label: 'Página atual', hint: this.visible?.length > 1 ? `Páginas ${this.visible[0] + 1} e ${this.visible[1] + 1}` : `Página ${this.index + 1}` },
      { id: 'range', label: 'Páginas escolhidas' },
      { id: 'all', label: 'Quadrinho inteiro', hint: `${this.count} páginas` },
    ];
  }

  async printHtml(scope, progress) {
    const list =
      scope.id === 'current' ? (this.mode === 'scroll' ? [this.index] : this.visible || [this.index]) : scope.id === 'all' ? [...Array(this.count).keys()] : this.parseRange(scope.range, this.count).map((n) => n - 1);
    if (!list.length) {
      toast('Escolha as páginas. Ex.: 1-5, 8', 'info');
      return null;
    }
    const imgs = [];
    for (let k = 0; k < list.length; k++) {
      const r = await window.shelf.comic.page(this.path, list[k]);
      const b64 = await new Promise((res) => {
        const fr = new FileReader();
        fr.onload = () => res(fr.result);
        fr.readAsDataURL(new Blob([r.data], { type: r.mime }));
      });
      imgs.push(`<div class="pg"><img src="${b64}"></div>`);
      progress?.(k + 1, list.length);
    }
    return {
      html: `<!doctype html><html><head><style>@page{margin:8mm}body{margin:0}.pg{page-break-after:always;height:calc(100vh - 1px);display:flex;align-items:center;justify-content:center}.pg:last-child{page-break-after:auto}img{max-width:100%;max-height:100%}</style></head><body>${imgs.join('')}</body></html>`,
    };
  }

  // nothing to search or highlight in pictures
  search() {}
  renderHighlights() {}

  destroy() {
    this.dead = true;
    this.tracker?.stop();
    this.ro?.disconnect();
    this.stripObserver?.disconnect();
    this.thumbObserver?.disconnect();
    this.saveAnn.flush?.();
    this.saveProgress.flush?.();
    for (const p of this.pages.values()) URL.revokeObjectURL(p.url);
    for (const u of this.thumbs?.values() || []) u && URL.revokeObjectURL(u);
    window.shelf.comic.close(this.path);
  }
}
