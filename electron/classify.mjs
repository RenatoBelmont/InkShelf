/**
 * Tells books and everyday documents apart from a file's own text, so
 * the shelf can keep each in its place. Everything runs locally.
 *
 *   classify({ type, text, pages, outline, size, story }) →
 *     { kindAuto: 'book' | 'doc' }
 */
export const KIND_VERSION = 1;

const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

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

export function classify({ type, text = '', pages = 0, outline = 0, size = 0, story = false }) {
  if (type === 'epub') return { kindAuto: 'book' };
  if (type === 'inks') return { kindAuto: story ? 'book' : 'doc' };
  const f = fold(text);
  const book = looksLikeBook(f);
  if (type === 'pdf') {
    if (pages >= 100) return { kindAuto: 'book' };
    if (pages >= 40 && (book >= 1 || outline >= 3)) return { kindAuto: 'book' };
    if (pages >= 20 && /\bisbn\b/.test(f)) return { kindAuto: 'book' };
    return { kindAuto: 'doc' };
  }
  // text files and Word: novels are long and have chapters
  const long = Math.max(text.length, size) > 150000;
  return { kindAuto: long && book >= 2 ? 'book' : 'doc' };
}
