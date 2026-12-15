import { Node, mergeAttributes } from '@tiptap/core';
import { h, icon, modal } from '../ui/ui.js';

/**
 * Footnotes: an inline marker that carries its note's text. The editor numbers
 * the markers in order (CSS counter) and lists the notes under the text; PDF,
 * print and HTML get them as notes at the end; Word gets real footnotes.
 */
export const Footnote = Node.create({
  name: 'footnote',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addOptions() {
    return { onEdit: null };
  },
  addAttributes() {
    return {
      text: { default: '', parseHTML: (el) => el.getAttribute('data-footnote') || '', renderHTML: (a) => ({ 'data-footnote': a.text }) },
    };
  },
  parseHTML() {
    return [{ tag: 'sup[data-footnote]', priority: 100 }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['sup', mergeAttributes({ class: 'fn-ref' }, HTMLAttributes)];
  },
  addNodeView() {
    return ({ node, getPos, editor }) => {
      const dom = document.createElement('sup');
      dom.className = 'fn-ref';
      dom.contentEditable = 'false';
      const sync = (n) => {
        dom.dataset.footnote = n.attrs.text;
        dom.title = n.attrs.text || 'Nota vazia: clique para escrever';
      };
      sync(node);
      dom.addEventListener('mousedown', (e) => e.preventDefault());
      dom.addEventListener('click', (e) => {
        e.preventDefault();
        if (editor.isEditable) this.options.onEdit?.(getPos());
      });
      return {
        dom,
        update: (n) => {
          if (n.type.name !== 'footnote') return false;
          sync(n);
          return true;
        },
        ignoreMutation: () => true,
      };
    };
  },
});

/** Asks for a note's text. Resolves with the text, '' to remove it, or null when cancelled. */
export async function footnoteDialog(text = '', { isNew = false } = {}) {
  const ta = h('textarea.input', { rows: 4, placeholder: 'Texto da nota (fonte, comentário, explicação…)' }, text);
  setTimeout(() => ta.focus(), 40);
  const actions = [{ label: 'Cancelar', value: null }];
  if (!isNew) actions.unshift({ label: 'Remover nota', value: 'remove' });
  actions.push({ label: isNew ? 'Inserir' : 'Salvar', value: 'ok', primary: true });
  const r = await modal({ title: isNew ? 'Nota de rodapé' : 'Editar nota', icon: 'MessageSquareQuote', body: h('div.fn-dialog', {}, ta, h('small', {}, 'A numeração é automática. No Word vira nota de rodapé de verdade; no PDF e na impressão, as notas aparecem ao final.')), actions });
  if (r === 'remove') return '';
  return r === 'ok' ? ta.value.trim() : null;
}

/** The notes of a ProseMirror doc, in order: [{ pos, text }] */
export function collectNotes(doc) {
  const out = [];
  doc.descendants((n, pos) => {
    if (n.type.name === 'footnote') out.push({ pos, text: n.attrs.text });
  });
  return out;
}

const escHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** HTML for PDF, print and web: numbered markers linked to a list of notes at the end. */
export function endnotesHtml(html, { title = 'Notas' } = {}) {
  if (!html.includes('data-footnote')) return html;
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const notes = [];
  doc.querySelectorAll('sup[data-footnote]').forEach((sup) => {
    const k = notes.push(sup.getAttribute('data-footnote') || '');
    const ref = doc.createElement('sup');
    ref.className = 'fn-ref';
    ref.innerHTML = `<a href="#fn-${k}" id="fnref-${k}">${k}</a>`;
    sup.replaceWith(ref);
  });
  const list = `<section class="fn-notes"><hr><p class="fn-title">${escHtml(title)}</p><ol>${notes.map((t, i) => `<li id="fn-${i + 1}">${escHtml(t)} <a class="fn-back" href="#fnref-${i + 1}" aria-label="Voltar ao texto">↩</a></li>`).join('')}</ol></section>`;
  return doc.body.innerHTML + list;
}

/** CSS for the notes in exported HTML. */
export const ENDNOTES_CSS = `.fn-ref{font-size:.7em;line-height:0}.fn-ref a{text-decoration:none;color:inherit}
.fn-notes{margin-top:2em;font-size:.86em;break-inside:avoid-page}.fn-notes hr{border:0;border-top:1px solid #bbb;width:30%;margin:0 0 .6em}
.fn-title{font-weight:700;margin:0 0 .4em}.fn-notes ol{margin:0;padding-left:1.6em}.fn-notes li{margin:.2em 0}.fn-back{text-decoration:none;color:#888}`;

/** HTML for the Word converter: each marker becomes a token that the exporter swaps for a real footnote. */
export function docxFootnotes(html) {
  const notes = [];
  if (!html.includes('data-footnote')) return { html, notes };
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  doc.querySelectorAll('sup[data-footnote]').forEach((sup) => {
    const k = notes.push(sup.getAttribute('data-footnote') || '');
    const t = doc.createElement('sup');
    t.textContent = `⟦FN${k}⟧`;
    sup.replaceWith(t);
  });
  return { html: doc.body.innerHTML, notes };
}

/** Markdown: [^n] references and definitions at the end. */
export function mdFootnotesOut(md, notes) {
  if (!notes.length) return md;
  return md.trimEnd() + '\n\n' + notes.map((t, i) => `[^${i + 1}]: ${t.replace(/\n+/g, ' ')}`).join('\n') + '\n';
}
/** Markdown in: turns [^id] and their definitions into footnote markers. */
export function mdFootnotesIn(text) {
  if (!/\[\^[^\]]+\]/.test(text)) return text;
  const defs = {};
  text = text.replace(/^\[\^([^\]]+)\]:[ \t]*(.*)$/gm, (_m, id, t) => ((defs[id] = t.trim()), ''));
  return text.replace(/\[\^([^\]]+)\](?!:)/g, (m, id) => (id in defs ? `<sup data-footnote="${escHtml(defs[id])}"></sup>` : m));
}

/** The notes list under the text in the editor (continuous view). */
export function renderNotesList(el, notes, onPick) {
  el.replaceChildren();
  el.hidden = !notes.length;
  if (!notes.length) return;
  el.append(
    h('div.ed-notes-title', {}, icon('MessageSquareQuote'), 'Notas'),
    h(
      'ol',
      {},
      notes.map((n, i) => h('li', { title: 'Ir para a nota no texto', onclick: () => onPick(n.pos) }, n.text || h('em', {}, 'Nota vazia'))),
    ),
  );
}
