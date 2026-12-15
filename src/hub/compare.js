// Compare two documents (two versions of a contract, a text and its revision):
// sentence by sentence side by side, changed words marked.
import { diffArrays, diffWordsWithSpace } from 'diff';
import { h, icon, modal, toast, pathUtil, esc } from '../ui/ui.js';
import { state } from '../lib/state.js';
import { actions } from '../lib/actions.js';
import { displayTitle, TYPE_COLOR, TYPE_LABEL } from './books.js';
import { sentencesOf } from '../reader/tts.js';

const COMPARABLE = ['pdf', 'word', 'md', 'txt', 'inks', 'epub'];
export const canCompare = (it) => COMPARABLE.includes(it?.type);

const words = (s) => new Set(s.toLowerCase().split(/[^\p{L}\d]+/u).filter((w) => w.length > 2));
function likeness(a, b) {
  const A = words(a);
  const B = words(b);
  if (!A.size || !B.size) return a.trim() === b.trim() ? 1 : 0;
  let n = 0;
  for (const w of A) if (B.has(w)) n++;
  return n / Math.max(A.size, B.size);
}

/** Asks which file to compare with: similar names first, or any file on disk. */
export async function pickCompare(it) {
  const others = state.items
    .filter((x) => x.id !== it.id && canCompare(x) && !x.hidden)
    .map((x) => ({ x, s: likeness(displayTitle(it) + ' ' + it.name, displayTitle(x) + ' ' + x.name) + (x.type === it.type ? 0.15 : 0) + (pathUtil.dirname(x.path) === pathUtil.dirname(it.path) ? 0.1 : 0) }))
    .sort((a, b) => b.s - a.s || (b.x.mtime || 0) - (a.x.mtime || 0))
    .slice(0, 8)
    .map((o) => o.x);
  let pick = null;
  const list = h(
    'div.cmp-pick',
    {},
    others.map((x) =>
      h(
        'button.cmp-opt',
        { onclick: () => ((pick = x.path), list.closest('.modal')?.closeModal('ok')) },
        h('span.dot', { style: { background: TYPE_COLOR[x.type] } }),
        h('span.cmp-opt-t', {}, h('b', {}, displayTitle(x)), h('small', {}, `${TYPE_LABEL[x.type]} · ${x.name}${x.ext}`)),
        icon('ChevronRight'),
      ),
    ),
    h('button.cmp-opt.file', { onclick: async () => { const f = await window.shelf.dialog.open('docs', false); if (f?.[0]) { pick = f[0]; list.closest('.modal')?.closeModal('ok'); } } }, icon('FolderOpen'), h('span.cmp-opt-t', {}, h('b', {}, 'Escolher outro arquivo…'), h('small', {}, 'PDF, Word, Markdown, texto, InkShelf ou EPUB'))),
  );
  const r = await modal({ title: `Comparar “${displayTitle(it)}” com…`, icon: 'GitCompare', body: h('div', {}, h('p.cmp-lead', {}, 'Escolha a outra versão. A primeira fica à esquerda (antes) e a outra à direita (depois).'), list) });
  if (r !== 'ok' || !pick) return;
  actions.openCompare(it.path, pick);
}

/** A file as a list of sentences, each with where it is (page or section). */
async function unitsOf(path) {
  const out = [];
  const add = (text, loc) => {
    for (const s of sentencesOf(text.replace(/-\n(?=\p{Ll})/gu, '').replace(/\s*\n\s*/g, ' '))) {
      const t = s.text.trim();
      if (t) out.push({ text: t, loc });
    }
  };
  if (pathUtil.ext(path) === '.pdf') {
    const { openPdf } = await import('../lib/pdf.js');
    const pdf = await openPdf(path);
    try {
      for (let n = 1; n <= pdf.numPages; n++) {
        const tc = await (await pdf.getPage(n)).getTextContent();
        add(tc.items.map((i) => (i.str ?? '') + (i.hasEOL ? '\n' : '')).join(''), `p. ${n}`);
      }
    } finally {
      pdf.destroy?.();
    }
  } else {
    for (const s of await window.shelf.compare.text(path)) add(s.text, s.label && s.label !== 'Documento' ? s.label : '');
  }
  return out;
}

// invisible characters (soft hyphens, zero-width spaces) and spacing don't count as changes
const key = (s) => s.normalize('NFKC').replace(/\p{Cf}/gu, '').replace(/[“”«»]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();

export class CompareView {
  constructor(root, { a, b }) {
    this.root = root;
    this.a = a;
    this.b = b;
    this.onlyChanges = true;
    this.at = -1;
  }

  get title() {
    return `${pathUtil.stem(this.a)} × ${pathUtil.stem(this.b)}`;
  }

  async load() {
    this.root.classList.add('compare');
    this.root.replaceChildren(h('div.cmp-loading', {}, h('div.spinner'), 'Lendo os dois arquivos…'));
    try {
      [this.A, this.B] = await Promise.all([unitsOf(this.a), unitsOf(this.b)]);
    } catch (e) {
      this.root.replaceChildren(h('div.cmp-loading', {}, icon('FileWarning'), 'Não consegui ler um dos arquivos: ' + (e?.message || e)));
      return;
    }
    if (!this.A.length || !this.B.length) {
      this.root.replaceChildren(h('div.cmp-loading', {}, icon('FileWarning'), `“${pathUtil.basename(!this.A.length ? this.a : this.b)}” não tem texto para comparar${pathUtil.ext(!this.A.length ? this.a : this.b) === '.pdf' ? ' (se for escaneado, use Reconhecer texto antes)' : ''}.`));
      return;
    }
    await new Promise((r) => setTimeout(r, 20));
    this.blocks = this.diff();
    this.render();
  }

  /** Blocks: { same: [[a, b]…] } or { pairs: [{ a, b }] } where a or b may be missing. */
  diff() {
    const parts = diffArrays(this.A.map((u) => key(u.text)), this.B.map((u) => key(u.text)));
    const blocks = [];
    let ia = 0;
    let ib = 0;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (!p.added && !p.removed) {
        blocks.push({ same: p.value.map((_, k) => [this.A[ia + k], this.B[ib + k]]) });
        ia += p.count;
        ib += p.count;
        continue;
      }
      // a removal followed by an addition is a change: pair the sentences that look alike
      let rem = [];
      let add = [];
      if (p.removed) {
        rem = this.A.slice(ia, ia + p.count);
        ia += p.count;
        if (parts[i + 1]?.added) {
          add = this.B.slice(ib, ib + parts[i + 1].count);
          ib += parts[i + 1].count;
          i++;
        }
      } else {
        add = this.B.slice(ib, ib + p.count);
        ib += p.count;
      }
      const pairs = [];
      let j = 0;
      for (const r of rem) {
        let hit = -1;
        for (let k = j; k < Math.min(add.length, j + 4); k++) if (likeness(r.text, add[k].text) >= 0.45) { hit = k; break; }
        if (hit < 0) {
          pairs.push({ a: r });
          continue;
        }
        while (j < hit) pairs.push({ b: add[j++] });
        pairs.push({ a: r, b: add[j++] });
      }
      while (j < add.length) pairs.push({ b: add[j++] });
      blocks.push({ pairs });
    }
    return blocks;
  }

  render() {
    const changes = this.blocks.flatMap((b) => b.pairs || []).filter((p) => !(p.a && p.b && key(p.a.text) === key(p.b.text)));
    const edited = changes.filter((p) => p.a && p.b).length;
    const removed = changes.filter((p) => p.a && !p.b).length;
    const added = changes.filter((p) => !p.a && p.b).length;
    const name = (p) => h('span.cmp-name', { title: p }, icon('FileText'), pathUtil.basename(p));
    this.counter = h('span.cmp-count');
    const head = h(
      'div.cmp-head',
      {},
      h('div.cmp-files', {}, h('span.cmp-side.a', {}, 'Antes'), name(this.a), h('button.icon-btn.sm', { title: 'Trocar os lados', onclick: () => this.swap() }, icon('ArrowLeftRight')), h('span.cmp-side.b', {}, 'Depois'), name(this.b)),
      h(
        'div.cmp-sum',
        {},
        changes.length
          ? [h('span.cmp-chip.ed', {}, `${edited} ${edited === 1 ? 'trecho alterado' : 'trechos alterados'}`), h('span.cmp-chip.rm', {}, `${removed} ${removed === 1 ? 'removido' : 'removidos'}`), h('span.cmp-chip.ad', {}, `${added} ${added === 1 ? 'incluído' : 'incluídos'}`)]
          : h('span.cmp-chip.eq', {}, icon('CircleCheck'), 'Os textos são iguais'),
        h('span.grow'),
        h('label.cmp-toggle', {}, h('input', { type: 'checkbox', checked: this.onlyChanges, onchange: (e) => ((this.onlyChanges = e.target.checked), this.render()) }), 'Esconder o que não mudou'),
        changes.length ? [h('button.icon-btn.sm', { title: 'Diferença anterior (P)', onclick: () => this.go(-1) }, icon('ChevronUp')), this.counter, h('button.icon-btn.sm', { title: 'Próxima diferença (N)', onclick: () => this.go(1) }, icon('ChevronDown'))] : null,
      ),
    );
    this.body = h('div.cmp-body');
    for (const b of this.blocks) {
      if (b.same) this.renderSame(b.same);
      else for (const p of b.pairs) this.body.append(this.pairRow(p));
    }
    this.root.replaceChildren(head, this.body);
    this.rows = [...this.body.querySelectorAll('.cmp-row.chg')];
    this.at = -1;
    this.updateCounter();
    this.root.tabIndex = 0;
    this.root.focus({ preventScroll: true });
    this.root.onkeydown = (e) => {
      if (e.target.closest('input')) return;
      if (e.key.toLowerCase() === 'n' || e.key === 'F7') this.go(1);
      else if (e.key.toLowerCase() === 'p') this.go(-1);
    };
  }

  renderSame(list) {
    const row = ([a, b]) => h('div.cmp-row.same', {}, h('div.cmp-cell', {}, this.loc(a), a.text), h('div.cmp-cell', {}, this.loc(b), b.text));
    if (!this.onlyChanges || list.length <= 3) return list.forEach((x) => this.body.append(row(x)));
    // keep one sentence of context on each side
    const first = list[0];
    const last = list[list.length - 1];
    const hidden = list.slice(1, -1);
    const fold = h('button.cmp-fold', {}, icon('ChevronsUpDown'), `${hidden.length} ${hidden.length === 1 ? 'trecho igual' : 'trechos iguais'}`);
    fold.onclick = () => fold.replaceWith(...hidden.map(row));
    this.body.append(row(first), fold, row(last));
  }

  pairRow(p) {
    if (p.a && p.b && key(p.a.text) === key(p.b.text)) return h('div.cmp-row.same', {}, h('div.cmp-cell', {}, this.loc(p.a), p.a.text), h('div.cmp-cell', {}, this.loc(p.b), p.b.text));
    if (p.a && p.b) {
      const parts = diffWordsWithSpace(p.a.text, p.b.text);
      const left = parts.filter((x) => !x.added).map((x) => (x.removed ? `<del>${esc(x.value)}</del>` : esc(x.value))).join('');
      const right = parts.filter((x) => !x.removed).map((x) => (x.added ? `<ins>${esc(x.value)}</ins>` : esc(x.value))).join('');
      return h('div.cmp-row.chg.ed', {}, h('div.cmp-cell', {}, this.loc(p.a), h('span', { html: left })), h('div.cmp-cell', {}, this.loc(p.b), h('span', { html: right })));
    }
    if (p.a) return h('div.cmp-row.chg.rm', {}, h('div.cmp-cell', {}, this.loc(p.a), h('del', {}, p.a.text)), h('div.cmp-cell.gap', {}, 'removido'));
    return h('div.cmp-row.chg.ad', {}, h('div.cmp-cell.gap', {}, 'incluído'), h('div.cmp-cell', {}, this.loc(p.b), h('ins', {}, p.b.text)));
  }

  loc(u) {
    return u?.loc ? h('small.cmp-loc', {}, u.loc) : null;
  }

  go(dir) {
    if (!this.rows.length) return;
    this.at = (this.at + dir + this.rows.length) % this.rows.length;
    this.rows.forEach((r, i) => r.classList.toggle('cur', i === this.at));
    this.rows[this.at].scrollIntoView({ block: 'center', behavior: 'smooth' });
    this.updateCounter();
  }

  updateCounter() {
    if (this.counter) this.counter.textContent = this.rows.length ? `${this.at < 0 ? '–' : this.at + 1} de ${this.rows.length}` : '';
  }

  swap() {
    [this.a, this.b] = [this.b, this.a];
    [this.A, this.B] = [this.B, this.A];
    this.blocks = this.diff();
    this.render();
    toast('Lados trocados', 'info', 1500);
  }

  onActivate() {
    setTimeout(() => this.root.focus({ preventScroll: true }), 30);
  }

  destroy() {}
}
