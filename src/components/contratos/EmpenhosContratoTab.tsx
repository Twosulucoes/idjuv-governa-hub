/**
 * Aba Empenhos da ficha (C3): os empenhos do FIPLAN ligados ao contrato (aqui ou pelas passagens) com empenhado,
 * anulado, liquidado, pago e a pagar do último FIP 614 importado, os totais por exercício e, para quem tem
 * contratos.financeiro, os candidatos do exercício (mesmo credor, mesmo processo ou já apontando para o contrato) para
 * ligar ou desligar. Candidatos: natureza de serviço ou obra (no contrato da agência, também passagens) do mesmo
 * fornecedor, credor ou processo SEI. Os ligados pelas passagens só aparecem para quem tem permissão das passagens.
 * O FIP 614 não traz o contrato, por isso a ligação é feita aqui; o banco confere tudo.
 */

import { useMemo, useState } from "react";
import { Link2, Link2Off, Receipt } from "lucide-react";
import { DataTable, EmptyState, type ColunaTabela } from "@/components/design-system";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LIMITE_CANDIDATOS, useEmpenhosCandidatosContrato, useEmpenhosDoContrato, useLigarEmpenhoContrato } from "@/hooks/useContratosFinanceiro";
import { referenciaFiplan, totaisEmpenhosPorExercicio } from "@/lib/contratos/financeiro";
import { hojeISO } from "@/lib/datas/hojeLocal";
import { formatCurrency, formatDateBR } from "@/lib/formatters";
import type { EmpenhoCandidatoContrato, EmpenhoContrato } from "@/types/contratos";

interface Props {
  contratoId: string;
  podeFinanceiro: boolean;
}

const liquido = (e: { valor_empenhado: number; valor_anulado: number }) => Number(e.valor_empenhado) - Number(e.valor_anulado);
const moeda = (v: number) => <span className="tabular-nums">{formatCurrency(v)}</span>;

export function EmpenhosContratoTab({ contratoId, podeFinanceiro }: Props) {
  const empenhos = useEmpenhosDoContrato(contratoId);
  // exercício corrente pelo dia no fuso da sede
  const anoAtual = Number(hojeISO().slice(0, 4));
  const [ano, setAno] = useState<string>(String(anoAtual));
  const [ligando, setLigando] = useState(false);
  const candidatos = useEmpenhosCandidatosContrato(contratoId, Number(ano), podeFinanceiro && ligando);
  const ligar = useLigarEmpenhoContrato(contratoId);
  const lista = useMemo(() => empenhos.data ?? [], [empenhos.data]);
  const exercicios = useMemo(() => totaisEmpenhosPorExercicio(lista), [lista]);
  const referencia = referenciaFiplan(lista);

  const colunasLigados: ColunaTabela<EmpenhoContrato>[] = [
    {
      id: "numero",
      cabecalho: "Empenho",
      celula: (e) => (
        <span className="flex flex-col gap-1">
          <span className="font-medium">{e.numero}</span>
          {e.pelas_passagens && <Badge variant="secondary" className="w-fit">pelas passagens</Badge>}
        </span>
      ),
      ordenarPor: (e) => e.numero,
      buscarPor: (e) => `${e.numero} ${e.credor ?? ""} ${e.processo_sei ?? ""}`,
      mobile: "titulo",
    },
    { id: "exercicio", cabecalho: "Exercício", celula: (e) => e.exercicio, ordenarPor: (e) => e.exercicio },
    { id: "data", cabecalho: "Data", celula: (e) => formatDateBR(e.data_empenho), ordenarPor: (e) => e.data_empenho },
    { id: "natureza", cabecalho: "Natureza", celula: (e) => e.natureza ?? "—" },
    { id: "empenhado", cabecalho: "Empenhado", celula: (e) => moeda(Number(e.valor_empenhado)), ordenarPor: (e) => Number(e.valor_empenhado), alinhamento: "direita" },
    { id: "anulado", cabecalho: "Anulado", celula: (e) => moeda(Number(e.valor_anulado)), alinhamento: "direita" },
    { id: "liquidado", cabecalho: "Liquidado", celula: (e) => moeda(Number(e.valor_liquidado)), alinhamento: "direita" },
    { id: "pago", cabecalho: "Pago", celula: (e) => moeda(Number(e.valor_pago)), alinhamento: "direita" },
    {
      id: "apagar",
      cabecalho: "A pagar",
      celula: (e) => moeda(Number(e.valor_liquidado) - Number(e.valor_pago)),
      ordenarPor: (e) => Number(e.valor_liquidado) - Number(e.valor_pago),
      alinhamento: "direita",
    },
  ];

  const colunasCandidatos: ColunaTabela<EmpenhoCandidatoContrato>[] = [
    { id: "numero", cabecalho: "Empenho", celula: (e) => <span className="font-medium">{e.numero}</span>, ordenarPor: (e) => e.numero, buscarPor: (e) => `${e.numero} ${e.credor ?? ""} ${e.processo_sei ?? ""}`, mobile: "titulo" },
    { id: "data", cabecalho: "Data", celula: (e) => formatDateBR(e.data_empenho), ordenarPor: (e) => e.data_empenho },
    { id: "credor", cabecalho: "Credor", celula: (e) => e.credor || "—", ordenarPor: (e) => e.credor ?? "", className: "min-w-[12rem]" },
    { id: "processo", cabecalho: "Processo SEI", celula: (e) => e.processo_sei ?? "—" },
    { id: "natureza", cabecalho: "Natureza", celula: (e) => e.natureza ?? "—" },
    { id: "valor", cabecalho: "Empenhado", celula: (e) => moeda(liquido(e)), ordenarPor: liquido, alinhamento: "direita" },
    {
      id: "acao",
      cabecalho: <span className="sr-only">Ligar</span>,
      celula: (e) => (
        <Button
          size="sm"
          variant={e.ligado ? "outline" : "default"}
          disabled={ligar.isPending}
          onClick={() => ligar.mutate({ empenhoId: e.empenho_id, ligar: !e.ligado })}
        >
          {e.ligado ? <Link2Off className="h-4 w-4" aria-hidden="true" /> : <Link2 className="h-4 w-4" aria-hidden="true" />}
          {e.ligado ? "Desligar" : "Ligar"}
        </Button>
      ),
      alinhamento: "direita",
    },
  ];

  const anos = Array.from({ length: 4 }, (_, i) => String(anoAtual - i));

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Empenhos por exercício</CardTitle>
          <p className="text-sm text-muted-foreground">
            Os valores vêm do último FIP 614 importado no Financeiro{referencia ? ` (posição de ${formatDateBR(referencia)})` : ""}. Empenhado já sem o anulado; a pagar = liquidado − pago.
          </p>
        </CardHeader>
        <CardContent>
          {exercicios.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum empenho ligado ao contrato.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">Empenhos por exercício</caption>
                <thead>
                  <tr className="border-b border-border text-left text-muted-foreground">
                    <th scope="col" className="py-2 pr-4 font-medium">Exercício</th>
                    <th scope="col" className="py-2 pr-4 text-right font-medium">Empenhado</th>
                    <th scope="col" className="py-2 pr-4 text-right font-medium">Liquidado</th>
                    <th scope="col" className="py-2 pr-4 text-right font-medium">Pago</th>
                    <th scope="col" className="py-2 text-right font-medium">A pagar</th>
                  </tr>
                </thead>
                <tbody>
                  {exercicios.map((e) => (
                    <tr key={e.exercicio} className="border-b border-border last:border-0">
                      <th scope="row" className="py-2 pr-4 text-left font-medium">{e.exercicio}</th>
                      <td className="py-2 pr-4 text-right tabular-nums">{formatCurrency(e.liquido)}</td>
                      <td className="py-2 pr-4 text-right tabular-nums">{formatCurrency(e.liquidado)}</td>
                      <td className="py-2 pr-4 text-right tabular-nums">{formatCurrency(e.pago)}</td>
                      <td className="py-2 text-right tabular-nums">{formatCurrency(e.aPagar)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <DataTable
        rotulo="Empenhos ligados ao contrato"
        dados={lista}
        colunas={colunasLigados}
        chaveLinha={(e) => e.empenho_id}
        carregando={empenhos.isLoading}
        erro={empenhos.isError ? "Não foi possível carregar os empenhos." : null}
        aoTentarNovamente={() => empenhos.refetch()}
        filtros={podeFinanceiro && !ligando ? <Button variant="outline" onClick={() => setLigando(true)}><Link2 className="h-4 w-4" aria-hidden="true" />Ligar empenhos</Button> : undefined}
        vazio={{
          icone: Receipt,
          titulo: "Nenhum empenho ligado",
          descricao: podeFinanceiro ? "Ligue os empenhos que pagam o contrato: a nota só é liquidada com o empenho." : "O financeiro ainda não ligou os empenhos deste contrato.",
        }}
      />

      {podeFinanceiro && ligando && (
        <section aria-label="Empenhos para ligar" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">
              Empenhos para ligar
              <span className="block text-sm font-normal text-muted-foreground">Natureza de serviço ou obra, do mesmo contratado (ou código do credor) ou do mesmo processo SEI do contrato</span>
            </h2>
            <div className="flex w-full gap-2 sm:w-auto">
              <Select value={ano} onValueChange={setAno}>
                <SelectTrigger className="w-full sm:w-40" aria-label="Exercício"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {anos.map((a) => <SelectItem key={a} value={a}>Exercício {a}</SelectItem>)}
                </SelectContent>
              </Select>
              <Button variant="outline" onClick={() => setLigando(false)}>Fechar</Button>
            </div>
          </div>
          {candidatos.isError ? (
            <EmptyState titulo="Não foi possível listar os empenhos" acao={<Button variant="outline" onClick={() => candidatos.refetch()}>Tentar novamente</Button>} />
          ) : (
            <DataTable
              rotulo="Empenhos para ligar"
              dados={candidatos.data ?? []}
              colunas={colunasCandidatos}
              chaveLinha={(e) => e.empenho_id}
              carregando={candidatos.isLoading}
              busca={{ placeholder: "Buscar por nº, credor ou processo" }}
              vazio={{
                icone: Receipt,
                titulo: `Nenhum empenho para ligar em ${ano}`,
                descricao:
                  "Só aparecem empenhos de serviço ou obra do mesmo contratado (ou código do credor no FIPLAN) ou do mesmo processo SEI. Confira se o FIP 614 do exercício foi importado no Financeiro e se o contratado e o processo SEI do contrato estão certos, ou escolha outro exercício.",
              }}
            />
          )}
          {(candidatos.data?.length ?? 0) >= LIMITE_CANDIDATOS && (
            <p className="text-sm text-muted-foreground">Lista cortada em {LIMITE_CANDIDATOS} empenhos: refine pela busca ou escolha outro exercício.</p>
          )}
          <p className="text-sm text-muted-foreground">Empenho que paga nota deste contrato só se desliga depois de tirado das notas.</p>
        </section>
      )}
    </div>
  );
}
