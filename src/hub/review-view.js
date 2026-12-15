// Daily review of highlights: spaced repetition with fill-in-the-blank cards.
import { h, icon, toast, fileUrl, esc } from '../ui/ui.js';
import { state, emit } from '../lib/state.js';
import { actions } from '../lib/actions.js';
import { displayTitle } from './books.js';

const STOP = new Set('aquele aquela aquilo assim apenas antes depois sobre entre quando porque porém também muito mais menos sempre nunca ainda então quase tanto todos todas outro outra outros outras mesmo mesma nossa nosso seus suas minha meus tinha estava foram seria sendo sido havia pelos pelas desde até contra which there their about would could should these those other where while being after before'.split(' '));
const hashStr = (s) => [...s].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) | 0, 7) >>> 0;

/** Every highlight that can become a card. */
export function cardsFrom(books) {
  const out = [];
  for (const b of books) {
    const item = state.items.find((i) => i.id === (b.kindle ? b.itemId : b.id));
    const title = item ? displayTitle(item) : b.title || b.path?.split(/[\\/]/).pop() || 'Livro';
    for (const hl of b.highlights) {
      const text = (hl.text || '').replace(/\s+/g, ' ').trim();
      if (text.length < 15) continue;
      out.push({ id: `${b.id}:${hl.id}`, text, note: hl.note || '', title, author: b.author || item?.author || '', cover: item?.customCover || item?.cover || null, path: b.path || item?.path || null, hlId: b.kindle ? null : hl.id, created: hl.created || 0 });
    }
  }
  return out;
}

export function session(cards, st) {
  const due = [];
  const fresh = [];
  for (const c of cards) {
    const s = st.cards[c.id];
    if (s?.suspended) continue;
    if (!s) fresh.push(c);
    else if (s.due <= st.today) due.push(c);
  }
  due.sort((a, b) => hashStr(a.id + st.today) - hashStr(b.id + st.today));
  fresh.sort((a, b) => a.created - b.created);
  return [...due, ...fresh.slice(0, Math.max(0, st.newPerDay - st.newToday))];
}

/** Word to hide: a long, meaningful one, picked the same way for the same card. */
function blankOf(c) {
  const words = [...c.text.matchAll(/\p{L}[\p{L}'-]*/gu)].filter((m) => m[0].length >= 5 && !STOP.has(m[0].toLowerCase()));
  if (c.text.split(' ').length < 8 || !words.length) return null;
  words.sort((a, b) => b[0].length - a[0].length);
  const pool = words.slice(0, Math.min(3, words.length));
  return pool[hashStr(c.id) % pool.length];
}

function nextLabel(s, grade) {
  const c = s || { ease: 2.5, interval: 0, reps: 0 };
  if (grade === 'again') return 'amanhã';
  const reps = c.reps + 1;
  const ease = grade === 'easy' ? Math.min(3.2, c.ease + 0.15) : c.ease;
  const n = Math.min(365, reps === 1 ? (grade === 'easy' ? 4 : 1) : reps === 2 ? (grade === 'easy' ? 7 : 3) : Math.round(c.interval * ease * (grade === 'easy' ? 1.3 : 1)));
  return n <= 1 ? 'amanhã' : n < 31 ? `${n} dias` : n < 365 ? `${Math.round(n / 30)} ${Math.round(n / 30) === 1 ? 'mês' : 'meses'}` : '1 ano';
}

export async function renderReview(el, hub) {
  el.replaceChildren(h('div.nb-loading', {}, h('div.spinner'), 'Preparando a revisão…'));
  const [books, st] = await Promise.all([window.shelf.ann.all(), window.shelf.review.state()]);
  const cards = cardsFrom(books);
  const queue = session(cards, st);
  let i = 0;
  let done = 0;
  let revealed = false;
  const stage = h('div.rv-stage');
  const progress = h('div.rv-progress', {}, h('i'));
  const count = h('span.rv-count');
  const streak = h('span.rv-streak', { title: 'Dias seguidos revisando' }, icon('Flame'), String(st.streak));

  const header = h('div.rv-top', {},
    h('button.btn.sm.ghost', { onclick: () => emit('hub:open-page', 'notebook') }, icon('ArrowLeft'), 'Caderno'),
    h('h2', {}, 'Revisão de destaques'),
    count, streak);

  const finish = async () => {
    const st2 = await window.shelf.review.state();
    const tomorrow = Object.values(st2.cards).filter((c) => !c.suspended && c.due && c.due <= addDay(st2.today, 1)).length;
    const perDay = h('select.select.rv-per', { onchange: async (e) => { await window.shelf.review.newPerDay(+e.target.value); toast('Ajustado'); } },
      [0, 5, 10, 20, 30, 50].map((n) => h('option', { value: n, selected: n === st2.newPerDay }, n === 0 ? 'nenhum' : String(n))));
    stage.replaceChildren(h('div.rv-done', {},
      h('div.rv-done-ico', {}, icon(cards.length ? 'PartyPopper' : 'Highlighter')),
      cards.length
        ? h('h3', {}, done ? `Pronto! ${done} ${done === 1 ? 'cartão revisado' : 'cartões revisados'}.` : 'Nada para revisar agora.')
        : h('h3', {}, 'Ainda não há destaques para revisar'),
      cards.length
        ? h('p', {}, st2.streak ? `Sequência de ${st2.streak} ${st2.streak === 1 ? 'dia' : 'dias'}. ` : '', tomorrow ? `Amanhã: ${tomorrow} ${tomorrow === 1 ? 'cartão' : 'cartões'}.` : 'Volte amanhã para manter a sequência.')
        : h('p', {}, 'Grife trechos nos leitores de PDF e EPUB, ou importe os destaques do Kindle no caderno. Eles voltam aqui em intervalos crescentes, para você não esquecer o que leu.'),
      cards.length ? h('label.rv-per-wrap', {}, 'Destaques novos por dia', perDay) : null,
      h('button.btn.coral', { onclick: () => emit('hub:open-page', 'notebook') }, icon('Highlighter'), 'Voltar ao caderno'),
    ));
    count.textContent = '';
    progress.firstChild.style.width = '100%';
  };

  const show = () => {
    if (i >= queue.length) return finish();
    revealed = false;
    const c = queue[i];
    const s = st.cards[c.id];
    count.textContent = `${i + 1} de ${queue.length}`;
    progress.firstChild.style.width = `${(i / queue.length) * 100}%`;
    const blank = blankOf(c);
    const quote = h('blockquote.rv-quote');
    const front = () => {
      if (blank) {
        quote.innerHTML = esc(c.text.slice(0, blank.index)) + `<span class="rv-blank">${'&nbsp;'.repeat(Math.max(6, blank[0].length))}</span>` + esc(c.text.slice(blank.index + blank[0].length));
      } else quote.textContent = c.text;
    };
    const back = () => {
      quote.innerHTML = blank ? esc(c.text.slice(0, blank.index)) + `<mark class="rv-word">${esc(blank[0])}</mark>` + esc(c.text.slice(blank.index + blank[0].length)) : esc(c.text);
    };
    front();
    const cover = c.cover ? h('img', { src: fileUrl(c.cover) }) : icon('Book');
    const source = h('div.rv-source', { class: blank ? '' : 'hidden' }, h('div.rv-cover', {}, cover), h('div', {}, h('b', {}, c.title), c.author ? h('small', {}, c.author) : null));
    const note = c.note ? h('p.rv-note.hidden', {}, icon('MessageSquare'), c.note) : null;
    const grade = async (g) => {
      if (!revealed) return;
      await window.shelf.review.grade(c.id, g);
      if (g === 'again') queue.push(c); // see it again at the end of today's session
      done++;
      i++;
      show();
    };
    const actionsRow = h('div.rv-actions');
    const reveal = () => {
      if (revealed) return;
      revealed = true;
      back();
      source.classList.remove('hidden');
      note?.classList.remove('hidden');
      actionsRow.replaceChildren(
        h('button.rv-g.again', { onclick: () => grade('again') }, h('b', {}, 'De novo'), h('small', {}, nextLabel(s, 'again')), h('kbd', {}, '1')),
        h('button.rv-g.good', { onclick: () => grade('good') }, h('b', {}, 'Lembrei'), h('small', {}, nextLabel(s, 'good')), h('kbd', {}, '2')),
        h('button.rv-g.easy', { onclick: () => grade('easy') }, h('b', {}, 'Fácil'), h('small', {}, nextLabel(s, 'easy')), h('kbd', {}, '3')),
      );
    };
    actionsRow.append(h('button.btn.coral.rv-reveal', { onclick: reveal }, icon('Eye'), blank ? 'Mostrar a palavra' : 'Mostrar o livro', h('kbd', {}, 'Espaço')));
    stage.replaceChildren(h('article.rv-card', {},
      h('div.rv-prompt', {}, blank ? 'Complete o trecho' : 'De qual livro é este trecho?', !s ? h('span.rv-new', {}, 'novo') : null),
      quote, note, source, actionsRow,
      h('div.rv-more', {},
        c.path ? h('button.lk-link', { onclick: () => (c.hlId ? actions.openHighlight(c.path, c.hlId) : actions.openPath(c.path)) }, icon('BookOpen'), 'Abrir no livro') : null,
        h('button.lk-link', { onclick: async () => { await window.shelf.review.suspend(c.id, true); toast('Este destaque não volta mais na revisão'); queue.splice(i, 1); show(); } }, icon('EyeOff'), 'Não revisar mais este'),
      )));
    stage.dataset.key = c.id;
    stage._keys = (e) => {
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); reveal(); }
      else if (revealed && ['1', '2', '3'].includes(e.key)) grade(['again', 'good', 'easy'][+e.key - 1]);
    };
  };

  const onKey = (e) => {
    if (!stage.isConnected) return document.removeEventListener('keydown', onKey);
    if (e.target.closest?.('input, textarea, select, [contenteditable]') || document.querySelector('.modal-back')) return;
    stage._keys?.(e);
  };
  document.addEventListener('keydown', onKey);
  el.replaceChildren(h('div.rv-wrap', {}, header, progress, stage));
  show();
}

function addDay(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  const t = new Date(y, m - 1, d + n);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}

/** Cards waiting today (for the notebook's button). */
export async function dueCount(books) {
  const st = await window.shelf.review.state();
  return session(cardsFrom(books), st).length;
}
