// Comic books: CBZ (zip) and CBR (rar) archives of page images.
// The archive is read once and kept open for the reader; pages go to the
// window one at a time.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const IMG = /\.(jpe?g|png|webp|gif|avif|bmp)$/i;
const SKIP = /(^|\/)(__MACOSX|\.)/;
const collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', bmp: 'image/bmp' };

const cache = new Map(); // path → { mtime, archive }
const MAX_OPEN = 3;

async function openZip(buf) {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buf);
  const all = Object.values(zip.files).filter((f) => !f.dir);
  const names = all.map((f) => f.name).filter((n) => IMG.test(n) && !SKIP.test(n));
  const infoFile = all.find((f) => /(^|\/)comicinfo\.xml$/i.test(f.name));
  return {
    names,
    info: infoFile ? await infoFile.async('string') : null,
    read: (name) => zip.file(name).async('nodebuffer'),
  };
}

let wasm = null;
async function openRar(buf) {
  const { createExtractorFromData } = await import('node-unrar-js');
  wasm ||= fs.readFileSync(require.resolve('node-unrar-js/dist/js/unrar.wasm'));
  const data = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const ex = await createExtractorFromData({ data, wasmBinary: wasm });
  const headers = [...ex.getFileList().fileHeaders].filter((f) => !f.flags.directory);
  const names = headers.map((f) => f.name.replace(/\\/g, '/')).filter((n) => IMG.test(n) && !SKIP.test(n));
  const raw = new Map(headers.map((f) => [f.name.replace(/\\/g, '/'), f.name]));
  const one = async (name) => {
    const fresh = await createExtractorFromData({ data, wasmBinary: wasm });
    const [file] = [...fresh.extract({ files: [raw.get(name)] }).files];
    return Buffer.from(file.extraction);
  };
  const infoName = [...raw.keys()].find((n) => /(^|\/)comicinfo\.xml$/i.test(n));
  return { names, info: infoName ? (await one(infoName)).toString('utf8') : null, read: one };
}

async function open(file) {
  const stat = fs.statSync(file);
  const hit = cache.get(file);
  if (hit && hit.mtime === stat.mtimeMs) {
    cache.delete(file);
    cache.set(file, hit); // most recently used last
    return hit.archive;
  }
  const buf = await fs.promises.readFile(file);
  // a .cbz may really be a rar and the other way round: trust the bytes
  const isRar = buf.subarray(0, 4).toString('latin1') === 'Rar!';
  const archive = isRar ? await openRar(buf) : await openZip(buf);
  archive.names.sort((a, b) => collator.compare(a, b));
  archive.meta = parseInfo(archive.info);
  cache.set(file, { mtime: stat.mtimeMs, archive });
  while (cache.size > MAX_OPEN) cache.delete(cache.keys().next().value);
  return archive;
}

/** ComicInfo.xml: the metadata most comic tools write. */
function parseInfo(xml) {
  if (!xml) return {};
  const tag = (t) => {
    const m = new RegExp(`<${t}>([\\s\\S]*?)</${t}>`, 'i').exec(xml);
    return m ? m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim() : null;
  };
  const series = tag('Series');
  const number = tag('Number');
  const title = tag('Title');
  return {
    title: series ? `${series}${number ? ' #' + number : ''}${title ? ' — ' + title : ''}` : title,
    author: [tag('Writer'), tag('Penciller')].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', ') || null,
    summary: tag('Summary'),
    year: tag('Year'),
    manga: /^yes/i.test(tag('Manga') || ''),
  };
}

export async function comicInfo(file) {
  const a = await open(file);
  return { count: a.names.length, names: a.names.map((n) => path.posix.basename(n)), meta: a.meta };
}

export async function comicPage(file, index) {
  const a = await open(file);
  const name = a.names[index];
  if (!name) return null;
  const data = await a.read(name);
  const ext = name.split('.').pop().toLowerCase();
  return { data, mime: MIME[ext] || 'application/octet-stream' };
}

export function closeComic(file) {
  cache.delete(file);
}
