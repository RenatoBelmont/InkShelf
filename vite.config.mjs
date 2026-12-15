import { defineConfig } from 'vite';
import { resolve, join } from 'path';
import fs from 'fs';

// pdf.js loads these at run time: the image decoders (JPEG 2000, JBIG2) as
// WebAssembly, the 14 standard fonts, character maps and color profiles.
// Scanned books (Internet Archive and the like) show blank pages without them.
const PDFJS = resolve(__dirname, 'node_modules/pdfjs-dist');
const PDFJS_DIRS = ['wasm', 'cmaps', 'standard_fonts', 'iccs'];
function pdfjsAssets() {
  return {
    name: 'pdfjs-assets',
    configureServer(server) {
      server.middlewares.use('/pdfjs', (req, res, next) => {
        const file = join(PDFJS, decodeURIComponent(req.url.split('?')[0]));
        if (!file.startsWith(PDFJS) || !PDFJS_DIRS.some((d) => file.startsWith(join(PDFJS, d))) || !fs.existsSync(file)) return next();
        res.end(fs.readFileSync(file));
      });
    },
    writeBundle(opts) {
      for (const d of PDFJS_DIRS) fs.cpSync(join(PDFJS, d), join(opts.dir, 'pdfjs', d), { recursive: true, filter: (src) => !/LICENSE|\.js$/.test(src) || fs.statSync(src).isDirectory() });
    },
  };
}

export default defineConfig({
  root: resolve(__dirname, 'src'),
  base: './',
  plugins: [pdfjsAssets()],
  build: { outDir: resolve(__dirname, 'dist'), emptyOutDir: true, target: 'chrome130', chunkSizeWarningLimit: 5000 },
  server: { port: 5199 },
});
