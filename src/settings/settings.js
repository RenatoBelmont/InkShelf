import { h, icon, toast, confirm, pathUtil } from '../ui/ui.js';
import { state, setSetting, on } from '../lib/state.js';
import { actions } from '../lib/actions.js';
import { FEATURE_GROUPS, feat } from '../lib/features.js';
import { fontPicker, googleFontsModal, loadGoogleInstalled, googleInstalled, cssFamily } from '../editor/fonts.js';

export class SettingsView {
  constructor(root) {
    this.root = root;
    root.classList.add('settings');
    this.unsub = [on('settings', () => this.render()), on('library', () => this.render())];
    this.render();
  }
  get title() {
    return 'Configurações';
  }

  /** Backup and sync through a cloud folder. */
  syncSection() {
    const body = h('div.sync-body', {}, h('div.nb-loading', {}, h('div.spinner'), 'Carregando…'));
    const ago = (t) => {
      if (!t) return 'nunca';
      const m = Math.round((Date.now() - t) / 60000);
      if (m < 1) return 'agora há pouco';
      if (m < 60) return `há ${m} min`;
      const hh = Math.round(m / 60);
      if (hh < 24) return `há ${hh} h`;
      return new Date(t).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    };
    const draw = (st) => {
      const folderRow = this.row(
        'Pasta de sincronização',
        st.folder ? st.folder : 'Escolha uma pasta do OneDrive, Google Drive ou Dropbox. Cada computador com o InkShelf apontando para ela recebe as anotações, o progresso, as estatísticas e as contas pagas dos outros.',
        h('div.row', {},
          st.folder ? h('button.btn.sm.ghost', { onclick: async () => draw(await window.shelf.sync.setFolder(null)) }, 'Desligar') : null,
          h('button.btn.sm.raised', { onclick: async () => { const r = await window.shelf.sync.chooseFolder(); if (r) { draw(r); run(); } } }, icon('FolderSync'), st.folder ? 'Trocar…' : 'Escolher pasta…')),
      );
      const sugg = !st.folder && st.suggestions.length
        ? h('div.sync-sugg', {}, h('small', {}, 'Encontrei no computador:'), st.suggestions.map((x) => h('button.chip-btn', { onclick: async () => { draw(await window.shelf.sync.setFolder(x.path)); run(); } }, icon('Cloud'), x.label, h('small', {}, x.path))))
        : null;
      const others = st.devices.filter((d) => !d.me);
      body.replaceChildren(...[
        folderRow,
        sugg,
        st.folder ? this.row('Sincronizar sozinho', 'Ao abrir, alguns minutos depois de cada mudança, a cada 10 minutos e ao sair.', this.toggle('syncAuto')) : null,
        st.folder ? h('div.sync-state', {},
          h('div', {}, icon('RefreshCw'), h('b', {}, 'Última sincronização: '), ago(st.lastSync)),
          h('div', {}, icon('Laptop'), h('b', {}, 'Este computador: '), st.device.name, others.length ? ` · e mais ${others.length}: ${others.map((d) => `${d.name} (${ago(d.at)})`).join(', ')}` : ' · nenhum outro ainda'),
        ) : null,
        h('div.row.sync-actions', {},
          st.folder ? h('button.btn.sm.coral', { onclick: (e) => run(e.currentTarget) }, icon('RefreshCw'), 'Sincronizar agora') : null,
          h('button.btn.sm.raised', { onclick: async (e) => {
            const b = e.currentTarget;
            b.disabled = true;
            try {
              const r = await window.shelf.sync.backup();
              toast('Backup salvo');
              draw(r.status);
            } catch (err) { toast('Não consegui fazer o backup: ' + (err.message || err), 'err'); b.disabled = false; }
          } }, icon('Archive'), 'Fazer backup agora'),
          h('button.btn.sm.ghost', { onclick: () => window.shelf.sync.restore() }, icon('ArchiveRestore'), 'Restaurar backup…'),
          h('button.btn.sm.ghost', { onclick: () => window.shelf.sync.openBackups() }, icon('FolderOpen'), 'Ver backups'),
        ),
        h('p.sync-note', {}, `Último backup: ${ago(st.lastBackup)}. Um backup automático é feito por dia${st.folder ? ', na pasta sincronizada' : ''}; os 10 mais recentes ficam guardados. Os livros e documentos em si não são copiados: só as suas anotações, o progresso e os dados do InkShelf.`),
      ].filter(Boolean));
    };
    const run = async (btn) => {
      if (btn) btn.disabled = true;
      const r = await window.shelf.sync.run();
      if (btn) btn.disabled = false;
      if (!r.ok) return toast(r.error || 'Não consegui sincronizar', 'err', 5000);
      const c = r.changed;
      const n = (c.highlights || 0) + (c.items || 0);
      toast(n ? `Sincronizado: ${n} ${n === 1 ? 'mudança recebida' : 'mudanças recebidas'}` : 'Sincronizado');
      draw(r.status);
    };
    window.shelf.sync.status().then(draw);
    return this.section('Backup e sincronização', 'Leve anotações, progresso, estatísticas e contas pagas para outro computador, e guarde cópias de segurança.', 'CloudUpload', 'var(--purple, #8a7cc4)', body);
  }

  /** Optional features, each with its own switch. */
  featuresSection() {
    const set = (key, on) => setSetting({ features: { ...(state.settings.features || {}), [key]: on } });
    const all = FEATURE_GROUPS.flatMap((g) => g.items.map(([k]) => k));
    const off = all.filter((k) => !feat(k)).length;
    return this.section(
      'Recursos',
      'Desligue o que você não usa: os botões e menus somem e a tela fica mais simples. Seus arquivos e dados continuam guardados.',
      'ToggleRight',
      'var(--green)',
      h('div.feat-summary', {}, h('span', {}, off ? `${all.length - off} de ${all.length} recursos ligados` : `Todos os ${all.length} recursos ligados`), h('button.btn.sm.raised', { onclick: () => setSetting({ features: {} }) }, icon('ToggleRight'), 'Ligar todos'), h('button.btn.sm.raised', { onclick: () => setSetting({ features: Object.fromEntries(all.map((k) => [k, false])) }) }, icon('ToggleLeft'), 'Só o essencial')),
      ...FEATURE_GROUPS.map((g) =>
        h(
          'div.feat-group',
          {},
          h('div.feat-title', {}, g.title),
          h(
            'div.feat-grid',
            {},
            g.items.map(([key, label, hint, ico]) => {
              const input = h('input', { type: 'checkbox', checked: feat(key) });
              input.addEventListener('change', () => set(key, input.checked));
              return h('label.feat-item', { class: feat(key) ? 'on' : '' }, h('span.feat-ico', {}, icon(ico)), h('span.feat-txt', {}, h('b', {}, label), h('small', {}, hint)), h('span.switch', {}, input, h('i')));
            }),
          ),
        ),
      ),
      h('p.feat-note', {}, 'Leitores e documentos já abertos mudam quando forem abertos de novo.'),
    );
  }

  /** Settings › Atualizações: the state comes live from the main process. */
  updateSection(paths) {
    const line = h('div.upd-line');
    const btns = h('div.upd-btns');
    const bar = h('div.upd-bar', { hidden: true }, h('i'));
    const draw = (st) => {
      if (!st) return;
      const v = st.version;
      const msg = {
        idle: 'Ainda não procurou nesta sessão.',
        checking: 'Procurando…',
        latest: 'Você está na versão mais nova.',
        available: st.asset ? `Versão ${v} disponível.` : `Versão ${v} disponível para baixar no site.`,
        downloading: `Baixando a versão ${v}… ${Math.round((st.progress || 0) * 100)}%`,
        ready: `Versão ${v} pronta para instalar.`,
        installing: 'Instalando…',
        error: {
          unavailable: 'Não foi possível ler as versões no GitHub (o repositório precisa ser público).',
          offline: 'Sem conexão para procurar atualizações.',
          limit: 'O GitHub limitou as consultas desta rede. Tente de novo em até uma hora ou baixe pelo site.',
          blocked: 'Esta rede bloqueou a consulta ao GitHub. Tente em outra rede ou baixe pelo site.',
        }[st.error] || `Erro: ${st.error}`,
      }[st.status] || '';
      line.replaceChildren(icon(st.status === 'latest' ? 'CircleCheck' : st.status === 'error' ? 'CircleAlert' : st.status === 'ready' ? 'Sparkles' : 'RefreshCw'), h('span', {}, msg));
      line.dataset.status = st.status;
      bar.hidden = st.status !== 'downloading';
      bar.firstChild.style.width = `${Math.round((st.progress || 0) * 100)}%`;
      const b = [];
      if (st.status === 'available' && st.asset) b.push(h('button.btn.sm.purple', { onclick: () => window.shelf.update.download() }, icon('Download'), `Baixar (${Math.round(st.asset.size / 1048576)} MB)`));
      if (st.status === 'available' && !st.asset) b.push(h('button.btn.sm.purple', { onclick: () => window.shelf.update.page() }, icon('ExternalLink'), 'Abrir página de download'));
      if (st.status === 'ready') b.push(h('button.btn.sm.coral', { onclick: () => actions.installUpdate() }, icon('RotateCw'), st.kind === 'deb' ? 'Instalar agora' : 'Reiniciar e atualizar'));
      if (st.status === 'available' || st.status === 'ready') b.push(h('button.btn.sm.ghost', { onclick: () => window.shelf.update.skip(v) }, 'Pular esta versão'));
      if (!['checking', 'downloading', 'installing', 'ready', 'available'].includes(st.status)) b.push(h('button.btn.sm.raised', { onclick: () => window.shelf.update.check() }, icon('RefreshCw'), 'Procurar agora'));
      if (st.status === 'error') b.push(h('button.btn.sm.ghost', { onclick: () => window.shelf.update.page() }, icon('ExternalLink'), 'Abrir página de download'));
      else if (st.version && st.page) b.push(h('button.btn.sm.ghost', { onclick: () => window.shelf.update.page() }, 'Novidades'));
      btns.replaceChildren(...b);
    };
    this.offUpdate?.();
    this.offUpdate = on('update', draw);
    window.shelf.update.get().then(draw);
    const how = { nsis: 'Baixa o novo instalador e atualiza ao reiniciar (ou ao sair do InkShelf).', appimage: 'Baixa o novo AppImage e troca o arquivo atual; vale ao reiniciar.', deb: 'Baixa o novo pacote .deb; instalar pede a senha do sistema.', dev: 'Indisponível na versão de desenvolvimento.', manual: 'Esta cópia não se atualiza sozinha: avisa e abre a página de download.' }[paths.updateKind] || '';
    return this.section(
      'Atualizações',
      `Você usa o InkShelf ${paths.version}. As versões novas vêm das releases no GitHub.`,
      'RefreshCw',
      'var(--sky)',
      this.row('Procurar atualizações automaticamente', how, this.toggle('autoUpdate')),
      h('div.upd-box', {}, line, bar, btns),
    );
  }

  section(title, sub, ico, color, ...children) {
    return h('section.set-card', {}, h('div.set-head', {}, h('span.set-ico', { style: { background: color } }, icon(ico)), h('div', {}, h('h3', {}, title), h('p', {}, sub))), ...children);
  }
  row(label, hint, control) {
    return h('div.set-row', {}, h('div', {}, h('b', {}, label), hint ? h('small', {}, hint) : null), control);
  }
  toggle(key, def = true) {
    const input = h('input', { type: 'checkbox', checked: state.settings[key] ?? def });
    input.addEventListener('change', () => setSetting({ [key]: input.checked }));
    return h('label.switch', {}, input, h('i'));
  }
  choice(key, options) {
    return h(
      'div.seg',
      {},
      options.map(([v, label, ico]) =>
        h('button', { class: state.settings[key] === v ? 'on' : '', onclick: () => setSetting({ [key]: v }) }, ico ? icon(ico) : null, label),
      ),
    );
  }

  async render() {
    const s = state.settings;
    const themeCard = (id, label, cls) =>
      h(
        'button.theme-card',
        { class: (s.theme === id ? 'on ' : '') + cls, onclick: () => setSetting({ theme: id }) },
        h('div.tc-prev', {}, h('i.tc-rail'), h('i.tc-a'), h('i.tc-b'), h('i.tc-c')),
        h('span', {}, label),
      );
    const fontBtn = h('button.btn.raised', {}, h('span', { style: { fontFamily: cssFamily(s.editorFont || 'Literata') } }, s.editorFont || 'Literata'), icon('ChevronDown'));
    fontBtn.onclick = () => fontPicker(fontBtn, s.editorFont, (f) => setSetting({ editorFont: f }));
    const size = h('input.input', { type: 'number', min: 11, max: 32, value: s.editorFontSize || 17, style: { width: '90px' } });
    size.onchange = () => setSetting({ editorFontSize: parseInt(size.value, 10) || 17 });

    const gList = h(
      'div.gf-installed',
      {},
      googleInstalled().length
        ? googleInstalled().map((g) =>
            h(
              'span.gf-chip',
              { style: { fontFamily: `"${g.family}"` } },
              g.family,
              h('button', {
                title: 'Remover',
                onclick: async () => {
                  await window.shelf.fonts.gRemove(g.family);
                  await loadGoogleInstalled();
                  this.render();
                },
              }, icon('X')),
            ),
          )
        : h('small', { style: { color: 'var(--muted)' } }, 'Nenhuma fonte baixada ainda.'),
    );

    const paths = (this.paths ||= await window.shelf.app.paths());
    const linux = paths.platform === 'linux';
    const body = h(
      'div.set-wrap',
      {},
      h('header.set-title', {}, h('img', { src: './logo.png' }), h('div', {}, h('h1', {}, 'Configurações'), h('p', {}, 'Deixe a InkShelf do seu jeito.'))),
      this.section(
        'Aparência',
        'Tema claro, escuro ou igual ao Windows.',
        'Palette',
        'var(--purple)',
        h('div.theme-cards', {}, themeCard('light', 'Claro', 'light'), themeCard('dark', 'Escuro', 'dark'), themeCard('system', 'Igual ao sistema', 'system')),
      ),
      this.section(
        'Biblioteca',
        'Pastas acompanhadas aparecem na estante automaticamente.',
        'Library',
        'var(--coral)',
        h(
          'div.set-folders',
          {},
          state.folders.length
            ? state.folders.map((f) =>
                h('div.folder-row', {}, icon('Folder'), h('span', { title: f }, f), h('button.icon-btn.sm', { title: 'Parar de acompanhar', onclick: () => window.shelf.library.removeFolder(f) }, icon('X'))),
              )
            : h('small', { style: { color: 'var(--muted)' } }, 'Nenhuma pasta acompanhada.'),
        ),
        h('div.row', { style: { justifyContent: 'flex-start', marginTop: '12px' } }, h('button.btn.coral.sm', { onclick: () => window.shelf.library.addFolder() }, icon('FolderPlus'), 'Adicionar pasta'), h('button.btn.raised.sm', { onclick: () => window.shelf.library.import() }, icon('Upload'), 'Importar arquivos')),
        this.row('Guardar arquivos abertos avulsos', `Documentos e contas abertos pelo “Abrir com” ${linux ? 'do sistema' : 'do Windows'} ficam só em Recentes. Ligue para guardá-los em Documentos e Contas.`, this.toggle('keepOpened', false)),
        this.row(
          'Itens ocultos',
          `${state.items.filter((i) => i.hidden).length} itens removidos da estante (o arquivo continua no disco).`,
          h('button.btn.sm.raised', {
            onclick: async () => {
              for (const it of state.items.filter((i) => i.hidden)) await window.shelf.library.update(it.id, { hidden: false });
              toast('Itens restaurados');
            },
          }, icon('Undo2'), 'Restaurar'),
        ),
      ),
      this.featuresSection(),
      !feat('bills') ? null : this.section(
        'Contas e lembretes',
        `Avisos ${linux ? 'na área de trabalho' : 'do Windows'} quando um boleto ou fatura estiver para vencer.`,
        'BellRing',
        'var(--coral)',
        this.row('Avisar vencimentos', 'Uma notificação por dia para cada conta vencendo ou vencida que não foi marcada como paga.', this.toggle('billReminders')),
        this.row('Avisar com antecedência de', null, this.choice('remindDays', [[1, '1 dia'], [3, '3 dias'], [5, '5 dias'], [7, '7 dias']])),
        this.row('Continuar na bandeja ao fechar', 'Ao fechar a janela, o InkShelf fica perto do relógio para poder avisar. Para sair, use o botão direito no ícone.', this.toggle('closeToTray')),
        this.row(linux ? 'Iniciar com o sistema' : 'Iniciar com o Windows', 'Abre escondido na bandeja quando o computador liga, só para os avisos.', h('label.switch', {}, (() => {
          const input = h('input', { type: 'checkbox', checked: !!state.settings.startWithWindows });
          input.addEventListener('change', async () => {
            await setSetting({ startWithWindows: input.checked });
            await window.shelf.app.setStartup(input.checked);
          });
          return input;
        })(), h('i'))),
        h('div.row', { style: { justifyContent: 'flex-start', marginTop: '6px' } }, h('button.btn.sm.raised', { onclick: async () => { const n = await window.shelf.app.checkReminders(); toast(n ? `${n} ${n === 1 ? 'aviso enviado' : 'avisos enviados'}` : 'Nenhuma conta vencendo agora'); } }, icon('BellRing'), 'Testar aviso agora')),
      ),
      this.syncSection(),
      this.section(
        'Leitor',
        'Como PDFs e EPUBs abrem.',
        'BookOpen',
        'var(--orange)',
        this.row('Modo padrão', 'Você pode trocar a qualquer momento na barra amarela.', this.choice('readerMode', [['spread', 'Página dupla', 'BookOpen'], ['flip', 'Livro 3D', 'BookOpenText'], ['scroll', 'Rolagem', 'ScrollText']])),
        this.row('Cor do papel', null, this.choice('readerTheme', [['paper', 'Papel'], ['sepia', 'Sépia'], ['night', 'Noite']])),
      ),
      this.section(
        'Editor',
        'Padrões para Markdown e texto puro.',
        'PenLine',
        'var(--blue)',
        this.row('Fonte do texto', 'Embutidas, baixadas do Google Fonts ou do sistema.', fontBtn),
        this.row('Tamanho base', 'Em pixels.', size),
        this.row('Largura da página', null, this.choice('editorWidth', [[640, 'Estreita'], [780, 'Normal'], [980, 'Larga']])),
        this.row('Salvar automaticamente', 'Salva arquivos já existentes enquanto você escreve.', this.toggle('autosave')),
        this.row('Corretor ortográfico', 'Português e inglês. Vale para documentos abertos depois.', this.toggle('spellcheck')),
      ),
      this.section(
        'Fontes do Google',
        'Baixe fontes para usar offline em qualquer documento.',
        'Type',
        'var(--green)',
        gList,
        h('div.row', { style: { justifyContent: 'flex-start', marginTop: '12px' } }, h('button.btn.sm.purple', { onclick: () => googleFontsModal().then(() => this.render()) }, icon('Download'), 'Procurar no Google Fonts')),
      ),
      this.updateSection(paths),
      this.section(
        'Sobre',
        `InkShelf ${paths.version} · seus dados ficam em ${paths.userData}`,
        'Info',
        'var(--yellow)',
        h(
          'div.about',
          {},
          h('div.row', { style: { justifyContent: 'flex-start', marginBottom: '10px' } }, h('button.btn.sm', { onclick: () => window.shelf.debug.open() }, icon('Bug'), 'Abrir registro de diagnóstico')),
          h('p', {}, 'Estante, leitor e editor de textos. PDF via pdf.js, EPUB via epub.js, editor TipTap, virada de página com StPageFlip e ícones Lucide.'),
          h('div.kbd-grid', {}, ...[
            ['Ctrl + N', 'Novo documento'],
            ['Ctrl + O', 'Abrir arquivo'],
            ['Ctrl + S', 'Salvar'],
            ['Ctrl + Shift + S', 'Salvar como'],
            ['Ctrl + F / H', 'Localizar / substituir'],
            ['Ctrl + W', 'Fechar aba'],
            ['Ctrl + Tab', 'Próxima aba'],
            ['Ctrl + K', 'Buscar na estante · link no editor'],
            ['← →', 'Virar página'],
            ['B', 'Marcar página no leitor'],
            ['F11', 'Tela cheia'],
            ['Ctrl + P', 'Exportar PDF'],
          ].map(([k, d]) => h('div', {}, h('span.kbd', {}, k), h('span', {}, d)))),
        ),
      ),
    );
    this.root.replaceChildren(body);
  }

  destroy() {
    this.offUpdate?.();
    this.unsub.forEach((u) => u());
  }
}
