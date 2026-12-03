// Builds the NSIS installer on Linux without wine: the uninstaller is
// extracted from the intermediate installer by electron-builder's own reader.
const path = require('path');
const fs = require('fs');
const { WineVmManager } = require('app-builder-lib/out/vm/WineVm');
const { UninstallerReader } = require('app-builder-lib/out/targets/nsis/nsisUtil');

WineVmManager.prototype.exec = async function (file, args) {
  if (/\.exe$/i.test(file) && (!args || args.length === 0)) {
    const out = path.join(path.dirname(file), `${path.basename(file, 'exe')}__uninstaller.exe`);
    await UninstallerReader.exec(file, out);
    return '';
  }
  throw new Error('wine not available: ' + file);
};

require('electron-builder').build({ win: ['nsis'], x64: true, publish: 'never', config: process.env.ELECTRON_DIST ? { electronDist: process.env.ELECTRON_DIST } : undefined })
  .then((r) => console.log('OK', r))
  .catch((e) => { console.error(e); process.exit(1); });
