// Books, documents and bills: how the shelf sorts what it holds.
// (KIND_VERSION matches electron/classify.mjs: raising it re-reads every file.)
export const KIND_VERSION = 1;

export const KINDS = {
  book: { label: 'Livro', area: 'Estante', icon: 'BookOpen' },
  doc: { label: 'Documento', area: 'Documentos', icon: 'FileText' },
  bill: { label: 'Conta', area: 'Contas', icon: 'Receipt' },
};

export const BILL_LABEL = { boleto: 'Boleto', nf: 'Nota fiscal', comprovante: 'Comprovante', fatura: 'Fatura' };

/** What an item is: the user's choice, else what the file looks like. */
export function kindOf(it) {
  if (!it) return 'doc';
  if (it.kindManual) return it.kindManual;
  if (it.kindAuto) return it.kindAuto;
  // not read yet: a fair guess until it is
  if (it.type === 'epub' || it.type === 'comic') return 'book';
  if (it.type === 'pdf') return it.pages >= 100 ? 'book' : 'doc';
  return 'doc';
}

/** Documents and bills opened in passing (Abrir com…) stay in Recentes only. */
export function isTransient(it, settings) {
  return it.source === 'opened' && kindOf(it) !== 'book' && !settings.keepOpened;
}

const DAY = 86400000;
const today = () => {
  const d = new Date();
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
};

/** Bill status: { state: 'paid' | 'overdue' | 'soon' | 'open' | 'none', days, label }. */
export function billStatus(it) {
  const b = it.bill || {};
  if (b.type === 'comprovante') return { state: 'paid', label: 'Comprovante' };
  if (it.paid) return { state: 'paid', label: 'Paga' };
  if (b.type === 'nf' && !b.due) return { state: 'none', label: 'Nota fiscal' };
  if (!b.due) return { state: 'none', label: 'Sem vencimento' };
  const days = Math.round((Date.parse(b.due) - today()) / DAY);
  if (days < 0) return { state: 'overdue', days, label: days === -1 ? 'Venceu ontem' : `Vencida há ${-days} dias` };
  if (days === 0) return { state: 'soon', days, label: 'Vence hoje' };
  if (days <= 5) return { state: 'soon', days, label: days === 1 ? 'Vence amanhã' : `Vence em ${days} dias` };
  return { state: 'open', days, label: `Em ${days} dias` };
}

export const fmtDay = (isoDay) => (isoDay ? new Date(isoDay + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }).replace('.', '') : '');
export const fmtMoney = (v) => (v == null ? '' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
