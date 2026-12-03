import { h, icon, popover, closeMenu, modal, toast, fileUrl, debounce } from '../ui/ui.js';

export const EMBEDDED = [
  { family: 'Literata', cat: 'Leitura' },
  { family: 'Lora', cat: 'Leitura' },
  { family: 'Merriweather', cat: 'Leitura' },
  { family: 'EB Garamond', cat: 'Clássica' },
  { family: 'Crimson Pro', cat: 'Clássica' },
  { family: 'Playfair Display', cat: 'Títulos' },
  { family: 'Nunito', cat: 'Sem serifa' },
  { family: 'Inter', cat: 'Sem serifa' },
  { family: 'Fredoka', cat: 'Arredondada' },
  { family: 'Space Mono', cat: 'Mono' },
  { family: 'JetBrains Mono', cat: 'Mono' },
  { family: 'Courier Prime', cat: 'Máquina de escrever' },
  { family: 'Caveat', cat: 'Manuscrita' },
];

let systemFonts = null;
let gInstalled = [];
const loadedLinks = new Set();

export async function loadSystemFonts() {
  if (systemFonts) return systemFonts;
  let list = [];
  try {
    if (window.queryLocalFonts) {
      const fonts = await window.queryLocalFonts();
      list = [...new Set(fonts.map((f) => f.family))];
    }
  } catch { /* fall back */ }
  if (!list.length) {
    try {
      list = await window.shelf.fonts.system();
    } catch {
      list = [];
    }
  }
  const embedded = new Set(EMBEDDED.map((e) => e.family));
  systemFonts = list.filter((f) => f && !embedded.has(f) && !f.startsWith('@')).sort((a, b) => a.localeCompare(b));
  return systemFonts;
}

function injectCss(cssPath) {
  if (loadedLinks.has(cssPath)) return;
  loadedLinks.add(cssPath);
  document.head.append(h('link', { rel: 'stylesheet', href: fileUrl(cssPath) }));
}

export async function loadGoogleInstalled() {
  try {
    gInstalled = await window.shelf.fonts.gInstalled();
    gInstalled.forEach((f) => injectCss(f.css));
  } catch {
    gInstalled = [];
  }
  return gInstalled;
}
export const googleInstalled = () => gInstalled;

export const cssFamily = (f) => (/[\s\d]/.test(f) ? `"${f}"` : f);

/** Font picker popover: embedded, Google Fonts (downloaded) and system fonts. */
export async function fontPicker(anchor, current, onPick) {
  const input = h('input.input.fp-search', { placeholder: 'Buscar fonte…' });
  const list = h('div.fp-list');
  const box = h('div.font-picker', {}, input, list);
  popover(anchor, box, { className: 'fp-menu' });
  setTimeout(() => input.focus(), 20);
  const sys = await loadSystemFonts();
  const row = (family, sub) =>
    h(
      'button.fp-item',
      {
        class: family === current ? 'on' : '',
        onclick: () => {
          closeMenu();
          onPick(family);
        },
      },
      h('span', { style: { fontFamily: `${cssFamily(family)}, var(--font-body)` } }, family),
      sub ? h('small', {}, sub) : null,
    );
  const render = () => {
    const q = input.value.trim().toLowerCase();
    const m = (f) => !q || f.toLowerCase().includes(q);
    const emb = EMBEDDED.filter((e) => m(e.family));
    const goo = gInstalled.filter((g) => m(g.family));
    const sy = sys.filter(m).slice(0, 400);
    list.replaceChildren(
      emb.length ? h('div.menu-label', {}, 'InkShelf (offline)') : null,
      ...emb.map((e) => row(e.family, e.cat)),
      h('div.menu-label', {}, 'Google Fonts'),
      ...goo.map((g) => row(g.family, 'baixada')),
      h(
        'button.fp-item.fp-more',
        {
          onclick: () => {
            closeMenu();
            googleFontsModal(q).then((fam) => fam && onPick(fam));
          },
        },
        icon('Download'),
        h('span', {}, q ? `Buscar “${input.value.trim()}” no Google Fonts…` : 'Baixar mais fontes do Google Fonts…'),
      ),
      sy.length ? h('div.menu-label', {}, 'Fontes do sistema') : null,
      ...sy.map((f) => row(f)),
    );
  };
  input.addEventListener('input', debounce(render, 80));
  render();
}

/** Browse and download Google Fonts. Resolves with the installed family (or null). */
export async function googleFontsModal(initial = '') {
  const input = h('input.input', { placeholder: 'Nome da fonte (ex.: Roboto Slab, Lato, Pacifico)…', value: initial });
  const cats = [
    ['', 'Todas'],
    ['Serif', 'Serifadas'],
    ['Sans Serif', 'Sem serifa'],
    ['Display', 'Decorativas'],
    ['Handwriting', 'Manuscritas'],
    ['Monospace', 'Mono'],
  ];
  let cat = '';
  const seg = h(
    'div.seg',
    {},
    cats.map(([id, label]) =>
      h('button', {
        class: id === cat ? 'on' : '',
        onclick: (e) => {
          cat = id;
          seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.currentTarget));
          render();
        },
      }, label),
    ),
  );
  const list = h('div.gf-list', {}, h('div.empty', {}, h('div.spinner', { style: { margin: '0 auto 10px' } }), 'Carregando catálogo do Google Fonts…'));
  let picked = null;
  let catalog = [];
  const body = h('div.gf', {}, input, seg, list);
  const p = modal({ title: 'Google Fonts', icon: 'Type', body, wide: true, actions: [{ label: 'Fechar', value: null }] });
  try {
    catalog = await window.shelf.fonts.gCatalog();
  } catch (e) {
    list.replaceChildren(h('div.empty', {}, icon('WifiOff'), h('p', {}, 'Não foi possível acessar o Google Fonts. Verifique sua conexão.'), h('small', {}, String(e?.message || ''))));
  }
  const installedSet = () => new Set(gInstalled.map((g) => g.family));
  const previewed = new Set();
  const render = () => {
    if (!catalog.length) return;
    const q = input.value.trim().toLowerCase();
    const inst = installedSet();
    const items = catalog.filter((f) => (!cat || f.category === cat) && (!q || f.family.toLowerCase().includes(q))).slice(0, 60);
    list.replaceChildren(
      ...items.map((f) => {
        if (!previewed.has(f.family)) {
          previewed.add(f.family);
          document.head.append(h('link', { rel: 'stylesheet', href: `https://fonts.googleapis.com/css2?family=${encodeURIComponent(f.family).replace(/%20/g, '+')}&text=${encodeURIComponent(f.family + 'AaBbÇçãé')}&display=swap` }));
        }
        const btn = h('button.btn.sm', { class: inst.has(f.family) ? 'ghost' : 'purple' }, inst.has(f.family) ? icon('Check') : icon('Download'), inst.has(f.family) ? 'Usar' : 'Baixar');
        btn.onclick = async () => {
          if (!inst.has(f.family)) {
            btn.disabled = true;
            btn.replaceChildren(h('div.spinner', { style: { width: '16px', height: '16px', borderWidth: '2px' } }), 'Baixando');
            try {
              const r = await window.shelf.fonts.gInstall(f.family, f.variants);
              gInstalled.push(r);
              injectCss(r.css);
              toast(`${f.family} disponível offline`);
            } catch (e) {
              toast('Falha ao baixar: ' + (e?.message || e), 'err');
              btn.disabled = false;
              return;
            }
          }
          picked = f.family;
          body.closest('.modal')?.closeModal?.(null);
        };
        return h('div.gf-row', {}, h('span.gf-name', { style: { fontFamily: `"${f.family}", var(--font-body)` } }, f.family), h('small', {}, f.category), btn);
      }),
    );
  };
  let resolveOuter;
  const outer = new Promise((r) => (resolveOuter = r));
  input.addEventListener('input', debounce(render, 150));
  render();
  p.then(() => resolveOuter(picked));
  return outer;
}
