import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { idFor } from './library.mjs';

/**
 * Version history: after each save a copy of the file goes into
 * <userData>/versions/<file id>/. Autosaves keep at most one copy every
 * AUTO_GAP; the oldest automatic copies go first when the list is full.
 */
const AUTO_GAP = 10 * 60 * 1000;
const KEEP = 60;

export class Versions {
  constructor(dataDir) {
    this.root = path.join(dataDir, 'versions');
  }
  dir(file) {
    return path.join(this.root, idFor(file));
  }
  async index(file) {
    try {
      return JSON.parse(await fs.promises.readFile(path.join(this.dir(file), 'index.json'), 'utf8'));
    } catch {
      return { path: file, items: [] };
    }
  }
  async writeIndex(file, idx) {
    await fs.promises.mkdir(this.dir(file), { recursive: true });
    await fs.promises.writeFile(path.join(this.dir(file), 'index.json'), JSON.stringify(idx));
  }
  /** Copies the file as it is now. kind: manual | auto | restore */
  async snapshot(file, kind = 'manual') {
    if (!fs.existsSync(file)) return null;
    const idx = await this.index(file);
    const last = idx.items[0];
    const now = Date.now();
    if (kind === 'auto' && last && now - last.time < AUTO_GAP) return null;
    const stat = await fs.promises.stat(file);
    // the same bytes as the newest copy: nothing to keep
    if (last && last.size === stat.size) {
      try {
        const prev = await fs.promises.readFile(path.join(this.dir(file), last.file));
        if (prev.equals(await fs.promises.readFile(file))) return null;
      } catch { /* copy anyway */ }
    }
    await fs.promises.mkdir(this.dir(file), { recursive: true });
    const name = `${now}${path.extname(file)}`;
    await fs.promises.copyFile(file, path.join(this.dir(file), name));
    idx.path = file;
    idx.items.unshift({ file: name, time: now, size: stat.size, kind });
    while (idx.items.length > KEEP) {
      const i = idx.items.map((it) => it.kind).lastIndexOf('auto');
      const [gone] = idx.items.splice(i >= 0 ? i : idx.items.length - 1, 1);
      await fs.promises.rm(path.join(this.dir(file), gone.file), { force: true });
    }
    await this.writeIndex(file, idx);
    return idx.items[0];
  }
  async list(file) {
    return (await this.index(file)).items;
  }
  /** Puts an older copy back in place (the current file is kept as a version first). */
  async restore(file, name) {
    const src = path.join(this.dir(file), path.basename(name));
    if (!fs.existsSync(src)) throw new Error('Versão não encontrada');
    await this.snapshot(file, 'restore');
    await fs.promises.copyFile(src, file);
    return true;
  }
  /** A copy of a version in a temporary folder, to open beside the current document. */
  async openCopy(file, name, label) {
    const src = path.join(this.dir(file), path.basename(name));
    const dir = path.join(os.tmpdir(), 'InkShelf - versões');
    await fs.promises.mkdir(dir, { recursive: true });
    const safe = String(label || '').replace(/[\\/:*?"<>|]+/g, '-');
    const out = path.join(dir, `${path.basename(file, path.extname(file))} (versão ${safe})${path.extname(file)}`);
    await fs.promises.copyFile(src, out);
    return out;
  }
  async remove(file, name) {
    const idx = await this.index(file);
    idx.items = idx.items.filter((it) => it.file !== name);
    await fs.promises.rm(path.join(this.dir(file), path.basename(name)), { force: true });
    await this.writeIndex(file, idx);
    return true;
  }
  /** Keeps the history when a document is renamed or saved elsewhere. */
  async move(from, to) {
    if (!fs.existsSync(this.dir(from)) || fs.existsSync(this.dir(to))) return;
    await fs.promises.rename(this.dir(from), this.dir(to)).catch(() => {});
    const idx = await this.index(to);
    idx.path = to;
    await this.writeIndex(to, idx).catch(() => {});
  }
}
