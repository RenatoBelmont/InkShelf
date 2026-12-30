import { h, icon, modal, urlToDataUrl } from '../ui/ui.js';

/**
 * Picture editor: crop (free or with a proportion), rotate, straighten, mirror,
 * filters, light and colours, transparent background and hidden areas. Works
 * on a copy and returns the new picture, or null when nothing changed.
 *   → { src, x, y, w, h, naturalWidth, resized }  (crop in pixels)
 */
const RATIOS = [['Livre', null], ['Original', 'orig'], ['1:1', 1], ['4:3', 4 / 3], ['3:4', 3 / 4], ['16:9', 16 / 9], ['9:16', 9 / 16]];
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const MIN = 24; // px on screen
const NEUTRAL = { light: 100, contrast: 100, sat: 100, temp: 0, sepia: 0, blur: 0, sharp: 0 };
const FILTERS = [
  ['Original', {}],
  ['Preto e branco', { sat: 0 }],
  ['Sépia', { sepia: 70, contrast: 95 }],
  ['Vívido', { sat: 145, contrast: 112 }],
  ['Quente', { temp: 35, sat: 108 }],
  ['Frio', { temp: -35 }],
  ['Suave', { contrast: 85, light: 108, sat: 85 }],
  ['Documento', { sat: 0, contrast: 165, light: 118, sharp: 35 }],
];
const SLIDERS = [['light', 'Brilho', 0, 200], ['contrast', 'Contraste', 0, 200], ['sat', 'Cores', 0, 200], ['temp', 'Temperatura', -100, 100], ['sepia', 'Sépia', 0, 100], ['sharp', 'Nitidez', 0, 100], ['blur', 'Desfoque', 0, 100]];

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
  const fresh = () => ({ rot: 0, angle: 0, fh: false, fv: false, ...NEUTRAL, out: 100, clear: false, key: [255, 255, 255], tol: 18, hides: [], cover: 'black', ratio: null, crop: { x: 0, y: 0, w: 1, h: 1 } });
  let st = fresh();
  const dims = () => (st.rot % 2 ? [ih, iw] : [iw, ih]);

  /** Draws the whole turned and adjusted picture on a canvas of its size times k. */
  const paint = (canvas, k) => {
    const [W, H] = dims();
    canvas.width = Math.max(1, Math.round(W * k));
    canvas.height = Math.max(1, Math.round(H * k));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const a = (st.angle * Math.PI) / 180;
    // straightening enlarges the picture just enough to leave no empty corners
    const fill = Math.cos(a) + Math.abs(Math.sin(a)) * Math.max(W / H, H / W);
    ctx.save();
    ctx.filter = `brightness(${st.light}%) contrast(${st.contrast}%) saturate(${st.sat}%) sepia(${st.sepia}%)${st.blur ? ` blur(${(st.blur / 100) * Math.max(W, H) * 0.02 * k}px)` : ''}`;
    ctx.imageSmoothingQuality = 'high';
    ctx.translate((W * k) / 2, (H * k) / 2);
    ctx.rotate(a);
    ctx.scale((st.fh ? -1 : 1) * fill, (st.fv ? -1 : 1) * fill);
    ctx.rotate((st.rot * Math.PI) / 2);
    ctx.drawImage(img, (-iw * k) / 2, (-ih * k) / 2, iw * k, ih * k);
    ctx.restore();
    if (st.temp || st.sharp || st.clear) pixels(ctx, canvas.width, canvas.height);
    for (const r of st.hides) cover(ctx, r, canvas.width, canvas.height);
  };

  /** What CSS filters cannot do: temperature, sharpness and the transparent colour. */
  const pixels = (ctx, W, H) => {
    const data = ctx.getImageData(0, 0, W, H);
    const d = data.data;
    if (st.sharp) {
      const o = d.slice();
      const f = (st.sharp / 100) * 0.9;
      for (let y = 1; y < H - 1; y++) {
        for (let x = 1; x < W - 1; x++) {
          const i = (y * W + x) * 4;
          for (let c = 0; c < 3; c++) d[i + c] = o[i + c] * (1 + 4 * f) - f * (o[i + c - 4] + o[i + c + 4] + o[i + c - W * 4] + o[i + c + W * 4]);
        }
      }
    }
    const t = st.temp * 0.45;
    const [kr, kg, kb] = st.key;
    const lim = st.tol * 2.2;
    for (let i = 0; i < d.length; i += 4) {
      if (t) {
        d[i] += t;
        d[i + 2] -= t;
      }
      if (st.clear) {
        const far = Math.hypot(d[i] - kr, d[i + 1] - kg, d[i + 2] - kb);
        // colours just past the limit fade, so edges stay smooth
        if (far <= lim) d[i + 3] = 0;
        else if (far < lim + 40) d[i + 3] = Math.min(d[i + 3], ((far - lim) / 40) * 255);
      }
    }
    ctx.putImageData(data, 0, 0);
  };

  /** Covers an area with black or large squares; what was there is not in the result. */
  const cover = (ctx, r, W, H) => {
    const x = Math.round(r.x * W);
    const y = Math.round(r.y * H);
    const w = Math.round(r.w * W);
    const hh = Math.round(r.h * H);
    if (w < 1 || hh < 1) return;
    if (st.cover === 'black') {
      ctx.fillStyle = '#111';
      ctx.fillRect(x, y, w, hh);
      return;
    }
    const cell = Math.max(W, H) / 30;
    const small = h('canvas');
    small.width = Math.max(1, Math.min(12, Math.round(w / cell)));
    small.height = Math.max(1, Math.min(12, Math.round(hh / cell)));
    const sx = small.getContext('2d');
    sx.imageSmoothingQuality = 'high';
    sx.drawImage(ctx.canvas, x, y, w, hh, 0, 0, small.width, small.height);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(x, y, w, hh);
    ctx.drawImage(small, x, y, w, hh);
    ctx.restore();
  };

  const canvas = h('canvas');
  const crop = h('div.ie-crop', {}, HANDLES.map((d) => {
    const at = { n: { top: 0 }, s: { top: '100%' }, w: { left: 0 }, e: { left: '100%' } };
    return h('i', { dataset: { d }, style: { top: '50%', left: '50%', ...Object.assign({}, ...[...d].map((c) => at[c])), translate: '-50% -50%', cursor: { n: 'ns', s: 'ns', e: 'ew', w: 'ew', nw: 'nwse', se: 'nwse', ne: 'nesw', sw: 'nesw' }[d] + '-resize' } });
  }));
  const marks = h('div');
  const pic = h('div.ie-pic', { dataset: { tab: 'crop' } }, canvas, crop, marks);
  const stage = h('div.ie-stage', {}, pic);
  const info = h('small');
  let DW = 1;
  let DH = 1;

  const place = () => {
    const c = st.crop;
    Object.assign(crop.style, { left: c.x * DW + 'px', top: c.y * DH + 'px', width: c.w * DW + 'px', height: c.h * DH + 'px' });
    const [W, H] = dims();
    const o = st.out / 100;
    info.textContent = `Resultado: ${Math.round(c.w * W * o)} × ${Math.round(c.h * H * o)} px`;
  };
  const draw = () => {
    const [W, H] = dims();
    const k = Math.min((stage.clientWidth - 40) / W, (stage.clientHeight - 40) / H);
    DW = Math.round(W * k);
    DH = Math.round(H * k);
    const dpr = window.devicePixelRatio || 1;
    Object.assign(canvas.style, { width: DW + 'px', height: DH + 'px' });
    paint(canvas, k * dpr);
    place();
    marks.replaceChildren(...st.hides.map((r) => hideBox(r, h('button', { type: 'button', title: 'Mostrar de novo', onpointerdown: (e) => e.stopPropagation(), onclick: () => ((st.hides = st.hides.filter((x) => x !== r)), draw()) }, icon('X')))));
  };
  const hideBox = (r, ...kids) => h('div.ie-hide', { style: { left: r.x * DW + 'px', top: r.y * DH + 'px', width: r.w * DW + 'px', height: r.h * DH + 'px' } }, ...kids);
  let frame = 0;
  const drawSoon = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  };

  // background tab: a click picks the colour; hide tab: a drag marks an area
  pic.addEventListener('pointerdown', (e) => {
    const box = canvas.getBoundingClientRect();
    const at = (ev) => [Math.max(0, Math.min(1, (ev.clientX - box.left) / DW)), Math.max(0, Math.min(1, (ev.clientY - box.top) / DH))];
    if (tab === 'back') {
      const [x, y] = at(e);
      const was = st.clear;
      st.clear = false;
      paint(canvas, canvas.width / dims()[0]);
      const p = canvas.getContext('2d').getImageData(Math.min(canvas.width - 1, Math.floor(x * canvas.width)), Math.min(canvas.height - 1, Math.floor(y * canvas.height)), 1, 1).data;
      st.clear = p[3] > 0 || was;
      if (p[3] > 0) st.key = [p[0], p[1], p[2]];
      controls();
      draw();
    }
    if (tab !== 'hide') return;
    e.preventDefault();
    const [x0, y0] = at(e);
    let r = null;
    const ghost = hideBox({ x: x0, y: y0, w: 0, h: 0 });
    marks.append(ghost);
    drag((ev) => {
      const [x, y] = at(ev);
      r = { x: Math.min(x, x0), y: Math.min(y, y0), w: Math.abs(x - x0), h: Math.abs(y - y0) };
      Object.assign(ghost.style, { left: r.x * DW + 'px', top: r.y * DH + 'px', width: r.w * DW + 'px', height: r.h * DH + 'px' });
    }, () => {
      if (r && r.w * DW > 4 && r.h * DH > 4) st.hides = [...st.hides, r];
      draw();
    });
  });
  const drag = (move, done) => {
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      done?.();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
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
    if (tab !== 'crop') return;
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
    drag(move);
  });

  const turn = (dir) => {
    const spin = ({ x, y, w, h: hh }) => (dir > 0 ? { x: 1 - y - hh, y: x, w: hh, h: w } : { x: y, y: 1 - x - w, w: hh, h: w });
    st.crop = spin(st.crop);
    st.hides = st.hides.map(spin);
    // a mirrored picture turns the other way underneath
    st.rot = (st.rot + (st.fh !== st.fv ? -dir : dir) + 4) % 4;
    if (typeof st.ratio === 'number') fitRatio();
    draw();
  };
  const flip = (k) => {
    st[k] = !st[k];
    const turnOver = (r) => (k === 'fh' ? { ...r, x: 1 - r.x - r.w } : { ...r, y: 1 - r.y - r.h });
    st.crop = turnOver(st.crop);
    st.hides = st.hides.map(turnOver);
    st.angle = -st.angle;
    controls();
    draw();
  };

  const act = (title, ico, fn) => h('button', { type: 'button', title, onclick: fn }, icon(ico));
  const slider = (key, label, min, max, zero = NEUTRAL[key] ?? 0) => {
    const out = h('span', {}, st[key] - zero);
    const range = h('input', { type: 'range', min, max, value: st[key] });
    range.addEventListener('input', () => {
      st[key] = Number(range.value);
      out.textContent = st[key] - zero;
      drawSoon();
    });
    // double click: back to neutral
    range.addEventListener('dblclick', () => ((st[key] = zero), controls(), draw()));
    return h('label', {}, h('span', {}, label), range, out);
  };
  const choice = (list, on, fn) => h('div.ie-row', {}, list.map(([v, l]) => h('button', { type: 'button', class: on === v ? 'on' : '', onclick: () => (fn(v), controls(), draw()) }, l)));
  const TABS = {
    crop: ['Cortar', () => [
      choice(RATIOS.map(([l, v]) => [v, l]), st.ratio, (v) => ((st.ratio = v), fitRatio())),
      h('h4', {}, 'Girar e espelhar'),
      h('div.ie-row', {}, act('Girar para a esquerda', 'RotateCcw', () => turn(-1)), act('Girar para a direita', 'RotateCw', () => turn(1)), act('Espelhar na horizontal', 'FlipVertical2', () => flip('fh')), act('Espelhar na vertical', 'FlipHorizontal2', () => flip('fv'))),
      slider('angle', 'Endireitar', -45, 45),
      h('h4', {}, 'Tamanho do arquivo'),
      choice([[100, '100%'], [75, '75%'], [50, '50%'], [25, '25%']], st.out, (v) => (st.out = v)),
      h('small', {}, 'Menor deixa o documento mais leve; no texto, a imagem continua do mesmo tamanho.'),
    ]],
    look: ['Cores', () => [
      choice(FILTERS.map(([l, f]) => [l, l]), FILTERS.find(([, f]) => Object.entries({ ...NEUTRAL, ...f }).every(([k, v]) => st[k] === v))?.[0], (l) => Object.assign(st, NEUTRAL, FILTERS.find(([x]) => x === l)[1])),
      h('h4', {}, 'Ajuste fino'),
      SLIDERS.map(([k, l, a, b]) => slider(k, l, a, b)),
    ]],
    back: ['Fundo', () => [
      h('small', {}, 'Deixa uma cor transparente: bom para logotipos, assinaturas e carimbos em fundo branco. Clique na imagem para escolher a cor.'),
      h('div.ie-row', { style: { alignItems: 'center' } }, h('span.ie-swatch', { style: { background: `rgb(${st.key.join()})` } }), h('button', { type: 'button', class: st.clear ? 'on' : '', onclick: () => ((st.clear = !st.clear), controls(), draw()) }, st.clear ? 'Transparente' : 'Tornar transparente')),
      slider('tol', 'Alcance', 1, 100),
    ]],
    hide: ['Ocultar', () => [
      h('small', {}, 'Arraste sobre a imagem para cobrir dados pessoais, placas ou rostos. A parte coberta não fica guardada na imagem nova.'),
      choice([['black', 'Tarja preta'], ['pixel', 'Quadriculado']], st.cover, (v) => (st.cover = v)),
      st.cover === 'pixel' ? h('small', {}, 'Para senhas e números, prefira a tarja: o quadriculado às vezes pode ser adivinhado.') : null,
    ]],
  };
  let tab = 'crop';
  const panel = h('div.ie-side');
  const controls = () => {
    pic.dataset.tab = tab;
    panel.replaceChildren(
      h('div.ie-tabs', {}, Object.entries(TABS).map(([k, [l]]) => h('button', { type: 'button', class: k === tab ? 'on' : '', onclick: () => ((tab = k), controls()) }, l))),
      ...TABS[tab][1]().flat().filter(Boolean),
      h('div.ie-row', { style: { marginTop: 'auto' } }, h('button', { type: 'button', onclick: () => ((st = fresh()), controls(), draw()) }, 'Desfazer tudo')),
      info,
      ...(mime === 'image/gif' ? [h('small', {}, 'Um GIF animado vira imagem parada ao ser editado.')] : []),
    );
  };
  controls();
  const body = h('div.ie', {}, stage, panel);
  const done = modal({ title: 'Editar imagem', icon: 'Crop', body, wide: true, actions: [{ label: 'Cancelar', value: null }, { label: 'Aplicar', value: 'ok', primary: true }] });
  draw();
  window.addEventListener('resize', draw);
  const r = await done;
  window.removeEventListener('resize', draw);
  if (r !== 'ok') return null;

  const c = st.crop;
  const cropped = c.w < 0.999 || c.h < 0.999;
  const plain = fresh();
  // settings that change nothing by themselves
  const same = { ratio: st.ratio, crop: cropped ? null : st.crop, key: st.key, tol: st.tol, cover: st.cover };
  if (JSON.stringify({ ...st, ...same }) === JSON.stringify({ ...plain, ...same, crop: st.crop })) return null;
  const [W, H] = dims();
  const x = Math.round(c.x * W);
  const y = Math.round(c.y * H);
  const w = Math.max(1, Math.min(W - x, Math.round(c.w * W)));
  const hh = Math.max(1, Math.min(H - y, Math.round(c.h * H)));
  const k = st.out / 100;
  const full = h('canvas');
  paint(full, k);
  const out = h('canvas');
  out.width = Math.max(1, Math.round(w * k));
  out.height = Math.max(1, Math.round(hh * k));
  out.getContext('2d').drawImage(full, -Math.round(x * k), -Math.round(y * k));
  const type = !st.clear && ['image/jpeg', 'image/webp'].includes(mime) ? mime : 'image/png';
  return { src: out.toDataURL(type, 0.92), x, y, w, h: hh, naturalWidth: iw, resized: cropped || st.rot % 2 === 1 || k !== 1 };
}
