import { h, icon, modal, esc } from '../ui/ui.js';

/**
 * Shapes and charts are drawn as SVG and inserted as images that carry their
 * recipe in data-graphic, so they keep the image tools (layout, free position,
 * resize) and can be edited again with a double click.
 */

const FONT = "'Segoe UI', Arial, Helvetica, sans-serif"; // SVG inside <img> only sees system fonts
const INK = '#2b2b2b';
const INK_2 = '#666666';
const GRID = '#e3e3e3';
// categorical slots, in fixed order (validated light palette)
export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
export const SHAPE_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ec4647', '#6a4ce2', '#2f2622', '#6f5e51', '#a08f80', '#ffffff', '#fdf1a6', '#d4e0fb'];

const n = (v) => Math.round(v * 100) / 100;
const fmt = (v) => (Number.isFinite(v) ? v.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) : '');

// ---------------------------------------------------------------- shapes
const poly = (pts) => `<polygon points="${pts.map(([x, y]) => `${n(x)},${n(y)}`).join(' ')}"/>`;
const regular = (k, x, y, w, hh, rot = -Math.PI / 2) => poly(Array.from({ length: k }, (_, i) => [x + w / 2 + (w / 2) * Math.cos(rot + (i * 2 * Math.PI) / k), y + hh / 2 + (hh / 2) * Math.sin(rot + (i * 2 * Math.PI) / k)]));

/** Block arrow pointing right inside x,y,w,h; other directions are rotations of the box. */
const blockArrow = (x, y, w, hh, both = false) => {
  const head = Math.min(w * 0.42, hh * 0.9);
  const t = hh * 0.28;
  const cy = y + hh / 2;
  if (both)
    return poly([
      [x, cy],
      [x + head, y],
      [x + head, cy - t],
      [x + w - head, cy - t],
      [x + w - head, y],
      [x + w, cy],
      [x + w - head, y + hh],
      [x + w - head, cy + t],
      [x + head, cy + t],
      [x + head, y + hh],
    ]);
  return poly([
    [x, cy - t],
    [x + w - head, cy - t],
    [x + w - head, y],
    [x + w, cy],
    [x + w - head, y + hh],
    [x + w - head, cy + t],
    [x, cy + t],
  ]);
};

/** Line arrows: from one corner/side to the opposite one. */
const LINE_DIRS = {
  r: [0, 0.5, 1, 0.5],
  l: [1, 0.5, 0, 0.5],
  u: [0.5, 1, 0.5, 0],
  d: [0.5, 0, 0.5, 1],
  ur: [0, 1, 1, 0],
  dr: [0, 0, 1, 1],
  dl: [1, 0, 0, 1],
  ul: [1, 1, 0, 0],
};

export const SHAPES = [
  { id: 'arrow-r', label: 'Seta para a direita', group: 'Setas', w: 200, h: 90 },
  { id: 'arrow-l', label: 'Seta para a esquerda', group: 'Setas', w: 200, h: 90 },
  { id: 'arrow-u', label: 'Seta para cima', group: 'Setas', w: 90, h: 200 },
  { id: 'arrow-d', label: 'Seta para baixo', group: 'Setas', w: 90, h: 200 },
  { id: 'arrow-lr', label: 'Seta dupla horizontal', group: 'Setas', w: 220, h: 90 },
  { id: 'arrow-ud', label: 'Seta dupla vertical', group: 'Setas', w: 90, h: 220 },
  { id: 'chevron', label: 'Divisa', group: 'Setas', w: 140, h: 100 },
  { id: 'line-r', label: 'Seta (linha) →', group: 'Linhas', w: 200, h: 40, line: true },
  { id: 'line-l', label: 'Seta (linha) ←', group: 'Linhas', w: 200, h: 40, line: true },
  { id: 'line-u', label: 'Seta (linha) ↑', group: 'Linhas', w: 40, h: 160, line: true },
  { id: 'line-d', label: 'Seta (linha) ↓', group: 'Linhas', w: 40, h: 160, line: true },
  { id: 'line-ur', label: 'Seta (linha) ↗', group: 'Linhas', w: 160, h: 120, line: true },
  { id: 'line-dr', label: 'Seta (linha) ↘', group: 'Linhas', w: 160, h: 120, line: true },
  { id: 'line-dl', label: 'Seta (linha) ↙', group: 'Linhas', w: 160, h: 120, line: true },
  { id: 'line-ul', label: 'Seta (linha) ↖', group: 'Linhas', w: 160, h: 120, line: true },
  { id: 'line', label: 'Linha', group: 'Linhas', w: 200, h: 20, line: true },
  { id: 'rect', label: 'Retângulo', group: 'Formas', w: 200, h: 120 },
  { id: 'round', label: 'Retângulo arredondado', group: 'Formas', w: 200, h: 120 },
  { id: 'ellipse', label: 'Elipse', group: 'Formas', w: 180, h: 120 },
  { id: 'triangle', label: 'Triângulo', group: 'Formas', w: 150, h: 130 },
  { id: 'diamond', label: 'Losango', group: 'Formas', w: 160, h: 130 },
  { id: 'pentagon', label: 'Pentágono', group: 'Formas', w: 150, h: 145 },
  { id: 'hexagon', label: 'Hexágono', group: 'Formas', w: 160, h: 140 },
  { id: 'star', label: 'Estrela', group: 'Formas', w: 150, h: 145 },
  { id: 'heart', label: 'Coração', group: 'Formas', w: 150, h: 137 },
  { id: 'plus', label: 'Cruz', group: 'Formas', w: 130, h: 130 },
  { id: 'callout', label: 'Balão de fala', group: 'Formas', w: 220, h: 140 },
  { id: 'banner', label: 'Faixa', group: 'Formas', w: 240, h: 80 },
];
export const shapeById = (id) => SHAPES.find((s) => s.id === id) || SHAPES[0];

export const shapeDefaults = (id) => {
  const s = shapeById(id);
  return { kind: 'shape', type: s.id, w: s.w, h: s.h, fill: s.line ? 'none' : '#257de0', stroke: s.line ? '#2f2622' : 'none', sw: s.line ? 3 : 2, dash: false, text: '', color: '#ffffff', size: 16, bold: true };
};

export const TAILS = [
  ['bl', 'Embaixo, à esquerda'],
  ['bc', 'Embaixo, no centro'],
  ['br', 'Embaixo, à direita'],
  ['tl', 'Em cima, à esquerda'],
  ['tc', 'Em cima, no centro'],
  ['tr', 'Em cima, à direita'],
  ['l', 'À esquerda'],
  ['r', 'À direita'],
];

/** Speech balloon: rounded body plus a tail on the chosen side; also returns the body box. */
function callout(x, y, w, hh, tail = 'bl') {
  if (!TAILS.some(([id]) => id === tail)) tail = 'bl';
  const side = tail[0];
  const vert = side === 'l' || side === 'r';
  const tl = vert ? w * 0.16 : hh * 0.24;
  let [bx, by, bw, bh] = [x, y, w, hh];
  if (side === 'b') bh -= tl;
  else if (side === 't') (by += tl), (bh -= tl);
  else if (side === 'l') (bx += tl), (bw -= tl);
  else bw -= tl;
  const r = Math.min(bw, bh) * 0.16;
  const f = { l: 0.26, c: 0.5, r: 0.74 }[tail[1]] ?? 0.5;
  const skew = { l: -1, r: 1 }[tail[1]] ?? 0;
  const tx = bx + bw * f;
  const hw = Math.min(bw * 0.08, 18);
  const tipX = tx + skew * bw * 0.08;
  const ty = by + bh / 2;
  const vw = Math.min(bh * 0.14, 16);
  const P = (...v) => v.map(n).join(' ');
  let d = `M${P(bx + r, by)}`;
  if (side === 't') d += ` L${P(tx - hw, by)} L${P(tipX, y)} L${P(tx + hw, by)}`;
  d += ` H${n(bx + bw - r)} Q${P(bx + bw, by, bx + bw, by + r)}`;
  if (side === 'r') d += ` L${P(bx + bw, ty - vw)} L${P(x + w, ty + bh * 0.16)} L${P(bx + bw, ty + vw)}`;
  d += ` V${n(by + bh - r)} Q${P(bx + bw, by + bh, bx + bw - r, by + bh)}`;
  if (side === 'b') d += ` L${P(tx + hw, by + bh)} L${P(tipX, y + hh)} L${P(tx - hw, by + bh)}`;
  d += ` H${n(bx + r)} Q${P(bx, by + bh, bx, by + bh - r)}`;
  if (side === 'l') d += ` L${P(bx, ty + vw)} L${P(x, ty + bh * 0.16)} L${P(bx, ty - vw)}`;
  d += ` V${n(by + r)} Q${P(bx, by, bx + r, by)} Z`;
  return { d, body: { x: bx, y: by, w: bw, h: bh } };
}

/** Where text sits inside each shape: the centre of its visible body and the room it has. */
function textBox(g) {
  const { w, h: H } = g;
  const box = (cx, cy, maxW, maxH) => ({ cx, cy, maxW, maxH });
  switch (g.type) {
    case 'arrow-r':
    case 'arrow-l': {
      const head = Math.min(w * 0.42, H * 0.9);
      const len = w - head * 0.45;
      return box(g.type === 'arrow-r' ? len / 2 : w - len / 2, H / 2, len * 0.9, H * 0.8);
    }
    case 'arrow-u':
    case 'arrow-d': {
      const head = Math.min(H * 0.42, w * 0.9);
      const len = H - head * 0.45;
      return box(w / 2, g.type === 'arrow-d' ? len / 2 : H - len / 2, w * 0.56 * 0.92, len * 0.9);
    }
    case 'arrow-lr':
      return box(w / 2, H / 2, (w - Math.min(w * 0.42, H * 0.9)) * 0.95, H * 0.8);
    case 'arrow-ud':
      return box(w / 2, H / 2, w * 0.56 * 0.92, (H - Math.min(H * 0.42, w * 0.9)) * 0.95);
    case 'chevron': {
      const k = Math.min(w * 0.45, H * 0.5);
      return box(w / 2 + k * 0.2, H / 2, (w - k) * 0.72, H * 0.8);
    }
    case 'banner':
      return box(w / 2, H / 2, (w - 2 * Math.min(w * 0.12, H * 0.5)) * 0.92, H * 0.86);
    case 'triangle':
      return box(w / 2, H * 0.66, w * 0.5, H * 0.5);
    case 'star':
      return box(w / 2, H * 0.55, w * 0.42, H * 0.42);
    case 'heart':
      return box(w / 2, H * 0.42, w * 0.62, H * 0.55);
    case 'pentagon':
      return box(w / 2, H * 0.56, w * 0.7, H * 0.7);
    case 'hexagon':
      return box(w / 2, H / 2, w * 0.7, H * 0.86);
    case 'plus': {
      const t = Math.min(w, H) / 3;
      return box(w / 2, H / 2, t * 0.92, H * 0.92);
    }
    case 'ellipse':
    case 'diamond':
      return box(w / 2, H / 2, w * (g.type === 'diamond' ? 0.56 : 0.7), H * (g.type === 'diamond' ? 0.56 : 0.7));
    case 'callout': {
      const b = callout(0, 0, w, H, g.tail).body;
      return box(b.x + b.w / 2, b.y + b.h / 2, b.w * 0.86, b.h * 0.86);
    }
    default:
      return box(w / 2, H / 2, w * 0.86, H * 0.86);
  }
}

function shapeBody(g) {
  const s = shapeById(g.type);
  const sw = g.stroke !== 'none' ? Number(g.sw) || 0 : 0;
  const pad = s.line ? Math.max(sw * 2.5, 6) : sw / 2;
  const x = pad;
  const y = pad;
  const w = Math.max(1, g.w - pad * 2);
  const hh = Math.max(1, g.h - pad * 2);
  const id = g.type;
  if (s.line) {
    const d = LINE_DIRS[id.slice(5)] || [0, 0.5, 1, 0.5];
    const [x1, y1, x2, y2] = [x + d[0] * w, y + d[1] * hh, x + d[2] * w, y + d[3] * hh];
    if (id === 'line') return `<line x1="${n(x)}" y1="${n(y + hh / 2)}" x2="${n(x + w)}" y2="${n(y + hh / 2)}" stroke-linecap="round"/>`;
    // arrow head drawn as a filled triangle at the end
    const len = Math.hypot(x2 - x1, y2 - y1) || 1;
    const ux = (x2 - x1) / len;
    const uy = (y2 - y1) / len;
    const hl = Math.min(len * 0.4, 8 + sw * 3.2);
    const hw = hl * 0.62;
    const bx = x2 - ux * hl;
    const by = y2 - uy * hl;
    const head = `<polygon points="${n(x2)},${n(y2)} ${n(bx - uy * hw)},${n(by + ux * hw)} ${n(bx + uy * hw)},${n(by - ux * hw)}" fill="${esc(g.stroke)}" stroke="none"/>`;
    return `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(bx + ux * 1)}" y2="${n(by + uy * 1)}" stroke-linecap="round"/>${head}`;
  }
  switch (id) {
    case 'rect':
      return `<rect x="${x}" y="${y}" width="${n(w)}" height="${n(hh)}"/>`;
    case 'round':
      return `<rect x="${x}" y="${y}" width="${n(w)}" height="${n(hh)}" rx="${n(Math.min(w, hh) * 0.18)}"/>`;
    case 'ellipse':
      return `<ellipse cx="${n(x + w / 2)}" cy="${n(y + hh / 2)}" rx="${n(w / 2)}" ry="${n(hh / 2)}"/>`;
    case 'triangle':
      return poly([
        [x + w / 2, y],
        [x + w, y + hh],
        [x, y + hh],
      ]);
    case 'diamond':
      return poly([
        [x + w / 2, y],
        [x + w, y + hh / 2],
        [x + w / 2, y + hh],
        [x, y + hh / 2],
      ]);
    case 'pentagon':
      return regular(5, x, y, w, hh);
    case 'hexagon':
      return regular(6, x, y, w, hh, 0);
    case 'star': {
      const pts = [];
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 0.4 : 1;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        pts.push([x + w / 2 + (w / 2) * r * Math.cos(a), y + hh / 2 + (hh / 2) * r * Math.sin(a) + hh * 0.05]);
      }
      return poly(pts);
    }
    case 'heart': {
      // classic heart: a square turned 45° with a circle on each upper side
      const X = (u) => x + ((u + 0.8536) / 1.7071) * w;
      const Y = (v) => y + ((v + 0.8536) / 1.5607) * hh;
      const rx = (0.5 / 1.7071) * w;
      const ry = (0.5 / 1.5607) * hh;
      return `<path d="M${n(X(0))} ${n(Y(0.7071))} L${n(X(-0.7071))} ${n(Y(0))} A${n(rx)} ${n(ry)} 0 0 1 ${n(X(0))} ${n(Y(-0.7071))} A${n(rx)} ${n(ry)} 0 0 1 ${n(X(0.7071))} ${n(Y(0))} Z"/>`;
    }
    case 'plus': {
      const t = Math.min(w, hh) / 3;
      const cx = x + w / 2;
      const cy = y + hh / 2;
      return poly([
        [cx - t / 2, y],
        [cx + t / 2, y],
        [cx + t / 2, cy - t / 2],
        [x + w, cy - t / 2],
        [x + w, cy + t / 2],
        [cx + t / 2, cy + t / 2],
        [cx + t / 2, y + hh],
        [cx - t / 2, y + hh],
        [cx - t / 2, cy + t / 2],
        [x, cy + t / 2],
        [x, cy - t / 2],
        [cx - t / 2, cy - t / 2],
      ]);
    }
    case 'callout':
      return `<path d="${callout(x, y, w, hh, g.tail).d}"/>`;
    case 'banner': {
      const k = Math.min(w * 0.12, hh * 0.5);
      return poly([
        [x, y],
        [x + w, y],
        [x + w - k, y + hh / 2],
        [x + w, y + hh],
        [x, y + hh],
        [x + k, y + hh / 2],
      ]);
    }
    case 'chevron': {
      const k = Math.min(w * 0.45, hh * 0.5);
      return poly([
        [x, y],
        [x + w - k, y],
        [x + w, y + hh / 2],
        [x + w - k, y + hh],
        [x, y + hh],
        [x + k, y + hh / 2],
      ]);
    }
    case 'arrow-r':
      return blockArrow(x, y, w, hh);
    case 'arrow-lr':
      return blockArrow(x, y, w, hh, true);
    case 'arrow-l':
      return `<g transform="rotate(180 ${n(x + w / 2)} ${n(y + hh / 2)})">${blockArrow(x, y, w, hh)}</g>`;
    case 'arrow-u':
    case 'arrow-d':
    case 'arrow-ud': {
      // draw a horizontal arrow in a rotated box
      const cx = x + w / 2;
      const cy = y + hh / 2;
      const inner = blockArrow(cx - hh / 2, cy - w / 2, hh, w, id === 'arrow-ud');
      return `<g transform="rotate(${id === 'arrow-d' ? 90 : -90} ${n(cx)} ${n(cy)})">${inner}</g>`;
    }
    default:
      return `<rect x="${x}" y="${y}" width="${n(w)}" height="${n(hh)}"/>`;
  }
}

/** Splits text into lines that fit `max` px (measured with the same font). */
function wrapText(text, max, size, bold) {
  const ctx = (wrapText.c ||= document.createElement('canvas').getContext('2d'));
  ctx.font = `${bold ? 700 : 400} ${size}px ${FONT}`;
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      const t = line ? line + ' ' + word : word;
      if (line && ctx.measureText(t).width > max) {
        out.push(line);
        line = word;
      } else line = t;
    }
    out.push(line);
  }
  return out;
}

export function shapeSvg(g) {
  const s = shapeById(g.type);
  const sw = g.stroke !== 'none' ? Number(g.sw) || 0 : 0;
  const paint = s.line
    ? `fill="none" stroke="${esc(g.stroke === 'none' ? '#2f2622' : g.stroke)}" stroke-width="${Math.max(1, sw)}"`
    : `fill="${esc(g.fill || 'none')}" stroke="${esc(g.stroke || 'none')}" stroke-width="${sw}" stroke-linejoin="round"`;
  const dash = g.dash && sw ? ` stroke-dasharray="${n(sw * 3)} ${n(sw * 2)}"` : '';
  let text = '';
  if (g.text && !s.line) {
    const rot = [90, 180, 270].includes(Number(g.rot)) ? Number(g.rot) : 0;
    const tb0 = textBox(g);
    // turned a quarter, the text runs along the shape's height
    const tb = rot % 180 ? { ...tb0, maxW: tb0.maxH, maxH: tb0.maxW } : tb0;
    // the chosen size, shrunk until the text fits the shape's body
    let size = Number(g.size) || 16;
    let lines = wrapText(g.text, tb.maxW, size, g.bold);
    const widest = (ls, sz) => Math.max(...ls.map((l) => textWidth(l, sz, g.bold ? 700 : 400)));
    while (size > 7 && (widest(lines, size) > tb.maxW || lines.length * size * 1.25 > tb.maxH)) {
      size = Math.max(7, size - 1);
      lines = wrapText(g.text, tb.maxW, size, g.bold);
    }
    const lh = size * 1.25;
    const y0 = tb.cy - ((lines.length - 1) * lh) / 2;
    text = `<text${rot ? ` transform="rotate(${rot} ${n(tb.cx)} ${n(tb.cy)})"` : ''} text-anchor="middle" font-family="${esc(FONT)}" font-size="${size}" font-weight="${g.bold ? 700 : 400}" fill="${esc(g.color || INK)}">${lines.map((l, i) => `<tspan x="${n(tb.cx)}" y="${n(y0 + i * lh)}" dominant-baseline="central">${esc(l)}</tspan>`).join('')}</text>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${g.w}" height="${g.h}" viewBox="0 0 ${g.w} ${g.h}"><g ${paint}${dash}>${shapeBody(g)}</g>${text}</svg>`;
}

// ---------------------------------------------------------------- charts
export const CHART_TYPES = [
  { id: 'column', label: 'Colunas', icon: 'ChartColumn' },
  { id: 'stacked', label: 'Colunas empilhadas', icon: 'ChartColumnStacked' },
  { id: 'bar', label: 'Barras', icon: 'ChartBar' },
  { id: 'line', label: 'Linhas', icon: 'ChartLine' },
  { id: 'area', label: 'Área', icon: 'ChartArea' },
  { id: 'pie', label: 'Pizza', icon: 'ChartPie' },
  { id: 'donut', label: 'Rosca', icon: 'CircleDashed' },
];

export const chartDefaults = () => ({
  kind: 'chart',
  type: 'column',
  title: 'Vendas por trimestre',
  labels: ['1º tri', '2º tri', '3º tri', '4º tri'],
  series: [
    { name: '2025', values: [42, 55, 48, 63] },
    { name: '2026', values: [50, 61, 58, 72] },
  ],
  style: 'modern',
  legend: true,
  values: false,
  w: 600,
  h: 340,
});

/** Round axis maximum and step (1, 2, 2.5, 5 × 10^k). */
function niceScale(min, max, ticks = 5) {
  if (min === max) max = min + 1;
  const span = max - min;
  const raw = span / ticks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
  return { lo: Math.floor(min / step) * step, hi: Math.ceil(max / step) * step, step };
}

/** Visual styles; every one keeps the categorical colours in fixed order. */
export const CHART_STYLES = [
  { id: 'modern', label: 'Moderno' },
  { id: 'dark', label: 'Escuro' },
  { id: 'classic', label: 'Clássico' },
];
// series colours lifted for the dark card (same hues, same order)
const SERIES_DARK = ['#4d9bff', '#ff8a4d', '#1fd1a5', '#ffc94a', '#ff96c3', '#45c75a', '#9a85ff', '#ff6b6e'];

function chartTheme(style) {
  if (style === 'dark')
    return { id: 'dark', card: ['#33285e', '#1c1636'], border: 'rgba(255,255,255,0.08)', ink: '#f4f1ff', ink2: '#b0a8d6', grid: 'rgba(255,255,255,0.10)', dash: '3 5', base: 'rgba(255,255,255,0.22)', surface: '#271f4a', colors: SERIES_DARK, modern: true, glow: true, track: 'rgba(255,255,255,0.06)' };
  if (style === 'modern')
    return { id: 'modern', card: ['#ffffff', '#f6f7fb'], border: '#e7e8f0', ink: '#1f2335', ink2: '#7c8196', grid: '#e9eaf2', dash: '3 5', base: '#d3d6e2', surface: '#ffffff', colors: SERIES, modern: true, glow: false, track: null };
  return { id: 'classic', card: null, border: null, ink: INK, ink2: INK_2, grid: GRID, dash: null, base: '#9a9a9a', surface: '#ffffff', colors: SERIES, modern: false, glow: false, track: null };
}

const txt = (x, y, s, { size = 12, color = INK_2, anchor = 'start', weight = 400, base = 'central' } = {}) =>
  `<text x="${n(x)}" y="${n(y)}" font-family="${esc(FONT)}" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}" dominant-baseline="${base}">${esc(s)}</text>`;

/** Bar with a rounded data-end (radius r) and a square base. dir: up | down | right | left */
function bar(x, y, w, hh, dir, color, rr = 4) {
  const r = Math.min(rr, (dir === 'up' || dir === 'down' ? w : hh) / 2, dir === 'up' || dir === 'down' ? hh : w);
  if (r <= 0.5) return `<rect x="${n(x)}" y="${n(y)}" width="${n(Math.max(0, w))}" height="${n(Math.max(0, hh))}" fill="${color}"/>`;
  let d;
  if (dir === 'up') d = `M${n(x)} ${n(y + hh)} V${n(y + r)} Q${n(x)} ${n(y)} ${n(x + r)} ${n(y)} H${n(x + w - r)} Q${n(x + w)} ${n(y)} ${n(x + w)} ${n(y + r)} V${n(y + hh)} Z`;
  else if (dir === 'down') d = `M${n(x)} ${n(y)} V${n(y + hh - r)} Q${n(x)} ${n(y + hh)} ${n(x + r)} ${n(y + hh)} H${n(x + w - r)} Q${n(x + w)} ${n(y + hh)} ${n(x + w)} ${n(y + hh - r)} V${n(y)} Z`;
  else if (dir === 'right') d = `M${n(x)} ${n(y)} H${n(x + w - r)} Q${n(x + w)} ${n(y)} ${n(x + w)} ${n(y + r)} V${n(y + hh - r)} Q${n(x + w)} ${n(y + hh)} ${n(x + w - r)} ${n(y + hh)} H${n(x)} Z`;
  else d = `M${n(x + w)} ${n(y)} H${n(x + r)} Q${n(x)} ${n(y)} ${n(x)} ${n(y + r)} V${n(y + hh - r)} Q${n(x)} ${n(y + hh)} ${n(x + r)} ${n(y + hh)} H${n(x + w)} Z`;
  return `<path d="${d}" fill="${color}"/>`;
}

function textWidth(s, size, weight = 400) {
  const ctx = (textWidth.c ||= document.createElement('canvas').getContext('2d'));
  ctx.font = `${weight} ${size}px ${FONT}`;
  return ctx.measureText(String(s)).width;
}

/** Legend row(s): a colour mark beside each name; returns svg and its height. */
function legendRow(names, x0, y0, maxW, shape, T) {
  let x = x0;
  let y = y0;
  let out = '';
  for (const [i, name] of names.entries()) {
    const c = T.colors[i % 8];
    const w = 18 + textWidth(name, 12) + 18;
    if (x + w > x0 + maxW && x > x0) {
      x = x0;
      y += 20;
    }
    if (T.modern) out += `<circle cx="${n(x + 5)}" cy="${n(y)}" r="5" fill="${c}"/>`;
    else out += shape === 'line' ? `<line x1="${n(x)}" y1="${n(y)}" x2="${n(x + 12)}" y2="${n(y)}" stroke="${c}" stroke-width="2.5" stroke-linecap="round"/>` : `<rect x="${n(x)}" y="${n(y - 5)}" width="10" height="10" rx="2" fill="${c}"/>`;
    out += txt(x + 17, y, name, { color: T.modern ? T.ink2 : INK, weight: T.modern ? 600 : 400 });
    x += w;
  }
  return { svg: out, height: y - y0 + 20 };
}

/** Monotone cubic curve through the points (never overshoots between values). */
function smoothPath(pts) {
  if (pts.length < 3) return pts.map(([x, y], i) => `${i ? 'L' : 'M'}${n(x)} ${n(y)}`).join(' ');
  const k = pts.length;
  const dx = [];
  const sl = [];
  for (let i = 0; i < k - 1; i++) {
    dx[i] = pts[i + 1][0] - pts[i][0];
    sl[i] = (pts[i + 1][1] - pts[i][1]) / (dx[i] || 1);
  }
  const m = [sl[0]];
  for (let i = 1; i < k - 1; i++) m[i] = sl[i - 1] * sl[i] <= 0 ? 0 : (3 * (dx[i - 1] + dx[i])) / ((2 * dx[i] + dx[i - 1]) / sl[i - 1] + (dx[i] + 2 * dx[i - 1]) / sl[i]);
  m[k - 1] = sl[k - 2];
  let d = `M${n(pts[0][0])} ${n(pts[0][1])}`;
  for (let i = 0; i < k - 1; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    const h3 = dx[i] / 3;
    d += ` C${n(x0 + h3)} ${n(y0 + m[i] * h3)} ${n(x1 - h3)} ${n(y1 - m[i + 1] * h3)} ${n(x1)} ${n(y1)}`;
  }
  return d;
}

/** Shared <defs>: per-series gradients and the glow filter. */
function chartDefs(T, count) {
  if (!T.modern) return '';
  let d = '<defs>';
  d += `<linearGradient id="card" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="${T.card[0]}"/><stop offset="1" stop-color="${T.card[1]}"/></linearGradient>`;
  for (let j = 0; j < Math.max(1, count); j++) {
    const c = T.colors[j % 8];
    d += `<linearGradient id="gv${j}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}"/><stop offset="1" stop-color="${c}" stop-opacity="${T.glow ? 0.45 : 0.6}"/></linearGradient>`;
    d += `<linearGradient id="gh${j}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${c}" stop-opacity="${T.glow ? 0.45 : 0.6}"/><stop offset="1" stop-color="${c}"/></linearGradient>`;
    d += `<linearGradient id="ga${j}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity="${T.glow ? 0.5 : 0.32}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient>`;
  }
  if (T.glow) d += '<filter id="glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>';
  return d + '</defs>';
}

const chartFrame = (W, H, T, body, count) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${chartDefs(T, count)}${
    T.card ? `<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="18" fill="url(#card)" stroke="${T.border}"/>` : `<rect width="${W}" height="${H}" fill="#ffffff"/>`
  }${body}</svg>`;

export function chartSvg(g) {
  const T = chartTheme(g.style);
  const W = g.w || 600;
  const H = g.h || 340;
  const labels = (g.labels || []).map((l) => String(l ?? ''));
  const series = (g.series || []).slice(0, 8).map((s) => ({ name: String(s.name ?? ''), values: labels.map((_, i) => Number(s.values?.[i]) || 0) }));
  const pad = T.modern ? 22 : 14;
  const fill = (j, dir = 'v') => (T.modern ? `url(#g${dir}${j})` : T.colors[j % 8]);
  let out = '';
  let top = T.modern ? 18 : 14;
  if (g.title) {
    out += T.modern ? txt(pad, top + 10, g.title, { size: 16, color: T.ink, weight: 700 }) : txt(W / 2, top + 9, g.title, { size: 15, color: INK, anchor: 'middle', weight: 700 });
    top += T.modern ? 34 : 30;
  } else if (T.modern) top += 6;
  const round = g.type === 'pie' || g.type === 'donut';

  if (round) {
    // one series, part-to-whole; past 8 slices the rest folds into "Outros"
    let items = labels.map((l, i) => ({ label: l, v: Math.max(0, series[0]?.values[i] || 0) })).filter((it) => it.v > 0);
    if (items.length > 8) {
      const rest = items.slice(7).reduce((a, b) => a + b.v, 0);
      items = [...items.slice(0, 7), { label: 'Outros', v: rest }];
    }
    const total = items.reduce((a, b) => a + b.v, 0) || 1;
    const leg = g.legend !== false ? legendRow(items.map((it) => it.label), pad, top + 8, W - pad * 2, 'square', T) : { svg: '', height: 0 };
    out += leg.svg;
    top += leg.height + (leg.height ? 6 : 0);
    const cx = W / 2;
    const cy = top + (H - top - pad) / 2;
    const r = Math.max(10, Math.min(W / 2 - pad, (H - top - pad) / 2));
    const ri = g.type === 'donut' ? r * (T.modern ? 0.68 : 0.58) : 0;
    if (T.modern && ri) out += `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n((r + ri) / 2)}" fill="none" stroke="${T.track || T.grid}" stroke-width="${n(r - ri)}"/>`;
    let a0 = -Math.PI / 2;
    let slices = '';
    for (const [i, it] of items.entries()) {
      const a1 = a0 + (it.v / total) * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (a, rr) => `${n(cx + rr * Math.cos(a))} ${n(cy + rr * Math.sin(a))}`;
      const full = items.length === 1;
      const d = full
        ? ri
          ? `M${p(0, r)} A${r} ${r} 0 1 1 ${p(Math.PI, r)} A${r} ${r} 0 1 1 ${p(0, r)} M${p(0, ri)} A${ri} ${ri} 0 1 0 ${p(Math.PI, ri)} A${ri} ${ri} 0 1 0 ${p(0, ri)} Z`
          : `M${p(0, r)} A${r} ${r} 0 1 1 ${p(Math.PI, r)} A${r} ${r} 0 1 1 ${p(0, r)} Z`
        : ri
          ? `M${p(a0, r)} A${r} ${r} 0 ${large} 1 ${p(a1, r)} L${p(a1, ri)} A${ri} ${ri} 0 ${large} 0 ${p(a0, ri)} Z`
          : `M${n(cx)} ${n(cy)} L${p(a0, r)} A${r} ${r} 0 ${large} 1 ${p(a1, r)} Z`;
      // surface gap between slices
      slices += `<path d="${d}" fill="${T.colors[i % 8]}" stroke="${T.surface}" stroke-width="${T.modern ? 3 : 2}" stroke-linejoin="round" fill-rule="evenodd"/>`;
      const share = it.v / total;
      if (g.values !== false && share >= 0.06) {
        const am = (a0 + a1) / 2;
        const rl = ri ? (r + ri) / 2 : r * 0.62;
        slices += txt(cx + rl * Math.cos(am), cy + rl * Math.sin(am), Math.round(share * 100) + '%', { size: 12, color: '#ffffff', anchor: 'middle', weight: 700 });
      }
      a0 = a1;
    }
    out += T.glow ? `<g filter="url(#glow)">${slices}</g>` : slices;
    if (g.type === 'donut') {
      if (T.modern) {
        const big = Math.max(14, Math.min(28, ri * 0.42));
        out += txt(cx, cy - big * 0.28, fmt(total), { size: big, color: T.ink, anchor: 'middle', weight: 700 });
        out += txt(cx, cy + big * 0.62, 'Total', { size: 11, color: T.ink2, anchor: 'middle', weight: 600 });
      } else out += txt(cx, cy, fmt(total), { size: 18, color: INK, anchor: 'middle', weight: 700 });
    }
    return chartFrame(W, H, T, out, 0);
  }

  const multi = series.length >= 2;
  if (multi && g.legend !== false) {
    const leg = legendRow(series.map((s) => s.name), pad, top + 6, W - pad * 2, g.type === 'line' ? 'line' : 'square', T);
    out += leg.svg;
    top += leg.height + 4;
  }
  const stacked = g.type === 'stacked';
  const all = stacked ? labels.map((_, i) => series.reduce((a, s) => a + Math.max(0, s.values[i]), 0)) : series.flatMap((s) => s.values);
  const lo0 = Math.min(0, ...all, stacked ? 0 : Infinity);
  const hi0 = Math.max(0, ...all);
  const sc = niceScale(lo0, hi0);
  const ticks = [];
  for (let v = sc.lo; v <= sc.hi + sc.step / 2; v += sc.step) ticks.push(n(v));
  const tickW = Math.max(...ticks.map((t) => textWidth(fmt(t), 11)));
  const horiz = g.type === 'bar';
  const gridLine = (x1, y1, x2, y2) => `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${T.grid}" stroke-width="1"${T.dash ? ` stroke-dasharray="${T.dash}"` : ''}/>`;
  const allPos = all.every((v) => v >= 0);
  let marks = '';

  if (horiz) {
    const labW = Math.min(W * 0.32, Math.max(...labels.map((l) => textWidth(l, 12)), 10) + 8);
    const x0 = pad + labW;
    const x1 = W - pad - 10;
    const y0 = top + 6;
    const y1 = H - pad - 18;
    const X = (v) => x0 + ((v - sc.lo) / (sc.hi - sc.lo)) * (x1 - x0);
    for (const t of ticks) {
      out += gridLine(X(t), y0, X(t), y1);
      out += txt(X(t), y1 + 12, fmt(t), { size: 11, anchor: 'middle', color: T.ink2 });
    }
    const band = (y1 - y0) / Math.max(1, labels.length);
    const k = Math.max(1, series.length);
    const gap = T.modern ? 4 : 2;
    const bh = Math.min(T.modern ? 16 : 24, (band * 0.72 - (k - 1) * gap) / k);
    const groupH = bh * k + (k - 1) * gap;
    labels.forEach((l, i) => {
      const gy = y0 + band * i + (band - groupH) / 2;
      out += txt(x0 - 8, y0 + band * i + band / 2, l, { size: 12, color: T.modern ? T.ink2 : INK, anchor: 'end', weight: T.modern ? 600 : 400 });
      series.forEach((s, j) => {
        const v = s.values[i];
        const a = X(Math.min(0, v));
        const b = X(Math.max(0, v));
        const y = gy + j * (bh + gap);
        if (T.track && allPos) marks += bar(X(0), y, x1 - X(0), bh, 'right', T.track, bh / 2);
        marks += bar(a, y, b - a, bh, v < 0 ? 'left' : 'right', fill(j, 'h'), T.modern ? bh / 2 : 4);
        if (g.values && textWidth(fmt(v), 11) + 6 < x1 - b + 8) marks += txt(v < 0 ? a - 4 : b + 4, y + bh / 2, fmt(v), { size: 11, color: T.ink, anchor: v < 0 ? 'end' : 'start', weight: T.modern ? 600 : 400 });
      });
    });
    if (!T.modern || !allPos) out += `<line x1="${n(X(0))}" y1="${n(y0)}" x2="${n(X(0))}" y2="${n(y1)}" stroke="${T.base}" stroke-width="1"/>`;
  } else {
    const x0 = pad + tickW + 8;
    const x1 = W - pad - (g.type === 'line' && g.values ? 30 : 4);
    const y0 = top + 10;
    const y1 = H - pad - 20;
    const Y = (v) => y1 - ((v - sc.lo) / (sc.hi - sc.lo)) * (y1 - y0);
    for (const t of ticks) {
      out += gridLine(x0, Y(t), x1, Y(t));
      out += txt(x0 - 8, Y(t), fmt(t), { size: 11, anchor: 'end', color: T.ink2 });
    }
    const band = (x1 - x0) / Math.max(1, labels.length);
    const step = Math.max(1, Math.ceil(labels.reduce((m, l) => Math.max(m, textWidth(l, 11)), 0) / (band - 6)));
    labels.forEach((l, i) => {
      if (i % step === 0) out += txt(x0 + band * i + band / 2, y1 + 14, l, { size: 11, color: T.ink2, anchor: 'middle', weight: T.modern ? 600 : 400 });
    });
    if (g.type === 'column' || stacked) {
      const k = stacked ? 1 : Math.max(1, series.length);
      const gap = T.modern ? 5 : 2;
      const bw = Math.min(T.modern ? 18 : 24, (band * 0.72 - (k - 1) * gap) / k);
      const groupW = bw * k + (k - 1) * gap;
      const rad = T.modern ? bw / 2 : 4;
      labels.forEach((_, i) => {
        const gx = x0 + band * i + (band - groupW) / 2;
        let acc = 0;
        series.forEach((s, j) => {
          const v = s.values[i];
          if (stacked) {
            if (v <= 0) return;
            const yTop = Y(acc + v);
            const yBot = Y(acc);
            const isTop = series.slice(j + 1).every((o) => !(o.values[i] > 0));
            if (T.track && !acc) marks += bar(gx, y0, bw, Y(0) - y0, 'up', T.track, rad);
            // surface gap between stacked segments
            const segH = Math.max(0, yBot - yTop - (acc ? 2 : 0));
            marks += isTop ? bar(gx, yTop, bw, segH, 'up', fill(j), rad) : `<rect x="${n(gx)}" y="${n(yTop)}" width="${n(bw)}" height="${n(segH)}" fill="${fill(j)}"/>`;
            acc += v;
            if (isTop && g.values) marks += txt(gx + bw / 2, yTop - 9, fmt(acc), { size: 11, color: T.ink, anchor: 'middle', weight: T.modern ? 600 : 400 });
            return;
          }
          const x = gx + j * (bw + gap);
          const a = Y(Math.max(0, v));
          const b = Y(Math.min(0, v));
          if (T.track && allPos) marks += bar(x, y0, bw, Y(0) - y0, 'up', T.track, rad);
          marks += bar(x, a, bw, b - a, v < 0 ? 'down' : 'up', fill(j), rad);
          if (g.values && textWidth(fmt(v), 11) <= bw + 14) marks += txt(x + bw / 2, v < 0 ? b + 9 : a - 9, fmt(v), { size: 11, color: T.ink, anchor: 'middle', weight: T.modern ? 600 : 400 });
        });
      });
    } else {
      // line / area: lines with markers ringed in the surface colour
      const base = Y(Math.max(sc.lo, 0));
      const lines = series.map((s) => s.values.map((v, i) => [x0 + band * i + band / 2, Y(v)]));
      const pathOf = (pts) => (T.modern ? smoothPath(pts) : pts.map(([x, y], i) => `${i ? 'L' : 'M'}${n(x)} ${n(y)}`).join(' '));
      // all area fills first, then every line on top, so no series hides another's line
      if (g.type === 'area')
        lines.forEach((pts, j) => {
          if (!pts.length) return;
          const op = series.length > 1 ? 0.22 : 0.3;
          marks += `<path d="${pathOf(pts)} L${n(pts.at(-1)[0])} ${n(base)} L${n(pts[0][0])} ${n(base)} Z" fill="${T.modern && series.length === 1 ? `url(#ga${j})` : T.colors[j % 8]}"${T.modern && series.length === 1 ? '' : ` fill-opacity="${T.glow ? op * 0.8 : op}"`}/>`;
        });
      lines.forEach((pts, j) => {
        const c = T.colors[j % 8];
        if (!pts.length) return;
        marks += `<path d="${pathOf(pts)}" fill="none" stroke="${c}" stroke-width="${T.modern ? 3 : 2}" stroke-linejoin="round" stroke-linecap="round"${T.glow ? ' filter="url(#glow)"' : ''}/>`;
        if (pts.length <= 24)
          for (const [x, y] of pts)
            marks += T.modern ? `<circle cx="${n(x)}" cy="${n(y)}" r="4.5" fill="${T.glow ? '#ffffff' : T.surface}" stroke="${c}" stroke-width="2.5"${T.glow ? ' filter="url(#glow)"' : ''}/>` : `<circle cx="${n(x)}" cy="${n(y)}" r="4" fill="${c}" stroke="#ffffff" stroke-width="2"/>`;
        if (g.values) marks += txt(pts.at(-1)[0] + 9, pts.at(-1)[1], fmt(series[j].values.at(-1)), { size: 11, color: T.ink, weight: T.modern ? 600 : 400 });
      });
    }
    if (!T.modern || !allPos || g.type === 'line' || g.type === 'area') out += `<line x1="${n(x0)}" y1="${n(Y(0))}" x2="${n(x1)}" y2="${n(Y(0))}" stroke="${T.base}" stroke-width="1"/>`;
  }
  out += T.glow && (g.type === 'column' || stacked || horiz) ? `<g filter="url(#glow)">${marks}</g>` : marks;
  return chartFrame(W, H, T, out, series.length);
}

// ---------------------------------------------------------------- shared
export const graphicSvg = (g) => (g.kind === 'chart' ? chartSvg(g) : shapeSvg(g));
export const svgDataUrl = (svg) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
export const graphicAttrs = (g) => ({ src: svgDataUrl(graphicSvg(g)), width: Math.round(g.w), graphic: JSON.stringify(g), alt: g.kind === 'chart' ? g.title || 'Gráfico' : shapeById(g.type).label });

/** PNG data URL of an SVG image (Word does not take SVG without extra software). */
export async function svgToPng(src, width, height) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const w = width || img.naturalWidth || 300;
  const hh = height || Math.round((w * (img.naturalHeight || 150)) / (img.naturalWidth || 300));
  const c = document.createElement('canvas');
  c.width = Math.round(w * 2);
  c.height = Math.round(hh * 2);
  const ctx = c.getContext('2d');
  ctx.scale(2, 2);
  ctx.drawImage(img, 0, 0, w, hh);
  return { src: c.toDataURL('image/png'), w: Math.round(w), h: Math.round(hh) };
}

// ---------------------------------------------------------------- dialogs
const colorField = (label, value, onPick, { allowNone = true } = {}) => {
  const row = h('div.gx-colors');
  const custom = h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(value) ? value : '#257de0', title: 'Outra cor' });
  const mark = (v) => row.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.c === v));
  const pick = (v) => (onPick(v), mark(v));
  custom.addEventListener('input', () => pick(custom.value));
  if (allowNone) row.append(h('button.none', { type: 'button', title: 'Sem cor', dataset: { c: 'none' }, onclick: () => pick('none') }, icon('Ban')));
  SHAPE_COLORS.forEach((c) => row.append(h('button', { type: 'button', title: c, dataset: { c }, style: { background: c }, onclick: () => pick(c) })));
  row.append(h('label.gx-custom', { title: 'Outra cor' }, custom, icon('Pipette')));
  setTimeout(() => mark(value));
  return h('div.field', {}, h('label', {}, label), row);
};

const numField = (label, value, onInput, attrs = {}) => {
  const input = h('input.input', { type: 'number', value, ...attrs });
  input.addEventListener('input', () => onInput(parseFloat(input.value)));
  return h('div.field', {}, h('label', {}, label), input);
};

/** Shape picker and properties; resolves with the graphic recipe or null. */
export async function shapeDialog(initial) {
  let g = { ...(initial || shapeDefaults('arrow-r')) };
  const preview = h('div.gx-preview');
  const render = () => (preview.innerHTML = shapeSvg(g));
  const groups = {};
  for (const s of SHAPES) (groups[s.group] ||= []).push(s);
  const picker = h('div.gx-shapes');
  const sizeW = h('input.input', { type: 'number', min: 10, max: 1600, value: g.w });
  const sizeH = h('input.input', { type: 'number', min: 10, max: 1600, value: g.h });
  const lineOnly = () => shapeById(g.type).line;
  const props = h('div.gx-props');
  const buildProps = () => {
    const tail = h('select.select.gx-tail', {}, TAILS.map(([id, label]) => h('option', { value: id, selected: (g.tail || 'bl') === id }, label)));
    tail.addEventListener('change', () => ((g.tail = tail.value), render()));
    const rotSel = h('select.select.gx-tail', {}, [[0, 'Horizontal'], [90, 'Girar 90° (de cima para baixo)'], [270, 'Girar 270° (de baixo para cima)'], [180, 'De cabeça para baixo (180°)']].map(([v, label]) => h('option', { value: v, selected: (Number(g.rot) || 0) === v }, label)));
    rotSel.addEventListener('change', () => ((g.rot = Number(rotSel.value)), render()));
    const text = h('textarea.input', { rows: 3, placeholder: 'Texto dentro da forma (opcional)' }, g.text || '');
    text.addEventListener('input', () => ((g.text = text.value), render()));
    const bold = h('label.check', {}, h('input', { type: 'checkbox', checked: !!g.bold, onchange: (e) => ((g.bold = e.target.checked), render()) }), 'Negrito');
    const dash = h('label.check', {}, h('input', { type: 'checkbox', checked: !!g.dash, onchange: (e) => ((g.dash = e.target.checked), render()) }), 'Tracejado');
    props.replaceChildren(
      lineOnly() ? null : colorField('Preenchimento', g.fill, (v) => ((g.fill = v), render())),
      colorField(lineOnly() ? 'Cor da linha' : 'Contorno', g.stroke, (v) => ((g.stroke = v), render()), { allowNone: !lineOnly() }),
      h('div.gx-row', {}, numField('Espessura (px)', g.sw, (v) => ((g.sw = Math.max(0, Math.min(30, v || 0))), render()), { min: 0, max: 30 }), h('div.field.gx-checks', {}, h('label', {}, ' '), dash)),
      g.type === 'callout' ? h('div.field', {}, h('label', {}, 'Origem do balão (ponta)'), tail) : null,
      lineOnly() ? null : h('div.field', {}, h('label', {}, 'Texto'), text),
      lineOnly() ? null : h('div.field', {}, h('label', {}, 'Rotação do texto'), rotSel),
      lineOnly() ? null : h('div.gx-row', {}, numField('Tamanho do texto', g.size, (v) => ((g.size = Math.max(6, Math.min(96, v || 16))), render()), { min: 6, max: 96 }), h('div.field.gx-checks', {}, h('label', {}, ' '), bold)),
      lineOnly() ? null : colorField('Cor do texto', g.color, (v) => ((g.color = v === 'none' ? INK : v), render()), { allowNone: false }),
    );
  };
  for (const [name, list] of Object.entries(groups)) {
    picker.append(h('div.gx-group-label', {}, name));
    picker.append(
      h(
        'div.gx-group',
        {},
        list.map((s) => {
          const mini = { ...shapeDefaults(s.id), w: s.w, h: s.h, fill: s.line ? 'none' : 'currentColor', stroke: s.line ? 'currentColor' : 'none', sw: s.line ? Math.max(4, (s.w + s.h) / 40) : 0 };
          const b = h('button.gx-shape', { type: 'button', title: s.label, dataset: { id: s.id } });
          b.innerHTML = shapeSvg(mini).replace('<svg ', '<svg preserveAspectRatio="xMidYMid meet" ').replace(/width="\d+" height="\d+"/, 'width="30" height="30"');
          b.addEventListener('click', () => {
            const wasLine = lineOnly();
            const d = shapeDefaults(s.id);
            g = { ...g, type: s.id, w: d.w, h: d.h };
            if (wasLine !== !!s.line) Object.assign(g, { fill: d.fill, stroke: d.stroke, sw: d.sw });
            sizeW.value = g.w;
            sizeH.value = g.h;
            picker.querySelectorAll('.gx-shape').forEach((x) => x.classList.toggle('on', x.dataset.id === s.id));
            buildProps();
            render();
          });
          b.classList.toggle('on', s.id === g.type);
          return b;
        }),
      ),
    );
  }
  sizeW.addEventListener('input', () => ((g.w = Math.max(10, parseInt(sizeW.value, 10) || 10)), render()));
  sizeH.addEventListener('input', () => ((g.h = Math.max(10, parseInt(sizeH.value, 10) || 10)), render()));
  buildProps();
  render();
  const body = h(
    'div.gx-dialog',
    {},
    h('div.gx-left', {}, picker),
    h('div.gx-right', {}, preview, h('div.gx-row', {}, h('div.field', {}, h('label', {}, 'Largura (px)'), sizeW), h('div.field', {}, h('label', {}, 'Altura (px)'), sizeH)), props),
  );
  const r = await modal({ title: initial ? 'Editar forma' : 'Inserir forma', icon: 'Shapes', body, wide: true, actions: [{ label: 'Cancelar', value: null }, { label: initial ? 'Aplicar' : 'Inserir', value: 'ok', primary: true }] });
  return r === 'ok' ? g : null;
}

/** Chart type, data grid (paste from a spreadsheet works) and options. */
export async function chartDialog(initial, maxWidth) {
  const g = JSON.parse(JSON.stringify(initial || chartDefaults()));
  if (!initial && maxWidth && maxWidth < g.w) Object.assign(g, { w: Math.max(260, maxWidth), h: Math.round((g.h * Math.max(260, maxWidth)) / g.w) });
  const preview = h('div.gx-preview.chart');
  const render = () => (preview.innerHTML = chartSvg({ ...g, w: g.w, h: g.h }));
  const grid = h('table.gx-grid');
  const round = () => g.type === 'pie' || g.type === 'donut';

  const buildGrid = () => {
    const head = h(
      'tr',
      {},
      h('th', {}, ''),
      g.series.map((s, j) => {
        const inp = h('input', { value: s.name, placeholder: `Série ${j + 1}` });
        inp.addEventListener('input', () => ((s.name = inp.value), render()));
        const del = g.series.length > 1 ? h('button.gx-del', { type: 'button', title: 'Remover série', onclick: () => (g.series.splice(j, 1), buildGrid(), render()) }, icon('X')) : null;
        return h('th', { class: round() && j > 0 ? 'off' : '' }, h('i.gx-sw', { style: { background: SERIES[j % 8] } }), inp, del);
      }),
    );
    const rows = g.labels.map((l, i) => {
      const lab = h('input', { value: l, placeholder: `Categoria ${i + 1}` });
      lab.addEventListener('input', () => ((g.labels[i] = lab.value), render()));
      lab.addEventListener('paste', (e) => pasteTable(e, i, -1));
      const del = g.labels.length > 1 ? h('button.gx-del', { type: 'button', title: 'Remover linha', onclick: () => (g.labels.splice(i, 1), g.series.forEach((s) => s.values.splice(i, 1)), buildGrid(), render()) }, icon('X')) : null;
      return h(
        'tr',
        {},
        h('th', {}, lab, del),
        g.series.map((s, j) => {
          const inp = h('input', { value: s.values[i] ?? '', inputmode: 'decimal' });
          inp.addEventListener('input', () => ((s.values[i] = parseFloat(inp.value.replace(/\./g, '').replace(',', '.')) || 0), render()));
          inp.addEventListener('paste', (e) => pasteTable(e, i, j));
          return h('td', { class: round() && j > 0 ? 'off' : '' }, inp);
        }),
      );
    });
    grid.replaceChildren(h('thead', {}, head), h('tbody', {}, rows));
  };
  // a block copied from Excel/Sheets arrives as tab-separated lines
  const pasteTable = (e, i0, j0) => {
    const t = e.clipboardData?.getData('text/plain') || '';
    if (!/[\t\n]/.test(t.trim())) return;
    e.preventDefault();
    const rows = t.replace(/\r/g, '').replace(/\n$/, '').split('\n').map((r) => r.split('\t'));
    rows.forEach((cells, di) => {
      const i = i0 + di;
      while (g.labels.length <= i) (g.labels.push(''), g.series.forEach((s) => s.values.push(0)));
      cells.forEach((c, dj) => {
        const j = j0 + dj;
        if (j < 0) return void (g.labels[i] = c.trim());
        if (j >= 8) return;
        while (g.series.length <= j) g.series.push({ name: `Série ${g.series.length + 1}`, values: g.labels.map(() => 0) });
        g.series[j].values[i] = parseFloat(c.replace(/\./g, '').replace(',', '.')) || 0;
      });
    });
    buildGrid();
    render();
  };

  const types = h(
    'div.gx-types',
    {},
    CHART_TYPES.map((t) =>
      h('button', { type: 'button', class: t.id === g.type ? 'on' : '', title: t.label, dataset: { id: t.id }, onclick: (e) => {
        g.type = t.id;
        types.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.id === t.id));
        buildGrid();
        render();
        e.currentTarget.blur();
      } }, icon(t.icon), h('span', {}, t.label)),
    ),
  );
  g.style ||= 'classic'; // charts made before styles existed keep their look
  const styles = h(
    'div.gx-styles',
    {},
    CHART_STYLES.map((st) =>
      h('button', { type: 'button', class: (st.id === g.style ? 'on ' : '') + 'st-' + st.id, dataset: { id: st.id }, onclick: (e) => {
        g.style = st.id;
        styles.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.id === st.id));
        render();
        e.currentTarget.blur();
      } }, h('i'), st.label),
    ),
  );
  const title = h('input.input', { value: g.title || '', placeholder: 'Título do gráfico (opcional)' });
  title.addEventListener('input', () => ((g.title = title.value), render()));
  const check = (key, label) => h('label.check', {}, h('input', { type: 'checkbox', checked: g[key] !== false && !!(g[key] ?? key === 'legend'), onchange: (e) => ((g[key] = e.target.checked), render()) }), label);
  const sizeW = h('input.input', { type: 'number', min: 200, max: 1400, value: g.w });
  const sizeH = h('input.input', { type: 'number', min: 140, max: 1000, value: g.h });
  sizeW.addEventListener('input', () => ((g.w = Math.max(200, parseInt(sizeW.value, 10) || 600)), render()));
  sizeH.addEventListener('input', () => ((g.h = Math.max(140, parseInt(sizeH.value, 10) || 340)), render()));
  buildGrid();
  render();
  const body = h(
    'div.gx-chart',
    {},
    types,
    h(
      'div.gx-chart-main',
      {},
      h(
        'div.gx-data',
        {},
        h('div.field', {}, h('label', {}, 'Título'), title),
        h('div.gx-grid-wrap', { dataset: { ownEnter: '' } }, grid),
        h(
          'div.gx-grid-actions',
          {},
          h('button.btn.sm.ghost', { type: 'button', onclick: () => (g.labels.push(''), g.series.forEach((s) => s.values.push(0)), buildGrid(), render()) }, icon('Plus'), 'Linha'),
          h('button.btn.sm.ghost', { type: 'button', disabled: g.series.length >= 8, onclick: (e) => { if (g.series.length < 8) (g.series.push({ name: `Série ${g.series.length + 1}`, values: g.labels.map(() => 0) }), buildGrid(), render()); e.currentTarget.disabled = g.series.length >= 8; } }, icon('Plus'), 'Série'),
          h('small', {}, 'Dica: cole uma tabela do Excel ou Planilhas numa célula.'),
        ),
      ),
      h('div.gx-chart-side', {}, preview, h('div.field', {}, h('label', {}, 'Estilo'), styles), h('div.gx-row', {}, check('legend', 'Legenda'), check('values', 'Mostrar valores')), h('div.gx-row', {}, h('div.field', {}, h('label', {}, 'Largura (px)'), sizeW), h('div.field', {}, h('label', {}, 'Altura (px)'), sizeH))),
    ),
  );
  const r = await modal({ title: initial ? 'Editar gráfico' : 'Inserir gráfico', icon: 'ChartColumn', body, wide: true, actions: [{ label: 'Cancelar', value: null }, { label: initial ? 'Aplicar' : 'Inserir', value: 'ok', primary: true }] });
  return r === 'ok' ? g : null;
}
