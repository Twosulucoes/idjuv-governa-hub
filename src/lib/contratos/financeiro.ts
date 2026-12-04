/**
 * Regras puras da execução financeira do contrato (entrega C3): fluxo da nota fiscal (o mesmo do gatilho
 * contrato_conferir_nota da migração 20261129090000), o selo "sem atesto", totais das notas por situação, saldo do
 * contrato (valor atual − executado), totais dos empenhos por exercício, saldo por item e o fluxo da medição.
 * O banco confere tudo de novo; aqui ficam os números e as mensagens da tela.
 * Plano: docs/superpowers/plans/2026-12-04-contratos-c3-execucao-financeira.md
 */

import { formatCurrency, formatDateBR } from "@/lib/formatters";
import { rotuloSituacaoNota, type SituacaoMedicao, type SituacaoNota } from "@/types/contratos";

type Valor = number | string | null | undefined;

const num = (v: Valor) => Number(v ?? 0) || 0;
const centavos = (v: number) => Math.round(v * 100) / 100;
const DIA_MS = 86_400_000;
const diaUtc = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));

// ---------------------------------------------------------------------------- fluxo da nota
/** Ordem do caminho normal da nota; cancelada fica fora. */
export const ORDEM_NOTA: SituacaoNota[] = ["recebida", "atestada", "liquidada", "paga"];

/** Um passo à frente ou atrás; cancela antes de paga; paga só volta a liquidada; cancelada não muda. */
const FLUXO: Record<SituacaoNota, SituacaoNota[]> = {
  recebida: ["atestada", "cancelada"],
  atestada: ["liquidada", "recebida", "cancelada"],
  liquidada: ["paga", "atestada", "cancelada"],
  paga: ["liquidada"],
  cancelada: [],
};

export function proximasSituacoesNota(atual: string): SituacaoNota[] {
  return FLUXO[atual as SituacaoNota] ?? [];
}

/** `para` vem antes de `de` no caminho normal (voltar um passo). */
export function ehVolta(de: string, para: string): boolean {
  const a = ORDEM_NOTA.indexOf(de as SituacaoNota);
  const b = ORDEM_NOTA.indexOf(para as SituacaoNota);
  return a >= 0 && b >= 0 && b < a;
}

export interface DadosSituacaoNota {
  empenho_id: string | null;
  atesto_data: string | null;
  atesto_documento_sei: string | null;
  liquidacao_data: string | null;
  pagamento_data: string | null;
  ob_numero: string | null;
  cancelamento_motivo: string | null;
}

const preenchido = (v: string | null | undefined) => !!v && v.trim().length > 0;

/** O que falta para a nota ir para `nova` (mesmas regras dos CHECKs e do gatilho de contrato_notas_fiscais). */
export function pendenciasSituacaoNota(nova: SituacaoNota, d: DadosSituacaoNota): string[] {
  const falta: string[] = [];
  if (nova === "cancelada") {
    if ((d.cancelamento_motivo ?? "").trim().length < 3) falta.push("Escreva o motivo do cancelamento.");
    return falta;
  }
  if (["atestada", "liquidada", "paga"].includes(nova) && !(d.atesto_data && preenchido(d.atesto_documento_sei))) {
    falta.push("Informe a data e o nº do documento SEI do atesto.");
  }
  if (["liquidada", "paga"].includes(nova)) {
    if (!d.empenho_id) falta.push("Escolha o empenho que paga a nota.");
    if (!d.liquidacao_data) falta.push("Informe a data da liquidação.");
  }
  if (nova === "paga" && !(d.pagamento_data && preenchido(d.ob_numero))) falta.push("Informe a data do pagamento e o nº da OB.");
  return falta;
}

// ---------------------------------------------------------------------------- selo "sem atesto"
/** Dias corridos depois do recebimento a partir dos quais a nota recebida ganha o selo (constante fixa; sem configuração). */
export const DIAS_SEM_ATESTO = 10;

type NotaRecebimento = { situacao: string; data_recebimento: string | null };

/** Dias desde o recebimento da nota ainda recebida (sem atesto); `null` para as outras situações. */
export function diasSemAtesto(nota: NotaRecebimento, hoje: string): number | null {
  if (nota.situacao !== "recebida" || !nota.data_recebimento) return null;
  return Math.max(0, Math.round((diaUtc(hoje) - diaUtc(nota.data_recebimento)) / DIA_MS));
}

/** Recebida há mais de `prazo` dias corridos (pela data de recebimento) e ainda sem atesto. */
export function notaSemAtesto(nota: NotaRecebimento, hoje: string, prazo = DIAS_SEM_ATESTO): boolean {
  const dias = diasSemAtesto(nota, hoje);
  return dias !== null && dias > prazo;
}

/** Data limite para a consulta do painel: recebidas até esta data (inclusive) já passaram do prazo. */
export function limiteRecebimentoSemAtesto(hoje: string, prazo = DIAS_SEM_ATESTO): string {
  return new Date(diaUtc(hoje) - (prazo + 1) * DIA_MS).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------- totais e saldo
type NotaValor = { situacao: string; valor: Valor };

export type TotaisNotas = Record<SituacaoNota, { quantidade: number; valor: number }>;

export function totaisNotasPorSituacao(notas: NotaValor[]): TotaisNotas {
  const t = Object.fromEntries(
    (["recebida", "atestada", "liquidada", "paga", "cancelada"] as SituacaoNota[]).map((s) => [s, { quantidade: 0, valor: 0 }]),
  ) as TotaisNotas;
  for (const n of notas) {
    const linha = t[n.situacao as SituacaoNota];
    if (!linha) continue;
    linha.quantidade += 1;
    linha.valor = centavos(linha.valor + num(n.valor));
  }
  return t;
}

export interface ResumoSaldo {
  valorAtual: number;
  /** Notas liquidadas e pagas + medições aprovadas sem nota liquidada ou paga + `executadoOutros`. */
  executado: number;
  /** Parte do executado que vem das medições aprovadas ainda sem nota liquidada ou paga. */
  executadoMedicoes: number;
  /** Notas recebidas e atestadas que não saíram de medição já contada no executado: vão entrar no executado. */
  emAndamento: number;
  pago: number;
  saldo: number;
  /** Executado sobre o valor atual, de 0 a 100 (para a barra). */
  percentual: number;
}

type NotaSaldo = NotaValor & { medicao_id?: string | null };
type MedicaoSaldo = { id: string; status: string | null; valor_aprovado: Valor };

/**
 * Saldo do contrato, o mesmo cálculo de contrato_recalcular_executado: executado = notas liquidadas e pagas +
 * valor aprovado das medições aprovadas (ou pagas) que ainda não têm nota liquidada ou paga + `executadoOutros`
 * (faturas das passagens, que o front não lê aqui); em andamento = notas recebidas e atestadas fora dessas medições
 * (para não contar duas vezes); saldo = valor atual − executado.
 */
export function resumoSaldoContrato(
  valorAtual: Valor,
  notas: NotaSaldo[],
  medicoes: MedicaoSaldo[] = [],
  executadoOutros: Valor = 0,
): ResumoSaldo {
  const t = totaisNotasPorSituacao(notas);
  const valor = num(valorAtual);
  const comNotaExecutada = new Set(
    notas.filter((n) => n.medicao_id && (n.situacao === "liquidada" || n.situacao === "paga")).map((n) => n.medicao_id as string),
  );
  const contadas = medicoes.filter((m) => (m.status === "aprovada" || m.status === "paga") && !comNotaExecutada.has(m.id));
  const idsContadas = new Set(contadas.map((m) => m.id));
  const executadoMedicoes = centavos(contadas.reduce((s, m) => s + num(m.valor_aprovado), 0));
  const executado = centavos(t.liquidada.valor + t.paga.valor + executadoMedicoes + num(executadoOutros));
  const emAndamento = centavos(
    notas
      .filter((n) => (n.situacao === "recebida" || n.situacao === "atestada") && !(n.medicao_id && idsContadas.has(n.medicao_id)))
      .reduce((s, n) => s + num(n.valor), 0),
  );
  const percentual = valor > 0 ? Math.min(100, Math.max(0, Math.round((executado / valor) * 1000) / 10)) : 0;
  return { valorAtual: valor, executado, executadoMedicoes, emAndamento, pago: t.paga.valor, saldo: centavos(valor - executado), percentual };
}

/** Nota × soma dos itens que ela cobra (diferença não impede gravar). */
export function conferirNotaItens(valorNota: Valor, itens: { valor: Valor }[]) {
  const soma = centavos(itens.reduce((s, i) => s + num(i.valor), 0));
  const diferenca = centavos(num(valorNota) - soma);
  return { soma, diferenca, confere: diferenca === 0 };
}

/** Valor para o campo do formulário: "1234,56" (sem milhar, como o usuário edita); vazio sem valor. */
export const valorTexto = (v: number | null | undefined) =>
  v === null || v === undefined || !Number.isFinite(v)
    ? ""
    : v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });

/** Valor sugerido do item na nota: quantidade × valor unitário. */
export const valorItemNota = (quantidade: Valor, valorUnitario: Valor) => centavos(num(quantidade) * num(valorUnitario));

// ---------------------------------------------------------------------------- empenhos
export interface EmpenhoValores {
  exercicio: number;
  valor_empenhado: Valor;
  valor_anulado: Valor;
  valor_liquidado: Valor;
  valor_pago: Valor;
}

export interface TotaisEmpenho {
  empenhado: number;
  anulado: number;
  /** Empenhado − anulado. */
  liquido: number;
  liquidado: number;
  pago: number;
  /** Liquidado − pago. */
  aPagar: number;
}

function somarEmpenhos(lista: EmpenhoValores[]): TotaisEmpenho {
  const empenhado = centavos(lista.reduce((s, e) => s + num(e.valor_empenhado), 0));
  const anulado = centavos(lista.reduce((s, e) => s + num(e.valor_anulado), 0));
  const liquidado = centavos(lista.reduce((s, e) => s + num(e.valor_liquidado), 0));
  const pago = centavos(lista.reduce((s, e) => s + num(e.valor_pago), 0));
  return { empenhado, anulado, liquido: centavos(empenhado - anulado), liquidado, pago, aPagar: centavos(liquidado - pago) };
}

export const totaisEmpenhos = (lista: EmpenhoValores[]) => somarEmpenhos(lista);

/** Por exercício, do mais novo para o mais antigo. */
export function totaisEmpenhosPorExercicio(lista: EmpenhoValores[]): (TotaisEmpenho & { exercicio: number })[] {
  const anos = new Map<number, EmpenhoValores[]>();
  for (const e of lista) anos.set(e.exercicio, [...(anos.get(e.exercicio) ?? []), e]);
  return [...anos.entries()].sort(([a], [b]) => b - a).map(([exercicio, l]) => ({ exercicio, ...somarEmpenhos(l) }));
}

/** Data mais recente do FIP 614 entre os empenhos (null se nenhum tem). */
export function referenciaFiplan(lista: { data_referencia: string | null }[]): string | null {
  return lista.reduce<string | null>((m, e) => (e.data_referencia && (!m || e.data_referencia > m) ? e.data_referencia : m), null);
}

// ---------------------------------------------------------------------------- itens
type ItemValores = {
  id: string;
  quantidade: Valor;
  quantidade_entregue: Valor;
  valor_unitario: Valor;
};

export interface SaldoItem {
  quantidade: number;
  entregue: number;
  saldo: number;
  valorUnitario: number;
  valorTotal: number;
  valorEntregue: number;
  valorSaldo: number;
}

const quatro = (v: number) => Math.round(v * 10_000) / 10_000;

/** Saldo do item: quantidade contratada − entregue (a soma das notas não canceladas, gravada pelo banco). */
export function saldoItem(item: Omit<ItemValores, "id">): SaldoItem {
  const quantidade = num(item.quantidade);
  const entregue = num(item.quantidade_entregue);
  const vu = num(item.valor_unitario);
  const saldo = quatro(quantidade - entregue);
  return {
    quantidade,
    entregue,
    saldo,
    valorUnitario: vu,
    valorTotal: centavos(quantidade * vu),
    valorEntregue: centavos(entregue * vu),
    valorSaldo: centavos(saldo * vu),
  };
}

/** Quanto ainda cabe do item nesta nota: saldo + o que a própria nota já cobrava (ao corrigir). */
export function disponivelItemNaNota(item: Omit<ItemValores, "id">, quantidadeNestaNota: Valor = 0): number {
  return quatro(saldoItem(item).saldo + num(quantidadeNestaNota));
}

// ---------------------------------------------------------------------------- medições
/** O mesmo do gatilho contrato_conferir_medicao (sem nota ligada); "enviada" vem de antes da C3. */
const FLUXO_MEDICAO: Record<SituacaoMedicao, SituacaoMedicao[]> = {
  rascunho: ["aprovada", "rejeitada"],
  enviada: ["aprovada", "rejeitada", "rascunho"],
  aprovada: ["rascunho"],
  rejeitada: ["rascunho"],
  paga: [],
};

export function proximasSituacoesMedicao(atual: string | null | undefined): SituacaoMedicao[] {
  return FLUXO_MEDICAO[(atual ?? "rascunho") as SituacaoMedicao] ?? [];
}

/** Valor que a medição leva para a nota: o aprovado (ou o medido, se ainda sem aprovado). */
export const valorDaMedicao = (m: { valor_aprovado: Valor; valor_medido: Valor }) =>
  m.valor_aprovado !== null && m.valor_aprovado !== undefined ? num(m.valor_aprovado) : num(m.valor_medido);

/**
 * Medições que podem virar nota: aprovadas (ou pagas, de antes) sem nota não cancelada; `notaAtualId` deixa a da
 * própria nota na lista ao corrigir.
 */
export function medicoesParaNota<M extends { id: string; status: string | null }>(
  medicoes: M[],
  notas: { id: string; medicao_id: string | null; situacao: string }[],
  notaAtualId?: string | null,
): M[] {
  const usadas = new Set(
    notas.filter((n) => n.medicao_id && n.situacao !== "cancelada" && n.id !== notaAtualId).map((n) => n.medicao_id as string),
  );
  return medicoes.filter((m) => (m.status === "aprovada" || m.status === "paga") && !usadas.has(m.id));
}

// ---------------------------------------------------------------------------- planilha
type NotaPlanilha = {
  numero: string;
  serie: string | null;
  data_emissao: string;
  data_recebimento: string;
  valor: Valor;
  situacao: string;
  periodo_inicio: string | null;
  periodo_fim: string | null;
  empenho_id: string | null;
  atesto_data: string | null;
  atesto_documento_sei: string | null;
  liquidacao_data: string | null;
  liquidacao_numero: string | null;
  pagamento_data: string | null;
  ob_numero: string | null;
  processo_sei_pagamento: string | null;
  descricao: string | null;
};

const data = (v: string | null) => (v ? formatDateBR(v) : "");

/** Empenho da nota que não está na lista do usuário: ligado pelas passagens (só quem tem as passagens vê o nº). */
export const EMPENHO_PELAS_PASSAGENS = "Empenho ligado pelas passagens";

/** Linhas da planilha das notas do contrato; `empenhos` traduz o id para o nº do empenho. */
export function linhasPlanilhaNotas(notas: NotaPlanilha[], empenhos: ReadonlyMap<string, string>) {
  return notas.map((n) => ({
    "Nota": n.serie ? `${n.numero} / ${n.serie}` : n.numero,
    "Emissão": data(n.data_emissao),
    "Recebimento": data(n.data_recebimento),
    "Valor": formatCurrency(num(n.valor)),
    "Período": n.periodo_inicio ? `${data(n.periodo_inicio)} a ${data(n.periodo_fim)}` : "",
    "Situação": rotuloSituacaoNota(n.situacao),
    "Empenho": n.empenho_id ? empenhos.get(n.empenho_id) ?? EMPENHO_PELAS_PASSAGENS : "",
    "Atesto": n.atesto_data ? `${data(n.atesto_data)} · SEI ${n.atesto_documento_sei ?? ""}` : "",
    "Liquidação": n.liquidacao_data ? `${data(n.liquidacao_data)}${n.liquidacao_numero ? ` · ${n.liquidacao_numero}` : ""}` : "",
    "Pagamento": n.pagamento_data ? `${data(n.pagamento_data)} · OB ${n.ob_numero ?? ""}` : "",
    "Processo SEI do pagamento": n.processo_sei_pagamento ?? "",
    "Descrição": n.descricao ?? "",
  }));
}
