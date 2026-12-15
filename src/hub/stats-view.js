import { h, icon, modal, toast } from '../ui/ui.js';
import { state } from '../lib/state.js';
import { actions } from '../lib/actions.js';
import { chartSvg, chartDefaults } from '../editor/chart-kit.js';
import { displayTitle } from './books.js';
import { dayKey } from '../reader/tracker.js';

/**
 * Reading dashboard: today, streak, pages per day, habits over the weeks,
 * goals and time per book — drawn with the chart kit's "Suave" style.
 */
const PERIODS = [
  [7, '7 dias'],
  [30, '30 dias'],
  [365, '12 meses'],
];
const WD = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const addDays = (d, n) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)}h${String(Math.round(m % 60)).padStart(2, '0')}` : `${Math.round(m)} min`);

let chartSeq = 0;
function chart(g, w, hh) {
  const svg = chartSvg({ ...chartDefaults(), legend: true, values: false, highlight: 'max', icon: 'auto', anim: true, style: 'soft', ...g, w, h: hh });
  // several charts share one page: their gradient/filter ids must not collide
  const p = `sv${++chartSeq}-`;
  const html = svg.replace(/\bid="([^"]+)"/g, `id="${p}$1"`).replace(/url\(#([^)]+)\)/g, `url(#${p}$1)`).replace(/href="#([^"]+)"/g, `href="#${p}$1"`);
  return h('div.sv-chart', { html });
}

export async function renderStats(el, hub) {
  const data = await window.shelf.stats.get();
  const period = hub.statsPeriod || 30;
  const days = data.days || {};
  const goal = data.goal || { pages: 20, minutes: 30, books: 12 };
  const today = new Date();
  const tk = dayKey(today);
  const T = days[tk] || { min: 0, pages: 0, items: {} };

  // streak: consecutive days with reading, ending today (or yesterday if today is still empty)
  let streak = 0;
  for (let d = T.min >= 1 || T.pages ? today : addDays(today, -1); ; d = addDays(d, -1)) {
    const x = days[dayKey(d)];
    if (x && (x.min >= 1 || x.pages)) streak++;
    else break;
  }
  let best = 0;
  let run = 0;
  const keys = Object.keys(days).sort();
  if (keys.length) {
    for (let d = new Date(keys[0] + 'T12:00'); d <= today; d = addDays(d, 1)) {
      const x = days[dayKey(d)];
      run = x && (x.min >= 1 || x.pages) ? run + 1 : 0;
      best = Math.max(best, run);
    }
  }

  // the period's days
  const span = [];
  for (let i = period - 1; i >= 0; i--) span.push(addDays(today, -i));
  const inSpan = span.map((d) => days[dayKey(d)] || { min: 0, pages: 0, items: {} });
  const pagesP = inSpan.reduce((a, x) => a + x.pages, 0);
  const minP = inSpan.reduce((a, x) => a + x.min, 0);
  const year = today.getFullYear();
  const finished = Object.entries(data.finished || {}).filter(([, f]) => f.date?.startsWith(String(year)));
  // books finished before the log existed still count in the shelf
  const doneShelf = state.items.filter((i) => (i.type === 'pdf' || i.type === 'epub') && i.progress >= 0.995).length;

  const W = Math.max(640, el.clientWidth || hub.main.clientWidth - 40);
  const half = Math.floor((W - 18) / 2);

  const head = h(
    'div.sv-head',
    {},
    h('div', {}, h('h2', {}, 'Painel de leitura'), h('p', {}, 'Tempo e páginas contam sozinhos enquanto você lê no InkShelf.')),
    h('div.seg', {}, PERIODS.map(([n, l]) => h('button', { class: n === period ? 'on' : '', onclick: () => ((hub.statsPeriod = n), renderStats(el, hub)) }, l))),
    h('button.btn.ghost', { onclick: () => goalDialog(goal).then((g) => g && renderStats(el, hub)) }, icon('Target'), 'Metas'),
  );

  if (!keys.length && !finished.length) {
    el.replaceChildren(
      head,
      h(
        'div.sv-empty',
        {},
        icon('ChartNoAxesColumnIncreasing'),
        h('b', {}, 'Ainda não há leituras registradas'),
        h('p', {}, 'Abra um PDF ou EPUB e leia: o tempo, as páginas e a sua sequência de dias aparecem aqui.'),
        h('button.btn.coral', { onclick: () => hub.setFilter('reading') }, icon('BookOpen'), 'Continuar lendo'),
      ),
    );
    return;
  }

  // 1. numbers
  const tiles = chart(
    {
      type: 'stats',
      title: '',
      labels: ['Minutos hoje', 'Dias seguidos', `Páginas (${PERIODS.find((p) => p[0] === period)[1]})`, `Concluídos em ${year}`],
      series: [{ name: 'Total', values: [Math.round(T.min), streak, pagesP, finished.length] }],
    },
    W,
    150,
  );

  // 2. pages per day (weeks or months for a long period)
  let labels;
  let pagesSeries;
  let minSeries;
  if (period <= 30) {
    labels = span.map((d) => (period <= 7 ? WD[d.getDay()] : String(d.getDate())));
    pagesSeries = inSpan.map((x) => x.pages);
    minSeries = inSpan.map((x) => Math.round(x.min));
  } else {
    const months = [];
    for (let i = 11; i >= 0; i--) months.push(new Date(today.getFullYear(), today.getMonth() - i, 1));
    labels = months.map((m) => m.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', ''));
    const sum = (m, f) => Object.entries(days).filter(([k]) => k.startsWith(`${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`)).reduce((a, [, x]) => a + f(x), 0);
    pagesSeries = months.map((m) => sum(m, (x) => x.pages));
    minSeries = months.map((m) => Math.round(sum(m, (x) => x.min)));
  }
  const pagesChart = chart({ type: 'column', title: period <= 30 ? 'Páginas por dia' : 'Páginas por mês', labels, series: [{ name: 'Páginas', values: pagesSeries }], legend: false }, half, 300);
  const timeChart = chart({ type: 'area', title: period <= 30 ? 'Minutos por dia' : 'Horas por mês', labels, series: [{ name: period <= 30 ? 'Minutos' : 'Horas', values: period <= 30 ? minSeries : minSeries.map((m) => Math.round((m / 60) * 10) / 10) }], legend: false, highlight: 'none' }, half, 300);

  // 3. habits: the last 12 weeks, one column per week, one row per weekday
  const weeks = 12;
  const start = addDays(today, -today.getDay() - (weeks - 1) * 7);
  const heat = chart(
    {
      type: 'heatmap',
      title: 'Hábitos (minutos por dia)',
      labels: WD,
      series: Array.from({ length: weeks }, (_, w) => {
        const wkStart = addDays(start, w * 7);
        // label a column only where a month starts, so the names never crowd
        const first = w === 0 || wkStart.getMonth() !== addDays(wkStart, -7).getMonth();
        return { name: first ? wkStart.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '') : ' ', values: WD.map((_, d) => Math.round(days[dayKey(addDays(wkStart, d))]?.min || 0)) };
      }),
    },
    half,
    300,
  );

  // 4. goals
  const avgPages = pagesP / period;
  const goals = chart(
    {
      type: 'goals',
      title: 'Metas',
      labels: [`Páginas hoje (${T.pages}/${goal.pages})`, `Minutos hoje (${Math.round(T.min)}/${goal.minutes})`, `Livros em ${year} (${finished.length}/${goal.books})`],
      series: [{ name: '%', values: [Math.min(100, Math.round((T.pages / goal.pages) * 100)), Math.min(100, Math.round((T.min / goal.minutes) * 100)), Math.min(100, Math.round((finished.length / goal.books) * 100))] }],
    },
    half,
    300,
  );

  // 5. time per book
  const per = new Map();
  for (const x of inSpan) for (const [id, it] of Object.entries(x.items || {})) {
    const cur = per.get(id) || { min: 0, pages: 0, title: it.title };
    cur.min += it.min;
    cur.pages += it.pages;
    per.set(id, cur);
  }
  const byBook = [...per.entries()].map(([id, v]) => {
    const item = state.items.find((i) => i.id === id);
    return { id, item, title: item ? displayTitle(item) : v.title || 'Livro', ...v };
  });
  byBook.sort((a, b) => b.min - a.min);
  const top = byBook.slice(0, 5);
  const rest = byBook.slice(5).reduce((a, b) => a + b.min, 0);
  const donut = top.length
    ? chart({ type: 'donut', title: 'Tempo por livro', labels: [...top.map((b) => short(b.title)), ...(rest ? ['Outros'] : [])], series: [{ name: 'Minutos', values: [...top.map((b) => Math.round(b.min)), ...(rest ? [Math.round(rest)] : [])] }] }, half, 300)
    : h('div.sv-card.sv-note', {}, h('b', {}, 'Tempo por livro'), h('p', {}, 'Nenhum livro aberto neste período.'));

  // 6. finished this year
  const doneList = h(
    'div.sv-card.sv-done',
    {},
    h('h3', {}, icon('BookCheck'), `Concluídos em ${year}`),
    finished.length
      ? h(
          'div.sv-done-list',
          {},
          finished
            .sort((a, b) => b[1].date.localeCompare(a[1].date))
            .map(([id, f]) => {
              const it = state.items.find((i) => i.id === id);
              return h(
                'button.sv-done-row',
                { onclick: () => it && actions.openItem(it), disabled: !it },
                h('span', {}, it ? displayTitle(it) : f.title),
                h('small', {}, new Date(f.date + 'T12:00').toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })),
              );
            }),
        )
      : h('p.sv-muted', {}, doneShelf ? `Nenhum livro terminado este ano ainda (${doneShelf} da estante já ${doneShelf === 1 ? 'foi lido' : 'foram lidos'} até o fim).` : 'Quando você chegar à última página de um livro, ele aparece aqui.'),
    h('div.sv-facts', {}, fact('Flame', 'Maior sequência', `${best} ${best === 1 ? 'dia' : 'dias'}`), fact('Clock', 'Tempo no período', fmtMin(minP)), fact('BookOpen', 'Média por dia', `${avgPages.toFixed(avgPages < 10 ? 1 : 0).replace('.', ',')} págs.`)),
  );

  el.replaceChildren(head, tiles, h('div.sv-grid', {}, pagesChart, timeChart, heat, goals, donut, doneList));
}

const short = (t) => (t.length > 16 ? t.slice(0, 15).trimEnd() + '…' : t);
const fact = (ic, label, value) => h('div.sv-fact', {}, icon(ic), h('small', {}, label), h('b', {}, value));

async function goalDialog(goal) {
  const num = (v, min, max) => h('input.input', { type: 'number', min, max, value: v });
  const p = num(goal.pages, 1, 1000);
  const m = num(goal.minutes, 1, 1440);
  const b = num(goal.books, 1, 500);
  const r = await modal({
    title: 'Metas de leitura',
    icon: 'Target',
    body: h('div.sv-goals', {}, h('label', {}, 'Páginas por dia', p), h('label', {}, 'Minutos por dia', m), h('label', {}, 'Livros por ano', b)),
    actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar', value: 'ok', primary: true }],
  });
  if (r !== 'ok') return null;
  const g = await window.shelf.stats.goal({ pages: Math.max(1, +p.value || 20), minutes: Math.max(1, +m.value || 30), books: Math.max(1, +b.value || 12) });
  toast('Metas salvas');
  return g;
}
