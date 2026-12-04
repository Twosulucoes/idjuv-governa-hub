/**
 * Lança ou corrige a nota fiscal do contrato (C3): nº, série, emissão, recebimento, valor, período, empenho que paga
 * (um dos ligados na aba Empenhos), medição aprovada de origem (preenche valor e período), descrição, processo SEI do
 * pagamento e, quando o contrato tem itens, quantas unidades de cada item a nota cobra (valor sugerido = quantidade ×
 * unitário). Nota e itens vão juntos pela RPC contrato_salvar_nota. Paga, cancelada ou sem `contratos.financeiro`:
 * só leitura. O banco confere tudo (gatilho contrato_conferir_nota).
 */

import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowRightLeft } from "lucide-react";
import { FormSection, StatusBadge } from "@/components/design-system";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useItensContrato } from "@/hooks/useContratos";
import { useEmpenhosDoContrato, useMedicoesContrato, useNotasContrato, useSalvarNota } from "@/hooks/useContratosFinanceiro";
import {
  EMPENHO_PELAS_PASSAGENS,
  conferirNotaItens,
  disponivelItemNaNota,
  medicoesParaNota,
  valorDaMedicao,
  valorItemNota,
  valorTexto,
} from "@/lib/contratos/financeiro";
import { hojeISO } from "@/lib/datas/hojeLocal";
import { formatCurrency, formatDateBR } from "@/lib/formatters";
import { lerNumeroBr } from "@/lib/pca/numero";
import { rotuloSituacaoNota, type ContratoFicha, type ItemContrato, type NotaComItens } from "@/types/contratos";
import { TOM_NOTA } from "./tonsFinanceiro";

const NENHUM = "nenhum";
const QTD = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 });
const qtdTexto = (v: number | null | undefined) =>
  v === null || v === undefined ? "" : v.toLocaleString("pt-BR", { maximumFractionDigits: 4, useGrouping: false });
const positivo = (t: string) => Number.isFinite(lerNumeroBr(t)) && lerNumeroBr(t) > 0;

const schema = z
  .object({
    numero: z.string().trim().min(1, "Informe o nº da nota").max(40),
    serie: z.string().trim().max(10, "Até 10 caracteres"),
    data_emissao: z.string().min(1, "Informe a emissão"),
    data_recebimento: z.string().min(1, "Informe o recebimento"),
    valor: z.string().trim().refine(positivo, "Valor maior que zero (ex.: 12.500,00)"),
    periodo_inicio: z.string(),
    periodo_fim: z.string(),
    empenho_id: z.string(),
    medicao_id: z.string(),
    descricao: z.string().trim().max(1000),
    processo_sei_pagamento: z.string().trim().max(60),
    observacoes: z.string().trim().max(2000),
  })
  .superRefine((d, ctx) => {
    const erro = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    if (d.data_emissao && d.data_recebimento && d.data_recebimento < d.data_emissao) {
      erro("data_recebimento", "O recebimento não pode ser antes da emissão");
    }
    if (d.periodo_inicio && d.periodo_fim && d.periodo_fim < d.periodo_inicio) erro("periodo_fim", "O fim vem antes do início");
    if (!!d.periodo_inicio !== !!d.periodo_fim) erro(d.periodo_inicio ? "periodo_fim" : "periodo_inicio", "Informe o início e o fim do período");
  });

type FormData = z.infer<typeof schema>;
type ItemDigitado = { quantidade: string; valor: string };

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contrato: Pick<ContratoFicha, "id" | "numero_contrato" | "ano" | "status">;
  /** null = nova nota. */
  nota: NotaComItens | null;
  /** Nova nota a partir desta medição aprovada (aba Medições, "Gerar nota"). */
  medicaoInicialId?: string | null;
  podeEditar: boolean;
  aoMudarSituacao?: (n: NotaComItens) => void;
}

export function NotaFiscalFormDialog({ open, onOpenChange, contrato, nota, medicaoInicialId, podeEditar, aoMudarSituacao }: Props) {
  const salvar = useSalvarNota();
  const itensContrato = useItensContrato(contrato.id);
  const empenhos = useEmpenhosDoContrato(contrato.id);
  const medicoes = useMedicoesContrato(contrato.id);
  const notas = useNotasContrato(contrato.id);
  const travada = !!nota && (nota.situacao === "paga" || nota.situacao === "cancelada");
  const edita = podeEditar && !travada;
  const form = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: {
      numero: "",
      serie: "",
      data_emissao: "",
      data_recebimento: "",
      valor: "",
      periodo_inicio: "",
      periodo_fim: "",
      empenho_id: NENHUM,
      medicao_id: NENHUM,
      descricao: "",
      processo_sei_pagamento: "",
      observacoes: "",
    },
  });
  // item_id → quantidade e valor digitados
  const [itens, setItens] = useState<Record<string, ItemDigitado>>({});
  const [erroItens, setErroItens] = useState<string | null>(null);

  const disponiveis = useMemo(
    () => medicoesParaNota(medicoes.data ?? [], notas.data ?? [], nota?.id),
    [medicoes.data, notas.data, nota?.id],
  );

  const aplicarMedicao = (id: string) => {
    const m = (medicoes.data ?? []).find((x) => x.id === id);
    if (!m) return;
    form.setValue("valor", valorTexto(valorDaMedicao(m)));
    form.setValue("periodo_inicio", m.periodo_inicio);
    form.setValue("periodo_fim", m.periodo_fim);
    if (!form.getValues("descricao")) form.setValue("descricao", `Medição nº ${m.numero_medicao}`);
    if (!form.getValues("numero") && m.nota_fiscal_numero) form.setValue("numero", m.nota_fiscal_numero);
  };

  useEffect(() => {
    if (!open) return;
    form.reset({
      numero: nota?.numero ?? "",
      serie: nota?.serie ?? "",
      data_emissao: nota?.data_emissao ?? "",
      data_recebimento: nota?.data_recebimento ?? hojeISO(),
      valor: nota ? valorTexto(Number(nota.valor)) : "",
      periodo_inicio: nota?.periodo_inicio ?? "",
      periodo_fim: nota?.periodo_fim ?? "",
      empenho_id: nota?.empenho_id ?? (empenhos.data?.length === 1 ? empenhos.data[0].empenho_id : NENHUM),
      medicao_id: nota?.medicao_id ?? medicaoInicialId ?? NENHUM,
      descricao: nota?.descricao ?? "",
      processo_sei_pagamento: nota?.processo_sei_pagamento ?? "",
      observacoes: nota?.observacoes ?? "",
    });
    setItens(Object.fromEntries((nota?.itens ?? []).map((i) => [i.item_id, { quantidade: qtdTexto(Number(i.quantidade)), valor: valorTexto(Number(i.valor)) }])));
    setErroItens(null);
    if (!nota && medicaoInicialId) aplicarMedicao(medicaoInicialId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reabrir zera o formulário
  }, [open, nota, medicaoInicialId]);

  // Empenhos e medições podem chegar depois de abrir: aplica o padrão só se o campo ainda está vazio
  useEffect(() => {
    if (!open || nota || empenhos.data?.length !== 1) return;
    if (form.getValues("empenho_id") === NENHUM) form.setValue("empenho_id", empenhos.data[0].empenho_id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só quando a lista chega
  }, [open, nota, empenhos.data]);

  useEffect(() => {
    if (!open || nota || !medicaoInicialId || !medicoes.data) return;
    if (!form.getValues("valor")) {
      form.setValue("medicao_id", medicaoInicialId);
      aplicarMedicao(medicaoInicialId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só quando a lista chega
  }, [open, nota, medicaoInicialId, medicoes.data]);

  const valorNota = form.watch("valor");
  const listaItens = itensContrato.data ?? [];
  // quem só lê vê os itens da nota; quem edita vê todos para marcar
  const itensVisiveis = listaItens.filter((i) => edita || i.id in itens);
  // o empenho da nota pode ter sido ligado pelas passagens, que só quem tem as passagens vê
  const empenhoOculto = !!nota?.empenho_id && !empenhos.isLoading && !(empenhos.data ?? []).some((e) => e.empenho_id === nota.empenho_id);
  const marcados = Object.entries(itens).map(([item_id, d]) => ({ item_id, quantidade: lerNumeroBr(d.quantidade), valor: lerNumeroBr(d.valor) }));
  const conf = conferirNotaItens(Number.isFinite(lerNumeroBr(valorNota ?? "")) ? lerNumeroBr(valorNota ?? "") : 0, marcados.map((m) => ({ valor: Number.isFinite(m.valor) ? m.valor : 0 })));
  const qtdNestaNota = (itemId: string) => Number(nota?.itens.find((i) => i.item_id === itemId)?.quantidade ?? 0);

  const alternar = (item: ItemContrato, marcar: boolean) =>
    setItens((atual) => {
      const novo = { ...atual };
      if (marcar) novo[item.id] = { quantidade: "1", valor: valorTexto(valorItemNota(1, item.valor_unitario)) };
      else delete novo[item.id];
      return novo;
    });

  const mudarQuantidade = (item: ItemContrato, texto: string) =>
    setItens((atual) => {
      const q = lerNumeroBr(texto);
      return {
        ...atual,
        [item.id]: { quantidade: texto, valor: Number.isFinite(q) ? valorTexto(valorItemNota(q, item.valor_unitario)) : atual[item.id]?.valor ?? "" },
      };
    });

  const onSubmit = async (d: FormData) => {
    if (marcados.some((m) => !(m.quantidade > 0))) return setErroItens("Quantidade de cada item marcado: maior que zero.");
    if (marcados.some((m) => !(m.valor >= 0))) return setErroItens("Confira o valor de cada item marcado.");
    setErroItens(null);
    const ou = (t: string) => t.trim() || null;
    try {
      await salvar.mutateAsync({
        id: nota?.id,
        contrato_id: contrato.id,
        numero: d.numero.trim(),
        serie: ou(d.serie),
        data_emissao: d.data_emissao,
        data_recebimento: d.data_recebimento,
        valor: lerNumeroBr(d.valor),
        empenho_id: d.empenho_id === NENHUM ? null : d.empenho_id,
        medicao_id: d.medicao_id === NENHUM ? null : d.medicao_id,
        periodo_inicio: d.periodo_inicio || null,
        periodo_fim: d.periodo_fim || null,
        descricao: ou(d.descricao),
        processo_sei_pagamento: ou(d.processo_sei_pagamento),
        observacoes: ou(d.observacoes),
        itens: marcados,
      });
      onOpenChange(false);
    } catch {
      // erro já exibido pelo toast da mutation; o diálogo continua aberto
    }
  };

  const campo = (name: keyof FormData, rotulo: string, extra: React.ComponentProps<typeof Input> & { ajuda?: string } = {}) => {
    const { ajuda, ...props } = extra;
    return (
      <FormField
        control={form.control}
        name={name}
        render={({ field }) => (
          <FormItem>
            <FormLabel>{rotulo}</FormLabel>
            <FormControl>
              <Input {...props} disabled={!edita} value={field.value ?? ""} onChange={field.onChange} onBlur={field.onBlur} name={field.name} ref={field.ref} />
            </FormControl>
            {ajuda && <FormDescription>{ajuda}</FormDescription>}
            <FormMessage />
          </FormItem>
        )}
      />
    );
  };

  const texto = (name: "descricao" | "observacoes", rotulo: string, max: number) => (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{rotulo}</FormLabel>
          <FormControl><Textarea rows={2} maxLength={max} disabled={!edita} {...field} /></FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );

  const medicaoAtual = nota?.medicao_id ? (medicoes.data ?? []).find((m) => m.id === nota.medicao_id) : undefined;
  const opcoesMedicao = medicaoAtual && !disponiveis.some((m) => m.id === medicaoAtual.id) ? [medicaoAtual, ...disponiveis] : disponiveis;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            {nota ? `Nota ${nota.numero}${nota.serie ? ` / ${nota.serie}` : ""}` : "Lançar nota fiscal"}
            {nota && <StatusBadge tom={TOM_NOTA[nota.situacao] ?? "neutro"} icone={false}>{rotuloSituacaoNota(nota.situacao)}</StatusBadge>}
          </DialogTitle>
          <DialogDescription>
            Contrato {contrato.numero_contrato}/{contrato.ano}.{" "}
            {edita ? "A nota entra como recebida; o atesto, a liquidação e o pagamento se registram em \"Mudar situação\"." : "Nota do contratado e os itens que ela cobra."}
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6" noValidate>
            <FormSection titulo="Nota" colunas={3}>
              {campo("numero", "Nº da nota *", { maxLength: 40 })}
              {campo("serie", "Série", { maxLength: 10 })}
              {campo("valor", "Valor (R$) *", { inputMode: "decimal", placeholder: "0,00" })}
              {campo("data_emissao", "Emissão *", { type: "date" })}
              {campo("data_recebimento", "Recebimento *", { type: "date", ajuda: "Conta o prazo do atesto." })}
              {campo("processo_sei_pagamento", "Processo SEI do pagamento", { maxLength: 60 })}
            </FormSection>

            <FormSection titulo="Origem e empenho" colunas={2}>
              <FormField
                control={form.control}
                name="empenho_id"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Empenho que paga</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange} disabled={!edita}>
                      <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                      <SelectContent>
                        <SelectItem value={NENHUM}>Ainda não definido</SelectItem>
                        {(empenhos.data ?? []).map((e) => (
                          <SelectItem key={e.empenho_id} value={e.empenho_id}>{e.numero} · {e.exercicio}</SelectItem>
                        ))}
                        {empenhoOculto && <SelectItem value={nota!.empenho_id!}>{EMPENHO_PELAS_PASSAGENS}</SelectItem>}
                      </SelectContent>
                    </Select>
                    <FormDescription>
                      {empenhos.data?.length ? "Obrigatório para liquidar." : "Nenhum empenho ligado: ligue na aba Empenhos (obrigatório para liquidar)."}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="medicao_id"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Medição aprovada</FormLabel>
                    <Select
                      value={field.value}
                      onValueChange={(v) => {
                        field.onChange(v);
                        if (v !== NENHUM) aplicarMedicao(v);
                      }}
                      disabled={!edita}
                    >
                      <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                      <SelectContent>
                        <SelectItem value={NENHUM}>Sem medição</SelectItem>
                        {opcoesMedicao.map((m) => (
                          <SelectItem key={m.id} value={m.id}>
                            Nº {m.numero_medicao} · {formatDateBR(m.periodo_inicio)} a {formatDateBR(m.periodo_fim)} · {formatCurrency(valorDaMedicao(m))}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormDescription>Ao escolher, o valor e o período vêm da medição.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {campo("periodo_inicio", "Período: início", { type: "date" })}
              {campo("periodo_fim", "Período: fim", { type: "date" })}
            </FormSection>

            <FormSection titulo="Descrição" colunas={2}>
              {texto("descricao", "Descrição", 1000)}
              {texto("observacoes", "Observações", 2000)}
            </FormSection>

            {nota && nota.situacao !== "recebida" && (
              <dl className="grid gap-2 rounded-md border border-border p-3 text-sm sm:grid-cols-2">
                {nota.atesto_data && <div><dt className="text-muted-foreground">Atesto</dt><dd>{formatDateBR(nota.atesto_data)} · SEI {nota.atesto_documento_sei}</dd></div>}
                {nota.liquidacao_data && <div><dt className="text-muted-foreground">Liquidação</dt><dd>{formatDateBR(nota.liquidacao_data)}{nota.liquidacao_numero ? ` · ${nota.liquidacao_numero}` : ""}</dd></div>}
                {nota.pagamento_data && <div><dt className="text-muted-foreground">Pagamento</dt><dd>{formatDateBR(nota.pagamento_data)} · OB {nota.ob_numero}</dd></div>}
                {nota.cancelamento_motivo && <div className="sm:col-span-2"><dt className="text-muted-foreground">Motivo do cancelamento</dt><dd>{nota.cancelamento_motivo}</dd></div>}
              </dl>
            )}

            {itensVisiveis.length > 0 && (
              <fieldset className="space-y-2">
                <legend className="text-h3 text-foreground">Itens que a nota cobra {edita && <span className="text-sm font-normal text-muted-foreground">(opcional; conta no saldo de cada item)</span>}</legend>
                <ul className="divide-y divide-border rounded-md border border-border">
                  {itensVisiveis.map((i) => {
                      const marcado = i.id in itens;
                      const disponivel = disponivelItemNaNota(i, qtdNestaNota(i.id));
                      const q = marcado ? lerNumeroBr(itens[i.id].quantidade) : 0;
                      const passou = marcado && Number.isFinite(q) && q > disponivel;
                      return (
                        <li key={i.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
                          <div className="flex min-w-0 flex-1 items-start gap-3">
                            {edita && <Checkbox id={`nit-${i.id}`} checked={marcado} onCheckedChange={(c) => alternar(i, c === true)} className="mt-0.5" />}
                            <label htmlFor={`nit-${i.id}`} className="min-w-0 text-sm">
                              <span className="font-medium">Item {i.numero_item}</span> · {i.descricao}
                              <span className="block text-muted-foreground">
                                {formatCurrency(Number(i.valor_unitario))} por {i.unidade_medida} · saldo {QTD.format(disponivel)}
                              </span>
                              {passou && <span className="block font-medium text-warning">Passa do saldo do item.</span>}
                            </label>
                          </div>
                          {marcado && (
                            <div className="flex gap-2">
                              <Input
                                aria-label={`Quantidade do item ${i.numero_item}`}
                                inputMode="decimal"
                                className="sm:w-24 sm:text-right"
                                value={itens[i.id].quantidade}
                                disabled={!edita}
                                onChange={(e) => mudarQuantidade(i, e.target.value)}
                              />
                              <Input
                                aria-label={`Valor do item ${i.numero_item}`}
                                inputMode="decimal"
                                className="sm:w-32 sm:text-right"
                                value={itens[i.id].valor}
                                disabled={!edita}
                                onChange={(e) => setItens((a) => ({ ...a, [i.id]: { ...a[i.id], valor: e.target.value } }))}
                              />
                            </div>
                          )}
                        </li>
                      );
                    })}
                </ul>
                {marcados.length > 0 && (
                  <div className="flex flex-wrap justify-between gap-2 rounded-md bg-muted/50 px-3 py-2 text-sm" role="status">
                    <span>{marcados.length} {marcados.length === 1 ? "item" : "itens"} · soma <span className="tabular-nums">{formatCurrency(conf.soma)}</span></span>
                    <span className={conf.confere ? "" : "font-medium text-warning"}>
                      {conf.confere ? "Nota confere com os itens" : `Diferença da nota: ${formatCurrency(conf.diferenca)}`}
                    </span>
                  </div>
                )}
                {erroItens && <p className="text-sm font-medium text-destructive" role="alert">{erroItens}</p>}
              </fieldset>
            )}

            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{edita ? "Cancelar" : "Fechar"}</Button>
              {nota && podeEditar && nota.situacao !== "cancelada" && aoMudarSituacao && (
                <Button type="button" variant="outline" onClick={() => aoMudarSituacao(nota)}>
                  <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />
                  Mudar situação
                </Button>
              )}
              {edita && <Button type="submit" disabled={salvar.isPending}>{nota ? "Salvar" : "Lançar"}</Button>}
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
