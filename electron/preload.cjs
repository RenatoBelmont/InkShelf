const { contextBridge, ipcRenderer, webUtils } = require('electron');

const invoke = (ch) => (...args) => ipcRenderer.invoke(ch, ...args);
const on = (ch) => (cb) => {
  const h = (_e, ...a) => cb(...a);
  ipcRenderer.on(ch, h);
  return () => ipcRenderer.removeListener(ch, h);
};

contextBridge.exposeInMainWorld('shelf', {
  platform: process.platform,
  debug: { log: (s) => ipcRenderer.send('debug:log', String(s)), open: invoke('debug:open') },
  settings: { get: invoke('settings:get'), set: invoke('settings:set'), onChanged: on('settings:changed') },
  theme: { systemDark: invoke('theme:systemDark'), onSystemChange: on('theme:system-changed') },
  win: { overlay: invoke('win:overlay'), fullscreen: invoke('win:fullscreen'), onFullscreen: on('win:fullscreen-changed') },
  library: {
    list: invoke('library:list'),
    addFolder: invoke('library:addFolder'),
    removeFolder: invoke('library:removeFolder'),
    import: invoke('library:import'),
    upsert: invoke('library:upsert'),
    classifyPdf: invoke('library:classifyPdf'),
    update: invoke('library:update'),
    remove: invoke('library:remove'),
    saveCover: invoke('library:saveCover'),
    customCover: invoke('library:customCover'),
    idFor: invoke('library:idFor'),
    onChange: on('library:changed'),
  },
  file: {
    read: invoke('file:read'),
    readText: invoke('file:readText'),
    readWord: invoke('file:readWord'),
    rename: invoke('file:rename'),
    readInks: invoke('file:readInks'),
    writeText: invoke('file:writeText'),
    writeInks: invoke('file:writeInks'),
    writeBinary: invoke('file:writeBinary'),
    exists: invoke('file:exists'),
    stat: invoke('file:stat'),
    showInFolder: invoke('file:showInFolder'),
    openExternal: invoke('file:openExternal'),
    saveAsset: invoke('doc:saveAsset'),
    pathFor: (f) => webUtils.getPathForFile(f),
  },
  dialog: { open: invoke('dialog:open'), save: invoke('dialog:save'), folder: invoke('dialog:folder'), confirm: invoke('dialog:confirm') },
  ann: { get: invoke('ann:get'), set: invoke('ann:set'), all: invoke('ann:all') },
  search: { prepare: invoke('search:prepare'), storePdf: invoke('search:storePdf'), query: invoke('search:query'), onProgress: on('search:progress') },
  sync: { status: invoke('sync:status'), chooseFolder: invoke('sync:chooseFolder'), setFolder: invoke('sync:setFolder'), run: invoke('sync:run'), backup: invoke('sync:backup'), backups: invoke('sync:backups'), openBackups: invoke('sync:openBackups'), restore: invoke('sync:restore'), onChanged: on('sync:changed') },
  review: { state: invoke('review:state'), grade: invoke('review:grade'), suspend: invoke('review:suspend'), newPerDay: invoke('review:newPerDay') },
  kindle: { find: invoke('kindle:find'), import: invoke('kindle:import'), update: invoke('kindle:update'), removeBook: invoke('kindle:removeBook') },
  web: { page: invoke('web:page'), image: invoke('web:image'), articlesDir: invoke('web:articlesDir') },
  ol: { search: invoke('ol:search'), details: invoke('ol:details'), cover: invoke('ol:cover') },
  compare: { text: invoke('compare:text') },
  comic: { info: invoke('comic:info'), page: invoke('comic:page'), close: invoke('comic:close') },
  lookup: { define: invoke('lookup:define'), translate: invoke('lookup:translate') },
  audiobook: { chapters: invoke('audiobook:chapters'), folder: invoke('audiobook:folder') },
  voices: { list: invoke('voices:list'), download: invoke('voices:download'), cancel: invoke('voices:cancel'), load: invoke('voices:load'), remove: invoke('voices:remove'), onProgress: on('voices:progress') },
  update: { get: invoke('update:get'), check: invoke('update:check'), download: invoke('update:download'), install: invoke('update:install'), openFile: invoke('update:openFile'), skip: invoke('update:skip'), page: invoke('update:page'), onState: on('update:state') },
  vault: { meta: invoke('vault:meta'), setMeta: invoke('vault:setMeta'), all: invoke('vault:all'), put: invoke('vault:put'), putMany: invoke('vault:putMany'), remove: invoke('vault:remove'), wipe: invoke('vault:wipe'), protect: invoke('vault:protect') },
  stats: { get: invoke('stats:get'), log: invoke('stats:log'), write: invoke('stats:write'), focus: invoke('stats:focus'), finish: invoke('stats:finish'), goal: invoke('stats:goal') },
  versions: { snapshot: invoke('versions:snapshot'), list: invoke('versions:list'), restore: invoke('versions:restore'), openCopy: invoke('versions:openCopy'), remove: invoke('versions:remove') },
  fonts: {
    system: invoke('fonts:system'),
    gCatalog: invoke('gfonts:catalog'),
    gInstalled: invoke('gfonts:installed'),
    gInstall: invoke('gfonts:install'),
    gRemove: invoke('gfonts:remove'),
  },
  exporter: { pdf: invoke('export:pdf'), docx: invoke('export:docx'), epub: invoke('export:epub'), print: invoke('export:print'), printPdf: invoke('print:pdf'), printers: invoke('print:printers') },
  app: {
    takeOpenFiles: invoke('app:takeOpenFiles'),
    onOpenFiles: on('app:open-files'),
    onRequestClose: on('app:request-close'),
    closeConfirmed: invoke('app:closeConfirmed'),
    paths: invoke('app:paths'),
  },
});
