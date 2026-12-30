import { Node } from '@tiptap/core';
import { h, icon, modal } from '../ui/ui.js';

/**
 * Page layout: paper size and orientation, margins, text columns, header,
 * footer and page numbers. With a layout set, the editor shows the real
 * sheets (the text is broken into pages and columns the way it prints), and
 * PDF, print and Word use the same layout.
 */

export const PAPERS = {
  a4: { label: 'A4 (21 × 29,7 cm)', w: 210, h: 297, print: 'A4' },
  a5: { label: 'A5 (14,8 × 21 cm)', w: 148, h: 210, print: 'A5' },
  letter: { label: 'Carta (21,6 × 27,9 cm)', w: 215.9, h: 279.4, print: 'Letter' },
  legal: { label: 'Ofício (21,6 × 35,6 cm)', w: 215.9, h: 355.6, print: 'Legal' },
};
const MARGIN_PRESETS = {
  normal: { label: 'Normal (2,5 cm)', v: [25, 25, 25, 25] },
  narrow: { label: 'Estreita (1,27 cm)', v: [12.7, 12.7, 12.7, 12.7] },
  moderate: { label: 'Moderada (2,5 × 1,9 cm)', v: [25, 19, 25, 19] },
  wide: { label: 'Larga (2,5 × 5 cm)', v: [25, 50, 25, 50] },
};
const NUM_POS = {
  none: 'Sem número',
  'footer-center': 'Rodapé, no centro',
  'footer-right': 'Rodapé, à direita',
  'footer-left': 'Rodapé, à esquerda',
  'header-right': 'Cabeçalho, à direita',
  'header-center': 'Cabeçalho, no centro',
};

export const MM = 96 / 25.4; // CSS px per millimetre
export const SHEET_GAP = 28; // px between sheets in the editor

export function defaultPage() {
  return { size: 'a4', orient: 'portrait', margins: [25, 25, 25, 25], cols: 1, colGap: 10, header: { text: '', align: 'center' }, footer: { text: '', align: 'center' }, num: 'none', numFormat: 'n', first: true };
}

/** Page geometry in mm and px. */
export function metrics(p) {
  const paper = p.paper || PAPERS[p.size] || PAPERS.a4;
  const land = p.orient === 'landscape';
  const wmm = land ? paper.h : paper.w;
  const hmm = land ? paper.w : paper.h;
  const [mt, mr, mb, ml] = p.margins || [25, 25, 25, 25];
  return {
    wmm, hmm, mt, mr, mb, ml,
    w: wmm * MM, h: hmm * MM,
    pt: mt * MM, pr: mr * MM, pb: mb * MM, pl: ml * MM,
    contentH: (hmm - mt - mb) * MM,
    contentW: (wmm - ml - mr) * MM,
    cols: Math.max(1, Math.min(4, p.cols || 1)),
    gap: (p.colGap ?? 10) * MM,
    print: paper.print,
    landscape: land,
  };
}

/** One slot's text for page i of n (editor preview). */
function slotText(parts, i, total) {
  const list = Array.isArray(parts) ? parts : [parts];
  return list.map((x) => (x.text != null ? x.text : x.num === 'n-of' ? `Página ${i} de ${total}` : String(i))).join('   ·   ');
}
function slotList(p) {
  const out = {};
  const add = (key, item) => (out[key] ||= []).push(item);
  if (p.header?.text?.trim()) add('header-' + (p.header.align || 'center'), { text: p.header.text.trim() });
  if (p.footer?.text?.trim()) add('footer-' + (p.footer.align || 'center'), { text: p.footer.text.trim() });
  if (p.num && p.num !== 'none') add(p.num, { num: p.numFormat || 'n' });
  return out;
}

const cssString = (s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\A ') + '"';

/** @page rules (size, margins, header/footer boxes) and body layout for PDF and print. */
export function pageCss(p, font) {
  const m = metrics(p);
  const boxes = Object.entries(slotList(p))
    .map(([key, list]) => {
      const [band, align] = key.split('-');
      const at = `@${band === 'header' ? 'top' : 'bottom'}-${align === 'left' ? 'left' : align === 'right' ? 'right' : 'center'}`;
      const content = list.map((x) => (x.text != null ? cssString(x.text) : x.num === 'n-of' ? '"Página " counter(page) " de " counter(pages)' : 'counter(page)')).join(' "   ·   " ');
      return `${at} { content: ${content}; font-family: ${font}; font-size: 9pt; color: #6b6b6b; white-space: pre; vertical-align: ${band === 'header' ? 'bottom' : 'top'}; padding-${band === 'header' ? 'bottom' : 'top'}: 4mm }`;
    })
    .join('\n');
  const first = p.first === false ? '@page :first { @top-left { content: none } @top-center { content: none } @top-right { content: none } @bottom-left { content: none } @bottom-center { content: none } @bottom-right { content: none } }' : '';
  return `@page { size: ${m.wmm}mm ${m.hmm}mm; margin: ${m.mt}mm ${m.mr}mm ${m.mb}mm ${m.ml}mm; ${boxes} }
    ${first}
    /* free shapes may reach into the margins; clipping (not hiding) keeps them from making Chromium shrink the whole page */
    .doc { max-width: none !important; padding: 0 !important; overflow: clip; overflow-clip-margin: ${Math.max(m.ml, m.mr, m.mt, m.mb)}mm }
    .doc-sec { ${m.cols > 1 ? `column-count: ${m.cols}; column-gap: ${p.colGap ?? 10}mm; column-fill: auto;` : ''} }
    .doc-sec + .doc-sec { break-before: page }
    .doc-sec > :first-child { margin-top: 0 }
    .pg-break { height: 0; margin: 0; border: 0 }
    .col-break { break-after: column; height: 0; margin: 0; border: 0 }`;
}

/** Word options for the same layout (sizes in twips: 1 mm = 56.69 tw). */
export function docxOptions(p, esc) {
  const m = metrics(p);
  const tw = (mm) => Math.round(mm * 56.6929);
  const list = slotList(p);
  const band = (name) => {
    const parts = ['left', 'center', 'right'].map((al) => [al, list[`${name}-${al}`]]).filter(([, l]) => l);
    if (!parts.length) return null;
    return parts
      .map(([al, l]) => `<p style="text-align:${al};font-size:9pt;color:#6b6b6b">${l.map((x) => (x.text != null ? esc(x.text) : x.num === 'n-of' ? 'Página <span data-field="page">1</span> de <span data-field="numpages">1</span>' : '<span data-field="page">1</span>')).join('   ·   ')}</p>`)
      .join('');
  };
  const header = band('header');
  const footer = band('footer');
  return {
    orientation: m.landscape ? 'landscape' : 'portrait',
    // the converter swaps width and height itself for landscape
    pageSize: { width: tw(Math.min(m.wmm, m.hmm)), height: tw(Math.max(m.wmm, m.hmm)) },
    margins: { top: tw(m.mt), right: tw(m.mr), bottom: tw(m.mb), left: tw(m.ml), header: tw(Math.min(12.5, m.mt / 2)), footer: tw(Math.min(12.5, m.mb / 2)), gutter: 0 },
    header: !!header,
    footer: !!footer,
    headerHTML: header,
    footerHTML: footer,
    skipFirstHeaderFooter: p.first === false,
    columns: m.cols > 1 ? { num: m.cols, space: tw(p.colGap ?? 10) } : null,
    browserLayout: true,
  };
}

/**
 * Prepares the HTML for PDF and print: splits it at page breaks into column
 * sections, and converts free images' positions (which in the editor include
 * the page margins and the gaps between sheets) to the printed flow.
 * Without a page layout (p null) the editor is one long sheet: secTops has where
 * each section starts in it, and free images move to the section they are in.
 */
export function htmlForPrint(html, p, secTops = null) {
  const m = p && metrics(p);
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  // printers ignore a page break inside columns: each break starts a new section instead
  const secs = [doc.createElement('section')];
  for (const n of [...doc.body.childNodes]) {
    if (n.nodeType === 1 && n.classList.contains('pg-break')) secs.push(doc.createElement('section'));
    else secs.at(-1).append(n);
  }
  secs.forEach((sec) => {
    sec.classList.add('doc-sec');
    if (!m && secTops) sec.style.position = 'relative';
  });
  doc.body.replaceChildren(...secs.filter((sec, i) => sec.childNodes.length || i === 0));
  doc.querySelectorAll('[data-layout="free"]').forEach((img) => {
    const x = parseFloat(img.getAttribute('data-x')) || 0;
    const y = parseFloat(img.getAttribute('data-y')) || 0;
    if (!m) {
      if (!secTops) return;
      const k = Math.max(0, secTops.findLastIndex((t) => t <= y + 1));
      if (!secs[k]) return;
      secs[k].append(img);
      img.style.top = Math.round(y - secTops[k]) + 'px';
      return;
    }
    const row = m.contentH + m.pb + SHEET_GAP + m.pt;
    const k = Math.max(0, Math.floor((y - m.pt + m.pb + SHEET_GAP / 2) / row));
    const px = x - m.pl;
    const py = y - m.pt - k * (m.pb + SHEET_GAP + m.pt);
    img.style.left = Math.round(px) + 'px';
    img.style.top = Math.round(py) + 'px';
  });
  return doc.body.innerHTML;
}

// ------------------------------------------------------------------ editor view
/**
 * Lays the paper out as sheets: the ProseMirror box becomes a multi-column
 * container whose rows are pages (column-height + column-wrap), and a layer
 * behind it draws one sheet per row with its header, footer and number.
 */
export class PageView {
  constructor(ed) {
    this.ed = ed;
    this.layer = h('div.pg-sheets', { 'aria-hidden': 'true' });
    this.ro = new ResizeObserver(() => this.refreshSoon());
  }
  get pm() {
    return this.ed.editor.view.dom;
  }
  apply(p) {
    const paper = this.ed.paper;
    this.p = p;
    if (!p) {
      paper.classList.remove('paged');
      paper.style.minHeight = '';
      this.ed.editor.view.dom.querySelectorAll('.pg-fill').forEach((f) => f.remove());
      this.layer.remove();
      this.ro.disconnect();
      ['--pg-w', '--pg-h', '--pg-pt', '--pg-pr', '--pg-pb', '--pg-pl', '--pg-ch', '--pg-cols', '--pg-cgap', '--pg-rgap'].forEach((k) => paper.style.removeProperty(k));
      return;
    }
    const m = metrics(p);
    paper.classList.add('paged');
    const set = (k, v) => paper.style.setProperty(k, v);
    set('--pg-w', m.w + 'px');
    set('--pg-h', m.h + 'px');
    set('--pg-pt', m.pt + 'px');
    set('--pg-pr', m.pr + 'px');
    set('--pg-pb', m.pb + 'px');
    set('--pg-pl', m.pl + 'px');
    set('--pg-ch', m.contentH + 'px');
    set('--pg-cols', m.cols);
    set('--pg-cgap', m.gap + 'px');
    set('--pg-rgap', m.pb + SHEET_GAP + m.pt + 'px');
    if (!this.layer.isConnected) paper.prepend(this.layer);
    this.ro.observe(this.pm);
    this.count = 0;
    this.refresh();
  }
  refreshSoon() {
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => this.refresh());
  }
  /** Number of sheets the text currently fills: each multicol row is one page. */
  pages() {
    const m = metrics(this.p);
    const inner = this.pm.offsetHeight - m.pt - m.pb;
    const rgap = m.pb + SHEET_GAP + m.pt;
    return Math.max(1, Math.ceil((inner + rgap) / (m.contentH + rgap) - 0.02));
  }
  /**
   * In the editor a page break only reaches the next column (browsers ignore
   * page breaks outside print), so with several columns each break gets
   * fillers that skip the rest of the row: the text resumes on the next sheet.
   */
  fitBreaks() {
    const m = metrics(this.p);
    const colW = (m.contentW - (m.cols - 1) * m.gap) / m.cols;
    const left = this.pm.getBoundingClientRect().left + m.pl;
    for (const br of this.pm.querySelectorAll(':scope > .pg-break')) {
      const idx = m.cols > 1 ? Math.max(0, Math.min(m.cols - 1, Math.round((br.getBoundingClientRect().left - left) / (colW + m.gap)))) : 0;
      const need = m.cols - 1 - idx;
      const fills = br.querySelectorAll('.pg-fill');
      if (fills.length === need) continue;
      fills.forEach((f) => f.remove());
      for (let i = 0; i < need; i++) br.append(Object.assign(document.createElement('i'), { className: 'pg-fill' }));
    }
  }
  refresh() {
    if (!this.p) return;
    this.fitBreaks();
    const m = metrics(this.p);
    const total = this.pages();
    const list = slotList(this.p);
    if (total === this.count && this.sig === JSON.stringify(this.p)) return;
    this.count = total;
    this.sig = JSON.stringify(this.p);
    const sheets = [];
    for (let i = 1; i <= total; i++) {
      const bands = this.p.first === false && i === 1 ? [] : Object.entries(list);
      sheets.push(
        h(
          'div.pg-sheet',
          { style: { top: (i - 1) * (m.h + SHEET_GAP) + 'px', height: m.h + 'px' } },
          bands.map(([key, l]) => {
            const [band, align] = key.split('-');
            return h('div.pg-band', { class: `${band} ${align}`, style: band === 'header' ? { top: 0, height: m.pt + 'px', left: m.pl + 'px', right: m.pr + 'px' } : { bottom: 0, height: m.pb + 'px', left: m.pl + 'px', right: m.pr + 'px' }, title: 'Clique duas vezes para editar o cabeçalho e o rodapé', ondblclick: () => this.ed.pageDialog() }, slotText(l, i, total));
          }),
        ),
      );
    }
    this.layer.replaceChildren(...sheets);
    this.ed.refreshNotesSoon?.();
    this.ed.paper.style.minHeight = total * m.h + (total - 1) * SHEET_GAP + 'px';
  }
  destroy() {
    this.ro.disconnect();
    cancelAnimationFrame(this.raf);
  }
}

// ------------------------------------------------------------------ breaks
const breakNode = (name, cls, label) =>
  Node.create({
    name,
    group: 'block',
    atom: true,
    selectable: true,
    parseHTML: () => [{ tag: `div.${cls}` }, ...(name === 'pageBreak' ? [{ tag: 'div[style*="page-break-after: always"]' }] : [])],
    renderHTML: () => ['div', { class: cls, 'data-label': label, ...(name === 'pageBreak' ? { style: 'page-break-after: always' } : {}) }],
    // PageView adds column fillers inside the editor's page break (see fitBreaks)
    addNodeView: () => () => {
      const dom = document.createElement('div');
      dom.className = cls;
      dom.dataset.label = label;
      dom.contentEditable = 'false';
      return { dom, ignoreMutation: () => true };
    },
  });
export const PageBreak = breakNode('pageBreak', 'pg-break', 'Quebra de página');
export const ColumnBreak = breakNode('columnBreak', 'col-break', 'Quebra de coluna');

// ------------------------------------------------------------------ dialog
/** Page setup dialog; resolves with the new layout, `null` (remove) or undefined (cancel). */
export async function pageSetupDialog(current, { scopeNote, focus } = {}) {
  const p = JSON.parse(JSON.stringify(current || defaultPage()));
  const seg = (options, value, onPick) => {
    const box = h('div.seg.pg-seg');
    for (const [v, label, ico] of options) {
      const b = h('button', { type: 'button', class: v === value ? 'on' : '', onclick: () => (box.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)), onPick(v), draw()) }, ico ? icon(ico) : null, h('span', {}, label));
      box.append(b);
    }
    return box;
  };
  const select = (options, value, onPick) => {
    const s = h('select.select', {}, Object.entries(options).map(([k, l]) => h('option', { value: k, selected: k === value }, typeof l === 'string' ? l : l.label)));
    s.addEventListener('change', () => (onPick(s.value), draw()));
    return s;
  };
  const marginPreset = Object.entries(MARGIN_PRESETS).find(([, v]) => v.v.join() === p.margins.join())?.[0] || 'custom';
  const mInputs = ['Superior', 'Direita', 'Inferior', 'Esquerda'].map((l, i) => {
    const inp = h('input.input', { type: 'number', min: 0, max: 8, step: 0.1, value: String(+(p.margins[i] / 10).toFixed(2)) });
    inp.addEventListener('input', () => ((p.margins[i] = Math.max(0, Math.min(80, (parseFloat(inp.value.replace(',', '.')) || 0) * 10))), (mSel.value = 'custom'), draw()));
    return h('div.field', {}, h('label', {}, l + ' (cm)'), inp);
  });
  const mSel = select({ ...Object.fromEntries(Object.entries(MARGIN_PRESETS).map(([k, v]) => [k, v.label])), custom: 'Personalizada' }, marginPreset, (v) => {
    if (MARGIN_PRESETS[v]) {
      p.margins = [...MARGIN_PRESETS[v].v];
      mInputs.forEach((f, i) => (f.querySelector('input').value = String(+(p.margins[i] / 10).toFixed(2))));
    }
  });
  const colGap = h('input.input', { type: 'number', min: 0, max: 50, step: 0.5, value: +((p.colGap ?? 10) / 10).toFixed(2) });
  colGap.addEventListener('input', () => ((p.colGap = Math.max(0, (parseFloat(colGap.value.replace(',', '.')) || 0) * 10)), draw()));
  const band = (key, label) => {
    const t = h('input.input', { value: p[key].text || '', placeholder: key === 'header' ? 'Ex.: Relatório anual 2026' : 'Ex.: Empresa · Confidencial' });
    t.addEventListener('input', () => ((p[key].text = t.value), draw()));
    if (focus === key) setTimeout(() => t.focus(), 60);
    return h('div.field', {}, h('label', {}, label), h('div.pg-band-row', {}, t, seg([['left', '', 'TextAlignStart'], ['center', '', 'TextAlignCenter'], ['right', '', 'TextAlignEnd']], p[key].align || 'center', (v) => (p[key].align = v))));
  };
  const firstChk = h('label.check', {}, h('input', { type: 'checkbox', checked: p.first === false, onchange: (e) => ((p.first = !e.target.checked), draw()) }), 'Sem cabeçalho, rodapé e número na primeira página');

  // live miniature of the sheet
  const mini = h('div.pg-mini');
  const draw = () => {
    const m = metrics(p);
    const scale = 150 / Math.max(m.wmm, m.hmm);
    const W = m.wmm * scale;
    const H = m.hmm * scale;
    const list = slotList(p);
    const cols = Array.from({ length: m.cols }, () => h('div.pg-mini-col', {}, Array.from({ length: 9 }, (_, i) => h('i', { style: { width: 60 + ((i * 37) % 40) + '%' } }))));
    mini.replaceChildren(
      h(
        'div.pg-mini-sheet',
        { style: { width: W + 'px', height: H + 'px' } },
        h('div.pg-mini-text', { style: { top: m.mt * scale + 'px', bottom: m.mb * scale + 'px', left: m.ml * scale + 'px', right: m.mr * scale + 'px', gap: (p.colGap ?? 10) * scale + 'px' } }, cols),
        Object.entries(list).map(([key, l]) => {
          const [b, al] = key.split('-');
          return h('div.pg-mini-band', { class: `${b} ${al}`, style: b === 'header' ? { top: m.mt * scale * 0.3 + 'px', left: m.ml * scale + 'px', right: m.mr * scale + 'px' } : { bottom: m.mb * scale * 0.3 + 'px', left: m.ml * scale + 'px', right: m.mr * scale + 'px' } }, slotText(l, 1, 3));
        }),
      ),
      h('small', {}, `${PAPERS[p.size].label.split(' (')[0]} ${p.orient === 'landscape' ? 'paisagem' : 'retrato'} · ${String(+(m.wmm / 10).toFixed(1)).replace('.', ',')} × ${String(+(m.hmm / 10).toFixed(1)).replace('.', ',')} cm`),
    );
  };
  draw();

  const body = h(
    'div.pg-dialog',
    {},
    h(
      'div.pg-form',
      {},
      h('div.pg-row', {}, h('div.field', {}, h('label', {}, 'Tamanho do papel'), select(PAPERS, p.size, (v) => (p.size = v))), h('div.field', {}, h('label', {}, 'Orientação'), seg([['portrait', 'Retrato', 'RectangleVertical'], ['landscape', 'Paisagem', 'RectangleHorizontal']], p.orient, (v) => (p.orient = v)))),
      h('div.field', {}, h('label', {}, 'Margens'), mSel),
      h('div.pg-row.four', {}, mInputs),
      h('div.pg-row', {}, h('div.field', {}, h('label', {}, 'Colunas de texto'), seg([[1, '1'], [2, '2'], [3, '3']], p.cols || 1, (v) => (p.cols = v))), h('div.field', {}, h('label', {}, 'Espaço entre colunas (cm)'), colGap)),
      band('header', 'Cabeçalho'),
      band('footer', 'Rodapé'),
      h('div.pg-row', {}, h('div.field', {}, h('label', {}, 'Número de página'), select(NUM_POS, p.num || 'none', (v) => (p.num = v))), h('div.field', {}, h('label', {}, 'Formato'), select({ n: '1, 2, 3…', 'n-of': 'Página 1 de 3' }, p.numFormat || 'n', (v) => (p.numFormat = v)))),
      firstChk,
      scopeNote ? h('small.pg-note', {}, scopeNote) : null,
    ),
    mini,
  );
  const actions = [{ label: 'Cancelar', value: null }];
  if (current) actions.push({ label: 'Voltar à folha contínua', value: 'remove', cls: 'ghost' });
  actions.push({ label: 'Aplicar', value: 'ok', primary: true });
  const r = await modal({ title: 'Configurar página', icon: 'FileCog', body, wide: true, actions });
  if (r === 'ok') return p;
  if (r === 'remove') return null;
  return undefined;
}

