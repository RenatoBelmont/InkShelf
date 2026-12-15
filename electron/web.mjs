// "Ler depois": fetches a web page and its pictures for an article saved as EPUB.
import { net } from 'electron';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
const MAX_PAGE = 8 * 1024 * 1024;
const MAX_IMAGE = 6 * 1024 * 1024;

function charsetOf(type, bytes) {
  const m = /charset=["']?([\w-]+)/i.exec(type || '');
  if (m) return m[1];
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4096));
  const meta = /<meta[^>]+charset=["']?([\w-]+)/i.exec(head);
  return meta ? meta[1] : 'utf-8';
}

export async function fetchPage(url) {
  if (!/^https?:\/\//i.test(url)) throw new Error('O endereço precisa começar com http:// ou https://');
  const r = await net.fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.7' }, redirect: 'follow' });
  if (!r.ok) throw new Error(r.status === 403 || r.status === 401 ? 'O site não deixou o InkShelf abrir esta página (pode exigir login ou assinatura).' : `O site respondeu com erro ${r.status}.`);
  const type = r.headers.get('content-type') || '';
  if (!/html|xml/i.test(type)) throw new Error('Este link não é uma página de texto' + (/pdf/i.test(type) ? ' (é um PDF: baixe e abra o arquivo).' : '.'));
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (bytes.length > MAX_PAGE) throw new Error('A página é grande demais.');
  let cs = charsetOf(type, bytes);
  let html;
  try {
    html = new TextDecoder(cs).decode(bytes);
  } catch {
    html = new TextDecoder('utf-8').decode(bytes);
  }
  return { html, url: r.url || url };
}

export async function fetchImage(url, referer) {
  try {
    const r = await net.fetch(url, { headers: { 'User-Agent': UA, Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*', ...(referer ? { Referer: referer } : {}) } });
    if (!r.ok) return null;
    const mime = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!/^image\/(jpeg|png|gif|webp|svg\+xml|avif)$/.test(mime)) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_IMAGE || buf.length < 200) return null;
    return { mime, data: buf.toString('base64') };
  } catch {
    return null;
  }
}
