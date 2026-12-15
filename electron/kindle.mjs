// Kindle "My Clippings.txt" import: highlights and notes kept in userData/kindle.json
// and shown in the highlights notebook next to the ones made in InkShelf.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const MONTHS = {
  janeiro: 0, fevereiro: 1, março: 2, marco: 2, abril: 3, maio: 4, junho: 5, julho: 6, agosto: 7, setembro: 8, outubro: 9, novembro: 10, dezembro: 11,
  january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11,
  enero: 0, febrero: 1, marzo: 2, mayo: 4, junio: 5, julio: 6, septiembre: 8, octubre: 9, noviembre: 10, diciembre: 11,
};
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const hash = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);

function parseDate(s) {
  if (!s) return 0;
  let m = /(\d{1,2}) de (\p{L}+) de (\d{4})\D+(\d{1,2}):(\d{2})(?::(\d{2}))?/u.exec(s); // pt / es
  if (m && MONTHS[m[2].toLowerCase()] != null) return new Date(+m[3], MONTHS[m[2].toLowerCase()], +m[1], +m[4], +m[5], +(m[6] || 0)).getTime();
  m = /(\p{L}+) (\d{1,2}), (\d{4}) (\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?/iu.exec(s); // en
  if (m && MONTHS[m[1].toLowerCase()] != null) {
    let hh = +m[4];
    if (m[7]) hh = (hh % 12) + (/pm/i.test(m[7]) ? 12 : 0);
    return new Date(+m[3], MONTHS[m[1].toLowerCase()], +m[2], hh, +m[5], +(m[6] || 0)).getTime();
  }
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : 0;
}

/** "Title (Author)" → { title, author } (the author is the last parenthesis). */
function splitTitle(line) {
  const s = line.replace(/^﻿/, '').trim();
  const m = /^(.*)\(([^()]*)\)\s*$/.exec(s);
  if (m && m[1].trim()) return { title: m[1].trim(), author: m[2].trim().replace(/^(.+?), (.+)$/, (_, last, first) => (/;/.test(last) ? `${last}, ${first}` : `${first} ${last}`)) };
  return { title: s, author: '' };
}

/** Parses the whole file into books with highlights (notes attached to their highlight). */
export function parseClippings(raw) {
  const books = new Map();
  for (const block of raw.replace(/\r/g, '').split(/^==========\s*$/m)) {
    const lines = block.split('\n').map((l) => l.trimEnd());
    while (lines.length && !lines[0].trim()) lines.shift();
    if (lines.length < 2) continue;
    const { title, author } = splitTitle(lines[0]);
    const meta = lines[1];
    const text = lines.slice(2).join('\n').trim();
    const kind = /nota|note/i.test(meta.split('|')[0]) ? 'note' : /marcador|bookmark|signet/i.test(meta.split('|')[0]) ? 'bookmark' : 'highlight';
    if (kind === 'bookmark' || !text) continue;
    const page = +(/(?:página|page|pág\.?)\s*(\d+)/i.exec(meta)?.[1] || 0) || null;
    const locM = /(?:posição|posicao|location|loc\.?|posición)\s*(\d+)(?:-(\d+))?/i.exec(meta);
    const loc = locM ? [+locM[1], +(locM[2] || locM[1])] : null;
    const created = parseDate(meta.split('|').pop().replace(/^.*?(adicionado|added on|añadido)[^\s]*\s*/i, ''));
    const key = fold(title).slice(0, 80) || 'sem titulo';
    if (!books.has(key)) books.set(key, { key, title, author, highlights: [], notes: [] });
    const b = books.get(key);
    if (kind === 'note') b.notes.push({ text, page, loc, created });
    else b.highlights.push({ text, page, loc, created });
  }
  const out = [];
  for (const b of books.values()) {
    // Kindle keeps every version of an edited highlight: keep the last one of overlapping ranges
    const hl = [];
    for (const x of b.highlights) {
      const i = hl.findIndex((y) => y.loc && x.loc && x.loc[0] <= y.loc[1] && y.loc[0] <= x.loc[1] && (x.text.includes(y.text) || y.text.includes(x.text)));
      if (i >= 0) hl[i] = x;
      else if (!hl.some((y) => y.text === x.text)) hl.push(x);
    }
    for (const n of b.notes) {
      const target = n.loc && hl.find((y) => y.loc && n.loc[0] >= y.loc[0] && n.loc[0] <= y.loc[1] + 1);
      if (target) target.note = target.note ? `${target.note}\n\n${n.text}` : n.text;
      else hl.push({ text: '', note: n.text, page: n.page, loc: n.loc, created: n.created });
    }
    if (hl.length) out.push({ key: b.key, title: b.title, author: b.author, highlights: hl });
  }
  return out;
}

export class Kindle {
  constructor(file, library) {
    this.file = file;
    this.library = library;
  }

  read() {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      return { books: [] };
    }
  }

  write(data) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(data));
  }

  /** Library item with the same title (accents, case and subtitles ignored). */
  match(title) {
    const t = fold(title);
    const short = fold(title.split(/[:\-–(]/)[0]);
    let best = null;
    for (const it of Object.values(this.library.items)) {
      if (it.type !== 'epub' && it.type !== 'pdf') continue;
      const names = [it.title, it.name].filter(Boolean).map(fold);
      if (names.some((n) => n === t)) return it.id;
      if (!best && short.length >= 4 && names.some((n) => n === short || n.split(/ (?=[a-z])/)[0] === short || fold(n.split(':')[0]) === short)) best = it.id;
    }
    return best;
  }

  import(raw, color) {
    const parsed = parseClippings(raw);
    const data = this.read();
    let added = 0;
    const touched = new Set();
    for (const b of parsed) {
      let cur = data.books.find((x) => x.key === b.key);
      if (!cur) {
        cur = { key: b.key, title: b.title, author: b.author, highlights: [] };
        data.books.push(cur);
      }
      for (const x of b.highlights) {
        const id = 'k' + hash(`${b.key}|${x.loc?.join('-') || x.page || ''}|${x.text}|${x.note || ''}`);
        if (cur.highlights.some((y) => y.id === id)) continue;
        // an edited version of an existing highlight replaces it
        const i = cur.highlights.findIndex((y) => y.loc && x.loc && x.loc[0] <= y.loc[1] && y.loc[0] <= x.loc[1] && (x.text.includes(y.text) || y.text.includes(x.text)));
        const hl = { id, text: x.text, note: x.note || '', page: x.page, loc: x.loc, created: x.created || Date.now(), color, kindle: true };
        if (i >= 0) cur.highlights[i] = { ...hl, color: cur.highlights[i].color };
        else {
          cur.highlights.push(hl);
          added++;
          touched.add(b.key);
        }
      }
    }
    this.write(data);
    return { added, books: touched.size, total: parsed.reduce((n, b) => n + b.highlights.length, 0) };
  }

  /** Books in the notebook's format. */
  all() {
    return this.read().books.filter((b) => b.highlights.length).map((b) => {
      const id = this.match(b.title);
      const it = id ? this.library.items[id] : null;
      return { id: 'kindle:' + b.key, kindle: true, itemId: id, path: it?.path || null, title: b.title, author: b.author, highlights: b.highlights };
    });
  }

  update(key, hlId, patch) {
    const data = this.read();
    const b = data.books.find((x) => x.key === key);
    const hl = b?.highlights.find((x) => x.id === hlId);
    if (!hl) return false;
    if (patch === null) b.highlights = b.highlights.filter((x) => x !== hl);
    else Object.assign(hl, patch);
    this.write(data);
    return true;
  }

  removeBook(key) {
    const data = this.read();
    data.books = data.books.filter((x) => x.key !== key);
    this.write(data);
    return true;
  }

  /** "My Clippings.txt" on a connected Kindle (Windows drive letters / mounted volumes). */
  find() {
    const roots = process.platform === 'win32'
      ? 'DEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((d) => `${d}:\\`)
      : ['/Volumes', '/media', '/run/media'].flatMap((r) => {
        try {
          return fs.readdirSync(r).flatMap((x) => {
            const p = path.join(r, x);
            try { return [p, ...fs.readdirSync(p).map((y) => path.join(p, y))]; } catch { return [p]; }
          });
        } catch { return []; }
      });
    for (const r of roots) {
      const f = path.join(r, 'documents', 'My Clippings.txt');
      try {
        if (fs.existsSync(f)) return f;
      } catch { /* drive not ready */ }
    }
    return null;
  }
}
