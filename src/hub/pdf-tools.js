import { h, icon, toast, confirm, pathUtil, fmtSize, showMenu } from '../ui/ui.js';
import { pdfjsLib, PDF_OPTIONS } from '../lib/pdf.js';
import { actions } from '../lib/actions.js';
import { state, setSetting } from '../lib/state.js';

/**
 * PDF tools: one screen where pages from any number of PDFs and images are
 * put together, reordered, rotated and removed, and then saved as a PDF
 * (with a watermark and compression if asked), extracted or exported as
 * images, all without leaving the screen. What is on screen stays after a
 * save, so the work can go on.
 */

const IMG_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'];
const extOf = (p) => pathUtil.ext(p).replace(/^\./, '').toLowerCase();
const SRC_COLORS = ['#ef5d55', '#5b8def', '#3fb27f', '#e0a12b', '#a46be8', '#e86ba8', '#2bb3c0', '#8a6d4a'];
const THUMB_W = 150;
const COMPRESS = {
  none: { label: 'Sem compressão', sub: 'Mantém tudo como está' },
  light: { label: 'Leve', sub: 'Remove sobras, texto continua selecionável' },
  medium: { label: 'Média', sub: 'Páginas viram imagem (150 dpi)', dpi: 150, q: 0.72 },
  strong: { label: 'Forte', sub: 'Páginas viram imagem (96 dpi), arquivo bem menor', dpi: 96, q: 0.55 },
};
const PAGE_SIZES = { fit: 'Do tamanho da imagem', a4: 'A4', letter: 'Carta' };
const PT = { a4: [595.28, 841.89], letter: [612, 792] };

let seq = 0;
const uid = () => `p${++seq}`;

export class PdfTools {
  constructor(root, { paths = [] } = {}) {
    this.root = root;
    this.initial = paths;
    this.sources = new Map(); // id -> { id, name, path, kind, bytes, doc, url, w, h, color }
    this.pages = []; // { key, src, index, rot }
    this.sel = new Set();
    this.anchor = null; // the pages of the last cell clicked, for Shift+click
    this.collapsed = new Set(); // sources shown as one stack instead of page by page
    this.groups = []; // what each cell of the grid holds: { pages, start, stack }
    this.undo = [];
    this.redo = [];
    this.thumbs = new Map(); // key -> rendered (canvas data url)
    this.opts = { wm: false, wmText: 'CONFIDENCIAL', wmSize: 48, wmOpacity: 0.18, wmColor: '#d23c3c', wmAngle: 45, wmTiled: false, compress: 'light', imgFormat: 'png', imgDpi: 150, imgPage: 'fit' };
    this.dirty = false;
    this.build();
  }

  // ---------------------------------------------------------------- layout
  build() {
    this.root.classList.add('pdft');
    this.root.tabIndex = -1;
    const tb = (ic, label, fn, extra = {}) => h('button.pt-btn', { title: extra.title || label, onclick: fn, ...extra }, icon(ic), label ? h('span', {}, label) : null);
    this.selInfo = h('span.pt-selinfo');
    this.btnUndo = tb('Undo2', '', () => this.doUndo(), { title: 'Desfazer (Ctrl+Z)' });
    this.btnRedo = tb('Redo2', '', () => this.doRedo(), { title: 'Refazer (Ctrl+Y)' });
    this.btnFold = tb('ChevronsDownUp', 'Recolher', () => this.foldAll());
    this.top = h(
      'div.pt-top',
      {},
      h('div.pt-title', {}, icon('Layers'), h('b', {}, 'Ferramentas de PDF')),
      h('div.pt-group', {}, tb('FilePlus2', 'Adicionar PDF ou imagens', () => this.pickFiles())),
      h('div.pt-group', {}, this.btnUndo, this.btnRedo),
      (this.foldGroup = h('div.pt-group', {}, this.btnFold)),
      h(
        'div.pt-group.pt-pageops',
        {},
        tb('RotateCcw', '', () => this.rotate(-90), { title: 'Girar para a esquerda (Shift+R)' }),
        tb('RotateCw', '', () => this.rotate(90), { title: 'Girar para a direita (R)' }),
        tb('Trash2', '', () => this.remove(), { title: 'Remover páginas (Delete)' }),
        tb('ArrowDownUp', 'Ordenar', (e) => this.sortMenu(e.currentTarget)),
        tb('CopyPlus', '', () => this.duplicate(), { title: 'Duplicar páginas' }),
      ),
      h('div.pt-spacer'),
      this.selInfo,
    );
    this.grid = h('div.pt-grid');
    this.empty = h(
      'div.pt-empty',
      {},
      icon('Layers'),
      h('b', {}, 'Junte, organize e converta PDFs'),
      h('p', {}, 'Adicione PDFs e imagens (ou arraste para cá). As páginas aparecem aqui: arraste para mudar a ordem, gire, remova e salve, tudo nesta tela.'),
      h('button.btn.coral', { onclick: () => this.pickFiles() }, icon('FilePlus2'), 'Adicionar arquivos'),
    );
    this.files = h('div.pt-files');
    this.side = h('aside.pt-side');
    this.renderSide();
    this.main = h('div.pt-main', {}, this.files, this.grid, this.empty);
    this.root.replaceChildren(this.top, h('div.pt-body', {}, this.main, this.side));
    this.setupDrop();
    this.setupKeys();
    this.io = new IntersectionObserver((ents) => ents.forEach((e) => e.isIntersecting && this.drawThumb(e.target)), { root: this.main, rootMargin: '400px' });
    this.paint();
  }

  async load() {
    if (this.initial.length) await this.addFiles(this.initial, { record: false });
    this.root.focus();
  }

  // ---------------------------------------------------------------- side panel (what saving does)
  renderSide() {
    const o = this.opts;
    const set = (k, v, repaint = false) => {
      o[k] = v;
      if (repaint) this.paintWatermarks();
    };
    const num = (k, min, max, step, suffix = '') => {
      const out = h('span.pt-val', {}, o[k] + suffix);
      const r = h('input', { type: 'range', min, max, step, value: o[k], oninput: () => (set(k, Number(r.value), true), (out.textContent = r.value + suffix)) });
      return h('div.pt-range', {}, r, out);
    };
    const wmBody = h(
      'div.pt-wm',
      { style: { display: o.wm ? '' : 'none' } },
      h('label.pt-f', {}, h('span', {}, 'Texto'), h('input.input', { value: o.wmText, oninput: (e) => set('wmText', e.target.value, true) })),
      h('div.pt-f2', {}, h('label.pt-f', {}, h('span', {}, 'Tamanho'), num('wmSize', 12, 140, 2)), h('label.pt-f', {}, h('span', {}, 'Transparência'), (() => {
        const out = h('span.pt-val', {}, Math.round(o.wmOpacity * 100) + '%');
        const r = h('input', { type: 'range', min: 5, max: 80, step: 1, value: Math.round(o.wmOpacity * 100), oninput: () => (set('wmOpacity', Number(r.value) / 100, true), (out.textContent = r.value + '%')) });
        return h('div.pt-range', {}, r, out);
      })())),
      h(
        'div.pt-f2',
        {},
        h('label.pt-f', {}, h('span', {}, 'Cor'), h('input.pt-color', { type: 'color', value: o.wmColor, oninput: (e) => set('wmColor', e.target.value, true) })),
        h('label.pt-f', {}, h('span', {}, 'Ângulo'), h('select.select', { onchange: (e) => set('wmAngle', Number(e.target.value), true) }, [[45, 'Diagonal ↗'], [-45, 'Diagonal ↘'], [0, 'Horizontal'], [90, 'Vertical']].map(([v, l]) => h('option', { value: v, selected: o.wmAngle === v }, l)))),
      ),
      h('label.pt-check', {}, h('input', { type: 'checkbox', checked: o.wmTiled, onchange: (e) => set('wmTiled', e.target.checked, true) }), 'Repetir pela página toda'),
    );
    const wmToggle = h('label.pt-switch', {}, h('input', { type: 'checkbox', checked: o.wm, onchange: (e) => ((o.wm = e.target.checked), (wmBody.style.display = o.wm ? '' : 'none'), this.paintWatermarks()) }), h('span', {}, "Adicionar marca d'água"));
    const comp = h(
      'div.pt-radios',
      {},
      Object.entries(COMPRESS).map(([k, c]) =>
        h('label.pt-radio', {}, h('input', { type: 'radio', name: 'pt-comp', value: k, checked: o.compress === k, onchange: () => set('compress', k) }), h('span', {}, h('b', {}, c.label), h('small', {}, c.sub))),
      ),
    );
    this.saveInfo = h('div.pt-saveinfo');
    // options scroll; the buttons stay at the bottom, also on small screens
    const opts = h('div.pt-opts');
    this.side.replaceChildren(opts);
    opts.append(
      h('div.pt-sec', {}, h('div.pt-h', {}, icon('Stamp'), "Marca d'água"), wmToggle, wmBody),
      h('div.pt-sec', {}, h('div.pt-h', {}, icon('FileArchive'), 'Compressão'), comp),
      h(
        'div.pt-sec',
        {},
        h('div.pt-h', {}, icon('Image'), 'Imagens'),
        h('div.pt-f2', {}, h('label.pt-f', {}, h('span', {}, 'Formato'), h('select.select', { onchange: (e) => set('imgFormat', e.target.value) }, h('option', { value: 'png', selected: o.imgFormat === 'png' }, 'PNG'), h('option', { value: 'jpg', selected: o.imgFormat === 'jpg' }, 'JPG'))), h('label.pt-f', {}, h('span', {}, 'Qualidade'), h('select.select', { onchange: (e) => set('imgDpi', Number(e.target.value)) }, [[96, 'Tela (96 dpi)'], [150, 'Boa (150 dpi)'], [300, 'Impressão (300 dpi)']].map(([v, l]) => h('option', { value: v, selected: o.imgDpi === v }, l))))),
        h('label.pt-f', {}, h('span', {}, 'Página das imagens adicionadas'), h('select.select', { onchange: (e) => set('imgPage', e.target.value) }, Object.entries(PAGE_SIZES).map(([v, l]) => h('option', { value: v, selected: o.imgPage === v }, l)))),
      ),
    );
    this.side.append(
      h(
        'div.pt-actions',
        {},
        this.saveInfo,
        h('button.btn.coral.pt-save', { onclick: () => this.savePdf() }, icon('Save'), 'Salvar PDF…'),
        h('div.pt-act2', {}, h('button.btn', { onclick: () => this.savePdf({ onlySel: true }), title: 'Salva só as páginas selecionadas num PDF novo' }, icon('FileOutput'), 'Extrair seleção'), h('button.btn', { onclick: () => this.exportImages(), title: 'Salva as páginas (ou só as selecionadas) como PNG ou JPG' }, icon('Images'), 'Salvar como imagens')),
      ),
    );
  }

  // ---------------------------------------------------------------- files
  async pickFiles() {
    const files = await window.shelf.dialog.open('pdfimg', true);
    if (files.length) await this.addFiles(files);
  }

  async addFiles(paths, { at = null, record = true } = {}) {
    const ok = paths.filter((p) => p.toLowerCase().endsWith('.pdf') || IMG_EXT.includes(extOf(p)));
    if (!ok.length) return toast('Adicione arquivos PDF ou imagens (PNG, JPG, WEBP…)', 'info');
    if (record) this.snapshot();
    const added = [];
    for (const p of ok) {
      try {
        const src = await this.loadSource(p);
        if (src.kind === 'pdf' && state.settings.pdftoolsFold) this.collapsed.add(src.id);
        if (src.kind === 'pdf') for (let i = 0; i < src.count; i++) added.push({ key: uid(), src: src.id, index: i, rot: 0 });
        else added.push({ key: uid(), src: src.id, index: null, rot: 0 });
      } catch (e) {
        console.error(e);
        toast(`Não consegui abrir ${pathUtil.basename(p)}: ${/password/i.test(e?.message) ? 'o PDF tem senha' : e?.message || e}`, 'err', 5000);
      }
    }
    if (!added.length) return;
    const pos = at ?? this.pages.length;
    this.pages.splice(pos, 0, ...added);
    this.sel = new Set();
    this.dirty = true;
    this.paint();
    toast(`${added.length} ${added.length === 1 ? 'página adicionada' : 'páginas adicionadas'}`);
  }

  async loadSource(p) {
    const bytes = new Uint8Array(await window.shelf.file.read(p));
    const id = `s${this.sources.size + 1}${Date.now() % 1000}`;
    const color = SRC_COLORS[this.sources.size % SRC_COLORS.length];
    const name = pathUtil.basename(p);
    if (p.toLowerCase().endsWith('.pdf')) {
      const doc = await pdfjsLib.getDocument({ data: bytes.slice(), ...PDF_OPTIONS }).promise;
      const src = { id, name, path: p, kind: 'pdf', bytes, doc, count: doc.numPages, color, sizes: [] };
      this.sources.set(id, src);
      return src;
    }
    const mime = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' }[extOf(p)];
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    const img = await loadImage(url);
    const src = { id, name, path: p, kind: 'image', bytes, mime, url, img, w: img.naturalWidth, h: img.naturalHeight, count: 1, color };
    this.sources.set(id, src);
    return src;
  }

  // ---------------------------------------------------------------- grid
  paint() {
    this.io.disconnect();
    const has = this.pages.length > 0;
    this.empty.style.display = has ? 'none' : '';
    this.grid.style.display = has ? '' : 'none';
    // the files in use, with their colour
    const used = new Map();
    for (const p of this.pages) used.set(p.src, (used.get(p.src) || 0) + 1);
    this.files.replaceChildren(
      ...[...used.entries()].map(([id, n]) => {
        const s = this.sources.get(id);
        return h('span.pt-file', { title: s.path, onclick: () => this.selectSource(id) }, h('i', { style: { background: s.color } }), s.name, h('small', {}, `${n} ${n === 1 ? 'pág.' : 'págs.'}`), n > 1 ? this.foldButton(id) : null);
      }),
    );
    this.groups = this.group();
    this.grid.replaceChildren(...this.groups.map((g) => this.cell(g)));
    this.grid.querySelectorAll('.pt-cell').forEach((c) => this.io.observe(c));
    this.updateBar();
  }

  // ---------------------------------------------------------------- collapsed files
  /**
   * The cells to show. A collapsed file becomes one stack for each run of its pages that
   * are together, so the order on screen is always the order of the PDF being made.
   */
  group() {
    const out = [];
    this.pages.forEach((p, i) => {
      const last = out[out.length - 1];
      if (last && this.collapsed.has(p.src) && last.pages[0].src === p.src) last.pages.push(p);
      else out.push({ pages: [p], start: i });
    });
    for (const g of out) g.stack = g.pages.length > 1;
    return out;
  }
  /** Files with more than one page: the ones that can be collapsed. */
  foldable() {
    const n = new Map();
    for (const p of this.pages) n.set(p.src, (n.get(p.src) || 0) + 1);
    return [...n].filter(([, c]) => c > 1).map(([id]) => id);
  }
  fold(id, on = !this.collapsed.has(id)) {
    this.collapsed[on ? 'add' : 'delete'](id);
    this.paint();
    const g = this.groups.findIndex((x) => x.pages[0].src === id);
    this.grid.children[g]?.scrollIntoView({ block: 'nearest' });
  }
  /** Collapses every file, or expands them when all are collapsed; files added later follow it. */
  foldAll() {
    const ids = this.foldable();
    if (!ids.length) return;
    const on = !ids.every((id) => this.collapsed.has(id));
    ids.forEach((id) => this.collapsed[on ? 'add' : 'delete'](id));
    setSetting({ pdftoolsFold: on });
    this.paint();
    this.main.scrollTop = 0;
  }
  foldButton(id) {
    const on = this.collapsed.has(id);
    return h('button.pt-fold', { title: on ? 'Expandir as páginas' : 'Recolher as páginas', 'aria-expanded': String(!on), onclick: (e) => (e.stopPropagation(), this.fold(id)) }, icon(on ? 'ChevronsUpDown' : 'ChevronsDownUp'));
  }

  cell(g) {
    const p = g.pages[0];
    const keys = g.pages.map((x) => x.key);
    const s = this.sources.get(p.src);
    const holder = h('div.pt-thumb');
    const c = h(
      'div.pt-cell',
      {
        dataset: { key: p.key },
        class: g.stack ? 'pt-stack' : '',
        draggable: 'true',
        onclick: (e) => this.clickCell(e, keys),
        ondblclick: () => (g.stack ? this.fold(p.src, false) : this.preview(p)),
      },
      holder,
      g.stack ? h('button.pt-open', { title: 'Mostrar as páginas (clique duplo)', onclick: (e) => (e.stopPropagation(), this.fold(p.src, false)) }, icon('ChevronsUpDown'), `${keys.length} páginas`) : null,
      h('div.pt-tag', {}, h('i', { style: { background: s.color } }), h('b', {}, g.stack ? `${g.start + 1}–${g.start + keys.length}` : g.start + 1), h('small', { title: s.name }, g.stack ? short(s.name) : s.kind === 'pdf' ? `${short(s.name)} · p. ${p.index + 1}` : short(s.name))),
      h(
        'div.pt-hover',
        {},
        h('button', { title: g.stack ? 'Girar todas' : 'Girar', onclick: (e) => (e.stopPropagation(), this.rotate(90, keys)) }, icon('RotateCw')),
        h('button', { title: g.stack ? 'Remover todas' : 'Remover', onclick: (e) => (e.stopPropagation(), this.remove(keys)) }, icon('Trash2')),
      ),
    );
    c.addEventListener('dragstart', (e) => this.dragStart(e, keys));
    const cached = this.thumbs.get(thumbKey(p));
    if (cached) this.fillThumb(holder, cached, p);
    this.paintWatermark(holder);
    this.markSel(c, g);
    return c;
  }

  async drawThumb(cell) {
    this.io.unobserve(cell);
    const p = this.pages.find((x) => x.key === cell.dataset.key);
    if (!p) return;
    const k = thumbKey(p);
    const holder = cell.querySelector('.pt-thumb');
    if (holder.querySelector('img')) return;
    let url = this.thumbs.get(k);
    if (!url) {
      const s = this.sources.get(p.src);
      if (s.kind === 'image') url = s.url;
      else {
        try {
          const page = await s.doc.getPage(p.index + 1);
          const vp1 = page.getViewport({ scale: 1 });
          const scale = (THUMB_W * 2) / Math.max(vp1.width, vp1.height) * 1.3;
          const vp = page.getViewport({ scale });
          const cv = document.createElement('canvas');
          cv.width = Math.ceil(vp.width);
          cv.height = Math.ceil(vp.height);
          const ctx = cv.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, cv.width, cv.height);
          await page.render({ canvasContext: ctx, canvas: cv, viewport: vp }).promise;
          url = cv.toDataURL('image/jpeg', 0.8);
        } catch (e) {
          console.warn(e);
          return;
        }
      }
      this.thumbs.set(k, url);
    }
    this.fillThumb(holder, url, p);
  }

  fillThumb(holder, url, p) {
    holder.querySelector('img')?.remove();
    const img = h('img', { src: url, draggable: false });
    img.style.transform = `rotate(${p.rot}deg)`;
    holder.classList.toggle('sideways', p.rot % 180 !== 0);
    holder.prepend(img);
  }

  paintWatermarks() {
    this.grid.querySelectorAll('.pt-thumb').forEach((t) => this.paintWatermark(t));
  }
  paintWatermark(holder) {
    holder.querySelector('.pt-wmark')?.remove();
    const o = this.opts;
    if (!o.wm || !o.wmText.trim()) return;
    const n = o.wmTiled ? 9 : 1;
    const mk = h('div.pt-wmark', { class: o.wmTiled ? 'tiled' : '' }, ...Array.from({ length: n }, () => h('span', {}, o.wmText)));
    mk.style.setProperty('--wm-size', `${Math.max(6, o.wmSize * 0.22)}px`);
    mk.style.setProperty('--wm-op', o.wmOpacity);
    mk.style.setProperty('--wm-color', o.wmColor);
    mk.style.setProperty('--wm-angle', `${-o.wmAngle}deg`);
    holder.append(mk);
  }

  updateBar() {
    const n = this.sel.size;
    const total = this.pages.length;
    this.selInfo.textContent = total ? (n ? `${n} de ${total} ${total === 1 ? 'página selecionada' : 'páginas selecionadas'}` : `${total} ${total === 1 ? 'página' : 'páginas'} · clique para selecionar`) : '';
    this.top.querySelector('.pt-pageops').classList.toggle('disabled', !total);
    const files = this.foldable();
    const folded = files.length > 0 && files.every((id) => this.collapsed.has(id));
    this.foldGroup.classList.toggle('disabled', !files.length);
    this.btnFold.title = folded ? 'Expandir todos os arquivos em páginas' : 'Recolher cada arquivo num só item';
    this.btnFold.replaceChildren(icon(folded ? 'ChevronsUpDown' : 'ChevronsDownUp'), h('span', {}, folded ? 'Expandir' : 'Recolher'));
    this.btnUndo.disabled = !this.undo.length;
    this.btnRedo.disabled = !this.redo.length;
  }

  // ---------------------------------------------------------------- selection
  /** `cell`: the keys of the cell clicked (one page, or all those of a stack). */
  clickCell(e, cell) {
    const keys = this.pages.map((p) => p.key);
    const all = cell.every((k) => this.sel.has(k));
    if (e.shiftKey && this.anchor) {
      const at = [...this.anchor, ...cell].map((k) => keys.indexOf(k)).filter((i) => i >= 0);
      if (!(e.ctrlKey || e.metaKey)) this.sel.clear();
      keys.slice(Math.min(...at), Math.max(...at) + 1).forEach((k) => this.sel.add(k));
    } else if (e.ctrlKey || e.metaKey) {
      cell.forEach((k) => this.sel[all ? 'delete' : 'add'](k));
      this.anchor = cell;
    } else {
      const only = all && this.sel.size === cell.length;
      this.sel = new Set(only ? [] : cell);
      this.anchor = cell;
    }
    this.paintSel();
  }
  paintSel() {
    [...this.grid.children].forEach((c, i) => this.markSel(c, this.groups[i]));
    this.updateBar();
  }
  /** A stack with only some of its pages selected gets its own look. */
  markSel(c, g) {
    const n = g.pages.filter((p) => this.sel.has(p.key)).length;
    c.classList.toggle('sel', n === g.pages.length);
    c.classList.toggle('part', n > 0 && n < g.pages.length);
  }
  selectSource(id) {
    this.sel = new Set(this.pages.filter((p) => p.src === id).map((p) => p.key));
    this.paintSel();
  }
  /** The pages an action applies to: the selection, or all of them. */
  targets(keys) {
    return keys || (this.sel.size ? [...this.sel] : this.pages.map((p) => p.key));
  }

  // ---------------------------------------------------------------- page actions
  snapshot() {
    this.undo.push(this.pages.map((p) => ({ ...p })));
    if (this.undo.length > 80) this.undo.shift();
    this.redo = [];
  }
  doUndo() {
    if (!this.undo.length) return;
    this.redo.push(this.pages.map((p) => ({ ...p })));
    this.pages = this.undo.pop();
    this.dirty = true;
    this.paint();
  }
  doRedo() {
    if (!this.redo.length) return;
    this.undo.push(this.pages.map((p) => ({ ...p })));
    this.pages = this.redo.pop();
    this.dirty = true;
    this.paint();
  }
  rotate(deg, keys) {
    const ks = new Set(this.targets(keys));
    if (!ks.size) return;
    this.snapshot();
    for (const p of this.pages) if (ks.has(p.key)) p.rot = (((p.rot + deg) % 360) + 360) % 360;
    this.dirty = true;
    // only the images turn; no need to draw again
    for (const p of this.pages) {
      if (!ks.has(p.key)) continue;
      const holder = this.grid.querySelector(`.pt-cell[data-key="${p.key}"] .pt-thumb`);
      const img = holder?.querySelector('img');
      if (img) {
        img.style.transform = `rotate(${p.rot}deg)`;
        holder.classList.toggle('sideways', p.rot % 180 !== 0);
      }
    }
    this.updateBar();
  }
  async remove(keys) {
    const ks = new Set(keys || [...this.sel]);
    if (!ks.size) return toast('Selecione as páginas que quer remover', 'info');
    if (ks.size === this.pages.length && !(await confirm('Remover todas as páginas?', 'A tela fica vazia. Dá para desfazer com Ctrl+Z.', { ok: 'Remover', danger: true }))) return;
    this.snapshot();
    this.pages = this.pages.filter((p) => !ks.has(p.key));
    ks.forEach((k) => this.sel.delete(k));
    this.dirty = true;
    this.paint();
  }
  duplicate() {
    const ks = new Set(this.targets());
    if (!ks.size) return;
    this.snapshot();
    const out = [];
    // a page is followed by its copy; a whole stack, by a copy of the whole stack
    for (const g of this.groups) {
      const copy = g.pages.filter((p) => ks.has(p.key));
      if (copy.length === g.pages.length) out.push(...g.pages, ...copy.map((p) => ({ ...p, key: uid() })));
      else for (const p of g.pages) out.push(p, ...(ks.has(p.key) ? [{ ...p, key: uid() }] : []));
    }
    this.pages = out;
    this.dirty = true;
    this.paint();
  }
  sortMenu(anchor) {
    const apply = (fn) => {
      this.snapshot();
      this.pages = fn(this.pages);
      this.dirty = true;
      this.paint();
    };
    const order = [...this.sources.keys()];
    showMenu(anchor, [
      { label: 'Inverter a ordem', icon: 'ArrowDownUp', onClick: () => apply((ps) => [...ps].reverse()) },
      { label: 'Por arquivo e número da página', icon: 'ListOrdered', onClick: () => apply((ps) => [...ps].sort((a, b) => order.indexOf(a.src) - order.indexOf(b.src) || (a.index ?? 0) - (b.index ?? 0))) },
      { label: 'Por nome do arquivo', icon: 'ArrowDownAZ', onClick: () => apply((ps) => [...ps].sort((a, b) => this.sources.get(a.src).name.localeCompare(this.sources.get(b.src).name, 'pt-BR', { numeric: true }) || (a.index ?? 0) - (b.index ?? 0))) },
      { sep: true },
      { label: 'Intercalar frente e verso', icon: 'Shuffle', hint: '', onClick: () => apply(interleave) },
    ]);
  }

  // ---------------------------------------------------------------- drag to reorder (and files dropped in)
  dragStart(e, cell) {
    if (!cell.every((k) => this.sel.has(k))) {
      this.sel = new Set(cell);
      this.paintSel();
    }
    this.dragging = [...this.sel];
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/x-pt-pages', '1');
    requestAnimationFrame(() => this.dragging?.forEach((k) => this.grid.querySelector(`.pt-cell[data-key="${k}"]`)?.classList.add('ghost')));
  }
  /** The cell a drop goes before (the number of cells = at the end). */
  dropIndex(e) {
    const cells = [...this.grid.querySelectorAll('.pt-cell')];
    let best = cells.length;
    let bestD = Infinity;
    cells.forEach((c, i) => {
      const r = c.getBoundingClientRect();
      if (e.clientY < r.top - 12 || e.clientY > r.bottom + 12) return;
      const mid = r.left + r.width / 2;
      const d = Math.abs(e.clientX - mid);
      if (d < bestD) {
        bestD = d;
        best = e.clientX < mid ? i : i + 1;
      }
    });
    return best;
  }
  showMarker(i) {
    const cells = this.grid.querySelectorAll('.pt-cell');
    cells.forEach((c) => c.classList.remove('ins-before', 'ins-after'));
    if (i == null) return;
    if (i < cells.length) cells[i].classList.add('ins-before');
    else cells[cells.length - 1]?.classList.add('ins-after');
  }
  setupDrop() {
    const isFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
    this.root.addEventListener('dragover', (e) => {
      if (!this.dragging && !isFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = this.dragging ? 'move' : 'copy';
      this.root.classList.toggle('drop-files', !this.dragging);
      this.showMarker(this.pages.length ? this.dropIndex(e) : null);
      // scroll near the edges
      const r = this.main.getBoundingClientRect();
      if (e.clientY < r.top + 60) this.main.scrollTop -= 14;
      else if (e.clientY > r.bottom - 60) this.main.scrollTop += 14;
    });
    this.root.addEventListener('dragleave', (e) => {
      if (!this.root.contains(e.relatedTarget)) {
        this.root.classList.remove('drop-files');
        this.showMarker(null);
      }
    });
    this.root.addEventListener('dragend', () => this.endDrag());
    this.root.addEventListener('drop', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const at = this.pages.length ? this.groups[this.dropIndex(e)]?.start ?? this.pages.length : null;
      this.root.classList.remove('drop-files');
      this.showMarker(null);
      if (this.dragging) {
        const moving = new Set(this.dragging);
        const before = this.pages.slice(0, at).filter((p) => !moving.has(p.key)).length;
        const keep = this.pages.filter((p) => !moving.has(p.key));
        const moved = this.pages.filter((p) => moving.has(p.key));
        this.endDrag();
        keep.splice(before, 0, ...moved);
        if (keep.every((p, i) => p === this.pages[i])) return;
        this.snapshot();
        this.pages = keep;
        this.dirty = true;
        this.paint();
        return;
      }
      const paths = [...e.dataTransfer.files].map((f) => window.shelf.file.pathFor(f)).filter(Boolean);
      if (paths.length) await this.addFiles(paths, { at });
    });
  }
  endDrag() {
    this.dragging = null;
    this.grid.querySelectorAll('.ghost').forEach((c) => c.classList.remove('ghost'));
    this.showMarker(null);
  }

  setupKeys() {
    this.root.addEventListener('keydown', (e) => {
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
      const k = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      if (mod && k === 'a') (e.preventDefault(), (this.sel = new Set(this.pages.map((p) => p.key))), this.paintSel());
      else if (mod && k === 'z' && !e.shiftKey) (e.preventDefault(), this.doUndo());
      else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) (e.preventDefault(), this.doRedo());
      else if (mod && k === 's') (e.preventDefault(), this.savePdf());
      else if (!mod && (e.key === 'Delete' || e.key === 'Backspace')) (e.preventDefault(), this.remove());
      else if (!mod && k === 'r') (e.preventDefault(), this.rotate(e.shiftKey ? -90 : 90));
      else if (e.key === 'Escape' && this.sel.size) (this.sel.clear(), this.paintSel());
    });
    this.root.addEventListener('pointerdown', (e) => {
      if (e.target === this.grid || e.target === this.main) {
        this.sel.clear();
        this.paintSel();
      }
      if (!/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) setTimeout(() => this.root.contains(document.activeElement) || this.root.focus({ preventScroll: true }), 0);
    });
  }

  async preview(p) {
    const s = this.sources.get(p.src);
    const box = h('div.pt-preview', { onclick: () => box.remove() }, h('div.spinner'));
    document.body.append(box);
    let url = s.url;
    if (s.kind === 'pdf') {
      const cv = await this.renderPage(p, 2 * Math.min(1.6, (innerHeight - 80) / 842), { rotate: false });
      url = cv.toDataURL('image/jpeg', 0.9);
    }
    const img = h('img', { src: url });
    img.style.transform = `rotate(${p.rot}deg)`;
    box.replaceChildren(img, h('div.pt-preview-tip', {}, 'Clique para fechar'));
  }

  // ---------------------------------------------------------------- rendering a page (images, compression)
  /** Draws a page into a canvas at `scale` (1 = 72 dpi), turned as it is on screen. */
  async renderPage(p, scale, { rotate = true } = {}) {
    const s = this.sources.get(p.src);
    const cv = document.createElement('canvas');
    const ctx = cv.getContext('2d');
    if (s.kind === 'pdf') {
      const page = await s.doc.getPage(p.index + 1);
      const vp = page.getViewport({ scale, rotation: (page.rotate + (rotate ? p.rot : 0)) % 360 });
      cv.width = Math.max(1, Math.round(vp.width));
      cv.height = Math.max(1, Math.round(vp.height));
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, cv.width, cv.height);
      await page.render({ canvasContext: ctx, canvas: cv, viewport: vp }).promise;
      return cv;
    }
    const [pw, ph] = this.imagePageSize(s);
    const side = rotate && p.rot % 180 !== 0;
    cv.width = Math.round((side ? ph : pw) * scale);
    cv.height = Math.round((side ? pw : ph) * scale);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.translate(cv.width / 2, cv.height / 2);
    if (rotate) ctx.rotate((p.rot * Math.PI) / 180);
    const box = this.imageBox(s, pw * scale, ph * scale);
    ctx.drawImage(s.img, box.x - (pw * scale) / 2, box.y - (ph * scale) / 2, box.w, box.h);
    return cv;
  }
  /** Page size in points for an image: its own size (at 96 dpi, at most A4-ish) or a paper size. */
  imagePageSize(s) {
    const o = this.opts.imgPage;
    if (PT[o]) return s.w > s.h ? [PT[o][1], PT[o][0]] : PT[o];
    let w = (s.w * 72) / 96;
    let hh = (s.h * 72) / 96;
    const k = Math.min(1, 1190 / Math.max(w, hh));
    return [w * k, hh * k];
  }
  /** Where the image sits on its page (fit with a margin on paper sizes). */
  imageBox(s, pw, ph) {
    if (!PT[this.opts.imgPage]) return { x: 0, y: 0, w: pw, h: ph };
    const m = Math.min(pw, ph) * 0.05;
    const k = Math.min((pw - 2 * m) / s.w, (ph - 2 * m) / s.h);
    const w = s.w * k;
    const hh = s.h * k;
    return { x: (pw - w) / 2, y: (ph - hh) / 2, w, h: hh };
  }

  // ---------------------------------------------------------------- saving
  async buildPdf(list, progress) {
    const { PDFDocument, degrees, rgb, StandardFonts } = await import('pdf-lib');
    const out = await PDFDocument.create();
    const comp = COMPRESS[this.opts.compress];
    const loaded = new Map();
    const lib = async (s) => {
      if (!loaded.has(s.id)) loaded.set(s.id, await PDFDocument.load(s.bytes, { ignoreEncryption: true, updateMetadata: false }));
      return loaded.get(s.id);
    };
    let i = 0;
    for (const p of list) {
      progress?.(++i, list.length);
      const s = this.sources.get(p.src);
      if (comp.dpi) {
        // compressed: the page becomes a JPEG of itself
        const cv = await this.renderPage(p, comp.dpi / 72);
        const jpg = await out.embedJpg(await canvasBytes(cv, 'image/jpeg', comp.q));
        const w = (cv.width * 72) / comp.dpi;
        const hh = (cv.height * 72) / comp.dpi;
        const page = out.addPage([w, hh]);
        page.drawImage(jpg, { x: 0, y: 0, width: w, height: hh });
        continue;
      }
      if (s.kind === 'pdf') {
        const src = await lib(s);
        const [page] = await out.copyPages(src, [p.index]);
        out.addPage(page);
        if (p.rot) page.setRotation(degrees((page.getRotation().angle + p.rot) % 360));
      } else {
        const img = await this.embedImage(out, s);
        const [pw, ph] = this.imagePageSize(s);
        const page = out.addPage([pw, ph]);
        const b = this.imageBox(s, pw, ph);
        page.drawImage(img, { x: b.x, y: ph - b.y - b.h, width: b.w, height: b.h });
        if (p.rot) page.setRotation(degrees(p.rot));
      }
    }
    if (this.opts.wm && this.opts.wmText.trim()) await this.stamp(out, { degrees, rgb, StandardFonts });
    out.setProducer('InkShelf');
    out.setCreator('InkShelf');
    return out.save({ useObjectStreams: this.opts.compress !== 'none' });
  }

  async embedImage(out, s) {
    if (s.mime === 'image/png') return out.embedPng(s.bytes);
    if (s.mime === 'image/jpeg') return out.embedJpg(s.bytes);
    // webp, gif, bmp: through a canvas
    const cv = document.createElement('canvas');
    cv.width = s.w;
    cv.height = s.h;
    cv.getContext('2d').drawImage(s.img, 0, 0);
    return out.embedPng(await canvasBytes(cv, 'image/png'));
  }

  /** Watermark text on every page, as it is seen (page rotation taken into account). */
  async stamp(out, { degrees, rgb, StandardFonts }) {
    const o = this.opts;
    const font = await out.embedFont(StandardFonts.HelveticaBold);
    const text = winAnsi(o.wmText.trim());
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(o.wmColor.slice(i, i + 2), 16) / 255);
    // the page's own drawing in q … Q: scans often leave settings behind
    // (invisible OCR text, a scale) that would hide or move the watermark
    const q = out.context.register(out.context.stream('q\n'));
    const Q = out.context.register(out.context.stream('\nQ\n'));
    for (const page of out.getPages()) {
      page.node.wrapContentStreams(q, Q);
      const box = page.getCropBox();
      const rot = page.getRotation().angle % 360;
      const size = o.wmSize * (Math.min(box.width, box.height) / 595);
      const tw = font.widthOfTextAtSize(text, size);
      const th = font.heightAtSize(size, { descender: false });
      const ang = o.wmAngle + rot;
      const t = (ang * Math.PI) / 180;
      const at = (cx, cy) => {
        // centre of the text on (cx, cy): pdf-lib turns around the start of the baseline
        const x = cx - (tw / 2) * Math.cos(t) + (th / 2) * Math.sin(t);
        const y = cy - (tw / 2) * Math.sin(t) - (th / 2) * Math.cos(t);
        page.drawText(text, { x, y, size, font, color: rgb(r, g, b), opacity: o.wmOpacity, rotate: degrees(ang) });
      };
      if (o.wmTiled) {
        const stepX = Math.max(tw * 0.9, 120) * 1.15;
        const stepY = Math.max(size * 4, 90);
        for (let y = box.y - stepY; y < box.y + box.height + stepY; y += stepY)
          for (let x = box.x - stepX, row = Math.round(y / stepY); x < box.x + box.width + stepX; x += stepX) at(x + (row % 2) * (stepX / 2), y);
      } else at(box.x + box.width / 2, box.y + box.height / 2);
    }
  }

  defaultName(suffix = '') {
    // named after the first PDF (images come with names like IMG_2031)
    const used = [...new Set(this.pages.map((p) => p.src))].map((id) => this.sources.get(id)).sort((a, b) => (a.kind === 'pdf' ? 0 : 1) - (b.kind === 'pdf' ? 0 : 1));
    const base = used.length === 1 ? pathUtil.stem(used[0].name) : used.length ? `${pathUtil.stem(used[0].name)} e outros` : 'Documento';
    return `${base}${suffix}.pdf`;
  }

  async savePdf({ onlySel = false } = {}) {
    if (!this.pages.length) return toast('Adicione um PDF ou imagens primeiro', 'info');
    const list = onlySel ? this.pages.filter((p) => this.sel.has(p.key)) : this.pages;
    if (onlySel && !list.length) return toast('Selecione as páginas que quer extrair', 'info');
    const first = this.sources.get(list[0].src);
    const suffix = onlySel ? ` (páginas ${rangeLabel(list.map((p) => this.pages.indexOf(p) + 1))})` : this.sources.size > 1 ? '' : ' (editado)';
    const def = first?.path ? pathUtil.join(pathUtil.dirname(first.path), this.defaultName(suffix)) : this.defaultName(suffix);
    const target = await window.shelf.dialog.save({ defaultPath: this.lastSaved && !onlySel ? this.lastSaved : def, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (!target) return;
    const btns = this.side.querySelectorAll('button');
    btns.forEach((b) => (b.disabled = true));
    const note = toast(h('span', {}, 'Montando o PDF…'), 'info', 600000);
    try {
      const bytes = await this.buildPdf(list, (i, n) => (note.lastChild.textContent = `Montando o PDF… página ${i} de ${n}`));
      // overwriting a file that is open here: its pages are already read
      await window.shelf.file.writeBinary(target, bytes);
      const before = list.reduce((acc, p) => acc.add(p.src), new Set());
      const inSize = [...before].reduce((n, id) => n + this.sources.get(id).bytes.length, 0);
      note.remove();
      if (!onlySel) {
        this.lastSaved = target;
        this.dirty = false;
      }
      this.saveInfo.replaceChildren(icon('CircleCheck'), h('span', {}, h('b', {}, pathUtil.basename(target)), h('small', {}, `${list.length} ${list.length === 1 ? 'página' : 'páginas'} · ${fmtSize(bytes.length)}${before.size === 1 && inSize ? ` (original: ${fmtSize(inSize)})` : ''}`)));
      const t = toast(
        h('span', {}, `PDF salvo (${fmtSize(bytes.length)})  `, h('button.toast-act', { onclick: () => (t.remove(), actions.openPath(target)) }, 'Abrir'), ' ', h('button.toast-act', { onclick: () => (t.remove(), window.shelf.file.showInFolder(target)) }, 'Mostrar na pasta')),
        'ok',
        7000,
      );
    } catch (e) {
      console.error(e);
      note.remove();
      toast('Não foi possível salvar: ' + (e?.message || e), 'err', 6000);
    } finally {
      btns.forEach((b) => (b.disabled = false));
    }
  }

  async exportImages() {
    if (!this.pages.length) return toast('Adicione um PDF ou imagens primeiro', 'info');
    const list = this.sel.size ? this.pages.filter((p) => this.sel.has(p.key)) : this.pages;
    const first = this.sources.get(list[0].src);
    const dir = await window.shelf.dialog.folder({ title: `Onde salvar ${list.length === 1 ? 'a imagem' : `as ${list.length} imagens`}?`, defaultPath: first.path ? pathUtil.dirname(first.path) : undefined });
    if (!dir) return;
    const o = this.opts;
    const ext = o.imgFormat === 'jpg' ? 'jpg' : 'png';
    const base = pathUtil.stem(this.defaultName());
    const digits = String(this.pages.length).length;
    const note = toast(h('span', {}, 'Criando imagens…'), 'info', 600000);
    try {
      let i = 0;
      let firstOut = null;
      for (const p of list) {
        i++;
        note.lastChild.textContent = `Criando imagens… ${i} de ${list.length}`;
        const cv = await this.renderPage(p, o.imgDpi / 72);
        if (o.wm && o.wmText.trim()) drawWatermark(cv, o);
        const n = String(this.pages.indexOf(p) + 1).padStart(Math.max(2, digits), '0');
        const out = pathUtil.join(dir, `${base} - página ${n}.${ext}`);
        await window.shelf.file.writeBinary(out, await canvasBytes(cv, ext === 'jpg' ? 'image/jpeg' : 'image/png', 0.9));
        firstOut ??= out;
        await new Promise((r) => setTimeout(r, 0));
      }
      note.remove();
      const t = toast(h('span', {}, `${list.length} ${list.length === 1 ? 'imagem salva' : 'imagens salvas'}  `, h('button.toast-act', { onclick: () => (t.remove(), window.shelf.file.showInFolder(firstOut)) }, 'Mostrar na pasta')), 'ok', 7000);
    } catch (e) {
      console.error(e);
      note.remove();
      toast('Não foi possível salvar as imagens: ' + (e?.message || e), 'err', 6000);
    }
  }

  // ---------------------------------------------------------------- tab
  isDirty() {
    return this.dirty && this.pages.length > 0;
  }
  async save() {
    await this.savePdf();
    return !this.dirty;
  }
  onActivate() {
    setTimeout(() => this.root.focus({ preventScroll: true }), 30);
  }
  destroy() {
    this.io?.disconnect();
    for (const s of this.sources.values()) {
      if (s.url) URL.revokeObjectURL(s.url);
      s.doc?.destroy?.();
    }
  }
}

// ---------------------------------------------------------------- helpers
const thumbKey = (p) => `${p.src}:${p.index}`;
const short = (s) => (s.length > 22 ? s.slice(0, 20) + '…' : s);
const loadImage = (url) =>
  new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('imagem inválida'));
    img.src = url;
  });
const canvasBytes = (cv, type, q) => new Promise((res, rej) => cv.toBlob((b) => (b ? b.arrayBuffer().then((a) => res(new Uint8Array(a))) : rej(new Error('falha ao gerar a imagem'))), type, q));

/** Standard PDF fonts only know Latin-1 (WinAnsi): other characters become "?". */
function winAnsi(s) {
  return s.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, '-').replace(/[^\x20-\x7e\xa0-\xff€]/g, '?');
}

/** "1–3, 7, 9–10" */
function rangeLabel(nums) {
  const n = [...nums].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < n.length; i++) {
    let j = i;
    while (j + 1 < n.length && n[j + 1] === n[j] + 1) j++;
    out.push(j > i ? `${n[i]}-${n[j]}` : `${n[i]}`);
    i = j;
  }
  const s = out.join(', ');
  return s.length > 40 ? `${n.length} págs` : s;
}

/** Scans of the fronts then the backs (backs in reverse): 1, N, 2, N-1… */
function interleave(ps) {
  const half = Math.ceil(ps.length / 2);
  const fronts = ps.slice(0, half);
  const backs = ps.slice(half).reverse();
  const out = [];
  for (let i = 0; i < half; i++) {
    out.push(fronts[i]);
    if (backs[i]) out.push(backs[i]);
  }
  return out;
}

function drawWatermark(cv, o) {
  const ctx = cv.getContext('2d');
  const size = o.wmSize * (Math.min(cv.width, cv.height) / 595);
  ctx.save();
  ctx.globalAlpha = o.wmOpacity;
  ctx.fillStyle = o.wmColor;
  ctx.font = `bold ${size}px Helvetica, Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const put = (x, y) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((-o.wmAngle * Math.PI) / 180);
    ctx.fillText(o.wmText, 0, 0);
    ctx.restore();
  };
  if (o.wmTiled) {
    const tw = ctx.measureText(o.wmText).width;
    const stepX = Math.max(tw * 0.9, cv.width / 5) * 1.15;
    const stepY = Math.max(size * 4, cv.height / 8);
    for (let y = -stepY, row = 0; y < cv.height + stepY; y += stepY, row++) for (let x = -stepX; x < cv.width + stepX; x += stepX) put(x + (row % 2) * (stepX / 2), y);
  } else put(cv.width / 2, cv.height / 2);
  ctx.restore();
}
