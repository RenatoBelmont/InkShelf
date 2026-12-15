// Writing goal for the editors: words written today (all documents), active minutes and a focus timer.
import { h, icon, showMenu, toast } from '../ui/ui.js';
import { state, emit } from '../lib/state.js';
import { dayKey } from '../reader/tracker.js';

let todayWords = { day: null, words: 0 };
const listeners = new Set();
let focus = null; // { end, minutes, startWords, timer }

export function goalWords() {
  return state.settings.writingGoal ?? 500;
}

/** One per open editor. `count()` gives the document's words now. */
export class WritingTracker {
  constructor({ id, title, count, base }) {
    this.id = id;
    this.title = title;
    this.count = count;
    this.lastMinute = null;
    this.pending = 0;
    this.timer = null;
    this.ready = this.report(0, base); // baseline: words already there don't count
    if (todayWords.day !== dayKey()) refreshToday();
  }

  /** Call on every edit. */
  changed() {
    const m = Math.floor(Date.now() / 60000);
    if (m !== this.lastMinute) {
      this.lastMinute = m;
      this.pending++;
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 1500);
  }

  async flush() {
    clearTimeout(this.timer);
    const minutes = this.pending;
    this.pending = 0;
    await this.report(minutes);
  }

  async report(minutes, words = this.count()) {
    if (!Number.isFinite(words)) return;
    const day = dayKey();
    const total = await window.shelf.stats.write({ day, id: this.id, title: this.title?.() || '', words, minutes });
    if (total != null) {
      todayWords = { day, words: total };
      listeners.forEach((fn) => fn());
    }
  }

  destroy() {
    if (this.pending || this.timer) this.flush();
  }
}

async function refreshToday() {
  const s = await window.shelf.stats.get();
  const day = dayKey();
  todayWords = { day, words: s.writing?.[day]?.words || 0 };
  listeners.forEach((fn) => fn());
}

export function onWords(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Status-bar chips: today's words against the goal, and the focus timer. */
export function writingChips(onChange) {
  const goal = goalWords();
  const n = todayWords.day === dayKey() ? todayWords.words : 0;
  const pct = goal ? Math.min(1, n / goal) : 0;
  const chip = h('button.st-btn.wr-goal', {
    class: pct >= 1 ? 'hit' : '',
    title: `Escritas hoje, em todos os documentos: ${n.toLocaleString('pt-BR')} de ${goal.toLocaleString('pt-BR')} palavras. Clique para ver o painel.`,
    onclick: () => emit('hub:open-page', 'stats'),
  }, h('i.wr-ring', { style: { '--p': `${pct * 360}deg` } }), `${n.toLocaleString('pt-BR')}/${goal.toLocaleString('pt-BR')}`);
  return [chip, focusChip(onChange)];
}

function focusChip(onChange) {
  if (!focus) {
    return h('button.st-btn.wr-focus', { title: 'Cronômetro de foco', onclick: (e) => focusMenu(e.currentTarget, onChange) }, icon('Timer'), 'Foco');
  }
  const left = Math.max(0, focus.end - Date.now());
  const mm = Math.floor(left / 60000);
  const ss = Math.floor((left % 60000) / 1000);
  const written = Math.max(0, (todayWords.words || 0) - focus.startWords);
  return h('button.st-btn.wr-focus.on', { title: 'Sessão de foco: clique para encerrar', onclick: (e) => focusMenu(e.currentTarget, onChange) },
    icon('Timer'), `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`, written ? h('small', {}, `+${written}`) : null);
}

function focusMenu(anchor, onChange) {
  if (focus) {
    showMenu(anchor, [
      { header: 'Sessão de foco' },
      { label: 'Encerrar agora', icon: 'Square', onClick: () => endFocus(false) },
    ]);
    return;
  }
  showMenu(anchor, [
    { header: 'Cronômetro de foco' },
    ...[15, 25, 45, 60, 90].map((m) => ({ label: `${m} minutos`, icon: 'Timer', hint: m === 25 ? 'pomodoro' : '', onClick: () => startFocus(m, onChange) })),
  ]);
}

function startFocus(minutes, onChange) {
  focus = { end: Date.now() + minutes * 60000, minutes, started: Date.now(), startWords: todayWords.words || 0, onChange };
  focus.timer = setInterval(() => {
    if (Date.now() >= focus.end) endFocus(true);
    else listeners.forEach((fn) => fn());
  }, 1000);
  toast(`Foco por ${minutes} minutos. Bom texto!`);
  listeners.forEach((fn) => fn());
}

function endFocus(completed) {
  if (!focus) return;
  clearInterval(focus.timer);
  const minutes = Math.round((Math.min(Date.now(), focus.end) - focus.started) / 60000);
  const written = Math.max(0, (todayWords.words || 0) - focus.startWords);
  focus = null;
  if (minutes >= 1) window.shelf.stats.focus({ day: dayKey(), minutes });
  const msg = completed ? `Sessão de foco concluída: ${minutes} min, ${written} ${written === 1 ? 'palavra' : 'palavras'}.` : minutes ? `Foco encerrado: ${minutes} min, ${written} ${written === 1 ? 'palavra' : 'palavras'}.` : 'Foco encerrado.';
  toast(msg, 'ok', 5000);
  if (completed && document.hidden !== false) {
    try { new Notification('InkShelf', { body: msg }); } catch { /* no notifications */ }
  }
  listeners.forEach((fn) => fn());
}
