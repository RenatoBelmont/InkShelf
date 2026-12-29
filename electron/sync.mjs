// Backup and sync through a folder (OneDrive, Google Drive, Dropbox, a USB stick…).
//
// Each computer writes its own file, <folder>/InkShelf/devices/<device>.json, with what it knows:
// reading progress, favorites, tags, shelves, paid bills, highlights and notes, reading and writing
// stats, highlight reviews and Kindle highlights. Syncing reads the other computers' files and
// merges them in; nobody overwrites anybody else's file, so the cloud app never sees a conflict.
// Books are matched by file name (paths differ between computers).
// Backups are zip files in <folder>/InkShelf/backups (or a folder chosen by the user).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

const USER_FIELDS = ['favorite', 'tags', 'shelves', 'paid', 'kindManual', 'title', 'author', 'description', 'year', 'publisher', 'isbn', 'subjects'];
const READ_FIELDS = ['progress', 'position', 'lastOpened', 'pages'];
const KEEP_BACKUPS = 10;

const readJson = (f, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return fallback;
  }
};
const writeJson = (f, data) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, f);
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export class Sync {
  /**
   * @param {object} o
   * @param {string} o.dataDir   userData
   * @param {object} o.library   Library
   * @param {object} o.settings  JsonStore of settings
   * @param {() => object} o.stats   ReadingStats
   * @param {() => object} o.review  Review
   * @param {() => object} o.kindle  Kindle
   * @param {(p: string) => string} o.idFor
   * @param {(what: object) => void} o.onChanged  called after merged data was written
   */
  constructor(o) {
    Object.assign(this, o);
    this.stateFile = path.join(this.dataDir, 'sync-state.json');
    this.running = null;
  }

  get annDir() {
    return path.join(this.dataDir, 'annotations');
  }

  device() {
    let id = this.settings.get('deviceId');
    if (!id) {
      id = crypto.randomUUID().slice(0, 8);
      this.settings.set('deviceId', id);
    }
    return { id, name: os.hostname() || 'Computador' };
  }

  root() {
    const f = this.settings.get('syncFolder');
    return f ? path.join(f, 'InkShelf') : null;
  }

  /** Cloud folders found on this computer, for the settings page. */
  static suggestions() {
    const home = os.homedir();
    const out = [];
    const add = (p, label) => {
      try {
        if (p && fs.statSync(p).isDirectory() && !out.some((x) => x.path === p)) out.push({ path: p, label });
      } catch { /* not there */ }
    };
    add(process.env.OneDrive || process.env.OneDriveConsumer, 'OneDrive');
    add(process.env.OneDriveCommercial, 'OneDrive (trabalho)');
    add(path.join(home, 'OneDrive'), 'OneDrive');
    add(path.join(home, 'Dropbox'), 'Dropbox');
    add(path.join(home, 'Google Drive'), 'Google Drive');
    add(path.join(home, 'iCloudDrive'), 'iCloud Drive');
    if (process.platform === 'win32') {
      for (const d of 'GHIJKLMNOPQRSTUVWXYZ') {
        add(`${d}:\\Meu Drive`, 'Google Drive');
        add(`${d}:\\My Drive`, 'Google Drive');
      }
    }
    return out;
  }

  /** Key of a library item that is the same on every computer. */
  fp(it) {
    return `${it.type}|${path.basename(it.path).toLowerCase()}`;
  }

  localIndex() {
    const map = new Map();
    const dup = new Set();
    for (const it of Object.values(this.library.items)) {
      const k = this.fp(it);
      if (map.has(k)) dup.add(k);
      map.set(k, it);
    }
    for (const k of dup) map.delete(k); // two files with the same name here: leave them alone
    return map;
  }

  readAnn(it) {
    return readJson(path.join(this.annDir, this.idFor(it.path) + '.json'), null);
  }

  // ---------- snapshot ----------
  snapshot(index, st) {
    const items = {};
    const ann = {};
    for (const [k, it] of index) {
      const rec = {};
      for (const f of USER_FIELDS) if (it[f] != null && !(Array.isArray(it[f]) && !it[f].length) && it[f] !== false) rec[f] = it[f];
      if (it.lastOpened) for (const f of READ_FIELDS) if (it[f] != null) rec[f] = it[f];
      if (Object.keys(rec).length) items[k] = { ...rec, touchedAt: it.touchedAt || 0 };
      if (it.type === 'pdf' || it.type === 'epub') {
        const a = this.readAnn(it);
        if (a?.highlights?.length || a?.bookmarks?.length) ann[k] = { highlights: a.highlights || [], bookmarks: a.bookmarks || [] };
      }
    }
    const s = this.settings.get();
    return {
      v: 1,
      device: { ...this.device(), at: Date.now(), app: this.appVersion },
      items,
      ann,
      deleted: st.tombstones,
      stats: this.stats().get(),
      review: this.review().load(),
      kindle: this.kindle().read(),
      settings: { shelves: s.shelves || [], writingGoal: s.writingGoal ?? null, removedShelves: s.removedShelves || [] },
    };
  }

  // ---------- run ----------
  run() {
    if (!this.running) this.running = this.run1().finally(() => { this.running = null; });
    return this.running;
  }

  async run1() {
    const root = this.root();
    if (!root) return { ok: false, error: 'Escolha uma pasta para sincronizar.' };
    try {
      fs.mkdirSync(path.join(root, 'devices'), { recursive: true });
    } catch (e) {
      return { ok: false, error: `Não consegui usar a pasta: ${e.message}` };
    }
    const me = this.device();
    const st = readJson(this.stateFile, {});
    st.known ||= {};
    st.tombstones ||= {};
    const index = this.localIndex();

    // 1. highlights deleted here since the last sync
    for (const [k, ids] of Object.entries(st.known)) {
      const it = index.get(k);
      if (!it) continue;
      const now = new Set((this.readAnn(it)?.highlights || []).map((x) => x.id).concat((this.readAnn(it)?.bookmarks || []).map((x) => x.id)));
      for (const id of ids) if (!now.has(id)) (st.tombstones[k] ||= {})[id] = Date.now();
    }

    // 2. the other computers
    const others = [];
    for (const f of fs.readdirSync(path.join(root, 'devices'))) {
      if (!f.endsWith('.json') || f === `${me.id}.json`) continue;
      const d = readJson(path.join(root, 'devices', f), null);
      if (d?.v === 1 && d.device) others.push(d);
    }
    const changed = { items: 0, highlights: 0, stats: false, review: false, kindle: false, settings: false };
    for (const d of others) {
      for (const [k, dead] of Object.entries(d.deleted || {})) Object.assign((st.tombstones[k] ||= {}), dead);
    }
    for (const d of others) this.mergeDevice(d, index, st, changed);
    this.applyTombstones(index, st, changed);

    // 3. this computer's file
    const snap = this.snapshot(index, st);
    writeJson(path.join(root, 'devices', `${me.id}.json`), snap);
    st.known = Object.fromEntries(Object.entries(snap.ann).map(([k, a]) => [k, [...a.highlights, ...a.bookmarks].map((x) => x.id)]));
    // tombstones older than 90 days are forgotten
    const old = Date.now() - 90 * 864e5;
    for (const [k, ids] of Object.entries(st.tombstones)) {
      for (const [id, t] of Object.entries(ids)) if (t < old) delete ids[id];
      if (!Object.keys(ids).length) delete st.tombstones[k];
    }
    st.lastSync = Date.now();
    writeJson(this.stateFile, st);
    this.settings.set('lastSync', st.lastSync);
    const any = changed.items || changed.highlights || changed.stats || changed.review || changed.kindle || changed.settings;
    if (any) this.onChanged?.(changed);
    return { ok: true, at: st.lastSync, devices: others.map((d) => ({ id: d.device.id, name: d.device.name, at: d.device.at })), changed };
  }

  mergeDevice(d, index, st, changed) {
    // library fields
    for (const [k, rec] of Object.entries(d.items || {})) {
      const it = index.get(k);
      if (!it) continue;
      const patch = {};
      if ((rec.touchedAt || 0) > (it.touchedAt || 0)) {
        for (const f of USER_FIELDS) if (!same(it[f] ?? null, rec[f] ?? null) && !(f === 'shelves' || f === 'tags') ) patch[f] = rec[f] ?? (f === 'favorite' || f === 'paid' ? false : null);
        for (const f of ['tags', 'shelves']) if (!same(it[f] || [], rec[f] || [])) patch[f] = rec[f] || [];
        patch.touchedAt = rec.touchedAt;
      }
      if ((rec.lastOpened || 0) > (it.lastOpened || 0)) for (const f of READ_FIELDS) if (rec[f] != null) patch[f] = rec[f];
      if (Object.keys(patch).length > (patch.touchedAt ? 1 : 0)) {
        Object.assign(it, patch);
        changed.items++;
      } else if (patch.touchedAt) it.touchedAt = patch.touchedAt;
    }
    if (changed.items) this.library.store.save();

    // highlights and bookmarks: union; edited ones by their date
    for (const [k, a] of Object.entries(d.ann || {})) {
      const it = index.get(k);
      if (!it) continue;
      const file = path.join(this.annDir, this.idFor(it.path) + '.json');
      const local = readJson(file, null) || { highlights: [], bookmarks: [] };
      local.highlights ||= [];
      local.bookmarks ||= [];
      let n = 0;
      for (const key of ['highlights', 'bookmarks']) {
        for (const x of a[key] || []) {
          if (st.tombstones[k]?.[x.id]) continue;
          const i = local[key].findIndex((y) => y.id === x.id);
          if (i < 0) {
            local[key].push(x);
            n++;
          } else if ((x.updated || x.created || 0) > (local[key][i].updated || local[key][i].created || 0) && !same(x, local[key][i])) {
            local[key][i] = x;
            n++;
          }
        }
      }
      if (n) {
        writeJson(file, local);
        changed.highlights += n;
      }
    }

    // reading/writing stats: the larger number of each day and book (never added twice)
    if (d.stats) {
      const s = this.stats().get();
      const before = JSON.stringify(s);
      for (const [day, x] of Object.entries(d.stats.days || {})) {
        const cur = (s.days[day] ||= { min: 0, pages: 0, items: {} });
        for (const [id, v] of Object.entries(x.items || {})) {
          const c = (cur.items[id] ||= { min: 0, pages: 0 });
          c.min = Math.max(c.min, v.min || 0);
          c.pages = Math.max(c.pages, v.pages || 0);
          if (v.title) c.title ||= v.title;
        }
        cur.min = Math.max(cur.min, x.min || 0, Object.values(cur.items).reduce((a, v) => a + v.min, 0));
        cur.pages = Math.max(cur.pages, x.pages || 0, Object.values(cur.items).reduce((a, v) => a + v.pages, 0));
      }
      for (const [id, f] of Object.entries(d.stats.finished || {})) s.finished[id] ||= f;
      s.writing ||= {};
      for (const [day, x] of Object.entries(d.stats.writing || {})) {
        const cur = (s.writing[day] ||= { words: 0, min: 0, focus: 0, sessions: 0, items: {} });
        for (const [id, v] of Object.entries(x.items || {})) {
          const mine = cur.items[id];
          if (!mine || v.last - v.start > mine.last - mine.start) cur.items[id] = { ...v, title: v.title || mine?.title };
        }
        cur.words = Object.values(cur.items).reduce((a, v) => a + Math.max(0, v.last - v.start), 0);
        cur.min = Math.max(cur.min || 0, x.min || 0);
        cur.focus = Math.max(cur.focus || 0, x.focus || 0);
        cur.sessions = Math.max(cur.sessions || 0, x.sessions || 0);
      }
      if (JSON.stringify(s) !== before) {
        this.stats().save();
        changed.stats = true;
      }
    }

    // highlight reviews: the most recent review of each card
    if (d.review?.cards) {
      const r = this.review().load();
      let n = 0;
      for (const [id, c] of Object.entries(d.review.cards)) {
        const cur = r.cards[id];
        if (!cur || (c.last || '') > (cur.last || '') || (c.last === cur.last && (c.reps || 0) > (cur.reps || 0)) || (c.suspended && !cur.suspended)) {
          if (!same(cur, c)) {
            r.cards[id] = c;
            n++;
          }
        }
      }
      for (const [day, v] of Object.entries(d.review.log || {})) if ((r.log[day] || 0) < v) { r.log[day] = v; n++; }
      if (n) {
        this.review().save();
        changed.review = true;
      }
    }

    // Kindle highlights: union
    if (d.kindle?.books?.length) {
      const kd = this.kindle().read();
      let n = 0;
      for (const b of d.kindle.books) {
        let cur = kd.books.find((x) => x.key === b.key);
        if (!cur) {
          kd.books.push(b);
          n += b.highlights.length;
          continue;
        }
        for (const x of b.highlights) if (!cur.highlights.some((y) => y.id === x.id) && !st.tombstones['kindle:' + b.key]?.[x.id]) { cur.highlights.push(x); n++; }
      }
      if (n) {
        this.kindle().write(kd);
        changed.kindle = true;
      }
    }

    // shelves: union by id (a shelf removed anywhere stays removed)
    if (d.settings) {
      const s = this.settings.get();
      const removed = [...new Set([...(s.removedShelves || []), ...(d.settings.removedShelves || [])])];
      const mine = (s.shelves || []).filter((x) => !removed.includes(x.id));
      for (const sh of d.settings.shelves || []) if (!removed.includes(sh.id) && !mine.some((x) => x.id === sh.id)) mine.push(sh);
      const patch = {};
      if (!same(mine, s.shelves || [])) patch.shelves = mine;
      if (!same(removed, s.removedShelves || [])) patch.removedShelves = removed;
      if (s.writingGoal == null && d.settings.writingGoal != null) patch.writingGoal = d.settings.writingGoal;
      if (Object.keys(patch).length) {
        this.settings.merge(patch);
        changed.settings = patch;
      }
    }
  }

  applyTombstones(index, st, changed) {
    for (const [k, dead] of Object.entries(st.tombstones)) {
      const it = index.get(k);
      if (!it) continue;
      const file = path.join(this.annDir, this.idFor(it.path) + '.json');
      const a = readJson(file, null);
      if (!a) continue;
      const hl = (a.highlights || []).filter((x) => !dead[x.id]);
      const bm = (a.bookmarks || []).filter((x) => !dead[x.id]);
      if (hl.length !== (a.highlights || []).length || bm.length !== (a.bookmarks || []).length) {
        writeJson(file, { ...a, highlights: hl, bookmarks: bm });
        changed.highlights++;
      }
    }
  }

  // ---------- backups ----------
  backupDir() {
    const custom = this.settings.get('backupFolder');
    if (custom) return custom;
    const root = this.root();
    return root ? path.join(root, 'backups') : path.join(this.dataDir, 'backups');
  }

  async backup({ auto = false } = {}) {
    const JSZip = (await import('jszip')).default;
    const zip = new JSZip();
    const add = (rel) => {
      const p = path.join(this.dataDir, rel);
      try {
        const st = fs.statSync(p);
        if (st.isDirectory()) for (const f of fs.readdirSync(p)) add(path.join(rel, f));
        else zip.file(rel.split(path.sep).join('/'), fs.readFileSync(p));
      } catch { /* missing */ }
    };
    this.library.store.flush?.();
    this.settings.flush?.();
    this.stats().flush?.();
    for (const f of ['library.json', 'settings.json', 'reading-stats.json', 'review.json', 'kindle.json', 'annotations', 'versions', 'vault']) add(f);
    try {
      for (const f of fs.readdirSync(path.join(this.dataDir, 'covers'))) if (f.startsWith('custom')) add(path.join('covers', f));
    } catch { /* no covers */ }
    zip.file('inkshelf-backup.json', JSON.stringify({ v: 1, at: Date.now(), device: this.device(), app: this.appVersion }));
    const dir = this.backupDir();
    fs.mkdirSync(dir, { recursive: true });
    const d = new Date();
    const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
    const tag = `InkShelf ${this.device().name.replace(/[<>:"/\\|?*]/g, '')} ${this.device().id} `;
    const file = path.join(dir, `${tag}${stamp}.zip`);
    fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } }));
    this.settings.set('lastBackup', Date.now());
    // keep the newest backups of this computer
    const mine = fs.readdirSync(dir).filter((f) => f.startsWith(tag) && f.endsWith('.zip')).sort();
    for (const f of mine.slice(0, Math.max(0, mine.length - KEEP_BACKUPS))) fs.rmSync(path.join(dir, f), { force: true });
    return { ok: true, file, auto };
  }

  /** Replaces this computer's data with a backup (the app restarts afterwards). */
  async restore(file) {
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(fs.readFileSync(file));
    if (!zip.file('inkshelf-backup.json')) throw new Error('Este arquivo não é um backup do InkShelf.');
    await this.backup({ auto: true }).catch(() => {}); // a way back, just in case
    const keep = { deviceId: this.settings.get('deviceId'), syncFolder: this.settings.get('syncFolder'), backupFolder: this.settings.get('backupFolder') };
    for (const name of Object.keys(zip.files)) {
      const entry = zip.files[name];
      if (entry.dir || name === 'inkshelf-backup.json') continue;
      const dest = path.join(this.dataDir, ...name.split('/'));
      if (!dest.startsWith(this.dataDir + path.sep)) continue; // no paths outside userData
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, await entry.async('nodebuffer'));
    }
    // this computer keeps its own identity and folders
    const sfile = path.join(this.dataDir, 'settings.json');
    const s = readJson(sfile, {});
    writeJson(sfile, { ...s, ...Object.fromEntries(Object.entries(keep).filter(([, v]) => v != null)) });
    fs.rmSync(this.stateFile, { force: true });
    return { ok: true };
  }

  listBackups() {
    const dir = this.backupDir();
    try {
      return fs.readdirSync(dir).filter((f) => f.endsWith('.zip') && f.startsWith('InkShelf ')).map((f) => {
        const st = fs.statSync(path.join(dir, f));
        return { file: path.join(dir, f), name: f, size: st.size, at: st.mtimeMs };
      }).sort((a, b) => b.at - a.at);
    } catch {
      return [];
    }
  }
}
