/**
 * Aba "Documentos" do PCA (entrega 2): relatório em PDF, planilha completa (itens e resumos por setor, fonte, mês e
 * grupo do catálogo) e a planilha do PNCP (uma coluna por campo do item na API do PNCP). Tudo sai dos itens ativos.
 */

import { useMemo, useState } from "react";
import { AlertTriangle, FileSpreadsheet, FileText, Loader2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { useUnidadesEstrutura } from "@/hooks/useLancamentoPorSetor";
import { useCatalogoDoPlano, type ClassificadoresPca, type PcaItem, type PcaPlano, type PcaTeto } from "@/hooks/usePca";
import { exportarAbasParaExcel } from "@/export/exportExcel";
import { calcularOrcamento } from "@/lib/pca/orcamento";
import { linhasPncp, montarItensRelatorio, montarPlanilhaPca, montarPlanilhaPncp, pendenciasPncp } from "@/lib/pca/relatorios";
import { SITUACAO_PCA_LABEL, rotuloClassificador } from "./rotulos";

interface PcaDocumentosTabProps {
  plano: PcaPlano;
  itens: PcaItem[] | undefined;
  tetos: PcaTeto[] | undefined;
  classificadores: ClassificadoresPca | undefined;
}

export function PcaDocumentosTab({ plano, itens, tetos, classificadores }: PcaDocumentosTabProps) {
  const { user } = useAuth();
  const { toast } = useToast();
  const setores = useUnidadesEstrutura();
  const catalogo = useCatalogoDoPlano(itens);
  const [gerandoPdf, setGerandoPdf] = useState(false);

  const pronto = !!itens && !!classificadores && !!setores.data && !!catalogo.data;
  const relatorio = useMemo(() => (pronto ? montarItensRelatorio(itens!, {
    setores: setores.data!.map((s) => ({ id: s.id, nome: s.nome, sigla: s.sigla })),
    acoes: classificadores!.acoes,
    fontes: classificadores!.fontes,
    naturezas: classificadores!.naturezas,
    ...catalogo.data!,
  }) : []), [pronto, itens, classificadores, setores.data, catalogo.data]);
  const pendencias = useMemo(() => pendenciasPncp(linhasPncp(plano.exercicio, relatorio)), [plano.exercicio, relatorio]);
  const semItens = pronto && relatorio.length === 0;

  const baixarPdf = async () => {
    setGerandoPdf(true);
    try {
      const orcamento = calcularOrcamento(tetos ?? [], itens ?? []).map((l) => ({
        acao: rotuloClassificador(classificadores?.acoes.find((a) => a.id === l.acaoId)),
        fonte: rotuloClassificador(classificadores?.fontes.find((f) => f.id === l.fonteRecursoId)),
        teto: l.teto,
        planejado: l.planejado,
        diferenca: l.diferenca,
      }));
      const { baixarDocumento, emitirDocumento } = await import("@/lib/documentos");
      const doc = await emitirDocumento(
        "compras-pca",
        {
          exercicio: plano.exercicio,
          situacao: SITUACAO_PCA_LABEL[plano.situacao] ?? plano.situacao,
          processoSei: plano.processo_sei,
          dataAprovacao: plano.data_aprovacao,
          dataPublicacaoPncp: plano.data_publicacao_pncp,
          origemTeto: (tetos ?? []).some((t) => t.origem === "qdd") ? "QDD do exercício" : "PLOA",
          orcamento,
          itens: relatorio,
        },
        { emitidoPor: user?.fullName ?? user?.email ?? undefined },
      );
      baixarDocumento(doc);
    } catch {
      toast({ title: "Não foi possível gerar o PDF", description: "Tente de novo em instantes.", variant: "destructive" });
    } finally {
      setGerandoPdf(false);
    }
  };

  const baixarPlanilha = () => exportarAbasParaExcel(montarPlanilhaPca(plano.exercicio, relatorio), `pca-${plano.exercicio}.xlsx`);
  const baixarPncp = () => exportarAbasParaExcel(montarPlanilhaPncp(plano.exercicio, relatorio), `pca-${plano.exercicio}-pncp.xlsx`);

  const carregando = !pronto && !setores.isError && !catalogo.isError;
  const desabilitado = !pronto || semItens;

  return (
    <div className="space-y-4">
      {(setores.isError || catalogo.isError) && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" aria-hidden />
          <AlertTitle>Não foi possível carregar os setores ou o catálogo</AlertTitle>
          <AlertDescription>Recarregue a página para gerar os documentos.</AlertDescription>
        </Alert>
      )}
      {semItens && (
        <Alert>
          <AlertTitle>Ainda não há itens no PCA</AlertTitle>
          <AlertDescription>Lance os DFDs na aba Itens; os documentos saem dos itens lançados.</AlertDescription>
        </Alert>
      )}
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="flex flex-col">
          <CardHeader>
            <CardTitle className="text-base">Relatório do PCA (PDF)</CardTitle>
            <CardDescription>
              Identificação, orçamento por ação e fonte, resumos por fonte, setor e grupo do catálogo, cronograma por mês e
              a lista dos itens. Serve de anexo no SEI; a aprovação continua sendo ato da presidência.
            </CardDescription>
          </CardHeader>
          <CardContent className="mt-auto">
            <Button onClick={baixarPdf} disabled={desabilitado || gerandoPdf} className="w-full sm:w-auto">
              {gerandoPdf || carregando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <FileText className="mr-2 h-4 w-4" aria-hidden />}
              Baixar PDF
            </Button>
          </CardContent>
        </Card>
        <Card className="flex flex-col">
          <CardHeader>
            <CardTitle className="text-base">Planilha completa (Excel)</CardTitle>
            <CardDescription>
              Uma aba com todos os itens e abas com o total por setor, por fonte, por mês e por grupo do catálogo, mais a
              aba do PNCP.
            </CardDescription>
          </CardHeader>
          <CardContent className="mt-auto">
            <Button variant="outline" onClick={baixarPlanilha} disabled={desabilitado} className="w-full sm:w-auto">
              <FileSpreadsheet className="mr-2 h-4 w-4" aria-hidden />
              Baixar planilha
            </Button>
          </CardContent>
        </Card>
        <Card className="flex flex-col">
          <CardHeader>
            <CardTitle className="text-base">Planilha do PNCP (Excel)</CardTitle>
            <CardDescription>
              Uma coluna para cada campo do item do PCA na API do PNCP, com o nome exato do campo, e uma aba explicando
              cada código. O PNCP não recebe planilha: ela serve para quem publica copiar sem redigitar.
            </CardDescription>
          </CardHeader>
          <CardContent className="mt-auto">
            <Button variant="outline" onClick={baixarPncp} disabled={desabilitado} className="w-full sm:w-auto">
              <FileSpreadsheet className="mr-2 h-4 w-4" aria-hidden />
              Baixar planilha do PNCP
            </Button>
          </CardContent>
        </Card>
      </div>
      {pendencias.length > 0 && (
        <Alert>
          <AlertTriangle className="h-4 w-4" aria-hidden />
          <AlertTitle>Antes de publicar no PNCP</AlertTitle>
          <AlertDescription>
            <ul className="list-disc space-y-1 pl-4">
              {pendencias.slice(0, 10).map((p) => <li key={p}>{p}</li>)}
              {pendencias.length > 10 && <li>E mais {pendencias.length - 10} item(ns): veja a aba "Leia-me PNCP" da planilha.</li>}
            </ul>
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
