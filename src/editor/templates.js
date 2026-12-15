import { h, icon, modal, esc } from '../ui/ui.js';
import { graphicAttrs } from './graphics.js';
import { chartDefaults } from './chart-kit.js';
import { defaultPage } from './page.js';

/**
 * Document templates: starting text plus the document settings (font, size and
 * page layout). A template opens as a new, unsaved document.
 */
const page = (patch) => ({ ...defaultPage(), ...patch });
const P = (t, style = '') => `<p${style ? ` style="text-align:${style}"` : ''}>${t}</p>`;
const blank = '<p></p>';
const PB = '<div class="pg-break" data-label="Quebra de página" style="page-break-after: always"></div>';
const TOC = '<div data-toc="" data-title="Sumário" data-depth="3"></div>';
const fn = (t) => `<sup data-footnote="${esc(t)}"></sup>`;
const tasks = (items) => `<ul data-type="taskList">${items.map((t) => `<li data-type="taskItem" data-checked="false"><p>${t}</p></li>`).join('')}</ul>`;

function chartImg(patch) {
  const a = graphicAttrs({ ...chartDefaults(), ...patch });
  return `<img src="${a.src}" width="${a.width}" alt="${esc(a.alt)}" data-graphic="${esc(a.graphic)}" data-layout="center">`;
}

export const TEMPLATES = [
  {
    id: 'abnt',
    name: 'Trabalho acadêmico (ABNT)',
    desc: 'Capa, sumário, seções numeradas e referências. A4, margens 3/2 cm, Times 12, número no canto superior.',
    icon: 'GraduationCap',
    settings: { font: 'Times New Roman', size: 16, page: page({ margins: [30, 20, 20, 30], num: 'header-right', first: false }) },
    html: () =>
      [
        P('<strong>NOME DA INSTITUIÇÃO</strong>', 'center'),
        P('CURSO DE GRADUAÇÃO EM …', 'center'),
        blank,
        blank,
        P('NOME DO AUTOR', 'center'),
        blank,
        blank,
        blank,
        P('<strong>TÍTULO DO TRABALHO</strong>', 'center'),
        P('Subtítulo, se houver', 'center'),
        blank,
        blank,
        blank,
        blank,
        P('Cidade', 'center'),
        P(String(new Date().getFullYear()), 'center'),
        PB,
        TOC,
        PB,
        '<h1>1 INTRODUÇÃO</h1>',
        P(`Apresente o tema, o problema de pesquisa, os objetivos e a justificativa do trabalho.${fn('Exemplo de nota de rodapé: use Inserir → Nota de rodapé (Ctrl+Alt+F).')}`, 'justify'),
        '<h1>2 DESENVOLVIMENTO</h1>',
        '<h2>2.1 Referencial teórico</h2>',
        P('Discuta os autores e conceitos que sustentam o trabalho. Citações com mais de três linhas vão em bloco recuado.', 'justify'),
        '<h2>2.2 Metodologia</h2>',
        P('Descreva o tipo de pesquisa, os procedimentos e os instrumentos usados.', 'justify'),
        '<h2>2.3 Resultados e discussão</h2>',
        P('Apresente e interprete os resultados.', 'justify'),
        '<h1>3 CONCLUSÃO</h1>',
        P('Retome os objetivos e apresente as conclusões e sugestões para trabalhos futuros.', 'justify'),
        PB,
        '<h1>REFERÊNCIAS</h1>',
        P('SOBRENOME, Nome. <strong>Título da obra</strong>: subtítulo. Edição. Cidade: Editora, ano.'),
        P('SOBRENOME, Nome. Título do artigo. <strong>Nome da revista</strong>, Cidade, v. 1, n. 1, p. 1-10, ano.'),
      ].join(''),
  },
  {
    id: 'report',
    name: 'Relatório',
    desc: 'Cabeçalho, “Página N de M”, sumário, resumo executivo, gráfico e próximos passos.',
    icon: 'ClipboardList',
    settings: { font: 'Inter', size: 15, page: page({ header: { text: 'Relatório · Nome da empresa', align: 'left' }, num: 'footer-right', numFormat: 'n-of' }) },
    html: () =>
      [
        '<h1>Relatório trimestral</h1>',
        P(`<em>${new Date().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })} · Preparado por: seu nome</em>`),
        TOC,
        '<h2>Resumo executivo</h2>',
        P('Em três ou quatro frases: o que aconteceu, o que isso significa e o que você recomenda.'),
        '<h2>Contexto</h2>',
        P('Por que este relatório existe e quais perguntas ele responde.'),
        '<h2>Resultados</h2>',
        P('Os números principais do período:'),
        chartImg({ w: 560, h: 320, title: 'Resultados por mês', labels: ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun'], series: [{ name: 'Vendas', values: [24, 36, 47, 60, 72, 87] }] }),
        P('Comente o que o gráfico mostra: tendências, destaques e exceções.'),
        '<h2>Próximos passos</h2>',
        tasks(['Primeira ação, com responsável e prazo', 'Segunda ação', 'Terceira ação']),
      ].join(''),
  },
  {
    id: 'letter',
    name: 'Carta',
    desc: 'Local e data, destinatário, saudação, corpo e assinatura.',
    icon: 'Mail',
    settings: { font: 'Lora', size: 16, page: page({ margins: [30, 25, 25, 25] }) },
    html: () =>
      [
        P(`Cidade, ${new Date().toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' })}.`, 'right'),
        blank,
        P('À<br>Nome do destinatário<br>Cargo · Empresa<br>Endereço'),
        blank,
        P('<strong>Assunto:</strong> escreva aqui o assunto da carta'),
        blank,
        P('Prezado(a) Sr.(a) Nome,'),
        P('Primeiro parágrafo: diga quem você é e por que está escrevendo.', 'justify'),
        P('Segundo parágrafo: desenvolva o assunto com os detalhes necessários.', 'justify'),
        P('Terceiro parágrafo: conclua com o que você espera como resposta ou próximo passo.', 'justify'),
        blank,
        P('Atenciosamente,'),
        blank,
        blank,
        P('______________________________<br>Seu nome<br>Telefone · e-mail'),
      ].join(''),
  },
  {
    id: 'cv',
    name: 'Currículo',
    desc: 'Nome em destaque, contato, resumo, experiência, formação e habilidades.',
    icon: 'IdCard',
    settings: { font: 'Inter', size: 14, page: page({ margins: [18, 20, 18, 20] }) },
    html: () =>
      [
        '<h1>Seu Nome Completo</h1>',
        P('Cargo pretendido · Cidade, UF · (11) 90000-0000 · voce@email.com · linkedin.com/in/voce'),
        '<h2>Resumo</h2>',
        P('Duas ou três frases sobre sua experiência, seus pontos fortes e o que você procura.'),
        '<h2>Experiência</h2>',
        '<h3>Cargo · Empresa</h3>',
        P('<em>mês/ano – atual · Cidade</em>'),
        '<ul><li><p>Resultado que você entregou, com número se possível.</p></li><li><p>Responsabilidade principal.</p></li></ul>',
        '<h3>Cargo anterior · Empresa</h3>',
        P('<em>mês/ano – mês/ano</em>'),
        '<ul><li><p>Conquista ou projeto relevante.</p></li></ul>',
        '<h2>Formação</h2>',
        P('<strong>Curso</strong> · Instituição · ano de conclusão'),
        '<h2>Habilidades</h2>',
        '<ul><li><p>Habilidade técnica</p></li><li><p>Ferramenta</p></li><li><p>Competência</p></li></ul>',
        '<h2>Idiomas</h2>',
        P('Inglês: avançado · Espanhol: intermediário'),
      ].join(''),
  },
  {
    id: 'minutes',
    name: 'Ata de reunião',
    desc: 'Data, participantes, pauta, decisões e tarefas com responsáveis.',
    icon: 'Users',
    settings: { font: 'Nunito', size: 15, page: page({ footer: { text: 'Ata de reunião', align: 'left' }, num: 'footer-right' }) },
    html: () =>
      [
        '<h1>Ata de reunião</h1>',
        P(`<strong>Data:</strong> ${new Date().toLocaleDateString('pt-BR')} · <strong>Horário:</strong> 10h–11h · <strong>Local:</strong> sala / link`),
        P('<strong>Participantes:</strong> Nome 1, Nome 2, Nome 3'),
        '<h2>Pauta</h2>',
        '<ol><li><p>Primeiro assunto</p></li><li><p>Segundo assunto</p></li><li><p>Outros</p></li></ol>',
        '<h2>Discussão</h2>',
        P('Resumo do que foi conversado em cada ponto da pauta.'),
        '<h2>Decisões</h2>',
        '<ul><li><p>Decisão tomada</p></li></ul>',
        '<h2>Tarefas</h2>',
        tasks(['Tarefa — responsável — prazo', 'Tarefa — responsável — prazo']),
        '<h2>Próxima reunião</h2>',
        P('Data e assuntos previstos.'),
      ].join(''),
  },
  {
    id: 'article',
    name: 'Artigo ou ensaio',
    desc: 'Título, linha fina, texto corrido em duas colunas e notas.',
    icon: 'Newspaper',
    settings: { font: 'Literata', size: 16, page: page({ cols: 2, colGap: 8, num: 'footer-center' }) },
    html: () =>
      [
        '<h1>Título do artigo</h1>',
        P('<em>Uma linha fina que resume a ideia central do texto em uma frase.</em>'),
        P('<strong>Por Seu Nome</strong>'),
        P(`Comece com um parágrafo que prenda a atenção do leitor.${fn('Notas de rodapé vão para o final no PDF e para o pé da página no Word.')}`, 'justify'),
        '<h2>Primeira parte</h2>',
        P('Desenvolva o argumento com exemplos e dados.', 'justify'),
        '<blockquote><p>Uma citação marcante ajuda a quebrar o ritmo do texto.</p></blockquote>',
        '<h2>Conclusão</h2>',
        P('Feche retomando a ideia principal.', 'justify'),
      ].join(''),
  },
];

/** Picks a template; resolves with it (html and settings) or null. */
export async function templateDialog() {
  let chosen = null;
  const grid = h('div.tpl-grid');
  const pick = (t, el) => {
    chosen = t;
    grid.querySelectorAll('.tpl-card').forEach((c) => c.classList.toggle('on', c === el));
  };
  for (const t of TEMPLATES) {
    const p = t.settings.page;
    const m = p.margins;
    const sheet = h('div.tpl-sheet', { html: t.html(), style: { padding: `${m[0] * 3.78}px ${m[1] * 3.78}px 0 ${m[3] * 3.78}px`, fontFamily: `'${t.settings.font}', Georgia, serif`, fontSize: t.settings.size + 'px', columnCount: p.cols > 1 ? p.cols : '' } });
    sheet.querySelectorAll('[data-toc]').forEach((d) => (d.innerHTML = '<b style="font-size:1.3em">Sumário</b><div style="border-bottom:2px dotted #bbb;margin:.6em 0;height:.6em"></div><div style="border-bottom:2px dotted #bbb;margin:.6em 0 .6em 1em;height:.6em"></div>'));
    const card = h('button.tpl-card', { type: 'button', title: t.desc }, h('div.tpl-thumb', {}, sheet), h('div.tpl-meta', {}, h('b', {}, icon(t.icon), t.name), h('small', {}, t.desc)));
    card.addEventListener('click', () => pick(t, card));
    card.addEventListener('dblclick', () => (pick(t, card), grid.closest('.modal')?.querySelector('.modal-foot .btn.coral')?.click()));
    grid.append(card);
  }
  const r = await modal({ title: 'Novo a partir de um modelo', icon: 'LayoutTemplate', body: grid, wide: true, actions: [{ label: 'Cancelar', value: null }, { label: 'Usar modelo', value: 'ok', primary: true }] });
  if (r !== 'ok' || !chosen) return null;
  return { name: chosen.name, html: chosen.html(), settings: JSON.parse(JSON.stringify(chosen.settings)) };
}
