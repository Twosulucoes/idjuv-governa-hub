/**
 * Saldo do contrato no alto da ficha (C3): valor atual, executado (o mesmo cálculo do banco: notas liquidadas e pagas,
 * medições aprovadas ainda sem nota liquidada ou paga e, no contrato da agência, as faturas das passagens), em
 * andamento (notas recebidas e atestadas) e saldo, com a barra do executado; e, quando há empenhos ligados que o
 * usuário pode ver, o empenhado, o liquidado e o pago pelo FIPLAN.
 */

import { Progress } from "@/components/ui/progress";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useEmpenhosDoContrato, useMedicoesContrato, useNotasContrato } from "@/hooks/useContratosFinanceiro";
import { resumoSaldoContrato, totaisEmpenhos } from "@/lib/contratos/financeiro";
import { formatCurrency } from "@/lib/formatters";
import type { ContratoFicha } from "@/types/contratos";

function Numero({ rotulo, valor, ajuda, alerta }: { rotulo: string; valor: number; ajuda?: string; alerta?: boolean }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-sm text-muted-foreground">{rotulo}</dt>
      <dd className={alerta ? "text-lg font-semibold tabular-nums text-destructive" : "text-lg font-semibold tabular-nums"}>{formatCurrency(valor)}</dd>
      {ajuda && <dd className="text-xs text-muted-foreground">{ajuda}</dd>}
    </div>
  );
}

export function SaldoContratoCard({ contrato: c }: { contrato: ContratoFicha }) {
  const notas = useNotasContrato(c.id);
  const empenhos = useEmpenhosDoContrato(c.id);
  const medicoes = useMedicoesContrato(c.id);

  if (notas.isLoading || medicoes.isLoading) return <Skeleton className="h-28" />;
  if (notas.isError || medicoes.isError) return null;

  const lista = notas.data ?? [];
  const meds = medicoes.data ?? [];
  // Executado e saldo são os gravados pelo banco (fonte da verdade); o cálculo local só explica de onde vêm.
  const local = resumoSaldoContrato(c.valor_atual, lista, meds);
  const executado = Number(c.valor_executado ?? 0);
  const saldo = c.saldo_contrato !== null && c.saldo_contrato !== undefined ? Number(c.saldo_contrato) : Math.round((local.valorAtual - executado) * 100) / 100;
  const percentual = local.valorAtual > 0 ? Math.min(100, Math.max(0, Math.round((executado / local.valorAtual) * 1000) / 10)) : 0;
  // o que o banco soma além das notas e medições: faturas das passagens (contrato da agência) ou o executado de antes
  const outros = Math.max(0, Math.round((executado - local.executado) * 100) / 100);
  const origem = [
    "notas liquidadas e pagas",
    local.executadoMedicoes > 0 && "medições aprovadas sem nota liquidada ou paga",
    outros > 0 && (c.controla_passagens ? "faturas das passagens" : "executado registrado antes das notas"),
  ]
    .filter(Boolean)
    .join(", ");
  const r = { valorAtual: local.valorAtual, executado, emAndamento: local.emAndamento, saldo, percentual };
  const emp = empenhos.data?.length ? totaisEmpenhos(empenhos.data) : null;

  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Numero rotulo="Valor atual" valor={r.valorAtual} />
          <Numero rotulo="Executado" valor={r.executado} ajuda={origem} />
          <Numero rotulo="Em andamento" valor={r.emAndamento} ajuda="notas recebidas e atestadas" />
          <Numero rotulo="Saldo" valor={r.saldo} alerta={r.saldo < 0} ajuda={r.saldo < 0 ? "o executado passou do valor atual" : undefined} />
        </dl>
        <div className="space-y-1">
          <Progress value={r.percentual} aria-label={`Executado: ${r.percentual.toLocaleString("pt-BR")}% do valor atual`} />
          <p className="text-xs text-muted-foreground">{r.percentual.toLocaleString("pt-BR")}% do valor atual executado</p>
        </div>
        {emp && (
          <dl className="grid grid-cols-2 gap-4 border-t border-border pt-4 lg:grid-cols-4">
            <Numero rotulo="Empenhado" valor={emp.liquido} ajuda="menos o anulado, pelo FIP 614" />
            <Numero rotulo="Liquidado no FIPLAN" valor={emp.liquidado} />
            <Numero rotulo="Pago no FIPLAN" valor={emp.pago} />
            <Numero rotulo="Empenhado sem executar" valor={Math.round((emp.liquido - r.executado) * 100) / 100} alerta={emp.liquido - r.executado < 0} ajuda="empenhado − executado" />
          </dl>
        )}
      </CardContent>
    </Card>
  );
}
