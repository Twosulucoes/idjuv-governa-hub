// ============================================================================
// processos-prazos-email — e-mail diário dos prazos dos processos de contratação (P3b)
// ============================================================================
// Chamada só pela rotina diária do GitHub Actions (.github/workflows/processos-prazos-email.yml), nunca pelo
// navegador: não tem CORS e não aceita sessão de usuário. A rotina manda a chave anon (o roteador das funções exige
// um JWT) e o segredo ROTINAS_TOKEN no cabeçalho x-rotina-token. Sem ROTINAS_TOKEN (ou com menos de 32 caracteres)
// a função recusa tudo.
//
// O que faz: lê os prazos em aberto (processo_prazos), escolhe os que estão num dia de aviso ou vencem hoje
// (regras.ts), junta por servidor responsável e manda UM e-mail por pessoa pela configuração de envio da instância
// (Administração › Envio de e-mail e WhatsApp). Cada envio fica em envios_log (origem processos_prazos, origem_id =
// servidor); quem já recebeu hoje não recebe de novo, então rodar a rotina duas vezes no dia não duplica.
//
// Corpo do pedido: { "simular": true } só conta, sem enviar. A resposta tem só contagens (o log do Actions é público).
// Variável opcional APP_URL (ex.: https://app.exemplo.gov.br): com ela, o número do processo vira link para a ficha.
// Plano: docs/superpowers/plans/2026-12-04-processos-sei-p3b-email-prazos.md
// ============================================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.89.0";
import { carregarConfigEnvio, carregarIdentidade, enviarEmail, montarEmailInstitucional } from "../_shared/envio/index.ts";
import { tokenConfere } from "../_shared/token.ts";
import {
  assuntoDoAviso,
  corpoDoAviso,
  enderecoDoSistema,
  hojeNoFuso,
  type PrazoLido,
  separarAvisos,
} from "./regras.ts";

const ORIGEM = "processos_prazos";
/** Teto de e-mails por execução (proteção contra um erro de dado mandar e-mail para todo mundo). */
const MAX_EMAILS = 300;
/** Boa Vista não tem horário de verão: o dia começa às 00:00 −04:00. */
const DESLOCAMENTO_FUSO = "-04:00";

function respostaJson(status: number, corpo: unknown) {
  return new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return respostaJson(405, { error: "Método não permitido" });
  if (!(await tokenConfere(req.headers.get("x-rotina-token"), Deno.env.get("ROTINAS_TOKEN")))) {
    return respostaJson(401, { error: "Não autorizado" });
  }

  try {
    const corpo = await req.json().catch(() => ({}));
    const simular = (corpo as { simular?: unknown })?.simular === true;

    const url = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!url || !serviceKey) return respostaJson(500, { error: "Configuração do backend ausente" });
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

    const hoje = hojeNoFuso();

    // Rótulos dos tipos de prazo ("Vigência da ata"...), da tabela de configuração.
    const { data: tipos, error: tiposErro } = await admin.from("compras_prazo_tipos").select("tipo, rotulo");
    if (tiposErro) throw new Error(`tipos de prazo: ${tiposErro.code}`);
    const rotulos = Object.fromEntries((tipos ?? []).map((t) => [t.tipo as string, t.rotulo as string]));

    // Prazos em aberto de hoje até 1 ano (o maior aviso é de 365 dias), em páginas.
    const ate = new Date(Date.parse(`${hoje}T00:00:00Z`) + 366 * 86_400_000).toISOString().slice(0, 10);
    const prazos: PrazoLido[] = [];
    for (let pagina = 0; ; pagina++) {
      const { data, error } = await admin
        .from("processo_prazos")
        .select(
          "id, tipo, descricao, data_limite, avisos_dias, situacao, processo_id, responsavel_servidor_id, " +
            "processo:processos_licitatorios!processo_prazos_processo_id_fkey!inner(numero_processo, objeto, objeto_resumido, etapa), " +
            "servidor:servidores!processo_prazos_responsavel_servidor_id_fkey(nome_completo, email_institucional, email_pessoal, ativo)",
        )
        .in("situacao", ["aberto", "remarcado"])
        .gte("data_limite", hoje)
        .lte("data_limite", ate)
        .order("id")
        .range(pagina * 1000, pagina * 1000 + 999);
      if (error) throw new Error(`prazos: ${error.code}`);
      // deno-lint-ignore no-explicit-any
      for (const r of (data ?? []) as any[]) {
        const proc = Array.isArray(r.processo) ? r.processo[0] : r.processo;
        const serv = Array.isArray(r.servidor) ? r.servidor[0] : r.servidor;
        prazos.push({
          id: r.id,
          tipo: r.tipo,
          descricao: r.descricao,
          data_limite: r.data_limite,
          avisos_dias: r.avisos_dias,
          situacao: r.situacao,
          processo_id: r.processo_id,
          numero_processo: proc?.numero_processo ?? null,
          objeto: proc?.objeto_resumido ?? proc?.objeto ?? null,
          etapa: proc?.etapa ?? null,
          servidor_id: r.responsavel_servidor_id,
          servidor_nome: serv?.nome_completo ?? null,
          email_institucional: serv?.email_institucional ?? null,
          email_pessoal: serv?.email_pessoal ?? null,
          servidor_ativo: serv?.ativo ?? null,
        });
      }
      if (!data || data.length < 1000) break;
    }

    const { avisos, semServidor, semEmail } = separarAvisos(prazos, rotulos, hoje);

    // Quem já recebeu hoje (rotina rodada de novo no mesmo dia) fica de fora.
    const { data: jaEnviados, error: logErro } = await admin
      .from("envios_log")
      .select("origem_id")
      .eq("origem_modulo", ORIGEM)
      .eq("status", "enviado")
      .gte("criado_em", `${hoje}T00:00:00${DESLOCAMENTO_FUSO}`);
    if (logErro) throw new Error(`envios_log: ${logErro.code}`);
    const recebeuHoje = new Set((jaEnviados ?? []).map((l) => l.origem_id as string));
    const pendentes = avisos.filter((a) => !recebeuHoje.has(a.servidorId));

    const resumo = {
      hoje,
      simulacao: simular,
      prazos_lidos: prazos.length,
      responsaveis_do_dia: avisos.length,
      ja_avisados_hoje: avisos.length - pendentes.length,
      prazos_de_setor_sem_email: semServidor,
      prazos_de_servidor_sem_email: semEmail,
      enviados: 0,
      falhas: 0,
      acima_do_limite: Math.max(0, pendentes.length - MAX_EMAILS),
      envio: "ok" as "ok" | "nao_configurado",
    };

    const cfg = await carregarConfigEnvio(admin, "email");
    const legado = !!(Deno.env.get("RESEND_API_KEY") && Deno.env.get("RESEND_FROM"));
    if (!(cfg?.ativo && cfg.provedor) && !legado) resumo.envio = "nao_configurado";
    if (simular || resumo.envio === "nao_configurado" || pendentes.length === 0) return respostaJson(200, resumo);

    const identidade = await carregarIdentidade(admin, cfg);
    const endereco = enderecoDoSistema(Deno.env.get("APP_URL"));
    for (const aviso of pendentes.slice(0, MAX_EMAILS)) {
      const html = montarEmailInstitucional(identidade, {
        titulo: "Prazos de processos",
        subtitulo: "Prazos de processos de contratação",
        corpoHtml: corpoDoAviso(aviso, endereco),
      });
      const r = await enviarEmail(
        admin,
        { para: aviso.email, assunto: assuntoDoAviso(aviso.itens), html },
        { modulo: ORIGEM, id: aviso.servidorId },
        cfg,
      );
      if (r.status === "enviado") resumo.enviados++;
      else resumo.falhas++;
    }
    return respostaJson(200, resumo);
  } catch (e) {
    console.error("processos-prazos-email:", e instanceof Error ? e.message : e);
    return respostaJson(500, { error: "Erro interno" });
  }
});
