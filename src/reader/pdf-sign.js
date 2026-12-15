import { h, icon, toast, modal, confirm } from '../ui/ui.js';
import { state, setSetting } from '../lib/state.js';
import { openPdf } from '../lib/pdf.js';

/**
 * Fill in and sign a PDF: type text anywhere, fill the PDF's own form fields,
 * place a drawn or typed signature, the date, check marks. The result is a
 * new PDF written with pdf-lib (the original stays untouched).
 *
 * Positions are kept in "page units": the page's viewport at scale 1, which
 * pdf.js converts back to PDF points (rotation and crop box included).
 */
const TOOLS = [
  ['select', 'MousePointer2', 'Selecionar e mover'],
  ['text', 'Type', 'Texto: clique onde quer escrever'],
  ['sign', 'Signature', 'Assinatura'],
  ['date', 'CalendarDays', 'Data de hoje'],
  ['check', 'Check', 'Marca de seleção'],
  ['cross', 'X', 'Xis'],
];
const today = () => new Date().toLocaleDateString('pt-BR');

export async function openPdfSigner(path, title) {
  const bytes = await window.shelf.file.read(path);
  const pdfLib = await import('pdf-lib');
  const { PDFDocument } = pdfLib;
  let lib;
  try {
    lib = await PDFDocument.load(bytes, { ignoreEncryption: true });
  } catch (e) {
    toast('Não consegui abrir este PDF para edição: ' + (e.message || e), 'err', 5000);
    return;
  }
  const pdf = await openPdf(path);
  return new Signer({ path, title, bytes, lib, pdf, pdfLib }).show();
}

class Signer {
  constructor(o) {
    Object.assign(this, o);
    this.items = [];
    this.fields = [];
    this.tool = 'text';
    this.sel = null;
    this.signature = (state.settings.signatures || [])[0] || null;
    this.undo = [];
  }

  show() {
    this.root = h('div.signer', { tabindex: -1 });
    this.toolsEl = h('div.sg-tools');
    this.pagesEl = h('div.sg-pages');
    this.root.append(
      h(
        'header.sg-head',
        {},
        h('div.sg-title', {}, icon('Signature'), h('div', {}, h('b', {}, 'Preencher e assinar'), h('small', {}, this.title))),
        this.toolsEl,
        h('div.sg-actions', {}, h('button.btn.ghost', { onclick: () => this.close() }, 'Cancelar'), h('button.btn.coral', { onclick: () => this.save() }, icon('Save'), 'Salvar PDF…')),
      ),
      h('div.sg-scroll', {}, this.pagesEl),
      (this.hint = h('div.sg-hint')),
    );
    document.body.append(this.root);
    this.keys = (e) => this.onKey(e);
    window.addEventListener('keydown', this.keys, true);
    this.renderTools();
    this.renderPages();
    this.root.focus();
    return new Promise((res) => (this.done = res));
  }

  close(result = null) {
    window.removeEventListener('keydown', this.keys, true);
    this.io?.disconnect();
    this.root.remove();
    try {
      this.pdf.loadingTask?.destroy?.() ?? this.pdf.destroy?.();
    } catch { /* ignore */ }
    this.done?.(result);
  }

  onKey(e) {
    if (!this.root.isConnected) return;
    const editing = e.target.closest?.('[contenteditable], input, select, textarea');
    if (e.key === 'Escape' && !editing) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (this.sel) return this.select(null);
      return this.close();
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && this.sel && !editing) {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.remove(this.sel);
    }
    if (e.ctrlKey && e.key.toLowerCase() === 'z' && !editing) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const last = this.undo.pop();
      if (last) this.remove(last, false);
    }
    if (e.ctrlKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.save();
    }
  }

  renderTools() {
    const sig = this.signature;
    this.toolsEl.replaceChildren(
      ...TOOLS.map(([id, ic, label]) =>
        h('button.sg-tool', { class: this.tool === id ? 'on' : '', title: label, onclick: () => (id === 'sign' && !this.signature ? this.newSignature() : this.setTool(id)) }, icon(ic), h('span', {}, label.split(':')[0])),
      ),
      h('button.sg-tool.sig-pick', { title: 'Criar ou trocar a assinatura', onclick: (e) => this.signatureMenu(e.currentTarget) }, sig ? h('img', { src: sig }) : icon('PenLine'), h('span', {}, sig ? 'Trocar' : 'Criar assinatura')),
    );
    const hints = {
      select: 'Arraste para mover, puxe o canto para redimensionar. Delete apaga.',
      text: 'Clique na página para escrever. Arraste a caixa pela borda para mover.',
      sign: 'Clique na página onde a assinatura deve ficar.',
      date: 'Clique para colocar a data de hoje.',
      check: 'Clique para marcar ✓.',
      cross: 'Clique para marcar ✗.',
    };
    this.hint.replaceChildren(icon('Info'), hints[this.tool] + (this.fields.length ? ` Este PDF tem ${this.fields.length} campos de formulário: preencha direto neles.` : ''));
    this.root.dataset.tool = this.tool;
  }

  setTool(id) {
    this.tool = id;
    this.renderTools();
  }

  // ---------- pages ----------
  async renderPages() {
    const n = this.pdf.numPages;
    this.pages = [];
    const width = Math.min(920, this.root.clientWidth - 120);
    for (let i = 1; i <= n; i++) {
      const page = await this.pdf.getPage(i);
      const vp1 = page.getViewport({ scale: 1 });
      const scale = width / vp1.width;
      const el = h('div.sg-page', { dataset: { page: i }, style: { width: vp1.width * scale + 'px', height: vp1.height * scale + 'px' } });
      const p = { num: i, page, vp1, scale, el, canvas: null };
      el.addEventListener('pointerdown', (e) => this.onPagePointer(e, p));
      this.pages.push(p);
      this.pagesEl.append(el, h('div.sg-pnum', {}, `${i} / ${n}`));
    }
    // render pages as they come into view
    this.io = new IntersectionObserver((entries) => entries.forEach((en) => en.isIntersecting && this.paint(this.pages[Number(en.target.dataset.page) - 1])), { root: this.root.querySelector('.sg-scroll'), rootMargin: '600px' });
    this.pages.forEach((p) => this.io.observe(p.el));
    this.loadFields();
  }

  async paint(p) {
    if (p.canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vp = p.page.getViewport({ scale: p.scale * dpr });
    const c = h('canvas.sg-canvas');
    c.width = vp.width;
    c.height = vp.height;
    p.canvas = c;
    p.el.prepend(c);
    await p.page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
  }

  /** The PDF's own form fields, drawn as inputs over their boxes. */
  loadFields() {
    let form;
    try {
      form = this.lib.getForm();
    } catch {
      return;
    }
    const pageRefs = this.lib.getPages().map((pg) => pg.ref);
    for (const field of form.getFields()) {
      const L = this.pdfLib;
      // (class names are minified in the build: compare classes, not names)
      const kind = field instanceof L.PDFTextField ? 'PDFTextField' : field instanceof L.PDFCheckBox ? 'PDFCheckBox' : field instanceof L.PDFDropdown ? 'PDFDropdown' : field instanceof L.PDFRadioGroup ? 'PDFRadioGroup' : null;
      if (!kind) continue;
      let widgets;
      try {
        widgets = field.acroField.getWidgets();
      } catch {
        continue;
      }
      widgets.forEach((w, wi) => {
        const ref = w.P();
        let pi = ref ? pageRefs.findIndex((r) => r === ref || r?.toString() === ref?.toString()) : -1;
        if (pi < 0) pi = this.lib.getPages().findIndex((pg) => pg.node.Annots()?.asArray().some((a) => a === this.lib.context.getObjectRef(w.dict)));
        if (pi < 0) pi = 0;
        const p = this.pages[pi];
        if (!p) return;
        const r = w.getRectangle();
        const [x1, y1] = p.vp1.convertToViewportPoint(r.x, r.y);
        const [x2, y2] = p.vp1.convertToViewportPoint(r.x + r.width, r.y + r.height);
        const box = { left: Math.min(x1, x2) * p.scale, top: Math.min(y1, y2) * p.scale, width: Math.abs(x2 - x1) * p.scale, height: Math.abs(y2 - y1) * p.scale };
        const style = { left: box.left + 'px', top: box.top + 'px', width: box.width + 'px', height: box.height + 'px' };
        let input;
        if (kind === 'PDFTextField') {
          const multi = field.isMultiline?.();
          input = h(multi ? 'textarea.sg-field' : 'input.sg-field', { style: { ...style, fontSize: Math.max(9, Math.min(16, box.height * 0.62)) + 'px' }, value: field.getText() || '', title: field.getName() });
          if (multi) input.value = field.getText() || '';
          input.addEventListener('input', () => field.setText(input.value));
        } else if (kind === 'PDFCheckBox') {
          input = h('input.sg-field.check', { type: 'checkbox', style, checked: field.isChecked(), title: field.getName() });
          input.addEventListener('change', () => (input.checked ? field.check() : field.uncheck()));
        } else if (kind === 'PDFDropdown') {
          input = h('select.sg-field', { style, title: field.getName() }, [h('option', { value: '' }, ''), ...field.getOptions().map((o) => h('option', { value: o, selected: field.getSelected().includes(o) }, o))]);
          input.addEventListener('change', () => field.select(input.value));
        } else {
          const opts = field.getOptions();
          const opt = opts[wi];
          if (opt == null) return;
          input = h('input.sg-field.check', { type: 'radio', name: field.getName(), style, checked: field.getSelected() === opt, title: `${field.getName()}: ${opt}` });
          input.addEventListener('change', () => input.checked && field.select(opt));
        }
        input.addEventListener('pointerdown', (e) => e.stopPropagation());
        p.el.append(input);
        this.fields.push(field);
      });
    }
    this.fields = [...new Set(this.fields)];
    this.renderTools();
  }

  // ---------- items ----------
  onPagePointer(e, p) {
    if (e.target.closest('.sg-item, .sg-field')) return;
    if (this.tool === 'select') return this.select(null);
    const rect = p.el.getBoundingClientRect();
    const x = (e.clientX - rect.left) / p.scale;
    const y = (e.clientY - rect.top) / p.scale;
    let it;
    if (this.tool === 'text') it = { type: 'text', text: '', size: 11, x, y: y - 8, w: 220, h: 18 };
    else if (this.tool === 'date') it = { type: 'text', text: today(), size: 11, x, y: y - 8, w: 90, h: 18 };
    else if (this.tool === 'check' || this.tool === 'cross') it = { type: this.tool, x: x - 7, y: y - 7, w: 14, h: 14 };
    else if (this.tool === 'sign') {
      if (!this.signature) return this.newSignature();
      const img = new Image();
      img.src = this.signature;
      const ratio = img.naturalWidth && img.naturalHeight ? img.naturalHeight / img.naturalWidth : 0.35;
      const w = 150;
      it = { type: 'image', src: this.signature, x: x - w / 2, y: y - (w * ratio) / 2, w, h: w * ratio };
    }
    if (!it) return;
    e.preventDefault();
    it.page = p.num;
    this.add(it);
    if (it.type === 'text') {
      // focus right away, so the first key pressed already lands in the box
      const t = it.el.querySelector('.sg-text');
      t.focus();
      setTimeout(() => document.activeElement !== t && t.focus(), 0);
    }
  }

  add(it) {
    this.items.push(it);
    this.undo.push(it);
    this.draw(it);
    this.select(it);
  }

  remove(it, recordable = true) {
    this.items = this.items.filter((x) => x !== it);
    if (recordable) this.undo = this.undo.filter((x) => x !== it);
    it.el?.remove();
    if (this.sel === it) this.sel = null;
  }

  select(it) {
    this.sel = it;
    this.root.querySelectorAll('.sg-item.sel').forEach((e) => e.classList.remove('sel'));
    it?.el?.classList.add('sel');
  }

  draw(it) {
    const p = this.pages[it.page - 1];
    const s = p.scale;
    const el = it.el || h('div.sg-item', { class: it.type });
    it.el = el;
    Object.assign(el.style, { left: it.x * s + 'px', top: it.y * s + 'px', width: it.w * s + 'px', height: it.h * s + 'px' });
    if (!el.firstChild) {
      if (it.type === 'text') {
        const t = h('div.sg-text', { contenteditable: 'plaintext-only', spellcheck: false, style: { fontSize: it.size * s + 'px' } }, it.text);
        t.addEventListener('input', () => {
          it.text = t.innerText.replace(/\n$/, '');
          // the box grows with the text
          it.w = Math.max(it.w, (t.scrollWidth + 6) / s);
          it.h = Math.max(it.size * 1.3, t.scrollHeight / s);
          Object.assign(el.style, { width: it.w * s + 'px', height: it.h * s + 'px' });
        });
        t.addEventListener('blur', () => !it.text.trim() && this.remove(it));
        t.addEventListener('pointerdown', (e) => (e.stopPropagation(), this.select(it)));
        el.append(t, h('button.sg-size', { title: 'Tamanho da letra', onclick: (e) => this.sizeMenu(e, it) }, icon('ALargeSmall')));
      } else if (it.type === 'image') el.append(h('img', { src: it.src, draggable: false }));
      else el.append(icon(it.type === 'check' ? 'Check' : 'X'));
      el.append(h('i.sg-grip'), h('button.sg-del', { title: 'Apagar', onclick: (e) => (e.stopPropagation(), this.remove(it)) }, icon('X')));
      el.addEventListener('pointerdown', (e) => this.dragItem(e, it));
      p.el.append(el);
    }
  }

  sizeMenu(e, it) {
    e.stopPropagation();
    const sizes = [8, 9, 10, 11, 12, 14, 16, 20, 24];
    const i = (sizes.indexOf(it.size) + 1) % sizes.length;
    it.size = sizes[i];
    const s = this.pages[it.page - 1].scale;
    const t = it.el.querySelector('.sg-text');
    t.style.fontSize = it.size * s + 'px';
    it.h = Math.max(it.size * 1.3, t.scrollHeight / s);
    it.w = Math.max(it.w, (t.scrollWidth + 6) / s);
    this.draw(it);
    toast(`Letra ${it.size} pt`);
  }

  dragItem(e, it) {
    if (e.button !== 0 || e.target.closest('.sg-del, .sg-size')) return;
    if (e.target.closest('.sg-text') && document.activeElement === e.target.closest('.sg-text')) return;
    e.preventDefault();
    e.stopPropagation();
    this.select(it);
    const s = this.pages[it.page - 1].scale;
    const resize = e.target.classList.contains('sg-grip');
    const start = { x: e.clientX, y: e.clientY, ix: it.x, iy: it.y, w: it.w, h: it.h };
    let moved = false;
    const move = (ev) => {
      const dx = (ev.clientX - start.x) / s;
      const dy = (ev.clientY - start.y) / s;
      if (Math.abs(dx) + Math.abs(dy) > 1) moved = true;
      if (resize) {
        const ratio = start.h / start.w;
        it.w = Math.max(10, start.w + dx);
        it.h = it.type === 'image' || it.type === 'check' || it.type === 'cross' ? it.w * ratio : Math.max(it.size * 1.3, start.h + dy);
      } else {
        it.x = start.ix + dx;
        it.y = start.iy + dy;
      }
      this.draw(it);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (!moved && it.type === 'text') it.el.querySelector('.sg-text').focus();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  // ---------- signatures ----------
  signatureMenu(anchor) {
    const list = state.settings.signatures || [];
    if (!list.length) return this.newSignature();
    const menu = h('div.menu.sig-menu');
    for (const src of list) {
      menu.append(
        h(
          'div.sig-opt',
          { class: src === this.signature ? 'on' : '' },
          h('button', { onclick: () => ((this.signature = src), menu.remove(), this.setTool('sign')) }, h('img', { src })),
          h('button.icon-btn.sm', { title: 'Apagar esta assinatura', onclick: () => (setSetting({ signatures: list.filter((x) => x !== src) }), this.signature === src && (this.signature = null), menu.remove(), this.renderTools()) }, icon('Trash2')),
        ),
      );
    }
    menu.append(h('button.menu-item', { onclick: () => (menu.remove(), this.newSignature()) }, icon('Plus'), h('span', {}, 'Nova assinatura')));
    document.body.append(menu);
    const r = anchor.getBoundingClientRect();
    Object.assign(menu.style, { position: 'fixed', top: r.bottom + 6 + 'px', left: Math.min(r.left, innerWidth - 300) + 'px', zIndex: 1000 });
    setTimeout(() => window.addEventListener('pointerdown', (ev) => !menu.contains(ev.target) && menu.remove(), { once: true }), 0);
  }

  async newSignature() {
    const src = await signatureDialog();
    if (!src) return;
    const list = [src, ...(state.settings.signatures || [])].slice(0, 4);
    await setSetting({ signatures: list });
    this.signature = src;
    this.setTool('sign');
    toast('Assinatura guardada. Clique na página onde ela deve ficar.');
  }

  // ---------- save ----------
  async save() {
    document.activeElement?.blur?.();
    if (!this.items.length && !this.fields.length) return toast('Nada para salvar ainda: escreva ou assine em alguma página.', 'err');
    const base = this.path.replace(/^.*[\\/]/, '').replace(/\.pdf$/i, '');
    let flatten = false;
    if (this.fields.length) {
      const r = await confirm('Travar os campos?', 'Travado, o formulário vira parte da página e ninguém mais muda os valores. Sem travar, os campos continuam editáveis.', { ok: 'Travar campos', extra: 'Deixar editável', cancel: 'Cancelar' });
      if (r === 'cancel') return;
      flatten = r === 'ok';
    }
    const out = await window.shelf.dialog.save({ defaultPath: this.path.replace(/[^\\/]*$/, '') + `${base} (assinado).pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (!out) return;
    try {
      const bytes = await this.build(flatten);
      await window.shelf.file.writeBinary(out, bytes);
      window.shelf.library.upsert(out);
      toast('PDF salvo');
      this.close(out);
    } catch (e) {
      console.error(e);
      toast('Não consegui salvar: ' + (e.message || e), 'err', 6000);
    }
  }

  async build(flatten) {
    const { StandardFonts, rgb, degrees } = await import('pdf-lib');
    const doc = this.lib;
    const font = await doc.embedFont(StandardFonts.Helvetica);
    if (this.fields.length) {
      try {
        const form = doc.getForm();
        form.updateFieldAppearances(font);
        if (flatten) form.flatten();
      } catch (e) {
        console.warn('form', e);
      }
    }
    const pages = doc.getPages();
    const images = new Map();
    for (const it of this.items) {
      const pg = pages[it.page - 1];
      const vp1 = this.pages[it.page - 1].vp1;
      const rot = vp1.rotation || 0;
      const pt = (x, y) => vp1.convertToPdfPoint(x, y);
      const ink = rgb(0.08, 0.12, 0.35);
      if (it.type === 'text') {
        const lines = (it.text || '').split('\n');
        lines.forEach((line, i) => {
          const [x, y] = pt(it.x + 2, it.y + it.size * (1.05 + i * 1.25));
          // characters the standard font cannot write are dropped
          const safe = [...line].filter((c) => {
            try {
              font.encodeText(c);
              return true;
            } catch {
              return false;
            }
          }).join('');
          pg.drawText(safe, { x, y, size: it.size, font, color: ink, rotate: degrees(-rot) });
        });
      } else if (it.type === 'image') {
        let img = images.get(it.src);
        if (!img) images.set(it.src, (img = await doc.embedPng(await (await fetch(it.src)).arrayBuffer())));
        const [x, y] = pt(it.x, it.y + it.h);
        pg.drawImage(img, { x, y, width: it.w, height: it.h, rotate: degrees(-rot) });
      } else {
        const [ax, ay] = pt(it.x, it.y);
        const [bx, by] = pt(it.x + it.w, it.y + it.h);
        const L = Math.min(ax, bx);
        const B = Math.min(ay, by);
        const W = Math.abs(bx - ax);
        const H = Math.abs(by - ay);
        const line = (x1, y1, x2, y2) => pg.drawLine({ start: { x: L + x1 * W, y: B + y1 * H }, end: { x: L + x2 * W, y: B + y2 * H }, thickness: Math.max(1.2, W / 8), color: ink });
        if (it.type === 'check') (line(0.1, 0.5, 0.4, 0.15), line(0.4, 0.15, 0.92, 0.88));
        else (line(0.12, 0.12, 0.88, 0.88), line(0.12, 0.88, 0.88, 0.12));
      }
    }
    return doc.save();
  }
}

/** Draw, type or import a signature → PNG data URL (transparent background). */
export async function signatureDialog() {
  let mode = 'draw';
  const pad = h('canvas.sig-pad', { width: 1200, height: 400 });
  const ctx = pad.getContext('2d');
  let drawn = false;
  let pts = [];
  const pen = { color: '#14205a', width: 5 };
  const pos = (e) => {
    const r = pad.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * pad.width, y: ((e.clientY - r.top) / r.height) * pad.height };
  };
  pad.addEventListener('pointerdown', (e) => {
    pad.setPointerCapture(e.pointerId);
    pts = [pos(e)];
    drawn = true;
  });
  pad.addEventListener('pointermove', (e) => {
    if (!pts.length) return;
    const p = pos(e);
    pts.push(p);
    // smooth the stroke with a quadratic curve through the midpoints
    if (pts.length >= 3) {
      const [a, b, c] = pts.slice(-3);
      ctx.strokeStyle = pen.color;
      ctx.lineWidth = pen.width * (e.pressure && e.pointerType === 'pen' ? 0.6 + e.pressure : 1);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo((a.x + b.x) / 2, (a.y + b.y) / 2);
      ctx.quadraticCurveTo(b.x, b.y, (b.x + c.x) / 2, (b.y + c.y) / 2);
      ctx.stroke();
    }
  });
  const end = () => (pts = []);
  pad.addEventListener('pointerup', end);
  pad.addEventListener('pointerleave', end);
  const clear = () => (ctx.clearRect(0, 0, pad.width, pad.height), (drawn = false));

  const nameIn = h('input.sig-name', { placeholder: 'Seu nome', value: '', spellcheck: false });
  const typed = h('div.sig-typed');
  const fonts = ['Caveat', 'Dancing Script', 'cursive'];
  let fontIdx = 0;
  const drawTyped = () => (typed.textContent = nameIn.value || 'Seu nome', (typed.style.fontFamily = `'${fonts[fontIdx]}', cursive`));
  nameIn.addEventListener('input', drawTyped);
  drawTyped();
  let imported = null;
  const file = h('input', { type: 'file', accept: 'image/png,image/jpeg', style: { display: 'none' } });
  const preview = h('div.sig-import', {}, icon('ImageUp'), h('span', {}, 'Escolher imagem da assinatura (PNG ou JPG, de preferência com fundo branco)'));
  preview.addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const f = file.files[0];
    if (!f) return;
    imported = await cleanImage(URL.createObjectURL(f));
    preview.replaceChildren(h('img', { src: imported }));
  });

  const panes = { draw: h('div.sig-pane', {}, pad, h('div.sig-row', {}, colorBtns(pen), h('button.btn.sm.ghost', { onclick: clear }, icon('Eraser'), 'Limpar'))), type: h('div.sig-pane', {}, nameIn, typed, h('button.btn.sm.ghost', { onclick: () => ((fontIdx = (fontIdx + 1) % fonts.length), drawTyped()) }, icon('RefreshCw'), 'Outra letra')), image: h('div.sig-pane', {}, preview, file) };
  const tabs = h('div.seg.sig-tabs');
  const body = h('div.sig-dialog', {}, tabs, h('div.sig-panes'));
  const show = (m) => {
    mode = m;
    tabs.replaceChildren(...[['draw', 'Desenhar', 'PenLine'], ['type', 'Digitar', 'Type'], ['image', 'Imagem', 'Image']].map(([id, l, ic]) => h('button', { class: id === m ? 'on' : '', onclick: () => show(id) }, icon(ic), l)));
    body.querySelector('.sig-panes').replaceChildren(panes[m]);
  };
  show('draw');
  const v = await modal({ title: 'Sua assinatura', icon: 'Signature', wide: true, body, actions: [{ label: 'Cancelar', value: null }, { label: 'Usar assinatura', primary: true, value: 'ok' }] });
  if (v !== 'ok') return null;
  if (mode === 'draw') return drawn ? trim(pad) : (toast('Desenhe a assinatura no quadro.', 'err'), null);
  if (mode === 'image') return imported;
  if (!nameIn.value.trim()) return null;
  await document.fonts.load(`96px '${fonts[fontIdx]}'`).catch(() => {});
  const c = document.createElement('canvas');
  c.width = 1400;
  c.height = 300;
  const x = c.getContext('2d');
  x.font = `110px '${fonts[fontIdx]}', cursive`;
  x.fillStyle = '#14205a';
  x.textBaseline = 'middle';
  x.fillText(nameIn.value.trim(), 20, 150);
  return trim(c);
}

function colorBtns(pen) {
  const wrap = h('div.sig-colors');
  const draw = () =>
    wrap.replaceChildren(
      ...[['#14205a', 'Azul'], ['#1d1d1d', 'Preto']].map(([c, t]) => h('button.sig-color', { title: t, class: pen.color === c ? 'on' : '', style: { background: c }, onclick: () => ((pen.color = c), draw()) })),
    );
  draw();
  return wrap;
}

/** Crops a canvas to its ink. */
function trim(canvas) {
  const ctx = canvas.getContext('2d');
  const { width: w, height: hh } = canvas;
  const d = ctx.getImageData(0, 0, w, hh).data;
  let x0 = w, y0 = hh, x1 = 0, y1 = 0;
  for (let y = 0; y < hh; y++)
    for (let x = 0; x < w; x++)
      if (d[(y * w + x) * 4 + 3] > 10) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 <= x0) return null;
  const pad = 10;
  const out = document.createElement('canvas');
  out.width = x1 - x0 + pad * 2;
  out.height = y1 - y0 + pad * 2;
  out.getContext('2d').drawImage(canvas, x0 - pad, y0 - pad, out.width, out.height, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

/** A photo or scan of a signature: white background turned transparent. */
async function cleanImage(url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const scale = Math.min(1, 1200 / img.naturalWidth);
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * scale);
  c.height = Math.round(img.naturalHeight * scale);
  const x = c.getContext('2d');
  x.drawImage(img, 0, 0, c.width, c.height);
  const data = x.getImageData(0, 0, c.width, c.height);
  const d = data.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = (d[i] + d[i + 1] + d[i + 2]) / 3;
    if (lum > 200) d[i + 3] = 0;
    else if (lum > 150) d[i + 3] = Math.round(((200 - lum) / 50) * 255);
  }
  x.putImageData(data, 0, 0);
  URL.revokeObjectURL(url);
  return trim(c) || c.toDataURL('image/png');
}
