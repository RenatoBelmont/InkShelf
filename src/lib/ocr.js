// Offline OCR (tesseract.js + Portuguese model shipped in /tesseract).
import { createWorker } from 'tesseract.js';
import { hasText } from './ocr-util.js';

export { hasText };

let workerP = null;
let idle = null;

function base() {
  return new URL('tesseract/', location.href).href;
}

async function worker() {
  clearTimeout(idle);
  if (!workerP) {
    workerP = createWorker('por', 1, {
      workerPath: base() + 'worker.min.js',
      corePath: base() + 'tesseract-core-simd-lstm.wasm.js',
      langPath: base().replace(/\/$/, ''),
      workerBlobURL: false,
      cacheMethod: 'none',
      gzip: true,
    }).catch((e) => {
      workerP = null;
      throw e;
    });
  }
  return workerP;
}

function release() {
  clearTimeout(idle);
  idle = setTimeout(async () => {
    const w = await workerP?.catch(() => null);
    workerP = null;
    w?.terminate?.();
  }, 60_000);
}


/** Renders a pdf.js page to a canvas at roughly 300 dpi (capped). */
export async function pageCanvas(page, dpi = 300) {
  const vp1 = page.getViewport({ scale: 1 });
  const scale = Math.min(dpi / 72, 4200 / Math.max(vp1.width, vp1.height));
  const vp = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(vp.width);
  canvas.height = Math.round(vp.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  return { canvas, scale };
}

/**
 * Recognises a canvas. Returns the text and the words with their boxes, in canvas pixels.
 */
export async function ocrCanvas(canvas) {
  const w = await worker();
  try {
    const { data } = await w.recognize(canvas, {}, { text: true, blocks: true });
    const words = [];
    for (const b of data.blocks || []) {
      for (const p of b.paragraphs || []) {
        for (const l of p.lines || []) {
          for (const wd of l.words || []) {
            if (wd.text?.trim() && wd.confidence > 20) words.push({ text: wd.text, bbox: wd.bbox, line: l.bbox });
          }
        }
      }
    }
    return { text: data.text || '', words, confidence: data.confidence };
  } finally {
    release();
  }
}

/** OCR of one pdf.js page; boxes converted to PDF points (origin top-left of the viewport at scale 1). */
export async function ocrPage(page, dpi = 300) {
  const { canvas, scale } = await pageCanvas(page, dpi);
  const r = await ocrCanvas(canvas);
  canvas.width = canvas.height = 0;
  const k = 1 / scale;
  r.words = r.words.map((w) => ({
    text: w.text,
    x0: w.bbox.x0 * k, y0: w.bbox.y0 * k, x1: w.bbox.x1 * k, y1: w.bbox.y1 * k,
    ly0: w.line.y0 * k, ly1: w.line.y1 * k,
  }));
  return r;
}

/** Text of a pdf.js page: its own text layer, or OCR when it has none. */
export async function pageTextOrOcr(page, dpi = 200) {
  const tc = await page.getTextContent();
  const own = tc.items.map((t) => (t.str || '') + (t.hasEOL ? '\n' : ' ')).join('');
  if (hasText(own)) return { text: own, ocr: false };
  const r = await ocrPage(page, dpi);
  return { text: r.text, ocr: true };
}
