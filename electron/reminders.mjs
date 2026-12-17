import { Notification } from 'electron';

/**
 * Bill reminders: a Windows notification when a bill is about to fall due or
 * is overdue, at most once a day per bill. Runs in the main process, so it
 * works while the window is closed to the tray.
 */
const DAY = 86400000;
const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const daysTo = (iso) => {
  const d = new Date();
  return Math.round((Date.parse(iso) - Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / DAY);
};
const money = (v) => (v == null ? '' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const kindOf = (it) => it.kindManual || it.kindAuto || (it.type === 'epub' ? 'book' : 'doc');

export class Reminders {
  constructor({ library, settings, icon, onOpen }) {
    this.library = library;
    this.settings = settings;
    this.icon = icon;
    this.onOpen = onOpen;
    this.timer = null;
  }

  start() {
    clearInterval(this.timer);
    setTimeout(() => this.check(), 20000);
    this.timer = setInterval(() => this.check(), 60 * 60 * 1000);
  }

  /** Bills that need attention now: [{ it, days }]. */
  due() {
    const ahead = this.settings.get('remindDays') ?? 3;
    const keepOpened = this.settings.get('keepOpened');
    return Object.values(this.library.items)
      .filter((it) => !it.hidden && kindOf(it) === 'bill' && !it.paid && it.bill?.due && it.bill.type !== 'comprovante')
      .filter((it) => it.source !== 'opened' || keepOpened)
      .map((it) => ({ it, days: daysTo(it.bill.due) }))
      .filter((x) => x.days <= ahead && x.days >= -30)
      .sort((a, b) => a.days - b.days);
  }

  check({ force = false } = {}) {
    if (this.settings.get('billReminders') === false || this.settings.get('features')?.bills === false || !Notification.isSupported()) return [];
    const today = todayKey();
    const sent = { ...(this.settings.get('reminded') || {}) };
    const list = this.due().filter((x) => force || sent[x.it.id] !== today);
    if (!list.length) return [];
    for (const x of list) sent[x.it.id] = today;
    this.settings.set('reminded', sent);
    const when = (d) => (d < 0 ? (d === -1 ? 'venceu ontem' : `venceu há ${-d} dias`) : d === 0 ? 'vence hoje' : d === 1 ? 'vence amanhã' : `vence em ${d} dias`);
    const name = (it) => it.title || it.name;
    let title;
    let body;
    if (list.length === 1) {
      const { it, days } = list[0];
      title = days < 0 ? 'Conta vencida' : 'Conta para pagar';
      body = `${name(it)} ${when(days)}${it.bill.amount != null ? ` · ${money(it.bill.amount)}` : ''}`;
    } else {
      const overdue = list.filter((x) => x.days < 0).length;
      const total = list.reduce((t, x) => t + (x.it.bill.amount || 0), 0);
      title = `${list.length} contas precisam de atenção`;
      body = `${overdue ? `${overdue} vencida${overdue > 1 ? 's' : ''}. ` : ''}${list
        .slice(0, 3)
        .map((x) => `${name(x.it)} (${when(x.days)})`)
        .join(', ')}${list.length > 3 ? '…' : ''}${total ? ` · total ${money(total)}` : ''}`;
    }
    const n = new Notification({ title, body, icon: this.icon, silent: false });
    n.on('click', () => this.onOpen?.());
    n.show();
    return list;
  }
}
