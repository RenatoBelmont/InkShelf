import './lib/fonts-css.js';
import './styles/base.css';
import './styles/hub.css';
import './styles/reader.css';
import './styles/editor.css';
import './styles/settings.css';
import './styles/story.css';
import './styles/vault.css';

import { h, icon, confirm, toast, pathUtil, closeMenu, showMenu } from './ui/ui.js';
import { state, emit, on, setSetting, effectiveDark } from './lib/state.js';
import { actions } from './lib/actions.js';
import { feat } from './lib/features.js';
import { Hub } from './hub/hub.js';
import { TYPE_COLOR } from './hub/books.js';
import { loadGoogleInstalled } from './editor/fonts.js';

const SUPPORTED = ['.pdf', '.epub', '.md', '.markdown', '.txt', '.inks', '.docx', '.doc', '.cbz', '.cbr'];
const kindOf = (p) => {
  const e = pathUtil.ext(p);
  return e === '.pdf' ? 'pdf' : e === '.cbz' || e === '.cbr' ? 'comic' : e === '.epub' ? 'epub' : e === '.txt' ? 'txt' : e === '.inks' ? 'inks' : e === '.docx' || e === '.doc' ? 'word' : 'md';
};

const tabs = [];
let active = null;
/** Two tabs side by side: { a, b } (left, right); `active` is the one being used. */
let split = null;
let lastActive = null;
let tabSeq = 0;
let els = {};

// ---------------- theme ----------------
function applyTheme() {
  const dark = effectiveDark();
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  window.shelf.win.overlay(dark);
}

// ---------------- layout ----------------
function buildShell() {
  const app = document.getElementById('app');
  els.tabs = h('div.tabs');
  els.tabs.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { els.tabs.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
  els.views = h('div.views');
  const titlebar = h(
    'div.titlebar',
    {},
    h('div.brand', {}, h('img', { src: './logo.png', alt: '' }), h('span', {}, 'Ink', h('b', {}, 'Shelf'))),
    els.tabs,
    h('button.tab-new', { title: 'Novo documento (Ctrl+N)', onclick: () => actions.newDocument() }, icon('Plus')),
  );
  const railBtn = (id, title, content, fn) => h('button.rail-btn', { title, dataset: { id }, onclick: fn }, content);
  els.rail = h(
    'nav.rail',
    {},
    h('button.avatar', { title: 'Estante de livros', onclick: () => showHubFilter('all') }, h('img', { src: './logo.png', alt: '' })),
    railBtn('new', 'Novo documento', icon('FilePlus'), () => actions.newDocument()),
    railBtn('fav', 'Favoritos', icon('Star'), () => showHubFilter('fav')),
    railBtn('reading', 'Lendo agora', icon('Play'), () => showHubFilter('reading')),
    railBtn('docs', 'Documentos', icon('FileText'), () => showHubFilter('docs')),
    railBtn('vault', 'Cofre: diário e notas seguras', icon('LockKeyhole'), () => actions.openVault()),
    railBtn('bills', 'Contas: boletos, faturas e comprovantes', icon('Receipt'), () => showHubFilter('bills')),
    railBtn('stats', 'Painel de leitura', icon('ChartNoAxesColumnIncreasing'), () => showHubFilter('stats')),
    railBtn('notebook', 'Caderno de destaques', icon('Highlighter'), () => showHubFilter('notebook')),
    railBtn('find', 'Buscar dentro dos arquivos', icon('TextSearch'), () => showHubFilter('find')),
    railBtn('pdftools', 'Ferramentas de PDF: juntar, organizar, comprimir, converter', icon('Layers'), () => actions.openPdfTools()),
    railBtn('open', 'Abrir arquivo', icon('Bookmark'), () => actions.openDialog()),
    h('div.rail-spacer'),
    railBtn('settings', 'Configurações', icon('Settings'), () => actions.openSettings()),
    themeToggle(),
  );
  els.divider = h('div.split-divider', { hidden: true, title: 'Arraste para ajustar · clique duplo para dividir ao meio' });
  setupDivider();
  els.views.append(els.divider);
  // in a split, the pane clicked becomes the one in use
  els.views.addEventListener('pointerdown', (e) => {
    if (!split) return;
    const t = [split.a, split.b].find((x) => x.view.contains(e.target));
    if (t && t !== active) activate(t);
  }, true);
  applyFeatures();
  const shell = h('div.shell', {}, els.rail, els.views);
  els.drop = h('div.drop-overlay', {}, h('div', {}, icon('BookPlus'), 'Solte para adicionar à estante'));
  app.append(titlebar, shell);
  document.body.append(els.drop);
}

const CLOUD_SVG = '<svg viewBox="0 0 40 26"><path d="M10 24a8 8 0 0 1-1.2-15.9A10 10 0 0 1 27.4 6.3 7.5 7.5 0 0 1 31 24z" fill="#f9c7b4"/><path d="M12 22a6 6 0 0 1 .2-12 8 8 0 0 1 14.6-1.6A5.6 5.6 0 0 1 29.5 22z" fill="#fbd9cb"/></svg>';
const SPARK = '<svg viewBox="0 0 10 10"><path d="M5 0q.6 4.4 5 5-4.4.6-5 5Q4.4 5.6 0 5q4.4-.6 5-5z" fill="currentColor"/></svg>';
function themeToggle() {
  return h(
    'button.theme-toggle',
    { title: 'Alternar tema claro/escuro', 'aria-label': 'Alternar tema claro/escuro', onclick: () => actions.toggleTheme() },
    h('span.tt-half.tt-sun', {}, icon('Sun')),
    h('span.tt-half.tt-moon', {}, icon('Moon'), h('i.tt-spark.s1', { html: SPARK }), h('i.tt-spark.s2', { html: SPARK }), h('i.tt-spark.s3', { html: SPARK })),
    h('span.tt-knob', { html: CLOUD_SVG }),
  );
}

on('hub:open-page', (f) => showHubFilter(f));
function showHubFilter(f) {
  activate(tabs[0]);
  emit('hub:filter', f);
  updateRail(f);
}
function updateRail(f) {
  els.rail.querySelectorAll('.rail-btn').forEach((b) => b.classList.toggle('active', active?.kind === 'hub' ? b.dataset.id === ({ review: 'notebook' }[f ?? state.hubFilter] ?? f ?? state.hubFilter ?? 'all') : (active?.kind === 'settings' && b.dataset.id === 'settings') || (active?.kind === 'pdftools' && b.dataset.id === 'pdftools') || (active?.kind === 'vault' && b.dataset.id === 'vault')));
  if (f) state.hubFilter = f;
}

/** Hides the buttons of features turned off in Settings › Recursos. */
const RAIL_FEATURE = { vault: 'vault', bills: 'bills', stats: 'stats', notebook: 'notebook', find: 'find', pdftools: 'pdftools' };
function applyFeatures() {
  els.rail.querySelectorAll('.rail-btn').forEach((b) => {
    const f = RAIL_FEATURE[b.dataset.id];
    b.hidden = !!f && !feat(f);
  });
  if (split && !feat('split')) unsplit();
  if (!feat('vault')) for (const t of tabs.filter((x) => x.kind === 'vault')) closeTab(t, { force: true });
}

// ---------------- tabs ----------------
function tabDot(kind) {
  return TYPE_COLOR[kind] || '#a08f80';
}

function renderTabEl(tab) {
  const el = tab.el;
  el.className = 'tab' + (tab === active ? ' active' : '') + (split && tab !== active && (tab === split.a || tab === split.b) ? ' paired' : '') + (tab.dirty ? ' dirty' : '') + (tab.kind === 'hub' ? ' home' : '');
  el.title = tab.path || tab.title;
  if (tab.kind === 'hub') {
    el.replaceChildren(icon('LibraryBig'), h('span.tab-title', {}, 'Estante'));
    return;
  }
  el.replaceChildren(
    tab.kind === 'settings' ? icon('Settings') : tab.kind === 'compare' ? icon('GitCompare') : tab.kind === 'pdftools' ? icon('Layers') : tab.kind === 'vault' ? icon('LockKeyhole') : h('span.dot', { style: { background: tabDot(tab.kind) } }),
    h('span.tab-title', {}, tab.title),
    h('button.tab-close', { title: 'Fechar (Ctrl+W)', onclick: (e) => (e.stopPropagation(), closeTab(tab)) }, icon('X')),
  );
}

function addTab(kind, { path = null, title = '' } = {}) {
  const view = h('div.view');
  els.views.append(view);
  const tab = { id: ++tabSeq, kind, path, title, view, dirty: false };
  tab.el = h('div.tab', {
    onclick: () => activate(tab),
    onauxclick: (e) => e.button === 1 && tab.kind !== 'hub' && closeTab(tab),
    oncontextmenu: (e) => (e.preventDefault(), tabMenu(tab)),
  });
  els.tabs.append(tab.el);
  tabs.push(tab);
  renderTabEl(tab);
  return tab;
}

async function loadTab(tab) {
  tab.pendingLoad = false;
  try {
    await tab.inst.load();
  } catch (e) {
    console.error(e);
    toast('Erro ao abrir: ' + (e?.message || e), 'err', 5000);
  }
}

function activate(tab) {
  if (!tab) return;
  if (tab.pendingLoad) requestAnimationFrame(() => loadTab(tab));
  closeMenu();
  const prev = active;
  // a tab chosen while the screen is split takes the place of the pane in use
  if (split && tab !== split.a && tab !== split.b) {
    if (prev === split.a) split.a = tab;
    else split.b = tab;
    if (split.a === split.b) split = null;
  }
  if (prev && prev !== tab) lastActive = prev;
  active = tab;
  layoutViews();
  for (const t of tabs) renderTabEl(t);
  if (prev !== tab) tab.inst?.onActivate?.();
  if (tab.kind !== 'hub' || prev?.kind !== 'hub') updateRail();
  tab.el.scrollIntoView({ inline: 'nearest' });
  document.title = tab.kind === 'hub' ? 'InkShelf' : `${tab.title} — InkShelf`;
  saveSession();
}

async function closeTab(tab, { force = false } = {}) {
  if (tab.kind === 'hub') return true;
  if (!force && tab.inst?.isDirty?.()) {
    activate(tab);
    const r = await confirm('Salvar alterações?', `“${tab.title}” tem alterações que ainda não foram salvas.`, { ok: 'Salvar', extra: 'Não salvar', cancel: 'Cancelar' });
    if (r === 'cancel') return false;
    if (r === 'ok') {
      const ok = await tab.inst.save();
      if (!ok) return false;
    }
  }
  const idx = tabs.indexOf(tab);
  tab.inst?.destroy?.();
  tab.view.remove();
  tab.el.remove();
  tabs.splice(idx, 1);
  if (lastActive === tab) lastActive = null;
  if (split && (split.a === tab || split.b === tab)) {
    const other = split.a === tab ? split.b : split.a;
    split = null;
    if (active === tab) return activate(other), saveSession(), true;
    layoutViews();
  }
  if (active === tab) activate(tabs[Math.min(idx, tabs.length - 1)] || tabs[0]);
  saveSession();
  return true;
}

function saveSession() {
  if (!state.ready) return;
  const kept = tabs.filter((t) => (t.path && t.kind !== 'hub') || t.kind === 'settings');
  const list = kept.map((t) => ({ kind: t.kind, path: t.path }));
  const act = active && active.kind !== 'hub' ? kept.indexOf(active) : -1;
  // the hub is -2 in a saved split
  const at = (t) => (t.kind === 'hub' ? -2 : kept.indexOf(t));
  const sp = split ? [at(split.a), at(split.b)] : null;
  setSetting({ session: { tabs: list, active: act, split: sp && !sp.includes(-1) ? sp : null } });
}

// ---------------- split screen ----------------
function layoutViews() {
  if (split && !(tabs.includes(split.a) && tabs.includes(split.b) && split.a !== split.b)) split = null;
  els.views.classList.toggle('split', !!split);
  els.views.style.setProperty('--split', `${(state.settings.splitRatio || 0.5) * 100}%`);
  els.divider.hidden = !split;
  for (const t of tabs) {
    const side = split ? (t === split.a ? 'a' : t === split.b ? 'b' : '') : '';
    t.view.classList.toggle('pane-a', side === 'a');
    t.view.classList.toggle('pane-b', side === 'b');
    t.view.classList.toggle('focused', !!side && t === active);
    t.view.classList.toggle('active', side ? true : t === active);
    if (side && t.pendingLoad) requestAnimationFrame(() => t.pendingLoad && loadTab(t));
  }
}

/** Shows `other` beside the tab in use (or `active` beside it when it is already the one in use). */
function splitWith(other, { left = null } = {}) {
  const keep = left || (other === active ? lastActive : active);
  if (!other || !keep || keep === other || !tabs.includes(keep)) return toast('Abra outra aba para ver as duas lado a lado.', 'info');
  split = { a: keep, b: other };
  activate(other);
}
function unsplit() {
  if (!split) return;
  split = null;
  activate(active);
}
actions.splitWith = splitWith;
actions.unsplit = unsplit;
/** Opens a file in the right half, keeping what is on screen in the left. */
actions.openBeside = async (p) => {
  // from the shelf, the file goes beside the tab that was open before it
  const keep = active?.kind === 'hub' && !split && lastActive && tabs.includes(lastActive) ? lastActive : active;
  const tab = await actions.openPath(p, { activateTab: false });
  if (!tab) return;
  if (tab === keep) return activate(tab);
  if (split && (tab === split.a || tab === split.b)) return activate(tab);
  split = { a: keep, b: tab };
  activate(tab);
};

function tabMenu(tab) {
  const inSplit = split && (tab === split.a || tab === split.b);
  const items = [];
  if (!feat('split')) {
    /* split screen turned off */
  } else if (inSplit) {
    items.push({ label: 'Trocar os lados', icon: 'ArrowLeftRight', onClick: () => ((split = { a: split.b, b: split.a }), activate(active)) });
    items.push({ label: 'Voltar para uma aba só', icon: 'Square', hint: 'Ctrl+\\', onClick: () => unsplit() });
  } else {
    const keep = tab === active ? lastActive : active;
    if (keep && tabs.includes(keep) && keep !== tab) items.push({ label: tab === active ? `Ver ao lado de “${short(keep.title)}”` : 'Abrir ao lado', icon: 'Columns2', hint: tab === active ? 'Ctrl+\\' : '', onClick: () => splitWith(tab, { left: keep }) });
  }
  if (tab.kind !== 'hub') {
    if (items.length) items.push({ sep: true });
    items.push({ label: 'Fechar', icon: 'X', hint: 'Ctrl+W', onClick: () => closeTab(tab) });
    items.push({ label: 'Fechar as outras', icon: 'ListX', onClick: async () => { for (const t of tabs.filter((x) => x !== tab && x.kind !== 'hub')) if (!(await closeTab(t))) break; } });
  }
  if (items.length) showMenu(tab.el, items);
}
const short = (t) => (t.length > 28 ? t.slice(0, 27) + '…' : t);

function setupDivider() {
  const d = els.divider;
  d.addEventListener('dblclick', () => (setSetting({ splitRatio: 0.5 }), layoutViews()));
  d.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    d.setPointerCapture(e.pointerId);
    els.views.classList.add('resizing');
    const box = els.views.getBoundingClientRect();
    let ratio = state.settings.splitRatio || 0.5;
    const move = (ev) => {
      ratio = Math.min(0.7, Math.max(0.3, (ev.clientX - box.left) / box.width));
      els.views.style.setProperty('--split', `${ratio * 100}%`);
    };
    const up = () => {
      d.removeEventListener('pointermove', move);
      els.views.classList.remove('resizing');
      setSetting({ splitRatio: Math.round(ratio * 1000) / 1000 });
    };
    d.addEventListener('pointermove', move);
    d.addEventListener('pointerup', up, { once: true });
    d.addEventListener('lostpointercapture', up, { once: true });
  });
}

// ---------------- actions ----------------
actions.openPath = async (p, { activateTab = true } = {}) => {
  if (!SUPPORTED.includes(pathUtil.ext(p))) {
    toast('Formato não suportado: ' + pathUtil.ext(p), 'err');
    return;
  }
  const existing = tabs.find((t) => t.path && t.path.toLowerCase() === p.toLowerCase());
  if (existing) {
    if (activateTab) activate(existing);
    return existing;
  }
  if (!(await window.shelf.file.exists(p))) {
    toast('Arquivo não encontrado', 'err');
    return;
  }
  // a file opened in passing: if it is a document or a bill it stays in Recentes only
  const item = await window.shelf.library.upsert(p, 'opened');
  const kind = kindOf(p);
  const tab = addTab(kind, { path: p, title: item?.title && (kind === 'pdf' || kind === 'epub' || kind === 'comic') ? item.title : pathUtil.stem(p) });
  const opts = { path: p, item, onTitle: (t, np) => ((tab.title = t), np && (tab.path = np), renderTabEl(tab), saveSession()), onDirty: (d) => ((tab.dirty = d), renderTabEl(tab)) };
  if (kind === 'pdf') {
    const { PdfReader } = await import('./reader/pdf-reader.js');
    tab.inst = new PdfReader(tab.view, opts);
  } else if (kind === 'comic') {
    const { ComicReader } = await import('./reader/comic-reader.js');
    tab.inst = new ComicReader(tab.view, opts);
  } else if (kind === 'epub') {
    const { EpubReader } = await import('./reader/epub-reader.js');
    tab.inst = new EpubReader(tab.view, opts);
  } else {
    const { DocEditor } = await import('./editor/doc-editor.js');
    tab.inst = new DocEditor(tab.view, opts);
  }
  if (activateTab) {
    activate(tab);
    await loadTab(tab);
  } else {
    tab.pendingLoad = true;
    renderTabEl(tab);
  }
  return tab;
};

actions.openItem = (it) => actions.openPath(it.path);
/** Opens a file at a search result: the page, chapter or section, with the words marked. */
actions.openSearchHit = async (p, loc, text) => {
  const tab = await actions.openPath(p);
  const r = tab?.inst;
  if (!r) return;
  for (let i = 0; i < 60 && !(r.pdf || r.rendition || r.editor); i++) await new Promise((res) => setTimeout(res, 100));
  await new Promise((res) => setTimeout(res, 300));
  if (loc?.page && r.goToSearchHit) r.goToSearchHit({ page: loc.page }, text.toLowerCase());
  else if (loc?.href && r.rendition) {
    await r.rendition.display(loc.href).catch(() => {});
    r.lastQuery = text;
    r.openSide('search');
  } else if (r.editor) {
    if (loc?.chapter && r.story) return r.story.openChapter(loc.chapter, { find: text });
    r.toggleFind(true);
    r.findInput.value = text;
    r.editor.commands.setSearchTerm(text);
    r.editor.commands.gotoMatch?.(1);
  }
};
/** Opens a book at one of its highlights. */
actions.openHighlight = async (p, hlId) => {
  const tab = await actions.openPath(p);
  const r = tab?.inst;
  if (!r?.goToHighlight) return;
  for (let i = 0; i < 40 && !r.ann?.highlights; i++) await new Promise((res) => setTimeout(res, 100));
  const hl = r.ann.highlights.find((x) => x.id === hlId);
  if (hl) setTimeout(() => r.goToHighlight(hl), 500);
};

/** Closes a file's tab without asking and opens it again (after restoring a version). */
actions.reopenPath = async (p) => {
  const tab = tabs.find((t) => t.path && t.path.toLowerCase() === p.toLowerCase());
  if (tab) await closeTab(tab, { force: true });
  return actions.openPath(p);
};

actions.newStory = () => actions.newDocument({ story: true });
actions.newFromTemplate = async () => {
  const { templateDialog } = await import('./editor/templates.js');
  const template = await templateDialog();
  if (template) await actions.newDocument({ template });
};
actions.newDocument = async ({ story = false, template = null } = {}) => {
  const { DocEditor } = await import('./editor/doc-editor.js');
  const tab = addTab(story || template ? 'inks' : 'md', { title: story ? 'Nova história' : template?.name || 'Sem título' });
  tab.inst = new DocEditor(tab.view, {
    story,
    template,
    onTitle: (t, np) => {
      tab.title = t;
      if (np) {
        tab.path = np;
        tab.kind = kindOf(np);
      }
      renderTabEl(tab);
      saveSession();
    },
    onDirty: (d) => ((tab.dirty = d), renderTabEl(tab)),
  });
  tab.title = tab.inst.title;
  activate(tab);
  await tab.inst.load();
};

actions.openDialog = async () => {
  const files = await window.shelf.dialog.open('docs', true);
  for (const f of files) await actions.openPath(f);
};

actions.openSettings = async () => {
  let tab = tabs.find((t) => t.kind === 'settings');
  if (!tab) {
    const { SettingsView } = await import('./settings/settings.js');
    tab = addTab('settings', { title: 'Configurações' });
    tab.inst = new SettingsView(tab.view);
  }
  activate(tab);
};

actions.showHub = () => activate(tabs[0]);

actions.openCompare = async (a, b) => {
  const { CompareView } = await import('./hub/compare.js');
  const tab = addTab('compare', { title: `${pathUtil.stem(a)} × ${pathUtil.stem(b)}` });
  tab.inst = new CompareView(tab.view, { a, b });
  activate(tab);
  await tab.inst.load();
};

/** The PDF tools screen; with paths, they are added to it (a new screen when the open one has pages). */
actions.openPdfTools = async (paths = []) => {
  let tab = tabs.find((t) => t.kind === 'pdftools');
  if (tab && paths.length && tab.inst.pages.length) tab = null;
  if (!tab) {
    const { PdfTools } = await import('./hub/pdf-tools.js');
    tab = addTab('pdftools', { title: 'Ferramentas de PDF' });
    tab.inst = new PdfTools(tab.view, { paths });
    activate(tab);
    await tab.inst.load();
  } else {
    activate(tab);
    if (paths.length) await tab.inst.addFiles(paths);
  }
  return tab;
};

/** The vault (one tab); it opens locked. */
actions.openVault = async () => {
  let tab = tabs.find((t) => t.kind === 'vault');
  if (!tab) {
    const { VaultView } = await import('./hub/vault.js');
    tab = addTab('vault', { title: 'Cofre' });
    tab.inst = new VaultView(tab.view);
    activate(tab);
    await tab.inst.load();
  } else activate(tab);
  return tab;
};

actions.toggleTheme = () => setSetting({ theme: effectiveDark() ? 'light' : 'dark' });

// ---------------- drag & drop ----------------
function setupDrop() {
  let depth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    depth++;
    if (active?.kind === 'hub' || active?.kind === 'pdf' || active?.kind === 'epub' || active?.kind === 'comic' || active?.kind === 'settings') els.drop.classList.add('on');
  });
  window.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    depth = Math.max(0, depth - 1);
    if (!depth) els.drop.classList.remove('on');
  });
  window.addEventListener('dragover', (e) => hasFiles(e) && e.preventDefault());
  window.addEventListener('drop', async (e) => {
    depth = 0;
    els.drop.classList.remove('on');
    if (e.defaultPrevented || !hasFiles(e)) return;
    e.preventDefault();
    const paths = [...e.dataTransfer.files].map((f) => window.shelf.file.pathFor(f)).filter((p) => p && SUPPORTED.includes(pathUtil.ext(p)));
    if (!paths.length) {
      toast('Arraste arquivos PDF, EPUB, Word, MD, TXT, INKS ou quadrinhos (CBZ/CBR)', 'info');
      return;
    }
    if (active?.kind === 'hub' && paths.length > 1) {
      await window.shelf.library.import(paths);
      toast(`${paths.length} arquivos adicionados à estante`);
    } else if (active?.kind === 'hub') {
      await window.shelf.library.import(paths);
      toast('Adicionado à estante');
    } else for (const p of paths) await actions.openPath(p);
  });
}

// ---------------- shortcuts ----------------
function setupFullscreenAndErrors() {
  window.shelf.win.onFullscreen((on) => {
    document.body.classList.toggle('fullscreen', on);
    emit('fullscreen', on);
    setTimeout(() => window.dispatchEvent(new Event('resize')), 120);
  });
  let last = 0;
  const report = (msg) => {
    console.error(msg);
    window.shelf.debug?.log('ERROR ' + msg);
    if (performance.now() - last < 4000) return;
    last = performance.now();
    toast('Algo deu errado: ' + String(msg).slice(0, 140), 'err');
  };
  window.addEventListener('error', (e) => e.message && !/ResizeObserver/.test(e.message) && report(e.message + (e.error?.stack ? ' | ' + e.error.stack.split('\n').slice(0, 3).join(' < ') : '')));
  window.addEventListener('unhandledrejection', (e) => report(e.reason?.message || e.reason));
}

/** A link pasted on the shelf (not into a field) is saved to read later. */
function setupPaste() {
  window.addEventListener('paste', (e) => {
    if (active?.kind !== 'hub' || e.target.closest?.('input, textarea, [contenteditable]')) return;
    const text = (e.clipboardData?.getData('text/plain') || '').trim();
    if (!/^https?:\/\/\S+$/i.test(text) || !feat('later')) return;
    e.preventDefault();
    import('./hub/articles.js').then((m) => m.saveArticle(text));
  });
}

function setupKeys() {
  document.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (e.key === 'F11') {
      e.preventDefault();
      window.shelf.win.fullscreen();
      return;
    }
    if (e.key === 'Escape' && document.body.classList.contains('fullscreen')) {
      window.shelf.win.fullscreen(false);
      return;
    }
    if (!(e.ctrlKey || e.metaKey)) {
      // keys typed while nothing is focused go to the active reader
      if ((e.target === document.body || e.target === active?.view) && active?.inst?.onKey && active.inst.stage) active.inst.onKey(e);
      return;
    }
    if (k === 'n' && !e.shiftKey) (e.preventDefault(), actions.newDocument());
    else if (k === 'o') (e.preventDefault(), actions.openDialog());
    else if (k === 'w') (e.preventDefault(), active && closeTab(active));
    else if (e.key === '\\' || e.code === 'Backslash' || e.code === 'IntlBackslash') (e.preventDefault(), split ? unsplit() : feat('split') && splitWith(active));
    else if (k === ',') (e.preventDefault(), actions.openSettings());
    else if (k === 'p' && active?.inst?.printDialog) (e.preventDefault(), active.inst.printDialog());
    else if (k === 'tab') {
      e.preventDefault();
      const i = tabs.indexOf(active);
      activate(tabs[(i + (e.shiftKey ? -1 : 1) + tabs.length) % tabs.length]);
    } else if (k === 'k' && active?.kind === 'hub') {
      e.preventDefault();
      state.hub.focusSearch();
    }
  });
}

// ---------------- close ----------------
async function onRequestClose() {
  if (await prepareQuit()) window.shelf.app.closeConfirmed();
}
/** Asks about unsaved documents and saves the session; false when the user cancels. */
async function prepareQuit() {
  const dirty = tabs.filter((t) => t.inst?.isDirty?.());
  if (dirty.length) {
    const r = await confirm(
      'Fechar a InkShelf?',
      dirty.length === 1 ? `“${dirty[0].title}” tem alterações não salvas.` : `${dirty.length} documentos têm alterações não salvas.`,
      { ok: 'Salvar e fechar', extra: 'Fechar sem salvar', cancel: 'Cancelar' },
    );
    if (r === 'cancel') return false;
    if (r === 'ok') {
      for (const t of dirty) {
        activate(t);
        const ok = await t.inst.save();
        if (!ok) return false;
      }
    }
  }
  saveSession();
  for (const t of tabs) {
    t.inst?.saveAnn?.flush?.();
    if (t.kind === 'vault') t.inst.lock?.();
  }
  await new Promise((r) => setTimeout(r, 120));
  return true;
}

// ---------------- updates ----------------
actions.installUpdate = async () => {
  if (!(await prepareQuit())) return;
  const st = await window.shelf.update.install();
  if (st?.kind === 'deb' && st.status === 'ready' && st.error) {
    // pkexec missing or the password was not given: the system installer can do it
    const t = toast(h('span', {}, st.error === 'cancelado' ? 'Instalação cancelada.  ' : 'Não deu para instalar daqui.  ', h('button.toast-act', { onclick: () => (t.remove(), window.shelf.update.openFile()) }, 'Abrir no instalador do sistema')), 'info', 12000);
  }
};
let updateToastFor = null;
function onUpdateState(st) {
  emit('update', st);
  if (st.status === 'ready' && updateToastFor !== st.version) {
    updateToastFor = st.version;
    const t = toast(
      h('span', {}, `InkShelf ${st.version} baixado.  `,
        h('button.toast-act', { onclick: () => (t.remove(), actions.installUpdate()) }, st.kind === 'deb' ? 'Instalar agora' : 'Reiniciar e atualizar'),
        ' ', h('button.toast-act', { onclick: () => t.remove() }, 'Depois')),
      'info', 30000,
    );
  } else if (st.status === 'available' && !st.asset && updateToastFor !== st.version) {
    // a copy that cannot update itself (e.g. unpacked): point to the download page
    updateToastFor = st.version;
    const t = toast(h('span', {}, `InkShelf ${st.version} disponível.  `, h('button.toast-act', { onclick: () => (t.remove(), window.shelf.update.page()) }, 'Baixar')), 'info', 15000);
  }
}

// ---------------- boot ----------------
async function boot() {
  state.settings = await window.shelf.settings.get();
  state.systemDark = await window.shelf.theme.systemDark();
  applyTheme();
  const lib = await window.shelf.library.list();
  state.items = lib.items;
  state.folders = lib.folders;

  buildShell();
  const hubTab = addTab('hub', { title: 'Estante' });
  state.hub = tabs[0].inst = new Hub(hubTab.view);
  activate(hubTab);

  on('settings', (_s, patch) => {
    if ('features' in (patch || {})) applyFeatures();
    if ('theme' in patch) applyTheme();
  });
  window.shelf.theme.onSystemChange((d) => {
    state.systemDark = d;
    applyTheme();
  });
  window.shelf.library.onChange((l) => {
    state.items = l.items;
    state.folders = l.folders;
    emit('library');
  });
  // settings merged in from another computer (sync)
  window.shelf.settings.onChanged?.((patch) => {
    Object.assign(state.settings, patch);
    emit('settings', state.settings, patch);
  });
  window.shelf.sync?.onChanged((c) => {
    const n = (c.highlights || 0) + (c.items || 0);
    if (n || c.kindle || c.review) toast('Sincronizado com outro computador');
  });
  window.shelf.app.onOpenFiles((files) => files.forEach((f) => actions.openPath(f)));
  window.shelf.app.onRequestClose(onRequestClose);
  window.shelf.update?.onState(onUpdateState);
  window.shelf.app.onNavigate?.((page) => showHubFilter(page));
  setupDrop();
  setupKeys();
  setupPaste();
  setupFullscreenAndErrors();
  loadGoogleInstalled();

  // restore last session
  const sess = state.settings.session || { tabs: [] };
  const restored = [];
  for (const t of sess.tabs || []) {
    if (t.kind === 'settings') {
      await actions.openSettings();
      restored.push(tabs.find((x) => x.kind === 'settings'));
    }
    else if (t.path && (await window.shelf.file.exists(t.path))) restored.push(await actions.openPath(t.path, { activateTab: false }));
    else restored.push(null);
  }
  const target = sess.active >= 0 ? restored[sess.active] : null;
  state.ready = true;
  const sp = sess.split;
  const pick = (i) => (i === -2 ? hubTab : restored[i]);
  if (sp && pick(sp[0]) && pick(sp[1]) && pick(sp[0]) !== pick(sp[1])) {
    split = { a: pick(sp[0]), b: pick(sp[1]) };
    activate(target === split.a || target === split.b ? target : split.b);
  } else activate(target && tabs.includes(target) ? target : hubTab);

  const files = await window.shelf.app.takeOpenFiles();
  for (const f of files) await actions.openPath(f);
}

boot().catch((e) => {
  console.error(e);
  document.body.append(h('pre', { style: { padding: '20px', color: 'crimson' } }, String(e?.stack || e)));
});
