import { Node, mergeAttributes } from '@tiptap/core';
import { h, icon, modal } from '../ui/ui.js';
import { state } from '../lib/state.js';
import { kindOf } from '../lib/kinds.js';
import { displayTitle } from '../hub/books.js';

/**
 * Citations in ABNT style (NBR 10520 in the text, NBR 6023 in the list).
 * A citation is an inline marker that carries its source, so the text stays
 * right wherever it is copied or exported; the reference list ("Referências")
 * is rebuilt from the citations in the document, in alphabetical order.
 */

const PARTICLES = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'del', 'della', 'di', 'van', 'von', 'der', 'la', 'le', 'du']);
const SUFFIX = /^(filho|filha|júnior|junior|jr\.?|neto|neta|sobrinho|sobrinha)$/i;
const MONTHS = ['jan.', 'fev.', 'mar.', 'abr.', 'maio', 'jun.', 'jul.', 'ago.', 'set.', 'out.', 'nov.', 'dez.'];

/** "Machado de Assis" → { last: 'ASSIS', first: 'Machado de' }; "João Silva Filho" → SILVA FILHO. */
export function splitName(full) {
  const raw = String(full || '').trim();
  if (!raw) return null;
  if (raw.includes(',')) {
    const [last, first] = raw.split(',').map((s) => s.trim());
    return { last: last.toUpperCase(), first, plain: last };
  }
  const w = raw.split(/\s+/);
  if (w.length === 1) return { last: w[0].toUpperCase(), first: '', plain: w[0] };
  let n = w.length - 1;
  let last = w[n];
  if (SUFFIX.test(last) && n > 1) {
    n--;
    last = `${w[n]} ${last}`;
  }
  const first = w.slice(0, n).join(' ');
  return { last: last.toUpperCase(), first, plain: last };
}

const authorsOf = (src) =>
  String(src.author || '')
    .split(/\s*;\s*|\s+&\s+|\s+e\s+(?=[A-ZÁÉÍÓÚÂÊÔÃÕÇ])/)
    .map(splitName)
    .filter(Boolean);

/** In the text: (SILVA; SOUZA, 2020, p. 12) or Silva e Souza (2020, p. 12). */
export function citeLabel(src, { page = '', mode = 'paren', suffix = '' } = {}) {
  const au = authorsOf(src);
  const year = (src.year ? String(src.year) : '[s. d.]') + suffix;
  const pg = page ? `, ${/^[\d\s–-]+$/.test(page) ? (/[–-]/.test(page) ? 'p. ' : 'p. ') + page.replace(/-/g, '–') : page}` : '';
  const titleWord = () => {
    // no author: the first word of the title, in capitals
    const t = String(src.title || 'Sem título').trim().split(/\s+/);
    const first = PARTICLES.has(t[0]?.toLowerCase()) || /^(o|a|os|as|um|uma|the)$/i.test(t[0] || '') ? t.slice(0, 2).join(' ') : t[0];
    return `${first.toUpperCase()} […]`;
  };
  if (mode === 'narr') {
    const names = !au.length ? titleWord() : au.length > 3 ? `${cap(au[0].plain)} et al.` : au.map((a) => cap(a.plain)).join(au.length === 2 ? ' e ' : ', ').replace(/, ([^,]*)$/, ' e $1');
    return `${names} (${year}${pg})`;
  }
  const names = !au.length ? titleWord() : au.length > 3 ? `${au[0].last} et al.` : au.map((a) => a.last).join('; ');
  return `(${names}, ${year}${pg})`;
}

const cap = (s) => s.split(/\s+/).map((w) => (PARTICLES.has(w.toLowerCase()) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())).join(' ');

/** The reference, as parts: [{ t }] plain or [{ b }] bold (the title). */
export function referenceParts(src, suffix = '') {
  const au = authorsOf(src);
  const parts = [];
  const add = (t) => t && parts.push({ t });
  const names = au.length > 3 ? `${fmtAuthor(au[0])} et al.` : au.map(fmtAuthor).join('; ');
  const title = String(src.title || 'Sem título').trim();
  if (names) add(names.replace(/\.?$/, '. '));
  // without an author the entry starts with the title's first word in capitals
  if (!names) {
    const [w, ...rest] = title.split(/\s+/);
    add(`${w.toUpperCase()}${rest.length ? ' ' + rest.join(' ') : ''}`);
  } else parts.push({ b: title });
  if (src.subtitle) add(`: ${src.subtitle}`);
  add('. ');
  if (src.edition && Number(src.edition) > 1) add(`${Number(src.edition)}. ed. `);
  if (src.type === 'web') {
    if (src.site) add(`${src.site}, `);
    add(`${src.year || '[s. d.]'}${suffix}. `);
    if (src.url) add(`Disponível em: ${src.url}. `);
    if (src.accessed) add(`Acesso em: ${fmtAccess(src.accessed)}.`);
  } else {
    add(`${src.place || '[S. l.]'}: ${src.publisher || '[s. n.]'}, ${src.year || '[s. d.]'}${suffix}.`);
    if (src.url) add(` Disponível em: ${src.url}.${src.accessed ? ` Acesso em: ${fmtAccess(src.accessed)}.` : ''}`);
  }
  return parts.map((p) => (p.t ? { t: p.t.replace(/\.\s*\./g, '.').replace(/\s{2,}/g, ' ') } : p));
}

const fmtAuthor = (a) => (a.first ? `${a.last}, ${a.first}` : a.last);
const fmtAccess = (d) => {
  const x = new Date(d);
  return isNaN(x) ? String(d) : `${x.getDate()} ${MONTHS[x.getMonth()]} ${x.getFullYear()}`;
};

const plainRef = (src) => referenceParts(src).map((p) => p.t || p.b).join('');
export const sourceKey = (src) => [authorsOf(src).map((a) => a.last).join(';'), String(src.title || '').toLowerCase().trim(), src.year || ''].join('|');

// ---------------------------------------------------------------- nodes
const parseJson = (s) => {
  try {
    return JSON.parse(s || '{}');
  } catch {
    return {};
  }
};

export const Citation = Node.create({
  name: 'citation',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addOptions() {
    return { onEdit: null };
  },
  addAttributes() {
    return {
      src: { default: {}, parseHTML: (el) => parseJson(el.getAttribute('data-cite')), renderHTML: (a) => ({ 'data-cite': JSON.stringify(a.src || {}) }) },
      page: { default: '', parseHTML: (el) => el.getAttribute('data-page') || '', renderHTML: (a) => (a.page ? { 'data-page': a.page } : {}) },
      mode: { default: 'paren', parseHTML: (el) => el.getAttribute('data-mode') || 'paren', renderHTML: (a) => ({ 'data-mode': a.mode }) },
      suffix: { default: '', parseHTML: (el) => el.getAttribute('data-suffix') || '', renderHTML: (a) => (a.suffix ? { 'data-suffix': a.suffix } : {}) },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-cite]', priority: 100 }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return ['span', mergeAttributes({ class: 'cite' }, HTMLAttributes), citeLabel(node.attrs.src, node.attrs)];
  },
  renderText({ node }) {
    return citeLabel(node.attrs.src, node.attrs);
  },
  addNodeView() {
    return ({ node, getPos, editor }) => {
      const dom = document.createElement('span');
      dom.className = 'cite';
      dom.contentEditable = 'false';
      const sync = (n) => {
        dom.textContent = citeLabel(n.attrs.src, n.attrs);
        dom.title = plainRef(n.attrs.src) + '\nClique para editar a citação';
      };
      sync(node);
      dom.addEventListener('mousedown', (e) => e.preventDefault());
      dom.addEventListener('click', (e) => {
        e.preventDefault();
        if (editor.isEditable) this.options.onEdit?.(getPos());
      });
      return { dom, update: (n) => n.type.name === 'citation' && (sync(n), true), ignoreMutation: () => true };
    };
  },
});

export const Bibliography = Node.create({
  name: 'bibliography',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return {
      title: { default: 'Referências', parseHTML: (el) => el.getAttribute('data-title') ?? 'Referências', renderHTML: (a) => ({ 'data-title': a.title }) },
      refs: { default: [], parseHTML: (el) => parseJson(el.getAttribute('data-refs') || '[]'), renderHTML: (a) => ({ 'data-refs': JSON.stringify(a.refs || []) }) },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-bibliography]', priority: 100 }];
  },
  renderHTML({ node, HTMLAttributes }) {
    const refs = node.attrs.refs || [];
    return [
      'div',
      mergeAttributes({ 'data-bibliography': '', class: 'bib-block' }, HTMLAttributes),
      ['div', { class: 'bib-title' }, node.attrs.title || 'Referências'],
      ...(refs.length ? refs.map((parts) => ['p', { class: 'bib-ref' }, ...parts.map((p) => (p.b ? ['strong', {}, p.b] : p.t))]) : [['p', { class: 'bib-empty' }, 'As obras citadas no texto aparecem aqui.']]),
    ];
  },
});

/** Rebuilds every reference list (and the a/b letters of same-author, same-year works). */
export function refreshBibliography(editor) {
  const { state: st } = editor;
  const cites = [];
  let hasBib = false;
  st.doc.descendants((n, pos) => {
    if (n.type.name === 'citation') cites.push({ n, pos });
    if (n.type.name === 'bibliography') hasBib = true;
  });
  // one entry per source; same author and year get 2020a, 2020b (by title)
  const sources = new Map();
  for (const c of cites) {
    const k = sourceKey(c.n.attrs.src);
    if (!sources.has(k)) sources.set(k, c.n.attrs.src);
  }
  const groups = new Map();
  for (const [k, src] of sources) {
    const g = authorsOf(src).map((a) => a.last).join(';') + '|' + (src.year || '');
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(k);
  }
  const suffix = new Map();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => sources.get(a).title.localeCompare(sources.get(b).title, 'pt-BR'));
    list.forEach((k, i) => suffix.set(k, String.fromCharCode(97 + i)));
  }
  const tr = st.tr;
  let changed = false;
  for (const c of cites) {
    const sfx = suffix.get(sourceKey(c.n.attrs.src)) || '';
    if (c.n.attrs.suffix !== sfx) {
      tr.setNodeMarkup(c.pos, undefined, { ...c.n.attrs, suffix: sfx });
      changed = true;
    }
  }
  if (hasBib) {
    const refs = [...sources.entries()]
      .map(([k, src]) => ({ parts: referenceParts(src, suffix.get(k) || ''), sort: plainRef(src).toLowerCase() }))
      .sort((a, b) => a.sort.localeCompare(b.sort, 'pt-BR'))
      .map((x) => x.parts);
    tr.doc.descendants((n, pos) => {
      if (n.type.name === 'bibliography' && JSON.stringify(n.attrs.refs) !== JSON.stringify(refs)) {
        tr.setNodeMarkup(pos, undefined, { ...n.attrs, refs });
        changed = true;
      }
    });
  }
  if (changed) editor.view.dispatch(tr.setMeta('addToHistory', false));
  return { count: sources.size, hasBib };
}

export const BIB_CSS = `.bib-title{text-align:center;font-weight:700;text-transform:uppercase;margin:1.6em 0 1.2em}
.bib-ref{text-align:left;text-indent:0;margin:0 0 1em;line-height:1.25}.bib-empty{color:#999;font-style:italic;text-align:center}`;

// ---------------------------------------------------------------- dialog
/** The source of a shelf item (book, saved article). */
function sourceFromItem(it) {
  const [title, ...sub] = displayTitle(it).split(/:\s+/);
  if (it.article) {
    const d = new Date(it.article.savedAt || Date.now());
    return { type: 'web', author: it.author && it.author !== it.article.site ? it.author : '', title, subtitle: sub.join(': '), site: it.article.site || '', url: it.article.url, accessed: d.toISOString().slice(0, 10), year: String(d.getFullYear()) };
  }
  return { type: 'book', author: it.author && !/^(unknown|anonymous)$/i.test(it.author) ? it.author : '', title, subtitle: sub.join(': '), publisher: it.publisher || '', year: it.year ? String(it.year) : '', place: '', edition: '' };
}

/**
 * Asks for a citation's source, pages and form. Resolves with
 * { src, page, mode } or 'remove' or null.
 */
export async function citationDialog(editor, existing = null) {
  const used = new Map();
  editor.state.doc.descendants((n) => n.type.name === 'citation' && used.set(sourceKey(n.attrs.src), n.attrs.src));
  const books = state.items.filter((i) => !i.hidden && kindOf(i) === 'book' && i.type !== 'comic');
  const f = {};
  const field = (k, label, ph = '', wide = false) => {
    f[k] = h('input.input', { placeholder: ph, oninput: () => preview() });
    return h('label.ct-f', { class: wide ? 'wide' : '' }, h('span', {}, label), f[k]);
  };
  const type = h('select.select', { onchange: () => (paintType(), preview()) }, h('option', { value: 'book' }, 'Livro'), h('option', { value: 'web' }, 'Página da internet'));
  const mode = h('select.select', { onchange: () => preview() }, h('option', { value: 'paren' }, '(SOBRENOME, ano, p.) — entre parênteses'), h('option', { value: 'narr' }, 'Sobrenome (ano, p.) — no meio da frase'));
  const inText = h('div.ct-prev-cite');
  const inList = h('div.ct-prev-ref');
  const fill = (src) => {
    type.value = src.type === 'web' ? 'web' : 'book';
    for (const k of ['author', 'title', 'subtitle', 'edition', 'place', 'publisher', 'year', 'url', 'site', 'accessed']) if (f[k]) f[k].value = src[k] || '';
    paintType();
    preview();
  };
  const read = () => {
    const src = { type: type.value };
    for (const k of Object.keys(f)) if (k !== 'page' && f[k].value.trim()) src[k] = f[k].value.trim();
    if (src.type !== 'web') for (const k of ['url', 'site', 'accessed']) if (!src.url) delete src[k];
    return src;
  };
  const preview = () => {
    const src = read();
    if (!src.title && !src.author) {
      inText.textContent = 'Escolha uma obra na estante ou preencha autor e título.';
      inList.textContent = '';
      return;
    }
    inText.textContent = citeLabel(src, { page: f.page.value.trim(), mode: mode.value });
    inList.replaceChildren(...referenceParts(src).map((p) => (p.b ? h('b', {}, p.b) : p.t)));
  };
  const pickList = h('div.ct-pick');
  const search = h('input.input', { placeholder: 'Buscar na estante…', oninput: () => paintPick() });
  const paintPick = () => {
    const q = search.value.trim().toLowerCase();
    const usedRows = [...used.values()].filter((s) => !q || plainRef(s).toLowerCase().includes(q)).map((s) => h('button.ct-opt.used', { onclick: () => fill(s) }, icon('Quote'), h('span', {}, h('b', {}, s.title), h('small', {}, `Já citado · ${s.author || 'sem autor'}${s.year ? ' · ' + s.year : ''}`))));
    const shelfRows = books
      .filter((it) => !q || `${displayTitle(it)} ${it.author || ''}`.toLowerCase().includes(q))
      .slice(0, 40)
      .map((it) => h('button.ct-opt', { onclick: () => fill(sourceFromItem(it)) }, icon(it.article ? 'Newspaper' : 'BookOpen'), h('span', {}, h('b', {}, displayTitle(it)), h('small', {}, [/^(unknown|anonymous)$/i.test(it.author || '') ? '' : it.author, it.year].filter(Boolean).join(' · ') || (it.article ? it.article.site : '')))));
    pickList.replaceChildren(...usedRows, ...shelfRows, ...(!usedRows.length && !shelfRows.length ? [h('div.ct-none', {}, 'Nada na estante com esse nome. Preencha ao lado.')] : []));
  };
  const webRow = h('div.ct-grid.ct-web', {}, field('site', 'Site', 'Ex.: BBC News Brasil'), field('url', 'Link', 'https://…', true), field('accessed', 'Acesso em', 'aaaa-mm-dd'));
  const bookRow = h('div.ct-grid.ct-book', {}, field('edition', 'Edição', 'Ex.: 3'), field('place', 'Local', 'Ex.: São Paulo'), field('publisher', 'Editora', 'Ex.: Companhia das Letras'));
  const paintType = () => {
    webRow.style.display = type.value === 'web' ? '' : 'none';
    bookRow.style.display = type.value === 'web' ? 'none' : '';
  };
  const body = h(
    'div.ct-dialog',
    {},
    h('div.ct-left', {}, h('div.ct-search', {}, icon('Search'), search), pickList),
    h(
      'div.ct-right',
      {},
      h('div.ct-grid', {}, h('label.ct-f', {}, h('span', {}, 'Tipo'), type), field('year', 'Ano', 'Ex.: 2021')),
      h('div.ct-grid', {}, field('author', 'Autor(es)', 'Nome Sobrenome; separe vários com ;', true)),
      h('div.ct-grid', {}, field('title', 'Título', '', true)),
      h('div.ct-grid', {}, field('subtitle', 'Subtítulo', 'Opcional', true)),
      bookRow,
      webRow,
      h('div.ct-grid', {}, field('page', 'Página(s)', 'Ex.: 23 ou 23-25'), h('label.ct-f', {}, h('span', {}, 'Forma'), mode)),
      h('div.ct-prev', {}, h('small', {}, 'No texto'), inText, h('small', {}, 'Nas referências'), inList),
    ),
  );
  f.accessed.value = new Date().toISOString().slice(0, 10);
  if (existing) {
    fill(existing.src);
    f.page.value = existing.page || '';
    mode.value = existing.mode || 'paren';
  }
  paintType();
  paintPick();
  preview();
  const acts = [{ label: 'Cancelar', value: null }];
  if (existing) acts.unshift({ label: 'Remover citação', value: 'remove' });
  acts.push({ label: existing ? 'Salvar' : 'Inserir citação', value: 'ok', primary: true, icon: 'Quote' });
  const r = await modal({ title: existing ? 'Editar citação' : 'Citação (ABNT)', icon: 'Quote', body, actions: acts, wide: true });
  if (r === 'remove') return 'remove';
  if (r !== 'ok') return null;
  const src = read();
  if (!src.title && !src.author) return null;
  return { src, page: f.page.value.trim(), mode: mode.value };
}
