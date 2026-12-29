import { state } from './state.js';

/**
 * Optional features: each can be turned off in Settings › Recursos, which
 * hides its buttons and menu items (files and data stay as they are).
 */
export const FEATURE_GROUPS = [
  {
    title: 'Estante',
    items: [
      ['vault', 'Cofre', 'Diário pessoal e notas seguras, protegidos por senha.', 'LockKeyhole'],
      ['bills', 'Contas e boletos', 'Página de contas, linha digitável e avisos de vencimento.', 'Receipt'],
      ['later', 'Ler depois', 'Guardar artigos da internet para ler sem anúncios.', 'Newspaper'],
      ['stats', 'Painel de leitura', 'Gráficos de páginas lidas e tempo de leitura.', 'ChartNoAxesColumnIncreasing'],
      ['notebook', 'Caderno de destaques', 'Todos os grifos num só lugar e revisão com cartões.', 'Highlighter'],
      ['find', 'Buscar dentro dos arquivos', 'Procurar palavras no conteúdo de todos os livros e documentos.', 'TextSearch'],
      ['openlib', 'Dados dos livros pela internet', 'Sinopse, ano, editora e capa pelo Open Library.', 'BookOpenCheck'],
      ['compare', 'Comparar documentos', 'Ver o que mudou entre duas versões de um arquivo.', 'GitCompare'],
      ['split', 'Tela dividida', 'Duas abas lado a lado (Ctrl+\\).', 'Columns2'],
    ],
  },
  {
    title: 'PDF',
    items: [
      ['pdftools', 'Ferramentas de PDF', 'Juntar, ordenar, girar, remover, comprimir, marca d’água e converter.', 'Layers'],
      ['sign', 'Preencher e assinar', 'Escrever e assinar em formulários PDF.', 'Signature'],
      ['ocr', 'Reconhecer texto (OCR)', 'Deixar PDFs digitalizados pesquisáveis e copiáveis.', 'ScanText'],
    ],
  },
  {
    title: 'Leitura',
    items: [
      ['tts', 'Ler em voz alta', 'O leitor lê o texto para você.', 'AudioLines'],
      ['audiobook', 'Gerar audiobook (MP3)', 'Transformar um livro em arquivos de áudio.', 'Headphones'],
      ['aids', 'Ajudas de leitura', 'Régua, leitura dinâmica, texto corrido e fontes para dislexia.', 'Glasses'],
      ['dict', 'Dicionário e tradução', 'Ao selecionar uma palavra ou trecho no leitor.', 'BookA'],
    ],
  },
  {
    title: 'Editor',
    items: [['citations', 'Citações ABNT', 'Citações de obras e lista de referências no editor.', 'BookMarked']],
  },
];

/** True unless the feature was turned off. */
export const feat = (key) => state.settings?.features?.[key] !== false;
