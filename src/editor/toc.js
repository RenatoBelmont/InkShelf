import { Node } from '@tiptap/core';

/**
 * Table of contents block: lists the document's headings, with the page each
 * one falls on when the document has a page layout. It redraws itself as the
 * text changes; exports turn it into a static list (Word gets a real TOC field).
 */
export const Toc = Node.create({
  name: 'toc',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  addOptions() {
    return { pageOf: null, onEdit: null };
  },
  addAttributes() {
    return {
      title: { default: 'Sumário', parseHTML: (el) => el.getAttribute('data-title') ?? 'Sumário', renderHTML: (a) => ({ 'data-title': a.title }) },
      depth: { default: 3, parseHTML: (el) => Number(el.getAttribute('data-depth')) || 3, renderHTML: (a) => ({ 'data-depth': a.depth }) },
    };
  },
  addStorage() {
    return { views: new Set() };
  },
  parseHTML() {
    return [{ tag: 'div[data-toc]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', { 'data-toc': '', class: 'toc-block', ...HTMLAttributes }];
  },
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('div');
      dom.className = 'toc-block';
      dom.contentEditable = 'false';
      let cur = node;
      const view = {
        draw: () => {
          const entries = tocEntries(editor, cur.attrs.depth, this.options.pageOf);
          // redraw only when something shown changed (keeps layout observers quiet)
          const sig = JSON.stringify([cur.attrs, entries.map((e) => [e.level, e.text, e.page])]);
          if (sig === view.sig) return;
          view.sig = sig;
          dom.replaceChildren();
          if (cur.attrs.title) dom.append(Object.assign(document.createElement('div'), { className: 'toc-title', textContent: cur.attrs.title }));
          if (!entries.length) dom.append(Object.assign(document.createElement('div'), { className: 'toc-empty', textContent: 'Use “Título 1”, “Título 2”… no texto e eles aparecem aqui.' }));
          for (const e of entries) {
            const row = document.createElement('div');
            row.className = `toc-row l${e.level}`;
            row.append(Object.assign(document.createElement('span'), { className: 'toc-text', textContent: e.text || '(sem título)' }), Object.assign(document.createElement('span'), { className: 'toc-dots' }), Object.assign(document.createElement('span'), { className: 'toc-page', textContent: e.page ?? '' }));
            row.title = 'Ir para este título';
            row.addEventListener('mousedown', (ev) => ev.preventDefault());
            row.addEventListener('click', () => {
              editor.chain().focus().setTextSelection(e.pos + 1).run();
              editor.view.nodeDOM(e.pos)?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
            });
            dom.append(row);
          }
        },
      };
      this.storage.views.add(view);
      view.draw();
      dom.title = 'Clique duas vezes para mudar o título ou os níveis';
      dom.addEventListener('dblclick', (ev) => {
        if (ev.target.closest('.toc-row')) return;
        this.options.onEdit?.(getPos());
      });
      return {
        dom,
        update: (n) => {
          if (n.type.name !== 'toc') return false;
          cur = n;
          view.draw();
          return true;
        },
        ignoreMutation: () => true,
        destroy: () => this.storage.views.delete(view),
      };
    };
  },
});

/** Headings up to `depth`, in order, with their page in the paged view. */
export function tocEntries(editor, depth = 3, pageOf = null) {
  const out = [];
  const view = pageOf && editor.editorView && !editor.isDestroyed ? editor.view : null; // none while the editor mounts
  editor.state.doc.descendants((n, pos) => {
    if (n.type.name === 'heading' && n.attrs.level <= depth) {
      const dom = view?.nodeDOM(pos);
      out.push({ level: n.attrs.level, text: n.textContent.trim(), pos, page: dom ? pageOf(dom) : null });
    }
    return n.type.name !== 'heading';
  });
  return out;
}

/** Redraws every TOC block (after edits or when pages move). */
export function refreshTocs(editor) {
  editor.storage.toc?.views.forEach((v) => v.draw());
}

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Static TOC for PDF, print and HTML: entries link to their heading.
 * `pages` (optional) are the page numbers of the headings, in order.
 */
export function tocToHtml(html, pages = null) {
  if (!html.includes('data-toc')) return html;
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const heads = [...doc.body.querySelectorAll('h1,h2,h3,h4')];
  heads.forEach((hd, i) => hd.id || (hd.id = `sec-${i + 1}`));
  doc.querySelectorAll('div[data-toc]').forEach((box) => {
    const depth = Number(box.getAttribute('data-depth')) || 3;
    const title = box.getAttribute('data-title') ?? 'Sumário';
    let k = -1;
    const rows = heads
      .map((hd) => {
        k++;
        const level = Number(hd.nodeName[1]);
        if (level > depth) return '';
        const page = pages?.[k] ?? '';
        return `<a class="toc-row l${level}" href="#${hd.id}"><span class="toc-text">${esc(hd.textContent.trim())}</span><span class="toc-dots"></span><span class="toc-page">${page}</span></a>`;
      })
      .join('');
    const out = doc.createElement('nav');
    out.className = 'toc-block';
    out.innerHTML = (title ? `<div class="toc-title">${esc(title)}</div>` : '') + rows;
    box.replaceWith(out);
  });
  return doc.body.innerHTML;
}

export const TOC_CSS = `.toc-block{margin:0 0 1.6em;break-inside:avoid}.toc-title{font-size:1.35em;font-weight:700;margin:0 0 .7em}
.toc-row{display:flex;align-items:baseline;gap:.4em;color:inherit;text-decoration:none;padding:.12em 0}
.toc-row.l1{font-weight:700}.toc-row.l2{padding-left:1.4em}.toc-row.l3{padding-left:2.8em}.toc-row.l4{padding-left:4.2em}
.toc-dots{flex:1;border-bottom:1.5px dotted #999;transform:translateY(-.25em)}.toc-page{min-width:1.5em;text-align:right}`;

/** For the Word exporter: the block becomes a token paragraph; returns the TOC settings. */
export function docxToc(html, entries) {
  if (!html.includes('data-toc')) return { html, toc: null };
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  let toc = null;
  doc.querySelectorAll('div[data-toc]').forEach((box, i) => {
    if (i === 0) {
      const depth = Number(box.getAttribute('data-depth')) || 3;
      toc = { title: box.getAttribute('data-title') ?? 'Sumário', depth, entries: (entries || []).filter((e) => e.level <= depth) };
      const p = doc.createElement('p');
      p.textContent = '⟦TOC⟧';
      box.replaceWith(p);
    } else box.remove();
  });
  return { html: doc.body.innerHTML, toc };
}
