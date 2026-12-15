import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { watch } from 'chokidar';
import { JsonStore } from './store.mjs';
import { classify, KIND_VERSION } from './classify.mjs';

/** Where a file came from: added on purpose beats a watched folder beats a file just opened. */
const SOURCE_RANK = { opened: 0, folder: 1, manual: 2 };

export const SUPPORTED = ['.pdf', '.epub', '.md', '.markdown', '.txt', '.inks', '.docx', '.doc', '.cbz', '.cbr'];

export const idFor = (p) => crypto.createHash('sha1').update(path.resolve(p).toLowerCase()).digest('hex').slice(0, 16);

const typeOf = (ext) => ({ '.pdf': 'pdf', '.epub': 'epub', '.md': 'md', '.markdown': 'md', '.txt': 'txt', '.inks': 'inks', '.docx': 'word', '.doc': 'word', '.cbz': 'comic', '.cbr': 'comic' })[ext] || null;

/** Reads light metadata from text-based documents (title, first image). */
function textMeta(file, type) {
  const meta = { title: null, coverImage: null, excerpt: '', text: '', story: false };
  try {
    if (type === 'inks') {
      const doc = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString('utf8'));
      meta.title = doc.title || null;
      meta.author = doc.author || (doc.story?.chapters?.length ? `História · ${doc.story.chapters.length} ${doc.story.chapters.length === 1 ? 'capítulo' : 'capítulos'}` : null);
      const text = (doc.html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      meta.excerpt = text.slice(0, 220);
      meta.text = text.slice(0, 60000);
      meta.story = !!doc.story?.chapters?.length;
      if (!meta.title) {
        const h = /<h1[^>]*>(.*?)<\/h1>/i.exec(doc.html || '');
        if (h) meta.title = h[1].replace(/<[^>]+>/g, '').trim();
      }
      return meta;
    }
    if (type === 'word') return meta;
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(65536);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    const text = buf.subarray(0, n).toString('utf8');
    meta.text = text;
    if (type === 'md') {
      const fm = /^---\n([\s\S]*?)\n---/.exec(text);
      if (fm) {
        const t = /^title:\s*["']?(.+?)["']?\s*$/m.exec(fm[1]);
        const a = /^author:\s*["']?(.+?)["']?\s*$/m.exec(fm[1]);
        if (t) meta.title = t[1];
        if (a) meta.author = a[1];
      }
      if (!meta.title) {
        const h = /^#\s+(.+)$/m.exec(text);
        if (h) meta.title = h[1].replace(/[*_`]/g, '').trim();
      }
      const img = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/.exec(text) || /<img[^>]+src=["']([^"']+)["']/i.exec(text);
      if (img && !/^https?:|^data:/.test(img[1])) {
        const abs = path.resolve(path.dirname(file), decodeURI(img[1]));
        if (fs.existsSync(abs)) meta.coverImage = abs;
      }
    }
    meta.excerpt = text
      .replace(/^---[\s\S]*?---/, '')
      .replace(/[#>*_`\-\[\]!()]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 220);
  } catch {
    /* ignore unreadable */
  }
  return meta;
}

export class Library {
  constructor(dataDir, onChange) {
    this.dataDir = dataDir;
    this.coversDir = path.join(dataDir, 'covers');
    fs.mkdirSync(this.coversDir, { recursive: true });
    this.store = new JsonStore(path.join(dataDir, 'library.json'), { items: {}, folders: [] });
    this.onChange = onChange;
    this.watcher = null;
    this.changeTimer = null;
    this.pruneMissing();
    this.classifyPending();
    this.startWatching();
  }

  /** Text files added before the shelf told books, documents and bills apart. */
  classifyPending() {
    for (const it of Object.values(this.items)) {
      if (it.kindVer === KIND_VERSION || it.type === 'pdf' || it.type === 'comic') continue;
      if (it.type === 'word') this.classifyWord(it.id);
      else if (fs.existsSync(it.path)) Object.assign(it, this.classifyText(it.path, it.type, it.size));
    }
    this.store.save();
  }

  classifyText(file, type, size) {
    if (type === 'epub') return { kindAuto: 'book', bill: null, kindVer: KIND_VERSION };
    const m = textMeta(file, type);
    return { ...classify({ type, text: m.text, size, story: m.story }), kindVer: KIND_VERSION };
  }

  async classifyWord(id) {
    const it = this.items[id];
    if (!it) return;
    try {
      let text = '';
      if (it.ext === '.docx') {
        const mammoth = (await import('mammoth')).default;
        text = (await mammoth.extractRawText({ path: it.path })).value;
      } else {
        const WordExtractor = (await import('word-extractor')).default;
        text = (await new WordExtractor().extract(it.path)).getBody();
      }
      this.update(id, { ...classify({ type: 'word', text: text.slice(0, 200000), size: text.length, ref: it.mtime }), kindVer: KIND_VERSION });
    } catch {
      this.update(id, { kindAuto: 'doc', bill: null, kindVer: KIND_VERSION });
    }
  }

  /** PDFs are read in the window (pdf.js): it sends the first pages' text here. */
  classifyPdf(id, info) {
    const it = this.items[id];
    if (!it) return null;
    return this.update(id, { ...classify({ type: 'pdf', ...info, ref: it.mtime }), kindVer: KIND_VERSION });
  }

  get items() {
    return this.store.data.items;
  }
  get folders() {
    return this.store.data.folders;
  }

  emit() {
    clearTimeout(this.changeTimer);
    this.changeTimer = setTimeout(() => this.onChange?.(this.list()), 250);
  }

  list() {
    return { items: Object.values(this.items), folders: this.folders };
  }

  pruneMissing() {
    for (const [id, it] of Object.entries(this.items)) {
      if (!fs.existsSync(it.path)) delete this.items[id];
    }
    this.store.save();
  }

  upsert(file, source = 'manual', unhide = false) {
    const abs = path.resolve(file);
    const ext = path.extname(abs).toLowerCase();
    const type = typeOf(ext);
    if (!type) return null;
    let stat;
    try {
      stat = fs.statSync(abs);
    } catch {
      return null;
    }
    const id = idFor(abs);
    const prev = this.items[id];
    const changed = !prev || prev.mtime !== stat.mtimeMs;
    const item = {
      ...(prev || {}), // keep fields set elsewhere (shelves, ocrOffered…)
      id,
      path: abs,
      name: path.basename(abs, path.extname(abs)),
      ext,
      type,
      size: stat.size,
      mtime: stat.mtimeMs,
      addedAt: prev?.addedAt || Date.now(),
      lastOpened: prev?.lastOpened || 0,
      favorite: prev?.favorite || false,
      tags: prev?.tags || [],
      hidden: prev?.hidden || false,
      progress: prev?.progress || 0,
      position: prev?.position ?? null,
      pages: prev?.pages || 0,
      title: prev?.title || null,
      author: prev?.author || null,
      cover: prev?.cover || null,
      customCover: prev?.customCover || null,
      coverColor: prev?.coverColor || null,
      source: prev && (SOURCE_RANK[prev.source] ?? 2) >= (SOURCE_RANK[source] ?? 2) ? prev.source : source,
      kindManual: prev?.kindManual || null,
      kindAuto: changed ? null : prev?.kindAuto || null,
      kindVer: changed ? 0 : prev?.kindVer || 0,
      bill: changed ? null : prev?.bill || null,
      paid: prev?.paid || false,
      metaDone: changed ? false : prev?.metaDone || false,
    };
    if (['md', 'txt', 'inks', 'word'].includes(type) && changed) {
      const m = textMeta(abs, type);
      item.title = m.title;
      if (m.author) item.author = m.author;
      item.coverImage = m.coverImage;
      item.excerpt = m.excerpt;
      item.metaDone = true;
      if (type !== 'word') Object.assign(item, classify({ type, text: m.text, size: stat.size, story: m.story, ref: stat.mtimeMs }), { kindVer: KIND_VERSION });
    } else if (prev) {
      item.coverImage = prev.coverImage;
      item.excerpt = prev.excerpt;
    }
    if (type === 'pdf' || type === 'epub' || type === 'comic') {
      // force a new cover when the file changed
      if (changed && prev) {
        item.cover = null;
        item.metaDone = false;
      }
    }
    if (type === 'epub' || type === 'comic') Object.assign(item, { kindAuto: 'book', kindVer: KIND_VERSION });
    if (unhide) item.hidden = false;
    this.items[id] = item;
    this.store.save();
    this.emit();
    if (type === 'word' && item.kindVer !== KIND_VERSION) this.classifyWord(id);
    return item;
  }

  remove(id) {
    const it = this.items[id];
    if (!it) return;
    delete this.items[id];
    this.store.save();
    this.emit();
  }

  update(id, patch) {
    const it = this.items[id];
    if (!it) return null;
    Object.assign(it, patch);
    // what the user changes by hand wins over older changes from another computer
    if (['favorite', 'tags', 'shelves', 'paid', 'kindManual', 'title', 'author', 'description', 'year', 'publisher', 'isbn', 'subjects'].some((k) => k in patch)) it.touchedAt = Date.now();
    this.onUpdate?.(id, patch);
    this.store.save();
    this.emit();
    return it;
  }

  saveCover(id, dataUrl) {
    const m = /^data:image\/(\w+);base64,(.*)$/.exec(dataUrl || '');
    if (!m) return null;
    const file = path.join(this.coversDir, `${id}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`);
    fs.writeFileSync(file, Buffer.from(m[2], 'base64'));
    return file;
  }

  setCustomCover(id, imagePath) {
    const ext = path.extname(imagePath).toLowerCase() || '.png';
    const file = path.join(this.coversDir, `${id}-custom-${Date.now()}${ext}`);
    fs.copyFileSync(imagePath, file);
    const it = this.items[id];
    if (it?.customCover && it.customCover.startsWith(this.coversDir)) {
      try { fs.unlinkSync(it.customCover); } catch { /* ignore */ }
    }
    return this.update(id, { customCover: file });
  }

  addFolder(dir) {
    const abs = path.resolve(dir);
    if (!this.folders.includes(abs)) {
      this.folders.push(abs);
      this.store.save();
      this.startWatching();
    }
    this.emit();
  }

  removeFolder(dir) {
    const abs = path.resolve(dir);
    this.store.data.folders = this.folders.filter((f) => f !== abs);
    for (const [id, it] of Object.entries(this.items)) {
      if (it.source === 'folder' && it.path.toLowerCase().startsWith(abs.toLowerCase())) delete this.items[id];
    }
    this.store.save();
    this.startWatching();
    this.emit();
  }

  startWatching() {
    this.watcher?.close();
    this.watcher = null;
    const folders = this.folders.filter((f) => fs.existsSync(f));
    if (!folders.length) return;
    this.watcher = watch(folders, {
      depth: 8,
      ignoreInitial: false,
      ignorePermissionErrors: true,
      awaitWriteFinish: { stabilityThreshold: 600, pollInterval: 150 },
      ignored: (p, stats) => {
        const base = path.basename(p);
        if (base.startsWith('.') || base === 'node_modules' || base === '$RECYCLE.BIN' || base.startsWith('~$')) return true;
        if (stats?.isFile()) return !SUPPORTED.includes(path.extname(p).toLowerCase());
        return false;
      },
    });
    this.watcher.on('add', (p) => this.upsert(p, 'folder'));
    this.watcher.on('change', (p) => this.upsert(p, 'folder'));
    this.watcher.on('unlink', (p) => {
      const id = idFor(p);
      if (this.items[id]) this.remove(id);
    });
    this.watcher.on('error', (e) => console.warn('watch error', e?.message));
  }

  close() {
    this.watcher?.close();
    this.store.flush();
  }
}
