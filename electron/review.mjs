// Spaced repetition for highlights (a small SM-2): userData/review.json keeps, per card,
// when it is due again, plus a daily log for the streak.
import fs from 'node:fs';
import path from 'node:path';

export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (key, n) => {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d + n));
};

export class Review {
  constructor(file) {
    this.file = file;
    this.data = null;
  }

  load() {
    if (this.data) return this.data;
    try {
      this.data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      this.data = {};
    }
    this.data.cards ||= {};
    this.data.log ||= {};
    this.data.newPerDay ??= 10;
    return this.data;
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.data));
  }

  /** Schedule, log and settings; the renderer builds the session from the highlights it knows. */
  state() {
    const d = this.load();
    const today = dayKey();
    let streak = 0;
    for (let k = d.log[today] ? today : addDays(today, -1); d.log[k]; k = addDays(k, -1)) streak++;
    const newToday = d.newLog?.day === today ? d.newLog.n : 0;
    return { cards: d.cards, today, streak, doneToday: d.log[today] || 0, newPerDay: d.newPerDay, newToday, log: d.log };
  }

  /** grade: 'again' | 'good' | 'easy' */
  grade(id, grade) {
    const d = this.load();
    const today = dayKey();
    const c = d.cards[id] || { ease: 2.5, interval: 0, reps: 0, lapses: 0 };
    const isNew = !d.cards[id];
    if (grade === 'again') {
      c.lapses++;
      c.reps = 0;
      c.ease = Math.max(1.3, c.ease - 0.2);
      c.interval = 1;
    } else {
      c.reps++;
      if (grade === 'easy') c.ease = Math.min(3.2, c.ease + 0.15);
      const base = c.reps === 1 ? (grade === 'easy' ? 4 : 1) : c.reps === 2 ? (grade === 'easy' ? 7 : 3) : Math.round(c.interval * c.ease * (grade === 'easy' ? 1.3 : 1));
      c.interval = Math.min(365, Math.max(1, base));
    }
    c.due = addDays(today, c.interval);
    c.last = today;
    d.cards[id] = c;
    d.log[today] = (d.log[today] || 0) + 1;
    if (isNew) d.newLog = { day: today, n: (d.newLog?.day === today ? d.newLog.n : 0) + 1 };
    this.save();
    return c;
  }

  suspend(id, on = true) {
    const d = this.load();
    d.cards[id] = { ...(d.cards[id] || { ease: 2.5, interval: 0, reps: 0, lapses: 0 }), suspended: on };
    this.save();
    return true;
  }

  setNewPerDay(n) {
    this.load().newPerDay = Math.max(0, Math.min(100, Math.round(n)));
    this.save();
    return true;
  }
}
