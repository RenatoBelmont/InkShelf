import { createElement, icons } from 'lucide';

/** Returns an SVG element for a lucide icon (PascalCase or kebab-case). */
export function icon(name, cls = '') {
  const key = name.includes('-') ? name.replace(/(^|-)(\w)/g, (_, __, c) => c.toUpperCase()) : name;
  const node = icons[key] || icons.Circle;
  const el = createElement(node);
  el.classList.add('lucide');
  if (cls) el.classList.add(...cls.split(' '));
  return el;
}
export const ic = (name, cls) => icon(name, cls).outerHTML;

/** Tiny hyperscript helper. */
export function h(tag, attrs = {}, ...children) {
  const [t, ...classes] = tag.split('.');
  const el = document.createElement(t || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className += (el.className ? ' ' : '') + v;
    else if (k === 'style' && typeof v === 'object') {
      for (const [sk, sv] of Object.entries(v)) {
        if (sv == null) continue;
        if (sk.startsWith('--')) el.style.setProperty(sk, sv);
        else el.style[sk] = sv;
      }
    }
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const debounce = (fn, ms) => {
  let t;
  let pending = null; // the arguments of the call that has not run yet
  const d = (...a) => {
    clearTimeout(t);
    pending = a;
    t = setTimeout(() => {
      pending = null;
      fn(...a);
    }, ms);
  };
  /** Runs now: with the given arguments, or the waiting call (nothing if none is waiting). */
  d.flush = (...a) => {
    clearTimeout(t);
    const args = a.length ? a : pending;
    pending = null;
    if (args) fn(...args);
  };
  d.cancel = () => {
    clearTimeout(t);
    pending = null;
  };
  return d;
};

// ---------------- Menus ----------------
let openMenu = null;
// Menu and popover items must fire reliably on every machine. On some Windows
// setups the plain click never arrived (focus changes, touch/pen input turning
// into a cancelled pan inside the scrollable menu, ...), so an item is
// activated by whichever of pointerup / mouseup / click comes first, once per
// press. The menu never takes focus from the editor. Every step is written to
// the diagnostic log so a failure on the user's machine can be traced.
const ACT_SEL = 'button, .tc-grid i, [data-act]';
const FIELD_SEL = 'input, textarea, select, label, [contenteditable="true"]';
const dlog = (m) => {
  try {
    window.shelf?.debug?.log(m);
  } catch {}
};
const desc = (t) => (t ? (t.tagName || '').toLowerCase() + (t.className && typeof t.className === 'string' ? '.' + t.className.trim().split(/\s+/).join('.') : '') + (t.textContent ? ` "${t.textContent.trim().slice(0, 30)}"` : '') : '-');
function hardenMenu(el) {
  let down = null;
  let pressDone = false; // this press already ran its item
  const activate = (t, how, force = false) => {
    if (pressDone && !force) return;
    pressDone = true;
    dlog(`menu activate via ${how}: ${desc(t)}`);
    t.dataset.synthetic = '1';
    try {
      t.click();
    } finally {
      delete t.dataset.synthetic;
    }
  };
  const press = (e, kind) => {
    const t = e.target.closest?.(ACT_SEL);
    dlog(`menu ${kind} btn=${e.button} type=${e.pointerType || 'mouse'} target=${desc(t || e.target)}`);
    if (kind === 'pointerdown' || !down) pressDone = false;
    if (e.button !== 0 || !t || t.closest(FIELD_SEL)) return;
    down = t;
  };
  const release = (e, kind) => {
    const t = e.target.closest?.(ACT_SEL);
    const d = down;
    dlog(`menu ${kind} btn=${e.button} type=${e.pointerType || 'mouse'} target=${desc(t || e.target)} same=${t === d}`);
    if (!t || e.button !== 0 || t.disabled || t.closest(FIELD_SEL)) return;
    if (d && t !== d) return;
    down = null;
    activate(t, kind);
  };
  el.addEventListener('mousedown', (e) => {
    if (!e.target.closest(FIELD_SEL)) e.preventDefault();
    press(e, 'mousedown');
  });
  el.addEventListener('pointerdown', (e) => press(e, 'pointerdown'));
  el.addEventListener('pointerup', (e) => release(e, 'pointerup'));
  el.addEventListener('mouseup', (e) => release(e, 'mouseup'));
  el.addEventListener('pointercancel', (e) => dlog(`menu pointercancel type=${e.pointerType}`));
  el.addEventListener(
    'click',
    (e) => {
      const t = e.target.closest?.(ACT_SEL);
      if (!t || t.dataset.synthetic || t.closest(FIELD_SEL)) return;
      // a real click: run it unless pointerup/mouseup already did
      e.stopImmediatePropagation();
      e.preventDefault();
      // detail 0 = keyboard or programmatic click: always run it
      if (!t.disabled) activate(t, 'click', e.detail === 0);
      pressDone = false; // the click ends the press
    },
    true,
  );
}

export function closeMenu() {
  if (openMenu) {
    openMenu.el.remove();
    openMenu.cleanup();
    openMenu = null;
  }
}

/**
 * items: [{label, icon, hint, onClick, danger, disabled, sep, header, submenu}]
 * anchor: element or {x,y}
 */
export function showMenu(anchor, items, opts = {}) {
  closeMenu();
  const el = h('div.menu');
  if (opts.className) el.classList.add(...opts.className.split(' '));
  for (const it of items) {
    if (!it) continue;
    if (it.sep) {
      el.append(h('div.menu-sep'));
      continue;
    }
    if (it.header) {
      el.append(h('div.menu-label', {}, it.header));
      continue;
    }
    if (it.el) {
      el.append(it.el);
      continue;
    }
    const b = h(
      'button.menu-item',
      { class: it.danger ? 'danger' : '', disabled: it.disabled, style: it.style },
      it.icon ? icon(it.icon) : null,
      h('span', { style: it.labelStyle }, it.label),
      it.hint ? h('span.hint', {}, it.hint) : null,
      it.submenu ? icon('ChevronRight') : null,
    );
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (it.submenu) {
        const r = b.getBoundingClientRect();
        showMenu({ x: r.right + 4, y: r.top - 6 }, it.submenu);
        return;
      }
      closeMenu();
      it.onClick?.();
    });
    el.append(b);
  }
  document.body.append(el);
  hardenMenu(el);
  position(el, anchor, opts.align);
  const onDown = (e) => {
    if (!el.contains(e.target) && !(anchor instanceof Element && anchor.contains(e.target))) closeMenu();
  };
  const onKey = (e) => e.key === 'Escape' && closeMenu();
  setTimeout(() => {
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
  });
  openMenu = {
    el,
    cleanup: () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    },
  };
  return el;
}

export function position(el, anchor, align = 'start') {
  let x, y;
  if (anchor instanceof Element) {
    const r = anchor.getBoundingClientRect();
    x = align === 'end' ? r.right - el.offsetWidth : align === 'center' ? r.left + r.width / 2 - el.offsetWidth / 2 : r.left;
    y = r.bottom + 6;
    if (y + el.offsetHeight > innerHeight - 8) y = r.top - el.offsetHeight - 6;
  } else {
    x = anchor.x;
    y = anchor.y;
    if (y + el.offsetHeight > innerHeight - 8) y = Math.max(8, innerHeight - el.offsetHeight - 8);
  }
  x = Math.max(8, Math.min(x, innerWidth - el.offsetWidth - 8));
  y = Math.max(8, y);
  el.style.left = x + 'px';
  el.style.top = y + 'px';
}

/** A persistent popover anchored to an element (caller controls content). */
export function popover(anchor, content, opts = {}) {
  closeMenu();
  const el = h('div.menu', { class: opts.className || '' }, content);
  document.body.append(el);
  hardenMenu(el);
  position(el, anchor, opts.align);
  const onDown = (e) => {
    if (!el.contains(e.target) && !(anchor instanceof Element && anchor.contains(e.target))) closeMenu();
  };
  const onKey = (e) => e.key === 'Escape' && closeMenu();
  setTimeout(() => {
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
  });
  openMenu = {
    el,
    cleanup: () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      opts.onClose?.();
    },
  };
  return el;
}

// ---------------- Modals ----------------
export function modal({ title, icon: iconName, body, actions = [], wide = false, onClose }) {
  return new Promise((resolve) => {
    const back = h('div.modal-back');
    const box = h('div.modal', { class: wide ? 'wide' : '' });
    const close = (val) => {
      back.remove();
      document.removeEventListener('keydown', onKey, true);
      onClose?.();
      resolve(val);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close(null);
      }
      if (e.key === 'Enter' && !e.shiftKey && e.target.tagName !== 'TEXTAREA' && !e.target.closest?.('[data-own-enter]')) {
        const primary = actions.find((a) => a.primary);
        if (primary && document.activeElement?.tagName !== 'BUTTON') {
          e.preventDefault();
          close(primary.value ?? true);
        }
      }
    };
    document.addEventListener('keydown', onKey, true);
    back.addEventListener('mousedown', (e) => e.target === back && close(null));
    box.append(
      h('div.modal-head', {}, iconName ? icon(iconName) : null, h('h3', {}, title), h('button.icon-btn.sm', { onclick: () => close(null), title: 'Fechar' }, icon('X'))),
      h('div.modal-body', {}, body),
    );
    if (actions.length) {
      box.append(
        h(
          'div.modal-foot',
          {},
          actions.map((a) =>
            h('button.btn', { class: a.primary ? a.cls || 'coral' : a.cls || 'ghost', onclick: () => close(a.value ?? a.label) }, a.icon ? icon(a.icon) : null, a.label),
          ),
        ),
      );
    }
    back.append(box);
    document.body.append(back);
    setTimeout(() => box.querySelector('input, textarea, select')?.focus(), 30);
    box.closeModal = close;
  });
}

export async function prompt(title, { label, value = '', placeholder = '', ok = 'OK', icon: iconName } = {}) {
  const input = h('input.input', { value, placeholder });
  const body = h('div', {}, label ? h('div.field', {}, h('label', {}, label), input) : input);
  setTimeout(() => input.select(), 40);
  const r = await modal({
    title,
    icon: iconName,
    body,
    actions: [
      { label: 'Cancelar', value: null },
      { label: ok, primary: true, value: '__ok' },
    ],
  });
  return r === '__ok' ? input.value : null;
}

export async function confirm(title, message, { ok = 'Confirmar', cancel = 'Cancelar', danger = false, extra } = {}) {
  const actions = [{ label: cancel, value: 'cancel' }];
  if (extra) actions.push({ label: extra, value: 'extra', cls: 'raised' });
  actions.push({ label: ok, value: 'ok', primary: true, cls: danger ? 'coral' : 'purple' });
  const r = await modal({ title, body: h('p', { style: { margin: 0 } }, message), actions });
  return r || 'cancel';
}

// ---------------- Toasts ----------------
let toastHost;
export function toast(msg, type = 'ok', ms = 2600) {
  if (!toastHost) {
    toastHost = h('div.toasts');
    document.body.append(toastHost);
  }
  const t = h('div.toast', { class: type }, icon(type === 'ok' ? 'CircleCheck' : type === 'err' ? 'CircleAlert' : 'Info'), msg);
  toastHost.append(t);
  setTimeout(() => {
    t.classList.add('out');
    setTimeout(() => t.remove(), 300);
  }, ms);
  return t;
}

export function hashStr(s) {
  let h1 = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h1 ^= s.charCodeAt(i);
    h1 = Math.imul(h1, 16777619);
  }
  return h1 >>> 0;
}

export function fmtSize(b) {
  if (b < 1024) return b + ' B';
  if (b < 1048576) return (b / 1024).toFixed(0) + ' KB';
  return (b / 1048576).toFixed(1) + ' MB';
}

export function fmtDate(ms) {
  if (!ms) return '—';
  const d = new Date(ms);
  const diff = (Date.now() - ms) / 1000;
  if (diff < 60) return 'agora';
  if (diff < 3600) return `há ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `há ${Math.floor(diff / 3600)} h`;
  if (diff < 86400 * 7) return `há ${Math.floor(diff / 86400)} dias`;
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
}

/** Path helpers that work for Windows and POSIX paths. */
export const pathUtil = {
  sep: (p) => (p.includes('\\') ? '\\' : '/'),
  dirname(p) {
    const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
    return i > 0 ? p.slice(0, i) : p;
  },
  basename(p) {
    return p.split(/[\\/]/).pop();
  },
  ext(p) {
    const b = this.basename(p);
    const i = b.lastIndexOf('.');
    return i > 0 ? b.slice(i).toLowerCase() : '';
  },
  stem(p) {
    const b = this.basename(p);
    const i = b.lastIndexOf('.');
    return i > 0 ? b.slice(0, i) : b;
  },
  join(dir, rel) {
    const s = this.sep(dir);
    const parts = (dir.replace(/[\\/]+$/, '') + s + rel).split(/[\\/]/);
    const out = [];
    for (const part of parts) {
      if (part === '..') out.pop();
      else if (part !== '.' && !(part === '' && out.length)) out.push(part);
    }
    return out.join(s);
  },
  relative(fromDir, to) {
    const norm = (x) => x.replace(/\\/g, '/').replace(/\/+$/, '');
    const a = norm(fromDir).split('/');
    const b = norm(to).split('/');
    const win = /^[a-z]:$/i.test(a[0]);
    if (win && a[0].toLowerCase() !== b[0].toLowerCase()) return null;
    let i = 0;
    while (i < a.length && i < b.length && (win ? a[i].toLowerCase() === b[i].toLowerCase() : a[i] === b[i])) i++;
    return [...Array(a.length - i).fill('..'), ...b.slice(i)].join('/');
  },
};

export const fileUrl = (p) => 'shelf://f/' + encodeURIComponent(p);
export const urlToPath = (u) => (u?.startsWith('shelf://f/') ? decodeURIComponent(u.slice(10)) : null);

export async function urlToDataUrl(url) {
  const r = await fetch(url);
  const b = await r.blob();
  return new Promise((res) => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result);
    fr.readAsDataURL(b);
  });
}
