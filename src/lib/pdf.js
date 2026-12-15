import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
export { pdfjsLib };

// shipped next to the app by vite.config.mjs (decoders for scanned pages, fonts, character maps)
const asset = (dir) => new URL(`./pdfjs/${dir}/`, document.baseURI).href;
export const PDF_OPTIONS = {
  isEvalSupported: false,
  enableXfa: false,
  wasmUrl: asset('wasm'),
  cMapUrl: asset('cmaps'),
  cMapPacked: true,
  standardFontDataUrl: asset('standard_fonts'),
  iccUrl: asset('iccs'),
};

export async function openPdf(path) {
  const data = await window.shelf.file.read(path);
  return pdfjsLib.getDocument({ data, ...PDF_OPTIONS }).promise;
}
