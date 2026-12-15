import fs from 'node:fs';
import path from 'node:path';

/**
 * Reading log: minutes and pages per day (and per book), plus the day each
 * book was finished. Kept in userData/reading-stats.json.
 */
export class ReadingStats {
  constructor(dataDir) {
    this.file = path.join(dataDir, 'reading-stats.json');
    try {
      this.data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      this.data = {};
    }
    this.data.days ||= {};
    this.data.finished ||= {};
    this.data.goal ||= { pages: 20, minutes: 30, books: 12 };
    this.data.goal.words ??= 500;
    this.data.writing ||= {};
    this.save = debounce(() => this.write(), 1500);
  }
  write() {
    try {
      fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.data));
      fs.renameSync(this.file + '.tmp', this.file);
    } catch (e) {
      console.warn('stats', e);
    }
  }
  get() {
    return this.data;
  }
  /** Adds minutes/pages read today (local date given by the renderer). */
  log({ day, id, title, minutes = 0, pages = 0 }) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) return;
    const d = (this.data.days[day] ||= { min: 0, pages: 0, items: {} });
    d.min = round(d.min + minutes);
    d.pages += pages;
    if (id) {
      const it = (d.items[id] ||= { min: 0, pages: 0 });
      it.min = round(it.min + minutes);
      it.pages += pages;
      if (title) it.title = title;
    }
    this.save();
  }
  /**
   * Writing: `words` is the document's current count. The first count of the day is the
   * baseline, so only what was written today counts (deleting text lowers it, never below 0).
   */
  logWriting({ day, id, title, words, minutes = 0 }) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '') || !id || !Number.isFinite(words)) return null;
    const d = (this.data.writing[day] ||= { words: 0, min: 0, focus: 0, sessions: 0, items: {} });
    const it = (d.items[id] ||= { start: words, last: words });
    it.last = words;
    if (title) it.title = title;
    d.min = round(d.min + minutes);
    d.words = Object.values(d.items).reduce((a, x) => a + Math.max(0, x.last - x.start), 0);
    this.save();
    return d.words;
  }
  logFocus({ day, minutes }) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) return;
    const d = (this.data.writing[day] ||= { words: 0, min: 0, focus: 0, sessions: 0, items: {} });
    d.focus = round((d.focus || 0) + minutes);
    d.sessions = (d.sessions || 0) + 1;
    this.save();
  }
  finish(id, info) {
    if (info) this.data.finished[id] ||= { ...info };
    else delete this.data.finished[id];
    this.save();
  }
  setGoal(goal) {
    Object.assign(this.data.goal, goal);
    this.save();
    return this.data.goal;
  }
  flush() {
    this.save.cancel?.();
    this.write();
  }
}

const round = (v) => Math.round(v * 100) / 100;
function debounce(fn, ms) {
  let t;
  const d = () => {
    clearTimeout(t);
    t = setTimeout(fn, ms);
  };
  d.cancel = () => clearTimeout(t);
  return d;
}
