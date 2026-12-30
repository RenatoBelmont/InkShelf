import { h, icon, modal, toast, debounce, pathUtil, esc } from '../ui/ui.js';
import { state, setSetting } from './state.js';
import { pdfjsLib, PDF_OPTIONS } from './pdf.js';
import { PAPERS } from '../editor/page.js';

/**
 * InkShelf's own print window: settings on the right, the real pages on the
 * left. The preview is a PDF of the very HTML that is sent to the printer, with
 * the paper and margins written in the page (@page), so both come out alike.
 *
 *   openPrintDialog({ title, build, base, docSize, header })
 *     build(geo) → html;  geo = { paper: {w,h}, orient, margins: [t,r,b,l] mm, scale, header }
 *     base: starting { size, orient, margins };  docSize: { w, h } mm, offered as a paper
 *     header: whether the date/title/page number option applies
 */
const MARGINS = { normal: ['Normal (2 cm)', 20], narrow: ['Estreitas (1 cm)', 10], none: ['Sem margens', 0], custom: ['Personalizadas'] };
const MORE_PAPERS = { a3: { label: 'A3 (29,7 × 42 cm)', w: 297, h: 420, print: 'A3' }, a6: { label: 'A6 (10,5 × 14,8 cm)', w: 105, h: 148, print: 'A6' }, photo: { label: 'Foto 10 × 15 cm', w: 100, h: 150 } };
const PER_SHEET = { 1: [1, 1], 2: [2, 1], 4: [2, 2], 6: [3, 2], 9: [3, 3] };

/** Millimetres of the sheet and of its printable area. */
export function sheetOf(geo) {
  const land = geo.orient === 'landscape';
  const w = land ? geo.paper.h : geo.paper.w;
  const hh = land ? geo.paper.w : geo.paper.h;
  const [t, r, b, l] = geo.margins;
  return { w, h: hh, cw: w - l - r, ch: hh - t - b };
}

export const geoCss = (geo) => {
  const s = sheetOf(geo);
  return `@page { size: ${s.w}mm ${s.h}mm; margin: ${geo.margins.map((m) => m + 'mm').join(' ')} }`;
};

/** One picture per sheet, fitted inside the margins (PDF pages, comics). */
export function picturesHtml(pics, geo, title = '') {
  const s = sheetOf(geo);
  const k = geo.scale / 100;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${geoCss(geo)}
    html, body { margin: 0; padding: 0; background: #fff }
    .pg { width: ${s.cw}mm; height: ${s.ch - 0.1}mm; display: flex; align-items: center; justify-content: center; overflow: hidden; break-after: page }
    .pg:last-child { break-after: auto }
    .pg img { width: ${s.cw * k}mm; height: ${(s.ch - 0.1) * k}mm; object-fit: contain; display: block; flex: none }
  </style></head><body>${pics.map((p) => `<div class="pg"><img src="${p}"></div>`).join('')}</body></html>`;
}

/** Puts the chosen paper, margins and scale into a page that has its own styles. */
export const withGeo = (html, geo) => html.replace(/<\/head>/i, () => `<style>${geoCss(geo)} body { zoom: ${geo.scale / 100} }</style></head>`);

/** "1-5, 8" → [1,2,3,4,5,8]; null when something in it is not a page. */
export function parsePages(text, max) {
  const out = new Set();
  for (const part of String(text).split(/[,;\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) return null;
    const a = +m[1];
    const b = m[2] ? +m[2] : a;
    for (let i = Math.min(a, b); i <= Math.min(max, Math.max(a, b)); i++) if (i >= 1) out.add(i);
  }
  return [...out].sort((a, b) => a - b);
}

async function pageImage(pdf, n, dpi, type = 'image/png') {
  const page = await pdf.getPage(n);
  const viewport = page.getViewport({ scale: dpi / 72 });
  const canvas = h('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await page.render({ canvasContext: canvas.getContext('2d'), canvas, viewport }).promise;
  return canvas.toDataURL(type);
}

/** Several pages on each sheet, in reading order. */
async function severalPerSheet(pdf, pages, per, geo) {
  const vp = (await pdf.getPage(pages[0])).getViewport({ scale: 1 });
  const wide = vp.width > vp.height;
  let [cols, rows] = PER_SHEET[per];
  if (wide) [cols, rows] = [rows, cols];
  // 2 and 6 fill the sheet better turned
  const turned = cols > rows ? 'landscape' : cols < rows ? 'portrait' : wide ? 'landscape' : 'portrait';
  const g = { ...geo, orient: turned, margins: [6, 6, 6, 6] };
  const s = sheetOf(g);
  const cw = (s.cw - (cols - 1) * 4) / cols;
  const ch = (s.ch - 0.2 - (rows - 1) * 4) / rows;
  const dpi = Math.min(300, (300 * Math.min((cw / 25.4) * 72 / vp.width, (ch / 25.4) * 72 / vp.height)));
  const sheets = [];
  for (let i = 0; i < pages.length; i += per) {
    const cells = [];
    for (const n of pages.slice(i, i + per)) cells.push(`<div><img src="${await pageImage(pdf, n, dpi)}"></div>`);
    sheets.push(`<section>${cells.join('')}</section>`);
  }
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${geoCss(g)}
    body { margin: 0 } section { width: ${s.cw}mm; height: ${s.ch - 0.2}mm; display: grid; grid-template: repeat(${rows}, ${ch}mm) / repeat(${cols}, ${cw}mm); gap: 4mm; overflow: hidden; break-after: page }
    section:last-child { break-after: auto } section div { display: grid; place-items: center; min-width: 0; min-height: 0 }
    img { max-width: ${cw}mm; max-height: ${ch}mm; display: block; outline: .2mm solid #ccc }</style></head><body>${sheets.join('')}</body></html>`;
  return { html, geo: g };
}

const systemPaper = (geo, print) => print || { width: Math.round(geo.paper.w * 1000), height: Math.round(geo.paper.h * 1000) };

export async function openPrintDialog({ title, build, base = {}, docSize = null, header = true, fileName }) {
  const papers = { ...PAPERS, ...MORE_PAPERS, ...(docSize ? { doc: { label: 'Tamanho do documento', ...docSize } } : {}) };
  const saved = state.settings.print || {};
  const m0 = base.margins || [20, 20, 20, 20];
  const st = {
    printer: saved.printer || '',
    pages: 'all',
    range: '',
    copies: 1,
    color: saved.color !== false,
    duplex: saved.duplex || '',
    size: papers[base.size] ? base.size : 'a4',
    orient: base.orient || 'portrait',
    marginKind: Object.keys(MARGINS).find((k) => m0.every((v) => v === MARGINS[k][1])) || 'custom',
    margins: [...m0],
    scale: 100,
    per: 1,
    header: false,
    background: saved.background !== false,
  };
  const printers = await window.shelf.exporter.printers().catch(() => []);
  if (st.printer !== 'pdf' && !printers.some((p) => p.name === st.printer)) st.printer = '';

  let job = null; // what the preview shows: { bytes, pdf, html, geo, total, list }
  let turn = 0;
  let working = Promise.resolve();
  let closed = false;
  const view = h('div.prn-pages');
  const status = h('div.prn-status');
  const stage = h('div.prn-stage', {}, view, status);

  const geoNow = () => {
    let margins = st.margins.map((v) => Math.max(0, Math.min(80, Number(v) || 0)));
    if (st.header) margins = [Math.max(12, margins[0]), margins[1], Math.max(12, margins[2]), margins[3]];
    return { paper: { w: papers[st.size].w, h: papers[st.size].h }, orient: st.orient, margins, scale: Math.max(10, Math.min(200, Number(st.scale) || 100)), header: st.header };
  };
  const chosen = (total) => {
    const all = Array.from({ length: total }, (_, i) => i + 1);
    if (st.pages === 'odd') return all.filter((n) => n % 2);
    if (st.pages === 'even') return all.filter((n) => n % 2 === 0);
    if (st.pages === 'range' && st.range.trim()) return parsePages(st.range, total);
    return all;
  };
  const toPdf = async (html, geo) => {
    const bytes = await window.shelf.exporter.printPdf(html, { landscape: geo.orient === 'landscape', background: st.background });
    const pdf = await pdfjsLib.getDocument({ data: bytes.slice(), ...PDF_OPTIONS }).promise;
    return { bytes, pdf };
  };

  let flow = null; // the pages before choosing which ones and how many per sheet
  const make = async (fresh) => {
    const mine = ++turn;
    const late = () => closed || mine !== turn;
    stage.classList.add('busy');
    try {
      if (fresh || !flow) {
        const geo = geoNow();
        const html = await build(geo);
        if (late()) return;
        const made = { html, geo, ...(await toPdf(html, geo)) };
        if (late()) return made.pdf.destroy?.();
        flow = made;
      }
      const list = chosen(flow.pdf.numPages);
      if (!list?.length) {
        job = null;
        view.replaceChildren();
        status.textContent = list ? 'Nenhuma página nesta seleção.' : 'Escreva as páginas assim: 1-5, 8';
        return finish();
      }
      if (st.per === 1) job = { ...flow, list, total: flow.pdf.numPages };
      else {
        status.textContent = 'Juntando as páginas…';
        const { html, geo } = await severalPerSheet(flow.pdf, list, st.per, flow.geo);
        if (late()) return;
        const made = await toPdf(html, geo);
        if (late()) return;
        job = { html, geo, ...made, total: made.pdf.numPages, list: Array.from({ length: made.pdf.numPages }, (_, i) => i + 1) };
      }
      show();
      finish();
    } catch (e) {
      console.error(e);
      if (late()) return;
      job = null;
      status.textContent = 'Não foi possível montar a prévia: ' + (e?.message || e);
      finish();
    }
  };
  const finish = () => {
    stage.classList.remove('busy');
    refresh();
  };
  const update = (fresh = true) => (working = make(fresh));
  const updateSoon = debounce(() => update(true), 350);
  const reselectSoon = debounce(() => update(false), 350);

  let seen = null;
  const show = () => {
    seen?.disconnect();
    const { pdf, list, geo } = job;
    const s = sheetOf(geo);
    const draw = async (el) => {
      const page = await pdf.getPage(Number(el.dataset.n));
      const width = el.clientWidth * (window.devicePixelRatio || 1);
      const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
      const canvas = h('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvasContext: canvas.getContext('2d'), canvas, viewport }).promise;
      el.replaceChildren(canvas);
    };
    seen = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && (seen.unobserve(e.target), draw(e.target).catch(() => {}))), { root: stage, rootMargin: '300px' });
    const top = stage.scrollTop;
    view.replaceChildren(...list.map((n) => h('figure', {}, h('div.prn-page', { dataset: { n }, style: { aspectRatio: `${s.w} / ${s.h}` } }), h('figcaption', {}, st.per === 1 ? `Página ${n}` : `Folha ${n}`))));
    view.classList.toggle('wide', s.w > s.h);
    view.querySelectorAll('.prn-page').forEach((p) => seen.observe(p));
    stage.scrollTop = top;
  };

  // ---------- controls ----------
  const select = (key, options, after) => {
    const el = h('select.select', {}, options.map(([v, l]) => h('option', { value: String(v), selected: String(st[key]) === String(v) }, l)));
    el.addEventListener('change', () => {
      st[key] = typeof st[key] === 'number' ? Number(el.value) : el.value;
      after?.();
    });
    return el;
  };
  const number = (get, set, { min, max, step = 1 }) => {
    const el = h('input.input', { type: 'number', min, max, step, value: get() });
    el.addEventListener('input', () => el.value !== '' && set(Number(el.value)));
    return el;
  };
  const check = (key, label, after) => {
    const el = h('input', { type: 'checkbox', checked: st[key] });
    el.addEventListener('change', () => ((st[key] = el.checked), after?.()));
    return h('label.prn-check', {}, el, label);
  };
  const row = (label, ...els) => h('div.prn-row', {}, h('span', {}, label), h('div', {}, els));

  const range = h('input.input', { placeholder: 'Ex.: 1-5, 8, 11-13' });
  range.addEventListener('input', () => ((st.range = range.value), reselectSoon()));
  const copies = number(() => st.copies, (v) => ((st.copies = Math.max(1, Math.min(999, Math.round(v)))), refresh()), { min: 1, max: 999 });
  const custom = h('div.prn-margins', {}, ['Acima', 'Direita', 'Abaixo', 'Esquerda'].map((l, i) => h('label', {}, l, number(() => st.margins[i], (v) => ((st.margins[i] = v), updateSoon()), { min: 0, max: 80 }))));
  const orient = h('div.prn-seg', {}, [['portrait', 'Retrato', 'RectangleVertical'], ['landscape', 'Paisagem', 'RectangleHorizontal']].map(([v, l, ic]) => h('button', { type: 'button', dataset: { v }, onclick: () => ((st.orient = v), refresh(), update()) }, icon(ic), l)));
  const scale = number(() => st.scale, (v) => ((st.scale = v), updateSoon()), { min: 10, max: 200, step: 5 });
  const rows = {
    copies: row('Cópias', copies),
    color: row('Cor', select('color', [[true, 'Colorido'], [false, 'Preto e branco']], () => ((st.color = String(st.color) === 'true'), refresh()))),
    duplex: row('Frente e verso', select('duplex', [['', 'Como está na impressora'], ['simplex', 'Só frente'], ['longEdge', 'Virar na borda maior'], ['shortEdge', 'Virar na borda menor']], () => refresh())),
  };
  const side = h(
    'div.prn-side',
    {},
    row('Destino', select('printer', [['', 'Impressora padrão'], ...printers.map((p) => [p.name, p.displayName || p.name]), ['pdf', 'Salvar como PDF']], () => refresh())),
    row('Páginas', select('pages', [['all', 'Todas'], ['odd', 'Só ímpares'], ['even', 'Só pares'], ['range', 'Escolher…']], () => (refresh(), st.pages === 'range' && range.focus(), update(false))), range),
    rows.copies,
    rows.color,
    rows.duplex,
    h('hr'),
    row('Papel', select('size', Object.entries(papers).map(([k, p]) => [k, p.label]), () => update())),
    row('Orientação', orient),
    row('Margens', select('marginKind', Object.entries(MARGINS).map(([k, [l]]) => [k, l]), () => {
      if (st.marginKind !== 'custom') st.margins = Array(4).fill(MARGINS[st.marginKind][1]);
      custom.querySelectorAll('input').forEach((el, i) => (el.value = st.margins[i]));
      refresh();
      update();
    }), custom),
    row('Escala (%)', scale),
    row('Páginas por folha', select('per', Object.keys(PER_SHEET).map((n) => [n, n]), () => update(false))),
    header ? check('header', 'Data, título e número da página', () => update()) : null,
    check('background', 'Cores e imagens de fundo', () => update()),
  );

  const refresh = () => {
    const pdf = st.printer === 'pdf';
    range.hidden = st.pages !== 'range';
    custom.hidden = st.marginKind !== 'custom';
    for (const r of Object.values(rows)) r.hidden = pdf;
    orient.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === st.orient));
    view.classList.toggle('gray', !st.color && !pdf);
    const go = side.closest('.modal')?.querySelector('.modal-foot .btn:last-child');
    if (go) {
      go.replaceChildren(icon(pdf ? 'FileDown' : 'Printer'), pdf ? 'Salvar PDF' : 'Imprimir');
      go.disabled = !job;
    }
    if (job && !stage.classList.contains('busy')) {
      const n = job.list.length;
      const sheets = Math.ceil(n / (st.duplex.endsWith('Edge') ? 2 : 1)) * st.copies;
      status.textContent = pdf ? `${n} ${n === 1 ? 'página' : 'páginas'}` : `${n} ${n === 1 ? 'página' : 'páginas'} · ${sheets} ${sheets === 1 ? 'folha' : 'folhas'} de papel`;
    }
  };

  const done = modal({
    title: 'Imprimir',
    icon: 'Printer',
    body: h('div.prn', {}, stage, side),
    actions: [{ label: 'Usar a janela do sistema…', value: 'system', cls: 'ghost prn-system' }, { label: 'Cancelar', value: 'cancel' }, { label: 'Imprimir', value: 'go', primary: true }],
  });
  side.closest('.modal').classList.add('prn-modal');
  status.textContent = 'Montando a prévia…';
  refresh();
  update();
  const answer = await done;
  try {
    if (answer !== 'go' && answer !== 'system') return 'cancelled';
    // a change typed a moment ago still counts
    updateSoon.flush();
    reselectSoon.flush();
    await working;
    if (!job) return 'cancelled';
    setSetting({ print: { printer: st.printer, color: st.color, duplex: st.duplex, background: st.background } });
    if (answer === 'go' && st.printer === 'pdf') return await savePdf(job, fileName || title);
    toast(answer === 'go' ? 'Enviando para a impressora…' : 'Abrindo a janela do sistema…', 'info', 2000);
    const { list, total, geo } = job;
    let { html } = job;
    if (list.length < total) {
      // printing without the system window ignores page ranges, so only the chosen
      // pages are sent, as pictures of the whole sheet
      const pics = [];
      for (const n of list) pics.push(await pageImage(job.pdf, n, list.length > 60 ? 200 : 300));
      html = picturesHtml(pics, { ...geo, margins: [0, 0, 0, 0], scale: 100 }, title);
    }
    const r = await window.shelf.exporter.print(html, {
      silent: answer === 'go',
      deviceName: st.printer === 'pdf' ? '' : st.printer,
      copies: st.copies,
      color: st.color,
      duplexMode: st.duplex || undefined,
      landscape: geo.orient === 'landscape',
      pageSize: systemPaper(geo, papers[st.size].print),
      background: st.background,
    });
    if (r === 'printed') toast('Enviado para a impressora');
    else if (r !== 'cancelled') toast('Não foi possível imprimir: ' + String(r).replace(/^failed: /, ''), 'err', 6000);
    return r;
  } finally {
    closed = true;
    seen?.disconnect();
  }
}

async function savePdf(job, name) {
  const stem = String(name || 'documento').replace(/[\\/:*?"<>|]+/g, '-');
  const out = await window.shelf.dialog.save({ defaultPath: stem + '.pdf', filters: [{ name: 'Documento PDF', extensions: ['pdf'] }] });
  if (!out) return 'cancelled';
  let { bytes } = job;
  if (job.list.length < job.total) {
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.create();
    const from = await PDFDocument.load(bytes);
    (await doc.copyPages(from, job.list.map((n) => n - 1))).forEach((p) => doc.addPage(p));
    bytes = await doc.save();
  }
  await window.shelf.file.writeBinary(out, bytes);
  toast(`PDF salvo: ${pathUtil.basename(out)}`);
  window.shelf.library.upsert(out);
  return 'saved';
}

/** The sheet closest to a size in PDF points: { size, orient }. */
export function nearestPaper(wpt, hpt) {
  const [a, b] = [wpt, hpt].map((v) => (v / 72) * 25.4).sort((x, y) => x - y);
  const hit = Object.entries({ ...PAPERS, ...MORE_PAPERS }).find(([, p]) => Math.abs(p.w - a) < 4 && Math.abs(p.h - b) < 4);
  return { size: hit?.[0] || 'a4', orient: wpt > hpt ? 'landscape' : 'portrait', docSize: { w: a, h: b } };
}
