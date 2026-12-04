/**
 * Execução financeira do contrato (entrega C3, migração 20261129090000): notas fiscais e os itens que cada uma cobra,
 * empenhos do FIPLAN ligados ao contrato, liquidações e NOBs desses empenhos e medições.
 * Ler: módulo Compras ou Contratos. Gravar nota, situação da nota e ligação de empenho: `contratos.financeiro`;
 * medição: `contratos.financeiro` ou `contratos.editar` (apagar só com financeiro). O banco confere o fluxo da nota
 * (recebida → atestada → liquidada → paga), recalcula o executado e o saldo do contrato (notas liquidadas e pagas,
 * medições aprovadas sem nota liquidada ou paga e faturas das passagens) e a quantidade entregue dos itens; por isso,
 * mexer em nota ou medição invalida também a ficha (`['contrato', id]`). Executado, saldo e entregue nunca são
 * enviados pelo front. Os empenhos ligados pelas passagens só aparecem para quem tem permissão das passagens.
 * Os empenhos chegam por RPCs estreitas: quem tem Contratos não lê fin_empenhos. Regras puras em
 * src/lib/contratos/financeiro.ts.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import type { TablesUpdate } from '@/integrations/supabase/types';
import { limiteRecebimentoSemAtesto } from '@/lib/contratos/financeiro';
import { hojeISO } from '@/lib/datas/hojeLocal';
import type {
  DocumentoFiplan,
  EmpenhoCandidatoContrato,
  EmpenhoContrato,
  Medicao,
  NotaComItens,
  NotaFiscal,
} from '@/types/contratos';

const CHAVE = 'contratos-financeiro';
/** Tetos de cada leitura (PostgREST e LIMIT das RPCs): a tela avisa quando a lista chega neles. */
export const LIMITE_NOTAS = 1000;
export const LIMITE_CANDIDATOS = 300;
export const LIMITE_DOCUMENTOS = 500;

export interface NotaInput {
  id?: string;
  contrato_id: string;
  numero: string;
  serie: string | null;
  data_emissao: string;
  data_recebimento: string;
  valor: number;
  empenho_id: string | null;
  medicao_id: string | null;
  periodo_inicio: string | null;
  periodo_fim: string | null;
  descricao: string | null;
  processo_sei_pagamento: string | null;
  observacoes: string | null;
  itens: { item_id: string; quantidade: number; valor: number }[];
}

export type SituacaoNotaInput = Pick<
  TablesUpdate<'contrato_notas_fiscais'>,
  | 'situacao'
  | 'empenho_id'
  | 'atesto_data'
  | 'atesto_documento_sei'
  | 'liquidacao_data'
  | 'liquidacao_numero'
  | 'pagamento_data'
  | 'ob_numero'
  | 'cancelamento_motivo'
> & { id: string; contrato_id: string };

export interface MedicaoInput {
  id?: string;
  contrato_id: string;
  periodo_inicio: string;
  periodo_fim: string;
  valor_medido: number;
  nota_fiscal_numero: string | null;
  observacoes: string | null;
}

export type SituacaoMedicaoInput = Pick<TablesUpdate<'medicoes_contrato'>, 'status' | 'valor_aprovado' | 'motivo_rejeicao'> & {
  id: string;
  contrato_id: string;
};

function mensagemErro(e: unknown): string {
  const erro = e as { code?: string; message?: string; details?: string };
  const texto = `${erro?.message ?? ''} ${erro?.details ?? ''}`;
  if (erro?.code === '23505') {
    if (texto.includes('uq_contrato_notas_numero')) return 'Já existe nota com este nº (e série) neste contrato.';
    if (texto.includes('uq_contrato_notas_medicao')) return 'Esta medição já virou outra nota.';
    if (texto.includes('contrato_nota_itens_key')) return 'O mesmo item entrou duas vezes na nota.';
    if (texto.includes('contrato_empenhos_key')) return 'Este empenho já está ligado ao contrato.';
    if (texto.includes('uq_medicoes_contrato_numero')) return 'Outra medição pegou este nº ao mesmo tempo. Tente de novo.';
    return 'Registro repetido.';
  }
  if (erro?.code === '42501') {
    return erro.message && !erro.message.includes('row-level security')
      ? erro.message
      : 'Você não tem permissão para esta ação no financeiro dos contratos.';
  }
  if (erro?.code === '23514') {
    if (texto.includes('atesto_check')) return 'Informe a data e o nº do documento SEI do atesto.';
    if (texto.includes('liquidacao_check')) return 'Informe a data da liquidação.';
    if (texto.includes('pagamento_check')) return 'Informe a data do pagamento e o nº da OB.';
    if (texto.includes('cancelamento_check')) return 'Escreva o motivo do cancelamento (3 letras ou mais).';
    if (texto.includes('recebimento_check')) return 'O recebimento não pode ser antes da emissão.';
    if (texto.includes('periodo_check')) return 'O fim do período não pode ser antes do início.';
    if (texto.includes('valores_check') || texto.includes('valor')) return 'Os valores precisam ser maiores que zero.';
    return 'Algum campo está fora do permitido.';
  }
  if (erro?.code === '23503') return 'Este registro está ligado a outro e não pode ser apagado.';
  if (erro?.code === '22001') return 'Algum campo passou do tamanho máximo.';
  if (erro?.code === '22023' && erro.message) return erro.message;
  return erro?.message || 'Erro inesperado.';
}

function useAvisos() {
  const qc = useQueryClient();
  const { toast } = useToast();
  return {
    qc,
    ok: (titulo: string) => toast({ title: titulo }),
    falha: (titulo: string) => (e: unknown) => toast({ title: titulo, description: mensagemErro(e), variant: 'destructive' }),
  };
}

/** Sem linha de volta = a RLS barrou (ou o registro sumiu). */
const conferirGravou = (data: unknown[] | null, mensagem: string) => {
  if (!data?.length) throw { code: '42501', message: mensagem };
};

/**
 * A nota mexe no executado e no saldo do contrato (ficha, lista, painel), na quantidade entregue dos itens, na trilha
 * e nas medições (a medição com nota fica presa).
 */
function invalidarNotas(qc: ReturnType<typeof useQueryClient>, contratoId: string) {
  qc.invalidateQueries({ queryKey: [CHAVE, 'notas', contratoId] });
  qc.invalidateQueries({ queryKey: [CHAVE, 'medicoes', contratoId] });
  qc.invalidateQueries({ queryKey: [CHAVE, 'sem-atesto'] });
  qc.invalidateQueries({ queryKey: ['contrato', contratoId] });
  qc.invalidateQueries({ queryKey: ['contratos', 'itens', contratoId] });
  qc.invalidateQueries({ queryKey: ['contratos', 'historico', contratoId] });
  qc.invalidateQueries({ queryKey: ['contratos', 'lista'] });
  qc.invalidateQueries({ queryKey: ['passagens-contratos'] });
}

// ---------------------------------------------------------------------------- notas fiscais
export function useNotasContrato(contratoId: string | undefined) {
  return useQuery({
    queryKey: [CHAVE, 'notas', contratoId],
    enabled: !!contratoId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('contrato_notas_fiscais')
        .select('*, itens:contrato_nota_itens(*)')
        .eq('contrato_id', contratoId!)
        .order('data_emissao', { ascending: false })
        .order('numero')
        .range(0, LIMITE_NOTAS - 1);
      if (error) throw error;
      return (data ?? []) as unknown as NotaComItens[];
    },
  });
}

/** Nota e itens numa transação só (RPC contrato_salvar_nota, SECURITY INVOKER: a RLS e os gatilhos valem). */
export function useSalvarNota() {
  const { qc, ok, falha } = useAvisos();
  return useMutation({
    mutationFn: async ({ itens, ...nota }: NotaInput) => {
      const { data, error } = await supabase.rpc('contrato_salvar_nota', { _nota: nota, _itens: itens });
      if (error) throw error;
      return data as string;
    },
    onSuccess: (_id, v) => {
      invalidarNotas(qc, v.contrato_id);
      ok(v.id ? 'Nota atualizada' : 'Nota lançada');
    },
    onError: falha('Não foi possível salvar a nota'),
  });
}

export function useMudarSituacaoNota() {
  const { qc, ok, falha } = useAvisos();
  return useMutation({
    mutationFn: async ({ id, contrato_id: _c, ...dados }: SituacaoNotaInput) => {
      const { data, error } = await supabase.from('contrato_notas_fiscais').update(dados).eq('id', id).select('id');
      if (error) throw error;
      conferirGravou(data, 'Só quem tem o financeiro dos contratos muda a situação da nota.');
    },
    onSuccess: (_r, v) => {
      invalidarNotas(qc, v.contrato_id);
      ok('Situação da nota atualizada');
    },
    onError: falha('Não foi possível mudar a situação'),
  });
}

/** Só nota recebida se apaga (o gatilho recusa as outras: depois do atesto, cancela-se com motivo). */
export function useExcluirNota() {
  const { qc, ok, falha } = useAvisos();
  return useMutation({
    mutationFn: async ({ id }: { id: string; contrato_id: string }) => {
      const { data, error } = await supabase.from('contrato_notas_fiscais').delete().eq('id', id).select('id');
      if (error) throw error;
      conferirGravou(data, 'Só quem tem o financeiro dos contratos apaga uma nota recebida.');
    },
    onSuccess: (_r, v) => {
      invalidarNotas(qc, v.contrato_id);
      ok('Nota apagada');
    },
    onError: falha('Não foi possível apagar a nota'),
  });
}

export type NotaSemAtesto = Pick<NotaFiscal, 'id' | 'numero' | 'serie' | 'data_recebimento' | 'valor'> & {
  contrato: { id: string; numero_contrato: string; ano: number; objeto: string; objeto_resumido: string | null } | null;
};

/** Painel: notas recebidas há mais de DIAS_SEM_ATESTO dias corridos e ainda sem atesto (as mais antigas primeiro). */
export function useNotasSemAtesto() {
  return useQuery({
    queryKey: [CHAVE, 'sem-atesto'],
    staleTime: 1000 * 60 * 5,
    queryFn: async () => {
      const { data, error, count } = await supabase
        .from('contrato_notas_fiscais')
        .select('id, numero, serie, data_recebimento, valor, contrato:contratos(id, numero_contrato, ano, objeto, objeto_resumido)', { count: 'exact' })
        .eq('situacao', 'recebida')
        .lte('data_recebimento', limiteRecebimentoSemAtesto(hojeISO()))
        .order('data_recebimento')
        .limit(8);
      if (error) throw error;
      return { notas: (data ?? []) as unknown as NotaSemAtesto[], total: count ?? data?.length ?? 0 };
    },
  });
}

// ---------------------------------------------------------------------------- empenhos
export function useEmpenhosDoContrato(contratoId: string | undefined) {
  return useQuery({
    queryKey: [CHAVE, 'empenhos', contratoId],
    enabled: !!contratoId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('contrato_empenhos_resumo', { _contrato_id: contratoId! });
      if (error) throw error;
      return (data ?? []) as EmpenhoContrato[];
    },
  });
}

export function useEmpenhosCandidatosContrato(contratoId: string | undefined, exercicio: number, habilitado: boolean) {
  return useQuery({
    queryKey: [CHAVE, 'candidatos', contratoId, exercicio],
    enabled: !!contratoId && habilitado,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('contrato_empenhos_candidatos', { _contrato_id: contratoId!, _exercicio: exercicio });
      if (error) throw error;
      return (data ?? []) as EmpenhoCandidatoContrato[];
    },
  });
}

export function useLigarEmpenhoContrato(contratoId: string) {
  const { qc, ok, falha } = useAvisos();
  return useMutation({
    mutationFn: async ({ empenhoId, ligar }: { empenhoId: string; ligar: boolean }) => {
      if (ligar) {
        const { error } = await supabase.from('contrato_empenhos').insert({ contrato_id: contratoId, empenho_id: empenhoId });
        if (error) throw error;
        return true;
      }
      const { data, error } = await supabase
        .from('contrato_empenhos')
        .delete()
        .eq('contrato_id', contratoId)
        .eq('empenho_id', empenhoId)
        .select('id');
      if (error) throw error;
      conferirGravou(data, 'Só quem tem o financeiro dos contratos desliga um empenho.');
      return false;
    },
    onSuccess: (ligou) => {
      qc.invalidateQueries({ queryKey: [CHAVE, 'empenhos', contratoId] });
      qc.invalidateQueries({ queryKey: [CHAVE, 'candidatos', contratoId] });
      qc.invalidateQueries({ queryKey: [CHAVE, 'documentos', contratoId] });
      qc.invalidateQueries({ queryKey: ['passagens-empenhos-contrato'] });
      qc.invalidateQueries({ queryKey: ['passagens-empenhos-candidatos'] });
      ok(ligou ? 'Empenho ligado ao contrato' : 'Empenho desligado do contrato');
    },
    onError: falha('Não foi possível mudar a ligação do empenho'),
  });
}

/** Liquidações (LIQ) e ordens bancárias (NOB) dos empenhos ligados, do último FIP 614: para escolher sem digitar. */
export function useDocumentosFiplanContrato(contratoId: string | undefined, habilitado = true) {
  return useQuery({
    queryKey: [CHAVE, 'documentos', contratoId],
    enabled: !!contratoId && habilitado,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('contrato_documentos_fiplan', { _contrato_id: contratoId! });
      if (error) throw error;
      return (data ?? []) as DocumentoFiplan[];
    },
  });
}

// ---------------------------------------------------------------------------- medições
export function useMedicoesContrato(contratoId: string | undefined) {
  return useQuery({
    queryKey: [CHAVE, 'medicoes', contratoId],
    enabled: !!contratoId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('medicoes_contrato')
        .select('*')
        .eq('contrato_id', contratoId!)
        .order('numero_medicao', { ascending: false });
      if (error) throw error;
      return (data ?? []) as Medicao[];
    },
  });
}

/** Medição aprovada sem nota liquidada ou paga conta no executado do contrato: a ficha e a lista recalculam. */
const invalidarMedicoes = (qc: ReturnType<typeof useQueryClient>, contratoId: string) => {
  qc.invalidateQueries({ queryKey: [CHAVE, 'medicoes', contratoId] });
  qc.invalidateQueries({ queryKey: ['contrato', contratoId] });
  qc.invalidateQueries({ queryKey: ['contratos', 'lista'] });
};

/** Nova medição nasce em rascunho com nº 0, que o banco troca pelo próximo do contrato; corrigir só o rascunho. */
export function useSalvarMedicao() {
  const { qc, ok, falha } = useAvisos();
  return useMutation({
    mutationFn: async ({ id, contrato_id, ...dados }: MedicaoInput) => {
      if (id) {
        const { data, error } = await supabase.from('medicoes_contrato').update(dados).eq('id', id).select('id');
        if (error) throw error;
        conferirGravou(data, 'Só quem tem o financeiro ou edita contratos corrige uma medição.');
        return;
      }
      const { error } = await supabase.from('medicoes_contrato').insert({ ...dados, contrato_id, numero_medicao: 0, status: 'rascunho' });
      if (error) throw error;
    },
    onSuccess: (_r, v) => {
      invalidarMedicoes(qc, v.contrato_id);
      ok(v.id ? 'Medição atualizada' : 'Medição registrada');
    },
    onError: falha('Não foi possível salvar a medição'),
  });
}

/** Aprovar (com o valor aprovado), rejeitar (com o motivo) ou voltar a rascunho. */
export function useMudarSituacaoMedicao() {
  const { qc, ok, falha } = useAvisos();
  return useMutation({
    mutationFn: async ({ id, contrato_id: _c, ...dados }: SituacaoMedicaoInput) => {
      const { data, error } = await supabase.from('medicoes_contrato').update(dados).eq('id', id).select('id');
      if (error) throw error;
      conferirGravou(data, 'Só quem tem o financeiro ou edita contratos muda a situação da medição.');
    },
    onSuccess: (_r, v) => {
      invalidarMedicoes(qc, v.contrato_id);
      ok(v.status === 'aprovada' ? 'Medição aprovada' : v.status === 'rejeitada' ? 'Medição rejeitada' : 'Medição voltou a rascunho');
    },
    onError: falha('Não foi possível mudar a situação da medição'),
  });
}

export function useExcluirMedicao() {
  const { qc, ok, falha } = useAvisos();
  return useMutation({
    mutationFn: async ({ id }: { id: string; contrato_id: string }) => {
      const { data, error } = await supabase.from('medicoes_contrato').delete().eq('id', id).select('id');
      if (error) throw error;
      conferirGravou(data, 'Só quem tem o financeiro dos contratos apaga uma medição em rascunho.');
    },
    onSuccess: (_r, v) => {
      invalidarMedicoes(qc, v.contrato_id);
      ok('Medição apagada');
    },
    onError: falha('Não foi possível apagar a medição'),
  });
}
