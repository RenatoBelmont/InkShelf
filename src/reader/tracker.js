/**
 * Counts reading time and pages for the reading dashboard. Time runs while the
 * reader is the visible tab, the window has focus and the reader was used in
 * the last few minutes (or is reading aloud). A page counts once per day.
 */
import { state } from '../lib/state.js';
import { kindOf } from '../lib/kinds.js';

const TICK = 15; // seconds
const IDLE = 3 * 60 * 1000;

export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export class ReadingTracker {
  constructor(reader) {
    this.r = reader;
    this.seen = new Map(); // day → Set(page)
    this.pending = { minutes: 0, pages: 0 };
    this.last = Date.now();
    this.poke = () => (this.last = Date.now());
    for (const ev of ['pointerdown', 'wheel', 'keydown']) reader.root.addEventListener(ev, this.poke, { passive: true, capture: true });
    this.timer = setInterval(() => this.tick(), TICK * 1000);
    this.flushTimer = setInterval(() => this.flush(), 60 * 1000);
    this.onUnload = () => this.flush();
    window.addEventListener('beforeunload', this.onUnload);
  }

  /** Only books count: a contract or a receipt read on screen is not reading. */
  isBook() {
    const id = this.r.item?.id;
    const it = (id && state.items.find((i) => i.id === id)) || this.r.item;
    return !!it && kindOf(it) === 'book';
  }

  visible() {
    return this.r.root.isConnected && this.r.root.offsetParent !== null && document.hasFocus() && !document.hidden;
  }

  tick() {
    const reading = this.r.tts?.playing || Date.now() - this.last < IDLE;
    if (reading && (this.visible() || this.r.tts?.playing)) this.pending.minutes += TICK / 60;
  }

  /** Pages now on screen (numbers or location ids). */
  pages(list) {
    this.poke();
    const day = dayKey();
    let set = this.seen.get(day);
    if (!set) this.seen.set(day, (set = new Set()));
    // the page the book opens on doesn't count as read
    if (!this.started) {
      this.started = true;
      list.forEach((p) => set.add(p));
      return;
    }
    for (const p of list) {
      if (p == null || set.has(p)) continue;
      set.add(p);
      this.pending.pages++;
    }
  }

  /** Records the day a book reached its end. */
  progress(fraction) {
    const it = this.r.item;
    const before = this.lastFrac;
    this.lastFrac = fraction;
    // only the moment it crosses the end (a book opened already finished keeps its old date)
    if (!it || this.finishedSent || !this.isBook() || before == null || before >= 0.995 || fraction < 0.995) return;
    this.finishedSent = true;
    window.shelf.stats.finish(it.id, { date: dayKey(), title: this.r.title, type: it.type });
  }

  flush() {
    const { minutes, pages } = this.pending;
    if (minutes < 0.01 && !pages) return;
    this.pending = { minutes: 0, pages: 0 };
    if (!this.isBook()) return;
    window.shelf.stats.log({ day: dayKey(), id: this.r.item?.id || null, title: this.r.title, minutes, pages });
  }

  stop() {
    clearInterval(this.timer);
    clearInterval(this.flushTimer);
    window.removeEventListener('beforeunload', this.onUnload);
    this.flush();
  }
}
