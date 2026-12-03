import fs from 'node:fs';
import path from 'node:path';

/** Tiny JSON store with debounced atomic writes. */
export class JsonStore {
  constructor(file, defaults = {}) {
    this.file = file;
    this.timer = null;
    let data = {};
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      data = {};
    }
    this.data = { ...structuredClone(defaults), ...data };
  }
  get(key) {
    return key ? this.data[key] : this.data;
  }
  set(key, value) {
    this.data[key] = value;
    this.save();
  }
  merge(patch) {
    Object.assign(this.data, patch);
    this.save();
  }
  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 300);
  }
  flush() {
    clearTimeout(this.timer);
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1));
      fs.renameSync(tmp, this.file);
    } catch (e) {
      console.error('store write failed', e);
    }
  }
}
