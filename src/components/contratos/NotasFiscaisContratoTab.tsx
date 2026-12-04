/**
 * Aba Notas fiscais da ficha (C3): as notas do contratado com a situação (recebida → atestada → liquidada → paga ou
 * cancelada), o selo "sem atesto" para a recebida há mais de DIAS_SEM_ATESTO dias, os totais por situação, o filtro
 * por situação e a planilha. Lançar, corrigir, mudar a situação e apagar (só recebida) exigem contratos.financeiro
 * (conferido também no banco, que recalcula o executado e o saldo do contrato e dos itens).
 */

import { useMemo, useState } from "react";
import { ArrowRightLeft, FileSpreadsheet, Plus, Receipt, Trash2 } from "lucide-react";
import { DataTable, StatusBadge, type ColunaTabela } from "@/components/design-system";
import { NotaFiscalFormDialog } from "@/components/contratos/NotaFiscalFormDialog";
import { SituacaoNotaDialog } from "@/components/contratos/SituacaoNotaDialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { exportarParaExcel } from "@/export/exportExcel";
import { LIMITE_NOTAS, useEmpenhosDoContrato, useExcluirNota, useNotasContrato } from "@/hooks/useContratosFinanceiro";
import {
  DIAS_SEM_ATESTO,
  EMPENHO_PELAS_PASSAGENS,
  diasSemAtesto,
  linhasPlanilhaNotas,
  notaSemAtesto,
  totaisNotasPorSituacao,
} from "@/lib/contratos/financeiro";
import { hojeISO } from "@/lib/datas/hojeLocal";
import { formatCurrency, formatDateBR } from "@/lib/formatters";
import { SITUACOES_NOTA, rotuloSituacaoNota, type ContratoFicha, type NotaComItens, type SituacaoNota } from "@/types/contratos";
import { TOM_NOTA } from "./tonsFinanceiro";

interface Props {
  contrato: ContratoFicha;
  podeFinanceiro: boolean;
}

const TODAS = "todas";

export function NotasFiscaisContratoTab({ contrato: c, podeFinanceiro }: Props) {
  const notas = useNotasContrato(c.id);
  const empenhos = useEmpenhosDoContrato(c.id);
  const excluir = useExcluirNota();
  const [filtro, setFiltro] = useState<SituacaoNota | typeof TODAS>(TODAS);
  const [aberta, setAberta] = useState<NotaComItens | "nova" | null>(null);
  const [mudando, setMudando] = useState<NotaComItens | null>(null);
  const [apagando, setApagando] = useState<NotaComItens | null>(null);

  const hoje = hojeISO();
  const lista = useMemo(() => notas.data ?? [], [notas.data]);
  const totais = useMemo(() => totaisNotasPorSituacao(lista), [lista]);
  const filtradas = filtro === TODAS ? lista : lista.filter((n) => n.situacao === filtro);
  const numeroEmpenho = useMemo(() => new Map((empenhos.data ?? []).map((e) => [e.empenho_id, e.numero])), [empenhos.data]);
  const semAtesto = lista.filter((n) => notaSemAtesto(n, hoje)).length;
  const podeLancar = podeFinanceiro && c.status !== "rascunho";

  const colunas: ColunaTabela<NotaComItens>[] = [
    {
      id: "numero",
      cabecalho: "Nota",
      celula: (n) => {
        const atrasada = notaSemAtesto(n, hoje);
        return (
          <span className="flex flex-col gap-1">
            <span className="font-medium">{n.numero}{n.serie ? ` / ${n.serie}` : ""}</span>
            {atrasada && <Badge variant="destructive" className="w-fit">Sem atesto há {diasSemAtesto(n, hoje)} dias</Badge>}
          </span>
        );
      },
      ordenarPor: (n) => n.numero,
      buscarPor: (n) => `${n.numero} ${n.serie ?? ""} ${n.descricao ?? ""} ${n.ob_numero ?? ""}`,
      mobile: "titulo",
    },
    { id: "emissao", cabecalho: "Emissão", celula: (n) => formatDateBR(n.data_emissao), ordenarPor: (n) => n.data_emissao },
    { id: "recebimento", cabecalho: "Recebimento", celula: (n) => formatDateBR(n.data_recebimento), ordenarPor: (n) => n.data_recebimento },
    {
      id: "valor",
      cabecalho: "Valor",
      celula: (n) => <span className="tabular-nums">{formatCurrency(Number(n.valor))}</span>,
      ordenarPor: (n) => Number(n.valor),
      alinhamento: "direita",
    },
    { id: "empenho", cabecalho: "Empenho", celula: (n) => (n.empenho_id ? numeroEmpenho.get(n.empenho_id) ?? EMPENHO_PELAS_PASSAGENS : "—") },
    {
      id: "situacao",
      cabecalho: "Situação",
      celula: (n) => <StatusBadge tom={TOM_NOTA[n.situacao] ?? "neutro"} icone={false}>{rotuloSituacaoNota(n.situacao)}</StatusBadge>,
      ordenarPor: (n) => n.situacao,
    },
  ];

  return (
    <div className="space-y-4">
      {c.status === "rascunho" && (
        <Alert>
          <AlertDescription>Nota fiscal só entra em contrato assinado: tire o contrato do rascunho antes.</AlertDescription>
        </Alert>
      )}
      {lista.length >= LIMITE_NOTAS && (
        <Alert>
          <AlertDescription>Lista cortada nas {LIMITE_NOTAS} notas mais recentes: refine o filtro ou a busca para achar as mais antigas.</AlertDescription>
        </Alert>
      )}
      {semAtesto > 0 && (
        <Alert variant="destructive">
          <AlertDescription>
            {semAtesto === 1 ? "1 nota recebida está" : `${semAtesto} notas recebidas estão`} há mais de {DIAS_SEM_ATESTO} dias sem atesto do fiscal.
          </AlertDescription>
        </Alert>
      )}

      {lista.length > 0 && (
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(["recebida", "atestada", "liquidada", "paga"] as const).map((s) => (
            <div key={s} className="rounded-md border border-border p-3">
              <dt className="text-sm text-muted-foreground">{rotuloSituacaoNota(s)}{totais[s].quantidade ? ` (${totais[s].quantidade})` : ""}</dt>
              <dd className="font-semibold tabular-nums">{formatCurrency(totais[s].valor)}</dd>
            </div>
          ))}
        </dl>
      )}

      <DataTable
        rotulo="Notas fiscais do contrato"
        dados={filtradas}
        colunas={colunas}
        chaveLinha={(n) => n.id}
        carregando={notas.isLoading}
        erro={notas.isError ? "Não foi possível carregar as notas." : null}
        aoTentarNovamente={() => notas.refetch()}
        busca={{ placeholder: "Buscar por nº, descrição ou OB" }}
        aoClicarLinha={(n) => setAberta(n)}
        filtros={
          <div className="flex flex-wrap gap-2">
            <Select value={filtro} onValueChange={(v) => setFiltro(v as SituacaoNota | typeof TODAS)}>
              <SelectTrigger className="w-full sm:w-44" aria-label="Situação"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={TODAS}>Todas as situações</SelectItem>
                {SITUACOES_NOTA.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
              </SelectContent>
            </Select>
            {filtradas.length > 0 && (
              <Button
                variant="outline"
                onClick={() => exportarParaExcel(linhasPlanilhaNotas(filtradas, numeroEmpenho), `notas-contrato-${c.numero_contrato}-${c.ano}`, "Notas fiscais")}
              >
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                Planilha
              </Button>
            )}
            {podeLancar && (
              <Button onClick={() => setAberta("nova")}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Lançar nota
              </Button>
            )}
          </div>
        }
        acoesLinha={podeFinanceiro ? (n) => (
          <div className="flex justify-end gap-1">
            {n.situacao !== "cancelada" && (
              <Button variant="ghost" size="icon" aria-label={`Mudar situação da nota ${n.numero}`} onClick={() => setMudando(n)}>
                <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
            {n.situacao === "recebida" && (
              <Button variant="ghost" size="icon" aria-label={`Apagar nota ${n.numero}`} onClick={() => setApagando(n)}>
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
          </div>
        ) : undefined}
        rodape={(linhas) => (
          <span className="text-sm">
            {linhas.length} {linhas.length === 1 ? "nota" : "notas"} · <span className="tabular-nums">{formatCurrency(linhas.reduce((s, n) => s + Number(n.valor), 0))}</span>
          </span>
        )}
        vazio={{
          icone: Receipt,
          titulo: filtro === TODAS ? "Nenhuma nota fiscal" : `Nenhuma nota ${rotuloSituacaoNota(filtro).toLowerCase()}`,
          descricao: podeLancar ? "Lance as notas do contratado assim que chegarem: o prazo do atesto conta do recebimento." : "O financeiro ainda não lançou notas neste contrato.",
        }}
      />

      <NotaFiscalFormDialog
        open={!!aberta}
        onOpenChange={(v) => !v && setAberta(null)}
        contrato={c}
        nota={aberta && aberta !== "nova" ? aberta : null}
        podeEditar={podeFinanceiro}
        aoMudarSituacao={(n) => { setAberta(null); setMudando(n); }}
      />
      <SituacaoNotaDialog open={!!mudando} onOpenChange={(v) => !v && setMudando(null)} nota={mudando} />
      <AlertDialog open={!!apagando} onOpenChange={(v) => !v && setApagando(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Apagar a nota {apagando?.numero}?</AlertDialogTitle>
            <AlertDialogDescription>
              Só nota recebida (sem atesto) se apaga; os itens dela voltam ao saldo. Depois do atesto, cancele com o motivo. A exclusão fica na trilha.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction
              disabled={excluir.isPending}
              onClick={() => apagando && excluir.mutate({ id: apagando.id, contrato_id: c.id })}
            >
              Apagar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
