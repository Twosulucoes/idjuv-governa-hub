import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.89.0";
import { CABECALHOS_CLIENTE_SUPABASE, montarCors } from "../_shared/cors.ts";
import { fetchComTempoLimite, TEMPO_LIMITE_IA_MS, TempoEsgotado } from "../_shared/tempoLimite.ts";

// PCA, caça ao esquecido (entrega 3): explica as sugestões pendentes que o cruzamento (pca_gerar_sugestoes) achou.
// Para cada uma, o Gemini devolve uma explicação curta e um termo para procurar no catálogo CATMAT/CATSER; a função
// grava os dois na sugestão (explicacao_ia, termo_catalogo_ia). Nada entra no PCA aqui: quem aceita é Compras.
// Exige sessão, o módulo compras e compras.pca.editar. Lê as sugestões com a sessão de quem chamou (RLS) e grava só
// as duas colunas da IA com a service role. Sem dado pessoal: o texto da sugestão já sai do banco sem CPF, CNPJ nem
// nome de fornecedor, e CPF/CNPJ que aparecer é apagado aqui de novo.

const LIMITE_CHAMADAS_HORA = 20;
const LIMITE_SUGESTOES = 60;
const LIMITE_TOKENS_RESPOSTA = 8192;
const ORCAMENTO_RACIOCINIO = 2048;

const SYSTEM_PROMPT = `Você ajuda o setor de Compras de um órgão público estadual de esporte e juventude a montar o
Plano de Contratações Anual (PCA, Lei 14.133/2021, art. 12, VII). O sistema cruzou contratos e atas que vencem,
empenhos dos anos anteriores, saídas do almoxarifado, bens em fim de vida útil, o PCA anterior e o catálogo, e achou
possíveis faltas no PCA. Para cada sugestão da lista, devolva:
- "explicacao": uma ou duas frases em português simples dizendo por que vale conferir e o que provavelmente precisa
  entrar no PCA (ex.: "O contrato de limpeza termina em março; sem novo contrato ou prorrogação a sede fica sem o
  serviço."). Não invente valores nem datas que não estão no texto.
- "termo": de 1 a 4 palavras para procurar o item no catálogo CATMAT/CATSER (ex.: "limpeza predial", "bola futebol",
  "papel A4"). Use o nome genérico do material ou serviço, sem marca.
Use só os ids da lista, cada um uma vez. Para sugestões do tipo "catalogo" (grupo sem nenhum item), diga em uma frase
se é comum um órgão desse tipo precisar de algo do grupo.`;

interface Sugestao {
  id: string;
  origem: string;
  titulo: string;
  detalhe: string | null;
}

function respostaJson(cors: Record<string, string>, status: number, corpo: unknown) {
  return new Response(JSON.stringify(corpo), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

/** Troca por *** o que parece CPF ou CNPJ. */
const mascarar = (t: string) =>
  t.replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, "***").replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, "***");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

serve(async (req) => {
  const cors = montarCors(req, { cabecalhos: CABECALHOS_CLIENTE_SUPABASE, metodos: "POST, OPTIONS" });
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return respostaJson(cors, 405, { error: "Método não permitido" });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return respostaJson(cors, 401, { error: "Não autorizado" });

    const supabaseUser = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user: caller }, error: callerError } = await supabaseUser.auth.getUser();
    if (callerError || !caller) return respostaJson(cors, 401, { error: "Sessão inválida" });

    const [{ data: temModulo, error: moduloError }, { data: podeEditar, error: permissaoError }] = await Promise.all([
      supabaseUser.rpc("can_access_module", { _user_id: caller.id, _module: "compras" }),
      supabaseUser.rpc("has_permission_code", { _user_id: caller.id, _permission: "compras.pca.editar" }),
    ]);
    if (moduloError || permissaoError) return respostaJson(cors, 500, { error: "Falha ao validar permissões" });
    if (!temModulo || !podeEditar) return respostaJson(cors, 403, { error: "Acesso negado. Requer a permissão de editar o PCA." });

    const corpo = await req.json().catch(() => null);
    const planoId = (corpo as { planoId?: unknown })?.planoId;
    if (typeof planoId !== "string" || !UUID.test(planoId)) return respostaJson(cors, 400, { error: "Pedido inválido" });

    // As pendentes sem explicação, pela sessão de quem chamou (RLS do PCA)
    const { data: linhas, error: leituraError } = await supabaseUser
      .from("pca_sugestoes")
      .select("id, origem, titulo, detalhe")
      .eq("plano_id", planoId)
      .eq("situacao", "pendente")
      .is("explicacao_ia", null)
      .order("valor_referencia", { ascending: false, nullsFirst: false })
      .limit(LIMITE_SUGESTOES);
    if (leituraError) return respostaJson(cors, 500, { error: "Não foi possível ler as sugestões" });
    if (!linhas?.length) return respostaJson(cors, 200, { explicadas: 0, restantes: 0 });

    // a chave antes da cota: sem IA configurada, o pedido não gasta o limite
    const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
    if (!GEMINI_API_KEY) return respostaJson(cors, 503, { error: "A IA não está configurada no servidor. A lista do cruzamento continua valendo." });
    const GEMINI_MODEL = Deno.env.get("GEMINI_MODEL") || "gemini-flash-latest";

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: dentroDaCota, error: cotaError } = await admin.rpc("consumir_cota_uso", {
      _usuario: caller.id,
      _tipo: "pca_ia",
      _quantidade: 1,
      _limite: LIMITE_CHAMADAS_HORA,
      _modulo: "compras",
      _descricao: `Explicação das sugestões do PCA (${linhas.length} sugestões)`,
    });
    if (cotaError) return respostaJson(cors, 500, { error: "Falha ao verificar o limite de uso" });
    if (!dentroDaCota) {
      return respostaJson(cors, 429, { error: `Limite de ${LIMITE_CHAMADAS_HORA} pedidos por hora atingido. Tente mais tarde.` });
    }

    // ids curtos para a IA (s1, s2…), trocados de volta aqui
    const porCurto = new Map<string, string>();
    const lista: Sugestao[] = (linhas as Sugestao[]).map((l, k) => {
      porCurto.set(`s${k + 1}`, l.id);
      return { id: `s${k + 1}`, origem: l.origem, titulo: mascarar(l.titulo), detalhe: l.detalhe ? mascarar(l.detalhe) : null };
    });


    const aiResponse = await fetchComTempoLimite("A IA", `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": GEMINI_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: `Sugestões:\n${JSON.stringify(lista)}` }] }],
        generationConfig: {
          maxOutputTokens: LIMITE_TOKENS_RESPOSTA,
          thinkingConfig: { thinkingBudget: ORCAMENTO_RACIOCINIO },
          responseMimeType: "application/json",
          responseSchema: {
            type: "OBJECT",
            properties: {
              itens: {
                type: "ARRAY",
                items: {
                  type: "OBJECT",
                  properties: { id: { type: "STRING" }, explicacao: { type: "STRING" }, termo: { type: "STRING" } },
                  required: ["id", "explicacao", "termo"],
                },
              },
            },
            required: ["itens"],
          },
        },
      }),
    }, TEMPO_LIMITE_IA_MS);

    if (!aiResponse.ok) {
      if (aiResponse.status === 429) return respostaJson(cors, 429, { error: "O serviço de IA está ocupado. Tente novamente em instantes." });
      const errText = await aiResponse.text();
      console.error("AI error:", aiResponse.status, `(${errText.length} caracteres)`);
      throw new Error("Erro no serviço de IA");
    }

    const dados = await aiResponse.json();
    const conteudo: string = dados.candidates?.[0]?.content?.parts?.[0]?.text || "";
    let resposta: { itens?: { id?: unknown; explicacao?: unknown; termo?: unknown }[] };
    try {
      resposta = JSON.parse(conteudo);
    } catch {
      console.error("Resposta da IA sem JSON:", `(${conteudo.length} caracteres)`);
      return respostaJson(cors, 422, { error: "Não foi possível ler a resposta da IA. Tente novamente." });
    }

    const usados = new Set<string>();
    let explicadas = 0;
    for (const r of Array.isArray(resposta?.itens) ? resposta.itens : []) {
      const id = typeof r?.id === "string" ? porCurto.get(r.id) : undefined;
      const explicacao = typeof r?.explicacao === "string" ? mascarar(r.explicacao.trim()).slice(0, 1000) : "";
      const termo = typeof r?.termo === "string" ? mascarar(r.termo.trim()).slice(0, 120) : "";
      if (!id || usados.has(id) || !explicacao) continue;
      usados.add(id);
      // só as colunas da IA, e só se a sugestão ainda está pendente no mesmo plano
      const { error } = await admin
        .from("pca_sugestoes")
        .update({ explicacao_ia: explicacao, termo_catalogo_ia: termo || null })
        .eq("id", id)
        .eq("plano_id", planoId)
        .eq("situacao", "pendente");
      if (!error) explicadas += 1;
    }
    console.log("pca-ia-sugestoes:", `${lista.length} enviadas, ${explicadas} explicadas`);
    return respostaJson(cors, 200, { explicadas, restantes: Math.max(lista.length - explicadas, 0) });
  } catch (error) {
    if (error instanceof TempoEsgotado) {
      console.error("pca-ia-sugestoes: a IA não respondeu a tempo");
      return respostaJson(cors, 504, { error: "A IA não respondeu a tempo. Tente de novo em instantes." });
    }
    console.error("pca-ia-sugestoes:", error instanceof Error ? error.message : "erro");
    return respostaJson(cors, 500, { error: "Erro ao explicar as sugestões" });
  }
});
