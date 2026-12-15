// Book details from Open Library (openlibrary.org): free, no key needed.
import fs from 'node:fs';
import path from 'node:path';
import { net } from 'electron';

const UA = 'InkShelf/1.0 (desktop reader)';
const BASE = 'https://openlibrary.org';
const FIELDS = 'key,title,subtitle,author_name,first_publish_year,number_of_pages_median,cover_i,isbn,publisher,language,subject,edition_count';

async function get(url, { json = true } = {}) {
  const r = await net.fetch(url, { headers: { 'User-Agent': UA, Accept: json ? 'application/json' : '*/*' } });
  if (r.status === 429) throw new Error('O Open Library está ocupado. Tente de novo em alguns segundos.');
  if (!r.ok) throw new Error(`Open Library respondeu com erro ${r.status}`);
  return json ? r.json() : Buffer.from(await r.arrayBuffer());
}

const cleanIsbn = (q) => {
  const d = String(q).replace(/[^\dxX]/g, '');
  return /^(\d{9}[\dxX]|\d{13})$/.test(d) && /^[\d\s-]*[\dxX]?$/.test(String(q).trim()) ? d : null;
};

function fromDoc(d) {
  return {
    key: d.key,
    title: d.subtitle ? `${d.title}: ${d.subtitle}` : d.title,
    author: (d.author_name || []).slice(0, 3).join(', ') || null,
    year: d.first_publish_year || null,
    pages: d.number_of_pages_median || null,
    cover: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` : null,
    thumb: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : null,
    isbn: (d.isbn || []).find((x) => x.length === 13) || d.isbn?.[0] || null,
    publisher: d.publisher?.[0] || null,
    subjects: (d.subject || []).slice(0, 8),
    editions: d.edition_count || 0,
    lang: d.language || [],
  };
}

export async function search(q) {
  const isbn = cleanIsbn(q);
  if (isbn) {
    const r = await get(`${BASE}/search.json?isbn=${isbn}&fields=${FIELDS}&limit=3`);
    if (r.docs?.length) return r.docs.map(fromDoc);
  }
  const r = await get(`${BASE}/search.json?q=${encodeURIComponent(q)}&fields=${FIELDS}&limit=12`);
  return (r.docs || []).map(fromDoc);
}

/** The work's synopsis (in whatever language Open Library has it). */
export async function details(key) {
  if (!/^\/works\/OL\d+W$/.test(key || '')) return {};
  const w = await get(`${BASE}${key}.json`);
  let desc = typeof w.description === 'string' ? w.description : w.description?.value || '';
  desc = desc.replace(/\r/g, '').replace(/\(\[source\]\[\d+\]\)|\[source\]\[\d+\]/g, '').replace(/^-{3,}[\s\S]*$/m, '').replace(/\n*\[\d+\]:\s*\S+/g, '').trim();
  // Open Library writes in Markdown: keep the words only
  desc = desc.replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, '$1$2').replace(/\*([^*\n]+)\*/g, '$1').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\n{3,}/g, '\n\n');
  return { description: desc || null };
}

export async function downloadCover(url, dir, id) {
  if (!/^https:\/\/covers\.openlibrary\.org\/b\/id\/\d+-[LM]\.jpg$/.test(url)) throw new Error('capa inválida');
  const buf = await get(url + '?default=false', { json: false });
  if (buf.length < 2000) throw new Error('sem capa');
  const file = path.join(dir, `${id}-ol-${Date.now()}.jpg`);
  fs.writeFileSync(file, buf);
  return file;
}
