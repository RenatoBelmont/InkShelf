import { h, icon, toast, fmtDate } from '../ui/ui.js';
import { state } from '../lib/state.js';
import { actions } from '../lib/actions.js';
import { displayTitle } from './books.js';
import { kindOf, isTransient, BILL_LABEL, billStatus, fmtDay, fmtMoney } from '../lib/kinds.js';
import { copyLine } from './hub.js';

const BILL_ICON = { boleto: 'Barcode', nf: 'ReceiptText', comprovante: 'BadgeCheck', fatura: 'CreditCard' };
const GROUPS = [
  ['overdue', 'Vencidas', 'TriangleAlert'],
  ['soon', 'Vencendo', 'AlarmClock'],
  ['open', 'A vencer', 'CalendarClock'],
  ['none', 'Notas e sem vencimento', 'ReceiptText'],
  ['paid', 'Pagas e comprovantes', 'CircleCheck'],
];

/** Bills: boletos, notas fiscais, faturas e comprovantes, by due date. */
export function renderBills(el, hub) {
  hub.pageWantsLibrary = true; // paid/unpaid and new files redraw the page
  const bills = state.items.filter((i) => !i.hidden && kindOf(i) === 'bill' && !isTransient(i, state.settings));
  const withStatus = bills.map((it) => ({ it, st: billStatus(it) }));
  const sum = (list) => list.reduce((t, x) => t + (x.it.bill?.amount || 0), 0);
  const pending = withStatus.filter((x) => ['overdue', 'soon', 'open'].includes(x.st.state));
  const overdue = withStatus.filter((x) => x.st.state === 'overdue');
  const month = new Date().toISOString().slice(0, 7);
  const thisMonth = pending.filter((x) => x.it.bill?.due?.startsWith(month));

  const tile = (label, value, sub, cls) => h('div.bl-tile', { class: cls || '' }, h('small', {}, label), h('b', {}, value), sub ? h('span', {}, sub) : null);
  const head = h(
    'div.sv-head',
    {},
    h('div', {}, h('h2', {}, 'Contas'), h('p', {}, 'Boletos, faturas, notas fiscais e comprovantes que o InkShelf reconheceu. O vencimento e o valor são lidos do próprio arquivo.')),
  );
  if (!bills.length) {
    el.replaceChildren(
      head,
      h(
        'div.sv-empty',
        {},
        icon('Receipt'),
        h('h3', {}, 'Nenhuma conta por aqui'),
        h('p', {}, 'Quando você abrir ou importar um boleto, fatura, nota fiscal ou comprovante em PDF, ele aparece aqui com o vencimento e o valor. Se algum arquivo estiver no lugar errado, clique nele com o botão direito e use “Mover para…”.'),
      ),
    );
    return;
  }
  const tiles = h(
    'div.bl-tiles',
    {},
    tile('A pagar', fmtMoney(sum(pending)) || 'R$ 0,00', `${pending.length} ${pending.length === 1 ? 'conta' : 'contas'}`),
    tile('Vencidas', String(overdue.length), overdue.length ? fmtMoney(sum(overdue)) : 'nenhuma', overdue.length ? 'bad' : 'ok'),
    tile('Vencem este mês', fmtMoney(sum(thisMonth)) || 'R$ 0,00', `${thisMonth.length} ${thisMonth.length === 1 ? 'conta' : 'contas'}`),
  );
  const order = (a, b) => (a.it.bill?.due || '9999').localeCompare(b.it.bill?.due || '9999') || (b.it.mtime || 0) - (a.it.mtime || 0);
  const sections = GROUPS.map(([id, label, ic]) => {
    const list = withStatus.filter((x) => x.st.state === id).sort(id === 'paid' || id === 'none' ? (a, b) => (b.it.mtime || 0) - (a.it.mtime || 0) : order);
    if (!list.length) return null;
    return h('section.bl-group', { class: id }, h('h3', {}, icon(ic), label, h('span.count', {}, list.length)), list.map(({ it, st }) => billRow(it, st, hub)));
  });
  el.replaceChildren(head, tiles, ...sections.filter(Boolean));
}

function billRow(it, st, hub) {
  const b = it.bill || {};
  const sub = b.due ? `Vence ${fmtDay(b.due)}` : b.issued ? `Emitida ${fmtDay(b.issued)}` : b.paidOn ? `Pago ${fmtDay(b.paidOn)}` : `Arquivo de ${fmtDate(it.mtime)}`;
  return h(
    'div.bill-row',
    {
      class: (hub.selected === it.id ? 'sel ' : '') + st.state,
      dataset: { id: it.id },
      onclick: () => hub.select(it.id),
      ondblclick: () => actions.openItem(it),
      oncontextmenu: (e) => (e.preventDefault(), hub.contextMenu(it, e)),
    },
    h('span.bill-ico', { class: b.type || '' }, icon(BILL_ICON[b.type] || 'Receipt')),
    h('div.br-title', {}, h('b', {}, displayTitle(it)), h('small', {}, `${BILL_LABEL[b.type] || 'Conta'} · ${sub}`)),
    h('span.bill-state', { class: st.state }, st.label),
    h('b.br-amount', {}, b.amount != null ? fmtMoney(b.amount) : '—'),
    h(
      'div.br-actions',
      {},
      b.line ? h('button.icon-btn.sm', { title: 'Copiar linha digitável', onclick: (e) => (e.stopPropagation(), copyLine(it)) }, icon('Barcode')) : null,
      b.type !== 'comprovante'
        ? h(
            'button.icon-btn.sm.paid-btn',
            {
              class: it.paid ? 'on' : '',
              title: it.paid ? 'Marcar como não paga' : 'Marcar como paga',
              onclick: (e) => {
                e.stopPropagation();
                window.shelf.library.update(it.id, { paid: !it.paid }).then(() => toast(it.paid ? 'Marcada como não paga' : 'Conta paga'));
              },
            },
            icon(it.paid ? 'CircleCheck' : 'Circle'),
          )
        : null,
      h('button.icon-btn.sm', { title: 'Abrir', onclick: (e) => (e.stopPropagation(), actions.openItem(it)) }, icon('Eye')),
    ),
  );
}
