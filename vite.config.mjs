import { defineConfig } from 'vite';
import { resolve } from 'path';
export default defineConfig({
  root: resolve(__dirname, 'src'),
  base: './',
  build: { outDir: resolve(__dirname, 'dist'), emptyOutDir: true, target: 'chrome130', chunkSizeWarningLimit: 5000 },
  server: { port: 5199 },
});
