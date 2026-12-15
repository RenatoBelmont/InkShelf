/**
 * Tells books, bills and everyday documents apart from a file's own text, so
 * the shelf can keep each in its place. Everything runs locally.
 *
 *   classify({ type, text, pages, outline, size, story }) →
 *     { kindAuto: 'book' | 'doc' | 'bill', bill: { type, due, amount, line } | null }
 */
export const KIND_VERSION = 1;

const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** "Módulo 10" check digit of a boleto field. */
function mod10(digits) {
  let sum = 0;
  let w = 2;
  for (let i = digits.length - 1; i >= 0; i--) {
    let p = Number(digits[i]) * w;
    if (p > 9) p = Math.floor(p / 10) + (p % 10);
    sum += p;
    w = w === 2 ? 1 : 2;
  }
  return (10 - (sum % 10)) % 10;
}

const DAY = 86400000;
const iso = (t) => new Date(t).toISOString().slice(0, 10);

/** Due date from a boleto's "fator de vencimento" (the count restarted at 1000 on 22/02/2025). */
function dueFromFactor(f, ref) {
  if (!f) return null;
  const a = Date.UTC(1997, 9, 7) + f * DAY;
  const b = Date.UTC(2025, 1, 22) + (f - 1000) * DAY;
  return iso(f >= 1000 && Math.abs(b - ref) < Math.abs(a - ref) ? b : a);
}

/** Bank boleto (47 digits) or utility/tax bill (48 digits, starting with 8). */
function findLine(text, ref) {
  const bank = /(\d{5})[.\s]?(\d{5})\s*(\d{5})[.\s]?(\d{6})\s*(\d{5})[.\s]?(\d{6})\s*(\d)\s*(\d{14})/g;
  for (const m of text.matchAll(bank)) {
    const [, a, b, c, d, e, f, , tail] = m;
    const f1 = a + b;
    const f2 = c + d;
    const f3 = e + f;
    if (mod10(f1.slice(0, 9)) !== Number(f1[9]) || mod10(f2.slice(0, 10)) !== Number(f2[10]) || mod10(f3.slice(0, 10)) !== Number(f3[10])) continue;
    const digits = m.slice(1).join('');
    const value = Number(tail.slice(4)) / 100;
    return {
      line: `${a}.${b} ${c}.${d} ${e}.${f} ${m[7]} ${tail}`,
      digits,
      due: dueFromFactor(Number(tail.slice(0, 4)), ref),
      amount: value > 0 ? value : null,
    };
  }
  const util = /(8\d{10})[-\s]?(\d)\s*(\d{11})[-\s]?(\d)\s*(\d{11})[-\s]?(\d)\s*(\d{11})[-\s]?(\d)/g;
  for (const m of text.matchAll(util)) {
    const barcode = m[1] + m[3] + m[5] + m[7];
    const value = '68'.includes(barcode[2]) ? Number(barcode.slice(4, 15)) / 100 : 0;
    return {
      line: `${m[1]}-${m[2]} ${m[3]}-${m[4]} ${m[5]}-${m[6]} ${m[7]}-${m[8]}`,
      digits: m.slice(1).join(''),
      due: null,
      amount: value > 0 ? value : null,
    };
  }
  return null;
}

const money = (s) => Number(s.replace(/\./g, '').replace(',', '.'));
const date = (d, m, y) => {
  const t = Date.UTC(Number(y), Number(m) - 1, Number(d));
  return Number.isFinite(t) && Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31 ? iso(t) : null;
};

function firstDate(text, labels) {
  const re = new RegExp(`(?:${labels})[^0-9]{0,40}(\\d{2})[/.-](\\d{2})[/.-](\\d{4})`, 'i');
  const m = re.exec(text);
  return m ? date(m[1], m[2], m[3]) : null;
}

function firstMoney(text, labels) {
  const re = new RegExp(`(?:${labels})[^0-9]{0,40}?(?:R\\$\\s*)?(\\d{1,3}(?:\\.\\d{3})*,\\d{2})`, 'i');
  const m = re.exec(text);
  return m ? money(m[1]) : null;
}

/** Bills: boleto, nota fiscal, comprovante, fatura. */
export function detectBill(raw, ref = Date.now()) {
  const text = raw.replace(/\s+/g, ' ');
  const f = fold(text);
  const line = findLine(text, ref);
  let type = null;
  if (/comprovante (de )?(pagamento|transferencia|pix|deposito|agendamento)|comprovante do pix|transferencia (pix )?(realizada|efetuada|enviada)|pix (enviado|realizado)/.test(f)) type = 'comprovante';
  else if (/\bdanfe\b|documento auxiliar da nota fiscal|nota fiscal (eletronica|de servicos?)|nfs-?e\b|chave de acesso/.test(f) && /nota fiscal|danfe|nfs-?e/.test(f)) type = 'nf';
  else if (line || (/vencimento/.test(f) && /(beneficiario|cedente|sacado|pagador)/.test(f) && /(nosso numero|linha digitavel|codigo de barras|autenticacao mecanica|ficha de compensacao)/.test(f))) type = 'boleto';
  else if (/\bfatura\b/.test(f) && /(vencimento|total a pagar|valor a pagar|pagamento minimo)/.test(f)) type = 'fatura';
  if (!type) return null;
  const bill = { type, due: null, amount: null, line: null };
  if (type === 'boleto' || type === 'fatura') {
    bill.line = line?.line || null;
    bill.due = firstDate(text, 'vencimento|vence em|data de vencimento') || line?.due || null;
    bill.amount = line?.amount ?? firstMoney(text, 'valor do documento|valor cobrado|total a pagar|valor a pagar|valor total|\\(=\\) valor|valor');
  } else if (type === 'nf') {
    bill.due = firstDate(text, 'vencimento');
    bill.issued = firstDate(text, 'data (?:de |da )?emiss[ãa]o|emiss[ãa]o|data e hora da emiss[ãa]o');
    bill.amount = firstMoney(text, 'valor total da nota|valor total dos servi[çc]os|valor l[íi]quido|valor total|total da nota');
  } else {
    bill.paidOn = firstDate(text, 'data (?:da |do )?(?:transa[çc][ãa]o|pagamento|transfer[êe]ncia|opera[çc][ãa]o)|pago em|realizad[ao] em|data');
    bill.amount = firstMoney(text, 'valor (?:pago|da transfer[êe]ncia|do pagamento|total)|valor');
  }
  return bill;
}

/** Long, book-like text: chapters, ISBN, a publisher's notice… */
function looksLikeBook(f) {
  let score = 0;
  if (/\bisbn\b/.test(f)) score += 2;
  if (/(todos os direitos reservados|all rights reserved|copyright|©)/.test(f)) score++;
  if (/(editora|publisher|edicao|edition)\b/.test(f)) score++;
  if (/(sumario|indice|contents|prefacio|introducao|agradecimentos|dedicatoria)/.test(f)) score++;
  if ((f.match(/\b(capitulo|chapter|parte)\s+([ivxlc]+|\d+|um|dois|tres|one|two)\b/g) || []).length >= 2) score += 2;
  return score;
}

export function classify({ type, text = '', pages = 0, outline = 0, size = 0, story = false, ref = Date.now() }) {
  if (type === 'epub') return { kindAuto: 'book', bill: null };
  if (type === 'inks') return { kindAuto: story ? 'book' : 'doc', bill: null };
  const f = fold(text);
  // bills are short; a 300-page PDF that mentions "fatura" is not a bill
  if (type === 'pdf' ? pages <= 12 : text.length < 40000) {
    const bill = detectBill(text, ref);
    if (bill) return { kindAuto: 'bill', bill };
  }
  const book = looksLikeBook(f);
  if (type === 'pdf') {
    if (pages >= 100) return { kindAuto: 'book', bill: null };
    if (pages >= 40 && (book >= 1 || outline >= 3)) return { kindAuto: 'book', bill: null };
    if (pages >= 20 && /\bisbn\b/.test(f)) return { kindAuto: 'book', bill: null };
    return { kindAuto: 'doc', bill: null };
  }
  // text files and Word: novels are long and have chapters
  const long = Math.max(text.length, size) > 150000;
  return { kindAuto: long && book >= 2 ? 'book' : 'doc', bill: null };
}
