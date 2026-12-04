/**
 * Aba Medições da ficha (C3; serviço medido e obra): a lista das medições (nº, período, valor medido e aprovado,
 * situação e a nota que saiu dela), registrar e corrigir o rascunho, aprovar com o valor aprovado, rejeitar com o
 * motivo, voltar a rascunho (enquanto não virou nota), apagar o rascunho e "Gerar nota", que abre a nota fiscal já
 * com o valor e o período da medição aprovada. Medição grava com contratos.financeiro ou contratos.editar; apagar e
 * gerar nota, só com financeiro (o banco confere tudo). O executado do contrato sai das notas, não das medições.
 */

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, FilePlus2, Pencil, Plus, Ruler, Trash2, Undo2, XCircle } from "lucide-react";
import { DataTable, StatusBadge, type ColunaTabela } from "@/components/design-system";
import { MedicaoFormDialog } from "@/components/contratos/MedicaoFormDialog";
import { NotaFiscalFormDialog } from "@/components/contratos/NotaFiscalFormDialog";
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
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useExcluirMedicao, useMedicoesContrato, useMudarSituacaoMedicao, useNotasContrato } from "@/hooks/useContratosFinanceiro";
import { proximasSituacoesMedicao } from "@/lib/contratos/financeiro";
import { formatCurrency, formatDateBR } from "@/lib/formatters";
import { lerNumeroBr } from "@/lib/pca/numero";
import { rotuloSituacaoMedicao, rotuloSituacaoNota, type ContratoFicha, type Medicao } from "@/types/contratos";
import { TOM_MEDICAO } from "./tonsFinanceiro";

interface Props {
  contrato: ContratoFicha;
  /** contratos.financeiro ou contratos.editar. */
  podeGravar: boolean;
  /** contratos.financeiro: apaga o rascunho e gera a nota. */
  podeFinanceiro: boolean;
}

type Decisao = { medicao: Medicao; para: "aprovada" | "rejeitada" | "rascunho" };

const valorTexto = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });

export function MedicoesContratoTab({ contrato: c, podeGravar, podeFinanceiro }: Props) {
  const medicoes = useMedicoesContrato(c.id);
  const notas = useNotasContrato(c.id);
  const excluir = useExcluirMedicao();
  const [editando, setEditando] = useState<Medicao | "nova" | null>(null);
  const [decisao, setDecisao] = useState<Decisao | null>(null);
  const [apagando, setApagando] = useState<Medicao | null>(null);
  const [gerando, setGerando] = useState<Medicao | null>(null);

  const lista = useMemo(() => medicoes.data ?? [], [medicoes.data]);
  // a nota (não cancelada) que saiu de cada medição
  const notaDaMedicao = useMemo(
    () => new Map((notas.data ?? []).filter((n) => n.medicao_id && n.situacao !== "cancelada").map((n) => [n.medicao_id as string, n])),
    [notas.data],
  );
  const podeRegistrar = podeGravar && c.status !== "rascunho";

  const colunas: ColunaTabela<Medicao>[] = [
    { id: "numero", cabecalho: "Nº", celula: (m) => <span className="font-medium">{m.numero_medicao}</span>, ordenarPor: (m) => m.numero_medicao, mobile: "titulo" },
    {
      id: "periodo",
      cabecalho: "Período",
      celula: (m) => `${formatDateBR(m.periodo_inicio)} a ${formatDateBR(m.periodo_fim)}`,
      ordenarPor: (m) => m.periodo_inicio,
    },
    { id: "medido", cabecalho: "Medido", celula: (m) => <span className="tabular-nums">{formatCurrency(Number(m.valor_medido))}</span>, alinhamento: "direita" },
    {
      id: "aprovado",
      cabecalho: "Aprovado",
      celula: (m) => <span className="tabular-nums">{m.valor_aprovado !== null ? formatCurrency(Number(m.valor_aprovado)) : "—"}</span>,
      alinhamento: "direita",
    },
    {
      id: "situacao",
      cabecalho: "Situação",
      celula: (m) => (
        <span className="flex flex-col gap-1">
          <StatusBadge tom={TOM_MEDICAO[m.status ?? "rascunho"] ?? "neutro"} icone={false}>{rotuloSituacaoMedicao(m.status ?? "rascunho")}</StatusBadge>
          {m.status === "rejeitada" && m.motivo_rejeicao && <span className="text-xs text-muted-foreground">{m.motivo_rejeicao}</span>}
        </span>
      ),
      ordenarPor: (m) => m.status ?? "",
    },
    {
      id: "nota",
      cabecalho: "Nota fiscal",
      celula: (m) => {
        const n = notaDaMedicao.get(m.id);
        if (n) return `${n.numero} (${rotuloSituacaoNota(n.situacao).toLowerCase()})`;
        return m.nota_fiscal_numero ? <span className="text-muted-foreground">nº {m.nota_fiscal_numero}, não lançada</span> : "—";
      },
    },
  ];

  const acoes = (m: Medicao) => {
    const status = m.status ?? "rascunho";
    const proximas = proximasSituacoesMedicao(status);
    const comNota = notaDaMedicao.has(m.id);
    return (
      <div className="flex flex-wrap justify-end gap-1">
        {status === "rascunho" && (
          <Button variant="ghost" size="icon" aria-label={`Corrigir medição ${m.numero_medicao}`} onClick={() => setEditando(m)}>
            <Pencil className="h-4 w-4" aria-hidden="true" />
          </Button>
        )}
        {proximas.includes("aprovada") && (
          <Button variant="ghost" size="icon" aria-label={`Aprovar medição ${m.numero_medicao}`} onClick={() => setDecisao({ medicao: m, para: "aprovada" })}>
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          </Button>
        )}
        {proximas.includes("rejeitada") && (
          <Button variant="ghost" size="icon" aria-label={`Rejeitar medição ${m.numero_medicao}`} onClick={() => setDecisao({ medicao: m, para: "rejeitada" })}>
            <XCircle className="h-4 w-4" aria-hidden="true" />
          </Button>
        )}
        {proximas.includes("rascunho") && !comNota && (
          <Button variant="ghost" size="icon" aria-label={`Voltar a medição ${m.numero_medicao} a rascunho`} onClick={() => setDecisao({ medicao: m, para: "rascunho" })}>
            <Undo2 className="h-4 w-4" aria-hidden="true" />
          </Button>
        )}
        {status === "rascunho" && podeFinanceiro && (
          <Button variant="ghost" size="icon" aria-label={`Apagar medição ${m.numero_medicao}`} onClick={() => setApagando(m)}>
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </Button>
        )}
        {status === "aprovada" && !comNota && podeFinanceiro && (
          <Button size="sm" variant="outline" onClick={() => setGerando(m)}>
            <FilePlus2 className="h-4 w-4" aria-hidden="true" />
            Gerar nota
          </Button>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">A medição aprovada vira nota fiscal; o executado do contrato sai das notas liquidadas e pagas.</p>
        {podeRegistrar && (
          <Button size="sm" onClick={() => setEditando("nova")}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Registrar medição
          </Button>
        )}
      </div>
      {c.status === "rascunho" && (
        <Alert>
          <AlertDescription>Medição só em contrato assinado: tire o contrato do rascunho antes.</AlertDescription>
        </Alert>
      )}
      <DataTable
        rotulo="Medições do contrato"
        dados={lista}
        colunas={colunas}
        chaveLinha={(m) => m.id}
        carregando={medicoes.isLoading}
        erro={medicoes.isError ? "Não foi possível carregar as medições." : null}
        aoTentarNovamente={() => medicoes.refetch()}
        acoesLinha={podeGravar ? acoes : undefined}
        vazio={{
          icone: Ruler,
          titulo: "Nenhuma medição",
          descricao: podeRegistrar ? "Registre a medição de cada período do serviço ou da obra." : "O contrato ainda não tem medição registrada.",
        }}
      />

      <MedicaoFormDialog medicao={editando} contratoId={c.id} onClose={() => setEditando(null)} />
      <DecisaoMedicaoDialog decisao={decisao} contratoId={c.id} onClose={() => setDecisao(null)} />
      <NotaFiscalFormDialog
        open={!!gerando}
        onOpenChange={(v) => !v && setGerando(null)}
        contrato={c}
        nota={null}
        medicaoInicialId={gerando?.id ?? null}
        podeEditar={podeFinanceiro}
      />
      <AlertDialog open={!!apagando} onOpenChange={(v) => !v && setApagando(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Apagar a medição nº {apagando?.numero_medicao}?</AlertDialogTitle>
            <AlertDialogDescription>Só medição em rascunho se apaga.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction disabled={excluir.isPending} onClick={() => apagando && excluir.mutate({ id: apagando.id, contrato_id: c.id })}>
              Apagar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** Aprovar (pede o valor aprovado), rejeitar (pede o motivo) ou voltar a rascunho (o banco limpa a aprovação). */
function DecisaoMedicaoDialog({ decisao, contratoId, onClose }: { decisao: Decisao | null; contratoId: string; onClose: () => void }) {
  const mudar = useMudarSituacaoMedicao();
  const [valor, setValor] = useState("");
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!decisao) return;
    setValor(valorTexto(Number(decisao.medicao.valor_aprovado ?? decisao.medicao.valor_medido)));
    setMotivo(decisao.medicao.motivo_rejeicao ?? "");
    setErro(null);
  }, [decisao]);

  if (!decisao) return null;
  const { medicao: m, para } = decisao;
  const titulo = para === "aprovada" ? "Aprovar" : para === "rejeitada" ? "Rejeitar" : "Voltar a rascunho";

  const gravar = async () => {
    const base = { id: m.id, contrato_id: contratoId, status: para };
    let dados;
    if (para === "aprovada") {
      const v = lerNumeroBr(valor);
      if (!Number.isFinite(v) || v < 0) return setErro("Valor aprovado inválido (ex.: 8.000,00).");
      dados = { ...base, valor_aprovado: v };
    } else if (para === "rejeitada") {
      if (!motivo.trim()) return setErro("Escreva o motivo da rejeição.");
      dados = { ...base, motivo_rejeicao: motivo.trim() };
    } else {
      dados = base;
    }
    try {
      await mudar.mutateAsync(dados);
      onClose();
    } catch {
      // erro já exibido pelo toast da mutation
    }
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{titulo}: medição nº {m.numero_medicao}</DialogTitle>
          <DialogDescription>
            {formatDateBR(m.periodo_inicio)} a {formatDateBR(m.periodo_fim)} · medido {formatCurrency(Number(m.valor_medido))}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {para === "aprovada" && (
            <div className="space-y-2">
              <Label htmlFor="med-aprovado">Valor aprovado (R$)</Label>
              <Input id="med-aprovado" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} />
              <p className="text-sm text-muted-foreground">É o valor que vai para a nota fiscal.</p>
            </div>
          )}
          {para === "rejeitada" && (
            <div className="space-y-2">
              <Label htmlFor="med-motivo">Motivo da rejeição</Label>
              <Textarea id="med-motivo" rows={3} maxLength={2000} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
            </div>
          )}
          {para === "rascunho" && <p className="text-sm text-muted-foreground">A aprovação (ou a rejeição) sai e a medição pode ser corrigida.</p>}
          {erro && <p className="text-sm font-medium text-destructive" role="alert">{erro}</p>}
        </div>
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Voltar</Button>
          <Button onClick={gravar} disabled={mudar.isPending}>{titulo}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
