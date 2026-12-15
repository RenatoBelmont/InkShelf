// Custom shelves (collections): kept in settings.shelves; each item lists its shelves in item.shelves.
import { h, icon, prompt, confirm, toast, showMenu } from '../ui/ui.js';
import { state, setSetting } from '../lib/state.js';

export const SHELF_COLORS = ['#e8505b', '#f2763a', '#f2b33a', '#5fa36a', '#3fa8a0', '#5b8bd9', '#8a7cc4', '#d46a9f', '#8c7d74'];
export const DRAG_TYPE = 'application/x-inkshelf-item';

export const shelves = () => state.settings.shelves || [];
export const shelfById = (id) => shelves().find((s) => s.id === id);
export const inShelf = (it, id) => (it.shelves || []).includes(id);

export async function createShelf(addItem) {
  const name = (await prompt('Nova estante', { label: 'Nome', placeholder: 'Ex.: Clube do livro, Trabalho, Para ler em 2027', ok: 'Criar', icon: 'LibraryBig' }))?.trim();
  if (!name) return null;
  const list = shelves();
  const s = { id: 's' + Date.now().toString(36), name, color: SHELF_COLORS[list.length % SHELF_COLORS.length] };
  setSetting({ shelves: [...list, s] });
  if (addItem) await addToShelf(addItem, s.id);
  return s;
}

export async function addToShelf(it, id, { quiet = false } = {}) {
  const s = shelfById(id);
  if (!s || inShelf(it, id)) return;
  const patch = { shelves: [...(it.shelves || []), id] };
  if (it.source === 'opened') patch.source = 'manual'; // an item on a shelf is kept
  await window.shelf.library.update(it.id, patch);
  if (!quiet) toast(`Na estante “${s.name}”`);
}

export async function removeFromShelf(it, id) {
  await window.shelf.library.update(it.id, { shelves: (it.shelves || []).filter((x) => x !== id) });
}

/** Submenu for an item's context menu. */
export function shelfMenu(it) {
  return [
    ...shelves().map((s) => ({
      label: s.name,
      icon: inShelf(it, s.id) ? 'SquareCheck' : 'Square',
      style: { '--ico': s.color },
      onClick: () => (inShelf(it, s.id) ? removeFromShelf(it, s.id).then(() => toast(`Fora da estante “${s.name}”`)) : addToShelf(it, s.id)),
    })),
    shelves().length ? { sep: true } : null,
    { label: 'Nova estante…', icon: 'Plus', onClick: () => createShelf(it) },
  ];
}

export function shelfOptions(anchor, s, onDeleted) {
  showMenu(anchor, [
    { header: s.name },
    { label: 'Renomear…', icon: 'Pencil', onClick: () => renameShelf(s) },
    { label: 'Cor', icon: 'Palette', submenu: SHELF_COLORS.map((c) => ({ label: c === s.color ? 'Atual' : ' ', icon: 'Circle', style: { '--ico': c }, onClick: () => patchShelf(s.id, { color: c }) })) },
    { label: 'Mover para a esquerda', icon: 'ArrowLeft', disabled: shelves()[0]?.id === s.id, onClick: () => moveShelf(s.id, -1) },
    { label: 'Mover para a direita', icon: 'ArrowRight', disabled: shelves().at(-1)?.id === s.id, onClick: () => moveShelf(s.id, 1) },
    { sep: true },
    { label: 'Excluir estante', icon: 'Trash2', danger: true, onClick: () => deleteShelf(s, onDeleted) },
  ]);
}

function patchShelf(id, patch) {
  setSetting({ shelves: shelves().map((s) => (s.id === id ? { ...s, ...patch } : s)) });
}

function moveShelf(id, d) {
  const list = [...shelves()];
  const i = list.findIndex((s) => s.id === id);
  const j = i + d;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  setSetting({ shelves: list });
}

async function renameShelf(s) {
  const name = (await prompt('Renomear estante', { label: 'Nome', value: s.name, ok: 'Salvar', icon: 'Pencil' }))?.trim();
  if (name) patchShelf(s.id, { name });
}

async function deleteShelf(s, onDeleted) {
  const n = state.items.filter((i) => inShelf(i, s.id)).length;
  const r = await confirm('Excluir estante?', `A estante “${s.name}” deixa de existir${n ? `; os ${n} itens dela continuam na biblioteca` : ''}. Nenhum arquivo é apagado.`, { ok: 'Excluir', danger: true });
  if (r !== 'ok') return;
  setSetting({ shelves: shelves().filter((x) => x.id !== s.id), removedShelves: [...(state.settings.removedShelves || []), s.id] });
  for (const it of state.items.filter((i) => inShelf(i, s.id))) await window.shelf.library.update(it.id, { shelves: it.shelves.filter((x) => x !== s.id) });
  onDeleted?.();
}

/** Makes an element draggable as a library item. */
export function dragItem(el, it) {
  el.draggable = true;
  el.addEventListener('dragstart', (e) => {
    e.dataTransfer.clearData();
    e.dataTransfer.setData(DRAG_TYPE, it.id);
    e.dataTransfer.setData('text/plain', it.title || it.name);
    e.dataTransfer.effectAllowed = 'copy';
    document.body.classList.add('dragging-item');
  });
  el.addEventListener('dragend', () => document.body.classList.remove('dragging-item'));
  el.querySelectorAll('img').forEach((img) => { img.draggable = false; });
}

/** Makes an element accept dropped library items. */
export function dropTarget(el, onDrop) {
  const ok = (e) => [...(e.dataTransfer?.types || [])].includes(DRAG_TYPE);
  el.addEventListener('dragover', (e) => {
    if (!ok(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    el.classList.add('drop-over');
  });
  el.addEventListener('dragleave', () => el.classList.remove('drop-over'));
  el.addEventListener('drop', (e) => {
    el.classList.remove('drop-over');
    if (!ok(e)) return;
    e.preventDefault();
    const it = state.items.find((i) => i.id === e.dataTransfer.getData(DRAG_TYPE));
    if (it) onDrop(it);
  });
}

/** Chips for the shelves, after the filter chips. */
export function shelfChips(hub) {
  const list = shelves();
  const count = (id) => state.items.filter((i) => !i.hidden && inShelf(i, id)).length;
  const chips = list.map((s) => {
    const el = h('button.chip.shelf-chip', {
      class: hub.filter === 'shelf:' + s.id ? 'on' : '',
      style: { '--c': s.color },
      title: 'Estante. Arraste livros e documentos para cá.',
      onclick: () => ((hub.filter = 'shelf:' + s.id), hub.render()),
      oncontextmenu: (e) => (e.preventDefault(), shelfOptions(e, s, () => hub.filter === 'shelf:' + s.id && ((hub.filter = 'all'), hub.render()))),
    }, h('span.chip-ico.shelf', {}, icon('LibraryBig')), h('span.chip-label', {}, s.name), h('span.chip-count', {}, count(s.id)));
    dropTarget(el, (it) => addToShelf(it, s.id));
    return el;
  });
  const add = h('button.chip.shelf-add', { title: 'Nova estante (você também pode soltar um livro aqui)', onclick: () => createShelf().then((s) => s && ((hub.filter = 'shelf:' + s.id), hub.render())) }, icon('Plus'), list.length ? null : h('span.chip-label', {}, 'Nova estante'));
  dropTarget(add, (it) => createShelf(it));
  return [h('i.chip-sep'), ...chips, add];
}
