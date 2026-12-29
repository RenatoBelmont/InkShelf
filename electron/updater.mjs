import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { app, net, shell } from 'electron';

/**
 * Updates from the GitHub releases of the project (no extra package):
 * - finds the newest release and the file made for this computer:
 *     Windows   InkShelf-Setup-<v>.exe      run silently, then InkShelf opens again
 *     AppImage  InkShelf-<v>-x86_64.AppImage put in place of the running file
 *     .deb      InkShelf_<v>_amd64.deb      installed with pkexec (asks the system password)
 * - downloads it, checks the size and the SHA-256 GitHub publishes for it,
 * - and installs only when the user agrees (or, on Windows, when InkShelf quits).
 */
export const REPO = 'RenatoBelmont/inkshelf';
// each release carries update-windows.json / update-linux.json (build/update-manifest.cjs)
const FILES = process.env.INKSHELF_UPDATE_FEED || `https://github.com/${REPO}/releases/latest/download`;
// only for releases without that file: the API takes 60 requests an hour per network, a limit that
// everyone behind the same connection (an office, for one) shares
const API = process.env.INKSHELF_UPDATE_API || `https://api.github.com/repos/${REPO}/releases/latest`;
export const RELEASES_PAGE = `https://github.com/${REPO}/releases/latest`;

/** -1, 0 or 1, comparing "1.0.9" and "v1.0.10" by number. */
export function cmpVersion(a, b) {
  const pa = String(a).replace(/^v/, '').split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = String(b).replace(/^v/, '').split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

/** How this copy was installed, which decides the file to download. */
export function installKind(platform = process.platform, env = process.env, execPath = process.execPath, packaged = app.isPackaged) {
  if (!packaged) return 'dev';
  if (platform === 'win32') return 'nsis';
  if (platform === 'linux') {
    if (env.APPIMAGE) return 'appimage';
    if (execPath.startsWith('/opt/')) return 'deb';
  }
  return 'manual';
}
export function pickAsset(assets, kind) {
  const test = { nsis: /^InkShelf-Setup-.*\.exe$/i, appimage: /\.AppImage$/i, deb: /_amd64\.deb$/i }[kind];
  return test ? assets.find((a) => test.test(a.name)) : null;
}

export class Updater {
  /** @param {{ send: (state) => void, settings: import('./store.mjs').JsonStore, beforeQuit: () => void }} o */
  constructor({ send, settings, beforeQuit }) {
    this.send = send;
    this.settings = settings;
    this.beforeQuit = beforeQuit;
    this.kind = installKind();
    this.state = { status: 'idle', current: app.getVersion(), kind: this.kind };
    this.dir = path.join(app.getPath('temp'), 'inkshelf-update');
    this.timer = null;
  }
  set(patch) {
    this.state = { ...this.state, ...patch };
    this.send(this.state);
    return this.state;
  }
  get() {
    return this.state;
  }

  /** Checks at start (after a pause) and every 6 hours, while automatic updates are on. */
  start() {
    if (this.kind === 'dev' || process.env.INKSHELF_NO_UPDATES) return;
    const tick = () => this.settings.get('autoUpdate') !== false && this.check({ auto: true }).catch(() => {});
    setTimeout(tick, 20_000);
    this.timer = setInterval(tick, 6 * 60 * 60 * 1000);
  }

  /** The newest release as its update file tells it, or null when the release has none. */
  async fromManifest() {
    const os = { win32: 'windows', linux: 'linux' }[process.platform];
    if (!os) return null;
    const r = await net.fetch(`${FILES}/update-${os}.json`, { cache: 'no-store' });
    if (r.status === 404) return null;
    if (r.status === 403) throw new Error('blocked');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const m = await r.json();
    return { tag_name: m.version, assets: m.files.map((f) => ({ name: f.name, size: f.size, digest: 'sha256:' + f.sha256, browser_download_url: `${FILES}/${encodeURIComponent(f.name)}` })) };
  }
  async fromApi() {
    const r = await net.fetch(API, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'InkShelf-Updater' } });
    if (r.status === 404) throw new Error('unavailable');
    if (r.status === 403 || r.status === 429) throw new Error(r.headers.get('x-ratelimit-remaining') === '0' || r.status === 429 ? 'limit' : 'blocked');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }

  async check({ auto = false } = {}) {
    if (['checking', 'downloading', 'installing'].includes(this.state.status)) return this.state;
    if (this.state.status === 'ready') return this.state;
    this.set({ status: 'checking', error: null, checkedAt: Date.now() });
    let rel;
    try {
      rel = (await this.fromManifest()) || (await this.fromApi());
    } catch (e) {
      const m = String(e?.message || e);
      return this.set({ status: 'error', error: /^(limit|unavailable|blocked)$/.test(m) ? m : auto || /ERR_(INTERNET|NAME|CONNECTION|NETWORK|PROXY|TIMED)/.test(m) ? 'offline' : m });
    }
    const version = String(rel.tag_name || '').replace(/^v/, '');
    if (!version || rel.draft || rel.prerelease || cmpVersion(version, app.getVersion()) <= 0) return this.set({ status: 'latest', version: null });
    const asset = pickAsset(rel.assets || [], this.kind);
    // published, but its installers are still being built
    if (!asset && ['nsis', 'appimage', 'deb'].includes(this.kind)) return this.set({ status: 'latest', version: null });
    const skipped = auto && this.settings.get('skipVersion') === version;
    this.set({ status: skipped ? 'latest' : 'available', version, notes: String(rel.body || '').slice(0, 4000), page: rel.html_url || RELEASES_PAGE, asset: asset ? { name: asset.name, size: asset.size } : null });
    this.asset = asset;
    // a found update is downloaded in the background: installing still waits for the user
    if (!skipped && asset && auto) this.download().catch(() => {});
    return this.state;
  }

  async download() {
    const a = this.asset;
    if (!a) throw new Error('Não há arquivo desta versão para este computador.');
    if (this.state.status === 'downloading' || this.state.status === 'ready') return this.state;
    fs.mkdirSync(this.dir, { recursive: true });
    const file = path.join(this.dir, a.name);
    const part = file + '.part';
    this.set({ status: 'downloading', progress: 0, error: null });
    try {
      const r = await net.fetch(a.browser_download_url, { headers: { 'User-Agent': 'InkShelf-Updater' } });
      if (!r.ok || !r.body) throw new Error('HTTP ' + r.status);
      const total = Number(r.headers.get('content-length')) || a.size || 0;
      const hash = crypto.createHash('sha256');
      const out = fs.createWriteStream(part);
      let got = 0;
      let last = 0;
      const reader = r.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        hash.update(value);
        got += value.length;
        if (!out.write(value)) await new Promise((res) => out.once('drain', res));
        if (total && Date.now() - last > 250) {
          last = Date.now();
          this.set({ progress: got / total });
        }
      }
      await new Promise((res, rej) => out.end((e) => (e ? rej(e) : res())));
      if (a.size && got !== a.size) throw new Error('download incompleto');
      const want = String(a.digest || '').replace(/^sha256:/, '');
      if (want && hash.digest('hex') !== want) throw new Error('o arquivo baixado não confere (SHA-256)');
      fs.renameSync(part, file);
    } catch (e) {
      try {
        fs.unlinkSync(part);
      } catch {}
      return this.set({ status: 'error', error: String(e?.message || e) });
    }
    this.file = file;
    // an AppImage can be swapped right away: the running copy keeps its own (unlinked) file
    if (this.kind === 'appimage') {
      try {
        this.placeAppImage(file);
      } catch (e) {
        return this.set({ status: 'error', error: 'Não foi possível trocar o AppImage: ' + (e?.message || e) });
      }
    }
    return this.set({ status: 'ready', progress: 1 });
  }

  placeAppImage(file) {
    const target = process.env.APPIMAGE;
    const tmp = target + '.new';
    fs.copyFileSync(file, tmp); // same folder as the target, so the rename below is atomic
    fs.chmodSync(tmp, 0o755);
    fs.renameSync(tmp, target);
    fs.unlinkSync(file);
  }

  /** Installs the downloaded version and opens InkShelf again. */
  async install() {
    if (this.state.status !== 'ready') return this.state;
    if (this.kind === 'nsis') {
      this.set({ status: 'installing' });
      spawn(this.file, ['/S', '--updated', '--force-run'], { detached: true, stdio: 'ignore' }).unref();
      this.file = null; // nothing left to run on quit
      this.beforeQuit();
      app.quit();
      return this.state;
    }
    if (this.kind === 'appimage') {
      spawn(process.env.APPIMAGE, [], { detached: true, stdio: 'ignore' }).unref();
      this.beforeQuit();
      app.quit();
      return this.state;
    }
    if (this.kind === 'deb') {
      this.set({ status: 'installing' });
      const code = await new Promise((res) => {
        const p = spawn('pkexec', ['dpkg', '-i', this.file], { stdio: 'ignore' });
        p.on('error', () => res(-1));
        p.on('exit', (c) => res(c));
      });
      if (code !== 0) {
        // no pkexec, or the password was cancelled: the system installer can still do it
        this.set({ status: 'ready', error: code === 126 ? 'cancelado' : 'pkexec' });
        return this.state;
      }
      spawn(process.execPath, [], { detached: true, stdio: 'ignore' }).unref();
      this.beforeQuit();
      app.quit();
      return this.state;
    }
    return this.state;
  }

  /** Opens the downloaded .deb in the system's software installer. */
  openFile() {
    if (this.file) shell.openPath(this.file);
  }

  /** Windows: a version downloaded but not installed goes in silently when InkShelf quits. */
  onQuit() {
    if (this.kind === 'nsis' && this.state.status === 'ready' && this.file && this.settings.get('autoUpdate') !== false) {
      try {
        spawn(this.file, ['/S', '--updated'], { detached: true, stdio: 'ignore' }).unref();
      } catch {}
      this.file = null;
    }
  }
}
