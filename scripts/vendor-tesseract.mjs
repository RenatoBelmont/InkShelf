// Copies the offline OCR engine (tesseract.js worker + SIMD/LSTM core) into src/public/tesseract.
// The Portuguese model (por.traineddata.gz, tessdata 4.0.0_best_int) is committed next to them.
// Run after updating tesseract.js:  node scripts/vendor-tesseract.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'src/public/tesseract');
fs.mkdirSync(out, { recursive: true });
fs.copyFileSync(path.join(root, 'node_modules/tesseract.js/dist/worker.min.js'), path.join(out, 'worker.min.js'));
fs.copyFileSync(path.join(root, 'node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js'), path.join(out, 'tesseract-core-simd-lstm.wasm.js'));
console.log('ok');
