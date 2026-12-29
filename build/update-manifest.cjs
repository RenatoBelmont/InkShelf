// Writes release/update-<os>.json, attached to the release beside the installers. InkShelf reads it
// from github.com/<repo>/releases/latest/download/ to find new versions: unlike the GitHub API, that
// address has no hourly limit per network.   Usage: node build/update-manifest.cjs windows|linux
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { version } = require('../package.json');

const os = process.argv[2];
const names = { windows: [`InkShelf-Setup-${version}.exe`], linux: [`InkShelf-${version}-x86_64.AppImage`, `InkShelf_${version}_amd64.deb`] }[os];
if (!names) throw new Error('usage: update-manifest.cjs windows|linux');
const dir = path.join(__dirname, '..', 'release');
const files = names.map((name) => {
  const data = fs.readFileSync(path.join(dir, name)); // a missing installer fails the build
  return { name, size: data.length, sha256: crypto.createHash('sha256').update(data).digest('hex') };
});
fs.writeFileSync(path.join(dir, `update-${os}.json`), JSON.stringify({ version, files }, null, 1));
console.log(`update-${os}.json`, version, files.map((f) => f.name).join(', '));
