import { lookCss } from './image-look.js';
import { h, icon, modal, toast, pathUtil } from '../ui/ui.js';
import { staticSvgSrc } from './chart-kit.js';
import { endnotesHtml } from './footnotes.js';
import { coverEditor, renderCover } from './cover-editor.js';

/**
 * EPUB 3 export: one XHTML file per chapter (Story Mode chapters, or each
 * "Título 1" of a plain document), a navigation page, the cover designed in
 * the cover editor, and the images and charts the text uses.
 */

const LANGS = [
  ['pt-BR', 'Português (Brasil)'],
  ['pt-PT', 'Português (Portugal)'],
  ['en', 'Inglês'],
  ['es', 'Espanhol'],
  ['fr', 'Francês'],
  ['it', 'Italiano'],
  ['de', 'Alemão'],
];

/** Book details and cover; resolves with the options or null. */
export async function epubDialog(ed) {
  const book = (ed.docSettings.book ||= {});
  const meta = ed.meta || {};
  const title = h('input.input', { value: book.title || meta.title || ed.title });
  const author = h('input.input', { value: book.author || meta.author || '', placeholder: 'Seu nome' });
  const lang = h('select.input', {}, LANGS.map(([v, l]) => h('option', { value: v, selected: (book.lang || 'pt-BR') === v }, l)));
  const desc = h('textarea.input', { rows: 3, placeholder: 'Sinopse (aparece nos leitores e lojas)' });
  desc.value = book.desc || '';
  const publisher = h('input.input', { value: book.publisher || '', placeholder: 'Opcional' });
  const toShelf = h('input', { type: 'checkbox', checked: book.toShelf !== false });
  const chapters = chaptersOf(ed);
  let design = book.cover || null;
  let image = null;
  const thumb = h('button.ep-thumb', { title: 'Editar capa' });
  const paint = async () => {
    thumb.replaceChildren();
    if (!design) return thumb.append(h('span', {}, icon('ImagePlus'), h('br'), 'Sem capa'));
    image ||= await renderCover(design, { width: 400, quality: 0.85 });
    thumb.append(h('img', { src: image }));
  };
  const edit = async () => {
    const r = await coverEditor(design, { title: title.value.trim(), author: author.value.trim() });
    if (!r) return;
    design = r.design;
    image = null;
    book.cover = design;
    ed.markDirty?.();
    paint();
  };
  thumb.onclick = edit;
  const coverBtns = h(
    'div.ep-cover',
    {},
    thumb,
    h('button.btn.sm.coral', { onclick: edit }, icon('Palette'), design ? 'Editar capa' : 'Criar capa'),
    h('button.btn.sm.ghost', { onclick: () => ((design = null), (book.cover = null), ed.markDirty?.(), paint()) }, icon('X'), 'Sem capa'),
  );
  paint().then(() => {
    coverBtns.children[1].lastChild.textContent = design ? 'Editar capa' : 'Criar capa';
  });
  const body = h(
    'div.ep-grid',
    {},
    coverBtns,
    h(
      'div.ep-fields',
      {},
      h('label', {}, 'Título', title),
      h('label', {}, 'Autor', author),
      h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' } }, h('label', {}, 'Idioma', lang), h('label', {}, 'Editora', publisher)),
      h('label', {}, 'Descrição', desc),
      h('label.ep-check', {}, toShelf, 'Adicionar o livro à Estante'),
      h('div.ep-info', {}, `${chapters.length} ${chapters.length === 1 ? 'capítulo' : 'capítulos'} · EPUB 3, abre no Kindle (via Enviar para Kindle), Apple Livros, Google Play Livros, Kobo e no próprio InkShelf.`),
    ),
  );
  const r = await modal({ title: 'Exportar livro digital (EPUB)', icon: 'BookUp', body, wide: true, actions: [{ label: 'Cancelar', value: null }, { label: 'Exportar EPUB…', value: 'ok', primary: true }] });
  if (r !== 'ok') return null;
  Object.assign(book, { title: title.value.trim(), author: author.value.trim(), lang: lang.value, desc: desc.value.trim(), publisher: publisher.value.trim(), toShelf: toShelf.checked, cover: design });
  ed.markDirty?.();
  return { ...book, design };
}

/** [{ title, html }] in reading order. */
export function chaptersOf(ed) {
  if (ed.story) return ed.story.data.chapters.map((ch) => ({ title: ch.title, html: ed.story.htmlOf(ch) }));
  const html = ed.exportHtml();
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const out = [];
  let cur = null;
  for (const node of [...doc.body.childNodes]) {
    if (node.nodeName === 'H1') {
      cur = { title: node.textContent.trim() || `Capítulo ${out.length + 1}`, html: '' };
      out.push(cur);
    }
    if (!cur) {
      cur = { title: ed.title, html: '', untitled: true };
      out.push(cur);
    }
    cur.html += node.outerHTML ?? (node.textContent.trim() ? `<p>${node.textContent}</p>` : '');
  }
  // a lone untitled opening (text before the first heading) stays a front page
  return out.filter((c) => c.html.replace(/<[^>]+>|\s/g, '') || !c.untitled);
}

const xmlEsc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Turns one chapter into XHTML body markup, collecting its images. */
async function chapterXhtml(ed, ch, images) {
  let html = await ed.inlineImages(ch.html);
  if (!/^\s*<h1[\s>]/i.test(html) && !ch.untitled) html = `<h1>${xmlEsc(ch.title)}</h1>${html}`;
  html = endnotesHtml(html);
  const doc = document.implementation.createHTMLDocument('');
  doc.body.innerHTML = html;
  // editor-only blocks
  doc.querySelectorAll('[data-toc], .pg-break, .col-break, [data-type="pageBreak"], [data-type="columnBreak"]').forEach((n) => n.remove());
  doc.querySelectorAll('[contenteditable], [draggable]').forEach((n) => (n.removeAttribute('contenteditable'), n.removeAttribute('draggable')));
  doc.querySelectorAll('li[data-type="taskItem"]').forEach((li) => li.prepend(doc.createTextNode(li.getAttribute('data-checked') === 'true' ? '☑ ' : '☐ ')));
  doc.querySelectorAll('input, li[data-type="taskItem"] > label').forEach((n) => n.remove());
  for (const img of doc.querySelectorAll('img')) {
    let src = img.getAttribute('src') || '';
    if (img.hasAttribute('data-graphic')) src = staticSvgSrc(src);
    const name = addImage(images, src);
    if (!name) {
      img.remove();
      continue;
    }
    const look = lookCss(img.getAttribute('data-look'));
    for (const a of [...img.attributes]) if (!['width', 'alt'].includes(a.name)) img.removeAttribute(a.name);
    img.setAttribute('src', '../images/' + name);
    if (!img.hasAttribute('alt')) img.setAttribute('alt', '');
    const wpx = Number(img.getAttribute('width'));
    img.removeAttribute('width');
    const st = [wpx ? `width:${Math.min(100, Math.round((wpx / 680) * 100))}%` : '', look].filter(Boolean).join(';');
    if (st) img.setAttribute('style', st);
  }
  for (const fig of doc.querySelectorAll('figure.img-fig')) {
    for (const a of [...fig.attributes]) fig.removeAttribute(a.name);
    fig.setAttribute('style', 'margin:1em 0;text-align:center');
    fig.querySelector('figcaption')?.setAttribute('style', 'font-size:.88em;margin-top:.4em;text-align:center');
  }
  // XHTML needs well-formed markup: serialize node by node
  const ser = new XMLSerializer();
  return [...doc.body.childNodes].map((n) => ser.serializeToString(n)).join('').replace(/ xmlns="http:\/\/www\.w3\.org\/1999\/xhtml"/g, '');
}

function addImage(images, src) {
  let mime;
  let data;
  const m = /^data:([^;,]+)((?:;[^;,]*)*),(.*)$/s.exec(src);
  if (!m) return null;
  mime = m[1].toLowerCase();
  if (/;base64$/i.test(m[2])) data = m[3];
  else data = btoa(unescape(encodeURIComponent(decodeURIComponent(m[3]))));
  const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg' }[mime];
  if (!ext) return null;
  const key = mime + data.length + data.slice(0, 64) + data.slice(-64);
  const hit = images.find((i) => i.key === key);
  if (hit) return hit.name;
  const name = `img${String(images.length + 1).padStart(3, '0')}.${ext}`;
  images.push({ key, name, mime, data });
  return name;
}

/** Exports the open document as an EPUB file. */
export async function exportEpub(ed) {
  const opts = await epubDialog(ed);
  if (!opts) return;
  const stem = (opts.title || ed.title).replace(/[\\/:*?"<>|]+/g, '-');
  const base = ed.path ? pathUtil.join(pathUtil.dirname(ed.path), stem + '.epub') : stem + '.epub';
  const out = await window.shelf.dialog.save({ defaultPath: base, filters: [{ name: 'Livro digital EPUB', extensions: ['epub'] }] });
  if (!out) return;
  toast('Montando o EPUB…', 'info', 1500);
  try {
    const images = [];
    const chapters = [];
    for (const ch of chaptersOf(ed)) chapters.push({ title: ch.title, body: await chapterXhtml(ed, ch, images) });
    const cover = opts.design ? (await renderCover(opts.design, { quality: 0.9 })).split(',')[1] : null;
    await window.shelf.exporter.epub(out, {
      title: opts.title || ed.title,
      author: opts.author,
      lang: opts.lang || 'pt-BR',
      desc: opts.desc,
      publisher: opts.publisher,
      id: (ed.docSettings.book.uid ||= crypto.randomUUID()),
      font: ed.baseFont?.() || 'Literata',
      cover,
      chapters,
      images: images.map(({ name, mime, data }) => ({ name, mime, data })),
    });
    toast(`Livro exportado: ${pathUtil.basename(out)}`);
    if (opts.toShelf) window.shelf.library.upsert(out);
  } catch (e) {
    console.error(e);
    toast('Falha ao exportar EPUB: ' + (e?.message || e), 'err', 5000);
  }
}
