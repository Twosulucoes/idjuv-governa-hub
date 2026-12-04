// Relatórios do PCA (entrega 2): monta as linhas do PDF e das planilhas a partir dos itens ativos, com os nomes do
// setor, da ação, da fonte, da natureza e do catálogo já resolvidos. Funções puras: a tela busca os dados e chama
// estas funções; o PDF (`compras-pca`) e as planilhas usam o mesmo resultado.
//
// Planilha do PNCP: o PNCP não tem carga de PCA por planilha; a publicação é pela API (Manual de Integração do PNCP,
// 9.1 "Inserir Plano de Contratação" e 9.8 "Inserir Itens"). A aba "PNCP" traz uma coluna por campo do item da API,
// com o nome exato do campo, para quem publica (no portal ou por integração) copiar sem redigitar.

export const MESES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

export interface ClassificadorNome {
  id: string;
  codigo: string;
  nome: string;
}

/** Item do PCA como vem do banco (só os campos usados aqui). */
export interface ItemPcaBase {
  numero_sei: string;
  setor_id: string | null;
  tipo: string;
  codigo_pdm: number | null;
  codigo_servico: number | null;
  codigo_item: number | null;
  descricao: string;
  unidade_fornecimento: string;
  quantidade: number | string;
  valor_unitario: number | string;
  valor_total: number | string | null;
  mes_desejado: number;
  prioridade: string;
  acao_id: string;
  fonte_recurso_id: string;
  natureza_despesa_id: string | null;
  justificativa: string | null;
  origem: string;
  situacao: string;
}

export interface PdmCatalogoBase {
  codigo_pdm: number;
  nome_pdm: string;
  codigo_classe: number;
  nome_classe: string;
  codigo_grupo: number;
  nome_grupo: string;
}

export interface ServicoCatalogoBase {
  codigo_servico: number;
  nome_servico: string;
  codigo_classe: number | null;
  nome_classe: string | null;
  codigo_grupo: number | null;
  nome_grupo: string | null;
  codigo_divisao: number | null;
  nome_divisao: string | null;
  codigo_secao: number;
  nome_secao: string;
}

export interface ContextoRelatorioPca {
  setores: { id: string; nome: string; sigla: string | null }[];
  acoes: ClassificadorNome[];
  fontes: ClassificadorNome[];
  naturezas: ClassificadorNome[];
  pdms: PdmCatalogoBase[];
  servicos: ServicoCatalogoBase[];
  /** Itens de material do CATMAT já gravados (código → descrição). */
  itensMaterial: { codigo_item: number; descricao: string }[];
}

export interface ItemRelatorioPca {
  numero: number;
  numeroSei: string;
  setor: string;
  setorSigla: string;
  tipo: 'material' | 'servico';
  /** "CATMAT PDM 1234" ou "CATSER 5678". */
  catalogo: string;
  nomeCatalogo: string;
  /** Grupo do material ou seção do serviço (o mesmo da aba Itens). */
  grupo: string;
  /** Classe do material ou grupo do serviço (classificação superior do PNCP). */
  classeCodigo: string;
  classeNome: string;
  codigoPdm: number | null;
  codigoItem: number | null;
  descricaoItemCatalogo: string;
  descricao: string;
  unidade: string;
  quantidade: number;
  valorUnitario: number;
  valorTotal: number;
  mes: number;
  prioridade: string;
  acao: string;
  fonte: string;
  natureza: string;
  justificativa: string;
  origem: string;
}

export interface GrupoResumoPca {
  rotulo: string;
  itens: number;
  total: number;
}

const centavos = (v: number | string | null | undefined) => Math.round(Number(v ?? 0) * 100) || 0;
const rotulo = (c: ClassificadorNome | undefined) => (c ? `${c.codigo} – ${c.nome}` : 'Não informado');

export const PRIORIDADE_PCA: Record<string, string> = { alta: 'Alta', media: 'Média', baixa: 'Baixa' };
export const ORIGEM_PCA: Record<string, string> = { dfd: 'DFD do SEI', sugestao_aceita: 'Sugestão aceita' };

/** Itens ativos, numerados na ordem do cronograma (mês, depois descrição), com os nomes resolvidos. */
export function montarItensRelatorio(itens: ItemPcaBase[], ctx: ContextoRelatorioPca): ItemRelatorioPca[] {
  const porId = <T extends { id: string }>(lista: T[]) => new Map(lista.map((x) => [x.id, x]));
  const setores = porId(ctx.setores);
  const acoes = porId(ctx.acoes);
  const fontes = porId(ctx.fontes);
  const naturezas = porId(ctx.naturezas);
  const pdms = new Map(ctx.pdms.map((p) => [p.codigo_pdm, p]));
  const servicos = new Map(ctx.servicos.map((s) => [s.codigo_servico, s]));
  const itensMaterial = new Map(ctx.itensMaterial.map((i) => [i.codigo_item, i.descricao]));

  return itens
    .filter((i) => i.situacao === 'ativo')
    .map((i) => {
      const setor = i.setor_id ? setores.get(i.setor_id) : undefined;
      const material = i.tipo === 'material';
      const pdm = material && i.codigo_pdm ? pdms.get(i.codigo_pdm) : undefined;
      const serv = !material && i.codigo_servico ? servicos.get(i.codigo_servico) : undefined;
      // serviço: grupo; sem grupo, a classe, a divisão ou a seção (nem todo serviço do CATSER tem todos os níveis)
      const superiorServico = serv
        ? [
            [serv.codigo_grupo, serv.nome_grupo],
            [serv.codigo_classe, serv.nome_classe],
            [serv.codigo_divisao, serv.nome_divisao],
            [serv.codigo_secao, serv.nome_secao],
          ].find(([c, n]) => c != null && n)
        : undefined;
      const quantidade = Number(i.quantidade) || 0;
      const valorUnitario = centavos(i.valor_unitario) / 100;
      const valorTotal = (i.valor_total == null ? Math.round(quantidade * valorUnitario * 100) : centavos(i.valor_total)) / 100;
      return {
        numero: 0,
        numeroSei: i.numero_sei,
        setor: setor?.nome ?? 'Não informado',
        setorSigla: setor ? setor.sigla || setor.nome : 'Não informado',
        tipo: material ? ('material' as const) : ('servico' as const),
        catalogo: material ? `CATMAT PDM ${i.codigo_pdm ?? '—'}` : `CATSER ${i.codigo_servico ?? '—'}`,
        nomeCatalogo: (material ? pdm?.nome_pdm : serv?.nome_servico) ?? '',
        grupo: (material ? pdm?.nome_grupo : serv?.nome_secao) ?? 'Sem grupo do catálogo',
        classeCodigo: material ? (pdm ? String(pdm.codigo_classe) : '') : superiorServico ? String(superiorServico[0]) : '',
        classeNome: material ? (pdm?.nome_classe ?? '') : superiorServico ? String(superiorServico[1]) : '',
        codigoPdm: material ? i.codigo_pdm : null,
        codigoItem: material ? i.codigo_item : i.codigo_servico,
        descricaoItemCatalogo: material
          ? (i.codigo_item ? itensMaterial.get(i.codigo_item) ?? '' : '')
          : (serv?.nome_servico ?? ''),
        descricao: i.descricao.trim(),
        unidade: i.unidade_fornecimento.trim(),
        quantidade,
        valorUnitario,
        valorTotal,
        mes: i.mes_desejado,
        prioridade: PRIORIDADE_PCA[i.prioridade] ?? i.prioridade,
        acao: rotulo(acoes.get(i.acao_id)),
        fonte: rotulo(fontes.get(i.fonte_recurso_id)),
        natureza: i.natureza_despesa_id ? rotulo(naturezas.get(i.natureza_despesa_id)) : 'Não informada',
        justificativa: i.justificativa?.trim() ?? '',
        origem: ORIGEM_PCA[i.origem] ?? i.origem,
      };
    })
    .sort((a, b) => a.mes - b.mes || a.descricao.localeCompare(b.descricao, 'pt-BR') || a.numeroSei.localeCompare(b.numeroSei))
    .map((i, k) => ({ ...i, numero: k + 1 }));
}

export type AgrupamentoPca = 'setor' | 'fonte' | 'acao' | 'mes' | 'grupo' | 'prioridade';

const CHAVE_AGRUPAMENTO: Record<AgrupamentoPca, (i: ItemRelatorioPca) => string> = {
  setor: (i) => i.setor,
  fonte: (i) => i.fonte,
  acao: (i) => i.acao,
  mes: (i) => String(i.mes),
  grupo: (i) => i.grupo,
  prioridade: (i) => i.prioridade,
};

/**
 * Quantidade e total por setor, fonte, ação, mês, grupo do catálogo ou prioridade. O cronograma (mês) sai de janeiro a
 * dezembro, com os 12 meses mesmo sem item; os demais, do maior total para o menor.
 */
export function agruparItensPca(itens: ItemRelatorioPca[], por: AgrupamentoPca): GrupoResumoPca[] {
  const mapa = new Map<string, { itens: number; total: number }>();
  if (por === 'mes') for (let m = 1; m <= 12; m++) mapa.set(String(m), { itens: 0, total: 0 });
  for (const i of itens) {
    const chave = CHAVE_AGRUPAMENTO[por](i);
    const g = mapa.get(chave) ?? { itens: 0, total: 0 };
    g.itens += 1;
    g.total += centavos(i.valorTotal);
    mapa.set(chave, g);
  }
  const grupos = [...mapa].map(([chave, g]) => ({
    chave,
    rotulo: por === 'mes' ? MESES[Number(chave) - 1] ?? chave : chave,
    itens: g.itens,
    total: g.total / 100,
  }));
  if (por === 'mes') grupos.sort((a, b) => Number(a.chave) - Number(b.chave));
  else grupos.sort((a, b) => b.total - a.total || a.rotulo.localeCompare(b.rotulo, 'pt-BR'));
  return grupos.map(({ rotulo: r, itens: n, total }) => ({ rotulo: r, itens: n, total }));
}

export function totalItensPca(itens: ItemRelatorioPca[]): number {
  return itens.reduce((s, i) => s + centavos(i.valorTotal), 0) / 100;
}

// ------------------------------------------------------------------------------------------------- planilhas (xlsx)

export type CelulaPlanilha = string | number | null;

export interface AbaPlanilha {
  nome: string;
  linhas: CelulaPlanilha[][];
  /** Índices das colunas em R$ (formato aplicado abaixo do cabeçalho). */
  colunasMoeda: number[];
}

const CABECALHO_GERAL = [
  'Nº', 'Processo SEI (DFD)', 'Setor requisitante', 'Tipo', 'Catálogo', 'Nome no catálogo', 'Grupo do catálogo',
  'Descrição', 'Unidade', 'Quantidade', 'Valor unitário (R$)', 'Valor total (R$)', 'Mês desejado', 'Prioridade',
  'Ação orçamentária', 'Fonte de recurso', 'Natureza de despesa', 'Justificativa', 'Origem',
];

function linhaGeral(i: ItemRelatorioPca): CelulaPlanilha[] {
  return [
    i.numero, i.numeroSei, i.setor, i.tipo === 'material' ? 'Material' : 'Serviço', i.catalogo, i.nomeCatalogo, i.grupo,
    i.descricao, i.unidade, i.quantidade, i.valorUnitario, i.valorTotal, MESES[i.mes - 1] ?? String(i.mes), i.prioridade,
    i.acao, i.fonte, i.natureza, i.justificativa, i.origem,
  ];
}

function abaResumo(nome: string, titulo: string, grupos: GrupoResumoPca[], total: number): AbaPlanilha {
  return {
    nome,
    linhas: [
      [titulo, 'Itens', 'Valor (R$)', '% do PCA'],
      ...grupos.map((g) => [g.rotulo, g.itens, g.total, total > 0 ? Math.round((g.total / total) * 10000) / 100 : 0]),
      ['Total', grupos.reduce((s, g) => s + g.itens, 0), total, total > 0 ? 100 : 0],
    ],
    colunasMoeda: [2],
  };
}

/**
 * Planilha completa do PCA: itens (geral), resumos por setor, fonte, mês e grupo do catálogo, e a aba do PNCP.
 */
export function montarPlanilhaPca(exercicio: number, itens: ItemRelatorioPca[]): AbaPlanilha[] {
  const total = totalItensPca(itens);
  return [
    { nome: 'Itens', linhas: [CABECALHO_GERAL, ...itens.map(linhaGeral)], colunasMoeda: [10, 11] },
    abaResumo('Por setor', 'Setor requisitante', agruparItensPca(itens, 'setor'), total),
    abaResumo('Por fonte', 'Fonte de recurso', agruparItensPca(itens, 'fonte'), total),
    abaResumo('Por mês', `Mês desejado (${exercicio})`, agruparItensPca(itens, 'mes'), total),
    abaResumo('Por grupo', 'Grupo do catálogo', agruparItensPca(itens, 'grupo'), total),
    ...montarPlanilhaPncp(exercicio, itens),
  ];
}

// --------------------------------------------------------------------------------------------------------- PNCP

/** Campos do item do PCA na API do PNCP (Manual de Integração, 9.1.4 e 9.8.4), na ordem do manual. */
export const COLUNAS_PNCP = [
  'numeroItem', 'categoriaItemPca', 'catalogo', 'classificacaoCatalogo', 'classificacaoSuperiorCodigo',
  'classificacaoSuperiorNome', 'pdmCodigo', 'pdmDescricao', 'codigoItem', 'descricao', 'unidadeFornecimento',
  'quantidade', 'valorUnitario', 'valorTotal', 'valorOrcamentoExercicio', 'dataDesejada', 'unidadeRequisitante',
  'grupoContratacaoCodigo', 'grupoContratacaoNome',
] as const;

/** Tabela de domínio "Categoria do item do PCA" do PNCP (GET /v1/categoriaItemPcas): só usamos 1 e 2. */
export const CATEGORIA_ITEM_PCA_PNCP = { material: 1, servico: 2 } as const;
/** Tabela de domínio "Catálogo" do PNCP: 1 = Catálogo do Compras.gov.br (CATMAT/CATSER). */
export const CATALOGO_COMPRAS_GOV_PNCP = 1;

export type LinhaPncp = Record<(typeof COLUNAS_PNCP)[number], string | number>;

const limitar = (t: string, n: number) => (t.length > n ? t.slice(0, n) : t);

/**
 * Uma linha por item, com os campos da API do PNCP. Premissas: categoria pelo tipo do item (1 Material, 2 Serviço);
 * catálogo 1 (Compras.gov.br); classificação superior = classe do material ou grupo do serviço; código do item = item do
 * CATMAT (ou vazio, quando só o PDM foi escolhido) ou o código do CATSER; valor do orçamento do exercício = valor total;
 * data desejada = dia 1º do mês desejado; contratação futura agrupada pelo processo SEI do DFD.
 */
export function linhasPncp(exercicio: number, itens: ItemRelatorioPca[]): LinhaPncp[] {
  return itens.map((i) => ({
    numeroItem: i.numero,
    categoriaItemPca: CATEGORIA_ITEM_PCA_PNCP[i.tipo],
    catalogo: CATALOGO_COMPRAS_GOV_PNCP,
    classificacaoCatalogo: i.tipo === 'material' ? 1 : 2,
    classificacaoSuperiorCodigo: i.classeCodigo,
    classificacaoSuperiorNome: limitar(i.classeNome, 255),
    pdmCodigo: i.codigoPdm != null ? String(i.codigoPdm) : '',
    pdmDescricao: i.tipo === 'material' ? limitar(i.nomeCatalogo, 255) : '',
    codigoItem: i.codigoItem != null ? String(i.codigoItem) : '',
    descricao: limitar(i.descricaoItemCatalogo ? `${i.descricaoItemCatalogo} — ${i.descricao}` : i.descricao, 2048),
    unidadeFornecimento: limitar(i.unidade, 255),
    quantidade: i.quantidade,
    valorUnitario: i.valorUnitario,
    valorTotal: i.valorTotal,
    valorOrcamentoExercicio: i.valorTotal,
    dataDesejada: `${exercicio}-${String(i.mes).padStart(2, '0')}-01`,
    unidadeRequisitante: limitar(i.setor, 255),
    grupoContratacaoCodigo: limitar(i.numeroSei, 100),
    grupoContratacaoNome: limitar(`Processo SEI ${i.numeroSei}`, 255),
  }));
}

/** O que falta em cada linha para o PNCP aceitar (campos obrigatórios vazios). */
export function pendenciasPncp(linhas: LinhaPncp[]): string[] {
  const pend: string[] = [];
  for (const l of linhas) {
    const faltam: string[] = [];
    if (!l.classificacaoSuperiorCodigo || !l.classificacaoSuperiorNome) faltam.push('classe do catálogo (atualize o catálogo)');
    if (!l.unidadeFornecimento) faltam.push('unidade de fornecimento');
    if (faltam.length) pend.push(`Item ${l.numeroItem}: falta ${faltam.join(' e ')}.`);
  }
  return pend;
}

const LEIA_ME_PNCP = [
  'Como usar esta aba',
  'O PNCP recebe o PCA pela API (Manual de Integração do PNCP, 9.1 "Inserir Plano de Contratação" e 9.8 "Inserir Itens"), não por upload de planilha.',
  'Cada coluna da aba "PNCP" tem o nome exato do campo do item na API, para quem publica (no portal usado pelo órgão ou por integração) copiar sem redigitar.',
  'categoriaItemPca: 1 = Material, 2 = Serviço. catalogo: 1 = Catálogo do Compras.gov.br. classificacaoCatalogo: 1 = Material, 2 = Serviço.',
  'classificacaoSuperior: classe do material (CATMAT) ou grupo do serviço (CATSER). codigoItem: item do CATMAT ou código do CATSER.',
  'dataDesejada: dia 1º do mês desejado. valorOrcamentoExercicio: igual ao valor total. grupoContratacao: o processo SEI do DFD.',
  'Itens de obras, engenharia ou TIC saem como Material ou Serviço; troque a categoria aqui se for o caso (3 Obra, 4 Serviços de Engenharia, 5 Soluções de TIC, 8 Obras e Serviços de Engenharia).',
];

/** Abas "PNCP" (uma coluna por campo da API) e "Leia-me PNCP". */
export function montarPlanilhaPncp(exercicio: number, itens: ItemRelatorioPca[]): AbaPlanilha[] {
  const linhas = linhasPncp(exercicio, itens);
  const pend = pendenciasPncp(linhas);
  return [
    {
      nome: 'PNCP',
      linhas: [[...COLUNAS_PNCP], ...linhas.map((l) => COLUNAS_PNCP.map((c) => l[c]))],
      colunasMoeda: [12, 13, 14],
    },
    {
      nome: 'Leia-me PNCP',
      linhas: [
        ...LEIA_ME_PNCP.map((t) => [t]),
        [`anoPca: ${exercicio}. Itens: ${linhas.length}.`],
        ...(pend.length ? [['Pendências antes de publicar'], ...pend.map((p) => [p])] : [['Nenhuma pendência nos campos obrigatórios.']]),
      ],
      colunasMoeda: [],
    },
  ];
}
