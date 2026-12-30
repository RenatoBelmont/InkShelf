import { h, icon } from '../ui/ui.js';

/**
 * Border, corners, frame, shadow and transparency of an image. It is a recipe
 * kept beside the picture (data-look), not painted into it, so it can be
 * changed or removed at any time. CSS shows it in the editor, print, PDF, web
 * page and EPUB; Word gets a picture with it drawn (see bakeLook).
 */
const STYLES = [['solid', 'Contínua'], ['dashed', 'Tracejada'], ['dotted', 'Pontilhada'], ['double', 'Dupla']];
const COLORS = ['#2f2622', '#8d8178', '#ffffff', '#e8505b', '#f2763a', '#f3b23b', '#5fa36a', '#257de0', '#8a7cc4', '#e0689b'];
const SHADOWS = [null, [2, 8, 0.22], [6, 20, 0.3], [12, 36, 0.38]];
const PLAIN = { bw: 0, bc: '#2f2622', bs: 'solid', pad: 0, r: 12, oval: false, sh: 0, op: 100 };
const PRESETS = [
  ['Nenhum', null],
  ['Reta', { r: 0 }],
  ['Fina', { bw: 1, r: 0 }],
  ['Moldura', { bw: 1, bc: '#d9d2ca', pad: 12, r: 2, sh: 1 }],
  ['Grossa', { bw: 8, r: 14 }],
  ['Oval', { oval: true }],
  ['Sombra', { sh: 2 }],
];

/** A clean recipe from saved text; null when there is nothing to show. */
export function readLook(text) {
  if (!text) return null;
  let o;
  try {
    o = typeof text === 'string' ? JSON.parse(text) : text;
  } catch {
    return null;
  }
  const num = (v, d, max, min = 0) => (Number.isFinite(+v) ? Math.max(min, Math.min(max, Math.round(+v))) : d);
  return {
    bw: num(o.bw, 0, 40),
    bc: /^#[0-9a-f]{6}$/i.test(o.bc) ? o.bc : PLAIN.bc,
    bs: STYLES.some(([s]) => s === o.bs) ? o.bs : 'solid',
    pad: num(o.pad, 0, 60),
    r: num(o.r, 12, 200),
    oval: !!o.oval,
    sh: num(o.sh, 0, 3),
    op: num(o.op, 100, 100, 10),
  };
}

export function lookCss(look) {
  const l = readLook(look);
  if (!l) return '';
  const out = ['box-sizing:border-box', `border-radius:${l.oval ? '50%' : l.r + 'px'}`];
  if (l.bw) out.push(`border:${l.bw}px ${l.bs} ${l.bc}`);
  if (l.pad) out.push(`padding:${l.pad}px`, 'background:#fff');
  const s = SHADOWS[l.sh];
  if (s) out.push(`box-shadow:0 ${s[0]}px ${s[1]}px rgba(40,28,18,${s[2]})`);
  if (l.op < 100) out.push(`opacity:${l.op / 100}`);
  return out.join(';');
}

/** Draws the picture with its look, at twice its size on the page: { src, w }. */
export async function bakeLook(src, look, width) {
  const l = readLook(look);
  const img = new Image();
  img.src = src;
  await img.decode();
  const w = width || img.naturalWidth;
  const edge = l.bw + l.pad;
  const iw = Math.max(1, w - 2 * edge);
  const ih = (iw * img.naturalHeight) / img.naturalWidth;
  const hh = ih + 2 * edge;
  const s = SHADOWS[l.sh];
  const m = s ? s[0] + s[1] : 0; // room for the shadow
  const c = h('canvas');
  c.width = Math.round((w + 2 * m) * 2);
  c.height = Math.round((hh + 2 * m) * 2);
  const x = c.getContext('2d');
  x.scale(2, 2);
  x.translate(m, m);
  x.globalAlpha = l.op / 100;
  // the outline, d px inside the edge
  const shape = (d) => {
    x.beginPath();
    if (l.oval) x.ellipse(w / 2, hh / 2, Math.max(0, w / 2 - d), Math.max(0, hh / 2 - d), 0, 0, Math.PI * 2);
    else x.roundRect(d, d, Math.max(0, w - 2 * d), Math.max(0, hh - 2 * d), Math.max(0, Math.min(l.r, w / 2, hh / 2) - d));
  };
  if (s) {
    x.save();
    Object.assign(x, { shadowColor: `rgba(40,28,18,${s[2]})`, shadowBlur: s[1] * 2, shadowOffsetY: s[0] * 2, fillStyle: '#fff' });
    shape(0);
    x.fill();
    x.restore();
  }
  if (l.pad) {
    x.fillStyle = '#fff';
    shape(0);
    x.fill();
  }
  x.save();
  shape(edge);
  x.clip();
  x.drawImage(img, edge, edge, iw, ih);
  x.restore();
  if (l.bw) {
    x.strokeStyle = l.bc;
    const line = (d, t) => ((x.lineWidth = t), shape(d), x.stroke());
    if (l.bs === 'double' && l.bw > 2) (line(l.bw / 6, l.bw / 3), line((l.bw * 5) / 6, l.bw / 3));
    else {
      if (l.bs === 'dashed') x.setLineDash([l.bw * 2, l.bw * 1.5]);
      if (l.bs === 'dotted') (x.setLineDash([0, l.bw * 2]), (x.lineCap = 'round'));
      line(l.bw / 2, l.bw);
    }
  }
  return { src: c.toDataURL('image/png'), w: Math.round(w + 2 * m) };
}

let open = null;
/** Small panel beside the image; onChange gets the new recipe (or null) at every step. */
export function lookPanel(anchor, look, onChange) {
  open?.();
  let cur = readLook(look) || { ...PLAIN };
  const el = h('div.lk-panel');
  const set = (patch) => {
    cur = { ...cur, ...patch };
    onChange(JSON.stringify(cur));
  };
  const slider = (key, label, max, min = 0, unit = 'px') => {
    const out = h('span', {}, cur[key] + unit);
    const el2 = h('input', { type: 'range', min, max, value: cur[key] });
    el2.addEventListener('input', () => (set({ [key]: Number(el2.value), ...(key === 'r' ? { oval: false } : {}) }), (out.textContent = el2.value + unit)));
    return h('label.lk-row', {}, h('span', {}, label), el2, out);
  };
  const seg = (list, on, fn) => h('div.lk-seg', {}, list.map(([v, l]) => h('button', { type: 'button', class: on === v ? 'on' : '', onclick: () => (fn(v), draw()) }, l)));
  const draw = () => {
    const pick = h('input', { type: 'color', value: cur.bc, title: 'Outra cor' });
    pick.addEventListener('input', () => set({ bc: pick.value, ...(cur.bw ? {} : { bw: 3 }) }));
    pick.addEventListener('change', draw);
    el.replaceChildren(
      h('div.lk-head', {}, h('b', {}, 'Borda e efeitos'), h('button.icon-btn.sm', { type: 'button', title: 'Fechar', onclick: close }, icon('X'))),
      h('div.lk-presets', {}, PRESETS.map(([l, p]) => h('button', { type: 'button', onclick: () => ((cur = { ...PLAIN, ...p }), onChange(p ? JSON.stringify(cur) : null), draw()) }, l))),
      h('h4', {}, 'Borda'),
      slider('bw', 'Espessura', 40),
      h('div.lk-colors', {}, COLORS.map((c) => h('button', { type: 'button', title: c, class: c === cur.bc ? 'on' : '', style: { background: c }, onclick: () => (set({ bc: c, ...(cur.bw ? {} : { bw: 3 }) }), draw()) })), pick),
      seg(STYLES, cur.bs, (v) => set({ bs: v, ...(cur.bw ? {} : { bw: 3 }) })),
      slider('pad', 'Espaço branco', 60),
      h('h4', {}, 'Forma e efeitos'),
      slider('r', 'Cantos', 200),
      seg([[false, 'Cantos'], [true, 'Oval']], cur.oval, (v) => set({ oval: v })),
      h('div.lk-label', {}, 'Sombra'),
      seg([[0, 'Sem'], [1, 'Leve'], [2, 'Média'], [3, 'Forte']], cur.sh, (v) => set({ sh: v })),
      slider('op', 'Opacidade', 100, 10, '%'),
    );
  };
  const outside = (e) => !el.contains(e.target) && !anchor.contains(e.target) && close();
  const esc = (e) => e.key === 'Escape' && (e.stopPropagation(), close());
  const close = () => {
    el.remove();
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', esc, true);
    open = null;
  };
  open = close;
  draw();
  document.body.append(el);
  // beside the image when there is room, else over the edge of the window
  const r = anchor.getBoundingClientRect();
  const w = el.offsetWidth;
  const left = r.right + 16 + w < innerWidth ? r.right + 16 : r.left - w - 16 > 90 ? r.left - w - 16 : innerWidth - w - 16;
  Object.assign(el.style, { left: left + 'px', top: Math.max(56, Math.min(r.top, innerHeight - el.offsetHeight - 12)) + 'px' });
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', esc, true);
  return close;
}
