// "Gerar audiobook": reads a book or document with a natural voice and saves one MP3 per chapter.
import { Mp3Encoder } from '@breezystack/lamejs';
import { h, icon, modal, toast } from '../ui/ui.js';
import { state, setSetting } from '../lib/state.js';
import { sentencesOf } from './tts.js';
import { synthesize, loadVoice } from './piper/neural.js';

const CHARS_PER_SEC = 14; // spoken Portuguese at normal speed
const KBPS = 64;
let job = null;

const displayName = (it) => it.title || it.name;
const fmtDur = (s) => {
  s = Math.round(s);
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
};
const safeName = (s) => String(s || '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
const GENERIC = /^(documento|trecho \d+|seção \d+|cap[ií]tulo)$/i;

// ---------- chapters ----------

/** PDF chapters from the outline (top level), or groups of 10 pages. Text is read later, page by page. */
async function pdfChapters(path) {
  const { openPdf } = await import('../lib/pdf.js');
  const pdf = await openPdf(path);
  try {
    const n = pdf.numPages;
    const marks = [];
    try {
      for (const o of (await pdf.getOutline()) || []) {
        let dest = o.dest;
        if (typeof dest === 'string') dest = await pdf.getDestination(dest);
        if (!Array.isArray(dest) || !dest[0]) continue;
        const page = typeof dest[0] === 'number' ? dest[0] + 1 : (await pdf.getPageIndex(dest[0])) + 1;
        if (!marks.some((m) => m.page === page)) marks.push({ title: o.title?.trim() || `Página ${page}`, page });
      }
    } catch { /* no outline */ }
    marks.sort((a, b) => a.page - b.page);
    if (marks.length >= 2) {
      if (marks[0].page > 1) marks.unshift({ title: 'Início', page: 1 });
      return marks.map((m, i) => ({ title: m.title, pages: [m.page, (marks[i + 1]?.page || n + 1) - 1], est: ((marks[i + 1]?.page || n + 1) - m.page) * 1800 }))
        .filter((c) => c.pages[1] >= c.pages[0]);
    }
    const out = [];
    for (let p = 1; p <= n; p += 10) {
      const e = Math.min(n, p + 9);
      out.push({ title: n <= 10 ? 'Documento' : `Páginas ${p}–${e}`, pages: [p, e], est: (e - p + 1) * 1800 });
    }
    return out;
  } finally {
    pdf.loadingTask?.destroy?.() ?? pdf.destroy?.();
  }
}

async function pdfText(path, [a, b], cancelled) {
  const { openPdf } = await import('../lib/pdf.js');
  const { hasText } = await import('../lib/ocr-util.js');
  const pdf = await openPdf(path);
  try {
    let text = '';
    for (let p = a; p <= b && !cancelled(); p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      let t = '';
      for (const it of tc.items) t += it.str + (it.hasEOL ? '\n' : '');
      if (!hasText(t)) {
        const { ocrPage } = await import('../lib/ocr.js');
        t = (await ocrPage(page, 200)).text;
      }
      // hyphenated line breaks and lone line breaks inside paragraphs
      text += t.replace(/-\n(?=\p{Ll})/gu, '').replace(/([^\n.!?:])\n(?!\n)/g, '$1 ') + '\n\n';
    }
    return text;
  } finally {
    pdf.loadingTask?.destroy?.() ?? pdf.destroy?.();
  }
}

// ---------- dialog ----------

export async function openAudiobook(item) {
  if (job) {
    toast('Já há um audiobook sendo gerado. Espere terminar ou cancele.', 'err');
    job.panel?.classList.add('pulse');
    setTimeout(() => job?.panel?.classList.remove('pulse'), 900);
    return;
  }
  const loadingToast = toast('Lendo os capítulos…', 'info', 30000);
  let chapters;
  try {
    chapters = item.type === 'pdf'
      ? await pdfChapters(item.path)
      : (await window.shelf.audiobook.chapters(item.id)).map((c) => ({ ...c, est: c.text.length }));
  } catch (e) {
    console.error(e);
    chapters = [];
  } finally {
    loadingToast.remove();
  }
  if (!chapters.length) return toast('Não encontrei texto para ler neste arquivo.', 'err');

  let voices = (await window.shelf.voices.list()) || [];
  const pickVoice = () => {
    const cur = state.settings.audiobookVoice || state.settings.ttsVoice;
    return voices.find((v) => v.id === cur && v.installed)?.id || voices.find((v) => v.installed)?.id || null;
  };
  let voice = pickVoice();
  let rate = state.settings.audiobookRate || 1;
  const sel = chapters.map(() => true);

  const voiceBox = h('div.ab-voices');
  const renderVoices = () => {
    voiceBox.replaceChildren(...voices.map((v) => {
      const row = h('label.ab-voice', { class: v.id === voice ? 'on' : '' },
        h('input', { type: 'radio', name: 'abv', checked: v.id === voice, disabled: !v.installed, onchange: () => { voice = v.id; renderVoices(); update(); } }),
        h('span.ab-vname', {}, v.name, h('small', {}, v.gender ? `voz ${v.gender}` : '')));
      if (!v.installed) {
        const btn = h('button.btn.sm', {}, icon('Download'), `Baixar (${Math.round((v.size || 60e6) / 1e6)} MB)`);
        btn.onclick = async (e) => {
          e.preventDefault();
          btn.disabled = true;
          const off = window.shelf.voices.onProgress((id, loaded, total) => { if (id === v.id) btn.textContent = `Baixando ${Math.round((loaded / (total || 1)) * 100)}%`; });
          try {
            await window.shelf.voices.download(v.id);
            voices = await window.shelf.voices.list();
            voice ||= v.id;
            renderVoices();
            update();
          } catch (err) {
            toast('Não consegui baixar a voz: ' + (err.message || err), 'err');
            btn.disabled = false;
          } finally { off(); }
        };
        row.append(btn);
      }
      return row;
    }));
  };

  const est = h('div.ab-est');
  const list = h('div.ab-list', {}, chapters.map((c, i) => h('label.ab-ch', {},
    h('input', { type: 'checkbox', checked: true, onchange: (e) => { sel[i] = e.target.checked; update(); } }),
    h('span', {}, c.title),
    h('small', {}, fmtDur(c.est / CHARS_PER_SEC / rate)))));
  const all = h('button.ab-link', { onclick: () => {
    const on = !sel.every(Boolean);
    sel.fill(on);
    list.querySelectorAll('input').forEach((x) => { x.checked = on; });
    update();
  } }, 'Marcar / desmarcar todos');
  const rateSel = h('select.ab-rate', { onchange: (e) => { rate = +e.target.value; update(); } },
    [0.9, 1, 1.1, 1.25, 1.5].map((r) => h('option', { value: r, selected: r === rate }, r === 1 ? 'Normal' : `${String(r).replace('.', ',')}×`)));
  const okBtn = { label: 'Escolher pasta e gerar', primary: true, cls: 'coral ab-go', icon: 'Headphones', value: 'ok' };
  function update() {
    const chars = chapters.reduce((s, c, i) => s + (sel[i] ? c.est : 0), 0);
    const n = sel.filter(Boolean).length;
    est.replaceChildren(icon('Clock'), `${n} ${n === 1 ? 'capítulo' : 'capítulos'} · cerca de ${fmtDur(chars / CHARS_PER_SEC / rate)} de áudio`);
    list.querySelectorAll('.ab-ch small').forEach((s, i) => { s.textContent = fmtDur(chapters[i].est / CHARS_PER_SEC / rate); });
    const b = document.querySelector('.modal .ab-go');
    if (b) b.disabled = !voice || !n;
  }
  renderVoices();

  const body = h('div.ab-dlg', {},
    h('div.ab-sec', {}, h('h4', {}, 'Voz'), voiceBox, h('div.ab-row', {}, h('span', {}, 'Velocidade'), rateSel)),
    h('div.ab-sec', {}, h('div.ab-head', {}, h('h4', {}, 'Capítulos'), all), list),
    est,
    h('p.muted.small', {}, 'Cada capítulo vira um MP3 com título, autor e capa. Dá para continuar usando o InkShelf enquanto o áudio é gerado.'));
  setTimeout(update);
  const r = await modal({ title: `Audiobook: ${displayName(item)}`, icon: 'Headphones', wide: true, body, actions: [{ label: 'Cancelar', value: null }, okBtn] });
  if (r !== 'ok') return;
  if (!voice) return toast('Escolha (ou baixe) uma voz natural primeiro.', 'err');
  const picked = chapters.map((c, i) => ({ ...c, n: i + 1 })).filter((_, i) => sel[i]);
  if (!picked.length) return;
  const dir = await window.shelf.audiobook.folder(displayName(item));
  if (!dir) return;
  setSetting({ audiobookVoice: voice, audiobookRate: rate });
  run(item, picked, { voice, rate, dir, total: chapters.length });
}

// ---------- generation ----------

function panelFor(item) {
  const bar = h('i');
  const line = h('div.ab-p-line', {}, 'Preparando a voz…');
  const cancel = h('button.icon-btn.sm', { title: 'Cancelar' }, icon('X'));
  const panel = h('div.ab-panel', {},
    h('div.ab-p-head', {}, icon('Headphones'), h('b', {}, displayName(item)), cancel),
    h('div.ocr-prog', {}, bar), line);
  document.body.append(panel);
  return { panel, bar, line, cancel };
}

async function run(item, chapters, { voice, rate, dir, total }) {
  const ui = panelFor(item);
  job = { panel: ui.panel, cancelled: false };
  const cancelled = () => job?.cancelled;
  ui.cancel.onclick = () => { job.cancelled = true; ui.line.textContent = 'Cancelando…'; };
  const album = displayName(item);
  const author = item.author || '';
  const cover = await coverBytes(item);
  const digits = String(total).length < 2 ? 2 : String(total).length;
  const sep = dir.includes('\\') ? '\\' : '/';
  const files = [];
  const totalChars = chapters.reduce((s, c) => s + c.est, 0);
  let doneChars = 0;
  const t0 = performance.now();
  try {
    await loadVoice(voice);
    for (const [k, ch] of chapters.entries()) {
      if (cancelled()) break;
      const head = `Capítulo ${k + 1} de ${chapters.length}: ${ch.title}`;
      ui.line.textContent = head;
      const text = ch.pages ? await pdfText(item.path, ch.pages, cancelled) : ch.text;
      const spoken = (!GENERIC.test(ch.title) && !text.trimStart().slice(0, 120).toLowerCase().startsWith(ch.title.toLowerCase()) ? ch.title + '.\n\n' : '') + text;
      const chunks = chunk(spoken);
      const enc = { mp3: null, parts: [], sr: 0 };
      const push = (pcm, sr) => {
        if (!enc.mp3) { enc.mp3 = new Mp3Encoder(1, sr, KBPS); enc.sr = sr; enc.parts.push(enc.mp3.encodeBuffer(silence(sr, 0.6))); }
        enc.parts.push(enc.mp3.encodeBuffer(toInt16(pcm)));
        enc.parts.push(enc.mp3.encodeBuffer(silence(sr, 0.28)));
      };
      let chDone = 0;
      for (const c of chunks) {
        if (cancelled()) break;
        const { pcm, sampleRate } = await synthesize(voice, c, rate);
        push(pcm, sampleRate);
        chDone += c.length;
        const frac = Math.min(1, (doneChars + (chDone / spoken.length) * ch.est) / totalChars);
        ui.bar.style.width = `${frac * 100}%`;
        const el = (performance.now() - t0) / 1000;
        const left = frac > 0.02 ? (el / frac) * (1 - frac) : 0;
        ui.line.textContent = head + (left > 20 ? ` · faltam ~${fmtDur(left)}` : '');
      }
      if (cancelled() || !enc.mp3) break;
      enc.parts.push(enc.mp3.flush());
      const tag = id3({ title: ch.title, album, artist: author, track: `${ch.n}/${total}`, cover });
      const name = `${String(ch.n).padStart(digits, '0')} - ${safeName(ch.title) || 'Capítulo'}.mp3`;
      const out = concat([tag, ...enc.parts.map((p) => new Uint8Array(p.buffer, p.byteOffset, p.byteLength))]);
      await window.shelf.file.writeBinary(dir + sep + name, out);
      files.push(name);
      doneChars += ch.est;
    }
    if (files.length) {
      const m3u = '#EXTM3U\n' + files.join('\n') + '\n';
      await window.shelf.file.writeBinary(dir + sep + `${safeName(album)}.m3u`, new TextEncoder().encode(m3u));
    }
    finish(ui, cancelled() ? `Cancelado: ${files.length} ${files.length === 1 ? 'capítulo salvo' : 'capítulos salvos'}.` : `Pronto: ${files.length} ${files.length === 1 ? 'capítulo' : 'capítulos'} em MP3.`, dir, files);
  } catch (e) {
    console.error(e);
    finish(ui, 'Não consegui gerar o áudio: ' + (e.message || e), files.length ? dir : null, files, true);
  } finally {
    job = null;
  }
}

function finish(ui, msg, dir, files, err) {
  ui.bar.style.width = '100%';
  ui.panel.classList.add(err ? 'err' : 'done');
  ui.line.replaceChildren(msg);
  if (dir && files.length) {
    const sep = dir.includes('\\') ? '\\' : '/';
    ui.line.append(h('button.ab-link', { onclick: () => window.shelf.file.showInFolder(dir + sep + files[0]) }, 'Abrir pasta'));
  }
  ui.cancel.title = 'Fechar';
  ui.cancel.onclick = () => ui.panel.remove();
}

/** Groups sentences into passages of up to ~450 characters (one synthesis call each). */
export function chunk(text) {
  const out = [];
  for (const para of text.split(/\n{2,}/)) {
    let cur = '';
    for (const s of sentencesOf(para.replace(/\s+/g, ' ').trim())) {
      if (cur && cur.length + s.text.length > 450) { out.push(cur); cur = ''; }
      cur += (cur ? ' ' : '') + s.text;
    }
    if (cur) out.push(cur);
  }
  return out;
}

function toInt16(f32) {
  const out = new Int16Array(f32.length);
  for (let i = 0; i < f32.length; i++) {
    const v = Math.max(-1, Math.min(1, f32[i]));
    out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  return out;
}
const silence = (sr, sec) => new Int16Array(Math.round(sr * sec));

function concat(parts) {
  const n = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

async function coverBytes(item) {
  const p = item.customCover || item.cover;
  if (!p) return null;
  try {
    const b = await window.shelf.file.read(p);
    return b?.length ? new Uint8Array(b) : null;
  } catch { return null; }
}

// ---------- ID3v2.3 ----------
function frame(id, body) {
  const out = new Uint8Array(10 + body.length);
  out.set([...id].map((c) => c.charCodeAt(0)), 0);
  new DataView(out.buffer).setUint32(4, body.length);
  out.set(body, 10);
  return out;
}
function textFrame(id, s) {
  if (!s) return new Uint8Array(0);
  const u = new Uint8Array(3 + s.length * 2);
  u.set([1, 0xff, 0xfe]);
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); u[3 + i * 2] = c & 255; u[4 + i * 2] = c >> 8; }
  return frame(id, u);
}
export function id3({ title, album, artist, track, cover }) {
  const frames = [textFrame('TIT2', title), textFrame('TALB', album), textFrame('TPE1', artist), textFrame('TRCK', track), textFrame('TCON', 'Audiobook')];
  if (cover) {
    const png = cover[0] === 0x89 && cover[1] === 0x50;
    const mime = new TextEncoder().encode(png ? 'image/png' : 'image/jpeg');
    frames.push(frame('APIC', concat([new Uint8Array([0]), mime, new Uint8Array([0, 3, 0]), cover])));
  }
  const body = concat(frames);
  const size = body.length;
  const head = new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, (size >> 21) & 127, (size >> 14) & 127, (size >> 7) & 127, size & 127]);
  return concat([head, body]);
}
