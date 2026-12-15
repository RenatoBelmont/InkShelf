import Image from '@tiptap/extension-image';
import { NodeSelection } from '@tiptap/pm/state';
import { icon } from '../ui/ui.js';

/**
 * Image with layout options: on its own line, centred, floated left/right
 * (text wraps around) or free (dragged anywhere over the page). It also has
 * a corner handle to resize and a small toolbar when selected.
 */
const LAYOUTS = [
  ['block', 'Na linha', 'RectangleHorizontal'],
  ['center', 'Centralizada', 'AlignCenterHorizontal'],
  ['left', 'À esquerda, texto ao lado', 'PanelLeft'],
  ['right', 'À direita, texto ao lado', 'PanelRight'],
  ['free', 'Livre: arraste para qualquer lugar', 'Move'],
];

const styleFor = (a) => {
  const st = [];
  if (a.layout === 'center') st.push('display:block', 'margin:1em auto');
  else if (a.layout === 'left') st.push('float:left', 'margin:.3em 1.2em .6em 0');
  else if (a.layout === 'right') st.push('float:right', 'margin:.3em 0 .6em 1.2em');
  else if (a.layout === 'free') st.push('position:absolute', `left:${Math.round(a.x || 0)}px`, `top:${Math.round(a.y || 0)}px`);
  return st.join(';');
};

export const ImageBox = Image.extend({
  draggable: true,

  addOptions() {
    return { ...this.parent?.(), onEditGraphic: null };
  },

  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (el) => parseInt(el.getAttribute('width') || el.style.width || '', 10) || null,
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
        parseHTML: (el) => el.getAttribute('data-graphic') || null,
        renderHTML: (a) => (a.graphic ? { 'data-graphic': a.graphic } : {}),
      },
      x: { default: 0, parseHTML: (el) => parseFloat(el.getAttribute('data-x')) || 0, renderHTML: (a) => (a.layout === 'free' ? { 'data-x': Math.round(a.x || 0) } : {}) },
      y: { default: 0, parseHTML: (el) => parseFloat(el.getAttribute('data-y')) || 0, renderHTML: (a) => (a.layout === 'free' ? { 'data-y': Math.round(a.y || 0) } : {}) },
    };
  },

  renderHTML({ node, HTMLAttributes }) {
    const style = styleFor(node.attrs);
    return ['img', { ...HTMLAttributes, ...(style ? { style } : {}) }];
  },

  addNodeView() {
    const onEdit = this.options.onEditGraphic;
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
      dom.append(img, handle, bar);
      handle.draggable = false;
      let busy = false;
      dom.addEventListener('dragstart', (e) => {
        if (busy || cur.attrs.layout === 'free' || e.target === handle) e.preventDefault();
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
      const renderBar = () => {
        bar.replaceChildren();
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
        for (const [id, label, ico] of LAYOUTS) {
          const b = document.createElement('button');
          b.type = 'button';
          b.title = label;
          b.className = cur.attrs.layout === id || (!cur.attrs.layout && id === 'block') ? 'on' : '';
          b.append(icon(ico));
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
        bar.append(sep);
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
        dom.dataset.layout = n.attrs.layout || 'block';
        dom.classList.toggle('graphic', !!n.attrs.graphic);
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

      // a click on the image always leaves it selected (ProseMirror toggles it off on a second click)
      img.addEventListener('click', () => {
        if (cur.attrs.layout === 'free') return;
        setTimeout(() => {
          if (!dom.classList.contains('sel')) selectSelf();
        });
      });

      img.addEventListener('dblclick', (e) => {
        if (!cur.attrs.graphic) return;
        e.preventDefault();
        editGraphic();
      });

      // resize from the corner
      handle.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const x0 = e.clientX;
        const w0 = img.offsetWidth;
        const max = root().clientWidth;
        busy = true;
        dom.classList.add('resizing');
        const move = (ev) => {
          img.style.width = Math.max(40, Math.min(max, w0 + (ev.clientX - x0))) + 'px';
        };
        const up = () => {
          window.removeEventListener('pointermove', move, true);
          window.removeEventListener('pointerup', up, true);
          window.removeEventListener('pointercancel', up, true);
          busy = false;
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
        const sx = e.clientX;
        const sy = e.clientY;
        const x0 = cur.attrs.x || 0;
        const y0 = cur.attrs.y || 0;
        const maxX = Math.max(0, root().clientWidth - img.offsetWidth);
        busy = true;
        dom.classList.add('moving');
        let nx = x0;
        let ny = y0;
        const move = (ev) => {
          nx = Math.max(-40, Math.min(maxX + 40, x0 + ev.clientX - sx));
          ny = Math.max(0, y0 + ev.clientY - sy);
          dom.style.left = nx + 'px';
          dom.style.top = ny + 'px';
        };
        const up = () => {
          window.removeEventListener('pointermove', move, true);
          window.removeEventListener('pointerup', up, true);
          window.removeEventListener('pointercancel', up, true);
          busy = false;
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
          if (bar.contains(e.target) || e.target === handle) return true;
          if (cur.attrs.layout === 'free' && e.target === img && /^(pointer|mouse)/.test(e.type)) return true;
          return false;
        },
        ignoreMutation: () => true,
      };
    };
  },
});
