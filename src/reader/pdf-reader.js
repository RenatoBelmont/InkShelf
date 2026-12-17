import { feat } from '../lib/features.js';
import { sentencesOf } from './tts.js';
import 'pdfjs-dist/web/pdf_viewer.css';
import { PageFlip } from 'page-flip';
import { openPdf, pdfjsLib } from '../lib/pdf.js';
import { h, icon, debounce, toast } from '../ui/ui.js';
import { ReaderBase } from './reader-base.js';
import { actions } from '../lib/actions.js';

const ZOOMS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const DPR = () => Math.min(window.devicePixelRatio || 1, 2.5);
// padding of the paper cards around each page in the spread (keep in sync with reader.css)
const PAD = { x: 14, top: 14, bottom: 36, gap: 6 };

/** One rendered PDF page: canvas + selectable text layer + highlight layer. */
class PageView {
  constructor(reader, num) {
    this.r = reader;
    this.num = num;
    this.scale = 0;
    this.renderedScale = 0;
    this.task = null;
    this.el = h('div.pdf-page', { dataset: { page: num } });
    this.canvas = h('canvas');
    this.textEl = h('div.textLayer');
    this.hlEl = h('div.hl-layer');
    this.el.append(this.canvas, this.hlEl, this.textEl, h('div.page-num', {}, String(num).padStart(2, '0')));
  }
  size() {
    return this.r.pageSize(this.num);
  }
  setScale(scale) {
    this.scale = scale;
    const { w, hgt } = this.size();
    this.el.style.width = Math.floor(w * scale) + 'px';
    this.el.style.height = Math.floor(hgt * scale) + 'px';
    this.el.style.setProperty('--scale-factor', scale);
    this.el.style.setProperty('--total-scale-factor', scale);
    this.el.style.setProperty('--scale-round-x', '1px');
    this.el.style.setProperty('--scale-round-y', '1px');
  }
  async render() {
    if (this.renderedScale === this.scale && this.rendered) return;
    const scale = this.scale;
    this.cancel();
    try {
      const page = await this.r.pdf.getPage(this.num);
      if (scale !== this.scale) return;
      const vp = page.getViewport({ scale });
      this.r.rememberSize(this.num, vp.width / scale, vp.height / scale);
      const dpr = DPR();
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width * dpr);
      canvas.height = Math.floor(vp.height * dpr);
      canvas.style.width = Math.floor(vp.width) + 'px';
      canvas.style.height = Math.floor(vp.height) + 'px';
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      this.task = page.render({ canvasContext: ctx, canvas, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
      await this.task.promise;
      this.task = null;
      if (scale !== this.scale) return;
      this.canvas.replaceWith(canvas);
      this.canvas = canvas;
      this.textEl.replaceChildren();
      const tl = new pdfjsLib.TextLayer({ textContentSource: page.streamTextContent(), container: this.textEl, viewport: vp });
      await tl.render();
      this.renderedScale = scale;
      this.rendered = true;
      this.renderHighlights();
      this.r.onPageRendered?.(this);
    } catch (e) {
      if (e?.name !== 'RenderingCancelledException') console.warn('render page', this.num, e);
    }
  }
  cancel() {
    try {
      this.task?.cancel();
    } catch { /* ignore */ }
    this.task = null;
  }
  release() {
    this.cancel();
    if (this.rendered) {
      this.canvas.width = 0;
      this.canvas.height = 0;
      this.textEl.replaceChildren();
    }
    this.rendered = false;
    this.renderedScale = 0;
  }
  renderHighlights() {
    this.hlEl.replaceChildren();
    for (const hl of this.r.ann.highlights) {
      for (const part of hl.parts || []) {
        if (part.page !== this.num) continue;
        part.rects.forEach(([x, y, w, hh], i) => {
          const d = h('div.hl', { style: { left: x * 100 + '%', top: y * 100 + '%', width: w * 100 + '%', height: hh * 100 + '%', background: hl.color } });
          this.hlEl.append(d);
          if (hl.note && i === part.rects.length - 1) {
            this.hlEl.append(h('div.hl-note', { style: { left: (x + w) * 100 + '%', top: y * 100 + '%', background: hl.color }, title: hl.note }, icon('MessageSquare')));
          }
        });
      }
    }
  }
  /** A static snapshot (for the page-turn animation). */
  snapshot() {
    const c = document.createElement('canvas');
    c.width = this.canvas.width || 1;
    c.height = this.canvas.height || 1;
    if (this.canvas.width) c.getContext('2d').drawImage(this.canvas, 0, 0);
    c.className = 'snap';
    const wrap = h('div.pdf-page.snap-page', { style: { width: this.el.style.width, height: this.el.style.height } }, c, this.hlEl.cloneNode(true));
    return wrap;
  }
}

export class PdfReader extends ReaderBase {
  constructor(root, opts) {
    super(root, opts);
    this.views = new Map();
    this.sizes = new Map();
    this.current = 1;
    this.zoomIdx = 4;
    this.textCache = new Map();
  }

  async load() {
    this.buildChrome();
    this.stage.append(h('div.r-loading', {}, h('div.spinner'), 'Abrindo livro…'));
    await this.loadAnnotations();
    try {
      this.pdf = await openPdf(this.path);
    } catch (e) {
      this.stage.replaceChildren(h('div.r-empty', {}, icon('FileWarning'), 'Não foi possível abrir este PDF.', h('small', {}, String(e?.message || e))));
      return;
    }
    this.n = this.pdf.numPages;
    const p1 = await this.pdf.getPage(1);
    const vp = p1.getViewport({ scale: 1 });
    this.base = { w: vp.width, hgt: vp.height };
    const pos = this.item?.position || this.ann.position || 1;
    this.current = Math.min(Math.max(1, Number(pos) || 1), this.n);
    this.slider.max = 1000;
    this.applyMode();
    this.ro = new ResizeObserver(debounce(() => this.onResize(), 160));
    this.ro.observe(this.stage);
    this.stage.addEventListener('mouseup', (e) => this.onMouseUp(e));
    this.stage.addEventListener('click', (e) => this.onClick(e));
    if (this.item) window.shelf.library.update(this.item.id, { lastOpened: Date.now(), pages: this.n });
    if (feat('ocr')) this.offerOcr().catch(() => {});
  }

  totalPages() {
    return this.n;
  }

  extraTools() {
    return [
      feat('audiobook') ? h('button.r-tool', { title: 'Gerar audiobook (MP3)', onclick: () => this.item && import('./audiobook.js').then((m) => m.openAudiobook(this.item)) }, icon('Headphones')) : null,
      feat('ocr') ? h('button.r-tool', { title: 'Reconhecer texto (OCR)', onclick: () => this.runOcr() }, icon('ScanText')) : null,
      feat('sign') ? h('button.r-tool', { title: 'Preencher e assinar', onclick: () => this.fillAndSign() }, icon('Signature')) : null,
      feat('pdftools') ? h('button.r-tool', { title: 'Editar páginas: juntar, girar, remover, comprimir, converter', onclick: () => actions.openPdfTools([this.path]) }, icon('Layers')) : null,
    ];
  }

  async runOcr() {
    const { ocrPdf } = await import('./pdf-ocr.js');
    const out = await ocrPdf(this.path, { item: this.item });
    if (out) actions.openPath(out);
  }

  /** Scanned PDFs: offer OCR once per file. */
  async offerOcr() {
    if (!this.item?.id || this.item.ocrOffered) return;
    const { scannedRatio } = await import('./pdf-ocr.js');
    const alive = () => !this.dead && !!this.pdf;
    if (!alive() || (await scannedRatio(this.pdf, alive)) < 0.5 || !alive()) return;
    window.shelf.library.update(this.item.id, { ocrOffered: true });
    const btn = h('button.toast-act', {}, 'Reconhecer texto');
    const t = toast(h('span', {}, 'PDF escaneado: reconheça o texto para buscar, copiar e ouvir.', btn), 'info', 10000);
    btn.onclick = () => { t.remove(); this.runOcr(); };
  }

  async fillAndSign() {
    const { openPdfSigner } = await import('./pdf-sign.js');
    const out = await openPdfSigner(this.path, this.title);
    if (out) actions.openPath(out);
  }
  dragFeedback(dx) {
    if (!this.spreadEl) return;
    this.spreadEl.style.transform = dx ? `translateX(${Math.max(-60, Math.min(60, dx * 0.18))}px)` : '';
  }
  onToolChange() {
    if (this.flip) this.root.classList.toggle('flip-mode', true);
  }

  pageSize(n) {
    return this.sizes.get(n) || this.base;
  }
  rememberSize(n, w, hh) {
    const s = this.sizes.get(n);
    if (!s || Math.abs(s.w - w) > 0.5 || Math.abs(s.hgt - hh) > 0.5) {
      this.sizes.set(n, { w, hgt: hh });
    }
  }
  view(n) {
    let v = this.views.get(n);
    if (!v) {
      v = new PageView(this, n);
      this.views.set(n, v);
    }
    return v;
  }

  // ---------- modes ----------
  applyMode() {
    this.teardownMode();
    this.stage.replaceChildren();
    this.stage.dataset.mode = this.mode;
    this.root.querySelector('.r-zoom').classList.toggle('disabled', this.mode === 'flip');
    if (this.mode === 'scroll') this.setupScroll();
    else if (this.mode === 'flip') this.setupFlip();
    else this.setupSpread();
    this.updateZoomLabel();
  }

  teardownMode() {
    this.io?.disconnect();
    this.io = null;
    if (this.flip) {
      try {
        this.flip.destroy();
      } catch { /* ignore */ }
      this.flip = null;
    }
    if (this.stage) this.stage.onscroll = null;
    for (const v of this.views.values()) v.release();
    this.views.clear();
  }

  onActivate() {
    super.onActivate();
    if (this.needsLayout) requestAnimationFrame(() => this.onResize());
  }

  onResize() {
    if (!this.pdf) return;
    // a hidden tab measures 0×0: lay it out again once it is shown
    if (!this.stage.clientWidth || !this.stage.clientHeight) return void (this.needsLayout = true);
    this.needsLayout = false;
    if (this.mode === 'scroll') this.layoutScroll(true);
    else if (this.mode === 'flip') this.applyMode();
    else this.showSpread(this.current, 0);
  }

  zoom(dir) {
    if (this.mode === 'flip') return;
    this.zoomIdx = Math.min(ZOOMS.length - 1, Math.max(0, this.zoomIdx + dir));
    this.updateZoomLabel();
    if (this.mode === 'scroll') this.layoutScroll(true);
    else this.showSpread(this.current, 0);
  }
  updateZoomLabel() {
    this.zoomLabel.textContent = this.mode === 'flip' ? 'auto' : Math.round(ZOOMS[this.zoomIdx] * 100) + '%';
  }

  // ----- Scroll -----
  setupScroll() {
    this.scrollCol = h('div.scroll-col');
    this.stage.append(this.scrollCol);
    for (let i = 1; i <= this.n; i++) this.scrollCol.append(this.view(i).el);
    this.io = new IntersectionObserver(
      (entries) => {
        for (const en of entries) {
          const v = this.views.get(Number(en.target.dataset.page));
          if (!v) continue;
          if (en.isIntersecting) v.render();
          else v.release();
        }
      },
      { root: this.stage, rootMargin: '1400px 0px' },
    );
    this.layoutScroll(false);
    for (const v of this.views.values()) this.io.observe(v.el);
    requestAnimationFrame(() => this.goToPage(this.current, true));
    let ticking = false;
    this.stage.onscroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        this.trackScroll();
      });
    };
  }
  layoutScroll(keepPage) {
    const page = this.current;
    const avail = Math.max(300, this.stage.clientWidth - 80);
    const fit = Math.min(avail, 980) / this.base.w;
    const scale = fit * ZOOMS[this.zoomIdx];
    for (const v of this.views.values()) {
      v.setScale(scale);
      if (v.rendered) v.render();
    }
    if (keepPage) this.goToPage(page, true);
  }
  trackScroll() {
    const mid = this.stage.scrollTop + this.stage.clientHeight * 0.35;
    const els = this.scrollCol.children;
    let lo = 0,
      hi = els.length - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (els[m].offsetTop <= mid) lo = m;
      else hi = m - 1;
    }
    this.setCurrent(lo + 1);
  }

  // ----- Spread (two pages with paper-turn animation) -----
  setupSpread() {
    this.spreadEl = h('div.spread');
    this.spreadWrap = h('div.spread-wrap', {}, this.spreadEl);
    this.stage.append(this.spreadWrap);
    this.showSpread(this.current, 0);
  }
  spreadOf(p) {
    if (p <= 1) return [0, 1];
    const left = p % 2 === 0 ? p : p - 1;
    return [left, left + 1 <= this.n ? left + 1 : 0];
  }
  spreadScale() {
    const W = this.stage.clientWidth - 56 - 4 * PAD.x - PAD.gap;
    const H = this.stage.clientHeight - 44 - PAD.top - PAD.bottom;
    const fit = Math.min(W / 2 / this.base.w, H / this.base.hgt);
    return Math.max(0.2, fit * ZOOMS[this.zoomIdx]);
  }
  slot(n, scale, side) {
    const s = h('div.slot', { class: side });
    if (n > 0) {
      const v = this.view(n);
      v.setScale(scale);
      s.append(v.el);
      s.style.width = v.el.style.width;
      s.style.height = v.el.style.height;
    } else {
      const { w, hgt } = this.base;
      s.classList.add('blank');
      s.style.width = Math.floor(w * scale) + 'px';
      s.style.height = Math.floor(hgt * scale) + 'px';
      if (side === 'left') s.append(h('div.blank-mark', {}, h('img', { src: './logo.png' }), h('span', {}, this.title)));
    }
    return s;
  }
  async showSpread(page, dir) {
    if (this.animating) return;
    const [l, rr] = this.spreadOf(page);
    const scale = this.spreadScale();
    const oldViews = [...this.views.values()];
    const oldL = this.spreadEl.querySelector('.slot.left .pdf-page');
    const oldR = this.spreadEl.querySelector('.slot.right .pdf-page');
    const oldLv = oldL && this.views.get(Number(oldL.dataset.page));
    const oldRv = oldR && this.views.get(Number(oldR.dataset.page));
    const snapUnder = dir > 0 ? oldLv?.snapshot() : dir < 0 ? oldRv?.snapshot() : null;
    const snapFront = dir > 0 ? oldRv?.snapshot() : dir < 0 ? oldLv?.snapshot() : null;

    const left = this.slot(l, scale, 'left');
    const right = this.slot(rr, scale, 'right');
    this.spreadEl.replaceChildren(left, right, h('i.ribbon'));
    this.spreadEl.classList.toggle('cover', l === 0);
    this.setCurrent(l || rr);
    const keep = new Set([l, rr]);
    for (const v of oldViews) if (!keep.has(v.num)) (v.release(), this.views.delete(v.num));
    const renders = [l, rr].filter(Boolean).map((n) => this.view(n).render());

    if (dir && snapFront) {
      this.animating = true;
      const back = dir > 0 ? l : rr;
      // keep old page visible underneath until the leaf passes over it
      const underSlot = dir > 0 ? left : right;
      const under = h('div.under', {}, snapUnder || h('div.blank-fill'));
      underSlot.append(under);
      await Promise.race([Promise.all(renders), new Promise((r) => setTimeout(r, 450))]);
      const backFace = back ? this.view(back).snapshot() : h('div.blank-fill');
      const leaf = h('div.leaf', { class: dir > 0 ? 'fwd' : 'bwd' }, h('div.face.front', {}, snapFront, h('i.shade')), h('div.face.back', {}, backFace, h('i.shade')));
      const target = dir > 0 ? right : left;
      leaf.style.width = target.offsetWidth + 'px';
      leaf.style.height = target.offsetHeight + 'px';
      this.spreadEl.append(leaf);
      requestAnimationFrame(() => requestAnimationFrame(() => leaf.classList.add('go')));
      const done = () => {
        leaf.remove();
        under.remove();
        this.animating = false;
      };
      leaf.addEventListener('transitionend', done, { once: true });
      setTimeout(() => this.animating && done(), 1100);
      setTimeout(() => under.remove(), 380);
    }
    // preload the next spread quietly
    this.preload([rr + 1, rr + 2]);
  }
  preload(nums) {
    clearTimeout(this.preloadT);
    this.preloadT = setTimeout(() => {
      for (const n of nums) {
        if (n < 1 || n > this.n) continue;
        this.pdf.getPage(n).catch(() => {});
      }
    }, 300);
  }

  // ----- Realistic 3D book (StPageFlip) -----
  setupFlip() {
    if (!this.stage.clientWidth || !this.stage.clientHeight) return void (this.needsLayout = true);
    const W = Math.max(200, this.stage.clientWidth - 90);
    const H = Math.max(200, this.stage.clientHeight - 60);
    const ratio = this.base.w / this.base.hgt;
    let ph = H;
    let pw = ph * ratio;
    if (pw * 2 > W) {
      pw = W / 2;
      ph = pw / ratio;
    }
    pw = Math.max(50, Math.floor(pw));
    ph = Math.max(50, Math.floor(ph));
    this.flipScale = pw / this.base.w;
    const holder = h('div.flip-holder');
    const book = h('div.flip-book');
    holder.append(book);
    this.stage.append(holder);
    const pages = [];
    for (let i = 1; i <= this.n; i++) {
      const v = this.view(i);
      v.setScale(this.flipScale);
      v.el.style.width = pw + 'px';
      v.el.style.height = ph + 'px';
      const pg = h('div.flip-page', { dataset: { density: i === 1 || i === this.n ? 'hard' : 'soft' } }, v.el);
      pages.push(pg);
    }
    this.flip = new PageFlip(book, {
      width: pw,
      height: ph,
      size: 'fixed',
      showCover: true,
      maxShadowOpacity: 0.45,
      drawShadow: true,
      flippingTime: 850,
      usePortrait: false,
      startPage: this.current - 1,
      autoSize: false,
      mobileScrollSupport: false,
      showPageCorners: true,
      disableFlipByClick: false,
    });
    this.flip.loadFromHTML(pages);
    this.flip.on('flip', (e) => {
      this.setCurrent(e.data + 1);
      this.renderAroundFlip();
    });
    this.renderAroundFlip();
  }
  renderAroundFlip() {
    const c = this.current;
    for (const v of this.views.values()) {
      if (Math.abs(v.num - c) <= 4) v.render();
      else if (Math.abs(v.num - c) > 10) v.release();
    }
  }

  // ---------- navigation ----------
  setCurrent(p) {
    if (!p) return;
    this.current = p;
    const frac = this.n > 1 ? (p - 1) / (this.n - 1) : 1;
    let label = `${String(p).padStart(2, '0')} / ${this.n}`;
    if (this.mode === 'spread') {
      const [l, r] = this.spreadOf(p);
      label = l && r ? `${l}–${r} / ${this.n}` : `${l || r} / ${this.n}`;
    }
    this.updateProgress(frac, label, undefined, String(p));
    const readTo = this.mode === 'spread' ? Math.max(...this.spreadOf(p)) : p;
    this.saveProgress({ progress: Math.min(1, readTo / this.n), position: p, lastOpened: Date.now() });
    this.ann.position = p;
    this.tracker?.pages(this.mode === 'spread' ? this.spreadOf(p).filter(Boolean) : [p]);
    this.onPageChange?.(p);
  }
  next() {
    if (this.mode === 'flip') return this.flip?.flipNext();
    if (this.mode === 'scroll') return this.stage.scrollBy({ top: this.stage.clientHeight * 0.9, behavior: 'smooth' });
    const [l, r] = this.spreadOf(this.current);
    const nxt = (r || l) + 1;
    if (nxt <= this.n) this.showSpread(nxt, 1);
  }
  prev() {
    if (this.mode === 'flip') return this.flip?.flipPrev();
    if (this.mode === 'scroll') return this.stage.scrollBy({ top: -this.stage.clientHeight * 0.9, behavior: 'smooth' });
    const [l] = this.spreadOf(this.current);
    if (l > 1) this.showSpread(l - 1, -1);
    else if (l === 0 || l === 1) {
      /* already at cover */
    }
  }
  goToPage(p, instant = false) {
    p = Math.min(Math.max(1, p), this.n);
    if (this.mode === 'scroll') {
      const v = this.views.get(p);
      if (v) this.stage.scrollTo({ top: v.el.offsetTop - 20, behavior: instant ? 'auto' : 'smooth' });
      this.setCurrent(p);
    } else if (this.mode === 'flip') {
      if (instant) this.flip?.turnToPage(p - 1);
      else this.flip?.flip(p - 1);
      this.setCurrent(p);
      this.renderAroundFlip();
    } else {
      const [l, r] = this.spreadOf(this.current);
      if (p === l || p === r) return;
      this.showSpread(p, instant ? 0 : p > this.current ? 1 : -1);
    }
  }
  goToFraction(f) {
    this.goToPage(Math.round(f * (this.n - 1)) + 1);
  }
  onSlider(f, commit) {
    const p = Math.round(f * (this.n - 1)) + 1;
    this.pageLabel.textContent = `${p} / ${this.n}`;
    if (commit) this.goToPage(p, true);
  }

  // ---------- selection & highlights ----------
  onMouseUp() {
    if (this.mode === 'flip' || this.tool === 'hand') return;
    setTimeout(() => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return;
      const text = sel.toString().replace(/\s+/g, ' ').trim();
      if (!text) return;
      const range = sel.getRangeAt(0);
      if (!this.stage.contains(range.commonAncestorContainer)) return;
      const parts = this.rangeToParts(range);
      if (!parts.length) return;
      const box = range.getBoundingClientRect();
      const make = (color) => {
        this.hlColor = color || this.hlColor;
        const hl = this.addHighlight({ parts, text, page: parts[0].page, color: this.hlColor });
        sel.removeAllRanges();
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
    }, 10);
  }
  rangeToParts(range) {
    const pages = [...this.stage.querySelectorAll('.pdf-page:not(.snap-page)')];
    const byPage = new Map();
    for (const r of range.getClientRects()) {
      if (r.width < 1 || r.height < 1) continue;
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const pg = pages.find((p) => {
        const b = p.getBoundingClientRect();
        return cx >= b.left && cx <= b.right && cy >= b.top && cy <= b.bottom;
      });
      if (!pg) continue;
      const b = pg.getBoundingClientRect();
      const n = Number(pg.dataset.page);
      if (!byPage.has(n)) byPage.set(n, []);
      byPage.get(n).push([(r.left - b.left) / b.width, (r.top - b.top) / b.height, r.width / b.width, r.height / b.height]);
    }
    return [...byPage.entries()].map(([page, rects]) => ({ page, rects: mergeRects(rects) }));
  }
  onClick(e) {
    if (performance.now() < (this.suppressClick || 0)) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    const pg = e.target.closest('.pdf-page');
    if (!pg || pg.classList.contains('snap-page')) return;
    const b = pg.getBoundingClientRect();
    const x = (e.clientX - b.left) / b.width;
    const y = (e.clientY - b.top) / b.height;
    const n = Number(pg.dataset.page);
    const hit = this.ann.highlights.find((hl) => hl.parts?.some((p) => p.page === n && p.rects.some(([rx, ry, rw, rh]) => x >= rx && x <= rx + rw && y >= ry && y <= ry + rh)));
    if (!hit) return;
    this.selectionPopover(
      { left: e.clientX - 10, width: 20, bottom: e.clientY + 6 },
      {
        existing: hit,
        text: hit.text,
        onColor: (c) => this.recolor(hit, c),
        onNote: () => this.editNote(hit),
        onCopy: () => navigator.clipboard.writeText(hit.text).then(() => toast('Texto copiado')),
      },
    );
  }
  renderHighlights() {
    for (const v of this.views.values()) if (v.rendered) v.renderHighlights();
  }
  goToHighlight(hl) {
    this.goToPage(hl.page || hl.parts?.[0]?.page || 1);
  }
  compareLoc(a, b) {
    return (a.page || 0) - (b.page || 0) || (a.parts?.[0]?.rects?.[0]?.[1] || 0) - (b.parts?.[0]?.rects?.[0]?.[1] || 0);
  }
  locLabel(x) {
    return `Página ${x.page}`;
  }
  currentBookmarkLoc() {
    if (!this.pdf) return null;
    return { page: this.current, label: `Página ${this.current}` };
  }
  sameBookmark(a, b) {
    if (this.mode === 'spread') {
      const s = this.spreadOf(b.page);
      return s.includes(a.page);
    }
    return a.page === b.page;
  }
  goToBookmark(b) {
    this.goToPage(b.page);
  }

  // ---------- outline / search ----------
  async getToc() {
    const outline = await this.pdf.getOutline().catch(() => null);
    if (!outline) return [];
    const map = async (list) =>
      Promise.all(
        list.map(async (o) => ({
          title: o.title,
          dest: o.dest,
          url: o.url,
          items: o.items?.length ? await map(o.items) : [],
        })),
      );
    return map(outline);
  }
  async goToTocItem(it) {
    if (it.url) return window.shelf.file.openExternal(it.url);
    try {
      let dest = it.dest;
      if (typeof dest === 'string') dest = await this.pdf.getDestination(dest);
      if (!dest) return;
      const ref = dest[0];
      const idx = typeof ref === 'object' ? await this.pdf.getPageIndex(ref) : ref;
      this.goToPage(idx + 1);
    } catch (e) {
      console.warn(e);
    }
  }
  async pageText(n) {
    if (this.textCache.has(n)) return this.textCache.get(n);
    const page = await this.pdf.getPage(n);
    const tc = await page.getTextContent();
    const text = tc.items.map((i) => i.str + (i.hasEOL ? ' ' : '')).join('');
    this.textCache.set(n, text);
    return text;
  }
  async search(q, add, token) {
    const ql = q.toLowerCase();
    for (let n = 1; n <= this.n; n++) {
      if (this.searchToken !== token) return;
      const text = await this.pageText(n);
      const low = text.toLowerCase();
      let i = low.indexOf(ql);
      const found = [];
      while (i !== -1 && found.length < 20) {
        found.push({ page: n, label: `Página ${n}`, excerpt: (i > 40 ? '…' : '') + text.slice(Math.max(0, i - 40), i + q.length + 60) + '…' });
        i = low.indexOf(ql, i + ql.length);
      }
      if (found.length) add(found);
      if (n % 25 === 0) await new Promise((r) => setTimeout(r));
    }
  }
  goToSearchHit(hit, q) {
    this.pendingMark = { page: hit.page, q: q.toLowerCase() };
    this.goToPage(hit.page);
    const v = this.views.get(hit.page);
    if (v?.rendered) this.onPageRendered(v);
  }
  onPageRendered(v) {
    if (this.ttsMark?.page === v.num) this.ttsApply();
    if (!this.pendingMark || this.pendingMark.page !== v.num) return;
    const q = this.pendingMark.q;
    for (const span of v.textEl.querySelectorAll('span')) {
      if (span.textContent.toLowerCase().includes(q)) span.classList.add('search-hit');
    }
    setTimeout(() => v.textEl.querySelectorAll('.search-hit').forEach((s) => s.classList.remove('search-hit')), 4000);
    this.pendingMark = null;
  }

  // ---------- read aloud ----------
  ttsFirst() {
    return this.ttsPage(this.current || 1);
  }
  async ttsPage(n) {
    for (; n <= this.n; n++) {
      const tc = await (await this.pdf.getPage(n)).getTextContent();
      let text = '';
      const ranges = [];
      let prevH = 0;
      for (const it of tc.items) {
        if (typeof it.str !== 'string') continue;
        // a change of font size (title → text) ends a sentence even without a period
        const hgt = Math.abs(it.transform?.[3] || it.height || 0);
        if (it.str.trim() && prevH && hgt && Math.abs(hgt - prevH) / prevH > 0.2 && text.trim() && !/[.!?…:;]\s*$/.test(text)) text = text.trimEnd() + '. ';
        if (it.str.trim() && hgt) prevH = hgt;
        ranges.push({ start: text.length, end: text.length + it.str.length, str: it.str });
        text += it.str + (it.hasEOL ? ' ' : '');
      }
      const sentences = sentencesOf(text);
      if (!sentences.length) continue;
      const page = n;
      return {
        sentences,
        show: (i) => {
          this.ttsMark = { page, s: sentences[i], ranges };
          const [l, r] = this.mode === 'spread' ? this.spreadOf(this.current) : [this.current, this.current];
          if (page !== l && page !== r && this.ttsShown !== page) this.goToPage(page);
          this.ttsShown = page;
          this.ttsApply();
        },
        clear: () => {
          this.ttsMark = null;
          this.ttsApply();
        },
        next: () => this.ttsPage(page + 1),
      };
    }
    return null;
  }
  /** Marks the text-layer spans of the sentence being read. */
  ttsApply() {
    this.root.querySelectorAll('.tts-hl').forEach((s) => s.classList.remove('tts-hl'));
    const m = this.ttsMark;
    const v = m && this.views.get(m.page);
    if (!v?.rendered) return;
    const spans = [...v.textEl.querySelectorAll('span')].filter((s) => !s.firstElementChild);
    let j = 0;
    let first = null;
    for (const r of m.ranges) {
      if (!r.str.trim()) continue;
      let k = j;
      while (k < spans.length && spans[k].textContent !== r.str) k++;
      if (k >= spans.length) continue;
      j = k + 1;
      if (r.end > m.s.start && r.start < m.s.end) {
        spans[k].classList.add('tts-hl');
        first ||= spans[k];
      }
    }
    if (first && this.mode === 'scroll') {
      const a = first.getBoundingClientRect();
      const b = this.stage.getBoundingClientRect();
      if (a.top < b.top + 40 || a.bottom > b.bottom - 120) this.stage.scrollBy({ top: a.top - b.top - b.height / 3, behavior: 'smooth' });
    }
  }

  // ---------- printing ----------
  printScopes() {
    return [
      { id: 'all', label: 'Documento inteiro', hint: `${this.n} ${this.n === 1 ? 'página' : 'páginas'}` },
      { id: 'current', label: 'Página atual', hint: `Página ${this.current}` },
      { id: 'range', label: 'Páginas específicas' },
    ];
  }
  /** Renders the chosen pages to images, one per printed sheet, at the PDF's own page size. */
  async printHtml(scope, progress) {
    const nums = scope.id === 'all' ? Array.from({ length: this.n }, (_, i) => i + 1) : scope.id === 'current' ? [this.current] : this.parseRange(scope.range, this.n);
    if (!nums.length) {
      toast('Indique as páginas, por exemplo: 1-5, 8', 'err', 3600);
      return null;
    }
    const dpi = nums.length > 200 ? 110 : 150;
    const imgs = [];
    let size = null;
    for (const [k, n] of nums.entries()) {
      progress?.(k + 1, nums.length);
      const page = await this.pdf.getPage(n);
      const vp1 = page.getViewport({ scale: 1 });
      size ||= { w: vp1.width, h: vp1.height };
      const vp = page.getViewport({ scale: dpi / 72 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(vp.width);
      canvas.height = Math.ceil(vp.height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, canvas, viewport: vp }).promise;
      imgs.push(`<div class="pg"><img src="${canvas.toDataURL('image/jpeg', 0.9)}"></div>`);
      canvas.width = canvas.height = 0;
      page.cleanup();
    }
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
      @page { size: ${size.w}pt ${size.h}pt; margin: 0 }
      html, body { margin: 0; padding: 0; background: #fff }
      .pg { width: ${size.w}pt; height: ${size.h}pt; display: flex; align-items: center; justify-content: center; overflow: hidden; break-after: page }
      .pg:last-child { break-after: auto }
      .pg img { max-width: 100%; max-height: 100%; display: block }
    </style></head><body>${imgs.join('')}</body></html>`;
    return { html, opts: { noMargins: true } };
  }

  destroy() {
    this.dead = true;
    this.speed?.close();
    this.tts.stop();
    this.tracker?.stop();
    this.ro?.disconnect();
    this.teardownMode();
    this.saveAnn.flush?.();
    this.pdf?.loadingTask?.destroy?.();
  }
}

/** Merge rectangles that sit on the same text line. */
function mergeRects(rects) {
  rects.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const out = [];
  for (const r of rects) {
    const last = out[out.length - 1];
    if (last && Math.abs(last[1] - r[1]) < r[3] * 0.5 && r[0] <= last[0] + last[2] + 0.01) {
      const x1 = Math.min(last[0], r[0]);
      const y1 = Math.min(last[1], r[1]);
      const x2 = Math.max(last[0] + last[2], r[0] + r[2]);
      const y2 = Math.max(last[1] + last[3], r[1] + r[3]);
      out[out.length - 1] = [x1, y1, x2 - x1, y2 - y1];
    } else out.push([...r]);
  }
  return out;
}
