/**
 * Registra ou corrige a medição do contrato (C3): período, valor medido, nº da nota fiscal (se o contratado já
 * mandou) e observações. Nasce em rascunho com o próximo nº do contrato (o banco numera); só o rascunho se corrige.
 * Exige contratos.financeiro ou contratos.editar (conferido também no banco).
 */

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useSalvarMedicao } from "@/hooks/useContratosFinanceiro";
import { lerNumeroBr } from "@/lib/pca/numero";
import type { Medicao } from "@/types/contratos";

const schema = z
  .object({
    periodo_inicio: z.string().min(1, "Informe o início"),
    periodo_fim: z.string().min(1, "Informe o fim"),
    valor_medido: z.string().trim().refine((t) => Number.isFinite(lerNumeroBr(t)) && lerNumeroBr(t) > 0, "Valor maior que zero (ex.: 8.000,00)"),
    nota_fiscal_numero: z.string().trim().max(40),
    observacoes: z.string().trim().max(2000),
  })
  .refine((d) => !d.periodo_inicio || !d.periodo_fim || d.periodo_fim >= d.periodo_inicio, {
    path: ["periodo_fim"],
    message: "O fim vem antes do início",
  });

type FormData = z.infer<typeof schema>;

const valorTexto = (v: number | null | undefined) =>
  v === null || v === undefined ? "" : v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });

interface Props {
  /** "nova" abre em branco; uma medição em rascunho abre para corrigir. */
  medicao: Medicao | "nova" | null;
  contratoId: string;
  onClose: () => void;
}

export function MedicaoFormDialog({ medicao, contratoId, onClose }: Props) {
  const salvar = useSalvarMedicao();
  const existente = medicao && medicao !== "nova" ? medicao : null;
  const form = useForm<FormData>({ resolver: zodResolver(schema) });

  useEffect(() => {
    if (!medicao) return;
    form.reset({
      periodo_inicio: existente?.periodo_inicio ?? "",
      periodo_fim: existente?.periodo_fim ?? "",
      valor_medido: valorTexto(existente ? Number(existente.valor_medido) : null),
      nota_fiscal_numero: existente?.nota_fiscal_numero ?? "",
      observacoes: existente?.observacoes ?? "",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reabrir zera o formulário
  }, [medicao]);

  const onSubmit = async (d: FormData) => {
    try {
      await salvar.mutateAsync({
        id: existente?.id,
        contrato_id: contratoId,
        periodo_inicio: d.periodo_inicio,
        periodo_fim: d.periodo_fim,
        valor_medido: lerNumeroBr(d.valor_medido),
        nota_fiscal_numero: d.nota_fiscal_numero.trim() || null,
        observacoes: d.observacoes.trim() || null,
      });
      onClose();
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
              <Input {...props} value={field.value ?? ""} onChange={field.onChange} onBlur={field.onBlur} name={field.name} ref={field.ref} />
            </FormControl>
            {ajuda && <FormDescription>{ajuda}</FormDescription>}
            <FormMessage />
          </FormItem>
        )}
      />
    );
  };

  return (
    <Dialog open={!!medicao} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{existente ? `Corrigir a medição nº ${existente.numero_medicao}` : "Registrar medição"}</DialogTitle>
          <DialogDescription>
            {existente ? "Só a medição em rascunho se corrige." : "Entra em rascunho com o próximo nº do contrato; depois, aprove (com o valor aprovado) ou rejeite."}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4" noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              {campo("periodo_inicio", "Período: início *", { type: "date" })}
              {campo("periodo_fim", "Período: fim *", { type: "date" })}
              {campo("valor_medido", "Valor medido (R$) *", { inputMode: "decimal", placeholder: "0,00" })}
              {campo("nota_fiscal_numero", "Nº da nota fiscal", { maxLength: 40, ajuda: "Se o contratado já mandou." })}
            </div>
            <FormField
              control={form.control}
              name="observacoes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Observações</FormLabel>
                  <FormControl><Textarea rows={3} maxLength={2000} {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={onClose}>Voltar</Button>
              <Button type="submit" disabled={salvar.isPending}>{existente ? "Salvar" : "Registrar"}</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
