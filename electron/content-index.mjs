import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/**
 * Full-text index of the shelf: the text of every file, split into the places
 * a result can point to (PDF pages, EPUB chapters, story chapters, document
 * sections), cached per file in userData/search-index and searched in memory.
 * PDFs are read by the renderer (it already runs pdf.js in a worker) and
 * handed over with store().
 */
const VERSION = 3;
const fold1 = (c) => (c.normalize('NFD')[0] || c).toLowerCase()[0] || c;
/** Lowercase, accents removed, one char per char (so offsets map back). */
export function fold(s) {
  let out = '';
  for (const c of s) out += c.length === 1 ? fold1(c) : c.toLowerCase().slice(0, c.length).padEnd(c.length, ' ');
  return out;
}
const clean = (s) => s.replace(/\s+/g, ' ').trim();
const stripTags = (html) =>
  clean(
    String(html || '')
      .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<(br|\/p|\/div|\/h\d|\/li|\/tr|\/blockquote)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
      .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))),
  );
const tick = () => new Promise((r) => setImmediate(r));

export class ContentIndex {
  constructor(dataDir, library) {
    this.dir = path.join(dataDir, 'search-index');
    fs.mkdirSync(this.dir, { recursive: true });
    this.library = library;
    this.mem = new Map(); // id → { mtime, size, path, pages: [{ label, loc, text, folded }] }
    this.busy = null;
  }

  items() {
    return Object.values(this.library.items).filter((i) => !i.hidden && i.type && i.type !== 'comic');
  }

  file(id) {
    return path.join(this.dir, id + '.json');
  }

  async fresh(it) {
    let st;
    try {
      st = await fs.promises.stat(it.path);
    } catch {
      return { gone: true };
    }
    const have = this.mem.get(it.id);
    if (have && have.mtime === st.mtimeMs && have.size === st.size) return { ok: true };
    try {
      const c = JSON.parse(await fs.promises.readFile(this.file(it.id), 'utf8'));
      if (c.v === VERSION && c.mtime === st.mtimeMs && c.size === st.size) {
        this.remember(it, c);
        return { ok: true };
      }
    } catch { /* not cached yet */ }
    return { st };
  }

  remember(it, c) {
    this.mem.set(it.id, { ...c, path: it.path, pages: c.pages.map((p) => ({ ...p, folded: fold(p.text) })) });
  }

  async save(it, st, pages) {
    const c = { v: VERSION, mtime: st.mtimeMs, size: st.size, pages };
    this.remember(it, c);
    await fs.promises.writeFile(this.file(it.id), JSON.stringify(c)).catch(() => {});
  }

  /**
   * Brings the index up to date for everything but PDFs; returns the PDFs the
   * renderer still has to read. progress(done, total) is called as it goes.
   */
  async prepare(progress) {
    if (this.busy) return this.busy;
    this.busy = (async () => {
      const pdfs = [];
      const list = this.items();
      let done = 0;
      for (const it of list) {
        const f = await this.fresh(it);
        if (!f.ok && !f.gone) {
          if (it.type === 'pdf') pdfs.push({ id: it.id, path: it.path });
          else {
            try {
              await this.save(it, f.st, await this.extract(it));
            } catch (e) {
              console.warn('index', it.path, e?.message);
              await this.save(it, f.st, []);
            }
          }
        }
        progress?.(++done, list.length);
        await tick();
      }
      for (const id of [...this.mem.keys()]) if (!this.library.items[id]) this.mem.delete(id);
      return pdfs;
    })();
    try {
      return await this.busy;
    } finally {
      this.busy = null;
    }
  }

  /** Text of a PDF read by the renderer: [text of page 1, page 2, …]. */
  async storePdf(id, texts) {
    const it = this.library.items[id];
    if (!it) return;
    const st = await fs.promises.stat(it.path);
    await this.save(
      it,
      st,
      texts.map((t, i) => ({ label: `Página ${i + 1}`, loc: { page: i + 1 }, text: clean(t) })).filter((p) => p.text),
    );
  }

  async extract(it, { split = true } = {}) {
    this.split = split;
    try {
      return await this.extract1(it);
    } finally {
      this.split = true;
    }
  }

  async extract1(it) {
    const p = it.path;
    if (it.type === 'epub') return this.epub(p);
    if (it.type === 'inks') {
      const doc = JSON.parse(zlib.gunzipSync(await fs.promises.readFile(p)).toString('utf8'));
      if (doc.story?.chapters?.length) return doc.story.chapters.map((ch) => ({ label: ch.title || 'Capítulo', loc: { chapter: ch.id }, text: stripTags(ch.html) })).filter((x) => x.text);
      return this.sections(stripTagsKeepHeads(doc.html || ''));
    }
    if (it.type === 'word') {
      if (p.toLowerCase().endsWith('.docx')) {
        const mammoth = (await import('mammoth')).default;
        const r = await mammoth.convertToHtml({ path: p });
        return this.sections(stripTagsKeepHeads(r.value));
      }
      const WordExtractor = (await import('word-extractor')).default;
      const d = await new WordExtractor().extract(p);
      return this.sections([{ head: null, text: d.getBody() }]);
    }
    const text = await fs.promises.readFile(p, 'utf8');
    if (it.type === 'md') {
      // one section per heading
      const parts = [];
      let cur = { head: null, text: '' };
      for (const line of text.replace(/^---\n[\s\S]*?\n---\n/, '').split('\n')) {
        const m = /^(#{1,3})\s+(.*)$/.exec(line);
        if (m) {
          if (cur.text.trim() || cur.head) parts.push(cur);
          cur = { head: m[2].replace(/[*_`]/g, '').trim(), text: m[2] + '\n' };
        } else cur.text += line + '\n';
      }
      parts.push(cur);
      return this.sections(parts.map((x) => ({ head: x.head, text: x.text.replace(/<[^>]*>?/g, ' ').replace(/[*_`>#]|!\[[^\]]*\]\([^)]*\)/g, ' ') })));
    }
    return this.sections([{ head: null, text }]);
  }

  /** Long untitled stretches are cut so results can point somewhere useful. */
  sections(parts) {
    const out = [];
    for (const x of parts) {
      const t = clean(x.text || '');
      if (!t) continue;
      if (x.head || t.length < 6000 || this.split === false) out.push({ label: x.head || 'Documento', loc: { find: true }, text: t });
      else for (let i = 0, n = 1; i < t.length; i += 5000, n++) out.push({ label: `Trecho ${n}`, loc: { find: true }, text: t.slice(i, i + 5200) });
    }
    return out;
  }

  async epub(p) {
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(await fs.promises.readFile(p));
    const container = await zip.file('META-INF/container.xml')?.async('string');
    const opfPath = /full-path="([^"]+)"/.exec(container || '')?.[1];
    if (!opfPath) return [];
    const opf = await zip.file(opfPath).async('string');
    const base = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
    const manifest = new Map();
    for (const m of opf.matchAll(/<item\b[^>]*>/g)) {
      const id = /\bid="([^"]+)"/.exec(m[0])?.[1];
      const href = /\bhref="([^"]+)"/.exec(m[0])?.[1];
      const props = /\bproperties="([^"]+)"/.exec(m[0])?.[1] || '';
      if (id && href) manifest.set(id, { href: decodeURIComponent(href), props });
    }
    // chapter names from the navigation (EPUB 3 nav or EPUB 2 NCX)
    const names = new Map();
    const navItem = [...manifest.values()].find((m) => m.props.includes('nav'));
    const ncxItem = [...manifest.values()].find((m) => m.href.endsWith('.ncx'));
    try {
      if (navItem) {
        const nav = await zip.file(base + navItem.href)?.async('string');
        const dir = navItem.href.includes('/') ? navItem.href.slice(0, navItem.href.lastIndexOf('/') + 1) : '';
        for (const a of (nav || '').matchAll(/<a\b[^>]*href="([^"#]+)[^"]*"[^>]*>([\s\S]*?)<\/a>/g)) {
          const key = path.posix.normalize(dir + decodeURIComponent(a[1]));
          if (!names.has(key)) names.set(key, stripTags(a[2]));
        }
      } else if (ncxItem) {
        const ncx = await zip.file(base + ncxItem.href)?.async('string');
        for (const n of (ncx || '').matchAll(/<text>([\s\S]*?)<\/text>\s*<\/navLabel>\s*<content src="([^"#]+)/g)) {
          const key = path.posix.normalize(decodeURIComponent(n[2]));
          if (!names.has(key)) names.set(key, stripTags(n[1]));
        }
      }
    } catch { /* unnamed chapters */ }
    const out = [];
    let i = 0;
    for (const ref of opf.matchAll(/<itemref\b[^>]*idref="([^"]+)"[^>]*>/g)) {
      const m = manifest.get(ref[1]);
      if (!m || m.props.includes('nav')) continue;
      i++;
      const html = await zip.file(base + m.href)?.async('string');
      const text = stripTags((html || '').replace(/^[\s\S]*?<body[^>]*>/i, ''));
      if (!text) continue;
      const title = names.get(path.posix.normalize(m.href)) || /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i.exec(html || '')?.[1];
      out.push({ label: title ? stripTags(title) : `Seção ${i}`, loc: { href: m.href }, text });
      await tick();
    }
    return out;
  }

  /**
   * Phrase search (accents and case ignored). With allWords, a place matches
   * when it holds every word. Results are grouped by file.
   */
  /** Chapters for an audiobook: the same places as the search, without cutting long sections. */
  async chapters(id) {
    const it = this.library.items[id];
    if (!it || it.type === 'pdf') return [];
    return (await this.extract(it, { split: false })).map((x) => ({ title: x.label, text: x.text }));
  }

  query(q, { allWords = false, limit = 400 } = {}) {
    const needle = fold(clean(q));
    if (needle.length < 2) return { files: [], total: 0 };
    const words = needle.split(' ').filter((w) => w.length > 1);
    const files = [];
    let total = 0;
    for (const [id, e] of this.mem) {
      const it = this.library.items[id];
      if (!it || it.hidden) continue;
      const hits = [];
      let count = 0;
      for (const pg of e.pages) {
        let at = [];
        if (!allWords || words.length < 2) {
          for (let i = pg.folded.indexOf(needle); i !== -1; i = pg.folded.indexOf(needle, i + needle.length)) at.push([i, needle.length]);
        } else if (words.every((w) => pg.folded.includes(w))) {
          for (const w of words) at.push([pg.folded.indexOf(w), w.length]);
          at.sort((a, b) => a[0] - b[0]);
          at = [at[0]];
        }
        if (!at.length) continue;
        count += at.length;
        for (const [i, len] of at.slice(0, 3)) {
          const s = Math.max(0, i - 70);
          const e2 = Math.min(pg.text.length, i + len + 110);
          hits.push({ label: pg.label, loc: pg.loc, before: (s > 0 ? '…' : '') + pg.text.slice(s, i), match: pg.text.slice(i, i + len), after: pg.text.slice(i + len, e2) + (e2 < pg.text.length ? '…' : ''), words: allWords ? words : null });
        }
        if (hits.length >= 60) break;
      }
      if (hits.length) {
        files.push({ id, path: it.path, type: it.type, count, hits });
        total += count;
      }
      if (total > limit * 10) break;
    }
    files.sort((a, b) => b.count - a.count);
    return { files, total, indexed: this.mem.size };
  }

  forget(id) {
    this.mem.delete(id);
    fs.promises.unlink(this.file(id)).catch(() => {});
  }
}

/** HTML to sections at each h1–h3. */
function stripTagsKeepHeads(html) {
  const parts = [];
  const re = /<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
  let last = 0;
  let head = null;
  for (let m; (m = re.exec(html)); ) {
    parts.push({ head, text: (head ? head + '\n' : '') + stripTags(html.slice(last, m.index)) });
    head = stripTags(m[2]);
    last = re.lastIndex;
  }
  parts.push({ head, text: (head ? head + '\n' : '') + stripTags(html.slice(last)) });
  return parts.filter((p) => p.text.trim());
}
