import { h, icon, modal, urlToDataUrl } from '../ui/ui.js';

/**
 * Picture editor: crop (free or with a proportion), rotate, mirror, brightness,
 * contrast and saturation. Works on a copy and returns the new picture, or
 * null when nothing changed.
 *   → { src, x, y, w, h, naturalWidth, resized }  (crop in pixels)
 */
const RATIOS = [['Livre', null], ['Original', 'orig'], ['1:1', 1], ['4:3', 4 / 3], ['3:4', 3 / 4], ['16:9', 16 / 9], ['9:16', 9 / 16]];
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const MIN = 24; // px on screen

async function load(src) {
  let url = src;
  if (/^https?:/i.test(src)) {
    const r = await window.shelf.web.image(src);
    if (!r) throw new Error('image not reachable');
    url = `data:${r.mime};base64,${r.data}`;
  } else if (!src.startsWith('data:')) url = await urlToDataUrl(src);
  const img = new Image();
  img.src = url;
  await img.decode();
  const mime = /^data:([^;,]+)/.exec(url)?.[1] || 'image/png';
  // drawings have no pixels of their own: give them enough
  const big = Math.max(img.naturalWidth, img.naturalHeight) || 800;
  const k = mime === 'image/svg+xml' ? Math.max(1, 1600 / big) : 1;
  return { img, mime, iw: Math.round((img.naturalWidth || 800) * k), ih: Math.round((img.naturalHeight || 800) * k) };
}

export async function imageEditor(src) {
  const { img, mime, iw, ih } = await load(src);
  const fresh = () => ({ rot: 0, fh: false, fv: false, light: 100, contrast: 100, sat: 100, ratio: null, crop: { x: 0, y: 0, w: 1, h: 1 } });
  let st = fresh();
  const dims = () => (st.rot % 2 ? [ih, iw] : [iw, ih]);

  /** Draws the whole turned and adjusted picture, scaled by k. */
  const paint = (ctx, k) => {
    const [W, H] = dims();
    ctx.save();
    ctx.filter = `brightness(${st.light}%) contrast(${st.contrast}%) saturate(${st.sat}%)`;
    ctx.imageSmoothingQuality = 'high';
    ctx.translate((W * k) / 2, (H * k) / 2);
    ctx.scale(st.fh ? -1 : 1, st.fv ? -1 : 1);
    ctx.rotate((st.rot * Math.PI) / 2);
    ctx.drawImage(img, (-iw * k) / 2, (-ih * k) / 2, iw * k, ih * k);
    ctx.restore();
  };

  const canvas = h('canvas');
  const crop = h('div.ie-crop', {}, HANDLES.map((d) => {
    const at = { n: { top: 0 }, s: { top: '100%' }, w: { left: 0 }, e: { left: '100%' } };
    return h('i', { dataset: { d }, style: { top: '50%', left: '50%', ...Object.assign({}, ...[...d].map((c) => at[c])), translate: '-50% -50%', cursor: { n: 'ns', s: 'ns', e: 'ew', w: 'ew', nw: 'nwse', se: 'nwse', ne: 'nesw', sw: 'nesw' }[d] + '-resize' } });
  }));
  const pic = h('div.ie-pic', {}, canvas, crop);
  const stage = h('div.ie-stage', {}, pic);
  const info = h('small');
  let DW = 1;
  let DH = 1;

  const place = () => {
    const c = st.crop;
    Object.assign(crop.style, { left: c.x * DW + 'px', top: c.y * DH + 'px', width: c.w * DW + 'px', height: c.h * DH + 'px' });
    const [W, H] = dims();
    info.textContent = `Resultado: ${Math.round(c.w * W)} × ${Math.round(c.h * H)} px`;
  };
  const draw = () => {
    const [W, H] = dims();
    const k = Math.min((stage.clientWidth - 40) / W, (stage.clientHeight - 40) / H);
    DW = Math.round(W * k);
    DH = Math.round(H * k);
    const dpr = window.devicePixelRatio || 1;
    canvas.width = DW * dpr;
    canvas.height = DH * dpr;
    Object.assign(canvas.style, { width: DW + 'px', height: DH + 'px' });
    paint(canvas.getContext('2d'), k * dpr);
    place();
  };

  const ratioValue = () => {
    const [W, H] = dims();
    return st.ratio === 'orig' ? W / H : st.ratio;
  };
  /** The largest centred crop with the chosen proportion. */
  const fitRatio = () => {
    const r = ratioValue();
    if (!r) return;
    const [W, H] = dims();
    const w = Math.min(1, (r * H) / W);
    const hh = Math.min(1, W / (r * H));
    st.crop = { x: (1 - w) / 2, y: (1 - hh) / 2, w, h: hh };
  };

  crop.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const d = e.target.dataset.d || '';
    const c0 = { l: st.crop.x * DW, t: st.crop.y * DH, r: (st.crop.x + st.crop.w) * DW, b: (st.crop.y + st.crop.h) * DH };
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const move = (ev) => {
      const dx = ev.clientX - e.clientX;
      const dy = ev.clientY - e.clientY;
      let { l, t, r, b } = c0;
      if (!d) {
        const mx = clamp(dx, -l, DW - r);
        const my = clamp(dy, -t, DH - b);
        (l += mx), (r += mx), (t += my), (b += my);
      } else {
        if (d.includes('w')) l = clamp(l + dx, 0, r - MIN);
        if (d.includes('e')) r = clamp(r + dx, l + MIN, DW);
        if (d.includes('n')) t = clamp(t + dy, 0, b - MIN);
        if (d.includes('s')) b = clamp(b + dy, t + MIN, DH);
        const q = ratioValue();
        if (q) {
          // the opposite corner (or the middle of the opposite side) stays put
          const cx = (c0.l + c0.r) / 2;
          const cy = (c0.t + c0.b) / 2;
          const maxW = d.includes('w') ? c0.r : d.includes('e') ? DW - c0.l : 2 * Math.min(cx, DW - cx);
          const maxH = d.includes('n') ? c0.b : d.includes('s') ? DH - c0.t : 2 * Math.min(cy, DH - cy);
          let w = d === 'n' || d === 's' ? (b - t) * q : d.length === 1 ? r - l : Math.max(r - l, (b - t) * q);
          w = Math.min(w, maxW, maxH * q);
          const hh = w / q;
          l = d.includes('w') ? c0.r - w : d.includes('e') ? c0.l : cx - w / 2;
          t = d.includes('n') ? c0.b - hh : d.includes('s') ? c0.t : cy - hh / 2;
          r = l + w;
          b = t + hh;
        }
      }
      st.crop = { x: l / DW, y: t / DH, w: (r - l) / DW, h: (b - t) / DH };
      place();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  });

  const turn = (dir) => {
    const { x, y, w, h: hh } = st.crop;
    st.crop = dir > 0 ? { x: 1 - y - hh, y: x, w: hh, h: w } : { x: y, y: 1 - x - w, w: hh, h: w };
    // a mirrored picture turns the other way underneath
    st.rot = (st.rot + (st.fh !== st.fv ? -dir : dir) + 4) % 4;
    if (typeof st.ratio === 'number') fitRatio();
    draw();
  };
  const flip = (k) => {
    st[k] = !st[k];
    if (k === 'fh') st.crop.x = 1 - st.crop.x - st.crop.w;
    else st.crop.y = 1 - st.crop.y - st.crop.h;
    draw();
  };

  const ratioRow = h('div.ie-row');
  const sliders = h('div', { style: { display: 'contents' } });
  const controls = () => {
    ratioRow.replaceChildren(...RATIOS.map(([label, v]) => h('button', { type: 'button', class: st.ratio === v ? 'on' : '', onclick: () => ((st.ratio = v), fitRatio(), controls(), place()) }, label)));
    sliders.replaceChildren(...[['light', 'Brilho'], ['contrast', 'Contraste'], ['sat', 'Cores']].map(([k, label]) => {
      const out = h('span', {}, st[k] - 100);
      const range = h('input', { type: 'range', min: 0, max: 200, value: st[k] });
      range.addEventListener('input', () => {
        st[k] = Number(range.value);
        out.textContent = st[k] - 100;
        draw();
      });
      return h('label', {}, h('span', {}, label), range, out);
    }));
  };
  controls();
  const act = (title, ico, fn) => h('button', { type: 'button', title, onclick: fn }, icon(ico));
  const body = h(
    'div.ie',
    {},
    stage,
    h(
      'div.ie-side',
      {},
      h('h4', {}, 'Cortar'),
      ratioRow,
      h('h4', {}, 'Girar e espelhar'),
      h('div.ie-row', {}, act('Girar para a esquerda', 'RotateCcw', () => turn(-1)), act('Girar para a direita', 'RotateCw', () => turn(1)), act('Espelhar na horizontal', 'FlipVertical2', () => flip('fh')), act('Espelhar na vertical', 'FlipHorizontal2', () => flip('fv'))),
      h('h4', {}, 'Ajustes'),
      sliders,
      h('div.ie-row', {}, h('button', { type: 'button', onclick: () => ((st = fresh()), controls(), draw()) }, 'Desfazer tudo')),
      info,
      mime === 'image/gif' ? h('small', {}, 'Um GIF animado vira imagem parada ao ser editado.') : null,
    ),
  );
  const done = modal({ title: 'Editar imagem', icon: 'Crop', body, wide: true, actions: [{ label: 'Cancelar', value: null }, { label: 'Aplicar', value: 'ok', primary: true }] });
  draw();
  window.addEventListener('resize', draw);
  const r = await done;
  window.removeEventListener('resize', draw);
  if (r !== 'ok') return null;

  const c = st.crop;
  const cropped = c.w < 0.999 || c.h < 0.999;
  if (!cropped && !st.rot && !st.fh && !st.fv && st.light === 100 && st.contrast === 100 && st.sat === 100) return null;
  const [W, H] = dims();
  const x = Math.round(c.x * W);
  const y = Math.round(c.y * H);
  const w = Math.max(1, Math.min(W - x, Math.round(c.w * W)));
  const hh = Math.max(1, Math.min(H - y, Math.round(c.h * H)));
  const out = h('canvas');
  out.width = w;
  out.height = hh;
  const ctx = out.getContext('2d');
  ctx.translate(-x, -y);
  paint(ctx, 1);
  const type = ['image/jpeg', 'image/webp'].includes(mime) ? mime : 'image/png';
  return { src: out.toDataURL(type, 0.92), x, y, w, h: hh, naturalWidth: iw, resized: cropped || st.rot % 2 === 1 };
}
