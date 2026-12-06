/**
 * PCA (Plano de Contratações Anual) do módulo Compras: planos por exercício, tetos por ação × fonte, itens lançados a
 * partir dos DFDs do SEI e o catálogo CATMAT/CATSER. Migração 20261028090000; leitura com `compras.pca.visualizar`,
 * escrita com `compras.pca.editar` (RLS). Ações, fontes e naturezas vêm de `pca_classificadores` (são do módulo
 * financeiro); itens de um PDM e a atualização do catálogo passam pela Edge Function `catalogo-compras`.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import type { Tables, TablesInsert } from '@/integrations/supabase/types';
import type { NaturezaDoPortal } from '@/lib/pca/naturezaCatalogo';

export type PcaPlano = Tables<'pca_planos'>;
export type PcaTeto = Tables<'pca_tetos'>;
export type PcaItem = Tables<'pca_itens'>;
export type PcaItemInput = Omit<TablesInsert<'pca_itens'>, 'plano_id'> & { id?: string };
export type PdmCatalogo = Tables<'cat_material_pdms'>;
export type ServicoCatalogo = Tables<'cat_servicos'>;

export interface Classificador {
  id: string;
  codigo: string;
  nome: string;
}

export interface ClassificadoresPca {
  acoes: Classificador[];
  fontes: Classificador[];
  naturezas: Classificador[];
  qdd_linhas: number;
}

export interface ItemCatalogoPortal {
  codigoItem: number;
  descricao: string;
  sustentavel: boolean;
}

const CHAVE = 'pca';

/** Mensagem do banco em português; duplicidade de exercício ganha texto próprio. */
function mensagemErro(e: unknown): string {
  const erro = e as { code?: string; message?: string };
  if (erro?.code === '23505') return 'Já existe PCA para este exercício.';
  if (erro?.code === '42501') return 'Você não tem permissão para editar o PCA.';
  return erro?.message || 'Erro inesperado.';
}

/** Erro da Edge Function com o texto que ela devolveu ({ error }). */
async function erroDaFuncao(error: unknown, padrao = 'Não foi possível falar com o catálogo de compras.'): Promise<Error> {
  const contexto = (error as { context?: Response })?.context;
  try {
    const corpo = contexto ? await contexto.json() : null;
    if (corpo?.error) return new Error(corpo.error);
  } catch {
    // corpo sem JSON: usa a mensagem padrão
  }
  return new Error(padrao);
}

async function chamarCatalogo<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('catalogo-compras', { body });
  if (error) throw await erroDaFuncao(error);
  return data as T;
}

export function usePcaPlanos() {
  return useQuery({
    queryKey: [CHAVE, 'planos'],
    queryFn: async () => {
      const { data, error } = await supabase.from('pca_planos').select('*').order('exercicio', { ascending: false });
      if (error) throw error;
      return data as PcaPlano[];
    },
  });
}

/** Resumo de cada plano para a lista: quantidade de itens ativos e total. */
export function usePcaResumoPlanos() {
  return useQuery({
    queryKey: [CHAVE, 'resumo'],
    queryFn: async () => {
      const { data, error } = await supabase.from('pca_itens').select('plano_id, valor_total').eq('situacao', 'ativo');
      if (error) throw error;
      const resumo = new Map<string, { itens: number; total: number }>();
      for (const i of data ?? []) {
        const r = resumo.get(i.plano_id) ?? { itens: 0, total: 0 };
        r.itens += 1;
        r.total += Math.round(Number(i.valor_total ?? 0) * 100);
        resumo.set(i.plano_id, r);
      }
      return new Map([...resumo].map(([k, v]) => [k, { itens: v.itens, total: v.total / 100 }]));
    },
  });
}

export function usePcaPlano(exercicio: number | undefined) {
  return useQuery({
    queryKey: [CHAVE, 'plano', exercicio],
    enabled: !!exercicio,
    queryFn: async () => {
      const { data, error } = await supabase.from('pca_planos').select('*').eq('exercicio', exercicio!).maybeSingle();
      if (error) throw error;
      return data as PcaPlano | null;
    },
  });
}

export function useCriarPcaPlano() {
  const qc = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: async (exercicio: number) => {
      const { data, error } = await supabase.from('pca_planos').insert({ exercicio }).select().single();
      if (error) throw error;
      return data as PcaPlano;
    },
    onSuccess: (p) => {
      qc.invalidateQueries({ queryKey: [CHAVE] });
      toast({ title: `PCA ${p.exercicio} criado` });
    },
    onError: (e) => toast({ title: 'Não foi possível criar o PCA', description: mensagemErro(e), variant: 'destructive' }),
  });
}

export function useClassificadoresPca(exercicio: number | undefined) {
  return useQuery({
    queryKey: [CHAVE, 'classificadores', exercicio],
    enabled: !!exercicio,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('pca_classificadores', { _exercicio: exercicio! });
      if (error) throw error;
      return data as unknown as ClassificadoresPca;
    },
  });
}

export function usePcaTetos(planoId: string | undefined) {
  return useQuery({
    queryKey: [CHAVE, 'tetos', planoId],
    enabled: !!planoId,
    queryFn: async () => {
      const { data, error } = await supabase.from('pca_tetos').select('*').eq('plano_id', planoId!);
      if (error) throw error;
      return data as PcaTeto[];
    },
  });
}

export function useSalvarPcaTeto() {
  const qc = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: async (t: { plano_id: string; acao_id: string; fonte_recurso_id: string; valor_previsto: number }) => {
      const { error } = await supabase
        .from('pca_tetos')
        .upsert({ ...t, origem: 'ploa' }, { onConflict: 'plano_id,acao_id,fonte_recurso_id' });
      if (error) throw error;
    },
    onSuccess: (_d, t) => qc.invalidateQueries({ queryKey: [CHAVE, 'tetos', t.plano_id] }),
    onError: (e) => toast({ title: 'Não foi possível salvar o teto', description: mensagemErro(e), variant: 'destructive' }),
  });
}

export function useUsarQddPca() {
  const qc = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: async (planoId: string) => {
      const { data, error } = await supabase.rpc('pca_usar_qdd', { _plano_id: planoId });
      if (error) throw error;
      return data as number;
    },
    onSuccess: (n, planoId) => {
      qc.invalidateQueries({ queryKey: [CHAVE, 'tetos', planoId] });
      toast({ title: 'Tetos trocados pelo QDD', description: `${n} combinação(ões) de ação e fonte.` });
    },
    onError: (e) => toast({ title: 'Não foi possível usar o QDD', description: mensagemErro(e), variant: 'destructive' }),
  });
}

export function usePcaItens(planoId: string | undefined) {
  return useQuery({
    queryKey: [CHAVE, 'itens', planoId],
    enabled: !!planoId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('pca_itens')
        .select('*')
        .eq('plano_id', planoId!)
        .order('mes_desejado')
        .order('created_at');
      if (error) throw error;
      return data as PcaItem[];
    },
  });
}

export function useSalvarPcaItem(planoId: string | undefined) {
  const qc = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: async ({ id, ...item }: PcaItemInput) => {
      if (!planoId) throw new Error('PCA não carregado.');
      // o item escolhido no portal entra no catálogo local antes (FK de pca_itens.codigo_item)
      if (item.codigo_item) await chamarCatalogo<{ ok: boolean }>({ acao: 'gravar_item', codigoItem: item.codigo_item });
      const { error } = id
        ? await supabase.from('pca_itens').update(item).eq('id', id)
        : await supabase.from('pca_itens').insert({ ...item, plano_id: planoId });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [CHAVE] });
      toast({ title: 'Item salvo no PCA' });
    },
    onError: (e) => toast({ title: 'Não foi possível salvar o item', description: mensagemErro(e), variant: 'destructive' }),
  });
}

/** Tira o item do PCA (situacao = excluido; nada se apaga). */
export function useExcluirPcaItem() {
  const qc = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('pca_itens').update({ situacao: 'excluido' }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [CHAVE] });
      toast({ title: 'Item retirado do PCA' });
    },
    onError: (e) => toast({ title: 'Não foi possível retirar o item', description: mensagemErro(e), variant: 'destructive' }),
  });
}

/** Busca local no catálogo (PDMs de material ou serviços), por palavras, até 30 resultados. */
export function useBuscarCatalogo(termo: string, tipo: 'material' | 'servico') {
  const busca = termo.trim();
  return useQuery({
    queryKey: [CHAVE, 'catalogo', tipo, busca],
    enabled: busca.length >= 3,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      if (tipo === 'material') {
        const { data, error } = await supabase
          .from('cat_material_pdms')
          .select('*')
          .eq('ativo', true)
          .textSearch('nome_pdm', busca, { type: 'websearch', config: 'portuguese' })
          .order('nome_pdm')
          .limit(30);
        if (error) throw error;
        return data as PdmCatalogo[];
      }
      const { data, error } = await supabase
        .from('cat_servicos')
        .select('*')
        .eq('ativo', true)
        .textSearch('nome_servico', busca, { type: 'websearch', config: 'portuguese' })
        .order('nome_servico')
        .limit(30);
      if (error) throw error;
      return data as ServicoCatalogo[];
    },
  });
}

/** Nomes do catálogo para a lista de itens (PDMs e serviços usados no plano). */
export function useNomesCatalogo(itens: PcaItem[] | undefined) {
  const pdms = [...new Set((itens ?? []).map((i) => i.codigo_pdm).filter((c): c is number => !!c))].sort();
  const servicos = [...new Set((itens ?? []).map((i) => i.codigo_servico).filter((c): c is number => !!c))].sort();
  return useQuery({
    queryKey: [CHAVE, 'nomes-catalogo', pdms.join(','), servicos.join(',')],
    enabled: pdms.length + servicos.length > 0,
    queryFn: async () => {
      const [p, s] = await Promise.all([
        pdms.length
          ? supabase.from('cat_material_pdms').select('codigo_pdm, nome_pdm, codigo_grupo, nome_grupo').in('codigo_pdm', pdms)
          : Promise.resolve({ data: [], error: null }),
        servicos.length
          ? supabase.from('cat_servicos').select('codigo_servico, nome_servico, codigo_secao, nome_secao').in('codigo_servico', servicos)
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (p.error) throw p.error;
      if (s.error) throw s.error;
      const grupos = new Map<string, string>();
      for (const r of (p.data ?? []) as Pick<PdmCatalogo, 'codigo_pdm' | 'nome_grupo'>[]) grupos.set(`m${r.codigo_pdm}`, r.nome_grupo);
      for (const r of (s.data ?? []) as Pick<ServicoCatalogo, 'codigo_servico' | 'nome_secao'>[]) grupos.set(`s${r.codigo_servico}`, r.nome_secao);
      return grupos;
    },
  });
}

/** Itens ativos de um PDM, buscados no portal na hora (não ficam no banco até serem usados). */
export function useItensDoPdm(codigoPdm: number | null) {
  return useQuery({
    queryKey: [CHAVE, 'itens-pdm', codigoPdm],
    enabled: !!codigoPdm,
    staleTime: 30 * 60_000,
    retry: false,
    queryFn: async () => (await chamarCatalogo<{ itens: ItemCatalogoPortal[] }>({ acao: 'itens_pdm', codigoPdm })).itens,
  });
}

/** Naturezas que o catálogo indica para o PDM ou serviço, lidas no portal na hora (filtrar com casarNaturezasDoCatalogo). */
export function useNaturezasDoCatalogo(tipo: 'material' | 'servico', codigo: number | null | undefined) {
  return useQuery({
    queryKey: [CHAVE, 'naturezas-catalogo', tipo, codigo],
    enabled: !!codigo,
    staleTime: 24 * 60 * 60_000,
    retry: false,
    queryFn: async () => (await chamarCatalogo<{ naturezas: NaturezaDoPortal[] }>({ acao: 'naturezas', tipo, codigo })).naturezas,
  });
}

export function useSincronizacoesCatalogo() {
  return useQuery({
    queryKey: [CHAVE, 'sincronizacoes'],
    queryFn: async () => {
      const { data, error } = await supabase.from('cat_sincronizacoes').select('*');
      if (error) throw error;
      return data as Tables<'cat_sincronizacoes'>[];
    },
  });
}

/** Atualiza o catálogo página por página (PDMs e serviços), avisando o progresso. */
export function useSincronizarCatalogo() {
  const qc = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: async (aoProgredir: (texto: string) => void) => {
      for (const tipo of ['pdm', 'servico'] as const) {
        const nome = tipo === 'pdm' ? 'materiais' : 'serviços';
        let pagina = 1;
        let total = 1;
        do {
          aoProgredir(`Baixando ${nome}: página ${pagina} de ${total === 1 && pagina === 1 ? '…' : total}`);
          const r = await chamarCatalogo<{ pagina: number; totalPaginas: number }>({ acao: 'sincronizar', tipo, pagina });
          total = r.totalPaginas;
          pagina += 1;
        } while (pagina <= total);
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [CHAVE] });
      toast({ title: 'Catálogo atualizado' });
    },
    onError: (e) => toast({ title: 'Atualização do catálogo parou', description: mensagemErro(e), variant: 'destructive' }),
  });
}

/** Catálogo completo dos itens do plano (PDM com classe e grupo, serviço com a hierarquia e itens de material), para o PDF e as planilhas. */
export function useCatalogoDoPlano(itens: PcaItem[] | undefined) {
  const ativos = (itens ?? []).filter((i) => i.situacao === 'ativo');
  const unicos = (l: (number | null)[]) => [...new Set(l.filter((c): c is number => !!c))].sort((a, b) => a - b);
  const pdms = unicos(ativos.map((i) => i.codigo_pdm));
  const servicos = unicos(ativos.map((i) => i.codigo_servico));
  const itensMaterial = unicos(ativos.map((i) => i.codigo_item));
  return useQuery({
    queryKey: [CHAVE, 'catalogo-plano', pdms.join(','), servicos.join(','), itensMaterial.join(',')],
    enabled: itens !== undefined,
    queryFn: async () => {
      const [p, s, m] = await Promise.all([
        pdms.length
          ? supabase.from('cat_material_pdms')
              .select('codigo_pdm, nome_pdm, codigo_classe, nome_classe, codigo_grupo, nome_grupo').in('codigo_pdm', pdms)
          : Promise.resolve({ data: [], error: null }),
        servicos.length
          ? supabase.from('cat_servicos')
              .select('codigo_servico, nome_servico, codigo_classe, nome_classe, codigo_grupo, nome_grupo, codigo_divisao, nome_divisao, codigo_secao, nome_secao')
              .in('codigo_servico', servicos)
          : Promise.resolve({ data: [], error: null }),
        itensMaterial.length
          ? supabase.from('cat_material_itens').select('codigo_item, descricao').in('codigo_item', itensMaterial)
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (p.error) throw p.error;
      if (s.error) throw s.error;
      if (m.error) throw m.error;
      return {
        pdms: (p.data ?? []) as PdmCatalogoResumo[],
        servicos: (s.data ?? []) as ServicoCatalogoResumo[],
        itensMaterial: (m.data ?? []) as { codigo_item: number; descricao: string }[],
      };
    },
  });
}

export type PdmCatalogoResumo = Pick<PdmCatalogo, 'codigo_pdm' | 'nome_pdm' | 'codigo_classe' | 'nome_classe' | 'codigo_grupo' | 'nome_grupo'>;
export type ServicoCatalogoResumo = Pick<
  ServicoCatalogo,
  'codigo_servico' | 'nome_servico' | 'codigo_classe' | 'nome_classe' | 'codigo_grupo' | 'nome_grupo' | 'codigo_divisao' | 'nome_divisao' | 'codigo_secao' | 'nome_secao'
>;

// ------------------------------------------------------------------ sugestões (entrega 3, migração 20261129090000)

export type PcaSugestao = Tables<'pca_sugestoes'>;

export interface ResultadoCruzamentoPca {
  novas: number;
  pendentes: number;
  por_origem: Record<string, number>;
}

export function usePcaSugestoes(planoId: string | undefined) {
  return useQuery({
    queryKey: [CHAVE, 'sugestoes', planoId],
    enabled: !!planoId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('pca_sugestoes')
        .select('*')
        .eq('plano_id', planoId!)
        .order('valor_referencia', { ascending: false, nullsFirst: false })
        .order('titulo');
      if (error) throw error;
      return data as PcaSugestao[];
    },
  });
}

/** Roda o cruzamento (pca_gerar_sugestoes): grava as pendentes novas e tira as que deixaram de valer. */
export function useGerarSugestoesPca() {
  const qc = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: async (planoId: string) => {
      const { data, error } = await supabase.rpc('pca_gerar_sugestoes', { _plano_id: planoId });
      if (error) throw error;
      return data as unknown as ResultadoCruzamentoPca;
    },
    onSuccess: (r, planoId) => {
      qc.invalidateQueries({ queryKey: [CHAVE, 'sugestoes', planoId] });
      toast({
        title: r.novas ? `${r.novas} sugestão(ões) nova(s)` : 'Nenhuma sugestão nova',
        description: `${r.pendentes} pendente(s) para decidir.`,
      });
    },
    onError: (e) => toast({ title: 'Não foi possível procurar o que falta', description: mensagemErro(e), variant: 'destructive' }),
  });
}

/** Pede à IA (função pca-ia-sugestoes) a explicação e o termo de busca das pendentes ainda sem explicação. */
export function useExplicarSugestoesPca() {
  const qc = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: async (planoId: string) => {
      const { data, error } = await supabase.functions.invoke('pca-ia-sugestoes', { body: { planoId } });
      if (error) throw await erroDaFuncao(error, 'Não foi possível falar com a IA.');
      return data as { explicadas: number; restantes: number };
    },
    onSuccess: (r, planoId) => {
      qc.invalidateQueries({ queryKey: [CHAVE, 'sugestoes', planoId] });
      toast({
        title: r.explicadas ? `A IA explicou ${r.explicadas} sugestão(ões)` : 'Nada novo para a IA explicar',
        description: r.restantes ? `${r.restantes} ficaram sem explicação; tente de novo.` : undefined,
      });
    },
    onError: (e) => toast({ title: 'A IA não respondeu', description: mensagemErro(e), variant: 'destructive' }),
  });
}

/** Descarta (com motivo) ou volta para pendente. */
export function useDecidirSugestaoPca() {
  const qc = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: async (d: { ids: string[]; situacao: 'descartada' | 'pendente'; motivo?: string }) => {
      const { error } = await supabase
        .from('pca_sugestoes')
        .update({ situacao: d.situacao, motivo_descarte: d.situacao === 'descartada' ? d.motivo ?? null : null })
        .in('id', d.ids);
      if (error) throw error;
    },
    onSuccess: (_r, d) => {
      qc.invalidateQueries({ queryKey: [CHAVE, 'sugestoes'] });
      toast({ title: d.situacao === 'descartada' ? `${d.ids.length} sugestão(ões) descartada(s)` : 'Sugestão voltou para pendente' });
    },
    onError: (e) => toast({ title: 'Não foi possível registrar a decisão', description: mensagemErro(e), variant: 'destructive' }),
  });
}

/** Aceita a sugestão: lança o item no PCA (origem sugestao_aceita) e liga a sugestão a ele. */
export function useAceitarSugestaoPca(planoId: string | undefined) {
  const qc = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: async ({ sugestaoId, item }: { sugestaoId: string; item: PcaItemInput }) => {
      if (!planoId) throw new Error('PCA não carregado.');
      const { id: _id, ...dados } = item;
      if (dados.codigo_item) await chamarCatalogo<{ ok: boolean }>({ acao: 'gravar_item', codigoItem: dados.codigo_item });
      const { data, error } = await supabase
        .from('pca_itens')
        .insert({ ...dados, plano_id: planoId, origem: 'sugestao_aceita' })
        .select('id')
        .single();
      if (error) throw error;
      const { error: e2 } = await supabase
        .from('pca_sugestoes')
        .update({ situacao: 'aceita', item_id: data.id })
        .eq('id', sugestaoId);
      if (e2) {
        // desfaz o item lançado para o PCA não ficar com o item e a sugestão ainda pendente
        await supabase.from('pca_itens').update({ situacao: 'excluido' }).eq('id', data.id);
        throw e2;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [CHAVE] });
      toast({ title: 'Sugestão aceita: item lançado no PCA' });
    },
    onError: (e) => toast({ title: 'Não foi possível aceitar a sugestão', description: mensagemErro(e), variant: 'destructive' }),
  });
}
