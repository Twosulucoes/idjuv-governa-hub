import { describe, expect, it } from 'vitest';
import {
  agruparItensPca, COLUNAS_PNCP, linhasPncp, montarItensRelatorio, montarPlanilhaPca, pendenciasPncp, totalItensPca,
  type ContextoRelatorioPca, type ItemPcaBase,
} from './relatorios';

const contextoPcaTeste: ContextoRelatorioPca = {
  setores: [{ id: 's1', nome: 'Diretoria de Esporte', sigla: 'DIESP' }, { id: 's2', nome: 'Gabinete', sigla: null }],
  acoes: [{ id: 'a1', codigo: '2001', nome: 'Manutenção' }],
  fontes: [{ id: 'f1', codigo: '500', nome: 'Recursos ordinários' }, { id: 'f2', codigo: '700', nome: 'Convênio' }],
  naturezas: [{ id: 'n1', codigo: '3.3.90.30', nome: 'Material de consumo' }],
  pdms: [{ codigo_pdm: 100, nome_pdm: 'BOLA', codigo_classe: 7810, nome_classe: 'ARTIGOS ESPORTIVOS', codigo_grupo: 78, nome_grupo: 'EQUIPAMENTOS ESPORTIVOS' }],
  servicos: [{
    codigo_servico: 5000, nome_servico: 'LIMPEZA', codigo_classe: null, nome_classe: null, codigo_grupo: 851, nome_grupo: 'SERVIÇOS DE LIMPEZA',
    codigo_divisao: 85, nome_divisao: 'Serviços prediais', codigo_secao: 8, nome_secao: 'SERVIÇOS GERAIS',
  }],
  itensMaterial: [{ codigo_item: 447001, descricao: 'Bola futebol campo, couro' }],
};

const base: ItemPcaBase = {
  numero_sei: '00000.000001/2026-01', setor_id: 's1', tipo: 'material', codigo_pdm: 100, codigo_servico: null, codigo_item: 447001,
  descricao: 'Bola de futebol', unidade_fornecimento: 'Unidade', quantidade: '10', valor_unitario: '97.5', valor_total: '975',
  mes_desejado: 3, prioridade: 'alta', acao_id: 'a1', fonte_recurso_id: 'f1', natureza_despesa_id: 'n1', justificativa: ' Jogos ',
  origem: 'dfd', situacao: 'ativo',
};

const itensPcaTeste: ItemPcaBase[] = [
  base,
  {
    ...base, numero_sei: '00000.000002/2026-02', setor_id: 's2', tipo: 'servico', codigo_pdm: null, codigo_servico: 5000, codigo_item: null,
    descricao: 'Limpeza da sede', unidade_fornecimento: 'Mês', quantidade: 12, valor_unitario: 1000.1, valor_total: 12001.2, mes_desejado: 1,
    prioridade: 'media', fonte_recurso_id: 'f2', natureza_despesa_id: null, justificativa: null, origem: 'sugestao_aceita',
  },
  { ...base, descricao: 'Retirado', situacao: 'excluido' },
];

describe('montarItensRelatorio', () => {
  const itens = montarItensRelatorio(itensPcaTeste, contextoPcaTeste);

  it('só os ativos, numerados pelo mês', () => {
    expect(itens.map((i) => [i.numero, i.descricao, i.mes])).toEqual([[1, 'Limpeza da sede', 1], [2, 'Bola de futebol', 3]]);
  });

  it('resolve setor, classificadores e catálogo', () => {
    const [serv, mat] = itens;
    expect(mat).toMatchObject({
      setor: 'Diretoria de Esporte', setorSigla: 'DIESP', catalogo: 'CATMAT PDM 100', nomeCatalogo: 'BOLA', grupo: 'EQUIPAMENTOS ESPORTIVOS',
      classeCodigo: '7810', classeNome: 'ARTIGOS ESPORTIVOS', codigoItem: 447001, descricaoItemCatalogo: 'Bola futebol campo, couro',
      acao: '2001 – Manutenção', fonte: '500 – Recursos ordinários', natureza: '3.3.90.30 – Material de consumo', prioridade: 'Alta',
      valorUnitario: 97.5, valorTotal: 975, quantidade: 10, justificativa: 'Jogos', origem: 'DFD do SEI',
    });
    expect(serv).toMatchObject({
      setorSigla: 'Gabinete', catalogo: 'CATSER 5000', grupo: 'SERVIÇOS GERAIS', classeCodigo: '851', classeNome: 'SERVIÇOS DE LIMPEZA',
      codigoPdm: null, codigoItem: 5000, natureza: 'Não informada', origem: 'Sugestão aceita',
    });
  });

  it('sem catálogo nem setor, não quebra', () => {
    const [i] = montarItensRelatorio([{ ...base, setor_id: null, codigo_pdm: 999, codigo_item: null }], { ...contextoPcaTeste, pdms: [] });
    expect(i).toMatchObject({ setor: 'Não informado', grupo: 'Sem grupo do catálogo', classeCodigo: '', nomeCatalogo: '' });
  });
});

describe('agruparItensPca e totalItensPca', () => {
  const itens = montarItensRelatorio(itensPcaTeste, contextoPcaTeste);

  it('soma em centavos', () => {
    expect(totalItensPca(itens)).toBe(12976.2);
  });

  it('por fonte, do maior para o menor', () => {
    expect(agruparItensPca(itens, 'fonte')).toEqual([
      { rotulo: '700 – Convênio', itens: 1, total: 12001.2 },
      { rotulo: '500 – Recursos ordinários', itens: 1, total: 975 },
    ]);
  });

  it('por mês, os 12 meses em ordem', () => {
    const meses = agruparItensPca(itens, 'mes');
    expect(meses).toHaveLength(12);
    expect(meses[0]).toEqual({ rotulo: 'Janeiro', itens: 1, total: 12001.2 });
    expect(meses[1]).toEqual({ rotulo: 'Fevereiro', itens: 0, total: 0 });
    expect(meses[2].rotulo).toBe('Março');
  });
});

describe('planilha do PNCP', () => {
  const itens = montarItensRelatorio(itensPcaTeste, contextoPcaTeste);
  const linhas = linhasPncp(2027, itens);

  it('um campo por coluna, com os códigos de domínio do PNCP', () => {
    expect(linhas[1]).toEqual({
      numeroItem: 2, categoriaItemPca: 1, catalogo: 1, classificacaoCatalogo: 1, classificacaoSuperiorCodigo: '7810',
      classificacaoSuperiorNome: 'ARTIGOS ESPORTIVOS', pdmCodigo: '100', pdmDescricao: 'BOLA', codigoItem: '447001',
      descricao: 'Bola futebol campo, couro — Bola de futebol', unidadeFornecimento: 'Unidade', quantidade: 10, valorUnitario: 97.5,
      valorTotal: 975, valorOrcamentoExercicio: 975, dataDesejada: '2027-03-01', unidadeRequisitante: 'Diretoria de Esporte',
      grupoContratacaoCodigo: '00000.000001/2026-01', grupoContratacaoNome: 'Processo SEI 00000.000001/2026-01',
    });
    expect(linhas[0]).toMatchObject({ categoriaItemPca: 2, classificacaoCatalogo: 2, pdmCodigo: '', pdmDescricao: '', codigoItem: '5000', dataDesejada: '2027-01-01' });
    expect(pendenciasPncp(linhas)).toEqual([]);
  });

  it('aponta a classe que falta', () => {
    const sem = linhasPncp(2027, montarItensRelatorio([base], { ...contextoPcaTeste, pdms: [] }));
    expect(pendenciasPncp(sem)).toEqual(['Item 1: falta classe do catálogo (atualize o catálogo).']);
  });

  it('planilha completa: abas, cabeçalhos e totais', () => {
    const abas = montarPlanilhaPca(2027, itens);
    expect(abas.map((a) => a.nome)).toEqual(['Itens', 'Por setor', 'Por fonte', 'Por mês', 'Por grupo', 'PNCP', 'Leia-me PNCP']);
    expect(abas.every((a) => a.nome.length <= 31)).toBe(true);
    expect(abas[0].linhas).toHaveLength(3);
    expect(abas[5].linhas[0]).toEqual([...COLUNAS_PNCP]);
    expect(abas[2].linhas.at(-1)).toEqual(['Total', 2, 12976.2, 100]);
    expect(abas[3].linhas).toHaveLength(14);
    expect(JSON.stringify(abas)).not.toMatch(/undefined|NaN/);
  });
});
