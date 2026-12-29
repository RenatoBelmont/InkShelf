import fs from 'node:fs';
import path from 'node:path';

/**
 * Storage for the vault (secure notes and journal). The main process only ever sees
 * ciphertext: encryption and the password stay in the renderer (Web Crypto).
 *   <userData>/vault/meta.json        salt, KDF settings and the wrapped keys
 *   <userData>/vault/items/<id>.json  { iv, ct } of one note or journal entry
 */
export class VaultStore {
  constructor(dataDir) {
    this.dir = path.join(dataDir, 'vault');
    this.items = path.join(this.dir, 'items');
  }
  #write(file, data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, file);
  }
  #item(id) {
    if (!/^[a-z0-9-]{6,64}$/i.test(String(id))) throw new Error('id inválido');
    return path.join(this.items, id + '.json');
  }
  meta() {
    try {
      return JSON.parse(fs.readFileSync(path.join(this.dir, 'meta.json'), 'utf8'));
    } catch {
      return null;
    }
  }
  setMeta(meta) {
    this.#write(path.join(this.dir, 'meta.json'), meta);
    return true;
  }
  /** Every stored item, still encrypted. */
  all() {
    let names = [];
    try {
      names = fs.readdirSync(this.items).filter((f) => f.endsWith('.json'));
    } catch {
      return [];
    }
    const out = [];
    for (const f of names) {
      try {
        out.push({ id: f.slice(0, -5), ...JSON.parse(fs.readFileSync(path.join(this.items, f), 'utf8')) });
      } catch {}
    }
    return out;
  }
  put(id, blob) {
    this.#write(this.#item(id), { iv: String(blob.iv), ct: String(blob.ct) });
    return true;
  }
  remove(id) {
    try {
      fs.unlinkSync(this.#item(id));
    } catch {}
    return true;
  }
  /** Rewrites every item at once (after a key change); each file is replaced atomically. */
  putMany(list) {
    for (const it of list) this.put(it.id, it);
    return true;
  }
  /** Deletes the whole vault (used when the user resets a vault they cannot open). */
  wipe() {
    fs.rmSync(this.dir, { recursive: true, force: true });
    return true;
  }
}
