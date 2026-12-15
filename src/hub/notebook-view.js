import { h, icon, toast, debounce, esc, fileUrl } from '../ui/ui.js';
import { state } from '../lib/state.js';
import { actions } from '../lib/actions.js';
import { HL_COLORS } from '../reader/reader-base.js';
import { displayTitle } from './books.js';

/**
 * Highlights notebook: every highlight and note from every PDF and EPUB in one
 * place, grouped by book, searchable, and exportable to Markdown or Word.
 */
const where = (hl) => (hl.page ? `Página ${hl.page}` : hl.label || 'Trecho');
const cfiKey = (c) => (String(c || '').match(/\d+/g) || []).map(Number);
const cmpKeys = (a, b) => {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? -1) !== (b[i] ?? -1)) return (a[i] ?? -1) - (b[i] ?? -1);
  return 0;
};
const inOrder = (a, b) => (a.page || b.page ? (a.page || 0) - (b.page || 0) : cmpKeys(cfiKey(a.cfi), cfiKey(b.cfi))) || a.created - b.created;
const colorName = (c) => HL_COLORS.find((x) => x.c === c)?.name || 'Cor';

export async function renderNotebook(el, hub) {
  const nb = (hub.nb ||= { q: '', color: null, book: null, sort: 'book' });
  el.replaceChildren(h('div.nb-loading', {}, h('div.spinner'), 'Juntando os destaques…'));
  const raw = await window.shelf.ann.all();
  const books = raw
    .map((b) => {
      const item = state.items.find((i) => i.id === b.id);
      return { ...b, item, title: item ? displayTitle(item) : b.path.split(/[\\/]/).pop(), author: item?.author || '', highlights: [...b.highlights].sort(inOrder) };
    })
    .sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
  const total = books.reduce((a, b) => a + b.highlights.length, 0);
  const notes = books.reduce((a, b) => a + b.highlights.filter((x) => x.note).length, 0);

  const list = h('div.nb-list');
  const search = h('input.input.nb-search', { placeholder: 'Buscar nos destaques e notas…', value: nb.q });
  const colors = h('div.nb-colors');
  const bookSel = h('select.select', {}, h('option', { value: '' }, 'Todos os livros'), books.map((b) => h('option', { value: b.id, selected: nb.book === b.id }, `${b.title} (${b.highlights.length})`)));
  const sortSel = h('select.select', {}, [['book', 'Por livro'], ['recent', 'Mais recentes']].map(([v, l]) => h('option', { value: v, selected: nb.sort === v }, l)));

  const filtered = () => {
    const q = nb.q.toLowerCase();
    return books
      .filter((b) => !nb.book || b.id === nb.book)
      .map((b) => ({ ...b, highlights: b.highlights.filter((x) => (!nb.color || x.color === nb.color) && (!q || `${x.text} ${x.note || ''}`.toLowerCase().includes(q))) }))
      .filter((b) => b.highlights.length);
  };

  const card = (b, hl, showBook) =>
    h(
      'article.nb-card',
      { style: { '--hl': hl.color } },
      h('i.nb-bar'),
      h(
        'div.nb-body',
        {},
        showBook ? h('div.nb-from', {}, b.title) : null,
        h('blockquote', { html: mark(hl.text || '', nb.q) }),
        hl.note ? h('p.nb-note', {}, icon('MessageSquare'), h('span', { html: mark(hl.note, nb.q) })) : null,
        h(
          'div.nb-meta',
          {},
          h('span', {}, where(hl)),
          hl.created ? h('span', {}, new Date(hl.created).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' })) : null,
          h('span.nb-spacer'),
          h('button.icon-btn.sm', { title: 'Copiar citação', onclick: () => copy(hl, b) }, icon('Copy')),
          h('button.btn.sm.ghost', { onclick: () => actions.openHighlight(b.path, hl.id) }, icon('BookOpen'), 'Abrir no livro'),
        ),
      ),
    );

  const draw = () => {
    const groups = filtered();
    colors.replaceChildren(
      h('button.nb-color.all', { class: !nb.color ? 'on' : '', onclick: () => ((nb.color = null), draw()) }, 'Todas'),
      ...HL_COLORS.map((c) => h('button.nb-color', { class: nb.color === c.c ? 'on' : '', title: c.name, style: { '--c': c.c }, onclick: () => ((nb.color = nb.color === c.c ? null : c.c), draw()) })),
    );
    if (!total) {
      list.replaceChildren(h('div.sv-empty', {}, icon('Highlighter'), h('b', {}, 'Seu caderno está vazio'), h('p', {}, 'Nos leitores de PDF e EPUB, selecione um trecho e escolha uma cor para grifar. Os grifos e notas de todos os livros aparecem aqui.')));
      return;
    }
    if (!groups.length) {
      list.replaceChildren(h('p.nb-none', {}, 'Nenhum destaque encontrado com esses filtros.'));
      return;
    }
    if (nb.sort === 'recent') {
      const all = groups.flatMap((b) => b.highlights.map((hl) => ({ b, hl }))).sort((x, y) => (y.hl.created || 0) - (x.hl.created || 0));
      list.replaceChildren(...all.map(({ b, hl }) => card(b, hl, true)));
      return;
    }
    list.replaceChildren(
      ...groups.map((b) => {
        const cover = b.item?.customCover || b.item?.cover;
        return h(
          'section.nb-book',
          {},
          h(
            'header.nb-book-head',
            {},
            h('div.nb-cover', {}, cover ? h('img', { src: fileUrl(cover) }) : icon('Book')),
            h('div.nb-book-info', {}, h('h3', {}, b.title), h('small', {}, [b.author, `${b.highlights.length} ${b.highlights.length === 1 ? 'destaque' : 'destaques'}`].filter(Boolean).join(' · '))),
            h('button.btn.sm.ghost', { onclick: () => actions.openPath(b.path) }, icon('BookOpen'), 'Abrir livro'),
          ),
          ...b.highlights.map((hl) => card(b, hl, false)),
        );
      }),
    );
  };

  search.addEventListener('input', debounce(() => ((nb.q = search.value.trim()), draw()), 150));
  bookSel.addEventListener('change', () => ((nb.book = bookSel.value || null), draw()));
  sortSel.addEventListener('change', () => ((nb.sort = sortSel.value), draw()));

  el.replaceChildren(
    h(
      'div.sv-head',
      {},
      h('div', {}, h('h2', {}, 'Caderno de destaques'), h('p', {}, total ? `${total} ${total === 1 ? 'destaque' : 'destaques'} e ${notes} ${notes === 1 ? 'nota' : 'notas'} em ${books.length} ${books.length === 1 ? 'livro' : 'livros'}.` : 'Grifos e notas de todos os seus livros.')),
      h('button.btn.ghost', { disabled: !total, onclick: () => exportNotebook('md', filtered()) }, icon('FileCode2'), 'Markdown'),
      h('button.btn.coral', { disabled: !total, onclick: () => exportNotebook('docx', filtered()) }, icon('FileText'), 'Word'),
    ),
    total ? h('div.nb-tools', {}, h('label.nb-search-wrap', {}, icon('Search'), search), bookSel, sortSel, colors) : null,
    list,
  );
  draw();
}

function mark(text, q) {
  const t = esc(text);
  if (!q) return t;
  const re = new RegExp(esc(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  return t.replace(re, (m) => `<mark>${m}</mark>`);
}

async function copy(hl, b) {
  const text = `“${hl.text}”\n— ${b.title}${b.author ? ', ' + b.author : ''} (${where(hl)})${hl.note ? `\n\nNota: ${hl.note}` : ''}`;
  await navigator.clipboard.writeText(text);
  toast('Citação copiada');
}

async function exportNotebook(kind, groups) {
  const date = new Date().toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
  const count = groups.reduce((a, b) => a + b.highlights.length, 0);
  const out = await window.shelf.dialog.save({ defaultPath: `Caderno de destaques.${kind}`, filters: [kind === 'md' ? { name: 'Markdown', extensions: ['md'] } : { name: 'Documento do Word', extensions: ['docx'] }] });
  if (!out) return;
  try {
    if (kind === 'md') {
      let md = `# Caderno de destaques\n\n*${count} destaques · ${date}*\n\n`;
      for (const b of groups) {
        md += `## ${b.title}\n\n${b.author ? `*${b.author}*\n\n` : ''}`;
        for (const hl of b.highlights) {
          md += `> ${(hl.text || '').replace(/\s*\n\s*/g, ' ')}\n\n— ${where(hl)} · ${colorName(hl.color)}\n\n`;
          if (hl.note) md += `**Nota:** ${hl.note}\n\n`;
        }
        md += '---\n\n';
      }
      await window.shelf.file.writeText(out, md);
    } else {
      let html = `<h1>Caderno de destaques</h1><p><em>${count} destaques · ${esc(date)}</em></p>`;
      for (const b of groups) {
        html += `<h2>${esc(b.title)}</h2>${b.author ? `<p><em>${esc(b.author)}</em></p>` : ''}`;
        for (const hl of b.highlights) {
          html += `<p><span style="background-color:${hl.color}">${esc((hl.text || '').replace(/\s*\n\s*/g, ' '))}</span></p>`;
          if (hl.note) html += `<p><strong>Nota:</strong> ${esc(hl.note)}</p>`;
          html += `<p><span style="color:#8c7d74;font-size:9pt">${esc(where(hl))}</span></p>`;
        }
      }
      await window.shelf.exporter.docx(html, out, 'Caderno de destaques', null, {});
    }
    toast('Caderno exportado');
    window.shelf.library.upsert(out);
  } catch (e) {
    toast('Falha ao exportar: ' + (e?.message || e), 'err', 5000);
  }
}
