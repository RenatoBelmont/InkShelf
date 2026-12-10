import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { watch } from 'chokidar';
import { JsonStore } from './store.mjs';

export const SUPPORTED = ['.pdf', '.epub', '.md', '.markdown', '.txt', '.inks', '.docx', '.doc'];

export const idFor = (p) => crypto.createHash('sha1').update(path.resolve(p).toLowerCase()).digest('hex').slice(0, 16);

const typeOf = (ext) => ({ '.pdf': 'pdf', '.epub': 'epub', '.md': 'md', '.markdown': 'md', '.txt': 'txt', '.inks': 'inks', '.docx': 'word', '.doc': 'word' })[ext] || null;

/** Reads light metadata from text-based documents (title, first image). */
function textMeta(file, type) {
  const meta = { title: null, coverImage: null, excerpt: '' };
  try {
    if (type === 'inks') {
      const doc = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString('utf8'));
      meta.title = doc.title || null;
      meta.author = doc.author || (doc.story?.chapters?.length ? `História · ${doc.story.chapters.length} ${doc.story.chapters.length === 1 ? 'capítulo' : 'capítulos'}` : null);
      const text = (doc.html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      meta.excerpt = text.slice(0, 220);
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
    this.startWatching();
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
      source: prev?.source === 'manual' ? 'manual' : source,
      metaDone: changed ? false : prev?.metaDone || false,
    };
    if (['md', 'txt', 'inks', 'word'].includes(type) && changed) {
      const m = textMeta(abs, type);
      item.title = m.title;
      if (m.author) item.author = m.author;
      item.coverImage = m.coverImage;
      item.excerpt = m.excerpt;
      item.metaDone = true;
    } else if (prev) {
      item.coverImage = prev.coverImage;
      item.excerpt = prev.excerpt;
    }
    if (type === 'pdf' || type === 'epub') {
      // force a new cover when the file changed
      if (changed && prev) {
        item.cover = null;
        item.metaDone = false;
      }
    }
    if (unhide) item.hidden = false;
    this.items[id] = item;
    this.store.save();
    this.emit();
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
