// "Ler depois": a web article saved as a clean EPUB (text and pictures, no ads),
// so it gets the reader's highlights, read aloud and progress like any book.
import { Readability } from '@mozilla/readability';
import { h, icon, prompt, toast, pathUtil } from '../ui/ui.js';
import { actions } from '../lib/actions.js';
import { state } from '../lib/state.js';

const MAX_IMAGES = 60;
const xmlEsc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/avif': 'avif' };

/** Asks for a link (the clipboard's, if it holds one) and saves the article. */
export async function addArticle() {
  let clip = '';
  try {
    clip = (await navigator.clipboard.readText()).trim();
  } catch {
    /* no clipboard access */
  }
  const url = await prompt('Salvar para ler depois', {
    label: 'Cole o link do artigo, notícia ou post',
    value: /^https?:\/\/\S+$/i.test(clip) ? clip : '',
    placeholder: 'https://…',
    ok: 'Salvar',
    icon: 'Newspaper',
  });
  if (!url?.trim()) return null;
  return saveArticle(url.trim());
}

export async function saveArticle(url) {
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  const same = state.items.find((i) => i.article?.url === url);
  if (same) {
    const t = toast(h('span', {}, 'Este artigo já está em Ler depois  ', h('button.toast-act', { onclick: () => (t.remove(), actions.openPath(same.path)) }, 'Abrir')), 'info', 5000);
    return same.path;
  }
  const note = toast(h('span', {}, 'Baixando o artigo…'), 'info', 120000);
  const say = (t) => note?.lastChild && (note.lastChild.textContent = t);
  try {
    const page = await window.shelf.web.page(url);
    const art = extract(page.html, page.url);
    say('Guardando as imagens…');
    const images = [];
    const body = await articleBody(art, page.url, images);
    const site = art.siteName || hostOf(page.url);
    const date = fmtDate(art.publishedTime);
    const meta = [site, art.byline, date].filter(Boolean).map(xmlEsc).join(' · ');
    const head = `<h1>${xmlEsc(art.title)}</h1><p class="art-meta">${meta}${meta ? ' · ' : ''}<a href="${xmlEsc(page.url)}">Ver original</a></p>`;
    say('Montando o livro…');
    const cover = await makeCover(art, site, page.url);
    const dir = await window.shelf.web.articlesDir();
    const out = await freeName(dir, art.title);
    await window.shelf.exporter.epub(out, {
      title: art.title,
      author: art.byline || site,
      lang: art.lang || 'pt-BR',
      desc: art.excerpt || '',
      publisher: site,
      id: crypto.randomUUID(),
      font: 'Literata',
      cover,
      article: true,
      chapters: [{ title: art.title, body: head + body }],
      images,
    });
    const item = await window.shelf.library.upsert(out, 'manual');
    if (item) await window.shelf.library.update(item.id, { article: { url: page.url, site, savedAt: Date.now(), minutes: Math.max(1, Math.round(art.words / 220)) }, title: art.title, author: art.byline || site });
    note?.remove();
    const t = toast(h('span', {}, 'Salvo em Ler depois  ', h('button.toast-act', { onclick: () => (t.remove(), actions.openPath(out)) }, 'Ler agora')), 'ok', 6000);
    return out;
  } catch (e) {
    console.error(e);
    note?.remove();
    toast('Não consegui salvar o artigo: ' + String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'err', 6000);
    return null;
  }
}

function extract(html, url) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const base = doc.createElement('base');
  base.href = url;
  doc.head.prepend(base);
  // pictures that load late keep their address elsewhere
  for (const img of doc.querySelectorAll('img')) {
    const lazy = img.getAttribute('data-src') || img.getAttribute('data-lazy-src') || img.getAttribute('data-original') || img.getAttribute('data-url');
    if (lazy && (!img.getAttribute('src') || /^data:|blank|placeholder|spacer/i.test(img.getAttribute('src')))) img.setAttribute('src', lazy);
    const lazySet = img.getAttribute('data-srcset') || img.getAttribute('data-lazy-srcset');
    if (lazySet && !img.getAttribute('srcset')) img.setAttribute('srcset', lazySet);
  }
  doc.querySelectorAll('noscript').forEach((n) => {
    // some sites put the real <img> inside <noscript>
    if (/<img/i.test(n.textContent) && !n.parentElement?.querySelector('img')) n.outerHTML = n.textContent;
  });
  const lead = doc.querySelector('meta[property="og:image"], meta[name="twitter:image"]')?.getAttribute('content');
  const art = new Readability(doc, { charThreshold: 300 }).parse();
  if (!art?.content || (art.textContent || '').trim().length < 200) throw new Error('não encontrei um texto de artigo nesta página.');
  art.title = (art.title || hostOf(url)).trim();
  art.title = cleanTitle(art.title, art.siteName, url);
  art.lead = lead ? new URL(lead, url).href : null;
  art.words = (art.textContent || '').trim().split(/\s+/).length;
  return art;
}

async function articleBody(art, pageUrl, images) {
  const doc = document.implementation.createHTMLDocument('');
  doc.body.innerHTML = art.content;
  doc.querySelectorAll('script, style, iframe, object, embed, video, audio, form, input, button, select, textarea, svg, canvas, source, link, meta').forEach((n) => n.remove());
  // the headline is written above the text already
  const first = doc.body.querySelector('h1, h2');
  if (first && first.textContent.trim() === art.title) first.remove();
  const imgs = [...doc.querySelectorAll('img')];
  const jobs = imgs.slice(0, MAX_IMAGES).map((img) => async () => {
    const src = bestSrc(img, pageUrl);
    const got = src ? await window.shelf.web.image(src, pageUrl) : null;
    const ext = got && EXT[got.mime];
    if (!ext || got.mime === 'image/avif') return img.remove();
    const name = `img${String(images.length + 1).padStart(3, '0')}.${ext}`;
    images.push({ name, mime: got.mime, data: got.data });
    const alt = img.getAttribute('alt') || '';
    for (const a of [...img.attributes]) img.removeAttribute(a.name);
    img.setAttribute('src', '../images/' + name);
    img.setAttribute('alt', alt);
  });
  imgs.slice(MAX_IMAGES).forEach((i) => i.remove());
  await pool(jobs, 6);
  doc.querySelectorAll('picture').forEach((p) => p.replaceWith(...p.childNodes));
  for (const a of doc.querySelectorAll('a')) {
    const href = a.getAttribute('href') || '';
    let abs = null;
    try {
      abs = new URL(href, pageUrl).href;
    } catch {
      /* broken link */
    }
    for (const at of [...a.attributes]) a.removeAttribute(at.name);
    if (abs && /^https?:/.test(abs)) a.setAttribute('href', abs);
  }
  // only what EPUB readers understand: drop classes, ids and inline styles
  doc.body.querySelectorAll('*').forEach((n) => {
    for (const at of [...n.attributes]) if (!['src', 'alt', 'href', 'colspan', 'rowspan'].includes(at.name)) n.removeAttribute(at.name);
  });
  doc.querySelectorAll('p, div, span, figure').forEach((n) => !n.textContent.trim() && !n.querySelector('img') && n.remove());
  const ser = new XMLSerializer();
  return [...doc.body.childNodes].map((n) => ser.serializeToString(n)).join('').replace(/ xmlns="http:\/\/www\.w3\.org\/1999\/xhtml"/g, '');
}

/** The largest picture of a srcset that is still a sensible size. */
function bestSrc(img, pageUrl) {
  const set = img.getAttribute('srcset');
  let src = img.getAttribute('src');
  if (set) {
    const cands = set
      .split(/,\s+/)
      .map((c) => c.trim().split(/\s+/))
      .map(([u, d]) => ({ u, w: parseFloat(d) || (d?.endsWith('x') ? parseFloat(d) * 800 : 800) }))
      .filter((c) => c.u);
    const ok = cands.filter((c) => c.w <= 1600).sort((a, b) => b.w - a.w)[0] || cands.sort((a, b) => a.w - b.w)[0];
    if (ok) src = ok.u;
  }
  if (!src || src.startsWith('data:')) return null;
  try {
    return new URL(src, pageUrl).href;
  } catch {
    return null;
  }
}

async function pool(jobs, n) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < jobs.length) await jobs[i++]();
  }));
}

/** A cover: the article's picture, the headline and the site. */
async function makeCover(art, site, pageUrl) {
  const W = 1600;
  const H = 2200;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const hue = [...site].reduce((s, ch) => s + ch.charCodeAt(0), 0) % 360;
  g.fillStyle = `hsl(${hue} 32% 22%)`;
  g.fillRect(0, 0, W, H);
  let top = 330;
  if (art.lead) {
    const got = await window.shelf.web.image(art.lead, pageUrl);
    if (got) {
      const img = new Image();
      img.src = `data:${got.mime};base64,${got.data}`;
      try {
        await img.decode();
        const ih = 1000;
        const s = Math.max(W / img.naturalWidth, ih / img.naturalHeight);
        const sw = W / s;
        const sh = ih / s;
        g.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, 0, 0, W, ih);
        const fade = g.createLinearGradient(0, ih - 300, 0, ih);
        fade.addColorStop(0, `hsla(${hue} 32% 22% / 0)`);
        fade.addColorStop(1, `hsl(${hue} 32% 22%)`);
        g.fillStyle = fade;
        g.fillRect(0, ih - 300, W, 300);
        top = ih + 110;
      } catch {
        /* no picture */
      }
    }
  }
  await document.fonts.load('700 120px Fredoka').catch(() => {});
  g.fillStyle = `hsl(${hue} 70% 78%)`;
  g.font = '600 64px Fredoka, sans-serif';
  g.fillText(site.toUpperCase().slice(0, 34), 120, top);
  g.fillStyle = '#fff';
  let size = 128;
  let lines;
  for (; size >= 72; size -= 8) {
    g.font = `700 ${size}px Fredoka, sans-serif`;
    lines = wrap(g, art.title, W - 240);
    if (lines.length * size * 1.15 < H - top - 260) break;
  }
  lines.slice(0, 9).forEach((ln, i) => g.fillText(ln, 120, top + 60 + (i + 1) * size * 1.15));
  g.fillStyle = 'rgba(255,255,255,.55)';
  g.font = '500 54px Fredoka, sans-serif';
  g.fillText(`Ler depois · ${Math.max(1, Math.round(art.words / 220))} min de leitura`, 120, H - 140);
  return c.toDataURL('image/jpeg', 0.86).split(',')[1];
}

function wrap(g, text, max) {
  const out = [];
  let line = '';
  for (const w of text.split(/\s+/)) {
    const t = line ? line + ' ' + w : w;
    if (g.measureText(t).width > max && line) {
      out.push(line);
      line = w;
    } else line = t;
  }
  if (line) out.push(line);
  return out;
}

async function freeName(dir, title) {
  const stem = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 90).replace(/[ .]+$/, '') || 'Artigo';
  for (let n = 1; ; n++) {
    const p = pathUtil.join(dir, n === 1 ? `${stem}.epub` : `${stem} (${n}).epub`);
    if (!(await window.shelf.file.exists(p))) return p;
  }
}

/** "Headline | Site" or "Headline - Site" → "Headline". */
function cleanTitle(title, siteName, url) {
  const parts = title.split(/\s+(\||–|—|-|·|::)\s+/);
  if (parts.length < 3) return title;
  const last = parts[parts.length - 1].trim();
  const sep = parts[parts.length - 2];
  const host = hostOf(url).toLowerCase();
  const words = (x) => x.toLowerCase().split(/[^\p{L}\d]+/u).filter((w) => w.length > 1);
  const siteWords = new Set([...words(siteName || ''), ...words(host)]);
  const looksLikeSite = last.length <= 40 && (sep === '|' || sep === '·' || sep === '::' || words(last).some((w) => siteWords.has(w)));
  const rest = parts.slice(0, -2).join(' ').trim();
  return looksLikeSite && rest.split(/\s+/).length >= 2 ? rest : title;
}

const hostOf = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return 'web';
  }
};

const fmtDate = (s) => {
  const d = s ? new Date(s) : null;
  return d && !isNaN(d) ? d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
};

