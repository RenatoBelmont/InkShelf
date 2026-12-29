import { app, BrowserWindow, ipcMain, dialog, protocol, net, shell, nativeTheme, Menu, Tray, nativeImage, Notification, screen } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Library, SUPPORTED, idFor } from './library.mjs';
import { JsonStore } from './store.mjs';
import { systemFonts, GoogleFonts } from './fonts.mjs';
import { Versions } from './versions.mjs';
import { ReadingStats } from './stats.mjs';
import { ContentIndex } from './content-index.mjs';
import { Voices } from './voices.mjs';
import { Sync } from './sync.mjs';
import { Review } from './review.mjs';
import { Kindle } from './kindle.mjs';
import { define, translate } from './lookup.mjs';
import { Reminders } from './reminders.mjs';
import { VaultStore } from './vault.mjs';
import { Updater, RELEASES_PAGE } from './updater.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, '..', 'dist');
const DEV_URL = process.env.INKSHELF_DEV_URL;

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
  { scheme: 'shelf', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, bypassCSP: true } },
]);

if (process.env.INKSHELF_USERDATA) app.setPath('userData', process.env.INKSHELF_USERDATA);

if (!app.requestSingleInstanceLock()) {
  // another InkShelf is running: it receives our files via 'second-instance'
  app.exit(0);
}

let win = null;
let library = null;
let settings = null;
let gfonts = null;
let forceClose = false;
let quitting = false; // closing for real (not to the tray)
let tray = null;
let updater = null;
let reminders = null;
let syncer = null;
let syncedOnQuit = false;
const startHidden = process.argv.includes('--hidden');
const exportPages = new Map();
const pendingFiles = [];
let rendererReady = false; // set once the page has asked for pending files
const dataDir = () => app.getPath('userData');

const DEFAULT_SETTINGS = {
  theme: 'light', // light | dark | system
  readerMode: 'spread', // spread | flip | scroll
  readerTheme: 'paper', // paper | sepia | night
  readerZoom: 1,
  editorFont: 'Literata',
  editorFontSize: 17,
  editorWidth: 780,
  autosave: true,
  spellcheck: true,
  session: { tabs: [], active: null },
  sidebarCollapsed: false,
  sort: 'recent',
  view: 'shelf',
  billReminders: true,
  syncAuto: true,
  remindDays: 3,
  closeToTray: true,
};

function filesFromArgv(argv, cwd = process.cwd()) {
  return argv
    .slice(1)
    .filter((a) => a && !a.startsWith('-'))
    .map((a) => a.replace(/^"(.*)"$/, '$1'))
    .map((a) => (/^file:\/\//i.test(a) ? fileURLToPath(a) : a))
    .map((a) => path.resolve(cwd, a))
    .filter((a) => SUPPORTED.includes(path.extname(a).toLowerCase()) && fs.existsSync(a));
}

function sendOpenFiles(files) {
  if (!files.length) return;
  if (rendererReady && win && !win.isDestroyed() && !win.webContents.isLoading()) {
    win.webContents.send('app:open-files', files);
  } else {
    pendingFiles.push(...files);
  }
}

app.on('second-instance', (_e, argv, workingDirectory) => {
  sendOpenFiles(filesFromArgv(argv, workingDirectory || process.cwd()));
  if (win) {
    win.show();
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

function isDark() {
  const t = settings.get('theme');
  return t === 'dark' || (t === 'system' && nativeTheme.shouldUseDarkColors);
}

function overlayColors(dark = isDark()) {
  return dark
    ? { color: '#00000000', symbolColor: '#f3e9da', height: 44 }
    : { color: '#00000000', symbolColor: '#4a3b30', height: 44 };
}

/**
 * Window size that fits the screen it opens on (without the taskbar): a size
 * saved on a bigger monitor, or the default on a 1366×768 notebook, would put
 * the bottom of the window out of sight.
 */
function fittedBounds() {
  const saved = settings.get('bounds');
  const want = saved || { width: 1360, height: 860 };
  const display = saved ? screen.getDisplayMatching({ x: saved.x ?? 0, y: saved.y ?? 0, width: want.width, height: want.height }) : screen.getPrimaryDisplay();
  const area = display.workArea;
  const width = Math.min(want.width, area.width);
  const height = Math.min(want.height, area.height);
  // small screen with no size chosen yet: use all of it
  const fill = !saved && (want.width > area.width || want.height > area.height);
  let { x, y } = want;
  if (x == null || y == null || x < area.x || y < area.y || x + width > area.x + area.width || y + height > area.y + area.height) {
    x = area.x + Math.round((area.width - width) / 2);
    y = area.y + Math.round((area.height - height) / 2);
  }
  return { bounds: { x, y, width, height }, fill };
}

/**
 * Linux has no login items: a .desktop file in ~/.config/autostart does it.
 * An AppImage is started through its own file (APPIMAGE), not the mounted copy.
 */
function linuxAutostart(on) {
  const dir = path.join(process.env.XDG_CONFIG_HOME || path.join(app.getPath('home'), '.config'), 'autostart');
  const file = path.join(dir, 'inkshelf.desktop');
  if (!on) {
    fs.rmSync(file, { force: true });
    return false;
  }
  const exe = process.env.APPIMAGE || process.execPath;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, ['[Desktop Entry]', 'Type=Application', 'Name=InkShelf', `Exec="${exe}" --hidden`, 'Icon=inkshelf', 'X-GNOME-Autostart-enabled=true', 'NoDisplay=false', 'Comment=Avisos de contas a vencer', ''].join('\n'));
  return true;
}

function createWindow() {
  const { bounds, fill } = fittedBounds();
  win = new BrowserWindow({
    ...bounds,
    minWidth: 980,
    minHeight: 640,
    show: false,
    backgroundColor: isDark() ? '#1d1916' : '#e9dfd2',
    title: 'InkShelf',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: process.platform === 'darwin' ? undefined : overlayColors(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: true,
    },
  });
  if (settings.get('maximized') || fill) win.maximize();
  // started with Windows: stay in the tray until called
  win.once('ready-to-show', () => !startHidden && win.show());
  win.on('enter-full-screen', () => win.webContents.send('win:fullscreen-changed', true));
  win.on('leave-full-screen', () => win.webContents.send('win:fullscreen-changed', false));
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.control && input.shift && input.key.toLowerCase() === 'i') win.webContents.toggleDevTools();
  });
  win.webContents.session.setSpellCheckerLanguages(['pt-BR', 'en-US']);
  win.webContents.session.setPermissionRequestHandler((_wc, _perm, cb) => cb(true));
  win.webContents.session.setPermissionCheckHandler(() => true);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:|^mailto:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('app://') && !url.startsWith(DEV_URL || '@@')) {
      e.preventDefault();
      if (/^https?:|^mailto:/.test(url)) shell.openExternal(url);
    }
  });
  win.webContents.on('context-menu', (_e, params) => {
    const items = [];
    if (params.misspelledWord) {
      for (const s of params.dictionarySuggestions.slice(0, 6)) {
        items.push({ label: s, click: () => win.webContents.replaceMisspelling(s) });
      }
      if (!params.dictionarySuggestions.length) items.push({ label: 'Sem sugestões', enabled: false });
      items.push({
        label: 'Adicionar ao dicionário',
        click: () => win.webContents.session.addWordToSpellCheckerDictionary(params.misspelledWord),
      });
      items.push({ type: 'separator' });
    }
    if (params.isEditable) {
      items.push({ label: 'Recortar', role: 'cut' }, { label: 'Copiar', role: 'copy' }, { label: 'Colar', role: 'paste' });
      items.push({ label: 'Selecionar tudo', role: 'selectAll' });
    } else if (params.selectionText) {
      items.push({ label: 'Copiar', role: 'copy' });
    }
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });

  const saveBounds = () => {
    if (!win || win.isDestroyed()) return;
    settings.set('maximized', win.isMaximized());
    if (!win.isMaximized() && !win.isMinimized()) settings.set('bounds', win.getBounds());
  };
  win.on('resize', saveBounds);
  win.on('move', saveBounds);
  win.on('close', (e) => {
    if (!forceClose) {
      e.preventDefault();
      win.webContents.send('app:request-close');
    }
  });
  // files are handed over only when the page asks for them (app:takeOpenFiles),
  // so nothing is sent before the page is listening
  win.webContents.on('did-start-loading', () => (rendererReady = false));
  win.webContents.on('render-process-gone', () => (rendererReady = false));

  if (DEV_URL) win.loadURL(DEV_URL);
  else win.loadURL('app://inkshelf/index.html');
}

function registerProtocols() {
  protocol.handle('app', (req) => {
    const url = new URL(req.url);
    let rel = decodeURIComponent(url.pathname);
    if (rel.startsWith('/__export/')) {
      const html = exportPages.get(rel.slice(10));
      return new Response(html || 'expired', { headers: { 'content-type': 'text/html; charset=utf-8' } });
    }
    if (rel === '/' || !rel) rel = '/index.html';
    const file = path.normalize(path.join(DIST, rel));
    if (!file.startsWith(DIST)) return new Response('forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  protocol.handle('shelf', async (req) => {
    const url = new URL(req.url);
    const p = decodeURIComponent(url.pathname.slice(1));
    try {
      await fs.promises.access(p);
    } catch {
      return new Response('not found', { status: 404 });
    }
    return net.fetch(pathToFileURL(p).toString());
  });
}

function textFilters(kind) {
  if (kind === 'pdfimg') return [{ name: 'PDF e imagens', extensions: ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }, { name: 'PDF', extensions: ['pdf'] }, { name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }];
  if (kind === 'image') return [{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'] }];
  if (kind === 'docs')
    return [
      { name: 'Documentos suportados', extensions: ['pdf', 'epub', 'md', 'markdown', 'txt', 'inks', 'docx', 'doc', 'cbz', 'cbr'] },
      { name: 'PDF', extensions: ['pdf'] },
      { name: 'EPUB', extensions: ['epub'] },
      { name: 'Markdown', extensions: ['md', 'markdown'] },
      { name: 'Texto', extensions: ['txt'] },
      { name: 'Documento InkShelf', extensions: ['inks'] },
      { name: 'Word', extensions: ['docx', 'doc'] },
      { name: 'Quadrinhos', extensions: ['cbz', 'cbr'] },
    ];
  return [];
}

function registerIpc() {
  ipcMain.handle('settings:get', () => settings.get());
  ipcMain.handle('settings:set', (_e, patch) => {
    settings.merge(patch);
    if ('theme' in patch && win) {
      try {
        win.setTitleBarOverlay(overlayColors());
      } catch { /* not supported */ }
      win.setBackgroundColor(isDark() ? '#1d1916' : '#e9dfd2');
    }
    return settings.get();
  });
  ipcMain.handle('theme:systemDark', () => nativeTheme.shouldUseDarkColors);
  nativeTheme.on('updated', () => win?.webContents.send('theme:system-changed', nativeTheme.shouldUseDarkColors));
  ipcMain.handle('win:overlay', (_e, dark) => {
    try {
      win.setTitleBarOverlay(overlayColors(dark));
    } catch { /* ignore */ }
  });
  ipcMain.handle('win:fullscreen', async (_e, on) => {
    const want = on ?? !win.isFullScreen();
    if (want === win.isFullScreen()) return want;
    // Windows: a maximized frameless window must be restored before going full screen
    if (want && win.isMaximized()) {
      win.__wasMaximized = true;
      win.unmaximize();
    }
    win.setFullScreen(want);
    if (!want && win.__wasMaximized) {
      win.__wasMaximized = false;
      setTimeout(() => win.maximize(), 60);
    }
    return want;
  });

  // ---------- Library ----------
  ipcMain.handle('library:list', () => library.list());
  ipcMain.handle('library:addFolder', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Escolha uma pasta para acompanhar', properties: ['openDirectory', 'multiSelections'] });
    if (r.canceled) return library.list();
    r.filePaths.forEach((f) => library.addFolder(f));
    return library.list();
  });
  ipcMain.handle('library:removeFolder', (_e, dir) => {
    library.removeFolder(dir);
    return library.list();
  });
  ipcMain.handle('library:import', async (_e, paths) => {
    let files = paths;
    if (!files) {
      const r = await dialog.showOpenDialog(win, { title: 'Importar arquivos', properties: ['openFile', 'multiSelections'], filters: textFilters('docs') });
      if (r.canceled) return [];
      files = r.filePaths;
    }
    return files.map((f) => library.upsert(f, 'manual', true)).filter(Boolean);
  });
  ipcMain.handle('library:upsert', (_e, file, source = 'manual') => library.upsert(file, source === 'opened' ? 'opened' : 'manual', true));
  ipcMain.handle('library:classifyPdf', (_e, id, info) => library.classifyPdf(id, info));
  ipcMain.handle('library:update', (_e, id, patch) => library.update(id, patch));
  ipcMain.handle('library:remove', (_e, id) => library.remove(id));
  ipcMain.handle('library:saveCover', (_e, id, dataUrl) => {
    const file = library.saveCover(id, dataUrl);
    return file;
  });
  ipcMain.handle('library:customCover', async (_e, id, clear) => {
    if (clear) return library.update(id, { customCover: null });
    const r = await dialog.showOpenDialog(win, { title: 'Escolha uma imagem de capa', properties: ['openFile'], filters: textFilters('image') });
    if (r.canceled) return null;
    return library.setCustomCover(id, r.filePaths[0]);
  });
  ipcMain.handle('library:idFor', (_e, p) => idFor(p));

  /** Orientation, paper, margins and columns of a .docx (only when they differ from a plain page). */
  const xmlEsc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Text columns into the last section's properties (schema order matters). */
function docxColumns(xml, columns) {
  const cols = `<w:cols w:num="${columns.num}" w:space="${columns.space}"/>`;
  const last = xml.lastIndexOf('<w:sectPr');
  if (last < 0) return xml;
  const end = xml.indexOf('</w:sectPr>', last);
  let sect = xml.slice(last, end);
  if (/<w:cols\b[^>]*\/>/.test(sect)) sect = sect.replace(/<w:cols\b[^>]*\/>/, cols);
  else {
    const after = /<w:(formProt|vAlign|noEndnote|titlePg|textDirection|bidi|rtlGutter|docGrid|printerSettings|sectPrChange)\b/.exec(sect);
    sect = after ? sect.slice(0, after.index) + cols + sect.slice(after.index) : sect + cols;
  }
  return xml.slice(0, last) + sect + xml.slice(end);
}

/** Real Word footnotes: the renderer marks each one with a ⟦FNn⟧ token. */
async function docxFootnotes(zip, xml, notes) {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const sep = (id, kind) => `<w:footnote w:type="${kind}" w:id="${id}"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:${kind}/></w:r></w:p></w:footnote>`;
  const body = notes
    .map((t, i) => `<w:footnote w:id="${i + 1}"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:rPr><w:vertAlign w:val="superscript"/><w:sz w:val="18"/></w:rPr><w:footnoteRef/></w:r><w:r><w:rPr><w:sz w:val="18"/></w:rPr><w:t xml:space="preserve"> ${xmlEsc(t)}</w:t></w:r></w:p></w:footnote>`)
    .join('');
  zip.file('word/footnotes.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:footnotes ${W}>${sep(-1, 'separator')}${sep(0, 'continuationSeparator')}${body}</w:footnotes>`);
  const relsPath = 'word/_rels/document.xml.rels';
  let rels = await zip.file(relsPath).async('string');
  if (!rels.includes('footnotes.xml')) rels = rels.replace('</Relationships>', '<Relationship Id="rIdInkFootnotes" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/></Relationships>');
  zip.file(relsPath, rels);
  let types = await zip.file('[Content_Types].xml').async('string');
  if (!types.includes('/word/footnotes.xml')) types = types.replace('</Types>', '<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/></Types>');
  zip.file('[Content_Types].xml', types);
  // the token sits alone in a superscript run: swap the whole run for the reference
  return xml.replace(/<w:r\b(?:(?!<w:r\b)[\s\S])*?⟦FN(\d+)⟧[\s\S]*?<\/w:r>/g, (_m, k) => `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="${k}"/></w:r>`);
}

/** Word table of contents: a TOC field that Word fills in (and updates) on opening. */
async function docxToc(zip, xml, toc) {
  const entries = (toc.entries || [])
    .map((e) => `<w:p><w:pPr><w:ind w:left="${(e.level - 1) * 360}"/><w:tabs><w:tab w:val="right" w:leader="dot" w:pos="9000"/></w:tabs></w:pPr><w:r><w:t xml:space="preserve">${xmlEsc(e.text)}</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>${e.page ?? ''}</w:t></w:r></w:p>`)
    .join('');
  const title = toc.title ? `<w:p><w:pPr><w:spacing w:after="200"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr><w:t>${xmlEsc(toc.title)}</w:t></w:r></w:p>` : '';
  const field =
    title +
    `<w:p><w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r><w:r><w:instrText xml:space="preserve"> TOC \\o "1-${toc.depth || 3}" \\h \\z \\u </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r></w:p>` +
    entries +
    '<w:p><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>';
  xml = xml.replace(/<w:p\b(?:(?!<w:p\b)[\s\S])*?⟦TOC⟧[\s\S]*?<\/w:p>/, field);
  // ask Word to refresh fields on opening, so page numbers are right
  let settings = await zip.file('word/settings.xml').async('string');
  if (!settings.includes('w:updateFields')) {
    // schema order: updateFields comes before these settings
    const m = /<w:(hdrShapeDefaults|footnotePr|endnotePr|compat|docVars|rsids|mathPr|attachedSchema|themeFontLang|clrSchemeMapping|doNotIncludeSubdocsInStats|doNotAutoCompressPictures|forceUpgrade|captions|readModeInkLockDown|smartTagType|schemaLibrary|shapeDefaults|doNotEmbedSmartTags|decimalSymbol|listSeparator)\b/.exec(settings);
    const at = m ? m.index : settings.lastIndexOf('</w:settings>');
    settings = settings.slice(0, at) + '<w:updateFields w:val="true"/>' + settings.slice(at);
  }
  zip.file('word/settings.xml', settings);
  return xml;
}

async function docxPage(p) {
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(await fs.promises.readFile(p));
    const xml = await zip.file('word/document.xml')?.async('string');
    if (!xml) return null;
    const sect = xml.slice(xml.lastIndexOf('<w:sectPr'));
    const attr = (tag, name) => {
      const m = new RegExp(`<w:${tag}\\b[^>]*\\bw:${name}="([^"]+)"`).exec(sect);
      return m ? m[1] : null;
    };
    const mm = (tw) => Math.round((Number(tw) / 56.6929) * 10) / 10;
    const w = mm(attr('pgSz', 'w'));
    const h = mm(attr('pgSz', 'h'));
    const cols = Number(attr('cols', 'num')) || 1;
    const landscape = attr('pgSz', 'orient') === 'landscape' || w > h;
    if (!landscape && cols < 2) return null;
    const short = Math.min(w, h);
    const long = Math.max(w, h);
    const size = Math.abs(short - 148) < 3 ? 'a5' : Math.abs(short - 215.9) < 3 ? (long > 300 ? 'legal' : 'letter') : 'a4';
    const margins = ['top', 'right', 'bottom', 'left'].map((k) => mm(attr('pgMar', k) || 1417));
    return { size, orient: landscape ? 'landscape' : 'portrait', margins, cols: Math.min(3, cols), colGap: mm(attr('cols', 'space') || 567) };
  }

  // ---------- Files ----------
  ipcMain.handle('file:read', (_e, p) => fs.promises.readFile(p));
  ipcMain.handle('file:readText', (_e, p) => fs.promises.readFile(p, 'utf8'));
  ipcMain.handle('file:readWord', async (_e, p) => {
    if (p.toLowerCase().endsWith('.docx')) {
      const mammoth = (await import('mammoth')).default;
      const r = await mammoth.convertToHtml(
        { path: p },
        { styleMap: ["p[style-name='Title'] => h1:fresh", "p[style-name='Subtitle'] => h2:fresh", 'u => u', 'strike => s'] },
      );
      return { html: r.value, page: await docxPage(p).catch(() => null) };
    }
    const WordExtractor = (await import('word-extractor')).default;
    const doc = await new WordExtractor().extract(p);
    return { text: doc.getBody() };
  });
  ipcMain.handle('file:rename', async (_e, from, to) => {
    if (path.resolve(from).toLowerCase() !== path.resolve(to).toLowerCase() && fs.existsSync(to)) throw new Error('Já existe um arquivo com esse nome nesta pasta.');
    await fs.promises.rename(from, to);
    const old = library.list().items?.find?.((i) => i.id === idFor(from));
    library.remove(idFor(from));
    const it = library.upsert(to, old?.source || 'manual', true);
    if (old && it) library.update(it.id, { favorite: old.favorite, progress: old.progress, lastOpened: Date.now(), customCover: old.customCover, tags: old.tags || [] });
    // move the annotations along with the file
    const a = path.join(annDir(), idFor(from) + '.json');
    if (fs.existsSync(a)) await fs.promises.rename(a, path.join(annDir(), idFor(to) + '.json')).catch(() => {});
    await versions().move(from, to);
    return to;
  });

  // ---------- Search inside every file ----------
  let contentIndex = null;
  const cindex = () => (contentIndex ||= new ContentIndex(dataDir(), library));
  ipcMain.handle('search:prepare', (e) => cindex().prepare((done, total) => !e.sender.isDestroyed() && e.sender.send('search:progress', done, total)));
  ipcMain.handle('web:page', async (_e, url) => (await import('./web.mjs')).fetchPage(url));
  ipcMain.handle('web:image', async (_e, url, ref) => (await import('./web.mjs')).fetchImage(url, ref));
  ipcMain.handle('web:articlesDir', () => {
    const dir = settings.get('articlesDir') || path.join(app.getPath('documents'), 'InkShelf', 'Artigos');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  });
  ipcMain.handle('ol:search', async (_e, q) => (await import('./openlib.mjs')).search(q));
  ipcMain.handle('ol:details', async (_e, key) => (await import('./openlib.mjs')).details(key));
  ipcMain.handle('ol:cover', async (_e, id, url) => {
    const file = await (await import('./openlib.mjs')).downloadCover(url, library.coversDir, id);
    const old = library.items[id]?.customCover;
    if (old && old.startsWith(library.coversDir)) fs.promises.unlink(old).catch(() => {});
    return library.update(id, { customCover: file });
  });
  ipcMain.handle('compare:text', async (_e, file) => {
    const ext = path.extname(file).toLowerCase();
    const type = { '.epub': 'epub', '.md': 'md', '.markdown': 'md', '.txt': 'txt', '.inks': 'inks', '.docx': 'word', '.doc': 'word' }[ext];
    if (!type) throw new Error('formato sem texto para comparar');
    return (await cindex().extract({ path: file, type }, { split: false })).map((s) => ({ label: s.label, text: s.text }));
  });
  ipcMain.handle('comic:info', async (_e, file) => (await import('./comic.mjs')).comicInfo(file));
  ipcMain.handle('comic:page', async (_e, file, i) => (await import('./comic.mjs')).comicPage(file, i));
  ipcMain.handle('comic:close', async (_e, file) => (await import('./comic.mjs')).closeComic(file));
  ipcMain.handle('lookup:define', async (_e, word) => {
    try { return { ok: true, ...(await define(word)) }; } catch (err) { return { ok: false, error: String(err.message || err) }; }
  });
  ipcMain.handle('lookup:translate', async (_e, text, opts) => {
    try { return { ok: true, ...(await translate(text, opts)) }; } catch (err) { return { ok: false, error: String(err.message || err), code: err.code || null }; }
  });
  ipcMain.handle('audiobook:chapters', (_e, id) => cindex().chapters(id));
  ipcMain.handle('audiobook:folder', async (_e, name) => {
    const r = await dialog.showOpenDialog(win, { title: 'Onde salvar o audiobook?', defaultPath: app.getPath('music'), properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    const safe = String(name || 'Audiobook').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90) || 'Audiobook';
    const dir = path.join(r.filePaths[0], safe);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  });
  ipcMain.handle('search:storePdf', (_e, id, texts) => cindex().storePdf(id, texts));
  ipcMain.handle('search:query', (_e, q, opts) => cindex().query(q, opts));

  // ---------- Natural voices ----------
  let voicesStore = null;
  const voices = () => (voicesStore ||= new Voices(dataDir()));
  ipcMain.handle('voices:list', () => voices().list());
  ipcMain.handle('voices:download', (e, id) => voices().download(id, (vid, loaded, total) => !e.sender.isDestroyed() && e.sender.send('voices:progress', vid, loaded, total)));
  ipcMain.handle('voices:cancel', (_e, id) => voices().cancel(id));
  ipcMain.handle('voices:load', (_e, id) => voices().load(id));
  ipcMain.handle('voices:remove', (_e, id) => voices().remove(id));

  // ---------- Reading log ----------
  let statsStore = null;
  const stats = () => (statsStore ||= new ReadingStats(dataDir()));
  ipcMain.handle('stats:get', () => stats().get());
  ipcMain.handle('stats:log', (_e, entry) => stats().log(entry));
  ipcMain.handle('stats:finish', (_e, id, info) => stats().finish(id, info));
  ipcMain.handle('stats:write', (_e, entry) => stats().logWriting(entry));
  ipcMain.handle('stats:focus', (_e, entry) => stats().logFocus(entry));
  ipcMain.handle('stats:goal', (_e, goal) => stats().setGoal(goal));
  app.on('will-quit', () => statsStore?.flush());

  // ---------- Updates (GitHub releases) ----------
  ipcMain.handle('update:get', () => updater?.get());
  ipcMain.handle('update:check', () => updater?.check());
  ipcMain.handle('update:download', () => updater?.download());
  ipcMain.handle('update:install', () => updater?.install());
  ipcMain.handle('update:openFile', () => updater?.openFile());
  ipcMain.handle('update:skip', (_e, v) => (settings.set('skipVersion', v), updater?.set({ status: 'latest' })));
  ipcMain.handle('update:page', () => shell.openExternal(updater?.get()?.page || RELEASES_PAGE));

  // ---------- Vault (only ciphertext reaches this process) ----------
  let vaultStore = null;
  const vault = () => (vaultStore ||= new VaultStore(dataDir()));
  ipcMain.handle('vault:meta', () => vault().meta());
  ipcMain.handle('vault:setMeta', (_e, m) => vault().setMeta(m));
  ipcMain.handle('vault:all', () => vault().all());
  ipcMain.handle('vault:put', (_e, id, blob) => vault().put(id, blob));
  ipcMain.handle('vault:putMany', (_e, list) => vault().putMany(list));
  ipcMain.handle('vault:remove', (_e, id) => vault().remove(id));
  ipcMain.handle('vault:wipe', () => vault().wipe());
  // keeps the open vault out of screenshots and screen sharing (Windows and macOS)
  ipcMain.handle('vault:protect', (_e, on) => (win?.setContentProtection(!!on), true));

  // ---------- Version history ----------
  let versionsStore = null;
  const versions = () => (versionsStore ||= new Versions(dataDir()));
  ipcMain.handle('versions:snapshot', (_e, file, kind) => versions().snapshot(file, kind));
  ipcMain.handle('versions:list', (_e, file) => versions().list(file));
  ipcMain.handle('versions:restore', (_e, file, name) => versions().restore(file, name));
  ipcMain.handle('versions:openCopy', (_e, file, name, label) => versions().openCopy(file, name, label));
  ipcMain.handle('versions:remove', (_e, file, name) => versions().remove(file, name));
  ipcMain.handle('file:readInks', async (_e, p) => JSON.parse(zlib.gunzipSync(await fs.promises.readFile(p)).toString('utf8')));
  ipcMain.handle('file:writeText', async (_e, p, text) => {
    await fs.promises.writeFile(p, text, 'utf8');
    library.upsert(p, 'manual');
    return true;
  });
  ipcMain.handle('file:writeInks', async (_e, p, doc) => {
    await fs.promises.writeFile(p, zlib.gzipSync(Buffer.from(JSON.stringify(doc), 'utf8')));
    library.upsert(p, 'manual');
    return true;
  });
  ipcMain.handle('file:writeBinary', async (_e, p, bytes) => {
    await fs.promises.writeFile(p, Buffer.from(bytes));
    return true;
  });
  ipcMain.handle('file:exists', (_e, p) => fs.existsSync(p));
  ipcMain.handle('file:stat', async (_e, p) => {
    try {
      const s = await fs.promises.stat(p);
      return { size: s.size, mtime: s.mtimeMs };
    } catch {
      return null;
    }
  });
  ipcMain.handle('file:showInFolder', (_e, p) => shell.showItemInFolder(p));
  ipcMain.handle('file:openExternal', (_e, url) => shell.openExternal(url));
  ipcMain.handle('dialog:open', async (_e, kind = 'docs', multi = true) => {
    const r = await dialog.showOpenDialog(win, {
      properties: ['openFile', ...(multi ? ['multiSelections'] : [])],
      filters: textFilters(kind),
    });
    return r.canceled ? [] : r.filePaths;
  });
  ipcMain.handle('dialog:folder', async (_e, { title, defaultPath } = {}) => {
    const r = await dialog.showOpenDialog(win, { title, defaultPath: defaultPath || app.getPath('pictures'), properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('dialog:save', async (_e, { defaultPath, filters }) => {
    const r = await dialog.showSaveDialog(win, {
      defaultPath: defaultPath && !path.isAbsolute(defaultPath) ? path.join(app.getPath('documents'), defaultPath) : defaultPath,
      filters,
    });
    return r.canceled ? null : r.filePath;
  });
  ipcMain.handle('dialog:confirm', async (_e, { message, detail, buttons, cancelId = 0, defaultId = 0 }) => {
    const r = await dialog.showMessageBox(win, { type: 'question', message, detail, buttons, cancelId, defaultId, noLink: true });
    return r.response;
  });
  ipcMain.handle('doc:saveAsset', async (_e, docPath, bytes, ext) => {
    const dir = path.join(path.dirname(docPath), path.basename(docPath, path.extname(docPath)) + '-imagens');
    await fs.promises.mkdir(dir, { recursive: true });
    const file = path.join(dir, `img-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}.${ext || 'png'}`);
    await fs.promises.writeFile(file, Buffer.from(bytes));
    return file;
  });

  // ---------- Annotations ----------
  const annDir = () => path.join(dataDir(), 'annotations');
  ipcMain.handle('ann:get', async (_e, filePath) => {
    try {
      return JSON.parse(await fs.promises.readFile(path.join(annDir(), idFor(filePath) + '.json'), 'utf8'));
    } catch {
      return { highlights: [], bookmarks: [] };
    }
  });
  ipcMain.handle('ann:set', async (_e, filePath, data) => {
    await fs.promises.mkdir(annDir(), { recursive: true });
    await fs.promises.writeFile(path.join(annDir(), idFor(filePath) + '.json'), JSON.stringify(data));
    ipcMain.emit('sync:touched');
    return true;
  });

  // every book's highlights, for the notebook
  let kindleStore = null;
  const kindle = () => (kindleStore ||= new Kindle(path.join(dataDir(), 'kindle.json'), library));
  ipcMain.handle('ann:all', async () => {
    const out = [];
    for (const it of Object.values(library.items)) {
      if (it.type !== 'pdf' && it.type !== 'epub') continue;
      try {
        const a = JSON.parse(await fs.promises.readFile(path.join(annDir(), idFor(it.path) + '.json'), 'utf8'));
        if (a.highlights?.length) out.push({ id: it.id, path: it.path, highlights: a.highlights });
      } catch { /* no notes for this book */ }
    }
    return out.concat(kindle().all());
  });
  let reviewStore = null;
  const review = () => (reviewStore ||= new Review(path.join(dataDir(), 'review.json')));
  ipcMain.handle('review:state', () => review().state());
  ipcMain.handle('review:grade', (_e, id, g) => review().grade(id, g));
  ipcMain.handle('review:suspend', (_e, id, on) => review().suspend(id, on));
  ipcMain.handle('review:newPerDay', (_e, n) => review().setNewPerDay(n));
  ipcMain.handle('kindle:find', () => kindle().find());
  ipcMain.handle('kindle:import', async (_e, file, color) => {
    let p = file;
    if (!p) {
      const r = await dialog.showOpenDialog(win, { title: 'Escolha o arquivo My Clippings.txt do Kindle', defaultPath: kindle().find() || undefined, filters: [{ name: 'Destaques do Kindle', extensions: ['txt'] }], properties: ['openFile'] });
      if (r.canceled || !r.filePaths[0]) return null;
      p = r.filePaths[0];
    }
    return kindle().import(await fs.promises.readFile(p, 'utf8'), color);
  });
  ipcMain.handle('kindle:update', (_e, key, hlId, patch) => kindle().update(key, hlId, patch));
  ipcMain.handle('kindle:removeBook', (_e, key) => kindle().removeBook(key));

  // ---------- Backup & sync ----------
  syncer = new Sync({
    dataDir: dataDir(), library, settings, stats, review, kindle, idFor, appVersion: app.getVersion(),
    onChanged: (c) => {
      library.emit();
      if (c.settings && win && !win.isDestroyed()) win.webContents.send('settings:changed', c.settings);
      if (win && !win.isDestroyed()) win.webContents.send('sync:changed', c);
    },
  });
  const syncStatus = () => {
    const root = syncer.root();
    let devices = [];
    if (root) {
      try {
        devices = fs.readdirSync(path.join(root, 'devices')).filter((f) => f.endsWith('.json')).map((f) => {
          try { const d = JSON.parse(fs.readFileSync(path.join(root, 'devices', f), 'utf8')).device; return { ...d, me: d.id === syncer.device().id }; } catch { return null; }
        }).filter(Boolean);
      } catch { /* not yet */ }
    }
    return { folder: settings.get('syncFolder') || null, auto: settings.get('syncAuto') !== false, lastSync: settings.get('lastSync') || 0, lastBackup: settings.get('lastBackup') || 0, backupDir: syncer.backupDir(), device: syncer.device(), devices, suggestions: Sync.suggestions() };
  };
  ipcMain.handle('sync:status', () => syncStatus());
  ipcMain.handle('sync:chooseFolder', async () => {
    const sug = Sync.suggestions()[0]?.path;
    const r = await dialog.showOpenDialog(win, { title: 'Pasta para sincronizar (OneDrive, Google Drive, Dropbox…)', defaultPath: settings.get('syncFolder') || sug || app.getPath('documents'), properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    settings.set('syncFolder', r.filePaths[0]);
    return syncStatus();
  });
  ipcMain.handle('sync:setFolder', (_e, p) => {
    settings.set('syncFolder', p || null);
    return syncStatus();
  });
  ipcMain.handle('sync:run', async () => {
    const r = await syncer.run();
    if (r.ok && Date.now() - (settings.get('lastBackup') || 0) > 864e5) syncer.backup({ auto: true }).catch((e) => console.warn('backup', e));
    return { ...r, status: syncStatus() };
  });
  ipcMain.handle('sync:backup', async () => ({ ...(await syncer.backup()), status: syncStatus() }));
  ipcMain.handle('sync:backups', () => syncer.listBackups());
  ipcMain.handle('sync:openBackups', () => {
    fs.mkdirSync(syncer.backupDir(), { recursive: true });
    return shell.openPath(syncer.backupDir());
  });
  ipcMain.handle('sync:restore', async (_e, file) => {
    let f = file;
    if (!f) {
      const r = await dialog.showOpenDialog(win, { title: 'Escolha um backup do InkShelf', defaultPath: syncer.backupDir(), filters: [{ name: 'Backup do InkShelf', extensions: ['zip'] }], properties: ['openFile'] });
      if (r.canceled || !r.filePaths[0]) return null;
      f = r.filePaths[0];
    }
    const ok = await dialog.showMessageBox(win, { type: 'warning', message: 'Restaurar este backup?', detail: `As anotações, o progresso, as estatísticas e as configurações deste computador serão trocados pelos do backup (${path.basename(f)}). Antes, uma cópia do estado atual é guardada. O InkShelf reinicia em seguida.`, buttons: ['Cancelar', 'Restaurar'], cancelId: 0, defaultId: 1, noLink: true });
    if (ok.response !== 1) return null;
    library.store.flush?.();
    await syncer.restore(f);
    syncedOnQuit = true; // don't push the old state right before restarting
    forceClose = true;
    app.relaunch();
    app.exit(0);
    return { ok: true };
  });
  // sync a little after changes, and every 10 minutes
  let syncTimer = null;
  const autoSync = (delay) => {
    clearTimeout(syncTimer);
    if (!settings.get('syncFolder') || settings.get('syncAuto') === false) return;
    syncTimer = setTimeout(async () => {
      try {
        const r = await syncer.run();
        if (r.ok && Date.now() - (settings.get('lastBackup') || 0) > 864e5) await syncer.backup({ auto: true });
      } catch (e) {
        console.warn('sync', e);
      }
      autoSync(10 * 60_000);
    }, delay);
  };
  library.onUpdate = () => autoSync(90_000);
  ipcMain.on('sync:touched', () => autoSync(90_000));
  autoSync(15_000);

  // ---------- Fonts ----------
  ipcMain.handle('fonts:system', () => systemFonts());
  ipcMain.handle('gfonts:catalog', () => gfonts.catalog());
  ipcMain.handle('gfonts:installed', () => gfonts.installed());
  ipcMain.handle('gfonts:install', (_e, family, variants) => gfonts.install(family, variants));
  ipcMain.handle('gfonts:remove', (_e, family) => gfonts.remove(family));

  // ---------- Export ----------
  ipcMain.handle('export:pdf', async (_e, html, outPath, opts = {}) => {
    const token = `${Date.now()}.html`;
    exportPages.set(token, html);
    const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
    try {
      await w.loadURL(`app://inkshelf/__export/${token}`);
      await w.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
      await new Promise((r) => setTimeout(r, 400));
      // a document with a page layout brings its own @page size, margins, header and footer
      const pdf = await w.webContents.printToPDF(
        opts.cssPage
          ? { preferCSSPageSize: true, printBackground: true, landscape: !!opts.landscape }
          : { pageSize: 'A4', printBackground: true, margins: { marginType: 'custom', top: 0.8, bottom: 0.8, left: 0.8, right: 0.8 } },
      );
      await fs.promises.writeFile(outPath, pdf);
    } finally {
      w.destroy();
      exportPages.delete(token);
    }
    return true;
  });
  // Opens the system print dialog (printer, copies, pages) for the document.
  ipcMain.handle('export:print', async (e, html, opts = {}) => {
    const token = `${Date.now()}.html`;
    exportPages.set(token, html);
    const parent = BrowserWindow.fromWebContents(e.sender) || undefined;
    const w = new BrowserWindow({ show: false, parent, webPreferences: { sandbox: true } });
    try {
      await w.loadURL(`app://inkshelf/__export/${token}`);
      await w.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
      await new Promise((r) => setTimeout(r, 400));
      return await new Promise((resolve) =>
        w.webContents.print({ silent: false, printBackground: true, ...(opts.noMargins ? { margins: { marginType: 'none' } } : {}), ...(opts.cssPage ? { landscape: !!opts.landscape, pageSize: opts.pageSize || 'A4', margins: { marginType: 'default' } } : {}) }, (ok, reason) =>
          resolve(ok ? 'printed' : /cancel/i.test(reason || '') ? 'cancelled' : 'failed: ' + reason),
        ),
      );
    } finally {
      w.destroy();
      exportPages.delete(token);
    }
  });
  ipcMain.handle('export:epub', async (_e, out, book) => (await import('./epub.mjs')).writeEpub(out, book));
  ipcMain.handle('export:docx', async (_e, html, outPath, title, page = null, extras = {}) => {
    const mod = await import('@turbodocx/html-to-docx');
    const HTMLtoDOCX = mod.default || mod;
    const { headerHTML, footerHTML, columns, ...layout } = page || {};
    let buf = await HTMLtoDOCX(
      html,
      headerHTML || null,
      {
        title: title || 'Documento',
        creator: 'InkShelf',
        font: 'Calibri',
        table: { row: { cantSplit: true } },
        lineNumber: false,
        pageNumber: false,
        ...layout,
      },
      footerHTML || null,
    );
    // what the converter cannot write goes straight into the package
    if (columns || extras.footnotes?.length || extras.toc) {
      const JSZip = (await import('jszip')).default;
      const zip = await JSZip.loadAsync(Buffer.from(buf));
      let xml = await zip.file('word/document.xml').async('string');
      if (columns) xml = docxColumns(xml, columns);
      if (extras.footnotes?.length) xml = await docxFootnotes(zip, xml, extras.footnotes);
      if (extras.toc) xml = await docxToc(zip, xml, extras.toc);
      zip.file('word/document.xml', xml);
      buf = await zip.generateAsync({ type: 'nodebuffer' });
    }
    await fs.promises.writeFile(outPath, Buffer.from(buf));
    return true;
  });

  // ---------- App lifecycle ----------
  ipcMain.handle('app:takeOpenFiles', () => {
    rendererReady = true;
    return pendingFiles.splice(0);
  });
  ipcMain.handle('app:closeConfirmed', () => {
    // with the tray on, closing the window keeps InkShelf running for the reminders
    if (!quitting && tray && settings.get('closeToTray') !== false) {
      settings.flush();
      win?.hide();
      if (!settings.get('trayHintShown')) {
        settings.set('trayHintShown', true);
        new Notification({ title: 'O InkShelf continua aberto', body: 'Ele fica perto do relógio para avisar quando uma conta estiver vencendo. Para sair de vez, clique com o botão direito no ícone e escolha Sair.', icon: appIcon() }).show();
      }
      return;
    }
    forceClose = true;
    settings.flush();
    library.close();
    win?.close();
  });
  const debugFile = () => path.join(dataDir(), 'inkshelf-debug.log');
  ipcMain.on('debug:log', (_e, line) => {
    try {
      const f = debugFile();
      if (fs.existsSync(f) && fs.statSync(f).size > 512 * 1024) fs.renameSync(f, f + '.old');
      fs.appendFileSync(f, `${new Date().toISOString()} ${String(line).slice(0, 2000)}\n`);
    } catch {}
  });
  ipcMain.handle('debug:open', () => {
    const f = debugFile();
    if (!fs.existsSync(f)) fs.writeFileSync(f, '');
    shell.showItemInFolder(f);
  });
  ipcMain.handle('app:setStartup', (_e, on) => {
    if (process.platform === 'linux') return linuxAutostart(!!on);
    app.setLoginItemSettings({ openAtLogin: !!on, args: ['--hidden'] });
    return app.getLoginItemSettings().openAtLogin;
  });
  ipcMain.handle('reminders:check', () => reminders?.check({ force: true }).length || 0);
  ipcMain.handle('app:paths', () => ({ documents: app.getPath('documents'), userData: dataDir(), version: app.getVersion(), platform: process.platform, updateKind: updater?.kind || 'dev' }));
}

app.whenReady().then(() => {
  settings = new JsonStore(path.join(dataDir(), 'settings.json'), DEFAULT_SETTINGS);
  library = new Library(dataDir(), (list) => win?.webContents.send('library:changed', list));
  gfonts = new GoogleFonts(dataDir());
  Menu.setApplicationMenu(null);
  registerProtocols();
  registerIpc();
  const initial = filesFromArgv(process.argv);
  pendingFiles.push(...initial);
  createWindow();
  if (process.platform === 'win32') app.setAppUserModelId('app.inkshelf.desktop');
  setupTray();
  reminders = new Reminders({ library, settings, icon: appIcon(), onOpen: () => showPage('bills') });
  reminders.start();
  updater = new Updater({
    settings,
    send: (st) => win && !win.isDestroyed() && win.webContents.send('update:state', st),
    beforeQuit: () => {
      quitting = true;
      forceClose = true;
      settings.flush();
    },
  });
  updater.start();
});

function appIcon() {
  return path.join(__dirname, '..', 'dist', 'logo.png');
}

/** Brings the window back and opens a page of the shelf (e.g. 'bills'). */
function showPage(page) {
  if (!win || win.isDestroyed()) createWindow();
  win.show();
  if (win.isMinimized()) win.restore();
  win.focus();
  if (page) win.webContents.send('app:navigate', page);
}

function setupTray() {
  if (tray) return;
  try {
    tray = new Tray(nativeImage.createFromPath(appIcon()).resize({ width: 16, height: 16 }));
  } catch {
    tray = null;
    return;
  }
  tray.setToolTip('InkShelf');
  const menu = () => {
    const due = reminders?.due() || [];
    tray.setToolTip(due.length ? `InkShelf · ${due.length} ${due.length === 1 ? 'conta para pagar' : 'contas para pagar'}` : 'InkShelf');
    return Menu.buildFromTemplate([
      { label: 'Abrir InkShelf', click: () => showPage() },
      { label: due.length ? `Contas (${due.length} para pagar)` : 'Contas', click: () => showPage('bills') },
      { label: 'Verificar vencimentos agora', click: () => reminders?.check({ force: true }).length || showPage('bills') },
      { type: 'separator' },
      { label: 'Sair', click: () => quitApp() },
    ]);
  };
  tray.on('click', () => showPage());
  tray.on('right-click', () => tray.popUpContextMenu(menu()));
  tray.setContextMenu(menu());
  setInterval(() => tray && !tray.isDestroyed() && tray.setContextMenu(menu()), 10 * 60 * 1000);
}

/** Quit for real: the page still gets to ask about unsaved documents. */
function quitApp() {
  quitting = true;
  if (win && !win.isDestroyed()) {
    win.show();
    win.webContents.send('app:request-close');
  } else app.quit();
}

app.on('before-quit', (e) => {
  quitting = true;
  updater?.onQuit();
  // one last sync so the other computers see today's reading
  if (!syncedOnQuit && syncer && settings?.get('syncFolder') && settings.get('syncAuto') !== false) {
    syncedOnQuit = true;
    e.preventDefault();
    Promise.race([syncer.run(), new Promise((r) => setTimeout(r, 6000))]).catch(() => {}).finally(() => app.quit());
  }
});

app.on('window-all-closed', () => {
  tray?.destroy();
  settings?.flush();
  library?.close();
  app.quit();
});
