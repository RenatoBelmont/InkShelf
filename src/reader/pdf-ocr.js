// "Reconhecer texto (OCR)": reads every page of a scanned PDF offline and writes a copy
// with an invisible text layer, so it can be searched, selected, copied and read aloud.
import { PDFDocument, StandardFonts, TextRenderingMode, beginText, endText, setFontAndSize, setTextRenderingMode, setTextMatrix, showText, pushGraphicsState, popGraphicsState } from 'pdf-lib';
import { h, icon, modal, toast } from '../ui/ui.js';
import { openPdf } from '../lib/pdf.js';
import { ocrPage, hasText } from '../lib/ocr.js';

/** Counts pages without their own text (sampling up to 6 pages). */
export async function scannedRatio(pdf, alive = () => true) {
  const n = pdf.numPages;
  const pick = [...new Set([1, 2, Math.ceil(n / 2), n - 1, n, 3].filter((p) => p >= 1 && p <= n))].slice(0, 6);
  let empty = 0;
  for (const p of pick) {
    if (!alive()) return 0;
    try {
      const tc = await (await pdf.getPage(p)).getTextContent();
      if (!hasText(tc.items.map((t) => t.str).join(''))) empty++;
    } catch { empty++; }
  }
  return empty / pick.length;
}

/**
 * Runs OCR on a PDF and saves "<name> (pesquisável).pdf". Returns the new path, or null.
 * @param {string} path
 * @param {{item?: object, pdf?: object}} opts  pdf: an already-open pdf.js document to reuse
 */
export async function ocrPdf(path, { item, pdf: openDoc } = {}) {
  let cancelled = false;
  const bar = h('i');
  const label = h('div.ocr-label', {}, 'Preparando o reconhecimento…');
  const body = h('div.ocr-run', {},
    h('p.muted', {}, 'O texto é reconhecido aqui no computador, sem internet. Páginas que já têm texto são mantidas como estão.'),
    h('div.ocr-prog', {}, bar), label);
  const dlg = modal({ title: 'Reconhecer texto (OCR)', icon: 'ScanText', body, actions: [{ label: 'Cancelar', value: 'cancel' }] });
  dlg.then(() => { cancelled = true; });
  const closeDlg = () => body.closest('.modal-back')?.remove();

  const pdf = openDoc || await openPdf(path);
  const pages = [];
  const texts = [];
  let recognised = 0;
  try {
    const n = pdf.numPages;
    const t0 = performance.now();
    for (let p = 1; p <= n; p++) {
      if (cancelled) return null;
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      const own = tc.items.map((t) => (t.str || '') + (t.hasEOL ? '\n' : ' ')).join('');
      if (hasText(own)) {
        pages.push(null);
        texts.push(own);
      } else {
        const r = await ocrPage(page);
        pages.push({ vp: page.getViewport({ scale: 1 }), words: r.words });
        texts.push(r.text);
        recognised++;
      }
      const left = ((performance.now() - t0) / p) * (n - p) / 1000;
      bar.style.width = `${(p / n) * 100}%`;
      label.textContent = `Página ${p} de ${n}` + (p < n && left > 5 ? ` · faltam ~${left > 90 ? Math.round(left / 60) + ' min' : Math.round(left) + ' s'}` : '');
    }
    if (cancelled) return null;
    if (item?.id) window.shelf.search.storePdf(item.id, texts).catch(() => {});
    if (!recognised) {
      closeDlg();
      toast('Este PDF já tem texto em todas as páginas: não há o que reconhecer.');
      return null;
    }
    label.textContent = 'Montando o PDF pesquisável…';
    const bytes = await buildSearchable(await window.shelf.file.read(path), pages);
    closeDlg();
    const base = path.replace(/^.*[\\/]/, '').replace(/\.pdf$/i, '');
    const out = await window.shelf.dialog.save({ defaultPath: path.replace(/[^\\/]*$/, '') + `${base} (pesquisável).pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (!out) return null;
    await window.shelf.file.writeBinary(out, bytes);
    const copy = await window.shelf.library.upsert(out, item?.source === 'opened' ? 'opened' : 'manual');
    const kind = item?.kindManual || item?.kindAuto;
    if (copy?.id && kind) await window.shelf.library.update(copy.id, { kindManual: kind });
    toast(`Texto reconhecido em ${recognised} ${recognised === 1 ? 'página' : 'páginas'}`);
    return out;
  } catch (e) {
    console.error(e);
    closeDlg();
    toast('Não consegui reconhecer o texto: ' + (e.message || e), 'err', 6000);
    return null;
  } finally {
    if (!openDoc) pdf.loadingTask?.destroy?.() ?? pdf.destroy?.();
  }
}

/** Adds the recognised words as invisible text over the original pages. */
export async function buildSearchable(bytes, pages) {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const charset = new Set(font.getCharacterSet());
  const clean = (s) => [...s.normalize('NFC')].map((c) => (charset.has(c.codePointAt(0)) ? c : (c.normalize('NFD')[0] && charset.has(c.normalize('NFD').codePointAt(0)) ? c.normalize('NFD')[0] : '?'))).join('');
  const libPages = doc.getPages();
  pages.forEach((pg, i) => {
    if (!pg || !libPages[i] || !pg.words.length) return;
    const page = libPages[i];
    const key = page.node.newFontDictionary(font.name, font.ref);
    const ops = [pushGraphicsState(), beginText(), setTextRenderingMode(TextRenderingMode.Invisible)];
    for (const w of pg.words) {
      const text = clean(w.text);
      if (!text.trim()) continue;
      const lineH = Math.max(2, (w.ly1 - w.ly0) || (w.y1 - w.y0));
      const size = lineH * 0.82;
      const baseY = w.ly1 - lineH * 0.2;
      const [ax, ay] = pg.vp.convertToPdfPoint(w.x0, baseY);
      const [bx, by] = pg.vp.convertToPdfPoint(w.x1, baseY);
      const len = Math.hypot(bx - ax, by - ay);
      const natural = font.widthOfTextAtSize(text, size);
      if (!len || !natural) continue;
      const hs = len / natural;
      const cos = (bx - ax) / len;
      const sin = (by - ay) / len;
      ops.push(setFontAndSize(key, size), setTextMatrix(cos * hs, sin * hs, -sin, cos, ax, ay), showText(font.encodeText(text)));
    }
    ops.push(endText(), popGraphicsState());
    page.pushOperators(...ops);
  });
  return doc.save();
}
