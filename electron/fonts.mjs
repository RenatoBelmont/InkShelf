import fs from 'node:fs';
import path from 'node:path';
import { net } from 'electron';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

let systemCache = null;
export async function systemFonts() {
  if (systemCache) return systemCache;
  try {
    const fontList = require('font-list');
    const fonts = await fontList.getFonts({ disableQuoting: true });
    systemCache = [...new Set(fonts.map((f) => f.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  } catch (e) {
    console.warn('font-list failed', e?.message);
    systemCache = [];
  }
  return systemCache;
}

export class GoogleFonts {
  constructor(dataDir) {
    this.dir = path.join(dataDir, 'gfonts');
    fs.mkdirSync(this.dir, { recursive: true });
    this.catalogFile = path.join(this.dir, 'catalog.json');
  }

  async catalog() {
    try {
      const st = fs.statSync(this.catalogFile);
      if (Date.now() - st.mtimeMs < 7 * 864e5) return JSON.parse(fs.readFileSync(this.catalogFile, 'utf8'));
    } catch { /* fetch */ }
    const res = await net.fetch('https://fonts.google.com/metadata/fonts', { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error('Não foi possível acessar o Google Fonts (' + res.status + ')');
    let text = await res.text();
    text = text.replace(/^\)\]\}'\s*/, '');
    const json = JSON.parse(text);
    const list = (json.familyMetadataList || []).map((f) => ({
      family: f.family,
      category: f.category,
      popularity: f.popularity,
      variants: Object.keys(f.fonts || {}),
    }));
    list.sort((a, b) => (a.popularity ?? 1e9) - (b.popularity ?? 1e9));
    fs.writeFileSync(this.catalogFile, JSON.stringify(list));
    return list;
  }

  slug(family) {
    return family.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  }

  installed() {
    const out = [];
    for (const d of fs.readdirSync(this.dir, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const metaFile = path.join(this.dir, d.name, 'meta.json');
      try {
        const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
        out.push({ family: meta.family, css: path.join(this.dir, d.name, 'font.css') });
      } catch { /* skip */ }
    }
    return out.sort((a, b) => a.family.localeCompare(b.family));
  }

  async install(family, variants = []) {
    const fam = encodeURIComponent(family).replace(/%20/g, '+');
    const want = [];
    for (const v of ['400', '400i', '700', '700i']) if (!variants.length || variants.includes(v)) want.push(v);
    const tuples = want.map((v) => `${v.endsWith('i') ? 1 : 0},${parseInt(v, 10)}`).sort();
    const urls = [];
    if (tuples.length) urls.push(`https://fonts.googleapis.com/css2?family=${fam}:ital,wght@${tuples.join(';')}&display=swap`);
    urls.push(`https://fonts.googleapis.com/css2?family=${fam}&display=swap`);
    let css = null;
    for (const u of urls) {
      const r = await net.fetch(u, { headers: { 'User-Agent': UA } });
      if (r.ok) {
        css = await r.text();
        break;
      }
    }
    if (!css) throw new Error('Fonte não encontrada no Google Fonts: ' + family);
    const dir = path.join(this.dir, this.slug(family));
    fs.mkdirSync(dir, { recursive: true });
    const found = [...css.matchAll(/url\((https:[^)]+)\)/g)].map((m) => m[1]);
    let i = 0;
    for (const u of [...new Set(found)]) {
      const r = await net.fetch(u, { headers: { 'User-Agent': UA } });
      if (!r.ok) continue;
      const name = `f${i++}${path.extname(new URL(u).pathname) || '.woff2'}`;
      const file = path.join(dir, name);
      fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
      css = css.split(u).join(`shelf://f/${encodeURIComponent(file)}`);
    }
    fs.writeFileSync(path.join(dir, 'font.css'), css);
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ family }));
    return { family, css: path.join(dir, 'font.css') };
  }

  remove(family) {
    fs.rmSync(path.join(this.dir, this.slug(family)), { recursive: true, force: true });
  }
}
