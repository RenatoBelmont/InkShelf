import { h, esc, hashStr, fileUrl } from '../ui/ui.js';

export const PALETTE = [
  { bg: '#e8505b', ink: '#fff5ee', back: '#c43c48' }, // coral
  { bg: '#8a7cc4', ink: '#fbf6ff', back: '#6c5ea8' }, // purple
  { bg: '#3d5a80', ink: '#f3ecdf', back: '#2b4363' }, // navy
  { bg: '#5fa36a', ink: '#f4fbef', back: '#468553' }, // green
  { bg: '#f3b23b', ink: '#40301f', back: '#d69420' }, // mustard
  { bg: '#f2763a', ink: '#fff4ea', back: '#d35b22' }, // orange
  { bg: '#7cc9a0', ink: '#233d31', back: '#5aa97f' }, // mint
  { bg: '#f29bb6', ink: '#4b2333', back: '#d97898' }, // pink
  { bg: '#2f2622', ink: '#f3e9da', back: '#1b1512' }, // ink
  { bg: '#5b8bd9', ink: '#f2f6ff', back: '#3f6dba' }, // sky
];

/** Files read page by page in a reader (not edited). */
export const isReadable = (it) => it?.type === 'pdf' || it?.type === 'epub' || it?.type === 'comic';

export const TYPE_LABEL = { pdf: 'PDF', epub: 'EPUB', comic: 'Quadrinho', md: 'Markdown', txt: 'Texto', inks: 'InkShelf', word: 'Word' };
export const TYPE_COLOR = { pdf: '#e8505b', epub: '#8a7cc4', comic: '#e0a12b', md: '#3d5a80', txt: '#5fa36a', inks: '#f2763a', word: '#2f6fc4' };

export const displayTitle = (it) => it.title || it.name;
export const displayAuthor = (it) => it.author || TYPE_LABEL[it.type] || '';

export function paletteFor(it) {
  return PALETTE[hashStr(it.path || it.name || 'x') % PALETTE.length];
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, v + amt));
  return '#' + ((1 << 24) + (c(n >> 16) << 16) + (c((n >> 8) & 255) << 8) + c(n & 255)).toString(16).slice(1);
}

/** Pattern decorations for generated covers. */
function pattern(kind, p) {
  const ink = p.ink;
  switch (kind % 6) {
    case 0:
      return `<svg viewBox="0 0 100 140" preserveAspectRatio="none"><circle cx="50" cy="96" r="30" fill="${ink}" opacity=".16"/><circle cx="50" cy="96" r="18" fill="${ink}" opacity=".18"/></svg>`;
    case 1:
      return `<svg viewBox="0 0 100 140" preserveAspectRatio="none">${[0, 1, 2, 3, 4, 5]
        .map((i) => `<rect x="0" y="${84 + i * 9}" width="100" height="4" fill="${ink}" opacity="${0.1 + i * 0.03}"/>`)
        .join('')}</svg>`;
    case 2:
      return `<svg viewBox="0 0 100 140" preserveAspectRatio="none"><path d="M20 140V100a30 30 0 0 1 60 0v40" fill="${ink}" opacity=".15"/><path d="M32 140v-36a18 18 0 0 1 36 0v36" fill="${ink}" opacity=".15"/></svg>`;
    case 3:
      return `<svg viewBox="0 0 100 140" preserveAspectRatio="none">${Array.from({ length: 30 }, (_, i) => `<circle cx="${10 + (i % 6) * 16}" cy="${82 + Math.floor(i / 6) * 12}" r="2.2" fill="${ink}" opacity=".3"/>`).join('')}</svg>`;
    case 4:
      return `<svg viewBox="0 0 100 140" preserveAspectRatio="none"><path d="M0 110 Q25 90 50 110 T100 110 V140 H0Z" fill="${ink}" opacity=".14"/><path d="M0 122 Q25 102 50 122 T100 122 V140 H0Z" fill="${ink}" opacity=".14"/></svg>`;
    default:
      return `<svg viewBox="0 0 100 140" preserveAspectRatio="none"><path d="M50 78 L58 96 L78 98 L62 110 L67 130 L50 119 L33 130 L38 110 L22 98 L42 96Z" fill="${ink}" opacity=".2"/></svg>`;
  }
}

function generatedCover(it) {
  const p = paletteFor(it);
  const kind = hashStr(it.name || '') % 6;
  const title = displayTitle(it);
  const len = title.length;
  const size = len > 60 ? 0.62 : len > 36 ? 0.76 : len > 18 ? 0.92 : 1.12;
  const img = it.coverImage
    ? `<div class="gc-img" style="background-image:url('${fileUrl(it.coverImage)}')"></div>`
    : `<div class="gc-pattern">${pattern(kind, p)}</div>`;
  return `<div class="gen-cover ${it.coverImage ? 'has-img' : ''}" style="--gc-bg:${p.bg};--gc-ink:${p.ink}">
    ${img}
    <div class="gc-kicker">${esc(TYPE_LABEL[it.type] || '')}</div>
    <div class="gc-title" style="font-size:calc(var(--bw) * ${0.115 * size})">${esc(title)}</div>
    ${it.author ? `<div class="gc-author">${esc(it.author)}</div>` : ''}
  </div>`;
}

/**
 * Builds a book element like the hub illustration: a cover, a back cover with pages
 * peeking out at the bottom and a ribbon bookmark.
 */
export function bookEl(it, { size = 'md', onClick, onContext } = {}) {
  const p = paletteFor(it);
  const backColor = it.coverColor ? shade(it.coverColor, -28) : p.back;
  const coverSrc = it.customCover || it.cover;
  const el = h('div.book', {
    class: `size-${size} type-${it.type}`,
    dataset: { id: it.id },
    style: { '--back': backColor, '--ribbon': it.favorite ? '#e8505b' : '#f3b23b' },
    tabindex: 0,
    title: displayTitle(it),
  });
  el.innerHTML = `
    <div class="book-back"></div>
    <div class="book-pages"></div>
    <div class="book-cover">${coverSrc ? `<img src="${fileUrl(coverSrc)}" loading="lazy" decoding="async" alt="">` : isReadable(it) ? `<div class="cover-loading">${generatedCover(it)}</div>` : generatedCover(it)}<div class="book-shine"></div></div>
    <div class="book-ribbon"></div>
    ${it.progress > 0.005 && it.progress < 0.995 ? `<div class="book-progress"><i style="width:${Math.round(it.progress * 100)}%"></i></div>` : ''}
  `;
  const img = el.querySelector('img');
  if (img) img.onerror = () => (el.querySelector('.book-cover').innerHTML = generatedCover(it) + '<div class="book-shine"></div>');
  if (onClick) el.addEventListener('click', (e) => onClick(it, e));
  if (onClick) el.addEventListener('keydown', (e) => e.key === 'Enter' && onClick(it, e));
  if (onContext)
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      onContext(it, e);
    });
  return el;
}

/** Mini colorful book icons used by the category chips. */
export function miniBook(color, glyph = '') {
  return `<svg viewBox="0 0 40 46" class="mini-book">
    <rect x="5" y="7" width="30" height="36" rx="4" fill="${shade(color, -40)}"/>
    <rect x="7" y="36" width="26" height="5" rx="1.5" fill="#fff" opacity=".95"/>
    <rect x="3" y="3" width="30" height="36" rx="4" fill="${color}"/>
    <rect x="3" y="3" width="5" height="36" rx="2" fill="#000" opacity=".12"/>
    ${glyph}
    <path d="M24 36v9l3-2.4 3 2.4v-9z" fill="#f3b23b"/>
  </svg>`;
}

export const GLYPHS = {
  all: '<rect x="12" y="13" width="16" height="3" rx="1.5" fill="#fff" opacity=".8"/><rect x="12" y="19" width="12" height="3" rx="1.5" fill="#fff" opacity=".6"/>',
  pdf: '<text x="18" y="26" font-size="9" font-weight="800" text-anchor="middle" fill="#fff" font-family="Fredoka, sans-serif">PDF</text>',
  epub: '<path d="M13 15h10a3 3 0 0 1 3 3v9H16a3 3 0 0 1-3-3z" fill="#fff" opacity=".85"/>',
  md: '<text x="18" y="26" font-size="10" font-weight="800" text-anchor="middle" fill="#fff" font-family="Fredoka, sans-serif">M↓</text>',
  txt: '<rect x="12" y="12" width="13" height="2.6" rx="1.3" fill="#fff"/><rect x="12" y="17" width="10" height="2.6" rx="1.3" fill="#fff" opacity=".8"/><rect x="12" y="22" width="13" height="2.6" rx="1.3" fill="#fff" opacity=".6"/>',
  inks: '<path d="M18 11s-5 6-5 9.5a5 5 0 0 0 10 0C23 17 18 11 18 11z" fill="#fff"/>',
  comic: '<path d="M10 13h16a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-8l-4 3.5V24h-4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z" fill="#fff"/><circle cx="14" cy="18.5" r="1.3" fill="#e0a12b"/><circle cx="18" cy="18.5" r="1.3" fill="#e0a12b"/><circle cx="22" cy="18.5" r="1.3" fill="#e0a12b"/>',
  later: '<rect x="11" y="12" width="15" height="15" rx="2.5" fill="#fff"/><rect x="13.5" y="15" width="10" height="2.4" rx="1" fill="#3f9e98"/><rect x="13.5" y="19" width="6" height="1.8" rx=".9" fill="#3f9e98"/><rect x="13.5" y="22.5" width="8" height="1.8" rx=".9" fill="#3f9e98"/>',
  word: '<text x="18" y="27" font-size="13" font-weight="800" text-anchor="middle" fill="#fff" font-family="Fredoka, sans-serif">W</text>',
  fav: '<path d="M18 27s-7-4.3-7-9a4 4 0 0 1 7-2.5A4 4 0 0 1 25 18c0 4.7-7 9-7 9z" fill="#fff"/>',
  reading: '<path d="M14 15l9 5-9 5z" fill="#fff"/>',
  recent: '<circle cx="18" cy="20" r="7" fill="none" stroke="#fff" stroke-width="2.4"/><path d="M18 16v4l3 2" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round"/>',
};
