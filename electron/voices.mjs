import fs from 'node:fs';
import path from 'node:path';
import { net } from 'electron';

/**
 * Natural (neural) voices for read aloud: Piper models, downloaded once into
 * userData/voices and run offline in the renderer.
 */
const HF = 'https://huggingface.co';
export const VOICES = [
  { id: 'pt_BR-faber-medium', name: 'Faber', gender: 'masculina', lang: 'pt-BR', url: `${HF}/rhasspy/piper-voices/resolve/main/pt/pt_BR/faber/medium/pt_BR-faber-medium.onnx` },
  { id: 'pt_BR-helena-medium', name: 'Helena', gender: 'feminina', lang: 'pt-BR', url: `${HF}/brunodbarros/piper-tts-pt_BR-helena-medium/resolve/main/pt_BR-helena-medium.onnx` },
  { id: 'pt_BR-cadu-medium', name: 'Cadu', gender: 'masculina', lang: 'pt-BR', url: `${HF}/rhasspy/piper-voices/resolve/main/pt/pt_BR/cadu/medium/pt_BR-cadu-medium.onnx` },
  { id: 'pt_BR-jeff-medium', name: 'Jeff', gender: 'masculina', lang: 'pt-BR', url: `${HF}/rhasspy/piper-voices/resolve/main/pt/pt_BR/jeff/medium/pt_BR-jeff-medium.onnx` },
];
const SIZE = 63e6;

export class Voices {
  constructor(dataDir) {
    this.dir = path.join(dataDir, 'voices');
    this.jobs = new Map();
  }

  file(id, ext) {
    if (!VOICES.some((v) => v.id === id)) throw new Error('Voz desconhecida');
    return path.join(this.dir, `${id}${ext}`);
  }

  installed(id) {
    return fs.existsSync(this.file(id, '.onnx')) && fs.existsSync(this.file(id, '.onnx.json'));
  }

  list() {
    return VOICES.map(({ url, ...v }) => ({ ...v, size: SIZE, installed: this.installed(v.id), downloading: this.jobs.has(v.id) }));
  }

  async download(id, progress) {
    if (this.installed(id)) return true;
    if (this.jobs.has(id)) return this.jobs.get(id).done;
    const v = VOICES.find((x) => x.id === id);
    const ctrl = new AbortController();
    const job = { ctrl };
    job.done = (async () => {
      fs.mkdirSync(this.dir, { recursive: true });
      const cfg = await net.fetch(`${v.url}.json`, { signal: ctrl.signal });
      if (!cfg.ok) throw new Error(`Falha ao baixar a voz (${cfg.status})`);
      const config = await cfg.text();
      JSON.parse(config);
      const res = await net.fetch(v.url, { signal: ctrl.signal });
      if (!res.ok || !res.body) throw new Error(`Falha ao baixar a voz (${res.status})`);
      const total = Number(res.headers.get('content-length')) || SIZE;
      const part = this.file(id, '.onnx.part');
      const out = fs.createWriteStream(part);
      let loaded = 0;
      let last = 0;
      try {
        for await (const chunk of res.body) {
          loaded += chunk.length;
          if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
          if (loaded - last > 512 * 1024) ((last = loaded), progress?.(id, loaded, total));
        }
        await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
      } catch (e) {
        out.destroy();
        fs.rmSync(part, { force: true });
        throw ctrl.signal.aborted ? new Error('cancelado') : e;
      }
      fs.renameSync(part, this.file(id, '.onnx'));
      fs.writeFileSync(this.file(id, '.onnx.json'), config);
      progress?.(id, total, total);
      return true;
    })().finally(() => this.jobs.delete(id));
    this.jobs.set(id, job);
    return job.done;
  }

  cancel(id) {
    this.jobs.get(id)?.ctrl.abort();
  }

  async load(id) {
    const [model, config] = await Promise.all([fs.promises.readFile(this.file(id, '.onnx')), fs.promises.readFile(this.file(id, '.onnx.json'), 'utf8')]);
    return { model, config: JSON.parse(config) };
  }

  remove(id) {
    fs.rmSync(this.file(id, '.onnx'), { force: true });
    fs.rmSync(this.file(id, '.onnx.json'), { force: true });
    return true;
  }
}
