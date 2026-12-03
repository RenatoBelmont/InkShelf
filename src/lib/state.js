/** Shared app state + a tiny event bus. */
const listeners = new Map();

export const state = {
  settings: {},
  items: [],
  folders: [],
  systemDark: false,
};

export function on(evt, fn) {
  if (!listeners.has(evt)) listeners.set(evt, new Set());
  listeners.get(evt).add(fn);
  return () => listeners.get(evt).delete(fn);
}
export function emit(evt, ...args) {
  listeners.get(evt)?.forEach((fn) => {
    try {
      fn(...args);
    } catch (e) {
      console.error(e);
    }
  });
}

export async function setSetting(patch) {
  Object.assign(state.settings, patch);
  await window.shelf.settings.set(patch);
  emit('settings', state.settings, patch);
}

export function itemByPath(p) {
  const low = p.toLowerCase();
  return state.items.find((i) => i.path.toLowerCase() === low);
}

export const effectiveDark = () =>
  state.settings.theme === 'dark' || (state.settings.theme === 'system' && state.systemDark);
