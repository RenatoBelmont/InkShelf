import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

export const searchKey = new PluginKey('inkshelf-search');

function findMatches(doc, term, caseSensitive) {
  const out = [];
  if (!term) return out;
  const needle = caseSensitive ? term : term.toLowerCase();
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let text = node.textBetween(0, node.content.size, undefined, '￼');
    if (!caseSensitive) text = text.toLowerCase();
    let i = text.indexOf(needle);
    while (i !== -1) {
      out.push({ from: pos + 1 + i, to: pos + 1 + i + needle.length });
      i = text.indexOf(needle, i + Math.max(1, needle.length));
    }
    return false;
  });
  return out;
}

export const SearchReplace = Extension.create({
  name: 'searchReplace',
  addStorage() {
    return { term: '', caseSensitive: false, results: [], index: 0 };
  },
  addCommands() {
    const refresh = (tr, dispatch) => {
      if (dispatch) dispatch(tr.setMeta(searchKey, { refresh: true }));
      return true;
    };
    return {
      setSearchTerm:
        (term) =>
        ({ tr, dispatch }) => {
          this.storage.term = term;
          this.storage.index = 0;
          return refresh(tr, dispatch);
        },
      setSearchCase:
        (cs) =>
        ({ tr, dispatch }) => {
          this.storage.caseSensitive = cs;
          return refresh(tr, dispatch);
        },
      gotoMatch:
        (dir) =>
        ({ editor, tr, dispatch }) => {
          const s = this.storage;
          if (!s.results.length) return false;
          s.index = (s.index + dir + s.results.length) % s.results.length;
          const r = s.results[s.index];
          if (dispatch) {
            dispatch(tr.setMeta(searchKey, { refresh: true }));
            editor.commands.setTextSelection(r);
            editor.commands.scrollIntoView();
            const dom = editor.view.domAtPos(r.from)?.node;
            (dom?.nodeType === 3 ? dom.parentElement : dom)?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
          }
          return true;
        },
      replaceCurrent:
        (replacement) =>
        ({ tr, dispatch }) => {
          const s = this.storage;
          const r = s.results[s.index];
          if (!r) return false;
          if (dispatch) {
            tr.insertText(replacement, r.from, r.to);
            dispatch(tr.setMeta(searchKey, { refresh: true }));
          }
          return true;
        },
      replaceAll:
        (replacement) =>
        ({ tr, dispatch }) => {
          const s = this.storage;
          if (!s.results.length) return false;
          if (dispatch) {
            for (const r of [...s.results].reverse()) tr.insertText(replacement, r.from, r.to);
            dispatch(tr.setMeta(searchKey, { refresh: true }));
          }
          return true;
        },
    };
  },
  addProseMirrorPlugins() {
    const storage = this.storage;
    const editor = this.editor;
    return [
      new Plugin({
        key: searchKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, old, _oldState, newState) {
            if (!tr.docChanged && !tr.getMeta(searchKey)) return old;
            const results = findMatches(newState.doc, storage.term, storage.caseSensitive);
            storage.results = results;
            if (storage.index >= results.length) storage.index = 0;
            const decos = results.map((r, i) => Decoration.inline(r.from, r.to, { class: i === storage.index ? 'search-match current' : 'search-match' }));
            queueMicrotask(() => editor.emit('searchUpdate', { count: results.length, index: storage.index }));
            return DecorationSet.create(newState.doc, decos);
          },
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
        },
      }),
    ];
  },
});
