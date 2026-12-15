import fs from 'node:fs';

/**
 * Writes an EPUB 3 book (with an EPUB 2 table of contents for older readers).
 * book = { title, author, lang, desc, publisher, id, font, cover (base64 JPEG),
 *          chapters: [{ title, body (XHTML fragment) }], images: [{ name, mime, data (base64) }] }
 */
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const page = (title, lang, body, { css = true, epubType = '', bodyClass = '' } = {}) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${esc(lang)}" lang="${esc(lang)}">
<head>
<meta charset="UTF-8"/>
<title>${esc(title)}</title>
${css ? '<link rel="stylesheet" type="text/css" href="../styles/book.css"/>' : ''}
</head>
<body${epubType ? ` epub:type="${epubType}"` : ''}${bodyClass ? ` class="${bodyClass}"` : ''}>
${body}
</body>
</html>
`;

const css = (font) => `@charset "UTF-8";
html { font-family: "${font}", Georgia, "Times New Roman", serif; }
body { margin: 0 5%; line-height: 1.6; }
h1, h2, h3, h4 { line-height: 1.25; font-weight: bold; page-break-after: avoid; break-after: avoid; }
h1 { font-size: 1.8em; text-align: center; margin: 2.5em 0 1.4em; page-break-before: always; break-before: page; }
h2 { font-size: 1.4em; margin: 1.6em 0 .6em; }
h3 { font-size: 1.2em; margin: 1.3em 0 .5em; }
p { margin: 0 0 .8em; text-align: justify; orphans: 2; widows: 2; }
blockquote { margin: 1em 1.5em; font-style: italic; }
img { max-width: 100%; height: auto; }
p > img:only-child { display: block; margin: 1em auto; }
pre, code { font-family: monospace; font-size: .9em; }
pre { white-space: pre-wrap; background: #f4f1ec; padding: .6em .8em; border-radius: 4px; }
table { border-collapse: collapse; margin: 1em 0; width: 100%; }
td, th { border: 1px solid #bbb; padding: .3em .5em; vertical-align: top; }
hr { border: 0; border-top: 1px solid #aaa; margin: 1.5em 25%; }
ul[data-type="taskList"] { list-style: none; padding-left: .5em; }
sup.fn-ref a, a.fn-ref { text-decoration: none; }
.fn-notes { margin-top: 2.5em; font-size: .9em; }
.fn-notes hr { margin: 1em 0; }
.fn-title { font-weight: bold; }
.fn-back { text-decoration: none; }
.title-page { text-align: center; margin-top: 30%; }
.title-page h1 { page-break-before: avoid; break-before: avoid; margin: 0 0 .6em; font-size: 2.2em; }
.title-page .author { font-size: 1.2em; margin-top: 1em; }
.title-page .publisher { margin-top: 4em; font-size: .9em; color: #666; }
nav ol { list-style: none; padding-left: 0; }
nav li { margin: .5em 0; }
`;

// saved web articles: no title page, the headline opens the text
const ARTICLE_CSS = `
h1 { text-align: left; margin: 1em 0 .4em; page-break-before: avoid; break-before: avoid; }
.art-meta { color: #777; font-size: .85em; margin: 0 0 1.6em; text-align: left; }
.art-meta a { color: inherit; }
figure { margin: 1.2em 0; }
figcaption { font-size: .85em; color: #666; text-align: center; margin-top: .4em; }
p { text-align: left; }
`;

export async function writeEpub(out, book) {
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  const lang = book.lang || 'pt-BR';
  const id = `urn:uuid:${book.id}`;
  const modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>
`,
  );
  const manifest = [];
  const spine = [];
  zip.file('OEBPS/styles/book.css', css(book.font || 'Literata'));
  manifest.push('<item id="css" href="styles/book.css" media-type="text/css"/>');

  if (book.cover) {
    zip.file('OEBPS/images/cover.jpg', Buffer.from(book.cover, 'base64'));
    manifest.push('<item id="cover-image" href="images/cover.jpg" media-type="image/jpeg" properties="cover-image"/>');
    zip.file(
      'OEBPS/text/cover.xhtml',
      page(
        book.title,
        lang,
        `<div style="text-align:center;margin:0;padding:0;height:100%;"><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" width="100%" height="100%" viewBox="0 0 1600 2560" preserveAspectRatio="xMidYMid meet"><image width="1600" height="2560" xlink:href="../images/cover.jpg"/></svg></div>`,
        { css: false, epubType: 'cover' },
      ).replace('<title>', '<style>html,body{margin:0;padding:0;height:100%;}</style>\n<title>'),
    );
    manifest.push('<item id="cover" href="text/cover.xhtml" media-type="application/xhtml+xml" properties="svg"/>');
    spine.push('<itemref idref="cover" linear="yes"/>');
  }

  if (book.article) zip.file('OEBPS/styles/book.css', css(book.font || 'Literata') + ARTICLE_CSS);
  if (!book.article) {
  zip.file(
    'OEBPS/text/title.xhtml',
    page(
      book.title,
      lang,
      `<section class="title-page" epub:type="titlepage"><h1>${esc(book.title)}</h1>${book.author ? `<p class="author">${esc(book.author)}</p>` : ''}${book.publisher ? `<p class="publisher">${esc(book.publisher)}</p>` : ''}</section>`,
    ),
  );
  manifest.push('<item id="titlepage" href="text/title.xhtml" media-type="application/xhtml+xml"/>');
  spine.push('<itemref idref="titlepage"/>');
  }

  const navItems = [];
  book.chapters.forEach((ch, i) => {
    const n = String(i + 1).padStart(3, '0');
    zip.file(`OEBPS/text/ch${n}.xhtml`, page(ch.title, lang, `<section epub:type="chapter">\n${ch.body}\n</section>`));
    manifest.push(`<item id="ch${n}" href="text/ch${n}.xhtml" media-type="application/xhtml+xml"/>`);
    spine.push(`<itemref idref="ch${n}"/>`);
    navItems.push({ href: `text/ch${n}.xhtml`, title: ch.title });
  });
  for (const img of book.images || []) {
    zip.file(`OEBPS/images/${img.name}`, Buffer.from(img.data, 'base64'));
    manifest.push(`<item id="${img.name.replace(/\W/g, '_')}" href="images/${img.name}" media-type="${img.mime}"/>`);
  }

  zip.file(
    'OEBPS/nav.xhtml',
    page(
      'Sumário',
      lang,
      `<nav epub:type="toc" id="toc"><h1>Sumário</h1><ol>${navItems.map((n) => `<li><a href="${n.href}">${esc(n.title)}</a></li>`).join('')}</ol></nav>
<nav epub:type="landmarks" hidden="hidden"><ol>${book.cover ? '<li><a epub:type="cover" href="text/cover.xhtml">Capa</a></li>' : ''}${book.article ? '' : '<li><a epub:type="titlepage" href="text/title.xhtml">Folha de rosto</a></li>'}${navItems[0] ? `<li><a epub:type="bodymatter" href="${navItems[0].href}">Início</a></li>` : ''}</ol></nav>`,
    ).replace('href="../styles/book.css"', 'href="styles/book.css"'),
  );
  manifest.push('<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>');

  zip.file(
    'OEBPS/toc.ncx',
    `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
<head><meta name="dtb:uid" content="${esc(id)}"/><meta name="dtb:depth" content="1"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head>
<docTitle><text>${esc(book.title)}</text></docTitle>
<navMap>${navItems.map((n, i) => `<navPoint id="np${i + 1}" playOrder="${i + 1}"><navLabel><text>${esc(n.title)}</text></navLabel><content src="${n.href}"/></navPoint>`).join('')}</navMap>
</ncx>
`,
  );
  manifest.push('<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>');

  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${esc(lang)}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="bookid">${esc(id)}</dc:identifier>
<dc:title>${esc(book.title)}</dc:title>
<dc:language>${esc(lang)}</dc:language>
${book.author ? `<dc:creator id="author">${esc(book.author)}</dc:creator>\n<meta refines="#author" property="role" scheme="marc:relators">aut</meta>` : ''}
${book.desc ? `<dc:description>${esc(book.desc)}</dc:description>` : ''}
${book.publisher ? `<dc:publisher>${esc(book.publisher)}</dc:publisher>` : ''}
<dc:date>${modified.slice(0, 10)}</dc:date>
<meta property="dcterms:modified">${modified}</meta>
${book.cover ? '<meta name="cover" content="cover-image"/>' : ''}
</metadata>
<manifest>
${manifest.join('\n')}
</manifest>
<spine toc="ncx">
${spine.join('\n')}
</spine>
</package>
`,
  );
  const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 }, mimeType: 'application/epub+zip' });
  await fs.promises.writeFile(out, buf);
  return true;
}
