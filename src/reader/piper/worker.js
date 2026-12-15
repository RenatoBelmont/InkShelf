// Runs a Piper voice off the main thread: text → phonemes (espeak-ng, wasm)
// → audio (VITS model, onnxruntime-web).
import * as ort from 'onnxruntime-web/wasm';
import createPiperPhonemize from './phonemize.js';

// files from src/public/piper, served next to index.html
const base = new URL('/piper/', self.location.href).href;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
ort.env.logLevel = 'error';

let wasmModule = null;
let data = null;
let session = null;
let config = null;
let fix = {};
let queue = Promise.resolve();

async function assets() {
  wasmModule ||= await WebAssembly.compile(await (await fetch(base + 'piper_phonemize.wasm')).arrayBuffer());
  data ||= await (await fetch(base + 'piper_phonemize.data')).arrayBuffer();
}

async function phonemeIds(text) {
  await assets();
  let out = '';
  const mod = await createPiperPhonemize({
    print: (d) => (out += d),
    printErr: () => {},
    locateFile: (f) => base + f,
    instantiateWasm(imports, done) {
      WebAssembly.instantiate(wasmModule, imports).then((inst) => done(inst, wasmModule));
      return {};
    },
    getPreloadedPackage: () => data.slice(0),
  });
  mod.callMain(['-l', config.espeak?.voice || 'pt-br', '--input', JSON.stringify([{ text }]), '--espeak_data', '/espeak-ng-data']);
  const ids = JSON.parse(out).phoneme_ids;
  return ids.map((i) => fix[i] ?? i);
}

async function load(model, cfg) {
  config = cfg;
  // this espeak build writes a few vowels the voices were not trained on
  const m = cfg.phoneme_id_map || {};
  fix = {};
  for (const [from, to] of [['æ', 'ɐ'], ['y', 'ɪ']]) if (m[from] && m[to]) fix[m[from][0]] = m[to][0];
  session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  await assets();
}

async function synth(text, rate) {
  const ids = await phonemeIds(text);
  const inf = config.inference || {};
  const feeds = {
    input: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
    scales: new ort.Tensor('float32', Float32Array.from([inf.noise_scale ?? 0.667, (inf.length_scale ?? 1) / (rate || 1), inf.noise_w ?? 0.8]), [3]),
  };
  if (Object.keys(config.speaker_id_map || {}).length) feeds.sid = new ort.Tensor('int64', BigInt64Array.from([0n]), [1]);
  const { output } = await session.run(feeds);
  return new Float32Array(output.data);
}

self.onmessage = (e) => {
  const { id, type } = e.data;
  queue = queue.then(async () => {
    try {
      if (type === 'load') {
        await load(e.data.model, e.data.config);
        self.postMessage({ id, ok: true });
      } else if (type === 'synth') {
        const pcm = await synth(e.data.text, e.data.rate);
        self.postMessage({ id, ok: true, pcm, sampleRate: config.audio?.sample_rate || 22050 }, [pcm.buffer]);
      }
    } catch (err) {
      self.postMessage({ id, ok: false, error: String(err?.message || err) });
    }
  });
};
