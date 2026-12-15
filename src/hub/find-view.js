import { h, icon, debounce, esc, fileUrl } from '../ui/ui.js';
import { kindOf } from '../lib/kinds.js';
import { state } from '../lib/state.js';
import { actions } from '../lib/actions.js';
import { displayTitle, TYPE_LABEL } from './books.js';

/**
 * Search inside every file on the shelf: a phrase leads to the file and the
 * page (PDF), chapter (EPUB, stories) or section (documents) where it is.
 */
let indexing = null; // one background pass at a time, shared by every visit
let lastPrepare = 0;
const listeners = new Set();
let status = { phase: 'idle', done: 0, total: 0 };
const setStatus = (s) => {
  status = { ...status, ...s };
  listeners.forEach((fn) => fn(status));
};

function prepareIndex() {
  if (indexing) return indexing;
  if (Date.now() - lastPrepare < 30_000) return Promise.resolve();
  indexing = (async () => {
    const off = window.shelf.search.onProgress((done, total) => setStatus({ phase: 'files', done, total }));
    try {
      setStatus({ phase: 'files', done: 0, total: 0 });
      const pdfs = await window.shelf.search.prepare();
      off();
      if (pdfs.length) {
        const { openPdf } = await import('../lib/pdf.js');
        for (let i = 0; i < pdfs.length; i++) {
          setStatus({ phase: 'pdf', done: i, total: pdfs.length, name: pdfs[i].path.split(/[\\/]/).pop() });
          let doc;
          try {
            doc = await openPdf(pdfs[i].path);
            const texts = [];
            for (let n = 1; n <= doc.numPages; n++) {
              const tc = await (await doc.getPage(n)).getTextContent();
              texts.push(tc.items.map((it) => (it.str || '') + (it.hasEOL ? ' ' : '')).join(''));
            }
            await window.shelf.search.storePdf(pdfs[i].id, texts);
          } catch (e) {
            console.warn('index pdf', pdfs[i].path, e);
            await window.shelf.search.storePdf(pdfs[i].id, []);
          } finally {
            doc?.destroy?.();
          }
        }
      }
      lastPrepare = Date.now();
    } finally {
      off();
      setStatus({ phase: 'idle' });
      indexing = null;
    }
  })();
  return indexing;
}

export async function renderFind(el, hub) {
  const fs = (hub.find ||= { q: '', all: false });
  fs.kind ||= 'all';
  const kindSel = h(
    'select.select.find-kind',
    { title: 'Procurar em', onchange: () => ((fs.kind = kindSel.value), run()) },
    [['all', 'Tudo'], ['book', 'Livros'], ['doc', 'Documentos'], ['bill', 'Contas']].map(([v, l]) => h('option', { value: v, selected: fs.kind === v }, l)),
  );
  const input = h('input.find-input', { placeholder: 'Digite uma frase ou palavras…', value: fs.q, spellcheck: false });
  const allWords = h('input', { type: 'checkbox', checked: fs.all });
  const info = h('div.find-status');
  const results = h('div.find-results');
  let seq = 0;

  const showStatus = (s) => {
    if (!info.isConnected && el.isConnected === false) return;
    if (s.phase === 'idle') info.replaceChildren();
    else
      info.replaceChildren(
        h('div.spinner.sm'),
        s.phase === 'pdf' ? `Lendo PDFs para a busca (${s.done + 1}/${s.total}): ${s.name}` : `Preparando o índice… ${s.total ? `${s.done}/${s.total}` : ''}`,
        h('i.find-bar', { style: { '--p': s.total ? (s.done / s.total) * 100 + '%' : '0%' } }),
      );
  };
  listeners.clear();
  listeners.add((s) => {
    showStatus(s);
    // results get better as more files are read
    if (s.phase === 'idle' && fs.q) run();
  });

  const run = async () => {
    fs.q = input.value.trim();
    fs.all = allWords.checked;
    const my = ++seq;
    if (fs.q.length < 2) {
      results.replaceChildren(tips());
      return;
    }
    const r = await window.shelf.search.query(fs.q, { allWords: fs.all });
    if (my !== seq) return;
    if (fs.kind !== 'all') {
      r.files = r.files.filter((f) => kindOf(state.items.find((i) => i.id === f.id)) === fs.kind);
      r.total = r.files.reduce((t, f) => t + f.count, 0);
    }
    if (!r.files.length) {
      results.replaceChildren(h('div.sv-empty', {}, icon('SearchX'), h('b', {}, 'Nada encontrado'), h('p', {}, indexing ? 'Ainda estou lendo alguns arquivos; os resultados aparecem assim que terminar.' : fs.all ? 'Nenhum trecho tem todas essas palavras.' : 'Tente menos palavras ou marque “Todas as palavras”.')));
      return;
    }
    results.replaceChildren(
      h('div.find-count', {}, `${r.total} ${r.total === 1 ? 'ocorrência' : 'ocorrências'} em ${r.files.length} ${r.files.length === 1 ? 'arquivo' : 'arquivos'}`),
      ...r.files.map((f) => fileGroup(f, fs)),
    );
  };

  input.addEventListener('input', debounce(run, 250));
  input.addEventListener('keydown', (e) => e.key === 'Enter' && run());
  allWords.addEventListener('change', run);

  el.replaceChildren(
    h('div.sv-head', {}, h('div', {}, h('h2', {}, 'Buscar dentro dos arquivos'), h('p', {}, 'Procura no texto de todos os livros e documentos da estante, sem diferenciar acentos nem maiúsculas.'))),
    h('div.find-box', {}, icon('TextSearch'), input, h('label.find-opt', { title: 'Encontra trechos que tenham todas as palavras, em qualquer ordem' }, allWords, 'Todas as palavras'), kindSel),
    info,
    results,
  );
  setTimeout(() => input.focus(), 30);
  showStatus(status);
  run();
  prepareIndex().then(() => fs.q && run());
}

function tips() {
  return h(
    'div.find-tips',
    {},
    h('p', {}, icon('Lightbulb'), 'Exemplos: uma citação que você lembra pela metade, um nome de personagem, um termo técnico.'),
    h('p', {}, icon('FileSearch'), 'PDFs, EPUBs, Word, Markdown, textos e documentos do InkShelf (inclusive capítulos das histórias). PDFs escaneados (só imagem) não têm texto para buscar.'),
  );
}

function fileGroup(f, fs) {
  const it = state.items.find((i) => i.id === f.id);
  const cover = it?.customCover || it?.cover;
  return h(
    'section.find-file',
    {},
    h(
      'header',
      {},
      h('div.nb-cover', {}, cover ? h('img', { src: fileUrl(cover) }) : icon('FileText')),
      h('div.nb-book-info', {}, h('h3', {}, it ? displayTitle(it) : f.path.split(/[\\/]/).pop()), h('small', {}, `${TYPE_LABEL[f.type] || ''} · ${f.count} ${f.count === 1 ? 'ocorrência' : 'ocorrências'}`)),
      h('button.btn.sm.ghost', { onclick: () => actions.openPath(f.path) }, icon('BookOpen'), 'Abrir'),
    ),
    ...f.hits.map((hit) =>
      h(
        'button.find-hit',
        { onclick: () => actions.openSearchHit(f.path, hit.loc, hit.match) },
        h('span.find-where', {}, hit.loc?.page ? icon('FileText') : icon('Bookmark'), hit.label),
        h('span.find-snip', { html: `${esc(hit.before)}<mark>${esc(hit.match)}</mark>${esc(hit.after)}` }),
      ),
    ),
  );
}
