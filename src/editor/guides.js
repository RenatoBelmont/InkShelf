/**
 * Alignment guides for images, as in Canva: while one moves or is resized it
 * snaps to the page (margins, centre, edges), to the edges and centres of the
 * other images, and to equal distances between them.
 * All boxes are { x, y, w, h } from the text's top-left corner; `full` is the
 * height with the caption.
 */
const TOL = 6; // px: how close something must be to snap
const near = (a, b) => Math.abs(a - b) <= 1;
const AX = { x: { p: 'x', s: 'w', q: 'y', t: 'h' }, y: { p: 'y', s: 'h', q: 'x', t: 'w' } };
/** Size along an axis when measuring distances: the caption counts as part of the image. */
const span = (o, k) => (k === 'y' ? o.full ?? o.h : o.w);

const pageFor = (pages, box) => pages.find((p) => box.y + box.h / 2 <= p.y + p.h) || pages[pages.length - 1];

/** Lines to align with along an axis: [{ at, from, to }] (from/to: extent across it). */
function targets(k, pages, others, box) {
  const { p, s, q, t } = AX[k];
  const out = [];
  const pg = pageFor(pages, box);
  if (pg && (k === 'x' || pg.sheet)) {
    const [a, b] = k === 'x' ? [pg.pad.l, pg.pad.r] : [pg.pad.t, pg.pad.b];
    const start = pg[p] + a;
    const end = pg[p] + pg[s] - b;
    for (const at of [start, (start + end) / 2, end, pg[p], pg[p] + pg[s]]) out.push({ at, from: pg[q], to: pg[q] + pg[t] });
  }
  for (const o of others) for (const f of [0, 0.5, 1]) out.push({ at: o[p] + o[s] * f, from: o[q], to: o[q] + o[t] });
  return out;
}

/** The images in the same row (or column) as the box, before and after it. */
function neighbours(k, box, others) {
  const { p, q, t } = AX[k];
  const row = others.filter((o) => o[q] < box[q] + box[t] && o[q] + o[t] > box[q]);
  const mid = box[p] + span(box, k) / 2;
  const c = (o) => o[p] + span(o, k) / 2;
  return {
    before: row.filter((o) => c(o) < mid).sort((a, b) => c(b) - c(a)),
    after: row.filter((o) => c(o) >= mid).sort((a, b) => c(a) - c(b)),
  };
}

/** Positions that make the distances equal. */
function evenSpots(k, box, others) {
  const { p } = AX[k];
  const { before: [b1, b2], after: [a1, a2] } = neighbours(k, box, others);
  const end = (o) => o[p] + span(o, k);
  const w = span(box, k);
  const out = [];
  if (b1 && a1 && a1[p] - end(b1) > w) out.push((end(b1) + a1[p] - w) / 2);
  if (b1 && b2 && b1[p] >= end(b2)) out.push(end(b1) + b1[p] - end(b2));
  if (a1 && a2 && a2[p] >= end(a1)) out.push(a1[p] - (a2[p] - end(a1)) - w);
  return out;
}

function lines(k, box, tg) {
  const { p, s, q, t } = AX[k];
  const out = [];
  for (const f of [0, 0.5, 1]) {
    const hits = tg.filter((l) => near(l.at, box[p] + box[s] * f));
    if (hits.length) out.push({ axis: k, at: hits[0].at, from: Math.min(box[q], ...hits.map((l) => l.from)), to: Math.max(box[q] + box[t], ...hits.map((l) => l.to)) });
  }
  return out;
}

function gaps(k, box, others) {
  const { p, q, t } = AX[k];
  const { before, after } = neighbours(k, box, others);
  const end = (o) => o[p] + span(o, k);
  const row = [...before.slice(0, 2).reverse(), box, ...after.slice(0, 2)];
  const all = row.slice(1).map((o, i) => {
    const a = row[i];
    return { axis: k, from: end(a), to: o[p], size: o[p] - end(a), at: (Math.max(a[q], o[q]) + Math.min(a[q] + a[t], o[q] + o[t])) / 2, mine: a === box || o === box };
  }).filter((g) => g.size > 0);
  return all.filter((g) => all.some((o) => o !== g && Math.abs(o.size - g.size) <= 1.5 && (o.mine || g.mine)));
}

export function snapMove({ box, pages, others }) {
  const out = { ...box };
  for (const k of ['x', 'y']) {
    const { p, s } = AX[k];
    let best = TOL + 0.01;
    let d = 0;
    const look = (delta) => Math.abs(delta) < best && ((best = Math.abs(delta)), (d = delta));
    for (const l of targets(k, pages, others, box)) for (const f of [0.5, 0, 1]) look(l.at - (box[p] + box[s] * f));
    for (const spot of evenSpots(k, box, others)) look(spot - box[p]);
    out[p] = Math.round(box[p] + d);
  }
  return { x: out.x, y: out.y, lines: ['x', 'y'].flatMap((k) => lines(k, out, targets(k, pages, others, out))), gaps: ['x', 'y'].flatMap((k) => gaps(k, out, others)) };
}

/** Resizing from the bottom-right corner; ratio is height / width. */
export function snapSize({ me, pages, others, w, ratio, free }) {
  let best = TOL + 0.01;
  let nw = w;
  const look = (v) => Math.abs(v - w) < best && ((best = Math.abs(v - w)), (nw = v));
  for (const o of others) (look(o.w), look(o.h / ratio));
  const box = (v) => ({ ...me, w: v, h: v * ratio });
  if (free) {
    for (const l of targets('x', pages, others, box(w))) look(l.at - me.x);
    for (const l of targets('y', pages, others, box(w))) look((l.at - me.y) / ratio);
  }
  nw = Math.round(nw);
  const b = box(nw);
  const marks = { lines: [], gaps: [], same: others.filter((o) => near(o.w, b.w) && near(o.h, b.h)) };
  if (free) marks.lines = ['x', 'y'].flatMap((k) => lines(k, b, targets(k, pages, others, b)).filter((l) => near(l.at, b[AX[k].p] + b[AX[k].s])));
  return { w: nw, marks };
}

/** Draws the guides over the page without touching the document. */
export class GuideLayer {
  constructor(root) {
    this.root = root;
    this.el = document.createElement('div');
    this.el.className = 'guides';
    document.body.append(this.el);
  }
  draw(marks, size, img) {
    const o = this.root.getBoundingClientRect();
    const view = (this.root.closest('.ed-scroll') || this.root).getBoundingClientRect();
    this.el.style.clipPath = `inset(${view.top}px ${innerWidth - view.right}px ${innerHeight - view.bottom}px ${view.left}px)`;
    const kids = [];
    const bar = (cls, l, t, w, h) => {
      const i = document.createElement('i');
      i.className = cls;
      Object.assign(i.style, { left: l + 'px', top: t + 'px', width: w + 'px', height: h + 'px' });
      kids.push(i);
    };
    const tag = (cls, l, t, text) => {
      const b = document.createElement('b');
      b.className = cls;
      b.textContent = text;
      Object.assign(b.style, { left: l + 'px', top: t + 'px' });
      kids.push(b);
    };
    for (const l of marks?.lines || []) {
      if (l.axis === 'x') bar('gd-line', o.left + l.at - 0.5, o.top + l.from, 1, l.to - l.from);
      else bar('gd-line', o.left + l.from, o.top + l.at - 0.5, l.to - l.from, 1);
    }
    for (const g of marks?.gaps || []) {
      const n = Math.round(g.size);
      if (g.axis === 'x') (bar('gd-gap x', o.left + g.from, o.top + g.at, g.size, 1), tag('gd-tag', o.left + (g.from + g.to) / 2, o.top + g.at - 14, n));
      else (bar('gd-gap y', o.left + g.at, o.top + g.from, 1, g.size), tag('gd-tag', o.left + g.at + 20, o.top + (g.from + g.to) / 2, n));
    }
    for (const s of marks?.same || []) tag('gd-tag', o.left + s.x + s.w / 2, o.top + s.y + s.h / 2, 'Mesmo tamanho');
    if (size) {
      const r = img.getBoundingClientRect();
      tag('gd-size', r.left + r.width / 2, r.bottom - 16, size);
    }
    this.el.replaceChildren(...kids);
  }
  remove() {
    this.el.remove();
  }
}
