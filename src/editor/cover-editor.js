import { h, icon, toast, debounce, closeMenu } from '../ui/ui.js';
import { fontPicker, cssFamily } from './fonts.js';

/**
 * Book cover designer: a canvas-rendered page (1600 × 2560, the usual e-book
 * ratio) with a background (color, gradient or photo) and free layers of text,
 * images and shapes that can be moved, resized, rotated and styled. The same
 * renderer draws the editor view and the exported image, so what you see is
 * exactly what goes into the EPUB.
 */
export const COVER_W = 1600;
export const COVER_H = 2560;

const PALETTE = ['#ffffff', '#fbf5ed', '#2f2622', '#000000', '#FF8D7D', '#FFBD75', '#AA85D5', '#82A9E8', '#8BC69D', '#e9c46a', '#d4af37', '#c1121f', '#1f2a44', '#2b1055', '#f2a6b8', '#6b705c'];
const GRADIENTS = [
  ['#ff9a9e', '#fad0c4', 160],
  ['#2b1055', '#7597de', 180],
  ['#FFBD75', '#FF8D7D', 150],
  ['#82A9E8', '#AA85D5', 160],
  ['#0f2027', '#2c5364', 180],
  ['#8BC69D', '#e9f5db', 180],
  ['#141e30', '#243b55', 200],
  ['#f6d365', '#fda085', 135],
  ['#000000', '#434343', 180],
  ['#fbf5ed', '#efd9c4', 180],
];
const SHAPES = [
  ['rect', 'Retângulo', 'Square'],
  ['round', 'Arredondado', 'RectangleHorizontal'],
  ['ellipse', 'Círculo', 'Circle'],
  ['triangle', 'Triângulo', 'Triangle'],
  ['diamond', 'Losango', 'Diamond'],
  ['star', 'Estrela', 'Star'],
  ['heart', 'Coração', 'Heart'],
  ['line', 'Linha', 'Minus'],
  ['frame', 'Moldura', 'Frame'],
];

let uid = 0;
const nid = () => 'c' + Date.now().toString(36) + (uid++).toString(36);
const clone = (o) => JSON.parse(JSON.stringify(o));

// ---------------------------------------------------------------- model
const text = (p) => ({ type: 'text', id: nid(), x: 160, y: 900, w: 1280, h: 200, rot: 0, opacity: 1, text: 'Texto', font: 'Playfair Display', size: 140, weight: 700, italic: false, color: '#ffffff', align: 'center', lh: 1.15, ls: 0, upper: false, shadow: null, stroke: null, ...p });
const shape = (p) => ({ type: 'shape', id: nid(), x: 600, y: 1080, w: 400, h: 400, rot: 0, opacity: 1, shape: 'rect', fill: '#FF8D7D', stroke: '#2f2622', sw: 0, radius: 40, ...p });
const image = (p) => ({ type: 'image', id: nid(), x: 300, y: 700, w: 1000, h: 1000, rot: 0, opacity: 1, src: '', radius: 0, gray: 0, bright: 1, flip: false, ...p });

export function blankCover(meta = {}) {
  return COVER_TEMPLATES[0].make(meta);
}

/** Starting designs; {title}/{author} come from the book. */
export const COVER_TEMPLATES = [
  {
    name: 'Clássico',
    make: (m) => ({
      bg: { type: 'solid', color: '#1f2a44' },
      items: [
        shape({ shape: 'frame', x: 90, y: 90, w: 1420, h: 2380, fill: 'transparent', stroke: '#d4af37', sw: 8, radius: 0 }),
        shape({ shape: 'frame', x: 120, y: 120, w: 1360, h: 2320, fill: 'transparent', stroke: '#d4af37', sw: 3, radius: 0 }),
        text({ text: m.title || 'Título do livro', y: 760, font: 'Playfair Display', size: 170, color: '#e9c46a' }),
        shape({ shape: 'line', x: 650, y: 1260, w: 300, h: 8, fill: '#d4af37' }),
        text({ text: m.subtitle || 'Um romance', y: 1320, font: 'EB Garamond', size: 70, weight: 400, italic: true, color: '#f1e6cf' }),
        text({ text: m.author || 'Nome do autor', y: 2140, font: 'EB Garamond', size: 72, weight: 400, upper: true, ls: 14, color: '#f1e6cf' }),
      ],
    }),
  },
  {
    name: 'Minimalista',
    make: (m) => ({
      bg: { type: 'solid', color: '#fbf5ed' },
      items: [
        shape({ shape: 'ellipse', x: 700, y: 1300, w: 1300, h: 1300, fill: '#FF8D7D', sw: 0 }),
        text({ text: m.title || 'Título do livro', x: 140, y: 260, w: 1320, font: 'Inter', size: 210, weight: 800, align: 'left', lh: 1.02, color: '#2f2622' }),
        text({ text: m.author || 'Nome do autor', x: 140, y: 2280, w: 1000, font: 'Inter', size: 64, weight: 500, align: 'left', color: '#2f2622' }),
      ],
    }),
  },
  {
    name: 'Romance',
    make: (m) => ({
      bg: { type: 'gradient', color: '#ff9a9e', color2: '#fad0c4', angle: 160 },
      items: [
        shape({ shape: 'heart', x: 450, y: 420, w: 700, h: 640, fill: '#ffffff', opacity: 0.45, sw: 0 }),
        text({ text: m.title || 'Título do livro', y: 1240, font: 'Lora', size: 180, italic: true, color: '#ffffff', shadow: { color: '#b5525e', blur: 30 } }),
        text({ text: m.author || 'Nome do autor', y: 2180, font: 'Lora', size: 70, weight: 400, color: '#7a2e3a', ls: 4 }),
      ],
    }),
  },
  {
    name: 'Suspense',
    make: (m) => ({
      bg: { type: 'solid', color: '#0d0d0d' },
      items: [
        shape({ shape: 'rect', x: 0, y: 1500, w: 1600, h: 40, fill: '#c1121f', radius: 0 }),
        text({ text: m.title || 'Título do livro', y: 1040, font: 'Inter', size: 170, weight: 900, upper: true, ls: 18, color: '#ffffff' }),
        text({ text: m.author || 'Nome do autor', y: 1640, font: 'Inter', size: 62, weight: 600, upper: true, ls: 24, color: '#c1121f' }),
      ],
    }),
  },
  {
    name: 'Fantasia',
    make: (m) => ({
      bg: { type: 'gradient', color: '#2b1055', color2: '#7597de', angle: 180 },
      items: [
        shape({ shape: 'ellipse', x: 980, y: 220, w: 380, h: 380, fill: '#fff4d6', opacity: 0.9, sw: 0 }),
        ...[[180, 380, 60], [420, 220, 40], [1280, 760, 50], [260, 980, 36], [820, 520, 30], [1400, 1200, 40]].map(([x, y, s]) => shape({ shape: 'star', x, y, w: s, h: s, fill: '#ffe08a', sw: 0 })),
        text({ text: m.title || 'Título do livro', y: 1240, font: 'Playfair Display', size: 175, color: '#ffe08a', shadow: { color: '#000000', blur: 40 } }),
        text({ text: m.author || 'Nome do autor', y: 2180, font: 'EB Garamond', size: 72, weight: 400, upper: true, ls: 10, color: '#ffffff' }),
      ],
    }),
  },
  {
    name: 'Moderno',
    make: (m) => ({
      bg: { type: 'solid', color: '#FFBD75' },
      items: [
        shape({ shape: 'ellipse', x: -200, y: -200, w: 900, h: 900, fill: '#FF8D7D', sw: 0 }),
        shape({ shape: 'round', x: 900, y: 1900, w: 900, h: 900, fill: '#AA85D5', radius: 200, rot: 18, sw: 0 }),
        shape({ shape: 'triangle', x: 1100, y: 300, w: 360, h: 320, fill: '#82A9E8', rot: -12, sw: 0 }),
        shape({ shape: 'ellipse', x: 160, y: 2050, w: 260, h: 260, fill: '#8BC69D', sw: 0 }),
        text({ text: m.title || 'Título do livro', y: 1000, font: 'Fredoka', size: 200, weight: 700, color: '#2f2622', lh: 1.05 }),
        text({ text: m.author || 'Nome do autor', y: 1560, font: 'Nunito', size: 70, weight: 700, color: '#2f2622' }),
      ],
    }),
  },
  {
    name: 'Foto',
    make: (m) => ({
      bg: { type: 'gradient', color: '#0f2027', color2: '#2c5364', angle: 180, overlay: 0.25 },
      items: [
        text({ text: m.title || 'Título do livro', x: 140, y: 1760, w: 1320, font: 'Playfair Display', size: 160, align: 'left', color: '#ffffff', shadow: { color: '#000000', blur: 30 } }),
        text({ text: m.author || 'Nome do autor', x: 140, y: 2300, w: 1320, font: 'Inter', size: 58, weight: 600, align: 'left', upper: true, ls: 10, color: '#ffffff' }),
      ],
      hint: 'Escolha uma foto em Fundo → Imagem.',
    }),
  },
];

// ---------------------------------------------------------------- render
const imgCache = new Map();
function getImg(src, onload) {
  if (!src) return null;
  let e = imgCache.get(src);
  if (!e) {
    e = { img: new Image(), ok: false };
    e.img.onload = () => ((e.ok = true), onload?.());
    e.img.src = src;
    imgCache.set(src, e);
  } else if (!e.ok && onload) e.img.addEventListener('load', onload, { once: true });
  return e.ok ? e.img : null;
}
const fontKey = (it) => `${it.italic ? 'italic ' : ''}${it.weight || 400} ${it.size}px ${cssFamily(it.font)}, Georgia, serif`;

function wrapLines(ctx, it) {
  ctx.font = fontKey(it);
  ctx.letterSpacing = (it.ls || 0) + 'px';
  const out = [];
  const raw = it.upper ? String(it.text || '').toUpperCase() : String(it.text || '');
  for (const para of raw.split('\n')) {
    const words = para.split(/(\s+)/);
    let line = '';
    for (const w of words) {
      const t = line + w;
      if (line && ctx.measureText(t.trimEnd()).width > it.w) {
        out.push(line.trimEnd());
        line = w.trimStart();
      } else line = t;
    }
    out.push(line.trimEnd());
  }
  return out;
}

/** Lays out text items (sets their height) without drawing. */
export function layoutText(it, ctx) {
  const lines = wrapLines(ctx, it);
  it.h = Math.max(it.size * it.lh, lines.length * it.size * it.lh);
  return lines;
}

function shapePath(ctx, it) {
  const { w, hh = it.h, shape: s } = { ...it, hh: it.h };
  ctx.beginPath();
  if (s === 'rect' || s === 'line' || s === 'frame') ctx.rect(0, 0, w, hh);
  else if (s === 'round') ctx.roundRect(0, 0, w, hh, Math.min(it.radius || 0, w / 2, hh / 2));
  else if (s === 'ellipse') ctx.ellipse(w / 2, hh / 2, w / 2, hh / 2, 0, 0, Math.PI * 2);
  else if (s === 'triangle') (ctx.moveTo(w / 2, 0), ctx.lineTo(w, hh), ctx.lineTo(0, hh), ctx.closePath());
  else if (s === 'diamond') (ctx.moveTo(w / 2, 0), ctx.lineTo(w, hh / 2), ctx.lineTo(w / 2, hh), ctx.lineTo(0, hh / 2), ctx.closePath());
  else if (s === 'star') {
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 0.4 : 1;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      ctx[i ? 'lineTo' : 'moveTo'](w / 2 + Math.cos(a) * r * (w / 2), hh / 2 + Math.sin(a) * r * (hh / 2) + hh * 0.05);
    }
    ctx.closePath();
  } else if (s === 'heart') {
    // two circles and a point, like the CSS heart
    ctx.moveTo(w / 2, hh);
    ctx.bezierCurveTo(w * 0.1, hh * 0.68, -w * 0.02, hh * 0.38, w * 0.06, hh * 0.2);
    ctx.bezierCurveTo(w * 0.16, -0.02 * hh, w * 0.42, -0.02 * hh, w / 2, hh * 0.2);
    ctx.bezierCurveTo(w * 0.58, -0.02 * hh, w * 0.84, -0.02 * hh, w * 0.94, hh * 0.2);
    ctx.bezierCurveTo(w * 1.02, hh * 0.38, w * 0.9, hh * 0.68, w / 2, hh);
    ctx.closePath();
  }
}

function drawBg(ctx, bg, W, H, redraw) {
  ctx.save();
  if (bg.type === 'gradient') {
    const a = ((bg.angle ?? 180) - 90) * (Math.PI / 180);
    const r = Math.abs(W * Math.cos(a)) / 2 + Math.abs(H * Math.sin(a)) / 2;
    const g = ctx.createLinearGradient(W / 2 - Math.cos(a) * r, H / 2 - Math.sin(a) * r, W / 2 + Math.cos(a) * r, H / 2 + Math.sin(a) * r);
    g.addColorStop(0, bg.color);
    g.addColorStop(1, bg.color2 || bg.color);
    ctx.fillStyle = g;
  } else ctx.fillStyle = bg.color || '#ffffff';
  ctx.fillRect(0, 0, W, H);
  const img = bg.image ? getImg(bg.image, redraw) : null;
  if (img) {
    const k = Math.max(W / img.naturalWidth, H / img.naturalHeight);
    const iw = img.naturalWidth * k;
    const ih = img.naturalHeight * k;
    if (bg.blur) ctx.filter = `blur(${bg.blur}px)`;
    ctx.drawImage(img, (W - iw) * (bg.posX ?? 0.5), (H - ih) * (bg.posY ?? 0.5), iw, ih);
    ctx.filter = 'none';
  }
  if (bg.overlay) {
    ctx.fillStyle = `rgba(0,0,0,${bg.overlay})`;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}

function drawItem(ctx, it, redraw) {
  if (it.hidden) return;
  ctx.save();
  ctx.globalAlpha = it.opacity ?? 1;
  const lines = it.type === 'text' ? layoutText(it, ctx) : null;
  ctx.translate(it.x + it.w / 2, it.y + it.h / 2);
  ctx.rotate(((it.rot || 0) * Math.PI) / 180);
  ctx.translate(-it.w / 2, -it.h / 2);
  if (it.type === 'shape') {
    shapePath(ctx, it);
    if (it.shape !== 'frame' && it.fill && it.fill !== 'transparent') {
      ctx.fillStyle = it.fill;
      ctx.fill();
    }
    if (it.sw > 0 || it.shape === 'frame') {
      ctx.lineWidth = Math.max(1, it.sw || 4);
      ctx.strokeStyle = it.stroke || '#000';
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
  } else if (it.type === 'image') {
    const img = getImg(it.src, redraw);
    if (img) {
      ctx.beginPath();
      ctx.roundRect(0, 0, it.w, it.h, Math.min(it.radius || 0, it.w / 2, it.h / 2));
      ctx.clip();
      // cover: fill the box, crop the rest (posX/posY pick the crop)
      const k = Math.max(it.w / img.naturalWidth, it.h / img.naturalHeight);
      const iw = img.naturalWidth * k;
      const ih = img.naturalHeight * k;
      const f = [];
      if (it.gray) f.push(`grayscale(${it.gray})`);
      if (it.bright && it.bright !== 1) f.push(`brightness(${it.bright})`);
      if (f.length) ctx.filter = f.join(' ');
      if (it.flip) (ctx.translate(it.w, 0), ctx.scale(-1, 1));
      ctx.drawImage(img, (it.w - iw) * (it.posX ?? 0.5), (it.h - ih) * (it.posY ?? 0.5), iw, ih);
    } else {
      ctx.fillStyle = 'rgba(128,128,128,.25)';
      ctx.fillRect(0, 0, it.w, it.h);
    }
  } else if (it.type === 'text') {
    ctx.font = fontKey(it);
    ctx.letterSpacing = (it.ls || 0) + 'px';
    ctx.textBaseline = 'middle';
    ctx.textAlign = it.align === 'center' ? 'center' : it.align === 'right' ? 'right' : 'left';
    const lh = it.size * it.lh;
    // letter spacing adds a trailing gap: shift centered/right lines back by half/all of it
    const tail = it.ls || 0;
    const x = it.align === 'center' ? it.w / 2 + tail / 2 : it.align === 'right' ? it.w + tail : 0;
    lines.forEach((ln, i) => {
      const y = lh * (i + 0.5);
      if (it.shadow) {
        ctx.save();
        ctx.shadowColor = it.shadow.color || '#000';
        ctx.shadowBlur = it.shadow.blur ?? 24;
        ctx.shadowOffsetY = it.shadow.y ?? 6;
        ctx.fillStyle = it.color;
        ctx.fillText(ln, x, y);
        ctx.restore();
      }
      if (it.stroke?.width) {
        ctx.lineWidth = it.stroke.width;
        ctx.strokeStyle = it.stroke.color || '#000';
        ctx.lineJoin = 'round';
        ctx.strokeText(ln, x, y);
      }
      ctx.fillStyle = it.color;
      ctx.fillText(ln, x, y);
    });
  }
  ctx.restore();
}

export function drawCover(ctx, design, redraw) {
  ctx.clearRect(0, 0, COVER_W, COVER_H);
  drawBg(ctx, design.bg || {}, COVER_W, COVER_H, redraw);
  for (const it of design.items || []) drawItem(ctx, it, redraw);
}

const fontsOf = (design) => [...new Set((design.items || []).filter((i) => i.type === 'text').map((i) => `${i.italic ? 'italic ' : ''}${i.weight || 400} 40px ${cssFamily(i.font)}`))];
async function whenReady(design) {
  await Promise.all(fontsOf(design).map((f) => document.fonts.load(f).catch(() => null)));
  const srcs = [design.bg?.image, ...(design.items || []).filter((i) => i.type === 'image').map((i) => i.src)].filter(Boolean);
  await Promise.all(
    srcs.map(
      (s) =>
        new Promise((res) => {
          const e = imgCache.get(s);
          if (e?.ok) return res();
          getImg(s, res);
          setTimeout(res, 4000);
        }),
    ),
  );
}

/** The finished cover as an image data URL (JPEG for books, PNG on request). */
export async function renderCover(design, { type = 'image/jpeg', quality = 0.92, width = COVER_W } = {}) {
  await whenReady(design);
  const c = document.createElement('canvas');
  c.width = COVER_W;
  c.height = COVER_H;
  drawCover(c.getContext('2d'), design);
  if (width === COVER_W) return c.toDataURL(type, quality);
  const s = document.createElement('canvas');
  s.width = width;
  s.height = Math.round((width * COVER_H) / COVER_W);
  const sctx = s.getContext('2d');
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(c, 0, 0, s.width, s.height);
  return s.toDataURL(type, quality);
}

/** Reads an image file as a data URL, scaled down to at most `max` px. */
export function readImageFile(file, max = 2400) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(r.error);
    r.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Imagem inválida'));
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        if (k === 1 && file.size < 3e6) return resolve({ src: r.result, w: img.naturalWidth, h: img.naturalHeight });
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * k);
        c.height = Math.round(img.naturalHeight * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        const png = /png|gif|webp/.test(file.type);
        resolve({ src: c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.9), w: c.width, h: c.height });
      };
      img.src = r.result;
    };
    r.readAsDataURL(file);
  });
}

function pickFiles(multiple = true) {
  return new Promise((resolve) => {
    const inp = h('input', { type: 'file', accept: 'image/*', multiple, style: { display: 'none' } });
    inp.onchange = () => (resolve([...inp.files]), inp.remove());
    document.body.append(inp);
    inp.click();
  });
}

// ---------------------------------------------------------------- editor
/**
 * Opens the designer full screen. Resolves with { design, image } (image is a
 * JPEG data URL) or null when cancelled.
 */
export function coverEditor(initial, meta = {}) {
  return new Promise((resolve) => new CoverEditor(initial ? clone(initial) : blankCover(meta), meta, resolve));
}

class CoverEditor {
  constructor(design, meta, done) {
    this.d = design;
    this.d.bg ||= { type: 'solid', color: '#ffffff' };
    this.d.items ||= [];
    this.meta = meta;
    this.done = done;
    this.sel = null;
    this.tab = 'templates';
    this.uploads = [...new Set([this.d.bg.image, ...this.d.items.filter((i) => i.type === 'image').map((i) => i.src)].filter(Boolean))];
    this.past = [];
    this.future = [];
    this.lastSnap = JSON.stringify(this.d);
    this.commitSoon = debounce(() => this.commit(), 400);
    this.build();
    whenReady(this.d).then(() => this.draw());
  }

  // ---- history
  commit() {
    const s = JSON.stringify(this.d);
    if (s === this.lastSnap) return;
    this.past.push(this.lastSnap);
    if (this.past.length > 80) this.past.shift();
    this.future = [];
    this.lastSnap = s;
  }
  undo(redo = false) {
    this.commit();
    const from = redo ? this.future : this.past;
    const to = redo ? this.past : this.future;
    if (!from.length) return;
    to.push(this.lastSnap);
    this.lastSnap = from.pop();
    this.d = JSON.parse(this.lastSnap);
    if (!this.item(this.sel)) this.sel = null;
    this.refresh();
  }

  item(id) {
    return this.d.items.find((i) => i.id === id);
  }

  // ---- layout
  build() {
    this.canvas = h('canvas.cv-canvas', { width: COVER_W, height: COVER_H });
    this.ctx = this.canvas.getContext('2d');
    this.overlay = h('div.cv-overlay');
    this.guides = h('div.cv-guides');
    this.stage = h('div.cv-stage', {}, this.canvas, this.guides, this.overlay);
    this.stageWrap = h('div.cv-stage-wrap', {}, this.stage);
    this.side = h('div.cv-side');
    this.props = h('div.cv-props');
    const tabs = [
      ['templates', 'Modelos', 'LayoutTemplate'],
      ['text', 'Texto', 'Type'],
      ['images', 'Imagens', 'Image'],
      ['shapes', 'Formas', 'Shapes'],
      ['bg', 'Fundo', 'PaintBucket'],
      ['layers', 'Camadas', 'Layers'],
    ];
    this.tabBar = h(
      'div.cv-tabs',
      {},
      tabs.map(([id, label, ic]) => h('button.cv-tab', { 'data-tab': id, onclick: () => ((this.tab = id), this.renderSide()) }, icon(ic), h('span', {}, label))),
    );
    const btn = (ic, title, fn, cls = '') => h('button.icon-btn', { title, onclick: fn, class: cls }, icon(ic));
    this.top = h(
      'div.cv-top',
      {},
      h('div.cv-title', {}, icon('BookImage'), h('b', {}, 'Capa do livro'), h('small', {}, this.meta.title || '')),
      h('div.cv-tools', {}, btn('Undo2', 'Desfazer (Ctrl+Z)', () => this.undo()), btn('Redo2', 'Refazer (Ctrl+Y)', () => this.undo(true))),
      h('div.spacer'),
      h('button.btn.ghost', { onclick: () => this.savePng() }, icon('Download'), 'Salvar imagem…'),
      h('button.btn.ghost', { onclick: () => this.close(null) }, 'Cancelar'),
      h('button.btn.coral', { onclick: () => this.finish() }, icon('Check'), 'Usar esta capa'),
    );
    this.root = h('div.cover-editor', { tabindex: -1 }, this.top, h('div.cv-main', {}, h('div.cv-left', {}, this.tabBar, this.side), this.stageWrap, this.props));
    document.body.append(this.root);
    this.root.focus();

    this.onKey = (e) => this.key(e);
    window.addEventListener('keydown', this.onKey, true);
    this.ro = new ResizeObserver(() => this.fit());
    this.ro.observe(this.stageWrap);
    this.stage.addEventListener('pointerdown', (e) => this.down(e));
    this.stage.addEventListener('dblclick', (e) => {
      const it = this.item(this.sel);
      if (it?.type === 'text') this.props.querySelector('textarea')?.select();
      else if (!it) e.preventDefault();
    });
    // drop or paste images
    this.root.addEventListener('dragover', (e) => e.preventDefault());
    this.root.addEventListener('drop', (e) => {
      e.preventDefault();
      const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith('image/'));
      if (files.length) this.addImages(files, this.toDesign(e));
    });
    this.onPaste = (e) => {
      const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
      if (files.length && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) {
        e.preventDefault();
        this.addImages(files);
      }
    };
    document.addEventListener('paste', this.onPaste, true);
    this.refresh();
  }

  fit() {
    const r = this.stageWrap.getBoundingClientRect();
    const k = Math.min((r.width - 48) / COVER_W, (r.height - 48) / COVER_H);
    this.k = Math.max(0.05, k);
    this.stage.style.width = COVER_W * this.k + 'px';
    this.stage.style.height = COVER_H * this.k + 'px';
    this.drawOverlay();
  }

  refresh() {
    this.draw();
    this.renderSide();
    this.renderProps();
  }

  draw() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = null;
      drawCover(this.ctx, this.d, () => this.draw());
      this.drawOverlay();
    });
  }

  // ---- selection box
  drawOverlay() {
    const it = this.item(this.sel);
    this.overlay.replaceChildren();
    if (!it || !this.k) return;
    const k = this.k;
    const box = h('div.cv-sel', { class: it.locked ? 'locked' : '', style: { left: it.x * k + 'px', top: it.y * k + 'px', width: it.w * k + 'px', height: it.h * k + 'px', transform: `rotate(${it.rot || 0}deg)` } });
    if (!it.locked) {
      const hs = it.type === 'text' ? ['nw', 'ne', 'sw', 'se', 'e', 'w'] : ['nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w'];
      for (const hd of hs) box.append(h('i.cv-h', { 'data-h': hd, class: 'h-' + hd }));
      box.append(h('i.cv-rot', { 'data-h': 'rot', title: 'Girar (Shift: de 15 em 15°)' }, icon('RotateCw')));
    }
    this.overlay.append(box);
  }

  toDesign(e) {
    const r = this.stage.getBoundingClientRect();
    return { x: (e.clientX - r.left) / this.k, y: (e.clientY - r.top) / this.k };
  }

  hit(p) {
    for (let i = this.d.items.length - 1; i >= 0; i--) {
      const it = this.d.items[i];
      if (it.hidden) continue;
      const cx = it.x + it.w / 2;
      const cy = it.y + it.h / 2;
      const a = (-(it.rot || 0) * Math.PI) / 180;
      const dx = p.x - cx;
      const dy = p.y - cy;
      const lx = dx * Math.cos(a) - dy * Math.sin(a) + it.w / 2;
      const ly = dx * Math.sin(a) + dy * Math.cos(a) + it.h / 2;
      const pad = it.shape === 'line' ? 20 : 0;
      if (lx >= -pad && ly >= -pad && lx <= it.w + pad && ly <= it.h + pad) return it;
    }
    return null;
  }

  select(id) {
    if (this.sel === id) return;
    this.sel = id;
    this.drawOverlay();
    this.renderProps();
    if (this.tab === 'layers') this.renderSide();
  }

  down(e) {
    if (e.button !== 0) return;
    const handle = e.target.closest('[data-h]')?.dataset.h;
    const p0 = this.toDesign(e);
    let it = handle ? this.item(this.sel) : this.hit(p0);
    if (!handle) {
      // keep a locked item under others selectable, but don't drag it
      this.select(it?.id || null);
      if (!it || it.locked) return;
    }
    e.preventDefault();
    this.stage.setPointerCapture(e.pointerId);
    const start = clone(it);
    const cx = start.x + start.w / 2;
    const cy = start.y + start.h / 2;
    const rad = ((start.rot || 0) * Math.PI) / 180;
    const move = (ev) => {
      const p = this.toDesign(ev);
      let guides = [];
      if (!handle) {
        let nx = start.x + p.x - p0.x;
        let ny = start.y + p.y - p0.y;
        // snap the item's center (and edges) to the page's center and margins
        const snap = 14 / Math.max(this.k, 0.2) / 3;
        const tx = [[COVER_W / 2, nx + start.w / 2, 'v'], [0, nx, 'v'], [COVER_W, nx + start.w, 'v']];
        const ty = [[COVER_H / 2, ny + start.h / 2, 'h'], [0, ny, 'h'], [COVER_H, ny + start.h, 'h']];
        for (const [g, v, d] of tx) if (Math.abs(g - v) < snap) ((nx += g - v), guides.push([d, g]));
        for (const [g, v, d] of ty) if (Math.abs(g - v) < snap) ((ny += g - v), guides.push([d, g]));
        it.x = Math.round(nx);
        it.y = Math.round(ny);
      } else if (handle === 'rot') {
        let a = (Math.atan2(p.y - cy, p.x - cx) * 180) / Math.PI + 90;
        if (ev.shiftKey) a = Math.round(a / 15) * 15;
        else for (const s of [0, 90, 180, 270, 360, -90]) if (Math.abs(a - s) < 3) a = s;
        it.rot = Math.round(((a % 360) + 360) % 360);
        if (it.rot > 180) it.rot -= 360;
      } else {
        // resize in the item's own (rotated) frame, keeping the opposite side fixed
        const dx0 = p.x - p0.x;
        const dy0 = p.y - p0.y;
        const dx = dx0 * Math.cos(-rad) - dy0 * Math.sin(-rad);
        const dy = dx0 * Math.sin(-rad) + dy0 * Math.cos(-rad);
        let w = start.w;
        let hh = start.h;
        let ox = 0; // shift of the box's left/top in local units
        let oy = 0;
        if (handle.includes('e')) w = start.w + dx;
        if (handle.includes('w')) ((w = start.w - dx), (ox = dx));
        if (handle.includes('s')) hh = start.h + dy;
        if (handle.includes('n')) ((hh = start.h - dy), (oy = dy));
        const corner = handle.length === 2;
        const keep = corner && (it.type === 'text' || it.type === 'image' || ev.shiftKey || ['ellipse', 'star', 'heart'].includes(it.shape)) && !(ev.altKey);
        if (keep) {
          const s = Math.max(w / start.w, hh / start.h);
          w = start.w * s;
          hh = start.h * s;
          ox = handle.includes('w') ? start.w - w : 0;
          oy = handle.includes('n') ? start.h - hh : 0;
        }
        w = Math.max(it.type === 'text' ? 80 : 10, w);
        hh = Math.max(it.shape === 'line' ? 2 : 10, hh);
        if (it.type === 'text') {
          if (corner) it.size = Math.max(8, Math.round(start.size * (w / start.w)));
          if (corner) it.ls = Math.round((start.ls || 0) * (w / start.w));
          oy = handle.includes('n') ? start.h - start.h * (w / start.w) : 0;
        }
        it.w = Math.round(w);
        if (it.type !== 'text') it.h = Math.round(hh);
        if (it.type === 'text') layoutText(it, this.ctx);
        // keep the anchored side fixed when rotated: move the center accordingly
        const lcx = ox + it.w / 2 - start.w / 2;
        const lcy = oy + it.h / 2 - start.h / 2;
        const ncx = cx + lcx * Math.cos(rad) - lcy * Math.sin(rad);
        const ncy = cy + lcx * Math.sin(rad) + lcy * Math.cos(rad);
        it.x = Math.round(ncx - it.w / 2);
        it.y = Math.round(ncy - it.h / 2);
      }
      this.showGuides(guides);
      this.draw();
    };
    const up = () => {
      this.stage.removeEventListener('pointermove', move);
      this.stage.removeEventListener('pointerup', up);
      this.stage.removeEventListener('pointercancel', up);
      this.showGuides([]);
      this.commit();
      this.renderProps();
    };
    this.stage.addEventListener('pointermove', move);
    this.stage.addEventListener('pointerup', up);
    this.stage.addEventListener('pointercancel', up);
  }

  showGuides(list) {
    this.guides.replaceChildren(...list.map(([d, g]) => h('i.cv-guide.' + d, { style: d === 'v' ? { left: g * this.k + 'px' } : { top: g * this.k + 'px' } })));
  }

  key(e) {
    if (!this.root.isConnected) return;
    const typing = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'color' && e.target.type !== 'checkbox';
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape') {
      // a font list open on top closes first; the dialog underneath must not see it
      if (document.querySelector('.fp-menu')) return closeMenu();
      e.stopImmediatePropagation();
      e.preventDefault();
      if (typing) return e.target.blur();
      if (this.sel) return this.select(null);
      return this.close(null);
    }
    if (e.key === 'Enter' && !document.querySelector('.fp-menu')) e.stopImmediatePropagation();
    if (typing) return;
    const it = this.item(this.sel);
    const k = e.key.toLowerCase();
    if (ctrl && k === 'z') return (e.preventDefault(), e.stopImmediatePropagation(), this.undo(e.shiftKey));
    if (ctrl && k === 'y') return (e.preventDefault(), e.stopImmediatePropagation(), this.undo(true));
    if (!it) return;
    if (e.key === 'Delete' || e.key === 'Backspace') return (e.preventDefault(), this.remove(it));
    if (ctrl && k === 'd') return (e.preventDefault(), e.stopImmediatePropagation(), this.duplicate(it));
    const step = e.shiftKey ? 50 : 5;
    const arrows = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (arrows && !it.locked) {
      e.preventDefault();
      it.x += arrows[0];
      it.y += arrows[1];
      this.draw();
      this.commitSoon();
    }
  }

  // ---- item operations
  add(it, { select = true } = {}) {
    if (it.type === 'text') layoutText(it, this.ctx);
    this.d.items.push(it);
    this.commit();
    if (select) this.sel = it.id;
    this.refresh();
    return it;
  }
  remove(it) {
    this.d.items = this.d.items.filter((i) => i !== it);
    this.sel = null;
    this.commit();
    this.refresh();
  }
  duplicate(it) {
    const c = { ...clone(it), id: nid(), x: it.x + 40, y: it.y + 40, locked: false };
    this.d.items.splice(this.d.items.indexOf(it) + 1, 0, c);
    this.sel = c.id;
    this.commit();
    this.refresh();
  }
  order(it, dir) {
    const a = this.d.items;
    const i = a.indexOf(it);
    a.splice(i, 1);
    const j = dir === 'top' ? a.length : dir === 'bottom' ? 0 : Math.max(0, Math.min(a.length, i + dir));
    a.splice(j, 0, it);
    this.commit();
    this.refresh();
  }
  center(it, axis) {
    if (axis !== 'v') it.x = Math.round((COVER_W - it.w) / 2);
    if (axis !== 'h') it.y = Math.round((COVER_H - it.h) / 2);
    this.commit();
    this.draw();
  }
  set(it, patch, { live = false } = {}) {
    Object.assign(it, patch);
    if (it.type === 'text') layoutText(it, this.ctx);
    this.draw();
    if (live) this.commitSoon();
    else this.commit();
    if (it.type === 'text' && 'font' in patch) whenReady({ items: [it] }).then(() => this.draw());
  }
  setBg(patch, opts) {
    Object.assign(this.d.bg, patch);
    this.draw();
    if (opts?.live) this.commitSoon();
    else this.commit();
  }

  async addImages(files, at) {
    for (const f of files) {
      try {
        const r = await readImageFile(f);
        if (!this.uploads.includes(r.src)) this.uploads.unshift(r.src);
        const w = Math.min(1100, (r.w / r.h) * 1100, r.w);
        const hh = (w * r.h) / r.w;
        this.add(image({ src: r.src, w: Math.round(w), h: Math.round(hh), x: Math.round((at?.x ?? COVER_W / 2) - w / 2), y: Math.round((at?.y ?? COVER_H / 2) - hh / 2) }));
      } catch (e) {
        toast('Não foi possível abrir a imagem: ' + (e?.message || e), 'err');
      }
    }
    if (this.tab === 'images') this.renderSide();
  }

  // ---- left panel
  renderSide() {
    this.tabBar.querySelectorAll('.cv-tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === this.tab));
    const s = this.side;
    s.replaceChildren();
    const sec = (title, ...kids) => h('div.cv-sec', {}, title ? h('h4', {}, title) : null, ...kids);
    if (this.tab === 'templates') {
      const grid = h('div.cv-tpls');
      for (const t of COVER_TEMPLATES) {
        const c = h('canvas', { width: 160, height: 256 });
        const design = t.make(this.meta);
        whenReady(design).then(() => {
          const ctx = c.getContext('2d');
          ctx.scale(0.1, 0.1);
          drawCover(ctx, design);
        });
        grid.append(
          h(
            'button.cv-tpl',
            {
              title: t.name,
              onclick: () => {
                const keepBg = this.d.bg?.image && t.name === 'Foto';
                const next = t.make(this.meta);
                if (keepBg) next.bg.image = this.d.bg.image;
                this.d = next;
                this.sel = null;
                this.commit();
                whenReady(this.d).then(() => this.refresh());
                if (next.hint) toast(next.hint, 'info', 3500);
              },
            },
            c,
            h('span', {}, t.name),
          ),
        );
      }
      s.append(sec('Comece de um modelo', h('p.cv-note', {}, 'Título e autor vêm do livro. Depois mude cores, fontes e imagens à vontade.'), grid));
    } else if (this.tab === 'text') {
      const mk = (label, p, style) => h('button.cv-addtext', { style, onclick: () => this.add(text({ ...p, x: 160, w: 1280, y: Math.round(COVER_H / 2 - p.size / 2) })) }, label);
      s.append(
        sec(
          'Adicionar texto',
          mk('Adicionar título', { text: this.meta.title || 'Título', size: 170, font: 'Playfair Display', weight: 700, color: '#ffffff' }, { fontFamily: '"Playfair Display"', fontSize: '22px', fontWeight: 700 }),
          mk('Adicionar subtítulo', { text: 'Subtítulo', size: 90, font: 'Lora', weight: 400, italic: true, color: '#ffffff' }, { fontFamily: 'Lora', fontStyle: 'italic', fontSize: '17px' }),
          mk('Nome do autor', { text: this.meta.author || 'Nome do autor', size: 70, font: 'Inter', weight: 600, upper: true, ls: 12, color: '#ffffff' }, { fontFamily: 'Inter', letterSpacing: '.12em', fontSize: '12px', textTransform: 'uppercase', fontWeight: 600 }),
          mk('Texto corrido', { text: 'Uma frase de efeito sobre o livro.', size: 56, font: 'Nunito', weight: 400, color: '#ffffff' }, { fontFamily: 'Nunito', fontSize: '13px' }),
        ),
        sec(
          'Combinações',
          ...[
            ['Playfair Display', 'EB Garamond', 'Elegante'],
            ['Inter', 'Inter', 'Moderno'],
            ['Fredoka', 'Nunito', 'Divertido'],
            ['Caveat', 'Lora', 'Manuscrito'],
            ['Space Mono', 'Inter', 'Técnico'],
          ].map(([a, b, label]) =>
            h(
              'button.cv-combo',
              {
                onclick: () => {
                  this.add(text({ text: this.meta.title || 'Título', font: a, size: 160, y: 1000, color: '#ffffff' }), { select: false });
                  this.add(text({ text: this.meta.author || 'Autor', font: b, size: 64, weight: 400, y: 1260, upper: true, ls: 8, color: '#ffffff' }));
                },
              },
              h('b', { style: { fontFamily: cssFamily(a) } }, label),
              h('small', { style: { fontFamily: cssFamily(b) } }, `${a} + ${b}`),
            ),
          ),
        ),
      );
    } else if (this.tab === 'images') {
      const grid = h('div.cv-uploads');
      for (const src of this.uploads) {
        grid.append(
          h(
            'div.cv-up',
            {},
            h('img', { src, onclick: () => this.addImageFromSrc(src), title: 'Adicionar à capa' }),
            h('button.cv-up-bg', { title: 'Usar como fundo', onclick: () => (this.setBg({ image: src }), this.renderProps()) }, icon('Wallpaper')),
          ),
        );
      }
      s.append(
        sec(
          'Suas imagens',
          h('button.btn.coral.cv-wide', { onclick: async () => this.addImages(await pickFiles()) }, icon('Upload'), 'Enviar imagens…'),
          h('p.cv-note', {}, 'Ou arraste arquivos para a capa, ou cole (Ctrl+V). Clique numa imagem para adicioná-la; use o ícone para colocá-la de fundo.'),
          grid,
        ),
        sec(
          'Capa pronta',
          h('p.cv-note', {}, 'Fez a capa no Canva ou em outro programa? Baixe como PNG ou JPG (proporção 1600 × 2560) e importe aqui; dá para pôr título por cima se quiser.'),
          h(
            'button.btn.ghost.cv-wide',
            {
              onclick: async () => {
                const [f] = await pickFiles(false);
                if (!f) return;
                const r = await readImageFile(f, 3000);
                if (!this.uploads.includes(r.src)) this.uploads.unshift(r.src);
                this.d.items = [];
                this.d.bg = { type: 'solid', color: '#000000', image: r.src };
                this.sel = null;
                this.commit();
                whenReady(this.d).then(() => this.refresh());
              },
            },
            icon('ImageUp'),
            'Importar capa pronta…',
          ),
        ),
      );
    } else if (this.tab === 'shapes') {
      const grid = h('div.cv-shapes');
      for (const [id, label, ic] of SHAPES)
        grid.append(
          h(
            'button.cv-shape',
            {
              title: label,
              onclick: () =>
                this.add(
                  shape({
                    shape: id,
                    ...(id === 'line' ? { w: 600, h: 10, x: 500, y: 1275, fill: '#ffffff' } : id === 'frame' ? { x: 100, y: 100, w: 1400, h: 2360, fill: 'transparent', stroke: '#ffffff', sw: 8 } : {}),
                  }),
                ),
            },
            icon(ic),
            h('span', {}, label),
          ),
        );
      s.append(sec('Formas', grid, h('p.cv-note', {}, 'Shift ao redimensionar mantém a proporção. Shift ao girar anda de 15 em 15°.')));
    } else if (this.tab === 'bg') {
      s.append(this.bgPanel());
    } else if (this.tab === 'layers') {
      const list = h('div.cv-layers');
      const items = [...this.d.items].reverse();
      for (const it of items) {
        const name = it.type === 'text' ? (it.text || '').split('\n')[0].slice(0, 28) || 'Texto' : it.type === 'image' ? 'Imagem' : SHAPES.find((x) => x[0] === it.shape)?.[1] || 'Forma';
        list.append(
          h(
            'div.cv-layer',
            { class: (it.id === this.sel ? 'on ' : '') + (it.hidden ? 'off' : ''), onclick: () => this.select(it.id) },
            icon(it.type === 'text' ? 'Type' : it.type === 'image' ? 'Image' : 'Shapes'),
            h('span', {}, name),
            h('button.icon-btn.sm', { title: it.hidden ? 'Mostrar' : 'Ocultar', onclick: (e) => (e.stopPropagation(), (it.hidden = !it.hidden), this.commit(), this.refresh()) }, icon(it.hidden ? 'EyeOff' : 'Eye')),
            h('button.icon-btn.sm', { title: it.locked ? 'Destravar' : 'Travar', onclick: (e) => (e.stopPropagation(), (it.locked = !it.locked), this.commit(), this.refresh()) }, icon(it.locked ? 'Lock' : 'LockOpen')),
            h('button.icon-btn.sm', { title: 'Para frente', onclick: (e) => (e.stopPropagation(), this.order(it, 1)) }, icon('ChevronUp')),
            h('button.icon-btn.sm', { title: 'Para trás', onclick: (e) => (e.stopPropagation(), this.order(it, -1)) }, icon('ChevronDown')),
          ),
        );
      }
      list.append(h('div.cv-layer.bgrow', { onclick: () => ((this.tab = 'bg'), this.renderSide()) }, icon('PaintBucket'), h('span', {}, 'Fundo')));
      s.append(sec('Camadas', h('p.cv-note', {}, 'A de cima fica na frente.'), list));
    }
  }

  addImageFromSrc(src) {
    const img = new Image();
    img.onload = () => {
      const w = Math.min(1100, (img.naturalWidth / img.naturalHeight) * 1100);
      const hh = (w * img.naturalHeight) / img.naturalWidth;
      this.add(image({ src, w: Math.round(w), h: Math.round(hh), x: Math.round((COVER_W - w) / 2), y: Math.round((COVER_H - hh) / 2) }));
    };
    img.src = src;
  }

  bgPanel() {
    const bg = this.d.bg;
    const wrap = h('div.cv-sec');
    const redo = () => this.renderSide();
    wrap.append(h('h4', {}, 'Cor sólida'), swatches(bg.type === 'solid' ? bg.color : null, (c) => (this.setBg({ type: 'solid', color: c }), redo())));
    wrap.append(h('div.cv-row', {}, h('label', {}, 'Outra cor'), colorInput(bg.color, (c) => this.setBg({ color: c }, { live: true }))));
    wrap.append(h('h4', {}, 'Degradê'));
    wrap.append(
      h(
        'div.cv-grads',
        {},
        GRADIENTS.map(([a, b, ang]) => h('button.cv-grad', { style: { background: `linear-gradient(${ang}deg, ${a}, ${b})` }, onclick: () => (this.setBg({ type: 'gradient', color: a, color2: b, angle: ang }), redo()) })),
      ),
    );
    if (bg.type === 'gradient') {
      wrap.append(
        h('div.cv-row', {}, h('label', {}, 'Cores'), colorInput(bg.color, (c) => this.setBg({ color: c }, { live: true })), colorInput(bg.color2 || bg.color, (c) => this.setBg({ color2: c }, { live: true }))),
        slider('Ângulo', bg.angle ?? 180, 0, 360, 1, (v) => this.setBg({ angle: v }, { live: true }), '°'),
      );
    }
    wrap.append(h('h4', {}, 'Imagem de fundo'));
    if (bg.image) {
      wrap.append(
        h('div.cv-bgimg', {}, h('img', { src: bg.image }), h('button.btn.sm.ghost', { onclick: () => (this.setBg({ image: null }), redo()) }, icon('Trash2'), 'Remover')),
        slider('Escurecer', Math.round((bg.overlay || 0) * 100), 0, 85, 1, (v) => this.setBg({ overlay: v / 100 }, { live: true }), '%'),
        slider('Desfocar', bg.blur || 0, 0, 40, 1, (v) => this.setBg({ blur: v }, { live: true }), 'px'),
        slider('Posição horizontal', Math.round((bg.posX ?? 0.5) * 100), 0, 100, 1, (v) => this.setBg({ posX: v / 100 }, { live: true }), '%'),
        slider('Posição vertical', Math.round((bg.posY ?? 0.5) * 100), 0, 100, 1, (v) => this.setBg({ posY: v / 100 }, { live: true }), '%'),
      );
    } else {
      wrap.append(
        slider('Escurecer', Math.round((bg.overlay || 0) * 100), 0, 85, 1, (v) => this.setBg({ overlay: v / 100 }, { live: true }), '%'),
      );
    }
    wrap.append(
      h(
        'button.btn.ghost.cv-wide',
        {
          onclick: async () => {
            const [f] = await pickFiles(false);
            if (!f) return;
            const r = await readImageFile(f, 3000);
            if (!this.uploads.includes(r.src)) this.uploads.unshift(r.src);
            this.setBg({ image: r.src });
            whenReady(this.d).then(() => this.draw());
            redo();
          },
        },
        icon('ImagePlus'),
        bg.image ? 'Trocar imagem…' : 'Escolher imagem…',
      ),
    );
    return wrap;
  }

  // ---- right panel
  renderProps() {
    const p = this.props;
    p.replaceChildren();
    const it = this.item(this.sel);
    if (!it) {
      p.append(
        h('div.cv-sec', {}, h('h4', {}, 'Dica'), h('p.cv-note', {}, 'Clique num elemento da capa para editar. Arraste para mover; use as alças para redimensionar e o círculo de cima para girar.'), h('p.cv-note', {}, 'Atalhos: Del apaga, Ctrl+D duplica, setas movem (Shift: mais rápido), Ctrl+Z desfaz.')),
      );
      return;
    }
    const sec = (title, ...kids) => h('div.cv-sec', {}, title ? h('h4', {}, title) : null, ...kids);
    const live = (patch) => this.set(it, patch, { live: true });
    const tool = (ic, title, fn, on) => h('button.icon-btn.sm', { title, onclick: fn, class: on ? 'on' : '' }, icon(ic));
    p.append(
      h(
        'div.cv-quick',
        {},
        tool('Copy', 'Duplicar (Ctrl+D)', () => this.duplicate(it)),
        tool('BringToFront', 'Trazer para a frente', () => this.order(it, 'top')),
        tool('SendToBack', 'Enviar para trás', () => this.order(it, 'bottom')),
        tool('AlignCenterVertical', 'Centralizar na horizontal', () => this.center(it, 'h')),
        tool('AlignCenterHorizontal', 'Centralizar na vertical', () => this.center(it, 'v')),
        tool(it.locked ? 'Lock' : 'LockOpen', it.locked ? 'Destravar' : 'Travar posição', () => ((it.locked = !it.locked), this.commit(), this.drawOverlay(), this.renderProps()), it.locked),
        tool('Trash2', 'Apagar (Del)', () => this.remove(it)),
      ),
    );
    if (it.type === 'text') {
      const ta = h('textarea.input.cv-text', { rows: 3, value: it.text, oninput: () => live({ text: ta.value }) });
      ta.value = it.text;
      const fontBtn = h('button.tb-drop.cv-font', { style: { fontFamily: cssFamily(it.font) }, onclick: () => fontPicker(fontBtn, it.font, (f) => (this.set(it, { font: f }), this.renderProps())) }, h('span', {}, it.font), icon('ChevronDown'));
      p.append(
        sec('Texto', ta),
        sec(
          'Fonte',
          fontBtn,
          h(
            'div.cv-row',
            {},
            numInput(it.size, 8, 600, (v) => live({ size: v }), 'Tamanho'),
            tool('Bold', 'Negrito', () => (this.set(it, { weight: it.weight >= 700 ? 400 : 700 }), this.renderProps()), it.weight >= 700),
            tool('Italic', 'Itálico', () => (this.set(it, { italic: !it.italic }), this.renderProps()), it.italic),
            tool('CaseUpper', 'Maiúsculas', () => (this.set(it, { upper: !it.upper }), this.renderProps()), it.upper),
          ),
          h(
            'div.cv-row',
            {},
            ...[
              ['left', 'AlignLeft'],
              ['center', 'AlignCenter'],
              ['right', 'AlignRight'],
            ].map(([a, ic]) => tool(ic, 'Alinhar', () => (this.set(it, { align: a }), this.renderProps()), it.align === a)),
            h('select.input.cv-weight', { onchange: (e) => this.set(it, { weight: Number(e.target.value) }) }, [300, 400, 500, 600, 700, 800, 900].map((w) => h('option', { value: w, selected: (it.weight || 400) === w }, { 300: 'Leve', 400: 'Normal', 500: 'Médio', 600: 'Seminegrito', 700: 'Negrito', 800: 'Extra', 900: 'Black' }[w]))),
          ),
        ),
        sec('Cor', swatches(it.color, (c) => (this.set(it, { color: c }), this.renderProps())), h('div.cv-row', {}, h('label', {}, 'Outra'), colorInput(it.color, (c) => live({ color: c })))),
        sec(
          'Espaçamento',
          slider('Entre letras', it.ls || 0, -10, 60, 1, (v) => live({ ls: v }), ''),
          slider('Entre linhas', Math.round(it.lh * 100), 70, 200, 1, (v) => live({ lh: v / 100 }), '%'),
        ),
        sec(
          'Efeitos',
          h(
            'label.cv-check',
            {},
            h('input', { type: 'checkbox', checked: !!it.shadow, onchange: (e) => (this.set(it, { shadow: e.target.checked ? { color: '#000000', blur: 30, y: 6 } : null }), this.renderProps()) }),
            'Sombra',
          ),
          it.shadow ? h('div.cv-sub', {}, h('div.cv-row', {}, h('label', {}, 'Cor'), colorInput(it.shadow.color, (c) => live({ shadow: { ...it.shadow, color: c } }))), slider('Suavidade', it.shadow.blur ?? 30, 0, 120, 1, (v) => live({ shadow: { ...it.shadow, blur: v } }), 'px'), slider('Distância', it.shadow.y ?? 6, -40, 40, 1, (v) => live({ shadow: { ...it.shadow, y: v } }), 'px')) : null,
          h(
            'label.cv-check',
            {},
            h('input', { type: 'checkbox', checked: !!it.stroke?.width, onchange: (e) => (this.set(it, { stroke: e.target.checked ? { color: '#000000', width: 6 } : null }), this.renderProps()) }),
            'Contorno',
          ),
          it.stroke?.width ? h('div.cv-sub', {}, h('div.cv-row', {}, h('label', {}, 'Cor'), colorInput(it.stroke.color, (c) => live({ stroke: { ...it.stroke, color: c } }))), slider('Espessura', it.stroke.width, 1, 40, 1, (v) => live({ stroke: { ...it.stroke, width: v } }), 'px')) : null,
        ),
      );
    } else if (it.type === 'shape') {
      p.append(
        sec('Preenchimento', swatches(it.fill, (c) => (this.set(it, { fill: c }), this.renderProps()), true), h('div.cv-row', {}, h('label', {}, 'Outra'), colorInput(it.fill === 'transparent' ? '#ffffff' : it.fill, (c) => live({ fill: c })))),
        sec('Borda', slider('Espessura', it.sw || 0, 0, 60, 1, (v) => live({ sw: v }), 'px'), h('div.cv-row', {}, h('label', {}, 'Cor'), colorInput(it.stroke || '#000000', (c) => live({ stroke: c })))),
        it.shape === 'round' ? sec('Cantos', slider('Arredondamento', it.radius || 0, 0, 600, 1, (v) => live({ radius: v }), 'px')) : null,
      );
    } else if (it.type === 'image') {
      p.append(
        sec(
          'Imagem',
          slider('Cantos arredondados', it.radius || 0, 0, 800, 1, (v) => live({ radius: v }), 'px'),
          slider('Preto e branco', Math.round((it.gray || 0) * 100), 0, 100, 1, (v) => live({ gray: v / 100 }), '%'),
          slider('Brilho', Math.round((it.bright ?? 1) * 100), 30, 180, 1, (v) => live({ bright: v / 100 }), '%'),
          slider('Enquadrar (horizontal)', Math.round((it.posX ?? 0.5) * 100), 0, 100, 1, (v) => live({ posX: v / 100 }), '%'),
          slider('Enquadrar (vertical)', Math.round((it.posY ?? 0.5) * 100), 0, 100, 1, (v) => live({ posY: v / 100 }), '%'),
          h(
            'div.cv-row',
            {},
            h('button.btn.sm.ghost', { onclick: () => (this.set(it, { flip: !it.flip }), this.renderProps()) }, icon('FlipHorizontal2'), 'Espelhar'),
            h('button.btn.sm.ghost', { onclick: () => (this.set(it, { radius: it.radius >= Math.min(it.w, it.h) / 2 ? 0 : 4000 }), this.renderProps()) }, icon('Circle'), 'Redonda'),
          ),
          h(
            'div.cv-row',
            {},
            h('button.btn.sm.ghost', { onclick: () => (this.setBg({ image: it.src }), this.remove(it)) }, icon('Wallpaper'), 'Virar fundo'),
            h(
              'button.btn.sm.ghost',
              {
                onclick: async () => {
                  const [f] = await pickFiles(false);
                  if (!f) return;
                  const r = await readImageFile(f);
                  if (!this.uploads.includes(r.src)) this.uploads.unshift(r.src);
                  this.set(it, { src: r.src });
                },
              },
              icon('Replace'),
              'Trocar',
            ),
          ),
        ),
      );
    }
    p.append(sec('Posição', slider('Transparência', Math.round((1 - (it.opacity ?? 1)) * 100), 0, 95, 1, (v) => live({ opacity: 1 - v / 100 }), '%'), slider('Rotação', it.rot || 0, -180, 180, 1, (v) => (live({ rot: v }), this.drawOverlay()), '°')));
  }

  // ---- finish
  async savePng() {
    const out = await window.shelf.dialog.save({ defaultPath: (this.meta.title || 'Capa').replace(/[\\/:*?"<>|]+/g, '-') + ' - capa.png', filters: [{ name: 'Imagem PNG', extensions: ['png'] }, { name: 'Imagem JPEG', extensions: ['jpg'] }] });
    if (!out) return;
    const jpg = /\.jpe?g$/i.test(out);
    const url = await renderCover(this.d, { type: jpg ? 'image/jpeg' : 'image/png', quality: 0.95 });
    const bin = atob(url.split(',')[1]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    await window.shelf.file.writeBinary(out, bytes);
    toast('Imagem da capa salva');
  }
  async finish() {
    this.commit();
    const img = await renderCover(this.d);
    this.close({ design: this.d, image: img });
  }
  close(val) {
    window.removeEventListener('keydown', this.onKey, true);
    document.removeEventListener('paste', this.onPaste, true);
    this.ro.disconnect();
    this.root.remove();
    this.done(val);
  }
}

// ---------------------------------------------------------------- small controls
function swatches(current, onPick, withNone = false) {
  return h(
    'div.cv-swatches',
    {},
    withNone ? h('button.cv-sw.none', { title: 'Sem preenchimento', class: current === 'transparent' ? 'on' : '', onclick: () => onPick('transparent') }) : null,
    PALETTE.map((c) => h('button.cv-sw', { title: c, class: String(current).toLowerCase() === c.toLowerCase() ? 'on' : '', style: { background: c }, onclick: () => onPick(c) })),
  );
}
function colorInput(value, onInput) {
  const v = /^#[0-9a-f]{6}$/i.test(value || '') ? value : '#000000';
  return h('input.cv-color', { type: 'color', value: v, oninput: (e) => onInput(e.target.value) });
}
function slider(label, value, min, max, step, onInput, unit = '') {
  const out = h('output', {}, value + unit);
  return h(
    'div.cv-slider',
    {},
    h('label', {}, label, out),
    h('input', {
      type: 'range',
      min,
      max,
      step,
      value,
      oninput: (e) => {
        out.textContent = e.target.value + unit;
        onInput(Number(e.target.value));
      },
    }),
  );
}
function numInput(value, min, max, onInput, title) {
  return h('input.input.cv-num', { type: 'number', min, max, value, title, oninput: (e) => Number(e.target.value) >= min && onInput(Math.min(max, Number(e.target.value))) });
}
