// Dados fictícios do relatório do PCA (compras-pca).
import { montarItensRelatorio, type ContextoRelatorioPca, type ItemPcaBase } from '@/lib/pca/relatorios';
import type { DadosRelatorioPca } from '../modelos/compras/pca';

const contexto: ContextoRelatorioPca = {
  setores: [{ id: 's1', nome: 'Diretoria de Esporte', sigla: 'DIESP' }, { id: 's2', nome: 'Gabinete', sigla: 'GAB' }],
  acoes: [{ id: 'a1', codigo: '2001', nome: 'Manutenção administrativa' }],
  fontes: [{ id: 'f1', codigo: '500', nome: 'Recursos ordinários' }, { id: 'f2', codigo: '700', nome: 'Convênio federal' }],
  naturezas: [{ id: 'n1', codigo: '3.3.90.30', nome: 'Material de consumo' }],
  pdms: [{ codigo_pdm: 100, nome_pdm: 'BOLA', codigo_classe: 7810, nome_classe: 'ARTIGOS ESPORTIVOS', codigo_grupo: 78, nome_grupo: 'EQUIPAMENTOS ESPORTIVOS' }],
  servicos: [{
    codigo_servico: 5000, nome_servico: 'LIMPEZA', codigo_classe: null, nome_classe: null, codigo_grupo: 851, nome_grupo: 'SERVIÇOS DE LIMPEZA',
    codigo_divisao: null, nome_divisao: null, codigo_secao: 8, nome_secao: 'SERVIÇOS GERAIS',
  }],
  itensMaterial: [],
};

function item(k: number): ItemPcaBase {
  const servico = k % 3 === 0;
  return {
    numero_sei: `00000.${String(k).padStart(6, '0')}/2026-01`, setor_id: k % 2 ? 's1' : 's2', tipo: servico ? 'servico' : 'material',
    codigo_pdm: servico ? null : 100, codigo_servico: servico ? 5000 : null, codigo_item: null,
    descricao: servico ? `Serviço de limpeza ${k}` : `Bola de futebol de campo ${k}`, unidade_fornecimento: servico ? 'Mês' : 'Unidade',
    quantidade: 10, valor_unitario: 97 + k, valor_total: (97 + k) * 10, mes_desejado: (k % 12) + 1, prioridade: k % 2 ? 'alta' : 'media',
    acao_id: 'a1', fonte_recurso_id: k % 2 ? 'f1' : 'f2', natureza_despesa_id: 'n1', justificativa: null, origem: 'dfd', situacao: 'ativo',
  };
}

export function dadosRelatorioPca(n = 4): DadosRelatorioPca {
  return {
    exercicio: 2027,
    situacao: 'Rascunho',
    processoSei: '00000.000099/2026-10',
    origemTeto: 'PLOA',
    orcamento: [
      { acao: '2001 – Manutenção administrativa', fonte: '500 – Recursos ordinários', teto: 1000, planejado: 2000, diferenca: -1000 },
      { acao: '2001 – Manutenção administrativa', fonte: '700 – Convênio federal', teto: 50000, planejado: 2040, diferenca: 47960 },
    ],
    itens: montarItensRelatorio(Array.from({ length: n }, (_, k) => item(k + 1)), contexto),
  };
}
