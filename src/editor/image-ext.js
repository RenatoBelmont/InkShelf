import Image from '@tiptap/extension-image';
import { NodeSelection } from '@tiptap/pm/state';
import { icon } from '../ui/ui.js';
import { lookCss, lookPanel, readLook } from './image-look.js';
import { snapMove, snapSize, GuideLayer } from './guides.js';

/**
 * Image with layout options: on its own line, centred, floated left/right
 * (text wraps around) or free (dragged anywhere over the page). It also has
 * a corner handle to resize, a small toolbar when selected and an optional
 * caption (saved as <figure><img><figcaption>). While a free image moves,
 * guide lines show when it lines up with the page or with other images.
 */
const LAYOUTS = [
  ['block', 'Na linha', 'RectangleHorizontal'],
  ['center', 'Centralizada', 'AlignCenterHorizontal'],
  ['left', 'À esquerda, texto ao lado', 'PanelLeft'],
  ['right', 'À direita, texto ao lado', 'PanelRight'],
  ['free', 'Livre: arraste para qualquer lugar, com guias de alinhamento (setas do teclado: ajuste fino)', 'Move', 'Livre'],
];

const styleFor = (a) => {
  const st = [];
  if (a.layout === 'center') st.push('display:block', 'margin:1em auto');
  else if (a.layout === 'left') st.push('float:left', 'margin:.3em 1.2em .6em 0');
  else if (a.layout === 'right') st.push('float:right', 'margin:.3em 0 .6em 1.2em');
  else if (a.layout === 'free') st.push('position:absolute', `left:${Math.round(a.x || 0)}px`, `top:${Math.round(a.y || 0)}px`);
  return st.join(';');
};

// attributes come from the <img>, except the position, which a captioned image keeps on its <figure>
const imgOf = (el) => (el.nodeName === 'FIGURE' ? el.querySelector('img') : el);

/** Look of captioned images outside the editor (PDF, print, web page). */
export const FIGURE_CSS = `figure.img-fig{margin:.8em 0;width:fit-content;max-width:100%;break-inside:avoid}figure.img-fig[data-layout=free]{width:max-content;margin:0}figure.img-fig img{display:block;margin:0}
      figure.img-fig figcaption{width:0;min-width:100%;margin-top:.45em;font-size:.88em;line-height:1.45;text-align:center;overflow-wrap:anywhere}`;

export const ImageBox = Image.extend({
  draggable: true,

  addOptions() {
    return { ...this.parent?.(), onEditGraphic: null, onEditImage: null };
  },

  parseHTML() {
    return [
      {
        tag: 'figure',
        // only a figure that is one picture; anything else is read piece by piece
        getAttrs: (el) => (el.querySelectorAll('img[src]').length === 1 && !el.querySelector('table, pre, blockquote') ? null : false),
      },
      { tag: 'img[src]' },
    ];
  },

  renderText({ node }) {
    return node.attrs.caption || '';
  },

  addKeyboardShortcuts() {
    const nudge = (dx, dy) => () => {
      const { state, view } = this.editor;
      const { node, from } = state.selection;
      if (node?.type.name !== this.name || node.attrs.layout !== 'free') return false;
      const tr = state.tr.setNodeMarkup(from, undefined, { ...node.attrs, x: (node.attrs.x || 0) + dx, y: Math.max(0, (node.attrs.y || 0) + dy) });
      view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, from)));
      return true;
    };
    const keys = {};
    for (const [k, x, y] of [['ArrowLeft', -1, 0], ['ArrowRight', 1, 0], ['ArrowUp', 0, -1], ['ArrowDown', 0, 1]]) {
      keys[k] = nudge(x, y);
      keys['Shift-' + k] = nudge(x * 10, y * 10);
    }
    return keys;
  },

  addAttributes() {
    return {
      ...this.parent?.(),
      src: { default: null, parseHTML: (el) => imgOf(el).getAttribute('src') },
      alt: { default: null, parseHTML: (el) => imgOf(el).getAttribute('alt') },
      title: { default: null, parseHTML: (el) => imgOf(el).getAttribute('title') },
      // null: no caption; '' only while an empty one is being written
      caption: {
        default: null,
        parseHTML: (el) => {
          const cap = el.nodeName === 'FIGURE' && el.querySelector('figcaption');
          if (!cap) return null;
          const c = cap.cloneNode(true);
          c.querySelectorAll('br').forEach((b) => b.replaceWith('\u2028'));
          return c.textContent.replace(/[^\S\u2028]+/g, ' ').replace(/ ?\u2028 ?/g, '\n').trim() || null;
        },
        renderHTML: () => ({}),
      },
      width: {
        default: null,
        parseHTML: (el) => parseInt(imgOf(el).getAttribute('width') || imgOf(el).style.width || '', 10) || null,
        renderHTML: (a) => (a.width ? { width: a.width } : {}),
      },
      height: { default: null, parseHTML: () => null, renderHTML: () => ({}) },
      layout: {
        default: 'block',
        parseHTML: (el) => el.getAttribute('data-layout') || (el.style.float === 'left' ? 'left' : el.style.float === 'right' ? 'right' : 'block'),
        renderHTML: (a) => (a.layout && a.layout !== 'block' ? { 'data-layout': a.layout } : {}),
      },
      // shapes and charts: the recipe the SVG was drawn from (see graphics.js)
      graphic: {
        default: null,
        parseHTML: (el) => imgOf(el).getAttribute('data-graphic') || null,
        renderHTML: (a) => (a.graphic ? { 'data-graphic': a.graphic } : {}),
      },
      // border, corners, shadow… (see image-look.js)
      look: {
        default: null,
        parseHTML: (el) => {
          const l = readLook(imgOf(el).getAttribute('data-look'));
          return l && JSON.stringify(l);
        },
        renderHTML: (a) => (a.look ? { 'data-look': a.look } : {}),
      },
      x: { default: 0, parseHTML: (el) => parseFloat(el.getAttribute('data-x')) || 0, renderHTML: (a) => (a.layout === 'free' ? { 'data-x': Math.round(a.x || 0) } : {}) },
      y: { default: 0, parseHTML: (el) => parseFloat(el.getAttribute('data-y')) || 0, renderHTML: (a) => (a.layout === 'free' ? { 'data-y': Math.round(a.y || 0) } : {}) },
    };
  },

  renderHTML({ node, HTMLAttributes }) {
    const style = styleFor(node.attrs);
    const look = lookCss(node.attrs.look);
    const cap = node.attrs.caption?.trim();
    if (!cap) return ['img', { ...HTMLAttributes, ...(style || look ? { style: [style, look].filter(Boolean).join(';') } : {}) }];
    const { 'data-layout': layout, 'data-x': x, 'data-y': y, ...img } = HTMLAttributes;
    const fig = { class: 'img-fig', ...(layout ? { 'data-layout': layout } : {}), ...(x != null ? { 'data-x': x, 'data-y': y } : {}), ...(style ? { style } : {}) };
    const lines = cap.split('\n').flatMap((l, i) => (i ? [['br'], l] : [l])).filter((l) => l !== '');
    return ['figure', fig, ['img', { ...img, ...(look ? { style: look } : {}) }], ['figcaption', {}, ...lines]];
  },

  addNodeView() {
    const onEdit = this.options.onEditGraphic;
    const onEditImage = this.options.onEditImage;
    return ({ node, getPos, editor }) => {
      let cur = node;
      const dom = document.createElement('div');
      dom.className = 'img-box';
      const img = document.createElement('img');
      img.draggable = false;
      const handle = document.createElement('i');
      handle.className = 'img-resize';
      handle.title = 'Arraste para redimensionar';
      const bar = document.createElement('div');
      bar.className = 'img-bar';
      bar.contentEditable = 'false';
      const pic = document.createElement('div');
      pic.className = 'img-pic';
      pic.append(img, handle);
      const cap = document.createElement('textarea');
      cap.className = 'img-cap';
      cap.rows = 1;
      cap.placeholder = 'Escreva a legenda…';
      cap.title = 'Enter: continuar o texto abaixo · Shift+Enter: nova linha · apague tudo para remover a legenda';
      dom.append(pic, cap, bar);
      handle.draggable = false;
      let busy = false;
      dom.addEventListener('dragstart', (e) => {
        if (busy || cur.attrs.layout === 'free' || e.target === handle || e.target === cap) e.preventDefault();
      });

      const commit = (patch) => {
        const pos = getPos();
        if (typeof pos !== 'number') return;
        const tr = editor.view.state.tr.setNodeMarkup(pos, undefined, { ...cur.attrs, ...patch });
        tr.setSelection(NodeSelection.create(tr.doc, pos));
        editor.view.dispatch(tr);
      };
      const root = () => editor.view.dom;

      const editGraphic = () => {
        const pos = getPos();
        if (typeof pos === 'number' && cur.attrs.graphic) onEdit?.(cur, pos);
      };
      const editImage = () => {
        const pos = getPos();
        if (typeof pos === 'number' && cur.attrs.src) onEditImage?.(cur, pos, img.offsetWidth);
      };

      cap.addEventListener('focus', () => !dom.classList.contains('sel') && selectSelf());
      cap.addEventListener('input', () => commit({ caption: cap.value }));
      cap.addEventListener('blur', () => cur.attrs.caption != null && !cur.attrs.caption.trim() && setTimeout(() => document.activeElement !== cap && patchQuietly({ caption: null })));
      cap.addEventListener('keydown', (e) => {
        if (e.isComposing || (e.key !== 'Escape' && (e.key !== 'Enter' || e.shiftKey || e.ctrlKey))) return;
        e.preventDefault();
        e.stopPropagation();
        const after = getPos() + cur.nodeSize;
        const ch = editor.chain();
        if (!editor.state.doc.nodeAt(after)?.isTextblock) ch.insertContentAt(after, { type: 'paragraph' });
        ch.setTextSelection(after + 1).scrollIntoView().run();
        // now, not on the next frame: fast typing would replace the image
        editor.view.focus();
      });

      // where the other images and the page are, measured from the text's own box
      const surroundings = () => {
        const pr = root().getBoundingClientRect();
        const rel = (r) => ({ x: r.left - pr.left, y: r.top - pr.top, w: r.width, h: r.height });
        const cs = getComputedStyle(root());
        const pad = (s) => parseFloat(cs['padding' + s]) || 0;
        const sheets = [...(root().closest('.ed-paper')?.querySelectorAll('.pg-sheet') || [])].map((s) => ({ ...rel(s.getBoundingClientRect()), sheet: true }));
        const pages = (sheets.length ? sheets : [{ x: 0, y: 0, w: pr.width, h: pr.height }]).map((p) => ({ ...p, pad: { l: pad('Left'), t: pad('Top'), r: pad('Right'), b: pad('Bottom') } }));
        const others = [...root().querySelectorAll('.img-box')].filter((b) => b !== dom).map((b) => ({ ...rel(b.querySelector('img').getBoundingClientRect()), full: b.getBoundingClientRect().height }));
        return { pages, others, me: rel(img.getBoundingClientRect()) };
      };

      const renderBar = () => {
        bar.replaceChildren();
        const button = (label, ico, fn, cls = '', text = '') => {
          const b = document.createElement('button');
          b.type = 'button';
          b.title = label;
          b.className = cls;
          b.append(icon(ico), text);
          b.addEventListener('mousedown', (e) => e.preventDefault());
          b.addEventListener('click', (e) => (e.preventDefault(), e.stopPropagation(), fn()));
          return b;
        };
        const line = () => Object.assign(document.createElement('i'), { className: 'img-bar-sep' });
        if (!cur.attrs.graphic && onEditImage) bar.append(button('Editar imagem: cortar, girar, espelhar, ajustar cores (duplo clique)', 'Crop', editImage, 'img-crop'), line());
        if (cur.attrs.graphic && onEdit) {
          const ed = document.createElement('button');
          ed.type = 'button';
          ed.className = 'img-edit';
          ed.title = 'Editar ' + (/"kind":"chart"/.test(cur.attrs.graphic) ? 'gráfico' : 'forma') + ' (duplo clique)';
          ed.append(icon('Pencil'));
          ed.addEventListener('mousedown', (e) => e.preventDefault());
          ed.addEventListener('click', (e) => (e.preventDefault(), e.stopPropagation(), editGraphic()));
          bar.append(ed);
          const sep0 = document.createElement('i');
          sep0.className = 'img-bar-sep';
          bar.append(sep0);
        }
        for (const [id, label, ico, text] of LAYOUTS) {
          const b = document.createElement('button');
          b.type = 'button';
          b.title = label;
          b.className = (cur.attrs.layout === id || (!cur.attrs.layout && id === 'block') ? 'on' : '') + (text ? ' txt' : '');
          b.append(icon(ico), text || '');
          b.addEventListener('mousedown', (e) => e.preventDefault());
          b.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (id === 'free' && cur.attrs.layout !== 'free') {
              const r = dom.getBoundingClientRect();
              const pr = root().getBoundingClientRect();
              commit({ layout: 'free', x: r.left - pr.left, y: r.top - pr.top });
            } else commit({ layout: id });
          });
          bar.append(b);
        }
        const sep = document.createElement('i');
        sep.className = 'img-bar-sep';
        bar.append(
          sep,
          button('Borda, moldura, cantos, sombra e transparência', 'Frame', () => lookPanel(dom, cur.attrs.look, (look) => commit({ look })), 'img-lookbtn txt' + (cur.attrs.look ? ' on' : ''), 'Borda'),
          button('Legenda: texto preso logo abaixo da imagem', 'Captions', () => {
            if (cur.attrs.caption == null) commit({ caption: '' });
            cap.focus();
          }, 'img-capbtn txt' + (cur.attrs.caption != null ? ' on' : ''), 'Legenda'),
        );
        const reset = document.createElement('button');
        reset.type = 'button';
        reset.title = 'Tamanho original';
        reset.append(icon('Scaling'));
        reset.addEventListener('mousedown', (e) => e.preventDefault());
        reset.addEventListener('click', (e) => (e.preventDefault(), e.stopPropagation(), commit({ width: null })));
        bar.append(reset);
      };

      const apply = (n) => {
        if (img.getAttribute('src') !== n.attrs.src) img.src = n.attrs.src;
        img.alt = n.attrs.alt || '';
        if (n.attrs.title) img.title = n.attrs.title;
        cap.hidden = n.attrs.caption == null;
        if (cap.value !== (n.attrs.caption || '')) cap.value = n.attrs.caption || '';
        dom.dataset.layout = n.attrs.layout || 'block';
        dom.classList.toggle('graphic', !!n.attrs.graphic);
        img.style.cssText = lookCss(n.attrs.look);
        img.style.width = n.attrs.width ? n.attrs.width + 'px' : '';
        if (n.attrs.layout === 'free') {
          dom.style.left = Math.round(n.attrs.x || 0) + 'px';
          dom.style.top = Math.round(n.attrs.y || 0) + 'px';
        } else {
          dom.style.left = '';
          dom.style.top = '';
        }
        renderBar();
      };
      apply(node);

      const selectSelf = () => {
        const pos = getPos();
        if (typeof pos === 'number') editor.commands.setNodeSelection(pos);
      };
      /** Changes attributes without touching the selection or the undo history. */
      const patchQuietly = (patch) => {
        const pos = getPos();
        if (typeof pos !== 'number') return;
        const { tr } = editor.view.state;
        for (const [k, v] of Object.entries(patch)) tr.setNodeAttribute(pos, k, v);
        editor.view.dispatch(tr.setMeta('addToHistory', false));
      };

      // a click on the image always leaves it selected (ProseMirror toggles it off on a second click)
      img.addEventListener('click', () => {
        if (cur.attrs.layout === 'free') return;
        setTimeout(() => {
          if (!dom.classList.contains('sel')) selectSelf();
        });
      });

      img.addEventListener('dblclick', (e) => {
        e.preventDefault();
        if (cur.attrs.graphic) editGraphic();
        else editImage();
      });

      // resize from the corner
      handle.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const x0 = e.clientX;
        const w0 = img.offsetWidth;
        const max = root().clientWidth;
        const ratio = img.offsetHeight / (w0 || 1) || 1;
        const around = surroundings();
        const guides = new GuideLayer(root());
        busy = true;
        dom.classList.add('resizing');
        const move = (ev) => {
          let w = Math.max(40, Math.min(max, w0 + (ev.clientX - x0)));
          let marks = null;
          if (!ev.altKey) {
            const s = snapSize({ ...around, w, ratio, free: cur.attrs.layout === 'free' });
            if (s.w >= 40 && s.w <= max) ({ w, marks } = s);
          }
          img.style.width = w + 'px';
          guides.draw(marks, `${Math.round(img.offsetWidth)} × ${Math.round(img.offsetHeight)} px`, img);
        };
        const up = () => {
          window.removeEventListener('pointermove', move, true);
          window.removeEventListener('pointerup', up, true);
          window.removeEventListener('pointercancel', up, true);
          busy = false;
          guides.remove();
          dom.classList.remove('resizing');
          commit({ width: Math.round(img.offsetWidth) });
        };
        window.addEventListener('pointermove', move, true);
        window.addEventListener('pointerup', up, true);
        window.addEventListener('pointercancel', up, true);
      });

      // free layout: drag the image anywhere
      img.addEventListener('pointerdown', (e) => {
        if (cur.attrs.layout !== 'free' || e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        selectSelf();
        editor.view.focus();
        const sx = e.clientX;
        const sy = e.clientY;
        const x0 = cur.attrs.x || 0;
        const y0 = cur.attrs.y || 0;
        const maxX = Math.max(0, root().clientWidth - img.offsetWidth);
        const around = surroundings();
        const guides = new GuideLayer(root());
        busy = true;
        dom.classList.add('moving');
        let nx = x0;
        let ny = y0;
        const move = (ev) => {
          nx = Math.max(-40, Math.min(maxX + 40, x0 + ev.clientX - sx));
          ny = Math.max(0, y0 + ev.clientY - sy);
          // Alt: move without snapping
          if (ev.altKey) guides.draw(null);
          else {
            const s = snapMove({ box: { x: nx, y: ny, w: img.offsetWidth, h: img.offsetHeight, full: dom.offsetHeight }, ...around });
            nx = s.x;
            ny = Math.max(0, s.y);
            guides.draw(s);
          }
          dom.style.left = nx + 'px';
          dom.style.top = ny + 'px';
        };
        const up = () => {
          window.removeEventListener('pointermove', move, true);
          window.removeEventListener('pointerup', up, true);
          window.removeEventListener('pointercancel', up, true);
          busy = false;
          guides.remove();
          dom.classList.remove('moving');
          if (nx !== x0 || ny !== y0) commit({ x: Math.round(nx), y: Math.round(ny) });
        };
        window.addEventListener('pointermove', move, true);
        window.addEventListener('pointerup', up, true);
        window.addEventListener('pointercancel', up, true);
      });

      return {
        dom,
        update(n) {
          if (n.type !== cur.type) return false;
          cur = n;
          apply(n);
          return true;
        },
        selectNode() {
          dom.classList.add('sel');
          const sc = dom.closest('.ed-scroll');
          const top = sc ? sc.getBoundingClientRect().top : 0;
          dom.classList.toggle('bar-below', dom.getBoundingClientRect().top - top < 60);
        },
        deselectNode() {
          dom.classList.remove('sel');
        },
        stopEvent(e) {
          if (bar.contains(e.target) || e.target === handle || e.target === cap) return true;
          if (cur.attrs.layout === 'free' && e.target === img && /^(pointer|mouse)/.test(e.type)) return true;
          return false;
        },
        ignoreMutation: () => true,
      };
    };
  },
});
