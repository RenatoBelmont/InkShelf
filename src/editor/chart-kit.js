/**
 * Chart component system.
 *
 * Every chart is assembled from the same small parts (card, header, legend,
 * tooltip, grid, marks and motion), and every part reads its look from one
 * theme of design tokens. A chart type only decides where the parts go, so
 * typography, palette, radii, legends, tooltips and animations stay the same
 * whatever the data.
 *
 * Output is a standalone SVG (shown as an image in the document). Motion is
 * CSS inside a <style data-anim> block; staticSvg() drops that block for print,
 * PDF and Word, which leaves every mark in its final state.
 */
import { icons } from 'lucide';
import nunito600 from '@fontsource/nunito/files/nunito-latin-600-normal.woff2?inline';
import nunito700 from '@fontsource/nunito/files/nunito-latin-700-normal.woff2?inline';
import nunito800 from '@fontsource/nunito/files/nunito-latin-800-normal.woff2?inline';

// ---------------------------------------------------------------- tokens
const SOFT_PALETTE = ['#FF8D7D', '#FFBD75', '#AA85D5', '#82A9E8', '#8BC69D', '#F2A0C4', '#7CCBC2', '#D6B38A'];
const VIVID = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const VIVID_DARK = ['#4d9bff', '#ff8a4d', '#1fd1a5', '#ffc94a', '#ff96c3', '#45c75a', '#9a85ff', '#ff6b6e'];

const SHARED = {
  radius: 22, // card corners
  pad: 22, // space inside a card
  type: { title: 17, label: 12, legend: 13, value: 12, big: 30 },
  weight: { label: 600, legend: 600, title: 800, value: 700, big: 800 },
};

export const THEMES = {
  soft: {
    ...SHARED,
    id: 'soft',
    label: 'Suave',
    font: "Nunito, 'Segoe UI', Arial, sans-serif",
    embedFont: true,
    palette: SOFT_PALETTE,
    ink: '#3a2f2b',
    muted: '#8c7d74',
    grid: '#EFE4D6',
    axis: '#E2D4C3',
    surface: '#FBF5ED',
    card: { fill: ['#FDF9F3', '#FBF4EA'], stroke: '#F0E3D3', shadow: { dy: 6, blur: 9, color: '#9C7653', opacity: 0.17 }, margin: 12 },
    track: '#F1E7DB',
    icon: '#F08A6C',
    bar: { radius: 9, max: 46, fill: 'soft', gap: 6 },
    line: { width: 3, smooth: true, markers: false, area: 0.42, duo: true },
    legendAt: 'bottom',
    perCategory: true,
    heat: ['#F3ECE3', '#DDEBDA', '#C2DFC8', '#A7D3B3', '#8BC69D'],
    glow: false,
  },
  modern: {
    ...SHARED,
    id: 'modern',
    label: 'Moderno',
    font: "'Segoe UI', Arial, Helvetica, sans-serif",
    palette: VIVID,
    ink: '#1f2335',
    muted: '#7c8196',
    grid: '#e9eaf2',
    gridDash: '3 5',
    axis: '#d3d6e2',
    surface: '#ffffff',
    card: { fill: ['#ffffff', '#f6f7fb'], stroke: '#e7e8f0', margin: 1 },
    track: '#eef0f6',
    icon: '#257de0',
    bar: { radius: 'pill', max: 18, fill: 'fade', gap: 5 },
    line: { width: 3, smooth: true, markers: true, area: 0.32 },
    legendAt: 'top',
    heat: ['#eef0f6', '#cfe0f7', '#9fc3ef', '#62a0e8', '#257de0'],
    glow: false,
  },
  dark: {
    ...SHARED,
    id: 'dark',
    label: 'Escuro',
    font: "'Segoe UI', Arial, Helvetica, sans-serif",
    palette: VIVID_DARK,
    ink: '#f4f1ff',
    muted: '#b0a8d6',
    grid: 'rgba(255,255,255,0.10)',
    gridDash: '3 5',
    axis: 'rgba(255,255,255,0.22)',
    surface: '#271f4a',
    card: { fill: ['#33285e', '#1c1636'], stroke: 'rgba(255,255,255,0.08)', margin: 1 },
    track: 'rgba(255,255,255,0.07)',
    icon: '#9a85ff',
    bar: { radius: 'pill', max: 18, fill: 'fade', gap: 5, track: true },
    line: { width: 3, smooth: true, markers: true, area: 0.5 },
    legendAt: 'top',
    heat: ['rgba(255,255,255,0.07)', '#3d3a7a', '#5a4fb0', '#7d69e0', '#9a85ff'],
    glow: true,
  },
  classic: {
    ...SHARED,
    id: 'classic',
    label: 'Clássico',
    radius: 0,
    pad: 14,
    type: { title: 15, label: 11, legend: 12, value: 11, big: 26 },
    weight: { label: 400, legend: 400, title: 700, value: 400, big: 700 },
    font: "'Segoe UI', Arial, Helvetica, sans-serif",
    palette: VIVID,
    ink: '#2b2b2b',
    muted: '#666666',
    grid: '#e3e3e3',
    axis: '#9a9a9a',
    surface: '#ffffff',
    card: null,
    track: '#f0f0f0',
    icon: null,
    bar: { radius: 4, max: 24, fill: 'flat', gap: 2 },
    line: { width: 2, smooth: false, markers: true, area: 0.25 },
    legendAt: 'top',
    titleAlign: 'middle',
    heat: ['#f0f0f0', '#c6dbf5', '#8fb8ec', '#5596e6', '#257de0'],
    glow: false,
  },
};
export const CHART_STYLES = ['soft', 'modern', 'dark', 'classic'].map((id) => ({ id, label: THEMES[id].label }));
const theme = (id) => THEMES[id] || THEMES.classic;

// ---------------------------------------------------------------- chart catalogue
export const CHART_TYPES = [
  { id: 'column', label: 'Colunas', icon: 'ChartColumn' },
  { id: 'stacked', label: 'Colunas empilhadas', icon: 'ChartColumnStacked' },
  { id: 'bar', label: 'Barras', icon: 'ChartBar' },
  { id: 'stackedbar', label: 'Barras empilhadas', icon: 'ChartBarStacked' },
  { id: 'line', label: 'Linhas', icon: 'ChartSpline' },
  { id: 'area', label: 'Área', icon: 'ChartArea' },
  { id: 'pie', label: 'Pizza', icon: 'ChartPie' },
  { id: 'donut', label: 'Rosca', icon: 'CircleDashed' },
  { id: 'progress', label: 'Progresso', icon: 'CircleGauge' },
  { id: 'goals', label: 'Metas', icon: 'Target' },
  { id: 'heatmap', label: 'Hábitos (mapa)', icon: 'Grid3x3' },
  { id: 'stats', label: 'Números', icon: 'Hash' },
];

/** Header icons offered in the dialog (lucide names). */
export const CHART_ICONS = [
  ['auto', 'Automático'],
  ['none', 'Sem ícone'],
  ['ChartColumn', 'Barras'],
  ['Activity', 'Atividade'],
  ['ChartPie', 'Pizza'],
  ['ClipboardCheck', 'Progresso'],
  ['Target', 'Alvo'],
  ['CalendarDays', 'Calendário'],
  ['RefreshCcw', 'Comparativo'],
  ['Boxes', 'Categorias'],
  ['BookOpen', 'Livro'],
  ['FileText', 'Documento'],
  ['Folder', 'Pasta'],
  ['Clock', 'Tempo'],
  ['Star', 'Estrela'],
  ['Heart', 'Coração'],
  ['Trophy', 'Troféu'],
  ['Wallet', 'Dinheiro'],
  ['Users', 'Pessoas'],
];
const AUTO_ICON = { column: 'ChartColumn', stacked: 'ChartColumnStacked', bar: 'ChartBar', stackedbar: 'Boxes', line: 'Activity', area: 'RefreshCcw', pie: 'ChartPie', donut: 'ChartPie', progress: 'ClipboardCheck', goals: 'Target', heatmap: 'CalendarDays', stats: 'LayoutGrid' };

/** Example data for each type: a new chart, or a type switch on untouched data, starts from it. */
export const SAMPLES = {
  column: { title: 'Desempenho mensal', labels: ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun'], series: [{ name: 'Pontos', values: [24, 36, 47, 60, 72, 87] }] },
  stacked: { title: 'Leituras por mês', labels: ['Jan', 'Fev', 'Mar', 'Abr'], series: [{ name: 'Lido', values: [12, 15, 11, 18] }, { name: 'Lendo', values: [8, 6, 9, 7] }, { name: 'Planejado', values: [5, 7, 6, 9] }] },
  bar: { title: 'Páginas por livro', labels: ['Duna', 'Hobbit', 'Emma', 'Ilíada'], series: [{ name: 'Páginas', values: [412, 310, 474, 520] }] },
  stackedbar: { title: 'Categorias', labels: ['Ficção', 'Técnico', 'Estudo', 'Pessoal'], series: [{ name: 'Lido', values: [40, 26, 37, 28] }, { name: 'Lendo', values: [33, 25, 31, 25] }, { name: 'Planejado', values: [27, 34, 32, 38] }] },
  line: { title: 'Atividade', labels: ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'], series: [{ name: 'Atividade', values: [48, 92, 56, 118, 96, 132, 102] }] },
  area: { title: 'Comparativo', labels: ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun'], series: [{ name: 'Este ano', values: [38, 62, 44, 70, 58, 82] }, { name: 'Ano anterior', values: [18, 34, 26, 48, 36, 52] }] },
  pie: { title: 'Distribuição', labels: ['Livros', 'Notas', 'Documentos', 'Outros'], series: [{ name: 'Itens', values: [40, 25, 20, 15] }] },
  donut: { title: 'Distribuição', labels: ['Livros', 'Notas', 'Documentos', 'Outros'], series: [{ name: 'Itens', values: [40, 25, 20, 15] }] },
  progress: { title: 'Progresso', labels: ['Concluído', 'Em andamento', 'Pendente'], series: [{ name: 'Tarefas', values: [72, 18, 10] }] },
  goals: { title: 'Metas da semana', labels: ['Leitura', 'Anotações', 'Organização'], series: [{ name: '%', values: [80, 60, 100] }] },
  heatmap: {
    title: 'Hábitos',
    labels: ['Sem 1', 'Sem 2', 'Sem 3', 'Sem 4', 'Sem 5'],
    series: ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map((d, j) => ({ name: d, values: [0, 1, 2, 3, 4].map((i) => [[0, 0, 1, 4, 0, 2, 4], [0, 2, 4, 0, 4, 1, 0], [2, 1, 2, 0, 2, 0, 1], [1, 3, 4, 1, 0, 4, 0], [1, 1, 0, 0, 0, 0, 0]][i][j]) })),
  },
  stats: { title: '', labels: ['Livros', 'Notas', 'Documentos'], series: [{ name: 'Total', values: [24, 12, 7] }] },
};

export const chartDefaults = () => ({
  kind: 'chart',
  type: 'column',
  style: 'soft',
  ...JSON.parse(JSON.stringify(SAMPLES.column)),
  legend: true,
  values: false,
  highlight: 'max',
  icon: 'auto',
  anim: true,
  w: 600,
  h: 340,
});

// ---------------------------------------------------------------- helpers
const n = (v) => Math.round(v * 100) / 100;
export const fmt = (v) => (Number.isFinite(v) ? v.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) : '');
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const rgb = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return null;
  const v = parseInt(m[1], 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};
/** Mixes two hex colours (t = share of b). */
export const mix = (a, b, t) => {
  const A = rgb(a);
  const B = rgb(b);
  if (!A || !B) return a;
  return '#' + A.map((c, i) => Math.round(c + (B[i] - c) * t).toString(16).padStart(2, '0')).join('');
};
const light = (hex) => {
  const c = rgb(hex);
  if (!c) return false;
  const [r, g, b] = c.map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45;
};

function measure(s, size, weight, font) {
  const ctx = (measure.c ||= document.createElement('canvas').getContext('2d'));
  ctx.font = `${weight} ${size}px ${font}`;
  return ctx.measureText(String(s)).width;
}

/** Round axis bounds and step (1, 2, 2.5, 5 × 10^k). */
function niceScale(min, max, ticks = 5) {
  if (min === max) max = min + 1;
  const raw = (max - min) / ticks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
  return { lo: Math.floor(min / step) * step, hi: Math.ceil(max / step) * step, step };
}

/** Monotone cubic curve through the points (never overshoots between values). */
function curve(pts, smooth) {
  if (!smooth || pts.length < 3) return pts.map(([x, y], i) => `${i ? 'L' : 'M'}${n(x)} ${n(y)}`).join(' ');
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

/** Rounded bar: data end rounded by r, base square. dir: up | down | right | left */
function barPath(x, y, w, hh, dir, r) {
  r = Math.max(0, Math.min(r, (dir === 'up' || dir === 'down' ? w : hh) / 2, dir === 'up' || dir === 'down' ? hh : w));
  if (r <= 0.5) return `M${n(x)} ${n(y)} h${n(w)} v${n(hh)} h${n(-w)} Z`;
  if (dir === 'up') return `M${n(x)} ${n(y + hh)} V${n(y + r)} Q${n(x)} ${n(y)} ${n(x + r)} ${n(y)} H${n(x + w - r)} Q${n(x + w)} ${n(y)} ${n(x + w)} ${n(y + r)} V${n(y + hh)} Z`;
  if (dir === 'down') return `M${n(x)} ${n(y)} V${n(y + hh - r)} Q${n(x)} ${n(y + hh)} ${n(x + r)} ${n(y + hh)} H${n(x + w - r)} Q${n(x + w)} ${n(y + hh)} ${n(x + w)} ${n(y + hh - r)} V${n(y)} Z`;
  if (dir === 'right') return `M${n(x)} ${n(y)} H${n(x + w - r)} Q${n(x + w)} ${n(y)} ${n(x + w)} ${n(y + r)} V${n(y + hh - r)} Q${n(x + w)} ${n(y + hh)} ${n(x + w - r)} ${n(y + hh)} H${n(x)} Z`;
  return `M${n(x + w)} ${n(y)} H${n(x + r)} Q${n(x)} ${n(y)} ${n(x)} ${n(y + r)} V${n(y + hh - r)} Q${n(x)} ${n(y + hh)} ${n(x + r)} ${n(y + hh)} H${n(x + w)} Z`;
}
const pill = (x, y, w, hh, r = Math.min(w, hh) / 2) => `<rect x="${n(x)}" y="${n(y)}" width="${n(Math.max(0, w))}" height="${n(Math.max(0, hh))}" rx="${n(Math.min(r, w / 2, hh / 2))}"`;

// ---------------------------------------------------------------- render context
/** One chart being drawn: its theme, shared defs and motion. */
class Ctx {
  constructor(g) {
    this.g = g;
    this.T = theme(g.style);
    if (Array.isArray(g.palette) && g.palette.length) this.T = { ...this.T, palette: g.palette }; // e.g. a dashboard giving a series its own color
    this.W = g.w || 600;
    this.H = g.h || 340;
    this.defs = [];
    this.ids = 0;
    this.anim = g.anim !== false && this.T.id !== 'classic';
  }
  id(p) {
    return `${p}${++this.ids}`;
  }
  color(i) {
    return this.T.palette[i % this.T.palette.length];
  }
  /** Text in the theme's type scale. role: title | label | legend | value | big */
  text(x, y, s, { role = 'label', color, anchor = 'start', size, weight, base = 'central', extra = '' } = {}) {
    const T = this.T;
    return `<text x="${n(x)}" y="${n(y)}" font-family="${esc(T.font)}" font-size="${size || T.type[role]}" font-weight="${weight || T.weight[role]}" fill="${color || (role === 'label' ? T.muted : T.ink)}" text-anchor="${anchor}" dominant-baseline="${base}"${extra}>${esc(s)}</text>`;
  }
  tw(s, role = 'label', size, weight) {
    return measure(s, size || this.T.type[role], weight || this.T.weight[role], this.T.font);
  }
  /** Paint for a mark of colour c: flat, or the theme's gradient. dir: v (vertical bar) | h */
  fill(c, dir = 'v') {
    const mode = this.T.bar.fill;
    if (mode === 'flat' || c.startsWith('rgba')) return c;
    const id = this.id('f');
    const [a, b] = mode === 'soft' ? [mix(c, '#ffffff', 0.12), mix(c, '#ffffff', 0.32)] : [c, c];
    const op = mode === 'fade' ? (this.T.glow ? 0.45 : 0.6) : 1;
    const [x2, y2] = dir === 'v' ? [0, 1] : [1, 0];
    const stops = dir === 'v' ? [[0, a, 1], [1, b, op]] : [[0, b, op], [1, a, 1]];
    this.defs.push(`<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops.map(([o, col, so]) => `<stop offset="${o}" stop-color="${col}"${so < 1 ? ` stop-opacity="${so}"` : ''}/>`).join('')}</linearGradient>`);
    return `url(#${id})`;
  }
  /** Motion class and stagger delay (nothing when motion is off). */
  mo(cls, delay = 0, extra = '') {
    if (!this.anim) return '';
    const st = [delay ? `animation-delay:${Math.round(delay)}ms` : '', extra].filter(Boolean).join(';');
    return ` class="ik-${cls}"${st ? ` style="${st}"` : ''}`;
  }
}

// ---------------------------------------------------------------- components
const MOTION = `<style data-anim="">
@keyframes ik-gy{from{transform:scaleY(0)}}@keyframes ik-gx{from{transform:scaleX(0)}}
@keyframes ik-draw{from{stroke-dashoffset:1}}@keyframes ik-fade{from{opacity:0}}
@keyframes ik-pop{from{opacity:0;transform:translateY(6px) scale(.8)}}
@keyframes ik-spin{from{opacity:0;transform:rotate(-80deg) scale(.86)}}
@keyframes ik-up{from{opacity:0;transform:translateY(8px)}}
.ik-gy,.ik-gyd,.ik-gx,.ik-gxl,.ik-pp{transform-box:fill-box}
.ik-gy{transform-origin:50% 100%;animation:ik-gy .9s cubic-bezier(.22,1,.36,1) both}
.ik-gyd{transform-origin:50% 0;animation:ik-gy .9s cubic-bezier(.22,1,.36,1) both}
.ik-gx{transform-origin:0 50%;animation:ik-gx .9s cubic-bezier(.22,1,.36,1) both}
.ik-gxl{transform-origin:100% 50%;animation:ik-gx .9s cubic-bezier(.22,1,.36,1) both}
.ik-dr{stroke-dasharray:1 1;animation:ik-draw 1.4s cubic-bezier(.45,0,.2,1) both}
.ik-fd{animation:ik-fade .9s ease-out both}
.ik-pp{transform-origin:50% 100%;animation:ik-pop .55s cubic-bezier(.22,1,.36,1) both}
.ik-sp{animation:ik-spin 1s cubic-bezier(.22,1,.36,1) both}
.ik-up{animation:ik-up .7s cubic-bezier(.22,1,.36,1) both}
</style>`;

const FONT_FACE = `<style>${[
  [600, nunito600],
  [700, nunito700],
  [800, nunito800],
]
  .map(([w, src]) => `@font-face{font-family:Nunito;font-weight:${w};src:url(${src}) format('woff2')}`)
  .join('')}</style>`;

/** A lucide icon as SVG markup, size px, top-left at x,y. */
function iconSvg(name, x, y, size, color) {
  const node = icons[name];
  if (!node) return '';
  const s = size / 24;
  const body = node.map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${esc(v)}"`).join(' ')}/>`).join('');
  return `<g transform="translate(${n(x)} ${n(y)}) scale(${n(s)})" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</g>`;
}

/** Card: background, shadow and header. Returns the markup and the free body area. */
function Card(c, { title, icon, x = 0, y = 0, w = c.W, h = c.H, tint } = {}) {
  const T = c.T;
  let out = '';
  const m = T.card ? T.card.margin : 0;
  const box = { x: x + m, y: y + m, w: w - m * 2, h: h - m * 2 };
  if (T.card) {
    const gid = c.id('card');
    // a tinted card (number tiles) leans towards the theme's own card colour
    const base = T.id === 'dark' ? T.card.fill[1] : '#ffffff';
    const [f0, f1] = tint ? [mix(tint, base, T.id === 'dark' ? 0.6 : 0.72), mix(tint, base, T.id === 'dark' ? 0.72 : 0.8)] : T.card.fill;
    c.defs.push(`<linearGradient id="${gid}" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="${f0}"/><stop offset="1" stop-color="${f1}"/></linearGradient>`);
    let filter = '';
    if (T.card.shadow) {
      const fid = c.id('sh');
      const s = T.card.shadow;
      c.defs.push(`<filter id="${fid}" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="${s.dy}" stdDeviation="${s.blur}" flood-color="${s.color}" flood-opacity="${s.opacity}"/></filter>`);
      filter = ` filter="url(#${fid})"`;
    }
    out += `<rect x="${n(box.x)}" y="${n(box.y)}" width="${n(box.w)}" height="${n(box.h)}" rx="${T.radius}" fill="url(#${gid})" stroke="${tint ? mix(tint, base, 0.55) : T.card.stroke}"${filter}/>`;
  } else if (!tint) out += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${T.surface}"/>`;
  const p = T.card ? T.pad : T.pad;
  let top = box.y + (T.card ? p - 2 : 12);
  if (title) {
    const ic = icon && T.icon ? icon : null;
    const size = T.type.title;
    if (T.titleAlign === 'middle') out += c.text(box.x + box.w / 2, top + size * 0.6, title, { role: 'title', anchor: 'middle' });
    else {
      if (ic) out += iconSvg(ic, box.x + p, top + size * 0.6 - 12, 24, T.icon);
      out += c.text(box.x + p + (ic ? 36 : 0), top + size * 0.6, title, { role: 'title' });
    }
    top += size + 18;
  }
  return { svg: out, body: { x: box.x + p, y: top, w: box.w - p * 2, h: box.y + box.h - (T.card ? p - 4 : 10) - top } };
}

/** Legend in one or more rows: a dot (or line) and a name per item. */
function LegendRow(c, items, x, y, maxW, { align = 'start', shape = 'dot' } = {}) {
  const T = c.T;
  const widths = items.map((it) => 16 + c.tw(it.label, 'legend') + 22);
  const rows = [[]];
  let used = 0;
  items.forEach((it, i) => {
    if (used + widths[i] > maxW && rows.at(-1).length) (rows.push([]), (used = 0));
    rows.at(-1).push(i);
    used += widths[i];
  });
  let out = '';
  rows.forEach((row, r) => {
    const rowW = row.reduce((a, i) => a + widths[i], 0) - 22;
    let cx = align === 'center' ? x + (maxW - rowW) / 2 : x;
    const cy = y + r * 22 + 8;
    for (const i of row) {
      const it = items[i];
      out +=
        shape === 'line' && T.id === 'classic'
          ? `<line x1="${n(cx)}" y1="${n(cy)}" x2="${n(cx + 12)}" y2="${n(cy)}" stroke="${it.color}" stroke-width="2.5" stroke-linecap="round"/>`
          : T.id === 'classic'
            ? `<rect x="${n(cx)}" y="${n(cy - 5)}" width="10" height="10" rx="2" fill="${it.color}"/>`
            : `<circle cx="${n(cx + 5)}" cy="${n(cy)}" r="5.5" fill="${it.color}"/>`;
      out += c.text(cx + 17, cy, it.label, { role: 'legend', color: T.id === 'classic' ? T.ink : T.ink });
      cx += widths[i];
    }
  });
  return { svg: out, height: rows.length * 22 };
}

/** Legend as a table: dot, name and value per row (pie, donut, progress). */
function LegendTable(c, items, x, y, w, rowH) {
  let out = '';
  items.forEach((it, i) => {
    const cy = y + rowH * i + rowH / 2;
    out += `<g${c.mo('up', 300 + i * 90)}>`;
    out += `<circle cx="${n(x + 6)}" cy="${n(cy)}" r="6" fill="${it.color}"/>`;
    out += c.text(x + 20, cy, it.label, { role: 'legend', color: c.T.ink });
    if (it.value != null) out += c.text(x + w, cy, it.value, { role: 'legend', color: c.T.ink, anchor: 'end', weight: 700 });
    out += '</g>';
  });
  return out;
}

/** Tooltip: a bubble with the value above a point, and the point ringed. */
function Tooltip(c, x, y, text, color, { delay = 900, dot = true } = {}) {
  const T = c.T;
  const tw = c.tw(text, 'value', 13, 800);
  const bw = tw + 20;
  const bh = 26;
  const by = y - (dot ? 12 : 6) - bh;
  const bx = Math.max(4, Math.min(c.W - bw - 4, x - bw / 2));
  const fillC = color;
  const ink = light(color) ? T.id === 'dark' ? '#1c1636' : '#3a2f2b' : '#ffffff';
  let out = `<g${c.mo('pp', delay)}>`;
  out += `<rect x="${n(bx)}" y="${n(by)}" width="${n(bw)}" height="${bh}" rx="10" fill="${fillC}"/>`;
  out += `<path d="M${n(x - 6)} ${n(by + bh - 0.5)} L${n(x)} ${n(by + bh + 6)} L${n(x + 6)} ${n(by + bh - 0.5)} Z" fill="${fillC}"/>`;
  out += c.text(bx + bw / 2, by + bh / 2 + 0.5, text, { role: 'value', size: 13, weight: 800, color: ink, anchor: 'middle' });
  out += '</g>';
  if (dot) out += `<circle cx="${n(x)}" cy="${n(y)}" r="5.5" fill="${color}" stroke="${T.surface}" stroke-width="2.5"${c.mo('fd', delay)}/>`;
  return out;
}

/** Value axis with grid lines. orient: y (vertical values) | x */
function Grid(c, sc, rect, orient = 'y') {
  const T = c.T;
  let out = '';
  const ticks = [];
  for (let v = sc.lo; v <= sc.hi + sc.step / 2; v += sc.step) ticks.push(n(v));
  for (const t of ticks) {
    const dash = T.gridDash ? ` stroke-dasharray="${T.gridDash}"` : '';
    if (orient === 'y') {
      const y = rect.y + rect.h - ((t - sc.lo) / (sc.hi - sc.lo)) * rect.h;
      out += `<line x1="${n(rect.x)}" y1="${n(y)}" x2="${n(rect.x + rect.w)}" y2="${n(y)}" stroke="${T.grid}" stroke-width="1"${dash}/>`;
      out += c.text(rect.x - 10, y, fmt(t), { role: 'label', anchor: 'end' });
    } else {
      const x = rect.x + ((t - sc.lo) / (sc.hi - sc.lo)) * rect.w;
      out += `<line x1="${n(x)}" y1="${n(rect.y)}" x2="${n(x)}" y2="${n(rect.y + rect.h)}" stroke="${T.grid}" stroke-width="1"${dash}/>`;
      out += c.text(x, rect.y + rect.h + 14, fmt(t), { role: 'label', anchor: 'middle' });
    }
  }
  return out;
}

const scaleTicksWidth = (c, sc) => {
  let w = 0;
  for (let v = sc.lo; v <= sc.hi + sc.step / 2; v += sc.step) w = Math.max(w, c.tw(fmt(n(v))));
  return w;
};

function frame(c, body) {
  const T = c.T;
  const glow = T.glow ? '<filter id="glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>' : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${c.W}" height="${c.H}" viewBox="0 0 ${c.W} ${c.H}">${T.embedFont ? FONT_FACE : ''}${c.anim ? MOTION : ''}<defs>${c.defs.join('')}${glow}</defs>${body}</svg>`;
}

// ---------------------------------------------------------------- charts
function prep(g) {
  const labels = (g.labels || []).map((l) => String(l ?? ''));
  const series = (g.series || []).slice(0, 8).map((s) => ({ name: String(s.name ?? ''), values: labels.map((_, i) => Number(s.values?.[i]) || 0) }));
  return { labels, series };
}
const headerIcon = (g) => (g.icon === 'none' ? null : g.icon && g.icon !== 'auto' ? g.icon : AUTO_ICON[g.type]);

/** Where the highlight bubble goes: { s, i } of the largest or the last value. */
function pickHighlight(g, series) {
  if (!g.highlight || g.highlight === 'none' || !series.length) return null;
  if (g.highlight === 'last') return { s: 0, i: series[0].values.length - 1 };
  let best = null;
  series.forEach((s, si) => s.values.forEach((v, i) => (best === null || v > series[best.s].values[best.i]) && (best = { s: si, i })));
  return best;
}

/** Column, stacked column, bar, stacked bar, line and area. */
function plotChart(c) {
  const { g, T } = c;
  const { labels, series } = prep(g);
  const type = g.type;
  const card = Card(c, { title: g.title, icon: headerIcon(g) });
  let out = card.svg;
  const B = { ...card.body };
  const multi = series.length >= 2;
  const lineish = type === 'line' || type === 'area';
  const legendItems = series.map((s, j) => ({ label: s.name, color: c.color(j) }));
  if (multi && g.legend !== false) {
    if (T.legendAt === 'bottom') {
      const leg = LegendRow(c, legendItems, B.x, 0, B.w, { align: 'center', shape: lineish ? 'line' : 'dot' });
      const y = B.y + B.h - leg.height;
      out += LegendRow(c, legendItems, B.x, y, B.w, { align: 'center', shape: lineish ? 'line' : 'dot' }).svg;
      B.h -= leg.height + 8;
    } else {
      const leg = LegendRow(c, legendItems, B.x, B.y - 4, B.w, { shape: lineish ? 'line' : 'dot' });
      out += leg.svg;
      B.y += leg.height + 4;
      B.h -= leg.height + 4;
    }
  }
  const stacked = type === 'stacked' || type === 'stackedbar';
  const horiz = type === 'bar' || type === 'stackedbar';
  const all = stacked ? labels.map((_, i) => series.reduce((a, s) => a + Math.max(0, s.values[i]), 0)) : series.flatMap((s) => s.values);
  const sc = niceScale(Math.min(0, ...all), Math.max(0, ...all));
  const allPos = all.every((v) => v >= 0);
  const hl = !stacked ? pickHighlight(g, series) : null;
  const perCat = !multi && T.perCategory && !lineish && g.catColors !== false;
  const colorOf = (j, i) => (perCat ? c.color(i) : c.color(j));
  let marks = '';
  let over = '';

  if (horiz) {
    const labW = Math.min(B.w * 0.32, Math.max(...labels.map((l) => c.tw(l, 'legend')), 10) + 14);
    // stacked bars read as proportions: no value axis, just the bars
    const showAxis = type === 'bar';
    const R = { x: B.x + labW, y: B.y + 4, w: B.w - labW - (g.values ? 34 : 6), h: B.h - (showAxis ? 22 : 4) };
    if (showAxis) out += Grid(c, sc, R, 'x');
    const X = (v) => R.x + ((v - sc.lo) / (sc.hi - sc.lo)) * R.w;
    const band = R.h / Math.max(1, labels.length);
    const k = stacked ? 1 : Math.max(1, series.length);
    const gap = T.bar.gap;
    const bh = Math.min(T.id === 'soft' ? 30 : T.bar.max, (band * (T.id === 'soft' ? 0.62 : 0.72) - (k - 1) * gap) / k);
    const groupH = bh * k + (k - 1) * gap;
    labels.forEach((l, i) => {
      const gy = R.y + band * i + (band - groupH) / 2;
      out += c.text(R.x - 12, R.y + band * i + band / 2, l, { role: 'legend', color: T.id === 'classic' ? T.ink : T.ink, anchor: 'end' });
      if (stacked) {
        const total = series.reduce((a, s) => a + Math.max(0, s.values[i]), 0);
        const end = X(total);
        const clip = c.id('cl');
        c.defs.push(`<clipPath id="${clip}">${pill(X(0), gy, end - X(0), bh, T.bar.radius === 'pill' ? bh / 2 : Math.min(T.bar.radius, bh / 2))}/></clipPath>`);
        let acc = 0;
        let segs = '';
        series.forEach((s, j) => {
          const v = Math.max(0, s.values[i]);
          if (!v) return;
          const a = X(acc);
          const b = X(acc + v);
          segs += `<rect x="${n(a)}" y="${n(gy)}" width="${n(Math.max(0, b - a - (acc + v < total ? 2 : 0)))}" height="${n(bh)}" fill="${c.fill(c.color(j), 'h')}"/>`;
          if (g.values && b - a > c.tw(fmt(v), 'value') + 10) segs += c.text((a + b) / 2, gy + bh / 2, fmt(v), { role: 'value', color: light(c.color(j)) ? T.ink : '#ffffff', anchor: 'middle' });
          acc += v;
        });
        marks += `<g clip-path="url(#${clip})"><g${c.mo('gx', i * 110)}>${segs}</g></g>`;
        return;
      }
      series.forEach((s, j) => {
        const v = s.values[i];
        const a = X(Math.min(0, v));
        const b = X(Math.max(0, v));
        const y = gy + j * (bh + gap);
        const r = T.bar.radius === 'pill' ? bh / 2 : T.bar.radius;
        if (T.bar.track && allPos) marks += `<path d="${barPath(X(0), y, R.x + R.w - X(0), bh, 'right', r)}" fill="${T.track}"/>`;
        marks += `<path d="${barPath(a, y, b - a, bh, v < 0 ? 'left' : 'right', r)}" fill="${c.fill(colorOf(j, i), 'h')}"${c.mo(v < 0 ? 'gxl' : 'gx', i * 90 + j * 50)}/>`;
        if (hl && hl.s === j && hl.i === i) over += Tooltip(c, b, y + bh / 2 - 2, fmt(v), colorOf(j, i), { dot: false });
        else if (g.values) marks += c.text(v < 0 ? a - 6 : b + 6, y + bh / 2, fmt(v), { role: 'value', color: T.ink, anchor: v < 0 ? 'end' : 'start' });
      });
    });
    if (!allPos || T.id === 'classic') out += `<line x1="${n(X(0))}" y1="${n(R.y)}" x2="${n(X(0))}" y2="${n(R.y + R.h)}" stroke="${T.axis}" stroke-width="1"/>`;
  } else {
    const tickW = scaleTicksWidth(c, sc);
    const R = { x: B.x + tickW + 12, y: B.y + (hl ? 30 : 8), w: B.w - tickW - 12 - (lineish && g.values ? 30 : 2), h: B.h - (hl ? 30 : 8) - 24 };
    out += Grid(c, sc, R, 'y');
    const Y = (v) => R.y + R.h - ((v - sc.lo) / (sc.hi - sc.lo)) * R.h;
    const band = R.w / Math.max(1, labels.length);
    const step = Math.max(1, Math.ceil(labels.reduce((m, l) => Math.max(m, c.tw(l)), 0) / (band - 6)));
    labels.forEach((l, i) => {
      if (i % step === 0) out += c.text(R.x + band * i + band / 2, R.y + R.h + 16, l, { role: 'label', anchor: 'middle', color: T.id === 'soft' ? T.ink : T.muted });
    });
    if (type === 'column' || type === 'stacked') {
      const k = stacked ? 1 : Math.max(1, series.length);
      const gap = T.bar.gap;
      const bw = Math.min(T.bar.max, (band * (T.id === 'soft' ? 0.66 : 0.72) - (k - 1) * gap) / k);
      const groupW = bw * k + (k - 1) * gap;
      const r = T.bar.radius === 'pill' ? bw / 2 : T.bar.radius;
      labels.forEach((_, i) => {
        const gx = R.x + band * i + (band - groupW) / 2;
        if (stacked) {
          let acc = 0;
          let segs = '';
          const top = series.reduce((t, s, j) => (s.values[i] > 0 ? j : t), -1);
          if (T.bar.track) segs += `<path d="${barPath(gx, R.y, bw, Y(0) - R.y, 'up', r)}" fill="${T.track}"/>`;
          let grow = '';
          series.forEach((s, j) => {
            const v = s.values[i];
            if (v <= 0) return;
            const yTop = Y(acc + v);
            const hh = Math.max(0, Y(acc) - yTop - (acc ? 2 : 0));
            grow += j === top ? `<path d="${barPath(gx, yTop, bw, hh, 'up', r)}" fill="${c.fill(c.color(j))}"/>` : `<rect x="${n(gx)}" y="${n(yTop)}" width="${n(bw)}" height="${n(hh)}" fill="${c.fill(c.color(j))}"/>`;
            acc += v;
          });
          marks += segs + `<g${c.mo('gy', i * 90)}>${grow}</g>`;
          if (g.values && acc) over += c.text(gx + bw / 2, Y(acc) - 10, fmt(acc), { role: 'value', color: T.ink, anchor: 'middle' });
          return;
        }
        series.forEach((s, j) => {
          const v = s.values[i];
          const x = gx + j * (bw + gap);
          const a = Y(Math.max(0, v));
          const b = Y(Math.min(0, v));
          if (T.bar.track && allPos) marks += `<path d="${barPath(x, R.y, bw, Y(0) - R.y, 'up', r)}" fill="${T.track}"/>`;
          marks += `<path d="${barPath(x, a, bw, b - a, v < 0 ? 'down' : 'up', r)}" fill="${c.fill(colorOf(j, i))}"${c.mo(v < 0 ? 'gyd' : 'gy', i * 90 + j * 50)}/>`;
          if (hl && hl.s === j && hl.i === i) over += Tooltip(c, x + bw / 2, a, fmt(v), colorOf(j, i), { delay: 900 + i * 90 });
          else if (g.values && c.tw(fmt(v), 'value') <= bw + 16) over += c.text(x + bw / 2, v < 0 ? b + 10 : a - 10, fmt(v), { role: 'value', color: T.ink, anchor: 'middle' });
        });
      });
    } else {
      // lines: smooth, drawn in; areas fade up under them
      const base = Y(Math.max(sc.lo, 0));
      const pts = series.map((s) => s.values.map((v, i) => [R.x + band * i + band / 2, Y(v)]));
      const duo = !multi && T.line.duo;
      const strokeOf = (j) => {
        if (!duo) return c.color(j);
        const id = c.id('ln');
        c.defs.push(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${n(R.x)}" y1="0" x2="${n(R.x + R.w)}" y2="0"><stop offset="0" stop-color="${c.color(0)}"/><stop offset="1" stop-color="${c.color(2)}"/></linearGradient>`);
        return `url(#${id})`;
      };
      const areaOf = (j) => {
        const id = c.id('ar');
        const top = T.line.area * (multi ? 0.75 : 1);
        if (duo) {
          const m = c.id('mk');
          const v = c.id('vf');
          c.defs.push(`<linearGradient id="${v}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="${top}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><mask id="${m}" maskContentUnits="userSpaceOnUse"><rect x="${n(R.x)}" y="${n(R.y - 20)}" width="${n(R.w)}" height="${n(R.h + 20)}" fill="url(#${v})"/></mask>`);
          c.defs.push(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${n(R.x)}" y1="0" x2="${n(R.x + R.w)}" y2="0"><stop offset="0" stop-color="${c.color(0)}"/><stop offset="1" stop-color="${c.color(2)}"/></linearGradient>`);
          return { fill: `url(#${id})`, mask: ` mask="url(#${m})"` };
        }
        const col = c.color(j);
        c.defs.push(`<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity="${top}"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient>`);
        return { fill: T.id === 'classic' ? col : `url(#${id})`, mask: T.id === 'classic' ? ` fill-opacity="${multi ? 0.22 : 0.3}"` : '' };
      };
      if (type === 'area' || (type === 'line' && T.id === 'soft' && !multi))
        pts.forEach((p, j) => {
          if (!p.length) return;
          const a = areaOf(j);
          marks += `<path d="${curve(p, T.line.smooth)} L${n(p.at(-1)[0])} ${n(base)} L${n(p[0][0])} ${n(base)} Z" fill="${a.fill}"${a.mask}${c.mo('fd', 500)}/>`;
        });
      pts.forEach((p, j) => {
        if (!p.length) return;
        const glow = T.glow ? ' filter="url(#glow)"' : '';
        marks += `<path d="${curve(p, T.line.smooth)}" pathLength="1" fill="none" stroke="${strokeOf(j)}" stroke-width="${T.line.width}" stroke-linejoin="round" stroke-linecap="round"${glow}${c.mo('dr', j * 150)}/>`;
        if (T.line.markers && p.length <= 24)
          p.forEach(([x, y], i) => {
            marks +=
              T.id === 'classic'
                ? `<circle cx="${n(x)}" cy="${n(y)}" r="4" fill="${c.color(j)}" stroke="#ffffff" stroke-width="2"/>`
                : `<circle cx="${n(x)}" cy="${n(y)}" r="4.5" fill="${T.glow ? '#ffffff' : T.surface}" stroke="${c.color(j)}" stroke-width="2.5"${glow}${c.mo('fd', 400 + i * 80)}/>`;
          });
        if (g.values && !(hl && hl.s === j && hl.i === p.length - 1)) over += c.text(p.at(-1)[0] + 9, p.at(-1)[1], fmt(series[j].values.at(-1)), { role: 'value', color: T.ink });
      });
      if (hl) {
        const [x, y] = pts[hl.s][hl.i];
        over += Tooltip(c, x, y, fmt(series[hl.s].values[hl.i]), multi ? c.color(hl.s) : c.color(2), { delay: 1300 });
      }
    }
    if (T.id === 'classic' || !allPos || lineish) out += `<line x1="${n(R.x)}" y1="${n(Y(0))}" x2="${n(R.x + R.w)}" y2="${n(Y(0))}" stroke="${T.axis}" stroke-width="1"/>`;
  }
  out += T.glow && !lineish ? `<g filter="url(#glow)">${marks}</g>` : marks;
  return frame(c, out + over);
}

/** Pie, donut and progress ring, with the legend as a table beside (or below) them. */
function roundChart(c) {
  const { g, T } = c;
  const { labels, series } = prep(g);
  const card = Card(c, { title: g.title, icon: headerIcon(g) });
  let out = card.svg;
  const B = card.body;
  let items = labels.map((l, i) => ({ label: l, v: Math.max(0, series[0]?.values[i] || 0), color: c.color(i) })).filter((it) => it.v > 0);
  if (items.length > 8) {
    const rest = items.slice(7).reduce((a, b) => a + b.v, 0);
    items = [...items.slice(0, 7), { label: 'Outros', v: rest, color: c.color(7) }];
  }
  const total = items.reduce((a, b) => a + b.v, 0) || 1;
  const pct = (v) => Math.round((v / total) * 100) + '%';
  const side = g.legend !== false && B.w > B.h * 1.5;
  const rowH = 30;
  let cx;
  let cy;
  let r;
  if (side) {
    r = Math.max(10, Math.min(B.h / 2, B.w * 0.24));
    cx = B.x + r + 6;
    cy = B.y + B.h / 2;
    const lx = cx + r + Math.max(26, B.w * 0.08);
    const lw = Math.min(B.x + B.w - lx, 260);
    out += LegendTable(c, items.map((it) => ({ label: it.label, color: it.color, value: pct(it.v) })), lx, cy - (rowH * items.length) / 2, lw, rowH);
  } else {
    let top = B.y;
    if (g.legend !== false) {
      const leg = LegendRow(c, items.map((it) => ({ label: it.label, color: it.color })), B.x, B.y - 4, B.w, { align: T.id === 'soft' ? 'center' : 'start' });
      out += leg.svg;
      top += leg.height + 6;
    }
    r = Math.max(10, Math.min(B.w / 2, (B.y + B.h - top) / 2));
    cx = B.x + B.w / 2;
    cy = top + (B.y + B.h - top) / 2;
  }
  const kind = g.type;
  const ri = kind === 'pie' ? 0 : r * (kind === 'progress' ? 0.7 : T.id === 'classic' ? 0.58 : 0.64);
  const gapW = T.id === 'classic' ? 2 : 3;
  let slices = '';
  if (ri && T.id !== 'classic') slices += `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n((r + ri) / 2)}" fill="none" stroke="${T.track}" stroke-width="${n(r - ri)}"/>`;
  let a0 = -Math.PI / 2;
  for (const [i, it] of items.entries()) {
    const a1 = a0 + (it.v / total) * Math.PI * 2;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const p = (a, rr) => `${n(cx + rr * Math.cos(a))} ${n(cy + rr * Math.sin(a))}`;
    const d =
      items.length === 1
        ? ri
          ? `M${p(0, r)} A${r} ${r} 0 1 1 ${p(Math.PI, r)} A${r} ${r} 0 1 1 ${p(0, r)} M${p(0, ri)} A${ri} ${ri} 0 1 0 ${p(Math.PI, ri)} A${ri} ${ri} 0 1 0 ${p(0, ri)} Z`
          : `M${p(0, r)} A${r} ${r} 0 1 1 ${p(Math.PI, r)} A${r} ${r} 0 1 1 ${p(0, r)} Z`
        : ri
          ? `M${p(a0, r)} A${r} ${r} 0 ${large} 1 ${p(a1, r)} L${p(a1, ri)} A${ri} ${ri} 0 ${large} 0 ${p(a0, ri)} Z`
          : `M${n(cx)} ${n(cy)} L${p(a0, r)} A${r} ${r} 0 ${large} 1 ${p(a1, r)} Z`;
    let fillC = it.color;
    if (T.bar.fill === 'soft') {
      const id = c.id('sl');
      c.defs.push(`<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}"><stop offset="${ri ? n(ri / r) : 0}" stop-color="${mix(it.color, '#ffffff', 0.25)}"/><stop offset="1" stop-color="${it.color}"/></radialGradient>`);
      fillC = `url(#${id})`;
    }
    slices += `<path d="${d}" fill="${fillC}" stroke="${T.card ? mix(T.card.fill[0], T.card.fill[1], 0.5) : T.surface}" stroke-width="${gapW}" stroke-linejoin="round" fill-rule="evenodd"/>`;
    if ((g.values || (!side && g.legend === false)) && it.v / total >= 0.06) {
      const am = (a0 + a1) / 2;
      const rl = ri ? (r + ri) / 2 : r * 0.62;
      slices += c.text(cx + rl * Math.cos(am), cy + rl * Math.sin(am), pct(it.v), { role: 'value', color: light(it.color) && T.id === 'soft' ? T.ink : '#ffffff', anchor: 'middle', weight: 800 });
    }
    a0 = a1;
  }
  const spin = c.mo('sp', 0, `transform-origin:${n(cx)}px ${n(cy)}px`);
  out += `<g${spin}>${T.glow ? `<g filter="url(#glow)">${slices}</g>` : slices}</g>`;
  if (kind === 'donut' || kind === 'progress') {
    const big = Math.max(14, Math.min(T.type.big + 6, ri * 0.5));
    const main = kind === 'progress' ? pct(items[0]?.v || 0) : fmt(items.reduce((a, b) => a + b.v, 0));
    const sub = kind === 'progress' ? items[0]?.label || '' : 'Total';
    out += `<g${c.mo('up', 500)}>`;
    out += c.text(cx, cy - (ri > 40 ? big * 0.18 : 0), main, { role: 'big', size: big, anchor: 'middle' });
    if (ri > 40) out += c.text(cx, cy + big * 0.68, sub, { role: 'label', anchor: 'middle' });
    out += '</g>';
  }
  return frame(c, out);
}

/** Goals: one progress bar per row, with its percentage and a check at 100%. */
function goalsChart(c) {
  const { g, T } = c;
  const { labels, series } = prep(g);
  const card = Card(c, { title: g.title, icon: headerIcon(g) });
  let out = card.svg;
  const B = card.body;
  const target = series[1];
  const rows = labels.length || 1;
  const rowH = Math.min(64, B.h / rows);
  const barH = Math.max(6, Math.min(14, rowH * 0.2));
  labels.forEach((l, i) => {
    const v = series[0]?.values[i] || 0;
    const t = target ? target.values[i] : 100;
    const p = t > 0 ? Math.max(0, Math.min(1, v / t)) : 0;
    const col = c.color(i);
    const y = B.y + (B.h - rowH * rows) / 2 + rowH * i + (rowH - (22 + barH)) / 2;
    const done = p >= 1;
    const right = target ? `${fmt(v)} / ${fmt(t)}` : `${Math.round(p * 100)}%`;
    out += `<g${c.mo('up', i * 110)}>`;
    out += c.text(B.x, y + 9, l, { role: 'legend', color: T.ink, weight: 700 });
    out += c.text(B.x + B.w - (done ? 28 : 0), y + 9, right, { role: 'legend', color: T.ink, anchor: 'end', weight: 700 });
    if (done) out += `<circle cx="${n(B.x + B.w - 10)}" cy="${n(y + 9)}" r="10" fill="${T.id === 'soft' ? '#82A9E8' : col}"/><path d="M${n(B.x + B.w - 14.5)} ${n(y + 9)} l3 3 l6 -6" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`;
    out += '</g>';
    const by = y + 22;
    out += `${pill(B.x, by, B.w, barH)} fill="${T.track}"/>`;
    if (p > 0) out += `${pill(B.x, by, B.w * p, barH)} fill="${c.fill(col, 'h')}"${c.mo('gx', 200 + i * 130)}/>`;
  });
  return frame(c, out);
}

/** Heatmap: rows × columns of rounded cells, one hue from light to strong. */
function heatChart(c) {
  const { g, T } = c;
  const { labels, series } = prep(g);
  const card = Card(c, { title: g.title, icon: headerIcon(g) });
  let out = card.svg;
  const B = card.body;
  const cols = series.length || 1;
  const rows = labels.length || 1;
  const showRow = labels.some((l) => l.trim());
  const labW = showRow ? Math.max(...labels.map((l) => c.tw(l))) + 12 : 0;
  const head = 22;
  const legendH = g.legend !== false ? 24 : 0;
  const gap = Math.max(3, Math.min(8, B.w / cols / 8));
  const cell = Math.max(6, Math.min((B.w - labW - gap * (cols - 1)) / cols, (B.h - head - legendH - gap * (rows - 1)) / rows));
  const gridW = cell * cols + gap * (cols - 1);
  const x0 = B.x + labW + (B.w - labW - gridW) / 2;
  const y0 = B.y + head;
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const steps = T.heat;
  const colorFor = (v) => (v <= 0 ? steps[0] : steps[Math.min(steps.length - 1, 1 + Math.floor((v / max) * (steps.length - 1) - 1e-9))]);
  series.forEach((s, j) => (out += c.text(x0 + j * (cell + gap) + cell / 2, B.y + 8, s.name, { role: 'label', anchor: 'middle', color: T.ink })));
  labels.forEach((l, i) => {
    if (showRow) out += c.text(x0 - 10, y0 + i * (cell + gap) + cell / 2, l, { role: 'label', anchor: 'end' });
    series.forEach((s, j) => {
      const v = s.values[i];
      out += `${pill(x0 + j * (cell + gap), y0 + i * (cell + gap), cell, cell, Math.min(9, cell * 0.28))} fill="${colorFor(v)}"${c.mo('fd', (i + j) * 45)}>${g.values ? '' : `<title>${esc(`${s.name} · ${l}: ${fmt(v)}`)}</title>`}</rect>`;
      if (g.values && cell > 22) out += c.text(x0 + j * (cell + gap) + cell / 2, y0 + i * (cell + gap) + cell / 2, fmt(v), { role: 'value', size: Math.min(12, cell * 0.36), color: T.ink, anchor: 'middle' });
    });
  });
  if (legendH) {
    const ly = y0 + rows * (cell + gap) + 8;
    const sz = 12;
    const lw = c.tw('Menos') + c.tw('Mais') + steps.length * (sz + 4) + 16;
    let lx = x0 + gridW - lw;
    out += c.text(lx, ly + sz / 2, 'Menos', { role: 'label' });
    lx += c.tw('Menos') + 8;
    steps.forEach((col, k) => (out += `${pill(lx + k * (sz + 4), ly, sz, sz, 3.5)} fill="${col}"/>`));
    out += c.text(lx + steps.length * (sz + 4) + 4, ly + sz / 2, 'Mais', { role: 'label' });
  }
  return frame(c, out);
}

/** Number tiles: one tinted card per value, big number over its name. */
function statsChart(c) {
  const { g, T } = c;
  const { labels, series } = prep(g);
  let out = '';
  let top = 0;
  if (g.title) {
    out += c.text(T.card ? T.card.margin + 6 : 8, 18, g.title, { role: 'title' });
    top = 34;
  }
  const k = Math.max(1, labels.length);
  const perRow = Math.min(k, Math.max(1, Math.floor(c.W / 120)));
  const rowsN = Math.ceil(k / perRow);
  const tw = c.W / perRow;
  const th = (c.H - top) / rowsN;
  const ic = g.icon && g.icon !== 'auto' && g.icon !== 'none' ? g.icon : null;
  labels.forEach((l, i) => {
    const x = (i % perRow) * tw;
    const y = top + Math.floor(i / perRow) * th;
    const col = c.color(i);
    const tile = Card(c, { x, y, w: tw, h: th, tint: T.card ? col : null });
    out += `<g${c.mo('up', i * 110)}>` + tile.svg;
    const big = Math.max(16, Math.min(T.type.big + 8, th * 0.3, tw * 0.3));
    const cx = x + tw / 2;
    let cy = y + th / 2 - (ic ? 0 : big * 0.25);
    if (ic) out += iconSvg(ic, cx - 13, cy - big - 18, 26, T.id === 'soft' ? mix(col, '#3a2f2b', 0.25) : col);
    out += c.text(cx, cy, fmt(series[0]?.values[i] ?? 0), { role: 'big', size: big, anchor: 'middle' });
    out += c.text(cx, cy + big * 0.62 + 10, l, { role: 'legend', anchor: 'middle', color: T.ink });
    out += '</g>';
  });
  return frame(c, out);
}

export function chartSvg(g) {
  const c = new Ctx(g);
  switch (g.type) {
    case 'pie':
    case 'donut':
    case 'progress':
      return roundChart(c);
    case 'goals':
      return goalsChart(c);
    case 'heatmap':
      return heatChart(c);
    case 'stats':
      return statsChart(c);
    default:
      return plotChart(c);
  }
}

/** The same image without motion (print, PDF, Word): every mark in its final state. */
export function staticSvgSrc(src) {
  if (!src?.startsWith('data:image/svg+xml')) return src;
  const i = src.indexOf(',');
  const head = src.slice(0, i + 1);
  const body = src.slice(i + 1);
  const svg = /;base64/.test(head) ? atob(body) : decodeURIComponent(body);
  if (!svg.includes('data-anim')) return src;
  return head.replace(';base64', '') + encodeURIComponent(svg.replace(/<style data-anim="">[\s\S]*?<\/style>/, ''));
}

/** Fonts the chart text is measured with must be ready before drawing. */
export function chartFontsReady() {
  return Promise.all(['600', '700', '800'].map((w) => document.fonts.load(`${w} 12px Nunito`).catch(() => null)));
}
