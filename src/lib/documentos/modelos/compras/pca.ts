import { agruparItensPca, MESES, totalItensPca, type GrupoResumoPca, type ItemRelatorioPca } from '@/lib/pca/relatorios';
import { dataBR, moedaBR, precoBR, quantidadeBR } from '@/lib/compras/relatorioPesquisaPrecos';
import { camposChaveValor, paragrafo, secao, tabela, type ColunaTabela } from '../../blocos';
import type { Bloco, DocumentoModelo } from '../../tipos';

/**
 * Relatório do PCA (Plano de Contratações Anual, Lei 14.133/2021, art. 12, VII): identificação, orçamento por ação ×
 * fonte (teto da PLOA ou do QDD contra o planejado), resumos por fonte, setor e grupo do catálogo, cronograma por mês e a
 * lista dos itens. É relatório: a aprovação do PCA é ato da presidência no SEI.
 */

export interface LinhaOrcamentoRelatorio {
  acao: string;
  fonte: string;
  teto: number;
  planejado: number;
  diferenca: number;
}

export interface DadosRelatorioPca {
  exercicio: number;
  situacao: string;
  processoSei?: string | null;
  /** AAAA-MM-DD */
  dataAprovacao?: string | null;
  dataPublicacaoPncp?: string | null;
  /** "PLOA (digitado por Compras)" ou "QDD do exercício". */
  origemTeto?: string;
  orcamento: LinhaOrcamentoRelatorio[];
  itens: ItemRelatorioPca[];
}

const COLUNAS_RESUMO = (titulo: string): ColunaTabela[] => [
  { chave: 'rotulo', titulo, peso: 8 },
  { chave: 'itens', titulo: 'Itens', peso: 1, alinhamento: 'direita' },
  { chave: 'total', titulo: 'Valor', peso: 3, alinhamento: 'direita' },
  { chave: 'pct', titulo: '% do PCA', peso: 2, alinhamento: 'direita' },
];

const COLUNAS_ORCAMENTO: ColunaTabela[] = [
  { chave: 'acao', titulo: 'Ação orçamentária', peso: 6 },
  { chave: 'fonte', titulo: 'Fonte de recurso', peso: 6 },
  { chave: 'teto', titulo: 'Teto', peso: 3, alinhamento: 'direita' },
  { chave: 'planejado', titulo: 'Planejado', peso: 3, alinhamento: 'direita' },
  { chave: 'diferenca', titulo: 'Sobra (falta)', peso: 3, alinhamento: 'direita' },
];

const COLUNAS_ITENS: ColunaTabela[] = [
  { chave: 'n', titulo: 'Nº', peso: 1 },
  { chave: 'sei', titulo: 'Processo SEI', peso: 4 },
  { chave: 'setor', titulo: 'Setor', peso: 2 },
  { chave: 'descricao', titulo: 'Item e catálogo', peso: 9 },
  { chave: 'unidade', titulo: 'Unid.', peso: 2 },
  { chave: 'quantidade', titulo: 'Qtd.', peso: 2, alinhamento: 'direita' },
  { chave: 'unitario', titulo: 'Valor unit.', peso: 3, alinhamento: 'direita' },
  { chave: 'total', titulo: 'Valor total', peso: 3, alinhamento: 'direita' },
  { chave: 'mes', titulo: 'Mês', peso: 2 },
  { chave: 'prioridade', titulo: 'Prior.', peso: 2 },
  { chave: 'fonte', titulo: 'Fonte', peso: 4 },
];

const pctBR = (parte: number, total: number) =>
  total > 0 ? `${new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format((parte / total) * 100)}%` : '—';

const diferencaBR = (v: number) => (v < 0 ? `(${moedaBR(-v)})` : moedaBR(v));

function resumo(titulo: string, coluna: string, grupos: GrupoResumoPca[], total: number): Bloco[] {
  return [
    secao({ texto: titulo }),
    tabela({
      colunas: COLUNAS_RESUMO(coluna),
      linhas: grupos.map((g) => ({ rotulo: g.rotulo, itens: String(g.itens), total: moedaBR(g.total), pct: pctBR(g.total, total) })),
      totais: { rotulo: 'TOTAL', itens: String(grupos.reduce((s, g) => s + g.itens, 0)), total: moedaBR(total), pct: total > 0 ? '100,0%' : '—' },
    }),
  ];
}

export const relatorioPca: DocumentoModelo<DadosRelatorioPca> = {
  tipo: 'compras-pca',
  familia: 'relatorio',
  orientacao: 'paisagem',
  titulo: (d) => `Plano de Contratações Anual ${d.exercicio}`,
  subtitulo: (d) => `Situação: ${d.situacao}${d.processoSei ? ` · processo SEI ${d.processoSei}` : ''}`,
  nomeArquivo: (d) => `pca-${d.exercicio}.pdf`,
  blocos: (d) => {
    const total = totalItensPca(d.itens);
    const setores = new Set(d.itens.map((i) => i.setor)).size;
    const teto = d.orcamento.reduce((s, l) => s + Math.round(l.teto * 100), 0) / 100;
    const blocos: Bloco[] = [
      camposChaveValor({
        colunas: 3,
        campos: [
          { rotulo: 'Exercício', valor: String(d.exercicio) },
          { rotulo: 'Situação', valor: d.situacao },
          { rotulo: 'Processo SEI', valor: d.processoSei?.trim() || 'não informado' },
          { rotulo: 'Data da aprovação', valor: d.dataAprovacao ? dataBR(d.dataAprovacao) : 'não aprovado' },
          { rotulo: 'Publicação no PNCP', valor: d.dataPublicacaoPncp ? dataBR(d.dataPublicacaoPncp) : 'não publicado' },
          { rotulo: 'Itens', valor: `${d.itens.length} de ${setores} setor(es)` },
          { rotulo: 'Valor total planejado', valor: moedaBR(total) },
          { rotulo: 'Teto orçamentário', valor: d.orcamento.length ? `${moedaBR(teto)}${d.origemTeto ? ` (${d.origemTeto})` : ''}` : 'não informado' },
          { rotulo: 'Sobra (falta)', valor: d.orcamento.length ? diferencaBR(teto - total) : '—' },
        ],
      }),
      paragrafo({
        texto: 'Relatório gerado pelo sistema a partir dos DFDs lançados por Compras. A aprovação do PCA é ato da '
          + 'presidência no SEI (Lei nº 14.133/2021, art. 12, VII); este documento não substitui o ato.',
      }),
      secao({ texto: 'Orçamento por ação e fonte' }),
    ];
    if (!d.orcamento.length) {
      blocos.push(paragrafo({ texto: 'Nenhum teto informado.' }));
    } else {
      const planejado = d.orcamento.reduce((s, l) => s + Math.round(l.planejado * 100), 0) / 100;
      blocos.push(tabela({
        colunas: COLUNAS_ORCAMENTO,
        linhas: d.orcamento.map((l) => ({
          acao: l.acao, fonte: l.fonte, teto: moedaBR(l.teto), planejado: moedaBR(l.planejado), diferenca: diferencaBR(l.diferenca),
        })),
        totais: { acao: 'TOTAL', teto: moedaBR(teto), planejado: moedaBR(planejado), diferenca: diferencaBR(teto - planejado) },
      }));
      const estouradas = d.orcamento.filter((l) => l.diferenca < 0).length;
      if (estouradas) blocos.push(paragrafo({ texto: `Atenção: ${estouradas} combinação(ões) de ação e fonte passam do teto.`, negrito: true }));
    }
    blocos.push(
      ...resumo('Resumo por fonte de recurso', 'Fonte de recurso', agruparItensPca(d.itens, 'fonte'), total),
      ...resumo('Resumo por setor requisitante', 'Setor', agruparItensPca(d.itens, 'setor'), total),
      ...resumo('Resumo por grupo do catálogo', 'Grupo do catálogo (CATMAT/CATSER)', agruparItensPca(d.itens, 'grupo'), total),
      ...resumo(`Cronograma por mês (${d.exercicio})`, 'Mês desejado', agruparItensPca(d.itens, 'mes'), total),
      secao({ texto: 'Itens do PCA' }),
    );
    blocos.push(d.itens.length === 0
      ? paragrafo({ texto: 'Nenhum item no PCA.' })
      : tabela({
          colunas: COLUNAS_ITENS,
          linhas: d.itens.map((i) => ({
            n: String(i.numero),
            sei: i.numeroSei,
            setor: i.setorSigla,
            descricao: `${i.descricao} · ${i.catalogo}${i.nomeCatalogo ? ` (${i.nomeCatalogo})` : ''}`,
            unidade: i.unidade,
            quantidade: quantidadeBR(i.quantidade),
            unitario: precoBR(i.valorUnitario),
            total: moedaBR(i.valorTotal),
            mes: MESES[i.mes - 1]?.slice(0, 3) ?? String(i.mes),
            prioridade: i.prioridade,
            fonte: i.fonte,
          })),
          totais: { descricao: 'TOTAL', total: moedaBR(total) },
        }));
    return blocos;
  },
};
