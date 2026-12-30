// Books and documents: how the shelf sorts what it holds.
// (KIND_VERSION matches electron/classify.mjs: raising it re-reads every file.)
export const KIND_VERSION = 1;

export const KINDS = {
  book: { label: 'Livro', area: 'Estante', icon: 'BookOpen' },
  doc: { label: 'Documento', area: 'Documentos', icon: 'FileText' },
};

/** What an item is: the user's choice, else what the file looks like. */
export function kindOf(it) {
  if (!it) return 'doc';
  const k = it.kindManual || it.kindAuto;
  // 'bill' comes from versions that had a page for bills: those files are documents
  if (k) return KINDS[k] ? k : 'doc';
  // not read yet: a fair guess until it is
  if (it.type === 'epub' || it.type === 'comic') return 'book';
  if (it.type === 'pdf') return it.pages >= 100 ? 'book' : 'doc';
  return 'doc';
}

/** Documents opened in passing (Abrir com…) stay in Recentes only. */
export function isTransient(it, settings) {
  return it.source === 'opened' && kindOf(it) !== 'book' && !settings.keepOpened;
}
