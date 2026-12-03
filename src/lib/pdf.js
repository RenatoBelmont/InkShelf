import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
export { pdfjsLib };

export async function openPdf(path) {
  const data = await window.shelf.file.read(path);
  return pdfjsLib.getDocument({ data, isEvalSupported: false, enableXfa: false }).promise;
}
