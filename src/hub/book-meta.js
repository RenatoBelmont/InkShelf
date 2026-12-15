// Book details from Open Library: synopsis, year, publisher, pages, subjects and cover.
import { h, icon, modal, toast } from '../ui/ui.js';
import { state } from '../lib/state.js';
import { displayTitle } from './books.js';
import { kindOf } from '../lib/kinds.js';

const norm = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** What to search for: the title (without "(z-lib)", editions, years…) and the author. */
export function queryFor(it) {
  const t = displayTitle(it)
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/[_]+/g, ' ')
    .replace(/\b(ebook|epub|pdf|z-?lib(rary)?|libgen|ed(i[cç][aã]o)?\.? ?\d+|\d{4})\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const a = it.author && !/^(unknown|anonymous|desconhecido)$/i.test(it.author) ? it.author.split(/[,;&]/)[0].trim() : '';
  return [t, a].filter(Boolean).join(' ');
}

/** 0..1: how alike two titles are (shared words). */
function likeness(a, b) {
  const A = new Set(norm(a).split(' ').filter((w) => w.length > 2));
  const B = new Set(norm(b).split(' ').filter((w) => w.length > 2));
  if (!A.size || !B.size) return 0;
  let n = 0;
  for (const w of A) if (B.has(w)) n++;
  return n / Math.max(A.size, B.size);
}

export async function openBookMeta(it) {
  const input = h('input.input', { value: queryFor(it), placeholder: 'Título, autor ou ISBN', 'data-own-enter': '' });
  const list = h('div.ol-list');
  const pane = h('div.ol-pane', {}, h('div.ol-search', {}, icon('Search'), input, h('button.btn.sm.coral', { onclick: () => run() }, 'Buscar')), list, h('p.ol-note', {}, 'Dados do Open Library, um catálogo aberto e gratuito. Precisa de internet.'));
  input.addEventListener('keydown', (e) => e.key === 'Enter' && (e.preventDefault(), run()));
  let closeModal;
  const done = modal({ title: 'Completar dados do livro', icon: 'BookOpenCheck', body: pane, wide: true });
  closeModal = (v) => pane.closest('.modal')?.closeModal(v);

  const run = async () => {
    const q = input.value.trim();
    if (!q) return;
    list.replaceChildren(h('div.ol-empty', {}, h('div.spinner'), 'Procurando…'));
    try {
      const found = await window.shelf.ol.search(q);
      if (!found.length) return list.replaceChildren(h('div.ol-empty', {}, icon('SearchX'), 'Nada encontrado. Tente só o título, ou o ISBN.'));
      list.replaceChildren(
        ...found.map((r) =>
          h(
            'button.ol-hit',
            { onclick: () => choose(r) },
            r.thumb ? h('img', { src: r.thumb, loading: 'lazy', alt: '' }) : h('span.ol-nocover', {}, icon('BookOpen')),
            h('span.ol-txt', {}, h('b', {}, r.title), h('small', {}, [r.author, r.year, r.editions > 1 ? `${r.editions} edições` : null].filter(Boolean).join(' · '))),
            icon('ChevronRight'),
          ),
        ),
      );
    } catch (e) {
      list.replaceChildren(h('div.ol-empty', {}, icon('WifiOff'), String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')));
    }
  };

  const choose = async (r) => {
    list.replaceChildren(h('div.ol-empty', {}, h('div.spinner'), 'Lendo a sinopse…'));
    let det = {};
    try {
      det = await window.shelf.ol.details(r.key);
    } catch {
      /* the rest is still useful */
    }
    const rows = [];
    const field = (key, label, value, show, on = true) => {
      if (value == null || value === '' || (Array.isArray(value) && !value.length)) return;
      const cb = h('input', { type: 'checkbox', checked: on });
      rows.push({ key, value, cb });
      return h('label.ol-field', {}, cb, h('span.ol-k', {}, label), h('span.ol-v', {}, show ?? String(value)));
    };
    const it2 = state.items.find((x) => x.id === it.id) || it;
    const fields = [
      field('title', 'Título', r.title, null, !it2.title || likeness(it2.title, r.title) < 0.99),
      field('author', 'Autor', r.author, null, !it2.author || /^(unknown|anonymous)$/i.test(it2.author)),
      field('year', 'Ano', r.year),
      field('publisher', 'Editora', r.publisher),
      kindOf(it2) === 'book' && it2.type !== 'pdf' ? field('pages', 'Páginas', r.pages, null, !it2.pages) : null,
      field('isbn', 'ISBN', r.isbn),
      field('subjects', 'Assuntos', r.subjects, r.subjects.slice(0, 5).join(', ')),
      field('description', 'Sinopse', det.description, det.description ? h('span.ol-desc', {}, det.description) : null),
    ];
    const coverCb = h('input', { type: 'checkbox', checked: !!r.cover && !it2.customCover && it2.type !== 'pdf' });
    list.replaceChildren(
      h(
        'div.ol-pick',
        {},
        r.cover ? h('label.ol-cover', {}, h('img', { src: r.cover, alt: '' }), h('span', {}, coverCb, 'Usar esta capa')) : null,
        h('div.ol-fields', {}, h('p.ol-lead', {}, 'Marque o que levar para o seu livro:'), fields.filter(Boolean)),
      ),
      h(
        'div.ol-acts',
        {},
        h('button.btn.ghost', { onclick: () => run() }, icon('ChevronLeft'), 'Outros resultados'),
        h('button.btn.coral', { onclick: () => apply() }, icon('Check'), 'Aplicar'),
      ),
    );
    const apply = async () => {
      const patch = { olKey: r.key };
      for (const f of rows) if (f.cb.checked) patch[f.key] = f.value;
      try {
        await window.shelf.library.update(it.id, patch);
        if (r.cover && coverCb.checked) await window.shelf.ol.cover(it.id, r.cover);
        toast('Dados do livro atualizados');
        closeModal('ok');
      } catch (e) {
        toast('Não consegui salvar: ' + (e?.message || e), 'err');
      }
    };
  };

  run();
  return done;
}

/**
 * Fills in what is missing for every book on the shelf, picking a result only
 * when its title clearly matches. Covers are only added where there is none.
 */
export async function fillAllBooks() {
  const books = state.items.filter((i) => !i.hidden && kindOf(i) === 'book' && !i.article && i.type !== 'comic' && !i.olKey && !i.olTried);
  if (!books.length) return toast('Todos os livros já foram consultados', 'info');
  const note = toast(h('span', {}, `Consultando 0 de ${books.length}…`), 'info', 600000);
  let filled = 0;
  for (let k = 0; k < books.length; k++) {
    const it = books[k];
    note.lastChild.textContent = `Consultando ${k + 1} de ${books.length}: ${displayTitle(it).slice(0, 40)}`;
    try {
      const found = await window.shelf.ol.search(queryFor(it));
      const title = displayTitle(it);
      const best = found
        .map((r) => ({ r, s: likeness(title, r.title) + (it.author && r.author && likeness(it.author, r.author) > 0.4 ? 0.2 : 0) }))
        .sort((a, b) => b.s - a.s)[0];
      if (best && best.s >= 0.75) {
        const r = best.r;
        const det = await window.shelf.ol.details(r.key).catch(() => ({}));
        const patch = { olKey: r.key };
        if (!it.author || /^(unknown|anonymous)$/i.test(it.author)) patch.author = r.author;
        for (const [k2, v] of [['year', r.year], ['publisher', r.publisher], ['isbn', r.isbn], ['subjects', r.subjects], ['description', det.description]]) if (v && !it[k2]) patch[k2] = v;
        await window.shelf.library.update(it.id, patch);
        if (r.cover && !it.cover && !it.customCover) await window.shelf.ol.cover(it.id, r.cover).catch(() => {});
        filled++;
      } else await window.shelf.library.update(it.id, { olTried: Date.now() });
    } catch (e) {
      if (/ocupado|429/.test(String(e))) await new Promise((res) => setTimeout(res, 4000));
    }
    await new Promise((res) => setTimeout(res, 700)); // be gentle with a free service
  }
  note.remove();
  toast(filled ? `${filled} ${filled === 1 ? 'livro completado' : 'livros completados'}. Os outros você completa pelo menu do livro.` : 'Não achei correspondência certa. Use “Completar dados do livro” no menu de cada um.', filled ? 'ok' : 'info', 6000);
}
