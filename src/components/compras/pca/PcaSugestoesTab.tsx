/**
 * Aba "Sugestões" do PCA (entrega 3, caça ao esquecido): o cruzamento sem IA (pca_gerar_sugestoes) aponta contratos e
 * atas que vencem, naturezas com gasto nos 2 anos anteriores, saídas do almoxarifado, bens em fim de vida, o PCA
 * anterior e grupos do catálogo sem item; a IA (função pca-ia-sugestoes) explica cada uma e sugere o termo de busca no
 * catálogo. Compras decide: aceitar lança o item no PCA (origem sugestao_aceita); descartar pede o motivo. A decisão
 * fica registrada e a sugestão não volta na próxima rodada.
 */

import { useMemo, useState } from "react";
import { Check, Loader2, RotateCcw, Search, Sparkles, X } from "lucide-react";
import { DataTable, StatusBadge, type ColunaTabela, type TomStatus } from "@/components/design-system";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatCurrency } from "@/lib/formatters";
import {
  useAceitarSugestaoPca, useDecidirSugestaoPca, useExplicarSugestoesPca, useGerarSugestoesPca, usePcaSugestoes,
  type ClassificadoresPca, type PcaPlano, type PcaSugestao,
} from "@/hooks/usePca";
import { PcaItemDialog, type SugestaoParaItem } from "./PcaItemDialog";

const ORIGEM_LABEL: Record<string, string> = {
  contrato: "Contrato vencendo",
  ata: "Ata vencendo",
  empenho: "Gasto dos anos anteriores",
  almoxarifado: "Almoxarifado",
  patrimonio: "Bem em fim de vida",
  pca_anterior: "PCA anterior",
  catalogo: "Grupo do catálogo sem item",
};

const SITUACAO_LABEL: Record<string, string> = { pendente: "Pendente", aceita: "Aceita", descartada: "Descartada" };
const TOM_SITUACAO: Record<string, TomStatus> = { pendente: "pendente", aceita: "sucesso", descartada: "neutro" };
const TODAS = "todas";

interface PcaSugestoesTabProps {
  plano: PcaPlano;
  classificadores: ClassificadoresPca | undefined;
  podeEditar: boolean;
}

function paraItem(s: PcaSugestao): SugestaoParaItem {
  // título do cruzamento sem o prefixo ("Material do almoxarifado com saída…: X" → X)
  const descricao = s.origem === "almoxarifado" || s.origem === "pca_anterior" ? s.titulo.split(": ").slice(1).join(": ") || s.titulo : s.titulo;
  return {
    descricao,
    justificativa: `Sugestão do cruzamento (${ORIGEM_LABEL[s.origem] ?? s.origem}): ${s.titulo}.${s.detalhe ? ` ${s.detalhe}` : ""}`,
    tipo: (s.tipo_sugerido as "material" | "servico" | null) ?? null,
    naturezaCodigo: s.natureza_codigo,
    termoCatalogo: s.termo_catalogo_ia,
  };
}

export function PcaSugestoesTab({ plano, classificadores, podeEditar }: PcaSugestoesTabProps) {
  const sugestoes = usePcaSugestoes(plano.id);
  const gerar = useGerarSugestoesPca();
  const explicar = useExplicarSugestoesPca();
  const decidir = useDecidirSugestaoPca();
  const aceitar = useAceitarSugestaoPca(plano.id);

  const [situacao, setSituacao] = useState("pendente");
  const [origem, setOrigem] = useState(TODAS);
  const [aceitando, setAceitando] = useState<PcaSugestao | null>(null);
  const [descartando, setDescartando] = useState<PcaSugestao[] | null>(null);
  const [motivo, setMotivo] = useState("");

  const todas = useMemo(() => sugestoes.data ?? [], [sugestoes.data]);
  const contagem = useMemo(() => {
    const c: Record<string, number> = { pendente: 0, aceita: 0, descartada: 0 };
    for (const s of todas) c[s.situacao] = (c[s.situacao] ?? 0) + 1;
    return c;
  }, [todas]);
  const daSituacao = todas.filter((s) => s.situacao === situacao);
  const filtradas = daSituacao.filter((s) => origem === TODAS || s.origem === origem);
  const origens = [...new Set(daSituacao.map((s) => s.origem))];
  const semExplicacao = todas.filter((s) => s.situacao === "pendente" && !s.explicacao_ia).length;
  const catalogoPendentes = todas.filter((s) => s.situacao === "pendente" && s.origem === "catalogo");
  const sugestaoAceitando = useMemo(() => (aceitando ? paraItem(aceitando) : null), [aceitando]);

  const confirmarDescarte = async () => {
    if (!descartando || motivo.trim().length < 3) return;
    try {
      await decidir.mutateAsync({ ids: descartando.map((s) => s.id), situacao: "descartada", motivo: motivo.trim() });
      setDescartando(null);
      setMotivo("");
    } catch {
      // erro no toast da mutation
    }
  };

  const colunas: ColunaTabela<PcaSugestao>[] = [
    {
      id: "titulo", cabecalho: "Sugestão", mobile: "titulo",
      celula: (s) => (
        <div className="space-y-1">
          <p className="font-medium">{s.titulo}</p>
          {s.detalhe && <p className="text-sm text-muted-foreground">{s.detalhe}</p>}
          {s.explicacao_ia && (
            <p className="flex gap-1.5 text-sm">
              <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-label="Explicação da IA" />
              <span>{s.explicacao_ia}{s.termo_catalogo_ia ? ` Buscar no catálogo: "${s.termo_catalogo_ia}".` : ""}</span>
            </p>
          )}
          {s.situacao === "descartada" && s.motivo_descarte && (
            <p className="text-sm text-muted-foreground">Motivo do descarte: {s.motivo_descarte}</p>
          )}
        </div>
      ),
      buscarPor: (s) => `${s.titulo} ${s.detalhe ?? ""} ${s.explicacao_ia ?? ""}`,
      ordenarPor: (s) => s.titulo,
    },
    {
      id: "origem", cabecalho: "De onde veio",
      celula: (s) => <StatusBadge tom="neutro" icone={false}>{ORIGEM_LABEL[s.origem] ?? s.origem}</StatusBadge>,
      ordenarPor: (s) => ORIGEM_LABEL[s.origem] ?? s.origem,
    },
    {
      id: "valor", cabecalho: "Valor de referência", alinhamento: "direita",
      celula: (s) => (s.valor_referencia == null ? "—" : formatCurrency(Number(s.valor_referencia))),
      ordenarPor: (s) => Number(s.valor_referencia ?? 0),
    },
    {
      id: "situacao", cabecalho: "Situação",
      celula: (s) => <StatusBadge tom={TOM_SITUACAO[s.situacao]} icone={false}>{SITUACAO_LABEL[s.situacao]}</StatusBadge>,
    },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">O que pode estar faltando no PCA</CardTitle>
          <CardDescription>
            O sistema cruza os contratos e as atas que terminam até março do ano seguinte, os gastos dos dois anos anteriores,
            as saídas do almoxarifado, os bens em fim de vida útil, o PCA do ano anterior e os grupos do catálogo sem nenhum
            item. A IA explica cada sugestão; quem decide é Compras.
          </CardDescription>
        </CardHeader>
        {podeEditar && (
          <CardContent className="flex flex-col gap-2 sm:flex-row">
            <Button onClick={() => gerar.mutate(plano.id)} disabled={gerar.isPending}>
              {gerar.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Search className="mr-2 h-4 w-4" aria-hidden />}
              Procurar o que falta
            </Button>
            <Button variant="outline" onClick={() => explicar.mutate(plano.id)} disabled={explicar.isPending || semExplicacao === 0}>
              {explicar.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Sparkles className="mr-2 h-4 w-4" aria-hidden />}
              Explicar com IA{semExplicacao ? ` (${semExplicacao})` : ""}
            </Button>
            {catalogoPendentes.length > 0 && (
              <Button variant="ghost" onClick={() => { setDescartando(catalogoPendentes); setMotivo("Não há previsão de compra neste grupo no exercício."); }}>
                <X className="mr-2 h-4 w-4" aria-hidden />
                {catalogoPendentes.length === 1 ? "Descartar o grupo do catálogo" : `Descartar os ${catalogoPendentes.length} grupos do catálogo`}
              </Button>
            )}
          </CardContent>
        )}
      </Card>

      {sugestoes.isSuccess && todas.length === 0 && (
        <Alert>
          <AlertTitle>Nenhuma sugestão ainda</AlertTitle>
          <AlertDescription>
            {podeEditar ? "Clique em \"Procurar o que falta\" para rodar o cruzamento." : "Compras ainda não rodou o cruzamento neste PCA."}
          </AlertDescription>
        </Alert>
      )}

      <DataTable
        rotulo={`Sugestões do PCA ${plano.exercicio}`}
        dados={filtradas}
        colunas={colunas}
        chaveLinha={(s) => s.id}
        carregando={sugestoes.isLoading}
        erro={sugestoes.isError ? "Não foi possível carregar as sugestões." : null}
        aoTentarNovamente={() => sugestoes.refetch()}
        busca={{ placeholder: "Buscar na sugestão" }}
        vazio={{ titulo: "Nada aqui", descricao: "Nenhuma sugestão nesta situação." }}
        filtros={
          <div className="flex flex-wrap gap-2">
            <Select value={situacao} onValueChange={(v) => { setSituacao(v); setOrigem(TODAS); }}>
              <SelectTrigger className="w-full sm:w-48" aria-label="Filtrar por situação"><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(SITUACAO_LABEL).map(([v, r]) => (
                  <SelectItem key={v} value={v}>{r} ({contagem[v] ?? 0})</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={origem} onValueChange={setOrigem}>
              <SelectTrigger className="w-full sm:w-56" aria-label="Filtrar por origem"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={TODAS}>De onde veio: todas</SelectItem>
                {origens.map((o) => <SelectItem key={o} value={o}>{ORIGEM_LABEL[o] ?? o}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        }
        acoesLinha={podeEditar ? (s) => (
          s.situacao === "pendente" ? (
            <div className="flex justify-end gap-1">
              <Button size="sm" onClick={() => setAceitando(s)}>
                <Check className="mr-1 h-4 w-4" aria-hidden />
                Aceitar
              </Button>
              <Button size="sm" variant="outline" onClick={() => { setDescartando([s]); setMotivo(""); }}>
                Descartar
              </Button>
            </div>
          ) : s.situacao === "descartada" ? (
            <Button size="sm" variant="ghost" onClick={() => decidir.mutate({ ids: [s.id], situacao: "pendente" })}>
              <RotateCcw className="mr-1 h-4 w-4" aria-hidden />
              Reabrir
            </Button>
          ) : null
        ) : undefined}
      />

      <PcaItemDialog
        open={!!aceitando}
        onOpenChange={(o) => !o && setAceitando(null)}
        sugestao={sugestaoAceitando}
        classificadores={classificadores}
        salvando={aceitar.isPending}
        onSalvar={(item) => aceitar.mutateAsync({ sugestaoId: aceitando!.id, item })}
      />

      <Dialog open={!!descartando} onOpenChange={(o) => { if (!o) { setDescartando(null); setMotivo(""); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{descartando && descartando.length > 1 ? `Descartar ${descartando.length} sugestões` : "Descartar a sugestão"}</DialogTitle>
            <DialogDescription>
              O motivo fica registrado e a sugestão não volta na próxima busca. Dá para reabrir depois.
            </DialogDescription>
          </DialogHeader>
          {descartando?.length === 1 && <p className="text-sm font-medium">{descartando[0].titulo}</p>}
          <div className="space-y-2">
            <Label htmlFor="pca-motivo-descarte">Motivo *</Label>
            <Textarea
              id="pca-motivo-descarte"
              value={motivo}
              maxLength={500}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ex.: contrato será prorrogado; já coberto pelo item X; não haverá compra no exercício"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setDescartando(null); setMotivo(""); }}>Cancelar</Button>
            <Button onClick={confirmarDescarte} disabled={motivo.trim().length < 3 || decidir.isPending}>
              {decidir.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
              Descartar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
