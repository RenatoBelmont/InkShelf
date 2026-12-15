import { h, icon, modal, esc } from '../ui/ui.js';
import { CHART_TYPES, CHART_STYLES, CHART_ICONS, SAMPLES, chartDefaults, chartSvg, staticSvgSrc, chartFontsReady, THEMES } from './chart-kit.js';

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

function textWidth(s, size, weight = 400) {
  const ctx = (textWidth.c ||= document.createElement('canvas').getContext('2d'));
  ctx.font = `${weight} ${size}px ${FONT}`;
  return ctx.measureText(String(s)).width;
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
// drawn by the chart component system (chart-kit.js)
export { CHART_TYPES, CHART_STYLES, chartDefaults, chartSvg };

// ---------------------------------------------------------------- shared
export const graphicSvg = (g) => (g.kind === 'chart' ? chartSvg(g) : shapeSvg(g));
export const svgDataUrl = (svg) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
export const graphicAttrs = (g) => ({ src: svgDataUrl(graphicSvg(g)), width: Math.round(g.w), graphic: JSON.stringify(g), alt: g.kind === 'chart' ? g.title || 'Gráfico' : shapeById(g.type).label });

/** PNG data URL of an SVG image (Word does not take SVG without extra software). */
export async function svgToPng(src, width, height) {
  const img = new Image();
  img.src = staticSvgSrc(src);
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

/** Chart type, style, data grid (paste from a spreadsheet works) and options. */
export async function chartDialog(initial, maxWidth) {
  await chartFontsReady();
  const g = JSON.parse(JSON.stringify(initial || chartDefaults()));
  if (!initial && maxWidth && maxWidth < g.w) Object.assign(g, { w: Math.max(260, maxWidth), h: Math.round((g.h * Math.max(260, maxWidth)) / g.w) });
  g.style ||= 'classic'; // charts made before styles existed keep their look
  g.icon ||= 'auto';
  g.highlight ||= 'none';
  const preview = h('div.gx-preview.chart');
  const render = () => preview.replaceChildren(h('img', { src: svgDataUrl(chartSvg(g)), alt: '' }));
  const grid = h('table.gx-grid');
  const oneSeries = () => ['pie', 'donut', 'progress', 'stats'].includes(g.type);
  const swatch = (j) => (THEMES[g.style] || THEMES.classic).palette[j % 8];
  const hint = h('small.gx-hint');
  const HINTS = {
    progress: 'O centro mostra a parte da primeira linha no total.',
    goals: 'Valores em %. Com uma 2ª série, ela vira a meta (ex.: 8 de 10).',
    heatmap: 'Linhas = semanas (ou o que quiser), colunas = dias. Valores maiores, cor mais forte.',
    stats: 'Cada linha vira um cartão com o número em destaque.',
  };

  const buildGrid = () => {
    const head = h(
      'tr',
      {},
      h('th', {}, ''),
      g.series.map((s, j) => {
        const inp = h('input', { value: s.name, placeholder: `Série ${j + 1}` });
        inp.addEventListener('input', () => ((s.name = inp.value), render()));
        const del = g.series.length > 1 ? h('button.gx-del', { type: 'button', title: 'Remover série', onclick: () => (g.series.splice(j, 1), buildGrid(), render()) }, icon('X')) : null;
        return h('th', { class: oneSeries() && j > 0 ? 'off' : '' }, h('i.gx-sw', { style: { background: swatch(j) } }), inp, del);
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
          return h('td', { class: oneSeries() && j > 0 ? 'off' : '' }, inp);
        }),
      );
    });
    grid.replaceChildren(h('thead', {}, head), h('tbody', {}, rows));
    hint.textContent = HINTS[g.type] || '';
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

  const title = h('input.input', { value: g.title || '', placeholder: 'Título do gráfico (opcional)' });
  title.addEventListener('input', () => ((g.title = title.value), render()));
  // untouched example data follows the type, so each type starts from a sensible sample
  const dataKey = () => JSON.stringify([g.title, g.labels, g.series]);
  const sampleKey = (t) => JSON.stringify([SAMPLES[t].title, SAMPLES[t].labels, SAMPLES[t].series]);
  const types = h(
    'div.gx-types',
    {},
    CHART_TYPES.map((t) =>
      h('button', { type: 'button', class: t.id === g.type ? 'on' : '', title: t.label, dataset: { id: t.id }, onclick: (e) => {
        if (SAMPLES[g.type] && dataKey() === sampleKey(g.type)) {
          Object.assign(g, JSON.parse(JSON.stringify(SAMPLES[t.id])));
          title.value = g.title;
        }
        g.type = t.id;
        types.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.id === t.id));
        buildGrid();
        render();
        e.currentTarget.blur();
      } }, icon(t.icon), h('span', {}, t.label)),
    ),
  );
  const styles = h(
    'div.gx-styles',
    {},
    CHART_STYLES.map((st) =>
      h('button', { type: 'button', class: (st.id === g.style ? 'on ' : '') + 'st-' + st.id, dataset: { id: st.id }, onclick: (e) => {
        g.style = st.id;
        styles.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.id === st.id));
        buildGrid();
        render();
        e.currentTarget.blur();
      } }, h('i'), st.label),
    ),
  );
  const select = (key, options) => {
    const el = h('select.select.gx-sel', {}, options.map(([v, label]) => h('option', { value: v, selected: g[key] === v }, label)));
    el.addEventListener('change', () => ((g[key] = el.value), render()));
    return el;
  };
  const check = (key, label, def) => h('label.check', {}, h('input', { type: 'checkbox', checked: g[key] ?? def, onchange: (e) => ((g[key] = e.target.checked), render()) }), label);
  const sizeW = h('input.input', { type: 'number', min: 200, max: 1400, value: g.w });
  const sizeH = h('input.input', { type: 'number', min: 120, max: 1000, value: g.h });
  sizeW.addEventListener('input', () => ((g.w = Math.max(200, parseInt(sizeW.value, 10) || 600)), render()));
  sizeH.addEventListener('input', () => ((g.h = Math.max(120, parseInt(sizeH.value, 10) || 340)), render()));
  const replay = h('button.btn.sm.ghost', { type: 'button', title: 'Ver a animação de novo', onclick: () => render() }, icon('Play'), 'Animar');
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
        hint,
      ),
      h(
        'div.gx-chart-side',
        {},
        preview,
        h('div.field', {}, h('label', {}, 'Estilo'), styles),
        h('div.gx-row', {}, h('div.field', {}, h('label', {}, 'Ícone do título'), select('icon', CHART_ICONS)), h('div.field', {}, h('label', {}, 'Destaque (balão)'), select('highlight', [['none', 'Nenhum'], ['max', 'Maior valor'], ['last', 'Último valor']]))),
        h('div.gx-row.gx-checks-row', {}, check('legend', 'Legenda', true), check('values', 'Mostrar valores', false), check('anim', 'Animação', true), replay),
        h('div.gx-row', {}, h('div.field', {}, h('label', {}, 'Largura (px)'), sizeW), h('div.field', {}, h('label', {}, 'Altura (px)'), sizeH)),
      ),
    ),
  );
  const r = await modal({ title: initial ? 'Editar gráfico' : 'Inserir gráfico', icon: 'ChartColumn', body, wide: true, actions: [{ label: 'Cancelar', value: null }, { label: initial ? 'Aplicar' : 'Inserir', value: 'ok', primary: true }] });
  return r === 'ok' ? g : null;
}
