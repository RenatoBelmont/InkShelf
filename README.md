# InkShelf

Estante, leitor (PDF/EPUB) e editor (Markdown/TXT/.inks) para Windows — Electron + Vite.

## Desenvolvimento
    npm install
    npm start            # build do renderer + Electron

## Instalador Windows
    npm run dist:win     # gera release/InkShelf-Setup-<versão>.exe

`build/build-win.cjs` gera o instalador NSIS sem wine (extrai o desinstalador
direto do instalador intermediário) e `build/afterPack.cjs` grava ícone e
informações de versão no .exe via resedit. Em Windows, o build funciona igual.
