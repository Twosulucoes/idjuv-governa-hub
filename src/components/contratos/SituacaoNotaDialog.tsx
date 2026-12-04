/**
 * Muda a situação da nota fiscal do contrato (C3): recebida → atestada (data e nº do documento SEI do atesto do
 * fiscal) → liquidada (empenho, data e, se houver, o nº da LIQ) → paga (data e OB/NOB). Volta um passo quando algo foi
 * lançado errado (o banco apaga o registro do passo desfeito) e cancela com motivo antes de paga. A LIQ e a NOB vêm
 * do último FIP 614 dos empenhos ligados para escolher sem digitar; sem elas, digita-se. O FIPLAN é o oficial.
 */

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { LIMITE_DOCUMENTOS, useDocumentosFiplanContrato, useEmpenhosDoContrato, useMudarSituacaoNota } from "@/hooks/useContratosFinanceiro";
import { ehVolta, pendenciasSituacaoNota, proximasSituacoesNota } from "@/lib/contratos/financeiro";
import { hojeISO } from "@/lib/datas/hojeLocal";
import { formatCurrency, formatDateBR } from "@/lib/formatters";
import { rotuloSituacaoNota, type DocumentoFiplan, type NotaComItens, type SituacaoNota } from "@/types/contratos";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  nota: NotaComItens | null;
}

const DIGITAR = "__digitar__";
const textoDocumento = (d: DocumentoFiplan) => `${d.numero} · ${formatDateBR(d.data)} · ${formatCurrency(Number(d.valor))} (empenho ${d.empenho_numero})`;

/** Valor do item da lista: o mesmo nº pode aparecer em empenhos diferentes. */
const chaveDocumento = (d: DocumentoFiplan) => `${d.empenho_id}|${d.numero}`;
/** Separa "empenho_id|nº" (o uuid não tem "|"; o nº fica com o resto). */
const numeroDaChave = (chave: string) => chave.slice(chave.indexOf("|") + 1);

/**
 * Escolhe a LIQ ou a NOB da lista do FIP 614 (preenche nº e data) ou deixa digitar. O modo "digitar" é derivado a
 * cada render (a lista pode chegar depois de o diálogo abrir): sem documentos, com nº que não está na lista ou
 * quando o usuário escolhe "Outro".
 */
function DocumentoFiplanCampo({
  id,
  rotulo,
  documentos,
  numero,
  onNumero,
  onData,
}: {
  id: string;
  rotulo: string;
  documentos: DocumentoFiplan[];
  numero: string;
  onNumero: (v: string) => void;
  onData: (v: string) => void;
}) {
  const [escolhida, setEscolhida] = useState<string | null>(null);
  const [outro, setOutro] = useState(false);
  const conhecido =
    documentos.find((d) => chaveDocumento(d) === escolhida && d.numero === numero) ?? documentos.find((d) => d.numero === numero);
  const digitando = documentos.length === 0 || outro || (!!numero && !conhecido);

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{rotulo}</Label>
      {documentos.length > 0 && (
        <Select
          value={digitando ? DIGITAR : conhecido ? chaveDocumento(conhecido) : undefined}
          onValueChange={(v) => {
            if (v === DIGITAR) {
              setOutro(true);
              return;
            }
            setOutro(false);
            setEscolhida(v);
            const d = documentos.find((x) => chaveDocumento(x) === v);
            onNumero(numeroDaChave(v));
            if (d?.data) onData(d.data);
          }}
        >
          <SelectTrigger id={digitando ? undefined : id}><SelectValue placeholder="Escolha do FIP 614" /></SelectTrigger>
          <SelectContent>
            {documentos.map((d) => <SelectItem key={chaveDocumento(d)} value={chaveDocumento(d)}>{textoDocumento(d)}</SelectItem>)}
            <SelectItem value={DIGITAR}>Outro (digitar)</SelectItem>
          </SelectContent>
        </Select>
      )}
      {digitando && <Input id={id} value={numero} onChange={(e) => onNumero(e.target.value)} maxLength={40} />}
    </div>
  );
}

export function SituacaoNotaDialog({ open, onOpenChange, nota }: Props) {
  const mudar = useMudarSituacaoNota();
  const empenhos = useEmpenhosDoContrato(nota?.contrato_id);
  const documentos = useDocumentosFiplanContrato(nota?.contrato_id, open);
  const opcoes = nota ? proximasSituacoesNota(nota.situacao) : [];
  const [nova, setNova] = useState<SituacaoNota | "">("");
  const [atestoData, setAtestoData] = useState("");
  const [atestoDoc, setAtestoDoc] = useState("");
  const [empenhoId, setEmpenhoId] = useState("");
  const [liquidacaoData, setLiquidacaoData] = useState("");
  const [liquidacaoNumero, setLiquidacaoNumero] = useState("");
  const [pagamentoData, setPagamentoData] = useState("");
  const [ob, setOb] = useState("");
  const [motivo, setMotivo] = useState("");
  const [tentou, setTentou] = useState(false);

  useEffect(() => {
    if (!open || !nota) return;
    setNova(opcoes[0] ?? "");
    setAtestoData(nota.atesto_data ?? hojeISO());
    setAtestoDoc(nota.atesto_documento_sei ?? "");
    setEmpenhoId(nota.empenho_id ?? (empenhos.data?.length === 1 ? empenhos.data[0].empenho_id : ""));
    setLiquidacaoData(nota.liquidacao_data ?? hojeISO());
    setLiquidacaoNumero(nota.liquidacao_numero ?? "");
    setPagamentoData(nota.pagamento_data ?? hojeISO());
    setOb(nota.ob_numero ?? "");
    setMotivo("");
    setTentou(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reabrir zera o formulário
  }, [open, nota]);

  const docs = documentos.data ?? [];
  const doEmpenho = (tipo: "LIQ" | "NOB", empenho: string | null) =>
    docs.filter((d) => d.tipo === tipo && (!empenho || d.empenho_id === empenho));
  const liqs = doEmpenho("LIQ", empenhoId || null);
  const nobs = doEmpenho("NOB", nota?.empenho_id ?? null);

  if (!nota) return null;
  const volta = !!nova && ehVolta(nota.situacao, nova);
  const avanca = !!nova && nova !== "cancelada" && !volta;
  // só os campos do passo dado vão para o banco; voltando, o banco apaga o registro do passo desfeito
  const passo =
    avanca && nova === "atestada"
      ? { atesto_data: atestoData || null, atesto_documento_sei: atestoDoc.trim() || null }
      : avanca && nova === "liquidada"
        ? { empenho_id: empenhoId || null, liquidacao_data: liquidacaoData || null, liquidacao_numero: liquidacaoNumero.trim() || null }
        : avanca && nova === "paga"
          ? { pagamento_data: pagamentoData || null, ob_numero: ob.trim() || null }
          : {};
  const conferir = {
    empenho_id: nota.empenho_id,
    atesto_data: nota.atesto_data,
    atesto_documento_sei: nota.atesto_documento_sei,
    liquidacao_data: nota.liquidacao_data,
    pagamento_data: nota.pagamento_data,
    ob_numero: nota.ob_numero,
    ...passo,
    cancelamento_motivo: motivo,
  };
  const falta = nova && !volta ? pendenciasSituacaoNota(nova, conferir) : [];

  const gravar = async () => {
    setTentou(true);
    if (!nova || falta.length) return;
    try {
      await mudar.mutateAsync(
        nova === "cancelada"
          ? { id: nota.id, contrato_id: nota.contrato_id, situacao: nova, cancelamento_motivo: motivo.trim() }
          : { id: nota.id, contrato_id: nota.contrato_id, situacao: nova, ...passo },
      );
      onOpenChange(false);
    } catch {
      // erro já exibido pelo toast da mutation
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Situação da nota {nota.numero}{nota.serie ? ` / ${nota.serie}` : ""}</DialogTitle>
          <DialogDescription>
            Hoje: {rotuloSituacaoNota(nota.situacao)} · {formatCurrency(Number(nota.valor))}. O atesto é assinado no SEI e o FIPLAN é o oficial; aqui fica o registro.
          </DialogDescription>
        </DialogHeader>
        {opcoes.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nota cancelada não muda: lance uma nova.</p>
        ) : (
          <div className="space-y-4">
            <RadioGroup value={nova} onValueChange={(v) => { setNova(v as SituacaoNota); setTentou(false); }} className="space-y-2">
              {opcoes.map((o) => (
                <div key={o} className="flex items-center gap-2">
                  <RadioGroupItem value={o} id={`nsit-${o}`} />
                  <Label htmlFor={`nsit-${o}`} className="font-normal">
                    {o === "cancelada" ? "Cancelar a nota" : rotuloSituacaoNota(o)}
                    {ehVolta(nota.situacao, o) && " (voltar um passo)"}
                  </Label>
                </div>
              ))}
            </RadioGroup>

            {volta && (
              <p className="text-sm text-muted-foreground">
                Voltar apaga o registro do passo desfeito ({nota.situacao === "paga" ? "data e OB do pagamento" : nota.situacao === "liquidada" ? "liquidação" : "atesto"}). Fica na trilha do contrato.
              </p>
            )}

            {avanca && nova === "atestada" && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="nsit-atesto-data">Data do atesto</Label>
                  <Input id="nsit-atesto-data" type="date" value={atestoData} onChange={(e) => setAtestoData(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="nsit-atesto-doc">Nº do documento SEI do atesto</Label>
                  <Input id="nsit-atesto-doc" value={atestoDoc} onChange={(e) => setAtestoDoc(e.target.value)} inputMode="numeric" maxLength={60} />
                </div>
              </div>
            )}

            {avanca && nova === "liquidada" && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="nsit-empenho">Empenho que paga</Label>
                  <Select value={empenhoId || undefined} onValueChange={(v) => { setEmpenhoId(v); setLiquidacaoNumero(""); }}>
                    <SelectTrigger id="nsit-empenho"><SelectValue placeholder={empenhos.data?.length ? "Escolha" : "Nenhum empenho ligado"} /></SelectTrigger>
                    <SelectContent>
                      {(empenhos.data ?? []).map((e) => <SelectItem key={e.empenho_id} value={e.empenho_id}>{e.numero} · {e.exercicio}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  {!empenhos.data?.length && <p className="text-sm text-muted-foreground">Ligue o empenho na aba Empenhos antes de liquidar.</p>}
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="nsit-liq-data">Data da liquidação</Label>
                    <Input id="nsit-liq-data" type="date" value={liquidacaoData} onChange={(e) => setLiquidacaoData(e.target.value)} />
                  </div>
                  <DocumentoFiplanCampo
                    key={empenhoId}
                    id="nsit-liq-numero"
                    rotulo="Nº da LIQ (opcional)"
                    documentos={liqs}
                    numero={liquidacaoNumero}
                    onNumero={setLiquidacaoNumero}
                    onData={setLiquidacaoData}
                  />
                </div>
              </div>
            )}

            {avanca && nova === "paga" && (
              <div className="grid gap-4 sm:grid-cols-2">
                <DocumentoFiplanCampo
                  id="nsit-ob"
                  rotulo="Nº da OB/NOB"
                  documentos={nobs}
                  numero={ob}
                  onNumero={setOb}
                  onData={setPagamentoData}
                />
                <div className="space-y-2">
                  <Label htmlFor="nsit-pag">Data do pagamento</Label>
                  <Input id="nsit-pag" type="date" value={pagamentoData} onChange={(e) => setPagamentoData(e.target.value)} />
                </div>
              </div>
            )}

            {nova === "cancelada" && (
              <div className="space-y-2">
                <Label htmlFor="nsit-motivo">Motivo do cancelamento</Label>
                <Textarea id="nsit-motivo" rows={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={1000} />
                <p className="text-sm text-muted-foreground">A nota cancelada sai do saldo dos itens e solta a medição de origem.</p>
              </div>
            )}
            {(avanca && (nova === "liquidada" || nova === "paga")) && docs.length >= LIMITE_DOCUMENTOS && (
              <p className="text-sm text-muted-foreground">
                Lista do FIP 614 cortada em {LIMITE_DOCUMENTOS} documentos (os mais recentes): se não achar a LIQ ou a NOB, digite o nº.
              </p>
            )}
            {tentou && falta.map((f) => <p key={f} className="text-sm font-medium text-destructive" role="alert">{f}</p>)}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Voltar</Button>
          {opcoes.length > 0 && <Button onClick={gravar} disabled={mudar.isPending || !nova}>Salvar</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
