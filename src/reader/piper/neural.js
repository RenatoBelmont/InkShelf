// Main-thread side of the natural voices: loads a downloaded Piper voice into
// a worker and turns text into audio buffers.
let worker = null;
let loaded = null;
let loading = null;
let seq = 0;
const pending = new Map();

function call(msg, transfer) {
  worker ||= createWorker();
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker.postMessage({ ...msg, id }, transfer || []);
  });
}

function createWorker() {
  const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  w.onmessage = (e) => {
    const p = pending.get(e.data.id);
    if (!p) return;
    pending.delete(e.data.id);
    e.data.ok ? p.resolve(e.data) : p.reject(new Error(e.data.error));
  };
  w.onerror = (e) => {
    for (const p of pending.values()) p.reject(new Error(e.message || 'voz indisponível'));
    pending.clear();
    worker = null;
    loaded = null;
  };
  return w;
}

/** Makes sure the voice is in the worker (the first time takes a second or two). */
export function loadVoice(voiceId) {
  if (loaded === voiceId) return Promise.resolve();
  if (loading?.id === voiceId) return loading.p;
  const p = (async () => {
    const { model, config } = await window.shelf.voices.load(voiceId);
    const buf = model.buffer.slice(model.byteOffset, model.byteOffset + model.byteLength);
    await call({ type: 'load', model: buf, config }, [buf]);
    loaded = voiceId;
  })().finally(() => {
    if (loading?.p === p) loading = null;
  });
  loading = { id: voiceId, p };
  return p;
}

/** Audio for one passage: { pcm: Float32Array, sampleRate }. */
export async function synthesize(voiceId, text, rate = 1) {
  await loadVoice(voiceId);
  return call({ type: 'synth', text, rate });
}
