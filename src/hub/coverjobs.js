import { hasText } from '../lib/ocr-util.js';
import { openPdf } from '../lib/pdf.js';
import ePub from 'epubjs';
import { KIND_VERSION } from '../lib/kinds.js';

const queue = [];
const queued = new Set();
let running = false;

const BAD_TITLE = /^(untitled|sem t[ií]tulo|microsoft word|document|\s*$|\d+$|.*\.(docx?|pdf|indd|tex|dvi)$)/i;

function avgColor(canvas) {
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  const data = ctx.getImageData(0, 0, w, h).data;
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < data.length; i += 4 * 37) {
    r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
  }
  const hex = (v) => Math.round(v / n).toString(16).padStart(2, '0');
  return '#' + hex(r) + hex(g) + hex(b);
}

// 2: scanned pages (JPEG 2000 / JBIG2) are decoded; before that their covers came out blank
const COVER_VERSION = 2;
const blankCover = (it) => it.type === 'pdf' && it.metaDone && !it.customCover && (it.coverVer || 1) < COVER_VERSION && /^#f[a-f0-9]f[a-f0-9]f[a-f0-9]$/i.test(it.coverColor || '');

async function pdfJob(it) {
  const pdf = await openPdf(it.path);
  try {
    const page = await pdf.getPage(1);
    const vp1 = page.getViewport({ scale: 1 });
    const scale = 420 / vp1.width;
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, canvas, viewport: vp }).promise;
    const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    const cover = await window.shelf.library.saveCover(it.id, dataUrl);
    let title = null, author = null;
    try {
      const meta = await pdf.getMetadata();
      const t = meta?.info?.Title?.trim();
      if (t && t.length > 2 && !BAD_TITLE.test(t)) title = t;
      const a = meta?.info?.Author?.trim();
      if (a && a.length > 1 && a.length < 80) author = a;
    } catch { /* no metadata */ }
    await window.shelf.library.update(it.id, {
      cover, coverColor: avgColor(canvas), coverVer: COVER_VERSION, pages: pdf.numPages, metaDone: true,
      ...(title && !it.title ? { title } : {}), ...(author && !it.author ? { author } : {}),
    });
    await classifyOpenPdf(it, pdf);
  } finally {
    (pdf.loadingTask?.destroy?.() ?? pdf.destroy?.());
  }
}

/** Text of the first pages (and the last one, where bills keep totals) for the book/document/bill guess. */
async function classifyOpenPdf(it, pdf) {
  const n = pdf.numPages;
  const want = [...new Set([1, 2, 3, n].filter((p) => p >= 1 && p <= n))];
  let text = '';
  for (const p of want) {
    try {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      let line = '';
      for (const t of tc.items) line += t.str + (t.hasEOL ? '\n' : ' ');
      text += line + '\n';
    } catch { /* unreadable page */ }
  }
  let ocr = false;
  if (!hasText(text)) {
    // Scanned: read the first (and, for short files, the last) page with OCR so bills and documents are still recognised.
    const { ocrPage } = await import('../lib/ocr.js');
    for (const p of [...new Set([1, n <= 4 ? n : 1])]) {
      try {
        text += (await ocrPage(await pdf.getPage(p), 200)).text + '\n';
        ocr = true;
      } catch (e) { console.warn('ocr', it.path, e); break; }
    }
  }
  let outline = 0;
  try { outline = (await pdf.getOutline())?.length || 0; } catch { /* none */ }
  await window.shelf.library.classifyPdf(it.id, { text: text.slice(0, 60000), pages: n, outline, size: it.size, scanned: ocr });
}

async function classifyJob(it) {
  const pdf = await openPdf(it.path);
  try {
    await classifyOpenPdf(it, pdf);
  } finally {
    (pdf.loadingTask?.destroy?.() ?? pdf.destroy?.());
  }
}

async function epubJob(it) {
  const data = await window.shelf.file.read(it.path);
  const book = ePub(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
  try {
    const meta = await book.loaded.metadata;
    let cover = null, coverColor = null;
    const url = await book.coverUrl();
    if (url) {
      const img = new Image();
      img.src = url;
      await img.decode();
      const scale = 420 / img.naturalWidth;
      const canvas = document.createElement('canvas');
      canvas.width = 420;
      canvas.height = Math.round(img.naturalHeight * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      cover = await window.shelf.library.saveCover(it.id, canvas.toDataURL('image/jpeg', 0.88));
      coverColor = avgColor(canvas);
    }
    await window.shelf.library.update(it.id, {
      cover, coverColor, metaDone: true,
      ...(meta.title && !it.title ? { title: meta.title } : {}),
      ...(meta.creator && !it.author ? { author: meta.creator } : {}),
    });
  } finally {
    book.destroy();
  }
}

async function comicJob(it) {
  const info = await window.shelf.comic.info(it.path);
  let cover = null, coverColor = null;
  const page = info.count ? await window.shelf.comic.page(it.path, 0) : null;
  if (page) {
    const url = URL.createObjectURL(new Blob([page.data], { type: page.mime }));
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      // a two-page cover: keep the front (right) half
      const wide = img.naturalWidth > img.naturalHeight * 1.1;
      const sx = wide ? img.naturalWidth / 2 : 0;
      const sw = wide ? img.naturalWidth / 2 : img.naturalWidth;
      const canvas = document.createElement('canvas');
      canvas.width = 420;
      canvas.height = Math.round(img.naturalHeight * (420 / sw));
      canvas.getContext('2d').drawImage(img, sx, 0, sw, img.naturalHeight, 0, 0, canvas.width, canvas.height);
      cover = await window.shelf.library.saveCover(it.id, canvas.toDataURL('image/jpeg', 0.88));
      coverColor = avgColor(canvas);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const m = info.meta || {};
  await window.shelf.library.update(it.id, {
    cover, coverColor, metaDone: true, pages: info.count,
    ...(m.title && !it.title ? { title: m.title } : {}),
    ...(m.author && !it.author ? { author: m.author } : {}),
    ...(m.manga && it.manga == null ? { manga: true } : {}),
  });
}

async function run() {
  if (running) return;
  running = true;
  while (queue.length) {
    const it = queue.shift();
    try {
      if (it.job === 'classify') await classifyJob(it);
      else if (it.type === 'pdf') await pdfJob(it);
      else if (it.type === 'epub') await epubJob(it);
      else if (it.type === 'comic') await comicJob(it);
    } catch (e) {
      console.warn('cover job failed', it.path, e);
      await window.shelf.library.update(it.id, it.job === 'classify' ? { kindAuto: 'doc', kindVer: KIND_VERSION } : { metaDone: true, coverVer: COVER_VERSION }).catch(() => {});
    }
    queued.delete(it.id);
    await new Promise((r) => setTimeout(r, 30));
  }
  running = false;
}

export function enqueueCovers(items) {
  for (const it of items) {
    if ((((it.type === 'pdf' || it.type === 'epub' || it.type === 'comic') && !it.metaDone) || blankCover(it)) && !queued.has(it.id)) {
      queued.add(it.id);
      queue.push(it);
    } else if (it.type === 'pdf' && it.metaDone && it.kindVer !== KIND_VERSION && !queued.has(it.id)) {
      queued.add(it.id);
      queue.push({ ...it, job: 'classify' });
    }
  }
  run();
}
