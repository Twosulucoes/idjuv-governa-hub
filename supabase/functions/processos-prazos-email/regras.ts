// Regras do e-mail diário dos prazos dos processos de contratação (P3b). Sem import do Deno nem do Supabase:
// os testes rodam no vitest (regras.test.ts). Quem lê o banco e envia é o index.ts.
//
// Regra (desenho de 07/11/2026, aprovado em 04/12): todo dia, o responsável (servidor com e-mail no cadastro)
// recebe UM e-mail com os prazos em aberto que estão num dos dias de aviso (avisos_dias) ou que vencem hoje.
// Prazo de setor (sem servidor) não vai por e-mail; aparece no pop-up de quem edita processos.

import { escaparHtml } from "../_shared/envio/html.ts";

export const FUSO = "America/Boa_Vista";

/** Data de hoje (AAAA-MM-DD) no fuso da instituição, como o pop-up (compras_meus_prazos). */
export function hojeNoFuso(agora: Date = new Date(), fuso = FUSO): string {
  const partes = new Intl.DateTimeFormat("en-US", { timeZone: fuso, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(agora);
  const parte = (t: string) => partes.find((p) => p.type === t)?.value ?? "";
  return `${parte("year")}-${parte("month")}-${parte("day")}`;
}

/** Dias corridos de `hoje` até `data` (negativo quando já passou). As duas no formato AAAA-MM-DD. */
export function diasAte(data: string, hoje: string): number {
  const ms = Date.parse(`${data}T00:00:00Z`) - Date.parse(`${hoje}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

export interface PrazoLido {
  id: string;
  tipo: string;
  descricao: string | null;
  data_limite: string;
  avisos_dias: number[] | null;
  situacao: string;
  processo_id: string;
  numero_processo: string | null;
  objeto: string | null;
  etapa: string | null;
  servidor_id: string | null;
  servidor_nome: string | null;
  email_institucional: string | null;
  email_pessoal: string | null;
  servidor_ativo: boolean | null;
}

export type Motivo = "vence_hoje" | "aviso";

export interface ItemAviso {
  prazoId: string;
  processoId: string;
  numeroProcesso: string;
  objeto: string;
  tipoRotulo: string;
  descricao: string | null;
  dataLimite: string;
  dias: number;
  motivo: Motivo;
}

export interface AvisoResponsavel {
  servidorId: string;
  nome: string;
  email: string;
  itens: ItemAviso[];
}

const EMAIL_VALIDO = /^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/;

/** E-mail do servidor: o institucional; sem ele, o pessoal. Inválido conta como sem e-mail. */
export function emailDoServidor(institucional: string | null, pessoal: string | null): string | null {
  for (const e of [institucional, pessoal]) {
    const limpo = (e ?? "").trim();
    if (limpo && limpo.length <= 254 && EMAIL_VALIDO.test(limpo)) return limpo;
  }
  return null;
}

/** Hoje é dia de mandar e-mail deste prazo? Só prazo em aberto (ou remarcado) de processo em andamento. */
export function motivoDoAviso(p: Pick<PrazoLido, "situacao" | "etapa" | "data_limite" | "avisos_dias">, hoje: string): Motivo | null {
  if (p.situacao !== "aberto" && p.situacao !== "remarcado") return null;
  if (p.etapa === "encerrado" || p.etapa === "cancelado") return null;
  const dias = diasAte(p.data_limite, hoje);
  if (dias === 0) return "vence_hoje";
  if (dias > 0 && (p.avisos_dias ?? [1]).includes(dias)) return "aviso";
  return null;
}

export interface Separacao {
  avisos: AvisoResponsavel[];
  /** Prazos do dia cujo responsável é um setor (sem servidor). */
  semServidor: number;
  /** Prazos do dia cujo servidor não tem e-mail válido ou está inativo. */
  semEmail: number;
}

/** Junta os prazos do dia por responsável: um e-mail por pessoa, com os itens do mais urgente ao mais distante. */
export function separarAvisos(prazos: PrazoLido[], rotulos: Record<string, string>, hoje: string): Separacao {
  const porServidor = new Map<string, AvisoResponsavel>();
  let semServidor = 0;
  let semEmail = 0;
  for (const p of prazos) {
    const motivo = motivoDoAviso(p, hoje);
    if (!motivo) continue;
    if (!p.servidor_id) {
      semServidor++;
      continue;
    }
    const email = p.servidor_ativo === false ? null : emailDoServidor(p.email_institucional, p.email_pessoal);
    if (!email) {
      semEmail++;
      continue;
    }
    const grupo = porServidor.get(p.servidor_id) ??
      { servidorId: p.servidor_id, nome: (p.servidor_nome ?? "").trim(), email, itens: [] };
    grupo.itens.push({
      prazoId: p.id,
      processoId: p.processo_id,
      numeroProcesso: p.numero_processo ?? "(sem número)",
      objeto: (p.objeto ?? "").trim().slice(0, 200),
      tipoRotulo: rotulos[p.tipo] ?? p.tipo,
      descricao: p.descricao?.trim() || null,
      dataLimite: p.data_limite,
      dias: diasAte(p.data_limite, hoje),
      motivo,
    });
    porServidor.set(p.servidor_id, grupo);
  }
  const avisos = [...porServidor.values()];
  for (const a of avisos) a.itens.sort((x, y) => x.dias - y.dias || x.numeroProcesso.localeCompare(y.numeroProcesso));
  avisos.sort((x, y) => x.nome.localeCompare(y.nome));
  return { avisos, semServidor, semEmail };
}

/** 2026-12-04 → 04/12/2026 */
export function dataBr(data: string): string {
  const [a, m, d] = data.split("-");
  return `${d}/${m}/${a}`;
}

export function textoQuando(dias: number): string {
  if (dias === 0) return "vence hoje";
  if (dias === 1) return "vence amanhã";
  return `vence em ${dias} dias`;
}

export function assuntoDoAviso(itens: ItemAviso[]): string {
  const hoje = itens.filter((i) => i.dias === 0).length;
  const total = itens.length;
  if (hoje > 0) return hoje === total
    ? `Processos: ${total === 1 ? "1 prazo vence" : `${total} prazos vencem`} hoje`
    : `Processos: ${hoje} prazo${hoje > 1 ? "s" : ""} vence${hoje > 1 ? "m" : ""} hoje e ${total - hoje} perto do vencimento`;
  return `Processos: ${total === 1 ? "1 prazo perto" : `${total} prazos perto`} do vencimento`;
}

/** Endereço do sistema para o link do processo: só https, sem barra no fim. Inválido = sem link. */
export function enderecoDoSistema(bruto: string | undefined): string | null {
  const t = (bruto ?? "").trim().replace(/\/+$/, "");
  try {
    const u = new URL(t);
    return u.protocol === "https:" && !u.username && !u.password ? t : null;
  } catch {
    return null;
  }
}

/** Corpo do e-mail (HTML já escapado) para ir dentro de montarEmailInstitucional. */
export function corpoDoAviso(aviso: AvisoResponsavel, endereco: string | null): string {
  const saudacao = aviso.nome ? `Olá, ${escaparHtml(aviso.nome.split(/\s+/)[0])}.` : "Olá.";
  const linhas = aviso.itens.map((i) => {
    const cor = i.dias === 0 ? "#b91c1c" : "#92400e";
    const numero = escaparHtml(i.numeroProcesso);
    const link = endereco
      ? `<a href="${escaparHtml(`${endereco}/compras/processos/${encodeURIComponent(i.processoId)}?aba=prazos`)}" style="color:#1d4ed8;">${numero}</a>`
      : numero;
    const descricao = i.descricao ? `<br><span style="color:#475569;">${escaparHtml(i.descricao)}</span>` : "";
    const objeto = i.objeto ? `<br><span style="color:#475569;font-size:13px;">${escaparHtml(i.objeto)}</span>` : "";
    return `<tr>
      <td style="padding:8px;border-bottom:1px solid #e2e8f0;vertical-align:top;">${link}${objeto}</td>
      <td style="padding:8px;border-bottom:1px solid #e2e8f0;vertical-align:top;">${escaparHtml(i.tipoRotulo)}${descricao}</td>
      <td style="padding:8px;border-bottom:1px solid #e2e8f0;vertical-align:top;white-space:nowrap;">${dataBr(i.dataLimite)}<br><strong style="color:${cor};">${textoQuando(i.dias)}</strong></td>
    </tr>`;
  }).join("");
  const rodape = endereco
    ? "Abra o processo pelo número para registrar a movimentação, marcar o prazo como cumprido ou remarcar."
    : "Entre no sistema, em Compras → Processos, para registrar a movimentação, marcar o prazo como cumprido ou remarcar.";
  return `<p>${saudacao}</p>
<p>Você é o responsável por ${aviso.itens.length === 1 ? "este prazo" : "estes prazos"} de processos de contratação:</p>
<table style="width:100%;border-collapse:collapse;font-size:14px;">
  <thead><tr>
    <th style="text-align:left;padding:8px;border-bottom:2px solid #cbd5e1;">Processo</th>
    <th style="text-align:left;padding:8px;border-bottom:2px solid #cbd5e1;">Prazo</th>
    <th style="text-align:left;padding:8px;border-bottom:2px solid #cbd5e1;">Data</th>
  </tr></thead>
  <tbody>${linhas}</tbody>
</table>
<p style="margin-top:16px;">${rodape}</p>
<p style="color:#64748b;font-size:12px;">Aviso automático, enviado nos dias de aviso de cada prazo e no dia do vencimento.</p>`;
}
