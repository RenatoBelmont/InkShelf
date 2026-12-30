import MarkdownIt from 'markdown-it';
import taskLists from 'markdown-it-task-lists';
import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';
import { pathUtil, fileUrl, urlToPath } from '../ui/ui.js';
import { mdFootnotesIn, mdFootnotesOut } from './footnotes.js';

const md = new MarkdownIt({ html: true, linkify: true, breaks: false, typographer: false }).use(taskLists, { enabled: true });

export function splitFrontMatter(text) {
  const m = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(text);
  if (!m) return { front: '', body: text };
  return { front: m[0], body: text.slice(m[0].length) };
}

const isRelative = (src) => src && !/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(src);

export function mdToHtml(text, docPath) {
  const html = md.render(mdFootnotesIn(text));
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const dir = docPath ? pathUtil.dirname(docPath) : null;
  for (const img of doc.querySelectorAll('img')) {
    const src = img.getAttribute('src');
    if (dir && isRelative(src)) {
      let rel = src;
      try { rel = decodeURI(src); } catch { /* keep */ }
      img.setAttribute('src', fileUrl(pathUtil.join(dir, rel)));
    } else if (/^[a-z]:[\\/]/i.test(src || '') || (src || '').startsWith('/')) {
      img.setAttribute('src', fileUrl(src));
    }
  }
  for (const ul of doc.querySelectorAll('ul.contains-task-list')) {
    ul.setAttribute('data-type', 'taskList');
    for (const li of ul.querySelectorAll(':scope > li.task-list-item')) {
      const cb = li.querySelector('input[type=checkbox]');
      li.setAttribute('data-type', 'taskItem');
      li.setAttribute('data-checked', cb?.checked || cb?.hasAttribute('checked') ? 'true' : 'false');
      cb?.remove();
    }
  }
  return doc.body.innerHTML;
}

export function txtToHtml(text) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => `<p>${esc(l)}</p>`)
    .join('');
}

function makeTurndown(docPath) {
  const td = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: '-',
    emDelimiter: '*',
    strongDelimiter: '**',
    hr: '---',
    blankReplacement: (content, node) => (node.isBlock ? '\n\n' : ''),
  });
  td.use(gfm);
  td.keep(['u', 'mark', 'sub', 'sup']);
  const dir = docPath ? pathUtil.dirname(docPath) : null;
  const srcFor = (src) => {
    const p = urlToPath(src);
    if (p && dir) {
      const rel = pathUtil.relative(dir, p);
      if (rel) return encodeURI(rel);
    }
    return p ? 'file:///' + encodeURI(p.replace(/\\/g, '/')) : src;
  };
  td.addRule('taskItem', {
    filter: (n) => n.nodeName === 'LI' && n.getAttribute('data-type') === 'taskItem',
    replacement: (content, node) => `- [${node.getAttribute('data-checked') === 'true' ? 'x' : ' '}] ${content.trim().replace(/\n+/g, '\n  ')}\n`,
  });
  td.addRule('taskList', {
    filter: (n) => n.nodeName === 'UL' && n.getAttribute('data-type') === 'taskList',
    replacement: (content) => `\n\n${content}\n\n`,
  });
  td.addRule('image', {
    filter: 'img',
    replacement: (_c, node) => {
      const src = srcFor(node.getAttribute('src') || '');
      const alt = (node.getAttribute('alt') || '').replace(/[[\]]/g, '');
      const width = node.getAttribute('width') || node.style?.width?.replace('px', '');
      const layout = node.getAttribute('data-layout');
      const look = node.getAttribute('data-look');
      if (width || layout || look) {
        let extra = layout ? ` data-layout="${layout}"` : '';
        if (look) extra += ` data-look="${look.replace(/"/g, '&quot;')}"`;
        if (layout === 'free') extra += ` data-x="${node.getAttribute('data-x') || 0}" data-y="${node.getAttribute('data-y') || 0}"`;
        return `<img src="${src}" alt="${alt}"${width ? ` width="${parseInt(width, 10)}"` : ''}${extra}>`;
      }
      const title = node.getAttribute('title');
      return `![${alt}](${src}${title ? ` "${title}"` : ''})`;
    },
  });
  // an image with a caption stays as a raw block
  td.addRule('figure', {
    filter: (n) => n.nodeName === 'FIGURE' && n.classList.contains('img-fig'),
    replacement: (_c, node) => {
      const at = (el, name, as = name) => (el.getAttribute(name) ? ` ${as}="${el.getAttribute(name).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"` : '');
      const img = node.querySelector('img');
      const cap = node.querySelector('figcaption').innerHTML.replace(/\n/g, ' ');
      return `\n\n<figure class="img-fig"${at(node, 'data-layout')}${at(node, 'data-x')}${at(node, 'data-y')}><img src="${srcFor(img.getAttribute('src') || '')}"${at(img, 'alt')}${at(img, 'width')}${at(img, 'data-look')}><figcaption>${cap}</figcaption></figure>\n\n`;
    },
  });
  // footnotes become [^n] here; htmlToMd appends their definitions
  td.notes = [];
  td.addRule('footnote', {
    filter: (n) => n.nodeName === 'SUP' && n.hasAttribute('data-footnote'),
    replacement: (_c, node) => `[^${td.notes.push(node.getAttribute('data-footnote') || '')}]`,
  });
  // the table of contents stays as a raw block, so it is rebuilt on opening
  td.addRule('toc', {
    filter: (n) => n.nodeName === 'DIV' && n.hasAttribute('data-toc'),
    replacement: (_c, node) => `\n\n<div data-toc data-title="${(node.getAttribute('data-title') ?? 'Sumário').replace(/"/g, '&quot;')}" data-depth="${node.getAttribute('data-depth') || 3}"></div>\n\n`,
  });
  // citations and the reference list stay as raw HTML, so they reopen as they were
  td.addRule('citation', {
    filter: (n) => n.nodeName === 'SPAN' && n.hasAttribute('data-cite'),
    replacement: (_c, node) => node.outerHTML,
  });
  td.addRule('bibliography', {
    filter: (n) => n.nodeName === 'DIV' && n.hasAttribute('data-bibliography'),
    replacement: (_c, node) => `\n\n${node.outerHTML.replace(/\n/g, ' ')}\n\n`,
  });
  td.addRule('emptyParagraph', {
    filter: (n) => n.nodeName === 'P' && !n.textContent.trim() && !n.querySelector('img'),
    replacement: () => '\n\n',
  });
  return td;
}

function prepareDom(html) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  doc.querySelectorAll('li[data-type="taskItem"] > label').forEach((l) => l.remove());
  doc.querySelectorAll('colgroup').forEach((c) => c.remove());
  // an empty marker would count as blank for the converter
  doc.querySelectorAll('sup[data-footnote]').forEach((s) => (s.textContent = '*'));
  doc.querySelectorAll('div[data-toc]').forEach((d) => (d.textContent = 'toc'));
  for (const cell of doc.querySelectorAll('td, th')) {
    const ps = cell.querySelectorAll(':scope > p');
    if (ps.length) cell.innerHTML = [...ps].map((p) => p.innerHTML).join('<br>');
  }
  // first table row with th -> make it a thead so GFM can render it
  for (const table of doc.querySelectorAll('table')) {
    const first = table.querySelector('tr');
    if (first && !table.querySelector('thead') && ![...first.children].every((c) => c.nodeName === 'TH')) {
      [...first.children].forEach((td) => {
        const th = doc.createElement('th');
        th.innerHTML = td.innerHTML;
        td.replaceWith(th);
      });
    }
  }
  // drop styling spans (kept only in .inks)
  for (const span of doc.querySelectorAll('span[style]')) span.replaceWith(...span.childNodes);
  return doc.body;
}

export function htmlToMd(html, docPath) {
  const td = makeTurndown(docPath);
  const out = td.turndown(prepareDom(html));
  return mdFootnotesOut(out.replace(/\n{3,}/g, '\n\n').trim() + '\n', td.notes);
}

/** True when the document uses formatting that plain Markdown cannot keep. */
export function richFeatures(html) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const found = new Set();
  for (const el of doc.querySelectorAll('[style]')) {
    if (el.nodeName === 'MARK' || el.nodeName === 'IMG' || el.nodeName === 'FIGURE') continue;
    const s = el.getAttribute('style');
    if (/(^|;)\s*color/.test(s)) found.add('cores de texto');
    if (/font-family/.test(s)) found.add('fontes');
    if (/font-size/.test(s)) found.add('tamanhos de fonte');
    if (/text-align/.test(s)) found.add('alinhamento');
    if (/line-height/.test(s)) found.add('espaçamento entre linhas');
    if (/background/.test(s)) found.add('cor de fundo');
  }
  return [...found];
}

export function textFromHtml(html) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const lines = [];
  const walk = (el) => {
    for (const n of el.children) {
      if (/^(P|H[1-6]|PRE|LI)$/.test(n.nodeName) && !n.querySelector('p, li')) lines.push(n.innerText ?? n.textContent);
      else if (n.nodeName === 'HR') lines.push('');
      else walk(n);
    }
  };
  walk(doc.body);
  return lines.join('\n');
}
