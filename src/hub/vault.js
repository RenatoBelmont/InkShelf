import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Highlight from '@tiptap/extension-highlight';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import { h, icon, showMenu, modal, confirm, toast, debounce } from '../ui/ui.js';
import { state, setSetting } from '../lib/state.js';
import { createVault, openWithPassword, openWithRecovery, rewrapPassword, rewrapRecovery, encryptItem, decryptItem, strength } from '../lib/vault-crypto.js';

/**
 * Cofre: secure notes and a personal journal, encrypted on this computer.
 * Locked, the view holds nothing but the lock screen: the data key, the decrypted
 * items and the editor (with its undo history) are dropped on every lock.
 */
const MOODS = [
  { v: 5, label: 'Ótimo', icon: 'Laugh', color: 'var(--green)' },
  { v: 4, label: 'Bem', icon: 'Smile', color: 'var(--mint)' },
  { v: 3, label: 'Normal', icon: 'Meh', color: 'var(--yellow)' },
  { v: 2, label: 'Mal', icon: 'Frown', color: 'var(--orange)' },
  { v: 1, label: 'Péssimo', icon: 'Angry', color: 'var(--coral)' },
];
const moodOf = (v) => MOODS.find((m) => m.v === v);
const PROMPTS = [
  'Como foi o seu dia?',
  'O que você quer lembrar de hoje?',
  'Pelo que você é grato hoje?',
  'O que te deixou feliz hoje?',
  'O que está na sua cabeça agora?',
  'O que você aprendeu hoje?',
  'Uma coisa boa e uma difícil de hoje…',
];
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const WEEKDAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDay = (k) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const longDate = (k) => {
  const d = parseDay(k);
  const w = WEEKDAYS[d.getDay()];
  return `${w[0].toUpperCase() + w.slice(1)}, ${d.getDate()} de ${MONTHS[d.getMonth()]} de ${d.getFullYear()}`;
};
const plain = (html) => new DOMParser().parseFromString(`<body>${html || ''}</body>`, 'text/html').body.textContent.replace(/\s+/g, ' ').trim();
const words = (t) => (t.match(/[\p{L}\p{N}]+/gu) || []).length;
const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const vaultCfg = () => ({ lockMin: 5, lockOnHide: true, ...(state.settings.vault || {}) });

/** Streak of consecutive days with an entry, ending today (or yesterday, if today is still blank). */
export function streak(days) {
  const set = new Set(days);
  const d = new Date();
  if (!set.has(dayKey(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (set.has(dayKey(d))) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

export class VaultView {
  constructor(root) {
    this.root = root;
    root.classList.add('vault');
    this.key = null;
    this.meta = null;
    this.items = new Map();
    this.section = 'diary';
    this.query = '';
    this.month = new Date();
    this.month.setDate(1);
    this.cur = null;
    this.editor = null;
    this.saveSoon = debounce(() => this.saveCurrent(), 700);
    this.activity = () => (this.lastAct = Date.now());
    this.onHide = () => document.visibilityState === 'hidden' && this.key && vaultCfg().lockOnHide && this.lock();
    for (const ev of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(ev, this.activity, true);
    document.addEventListener('visibilitychange', this.onHide);
    this.timer = setInterval(() => {
      const min = vaultCfg().lockMin;
      if (this.key && min > 0 && Date.now() - this.lastAct > min * 60_000) this.lock(true);
    }, 10_000);
  }

  async load() {
    this.meta = await window.shelf.vault.meta();
    this.render();
  }
  onActivate() {
    if (!this.key) setTimeout(() => this.root.querySelector('.vl-pass')?.focus(), 60);
  }
  isDirty() {
    return false; // every change is saved as you type
  }
  destroy() {
    this.lock();
    clearInterval(this.timer);
    for (const ev of ['pointerdown', 'keydown', 'wheel']) window.removeEventListener(ev, this.activity, true);
    document.removeEventListener('visibilitychange', this.onHide);
  }

  render() {
    if (!this.key) return this.root.replaceChildren(this.meta ? this.lockScreen() : this.setupScreen());
    this.root.replaceChildren(this.shell());
  }

  // ---------------- locked ----------------
  card(title, sub, ...body) {
    return h('div.vl-wrap', {}, h('div.vl-card', {}, h('div.vl-badge', {}, icon('LockKeyhole')), h('h2', {}, title), sub ? h('p.vl-sub', {}, sub) : null, ...body));
  }
  passField(placeholder, cls = '') {
    const input = h('input.input.vl-pass', { type: 'password', placeholder, autocomplete: 'off', spellcheck: 'false', class: cls });
    const eye = h('button.vl-eye', { type: 'button', title: 'Mostrar senha', tabindex: '-1' }, icon('Eye'));
    eye.onclick = () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      eye.replaceChildren(icon(show ? 'EyeOff' : 'Eye'));
    };
    return { input, el: h('div.vl-passwrap', {}, input, eye) };
  }

  setupScreen() {
    const p1 = this.passField('Crie uma senha');
    const p2 = this.passField('Repita a senha', 'vl-pass2');
    const hint = h('input.input', { placeholder: 'Dica para lembrar (opcional, fica visível)', maxlength: 80 });
    const meter = h('div.vl-meter', {}, h('i'), h('span'));
    const err = h('p.vl-err');
    const go = h('button.btn.coral.vl-go', {}, icon('ShieldCheck'), 'Criar cofre');
    p1.input.oninput = () => {
      const s = strength(p1.input.value);
      meter.dataset.score = p1.input.value ? s.score : '';
      meter.lastChild.textContent = s.label;
    };
    const submit = async () => {
      const a = p1.input.value;
      err.textContent = '';
      if (a.length < 8) return (err.textContent = 'Use pelo menos 8 caracteres.');
      if (a !== p2.input.value) return (err.textContent = 'As senhas não são iguais.');
      if (hint.value && a.toLowerCase().includes(hint.value.toLowerCase())) return (err.textContent = 'A dica não pode conter a senha.');
      go.disabled = true;
      go.replaceChildren(h('span.spinner'), 'Criando…');
      const { meta, key, recovery } = await createVault(a, hint.value.trim());
      await this.showRecovery(recovery, true);
      await window.shelf.vault.setMeta(meta);
      this.meta = meta;
      await this.unlocked(key);
    };
    go.onclick = submit;
    for (const i of [p1.input, p2.input, hint]) i.addEventListener('keydown', (e) => e.key === 'Enter' && submit());
    setTimeout(() => p1.input.focus(), 60);
    return this.card(
      'Crie o seu cofre',
      'Notas seguras e diário pessoal, criptografados neste computador (AES-256). Ninguém lê sem a senha, nem quem tiver acesso aos arquivos.',
      h('div.vl-form', {}, p1.el, meter, p2.el, hint, err, go),
      h('p.vl-fine', {}, icon('Info'), 'Se esquecer a senha, só a chave de recuperação abre o cofre. Ela será mostrada a seguir.'),
    );
  }

  lockScreen(msg = '') {
    const p = this.passField('Senha do cofre');
    const err = h('p.vl-err', {}, msg);
    const go = h('button.btn.coral.vl-go', {}, icon('LockOpen'), 'Desbloquear');
    const submit = async () => {
      if (!p.input.value) return;
      go.disabled = true;
      go.replaceChildren(h('span.spinner'), 'Abrindo…');
      const key = await openWithPassword(this.meta, p.input.value);
      if (!key) {
        go.disabled = false;
        go.replaceChildren(icon('LockOpen'), 'Desbloquear');
        err.textContent = 'Senha incorreta.';
        p.input.select();
        this.root.querySelector('.vl-card')?.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-8px)' }, { transform: 'translateX(8px)' }, { transform: 'translateX(0)' }], { duration: 260 });
        return;
      }
      await this.unlocked(key);
    };
    go.onclick = submit;
    // not .onkeydown = …: returning false there cancels every other key
    p.input.addEventListener('keydown', (e) => e.key === 'Enter' && submit());
    setTimeout(() => p.input.focus(), 60);
    return this.card(
      'Cofre bloqueado',
      null,
      h('div.vl-form', {}, p.el, this.meta.hint ? h('p.vl-hint', {}, icon('Lightbulb'), 'Dica: ', this.meta.hint) : null, err, go),
      h('button.btn.ghost.sm.vl-forgot', { onclick: () => this.recoverFlow() }, icon('KeyRound'), 'Esqueci a senha'),
    );
  }

  async recoverFlow() {
    const keyIn = h('input.input.vl-reckey', { placeholder: 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX', spellcheck: 'false', autocomplete: 'off' });
    const p1 = this.passField('Nova senha');
    const p2 = this.passField('Repita a nova senha');
    const err = h('p.vl-err');
    const body = h('div.vl-form', {}, h('p.vl-sub', {}, 'Digite a chave de recuperação que você guardou ao criar o cofre e escolha uma nova senha.'), keyIn, p1.el, p2.el, err);
    const r = await modal({
        title: 'Recuperar o cofre',
        icon: 'KeyRound',
        body,
        actions: [
          { label: 'Apagar o cofre…', value: 'wipe', cls: 'ghost danger' },
          { label: 'Cancelar', value: null },
          { label: 'Recuperar', value: 'ok', primary: true },
        ],
    });
    if (r === 'wipe') return this.wipeFlow();
    if (r !== 'ok') return;
    const key = await openWithRecovery(this.meta, keyIn.value);
    if (!key) return toast('Chave de recuperação incorreta.', 'err', 4000);
    if (p1.input.value.length < 8 || p1.input.value !== p2.input.value) return toast('A nova senha precisa ter 8 caracteres e ser igual nos dois campos.', 'err', 4500);
    this.meta = await rewrapPassword(this.meta, key, p1.input.value, '');
    await window.shelf.vault.setMeta(this.meta);
    toast('Senha trocada. O cofre está aberto.');
    await this.unlocked(key);
  }

  async wipeFlow() {
    const r = await confirm('Apagar o cofre?', 'Todas as notas e entradas do diário serão apagadas para sempre. Não há como desfazer.', { ok: 'Apagar tudo', danger: true });
    if (r !== 'ok') return;
    await window.shelf.vault.wipe();
    this.meta = null;
    this.render();
  }

  async showRecovery(recovery, first = false) {
    const ok = h('input', { type: 'checkbox' });
    const keyEl = h('div.vl-key', {}, recovery);
    const body = h(
      'div.vl-recbody',
      {},
      h('p', {}, first ? 'Esta é a sua chave de recuperação. Ela abre o cofre se você esquecer a senha. ' : 'Esta é a sua nova chave de recuperação; a anterior deixou de valer. ', h('b', {}, 'Ela aparece só agora.')),
      keyEl,
      h(
        'div.vl-recact',
        {},
        h('button.btn.raised.sm', { onclick: () => (navigator.clipboard.writeText(recovery), toast('Chave copiada')) }, icon('Copy'), 'Copiar'),
        h('button.btn.raised.sm', { onclick: () => this.saveRecovery(recovery) }, icon('Download'), 'Salvar em arquivo'),
        h('button.btn.raised.sm', { onclick: () => this.printRecovery(recovery) }, icon('Printer'), 'Imprimir'),
      ),
      h('p.vl-fine', {}, icon('Info'), 'Guarde fora deste computador: impressa, no gerenciador de senhas ou num pendrive.'),
      h('label.vl-check', {}, ok, 'Guardei a chave de recuperação'),
    );
    for (;;) {
      await modal({ title: 'Chave de recuperação', icon: 'KeyRound', body, actions: [{ label: 'Continuar', primary: true, value: 'ok' }] });
      if (ok.checked) return;
      toast('Marque “Guardei a chave” depois de guardá-la.', 'info', 3500);
    }
  }
  async saveRecovery(recovery) {
    const p = await window.shelf.dialog.save({ defaultPath: 'InkShelf - chave de recuperação do cofre.txt', filters: [{ name: 'Texto', extensions: ['txt'] }] });
    if (!p) return;
    const text = `InkShelf — chave de recuperação do cofre\r\n\r\n${recovery}\r\n\r\nCriada em ${new Date().toLocaleString('pt-BR')}.\r\nGuarde este arquivo fora do computador (pendrive, papel) e apague esta cópia.\r\n`;
    await window.shelf.file.writeBinary(p, new TextEncoder().encode(text));
    toast('Chave salva');
  }
  printRecovery(recovery) {
    const f = h('iframe', { style: { position: 'fixed', width: '0', height: '0', border: '0' } });
    document.body.append(f);
    f.contentDocument.write(`<html><body style="font-family:sans-serif;padding:40px"><h2>InkShelf — chave de recuperação do cofre</h2><p style="font:600 22px monospace;letter-spacing:2px">${recovery}</p><p>Criada em ${new Date().toLocaleString('pt-BR')}.</p></body></html>`);
    f.contentDocument.close();
    f.contentWindow.focus();
    f.contentWindow.print();
    setTimeout(() => f.remove(), 2000);
  }

  // ---------------- unlock / lock ----------------
  async unlocked(key) {
    this.key = key;
    this.lastAct = Date.now();
    this.items.clear();
    let bad = 0;
    for (const blob of await window.shelf.vault.all()) {
      try {
        this.items.set(blob.id, { id: blob.id, ...(await decryptItem(key, blob.id, blob)) });
      } catch {
        bad++;
      }
    }
    if (bad) toast(`${bad} ${bad === 1 ? 'item não pôde ser aberto (arquivo danificado)' : 'itens não puderam ser abertos (arquivos danificados)'}.`, 'err', 6000);
    window.shelf.vault.protect(true);
    this.cur = this.section === 'notes' ? this.notes()[0]?.id || null : null;
    if (this.section === 'diary') this.openDay(dayKey());
    else this.render();
  }

  lock(auto = false) {
    if (!this.key) return;
    this.saveCurrent(true);
    this.editor?.destroy();
    this.editor = null;
    this.key = null;
    this.items.clear();
    this.cur = null;
    this.query = '';
    window.shelf.vault.protect(false);
    this.root.replaceChildren(this.lockScreen(auto ? 'Bloqueado por inatividade.' : ''));
  }

  // ---------------- saving ----------------
  async persist(it) {
    const { id, ...data } = it;
    await window.shelf.vault.put(id, await encryptItem(this.key, id, data));
  }
  /** Writes the item being edited (now, when `sync`, before the key is dropped). */
  saveCurrent(sync = false) {
    const it = this.cur && this.items.get(this.cur);
    if (!it || !this.editor || !this.key || !this.pending) return;
    this.pending = false;
    const html = this.editor.getHTML();
    it.html = html;
    it.text = plain(html);
    it.updated = Date.now();
    const blank = !it.text && !it.title && !it.mood;
    const key = this.key;
    // an empty journal page is not kept (it stays in memory while it is on screen)
    if (blank && it.type === 'diary') {
      window.shelf.vault.remove(it.id);
      if (!sync) this.refreshSide();
      return;
    }
    const { id, ...data } = it;
    const job = encryptItem(key, id, data).then((b) => window.shelf.vault.put(id, b));
    if (!sync) job.then(() => this.refreshSide());
  }

  // ---------------- unlocked shell ----------------
  shell() {
    const seg = h(
      'div.seg.vl-seg',
      {},
      h('button', { class: this.section === 'diary' ? 'on' : '', onclick: () => this.switchSection('diary') }, icon('BookHeart'), 'Diário'),
      h('button', { class: this.section === 'notes' ? 'on' : '', onclick: () => this.switchSection('notes') }, icon('NotebookPen'), 'Notas'),
    );
    const search = h('input.input.vl-search', { placeholder: this.section === 'diary' ? 'Buscar no diário' : 'Buscar nas notas', value: this.query, type: 'search' });
    search.oninput = () => {
      this.query = search.value;
      this.refreshSide();
    };
    this.sideEl = h('div.vl-list');
    const head = h(
      'div.vl-top',
      {},
      seg,
      h('div.vl-topact', {},
        h('button.icon-btn.sm', { title: 'Opções do cofre', onclick: (e) => this.optionsMenu(e.currentTarget) }, icon('Settings2')),
        h('button.btn.sm.raised.vl-lockbtn', { title: 'Bloquear o cofre (Ctrl+L)', onclick: () => this.lock() }, icon('Lock'), 'Bloquear'),
      ),
    );
    const side = h(
      'aside.vl-side',
      {},
      this.section === 'diary' ? (this.calEl = h('div.vl-cal')) : h('button.btn.coral.vl-new', { onclick: () => this.newNote() }, icon('Plus'), 'Nova nota'),
      search,
      this.sideEl,
    );
    this.mainEl = h('section.vl-main');
    this.renderMain();
    this.refreshSide();
    const el = h('div.vl-shell', {}, head, h('div.vl-body', {}, side, this.mainEl));
    el.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        this.lock();
      }
    });
    return el;
  }

  switchSection(s) {
    if (s === this.section) return;
    this.saveCurrent();
    this.section = s;
    this.query = '';
    this.cur = null;
    if (s === 'diary') return this.openDay(dayKey());
    const first = this.notes()[0];
    this.cur = first?.id || null;
    this.render();
  }

  diary() {
    return [...this.items.values()].filter((i) => i.type === 'diary').sort((a, b) => b.date.localeCompare(a.date));
  }
  notes() {
    return [...this.items.values()].filter((i) => i.type === 'note').sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updated - a.updated);
  }
  matches(it) {
    if (!this.query.trim()) return true;
    const q = fold(this.query.trim());
    return fold(`${it.title || ''} ${it.text || ''}`).includes(q);
  }

  refreshSide() {
    if (!this.sideEl) return;
    if (this.section === 'diary') this.renderCalendar();
    const list = (this.section === 'diary' ? this.diary() : this.notes()).filter((i) => this.matches(i));
    const rows = [];
    let lastMonth = '';
    for (const it of list) {
      if (it.type === 'diary') {
        const m = it.date.slice(0, 7);
        if (m !== lastMonth) {
          lastMonth = m;
          const d = parseDay(it.date);
          rows.push(h('div.vl-group', {}, `${MONTHS[d.getMonth()]} ${d.getFullYear()}`));
        }
      }
      const mood = moodOf(it.mood);
      const d = it.type === 'diary' ? parseDay(it.date) : null;
      rows.push(
        h(
          'button.vl-row',
          { class: it.id === this.cur ? 'on' : '', onclick: () => (it.type === 'diary' ? this.openDay(it.date) : this.openNote(it.id)) },
          d ? h('div.vl-day', {}, h('b', {}, d.getDate()), h('span', {}, WEEKDAYS[d.getDay()].slice(0, 3))) : it.pinned ? h('span.vl-pin', {}, icon('Pin')) : null,
          h('div.vl-rowtxt', {}, h('div.vl-rowtitle', {}, it.title || (it.type === 'note' ? 'Sem título' : (it.text || '').slice(0, 60) || 'Entrada')), h('div.vl-rowsub', {}, it.type === 'note' ? (it.text || '').slice(0, 80) || 'Nota vazia' : it.title ? (it.text || '').slice(0, 70) : `${words(it.text || '')} palavras`)),
          mood ? h('span.vl-moodpip', { style: { color: mood.color }, title: mood.label }, icon(mood.icon)) : null,
        ),
      );
    }
    if (!list.length) rows.push(h('div.vl-none', {}, this.query ? 'Nada encontrado.' : this.section === 'diary' ? 'Nenhuma entrada ainda. Escreva sobre hoje!' : 'Nenhuma nota ainda.'));
    this.sideEl.replaceChildren(...rows);
  }

  renderCalendar() {
    const cal = this.calEl;
    if (!cal) return;
    const y = this.month.getFullYear();
    const m = this.month.getMonth();
    const byDay = new Map(this.diary().map((i) => [i.date, i]));
    const first = new Date(y, m, 1).getDay();
    const days = new Date(y, m + 1, 0).getDate();
    const today = dayKey();
    const curDate = this.items.get(this.cur)?.date;
    const cells = [];
    for (let i = 0; i < first; i++) cells.push(h('span'));
    for (let d = 1; d <= days; d++) {
      const k = `${y}-${pad(m + 1)}-${pad(d)}`;
      const e = byDay.get(k);
      const mood = e && moodOf(e.mood);
      const future = k > today;
      cells.push(
        h(
          'button.vl-cday',
          {
            class: [e ? 'has' : '', k === today ? 'today' : '', k === curDate ? 'on' : '', future ? 'future' : ''].filter(Boolean).join(' '),
            style: mood ? { '--mood': mood.color } : null,
            title: e ? `${longDate(k)}${mood ? ' · ' + mood.label : ''}` : longDate(k),
            disabled: future,
            onclick: () => this.openDay(k),
          },
          d,
        ),
      );
    }
    const n = streak([...byDay.keys()]);
    const step = (delta) => {
      this.month = new Date(y, m + delta, 1);
      this.renderCalendar();
    };
    cal.replaceChildren(
      h('div.vl-calhead', {},
        h('button.icon-btn.sm', { title: 'Mês anterior', onclick: () => step(-1) }, icon('ChevronLeft')),
        h('b', {}, `${MONTHS[m]} ${y}`),
        h('button.icon-btn.sm', { title: 'Próximo mês', onclick: () => step(1), disabled: y === new Date().getFullYear() && m === new Date().getMonth() }, icon('ChevronRight')),
      ),
      h('div.vl-calgrid.wd', {}, ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((x) => h('span', {}, x))),
      h('div.vl-calgrid', {}, cells),
      h('div.vl-calfoot', {},
        h('button.btn.sm.raised', { onclick: () => ((this.month = new Date(new Date().getFullYear(), new Date().getMonth(), 1)), this.openDay(today)) }, icon('PenLine'), 'Hoje'),
        n ? h('span.vl-streak', { title: 'Dias seguidos escrevendo' }, icon('Flame'), `${n} ${n === 1 ? 'dia' : 'dias'}`) : null,
      ),
    );
  }

  // ---------------- opening items ----------------
  openDay(k) {
    this.saveCurrent();
    let it = this.diary().find((i) => i.date === k);
    if (!it) {
      // a new page exists only in memory until something is written in it
      const id = crypto.randomUUID();
      it = { id, type: 'diary', date: k, title: '', html: '', text: '', mood: 0, created: Date.now(), updated: Date.now() };
      this.items.set(id, it);
    }
    this.cur = it.id;
    const d = parseDay(k);
    this.month = new Date(d.getFullYear(), d.getMonth(), 1);
    if (this.section !== 'diary') this.section = 'diary';
    this.render();
  }
  openNote(id) {
    this.saveCurrent();
    this.cur = id;
    this.render();
  }
  async newNote() {
    this.saveCurrent();
    const id = crypto.randomUUID();
    const it = { id, type: 'note', title: '', html: '', text: '', pinned: false, created: Date.now(), updated: Date.now() };
    this.items.set(id, it);
    await this.persist(it);
    this.cur = id;
    this.render();
    setTimeout(() => this.mainEl.querySelector('.vl-title')?.focus(), 50);
  }

  renderMain() {
    this.editor?.destroy();
    this.editor = null;
    this.pending = false;
    // forget pages left blank
    for (const i of [...this.items.values()]) if (i.type === 'diary' && i.id !== this.cur && !i.text && !i.title && !i.mood) this.items.delete(i.id);
    const it = this.items.get(this.cur);
    if (!it) {
      this.mainEl.replaceChildren(h('div.vl-empty', {}, icon(this.section === 'diary' ? 'BookHeart' : 'NotebookPen'), h('p', {}, this.section === 'diary' ? 'Escolha um dia no calendário.' : 'Crie uma nota para guardar senhas, ideias e o que mais for só seu.'), this.section === 'notes' ? h('button.btn.coral', { onclick: () => this.newNote() }, icon('Plus'), 'Nova nota') : null));
      return;
    }
    const changed = () => {
      this.pending = true;
      this.saveSoon();
    };
    const title = h('input.vl-title', { value: it.title || '', placeholder: it.type === 'note' ? 'Título da nota' : 'Título (opcional)', maxlength: 160 });
    title.oninput = () => {
      it.title = title.value;
      changed();
    };
    title.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === 'ArrowDown') {
        e.preventDefault();
        if (!this.editor) return;
        this.editor.view.focus(); // focus now, so the next key already lands in the text
        this.editor.commands.setTextSelection(1);
      }
    };
    const headBits = [];
    if (it.type === 'diary') {
      headBits.push(h('div.vl-date', {}, icon('CalendarDays'), longDate(it.date)));
      const moods = h('div.vl-moods', {}, h('span.vl-moodq', {}, 'Como você está?'), MOODS.map((md) => {
        const b = h('button.vl-mood', { class: it.mood === md.v ? 'on' : '', title: md.label, style: { '--mood': md.color }, onclick: () => {
          it.mood = it.mood === md.v ? 0 : md.v;
          moods.querySelectorAll('.vl-mood').forEach((x) => x.classList.toggle('on', x === b && !!it.mood));
          changed();
        } }, icon(md.icon), h('span', {}, md.label));
        return b;
      }));
      headBits.push(moods);
    }
    const tools = this.toolbar();
    const host = h('div.vl-editor');
    const count = h('span.vl-count');
    const status = h('span.vl-saved', {}, icon('ShieldCheck'), 'Criptografado');
    const more = h('button.icon-btn.sm', { title: 'Mais', onclick: (e) => this.itemMenu(e.currentTarget, it) }, icon('Ellipsis'));
    const pin = it.type === 'note' ? h('button.icon-btn.sm', { title: it.pinned ? 'Desafixar' : 'Fixar no topo', class: it.pinned ? 'on' : '', onclick: async () => {
      it.pinned = !it.pinned;
      await this.persist(it);
      this.render();
    } }, icon(it.pinned ? 'PinOff' : 'Pin')) : null;
    const onThisDay = it.type === 'diary' ? this.onThisDay(it.date) : null;
    this.mainEl.replaceChildren(
      h('div.vl-doc', {},
        h('div.vl-dochead', {}, h('div.vl-dochead-l', {}, ...headBits), h('div.vl-dochead-r', {}, pin, more)),
        onThisDay,
        title,
        tools,
        host,
      ),
      h('div.vl-foot', {}, status, count),
    );
    const prompt = PROMPTS[(parseInt((it.date || '').replace(/-/g, ''), 10) || it.created) % PROMPTS.length];
    this.editor = new Editor({
      element: host,
      extensions: [
        StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: false, autolink: true } }),
        Highlight,
        TaskList,
        TaskItem.configure({ nested: true }),
        Placeholder.configure({ placeholder: it.type === 'diary' ? prompt : 'Escreva aqui…' }),
      ],
      content: it.html || '',
      editorProps: { attributes: { class: 'vl-prose', spellcheck: 'true' } },
      onUpdate: () => {
        changed();
        updCount();
      },
      onSelectionUpdate: () => this.syncTools(tools),
      onTransonClick: () => this.syncTools(tools),
    });
    const updCount = () => {
      const n = words(this.editor.state.doc.textContent);
      count.textContent = `${n} ${n === 1 ? 'palavra' : 'palavras'}`;
    };
    updCount();
    if (it.type === 'diary' && !it.text) setTimeout(() => this.editor?.commands.focus('end'), 50);
  }

  onThisDay(k) {
    const md = k.slice(5);
    const y = +k.slice(0, 4);
    const past = this.diary().filter((i) => i.date.slice(5) === md && +i.date.slice(0, 4) < y && (i.text || i.title));
    if (!past.length) return null;
    return h('div.vl-otd', {}, h('b', {}, icon('History'), 'Neste dia'), past.map((p) => {
      const ago = y - +p.date.slice(0, 4);
      return h('button.vl-otd-item', { onclick: () => this.openDay(p.date) }, h('span', {}, ago === 1 ? 'Há 1 ano' : `Há ${ago} anos`), (p.title || p.text || '').slice(0, 90));
    }));
  }

  toolbar() {
    const b = (name, title, cmd, active) => {
      const el = h('button.vl-tool', { title, onmousedown: (e) => e.preventDefault(), onclick: () => cmd(this.editor.chain().focus()).run() }, icon(name));
      el._active = active;
      return el;
    };
    return h(
      'div.vl-tools',
      {},
      b('Bold', 'Negrito (Ctrl+B)', (c) => c.toggleBold(), (e) => e.isActive('bold')),
      b('Italic', 'Itálico (Ctrl+I)', (c) => c.toggleItalic(), (e) => e.isActive('italic')),
      b('Underline', 'Sublinhado (Ctrl+U)', (c) => c.toggleUnderline(), (e) => e.isActive('underline')),
      b('Strikethrough', 'Tachado', (c) => c.toggleStrike(), (e) => e.isActive('strike')),
      b('Highlighter', 'Marca-texto', (c) => c.toggleHighlight(), (e) => e.isActive('highlight')),
      h('i.vl-sep'),
      b('Heading2', 'Título', (c) => c.toggleHeading({ level: 2 }), (e) => e.isActive('heading', { level: 2 })),
      b('List', 'Lista', (c) => c.toggleBulletList(), (e) => e.isActive('bulletList')),
      b('ListOrdered', 'Lista numerada', (c) => c.toggleOrderedList(), (e) => e.isActive('orderedList')),
      b('ListChecks', 'Lista de tarefas', (c) => c.toggleTaskList(), (e) => e.isActive('taskList')),
      b('Quote', 'Citação', (c) => c.toggleBlockquote(), (e) => e.isActive('blockquote')),
      h('i.vl-sep'),
      b('Undo2', 'Desfazer (Ctrl+Z)', (c) => c.undo(), () => false),
      b('Redo2', 'Refazer (Ctrl+Y)', (c) => c.redo(), () => false),
    );
  }
  syncTools(bar) {
    if (!this.editor) return;
    for (const el of bar.querySelectorAll('.vl-tool')) el.classList.toggle('on', !!el._active?.(this.editor));
  }

  itemMenu(anchor, it) {
    showMenu(anchor, [
      { label: 'Exportar como Markdown…', icon: 'FileDown', onClick: () => this.exportItem(it) },
      { label: 'Copiar texto', icon: 'Copy', onClick: () => (navigator.clipboard.writeText(this.editor?.getText() || it.text || ''), toast('Texto copiado')) },
      { sep: true },
      { label: it.type === 'diary' ? 'Apagar esta entrada' : 'Apagar esta nota', icon: 'Trash2', danger: true, onClick: () => this.removeItem(it) },
    ], { align: 'end' });
  }
  async removeItem(it) {
    const r = await confirm(it.type === 'diary' ? 'Apagar a entrada?' : 'Apagar a nota?', 'Ela será apagada para sempre.', { ok: 'Apagar', danger: true });
    if (r !== 'ok') return;
    this.pending = false;
    this.items.delete(it.id);
    await window.shelf.vault.remove(it.id);
    this.cur = it.type === 'note' ? this.notes()[0]?.id || null : null;
    if (it.type === 'diary') return this.openDay(dayKey());
    this.render();
  }
  async exportItem(it) {
    this.saveCurrent();
    const { htmlToMd } = await import('../editor/markdown.js');
    const name = (it.type === 'diary' ? `Diário ${it.date}` + (it.title ? ` - ${it.title}` : '') : it.title || 'Nota').replace(/[\\/:*?"<>|]+/g, ' ').trim();
    const ok = await confirm('Exportar sem criptografia?', 'O arquivo Markdown fica legível por qualquer pessoa com acesso a ele.', { ok: 'Exportar' });
    if (ok !== 'ok') return;
    const p = await window.shelf.dialog.save({ defaultPath: name + '.md', filters: [{ name: 'Markdown', extensions: ['md'] }] });
    if (!p) return;
    const head = it.type === 'diary' ? `# ${longDate(it.date)}${it.title ? ` — ${it.title}` : ''}\n\n${it.mood ? `*Humor: ${moodOf(it.mood).label}*\n\n` : ''}` : `# ${it.title || 'Nota'}\n\n`;
    await window.shelf.file.writeBinary(p, new TextEncoder().encode(head + htmlToMd(this.editor?.getHTML() || it.html || '')));
    toast('Exportado');
  }

  optionsMenu(anchor) {
    const c = vaultCfg();
    const set = (patch) => setSetting({ vault: { ...vaultCfg(), ...patch } });
    showMenu(anchor, [
      { header: 'Bloquear automaticamente' },
      ...[1, 5, 15, 30, 0].map((m) => ({ label: m ? `Após ${m} min sem uso` : 'Nunca', icon: c.lockMin === m ? 'Check' : 'Dot', onClick: () => set({ lockMin: m }) })),
      { label: 'Ao minimizar a janela', icon: c.lockOnHide ? 'Check' : 'Dot', onClick: () => set({ lockOnHide: !c.lockOnHide }) },
      { sep: true },
      { label: 'Trocar a senha…', icon: 'KeyRound', onClick: () => this.changePassword() },
      { label: 'Gerar nova chave de recuperação…', icon: 'RefreshCw', onClick: () => this.newRecovery() },
    ], { align: 'end' });
  }
  async changePassword() {
    const cur = this.passField('Senha atual');
    const p1 = this.passField('Nova senha');
    const p2 = this.passField('Repita a nova senha');
    const hint = h('input.input', { placeholder: 'Nova dica (opcional)', maxlength: 80, value: '' });
    const r = await modal({ title: 'Trocar a senha', icon: 'KeyRound', body: h('div.vl-form', {}, cur.el, p1.el, p2.el, hint), actions: [{ label: 'Cancelar', value: null }, { label: 'Trocar', primary: true, value: 'ok' }] });
    if (r !== 'ok') return;
    if (!(await openWithPassword(this.meta, cur.input.value))) return toast('A senha atual está incorreta.', 'err', 4000);
    if (p1.input.value.length < 8 || p1.input.value !== p2.input.value) return toast('A nova senha precisa ter 8 caracteres e ser igual nos dois campos.', 'err', 4500);
    if (hint.value && p1.input.value.toLowerCase().includes(hint.value.toLowerCase())) return toast('A dica não pode conter a senha.', 'err', 4000);
    this.meta = await rewrapPassword(this.meta, this.key, p1.input.value, hint.value.trim());
    await window.shelf.vault.setMeta(this.meta);
    toast('Senha trocada');
  }
  async newRecovery() {
    const r = await confirm('Gerar nova chave de recuperação?', 'A chave anterior deixa de abrir o cofre.', { ok: 'Gerar' });
    if (r !== 'ok') return;
    const { meta, recovery } = await rewrapRecovery(this.meta, this.key);
    await this.showRecovery(recovery);
    await window.shelf.vault.setMeta(meta);
    this.meta = meta;
  }
}
