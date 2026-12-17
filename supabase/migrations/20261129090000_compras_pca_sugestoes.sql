-- ============================================================================
-- COMPRAS — PCA, entrega 3: caça ao esquecido (sugestões do que pode faltar no PCA)
-- ============================================================================
-- Spec: docs/superpowers/specs/2026-10-23-compras-gerador-pca-design.md §7
-- Plano: docs/superpowers/plans/2026-12-04-compras-pca-entrega3.md
--
--   pca_sugestoes          o que o cruzamento achou que pode faltar no PCA, com a explicação da IA e a decisão de
--                          Compras (aceita vira item do PCA com origem sugestao_aceita; descartada pede motivo). A
--                          decisão fica: a mesma sugestão não volta pendente na próxima rodada.
--   pca_gerar_sugestoes    cruza, sem IA, contratos e atas que vencem, empenhos dos 2 anos anteriores, saídas do
--                          almoxarifado, bens em fim de vida útil, o PCA do ano anterior e o catálogo, e grava as
--                          sugestões pendentes (SECURITY DEFINER: lê tabelas de outros módulos sem abrir a RLS delas;
--                          grava textos resumidos, sem o campo do fornecedor nem dado de servidor; o objeto do
--                          contrato e da ata vai como está cadastrado, e a Edge Function mascara CPF e CNPJ antes da IA).
--   pca_sugestoes_carimbar gatilho: quem decidiu e quando; descartar exige motivo; aceitar exige o item do PCA. Pela
--                          API só se decide: criar e reescrever o texto ficam com a função e a Edge Function.
--
-- A explicação da IA (explicacao_ia, termo_catalogo_ia) é gravada pela Edge Function pca-ia-sugestoes (service role).
-- Leitura: módulo compras E compras.pca.visualizar (ou editar); decisão: compras.pca.editar. Ninguém apaga pela API.
-- Idempotente (IF NOT EXISTS, CREATE OR REPLACE, DROP/CREATE de policies e gatilhos).
-- ============================================================================

SET lock_timeout = '10s';

CREATE TABLE IF NOT EXISTS public.pca_sugestoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plano_id uuid NOT NULL REFERENCES public.pca_planos(id),
  origem text NOT NULL CHECK (origem IN ('contrato', 'ata', 'empenho', 'almoxarifado', 'patrimonio', 'pca_anterior', 'catalogo')),
  chave text NOT NULL CHECK (char_length(chave) BETWEEN 1 AND 200),
  titulo text NOT NULL CHECK (char_length(titulo) BETWEEN 1 AND 500),
  detalhe text CHECK (char_length(detalhe) <= 2000),
  valor_referencia numeric(15,2),
  tipo_sugerido text CHECK (tipo_sugerido IN ('material', 'servico')),
  codigo_pdm integer,
  codigo_servico integer,
  natureza_codigo text CHECK (char_length(natureza_codigo) <= 20),
  explicacao_ia text CHECK (char_length(explicacao_ia) <= 1000),
  termo_catalogo_ia text CHECK (char_length(termo_catalogo_ia) <= 120),
  situacao text NOT NULL DEFAULT 'pendente' CHECK (situacao IN ('pendente', 'aceita', 'descartada')),
  motivo_descarte text CHECK (char_length(motivo_descarte) <= 500),
  item_id uuid REFERENCES public.pca_itens(id),
  decidido_por uuid,
  decidido_em timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pca_sugestoes_plano_chave_key UNIQUE (plano_id, chave)
);
CREATE INDEX IF NOT EXISTS idx_pca_sugestoes_plano ON public.pca_sugestoes (plano_id, situacao);
COMMENT ON TABLE public.pca_sugestoes IS
  'PCA, caça ao esquecido: o que o cruzamento (pca_gerar_sugestoes) achou que pode faltar no PCA, com a explicação da IA e a decisão de Compras.';

ALTER TABLE public.pca_sugestoes ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 1. Decisão: quem e quando; descartar pede motivo; aceitar pede o item do mesmo PCA
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pca_sugestoes_carimbar()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- Pela API (papel authenticated) a sugestão só se decide: quem cria e reescreve o texto é a função de cruzamento
  -- (SECURITY DEFINER) e a Edge Function da IA (service role), que rodam com outro papel.
  IF TG_OP = 'INSERT' AND current_user = 'authenticated' THEN
    RAISE EXCEPTION 'As sugestões são criadas só pelo botão Procurar o que falta.';
  END IF;
  NEW.atualizado_em := now();
  IF TG_OP = 'UPDATE' THEN
    -- o que o cruzamento achou não muda pela tela (só pela função de cruzamento ou pela IA)
    NEW.plano_id := OLD.plano_id;
    NEW.origem := OLD.origem;
    NEW.chave := OLD.chave;
    NEW.created_at := OLD.created_at;
    IF current_user = 'authenticated' THEN
      NEW.titulo := OLD.titulo;
      NEW.detalhe := OLD.detalhe;
      NEW.valor_referencia := OLD.valor_referencia;
      NEW.tipo_sugerido := OLD.tipo_sugerido;
      NEW.codigo_pdm := OLD.codigo_pdm;
      NEW.codigo_servico := OLD.codigo_servico;
      NEW.natureza_codigo := OLD.natureza_codigo;
      NEW.explicacao_ia := OLD.explicacao_ia;
      NEW.termo_catalogo_ia := OLD.termo_catalogo_ia;
    END IF;
    -- sem troca de situação, a decisão (quem, quando, item, motivo) fica como estava
    IF NEW.situacao IS NOT DISTINCT FROM OLD.situacao THEN
      NEW.decidido_por := OLD.decidido_por;
      NEW.decidido_em := OLD.decidido_em;
      NEW.item_id := OLD.item_id;
      NEW.motivo_descarte := OLD.motivo_descarte;
    END IF;
  END IF;
  IF TG_OP = 'INSERT' OR NEW.situacao IS DISTINCT FROM OLD.situacao THEN
    IF NEW.situacao = 'pendente' THEN
      NEW.decidido_por := NULL;
      NEW.decidido_em := NULL;
      NEW.motivo_descarte := NULL;
      NEW.item_id := NULL;
    ELSE
      NEW.decidido_por := auth.uid();
      NEW.decidido_em := now();
    END IF;
  END IF;
  IF NEW.situacao = 'descartada' AND char_length(btrim(coalesce(NEW.motivo_descarte, ''))) < 3 THEN
    RAISE EXCEPTION 'Informe o motivo do descarte.' USING ERRCODE = '23514';
  END IF;
  IF NEW.situacao = 'aceita' THEN
    IF NEW.item_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.pca_itens i WHERE i.id = NEW.item_id AND i.plano_id = NEW.plano_id) THEN
      RAISE EXCEPTION 'A sugestão aceita precisa do item lançado no mesmo PCA.' USING ERRCODE = '23514';
    END IF;
    NEW.motivo_descarte := NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.pca_sugestoes_carimbar() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_pca_sugestoes_carimbar ON public.pca_sugestoes;
CREATE TRIGGER trg_pca_sugestoes_carimbar BEFORE INSERT OR UPDATE ON public.pca_sugestoes
  FOR EACH ROW EXECUTE FUNCTION public.pca_sugestoes_carimbar();

-- ----------------------------------------------------------------------------
-- 2. Cruzamento (sem IA)
-- ----------------------------------------------------------------------------
-- Natureza de despesa como 6 dígitos (categoria, grupo, modalidade, elemento): '3.3.90.30.01' → '339030'.
CREATE OR REPLACE FUNCTION public.pca_natureza6(_codigo text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT NULLIF(left(regexp_replace(coalesce(_codigo, ''), '\D', '', 'g'), 6), '')
$$;
REVOKE ALL ON FUNCTION public.pca_natureza6(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pca_natureza6(text) TO authenticated;

-- Naturezas que não entram no PCA: pessoal (grupo 1), juros (2), amortização (6) e elementos que não são contratação
-- (diárias, auxílios, obrigações tributárias, sentenças, indenizações, despesas de exercícios anteriores etc.).
CREATE OR REPLACE FUNCTION public.pca_natureza_fora_do_pca(_n6 text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT _n6 IS NULL OR length(_n6) < 6
      OR substr(_n6, 2, 1) IN ('1', '2', '6')
      OR substr(_n6, 5, 2) IN ('01', '03', '04', '05', '08', '09', '10', '11', '13', '14', '16', '18', '19', '41', '42', '43',
                               '45', '46', '47', '48', '49', '59', '67', '81', '86', '91', '92', '93', '94', '95', '96')
$$;
REVOKE ALL ON FUNCTION public.pca_natureza_fora_do_pca(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pca_natureza_fora_do_pca(text) TO authenticated;

-- Grava as sugestões pendentes do plano. Decididas ficam como estão (não voltam); pendentes que deixaram de valer
-- (ex.: o item já entrou no PCA) saem. Devolve { novas, pendentes, por_origem }.
CREATE OR REPLACE FUNCTION public.pca_gerar_sugestoes(_plano_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ex integer;
  v_inicio date;
  v_fim_janela date;
  v_novas integer;
BEGIN
  IF NOT (public.can_access_module(auth.uid(), 'compras') AND public.has_permission_code(auth.uid(), 'compras.pca.editar')) THEN
    RAISE EXCEPTION 'Requer a permissão de editar o PCA.' USING ERRCODE = '42501';
  END IF;
  SELECT exercicio INTO v_ex FROM public.pca_planos WHERE id = _plano_id FOR UPDATE;
  IF v_ex IS NULL THEN
    RAISE EXCEPTION 'PCA não encontrado.' USING ERRCODE = '22023';
  END IF;
  v_inicio := make_date(v_ex, 1, 1);
  v_fim_janela := make_date(v_ex + 1, 3, 31);

  CREATE TEMP TABLE _pca_achados (
    origem text, chave text, titulo text, detalhe text, valor_referencia numeric, tipo_sugerido text,
    codigo_pdm integer, codigo_servico integer, natureza_codigo text
  ) ON COMMIT DROP;

  -- itens ativos do plano: naturezas (6 dígitos), PDMs, serviços, grupos e seções do catálogo e descrições
  CREATE TEMP TABLE _pca_atual ON COMMIT DROP AS
    SELECT i.tipo, i.codigo_pdm, i.codigo_servico, lower(i.descricao) AS descricao,
           public.pca_natureza6(n.codigo) AS n6, p.codigo_grupo, s.codigo_secao
      FROM public.pca_itens i
      LEFT JOIN public.fin_naturezas_despesa n ON n.id = i.natureza_despesa_id
      LEFT JOIN public.cat_material_pdms p ON p.codigo_pdm = i.codigo_pdm
      LEFT JOIN public.cat_servicos s ON s.codigo_servico = i.codigo_servico
     WHERE i.plano_id = _plano_id AND i.situacao = 'ativo';

  -- 1. Contratos que terminam no exercício ou até 31/03 do seguinte, sem item do PCA na mesma natureza
  INSERT INTO _pca_achados (origem, chave, titulo, detalhe, valor_referencia, natureza_codigo)
  SELECT 'contrato', 'contrato:' || c.id,
         left(format('Contrato nº %s/%s termina em %s', c.numero_contrato, c.ano,
                     to_char(coalesce(c.data_fim_atual, c.data_fim), 'DD/MM/YYYY')), 500),
         left(format('Objeto: %s.%s', coalesce(nullif(btrim(c.objeto_resumido), ''), c.objeto),
                     CASE WHEN c.prorrogavel THEN ' Prorrogável: confira se será prorrogado ou contratado de novo.' ELSE '' END), 2000),
         c.valor_atual, public.pca_natureza6(c.natureza_despesa)
    FROM public.contratos c
   WHERE c.status IN ('vigente', 'aditado', 'suspenso')
     AND coalesce(c.data_fim_atual, c.data_fim) BETWEEN v_inicio AND v_fim_janela
     AND NOT EXISTS (SELECT 1 FROM _pca_atual a
                      WHERE public.pca_natureza6(c.natureza_despesa) IS NOT NULL AND a.n6 = public.pca_natureza6(c.natureza_despesa));

  -- 2. Atas de registro de preço que terminam na mesma janela
  INSERT INTO _pca_achados (origem, chave, titulo, detalhe, valor_referencia)
  SELECT 'ata', 'ata:' || a.id,
         left(format('Ata de registro de preço nº %s/%s termina em %s', a.numero_ata, a.ano, to_char(a.data_vigencia_fim, 'DD/MM/YYYY')), 500),
         left('Objeto: ' || a.objeto, 2000), a.valor_total_registrado
    FROM public.atas_registro_preco a
   WHERE coalesce(a.situacao, 'vigente') = 'vigente'
     AND a.data_vigencia_fim BETWEEN v_inicio AND v_fim_janela;

  -- 3. Naturezas com empenho nos 2 anos anteriores e sem item no PCA
  INSERT INTO _pca_achados (origem, chave, titulo, detalhe, valor_referencia, natureza_codigo)
  SELECT 'empenho', 'empenho:' || e.n6,
         left(format('Natureza %s (%s) teve gasto em %s–%s e não está no PCA', e.n6, e.nome, v_ex - 2, v_ex - 1), 500),
         left(format('%s empenho(s), R$ %s empenhados nos dois anos anteriores.', e.qtd,
                     to_char(e.total, 'FM999G999G999G990D00')), 2000),
         e.total, e.n6
    FROM (SELECT public.pca_natureza6(n.codigo) AS n6, min(n.nome) AS nome, count(*) AS qtd,
                 sum(coalesce(f.valor_empenhado, 0) - coalesce(f.valor_anulado, 0)) AS total
            FROM public.fin_empenhos f
            JOIN public.fin_naturezas_despesa n ON n.id = f.natureza_despesa_id
           WHERE f.exercicio IN (v_ex - 2, v_ex - 1) AND f.status IS DISTINCT FROM 'anulado'
           GROUP BY 1) e
   WHERE e.total > 0
     AND NOT public.pca_natureza_fora_do_pca(e.n6)
     AND NOT EXISTS (SELECT 1 FROM _pca_atual a WHERE a.n6 = e.n6);

  -- 4. Almoxarifado: itens com saída nos últimos 12 meses sem item parecido no PCA (palavra principal da descrição)
  INSERT INTO _pca_achados (origem, chave, titulo, detalhe, valor_referencia, tipo_sugerido)
  SELECT 'almoxarifado', 'almoxarifado:' || m.item_id,
         left(format('Material do almoxarifado com saída nos últimos 12 meses: %s', m.descricao), 500),
         left(format('%s saída(s), %s %s no total.', m.qtd, to_char(m.quantidade, 'FM999G999G990D####'), m.unidade), 2000),
         m.valor, 'material'
    FROM (SELECT mv.item_id, im.descricao, im.unidade_medida AS unidade, count(*) AS qtd, sum(mv.quantidade) AS quantidade,
                 sum(coalesce(mv.valor_total, 0)) AS valor,
                 lower(coalesce((SELECT w FROM regexp_split_to_table(im.descricao, '\s+') w WHERE length(w) >= 4 LIMIT 1), im.descricao)) AS palavra
            FROM public.movimentacoes_estoque mv
            JOIN public.itens_material im ON im.id = mv.item_id
           WHERE mv.tipo = 'saida' AND mv.created_at >= now() - interval '12 months'
           GROUP BY mv.item_id, im.descricao, im.unidade_medida) m
   WHERE NOT EXISTS (SELECT 1 FROM _pca_atual a WHERE a.descricao LIKE '%' || m.palavra || '%')
   ORDER BY m.quantidade DESC
   LIMIT 50;

  -- 5. Patrimônio: bens com a vida útil esgotada até o fim do exercício, por categoria
  INSERT INTO _pca_achados (origem, chave, titulo, detalhe, valor_referencia, tipo_sugerido)
  SELECT 'patrimonio', 'patrimonio:' || b.categoria,
         left(format('%s bem(ns) de %s com a vida útil esgotada até %s', b.qtd, replace(b.categoria, '_', ' '), to_char(make_date(v_ex, 12, 31), 'DD/MM/YYYY')), 500),
         left(format('Valor de aquisição somado: R$ %s. Confira se precisam de reposição.', to_char(b.valor, 'FM999G999G999G990D00')), 2000),
         b.valor, 'material'
    FROM (SELECT coalesce(bp.categoria_bem::text, 'outros') AS categoria, count(*) AS qtd, sum(bp.valor_aquisicao) AS valor
            FROM public.bens_patrimoniais bp
           WHERE bp.situacao IN ('ativo', 'em_manutencao', 'cedido')
             AND bp.vida_util_anos IS NOT NULL AND bp.vida_util_anos > 0
             AND bp.data_aquisicao + make_interval(years => bp.vida_util_anos) <= make_date(v_ex, 12, 31)
           GROUP BY 1) b;

  -- 6. PCA do ano anterior: tipo do catálogo que estava lá e não está no atual
  INSERT INTO _pca_achados (origem, chave, titulo, detalhe, valor_referencia, tipo_sugerido, codigo_pdm, codigo_servico, natureza_codigo)
  SELECT 'pca_anterior', 'pca_anterior:' || CASE WHEN x.tipo = 'material' THEN 'm' || x.codigo_pdm ELSE 's' || x.codigo_servico END,
         left(format('Estava no PCA %s e não está neste: %s', v_ex - 1, x.descricao), 500),
         left(format('%s item(ns), R$ %s no PCA anterior.', x.qtd, to_char(x.total, 'FM999G999G999G990D00')), 2000),
         x.total, x.tipo, x.codigo_pdm, x.codigo_servico, x.n6
    FROM (SELECT i.tipo, i.codigo_pdm, i.codigo_servico, min(i.descricao) AS descricao, count(*) AS qtd,
                 sum(coalesce(i.valor_total, 0)) AS total, min(public.pca_natureza6(n.codigo)) AS n6
            FROM public.pca_itens i
            JOIN public.pca_planos p ON p.id = i.plano_id AND p.exercicio = v_ex - 1
            LEFT JOIN public.fin_naturezas_despesa n ON n.id = i.natureza_despesa_id
           WHERE i.situacao = 'ativo'
           GROUP BY i.tipo, i.codigo_pdm, i.codigo_servico) x
   WHERE NOT EXISTS (SELECT 1 FROM _pca_atual a
                      WHERE a.tipo = x.tipo AND a.codigo_pdm IS NOT DISTINCT FROM x.codigo_pdm
                        AND a.codigo_servico IS NOT DISTINCT FROM x.codigo_servico);

  -- 7. Catálogo: grupos de material e seções de serviço sem nenhum item, para confirmar que não precisa
  INSERT INTO _pca_achados (origem, chave, titulo, detalhe, tipo_sugerido)
  SELECT 'catalogo', 'catalogo:m' || g.codigo_grupo, left('Nenhum item do grupo de material ' || g.nome_grupo, 500),
         'Confirme que o Instituto não vai precisar de nada deste grupo do CATMAT no exercício.', 'material'
    FROM (SELECT DISTINCT codigo_grupo, nome_grupo FROM public.cat_material_pdms WHERE ativo) g
   WHERE NOT EXISTS (SELECT 1 FROM _pca_atual a WHERE a.codigo_grupo = g.codigo_grupo);
  INSERT INTO _pca_achados (origem, chave, titulo, detalhe, tipo_sugerido)
  SELECT 'catalogo', 'catalogo:s' || s.codigo_secao, left('Nenhum serviço da seção ' || s.nome_secao, 500),
         'Confirme que o Instituto não vai precisar de nada desta seção do CATSER no exercício.', 'servico'
    FROM (SELECT DISTINCT codigo_secao, nome_secao FROM public.cat_servicos WHERE ativo) s
   WHERE NOT EXISTS (SELECT 1 FROM _pca_atual a WHERE a.codigo_secao = s.codigo_secao);

  -- pendentes que deixaram de valer saem; decididas ficam
  DELETE FROM public.pca_sugestoes ps
   WHERE ps.plano_id = _plano_id AND ps.situacao = 'pendente'
     AND NOT EXISTS (SELECT 1 FROM _pca_achados x WHERE x.chave = ps.chave);

  -- pendentes que continuam valendo têm o texto atualizado; a explicação da IA fica
  UPDATE public.pca_sugestoes ps
     SET titulo = x.titulo, detalhe = x.detalhe, valor_referencia = x.valor_referencia
    FROM _pca_achados x
   WHERE ps.plano_id = _plano_id AND ps.chave = x.chave AND ps.situacao = 'pendente'
     AND (ps.titulo, ps.detalhe, ps.valor_referencia) IS DISTINCT FROM (x.titulo, x.detalhe, x.valor_referencia);

  INSERT INTO public.pca_sugestoes (plano_id, origem, chave, titulo, detalhe, valor_referencia, tipo_sugerido, codigo_pdm,
                                    codigo_servico, natureza_codigo)
  SELECT DISTINCT ON (x.chave) _plano_id, x.origem, x.chave, x.titulo, x.detalhe, round(x.valor_referencia, 2), x.tipo_sugerido,
         x.codigo_pdm, x.codigo_servico, x.natureza_codigo
    FROM _pca_achados x
  ON CONFLICT (plano_id, chave) DO NOTHING;
  GET DIAGNOSTICS v_novas = ROW_COUNT;

  DROP TABLE IF EXISTS _pca_achados;
  DROP TABLE IF EXISTS _pca_atual;

  RETURN jsonb_build_object(
    'novas', v_novas,
    'pendentes', (SELECT count(*) FROM public.pca_sugestoes WHERE plano_id = _plano_id AND situacao = 'pendente'),
    'por_origem', COALESCE((SELECT jsonb_object_agg(origem, n) FROM (
        SELECT origem, count(*) AS n FROM public.pca_sugestoes WHERE plano_id = _plano_id AND situacao = 'pendente' GROUP BY origem) t),
      '{}'::jsonb)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.pca_gerar_sugestoes(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pca_gerar_sugestoes(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. RLS (gerado de supabase/baseline/rls/mapa.csv por scripts/db/gerar-rls.mjs)
-- ----------------------------------------------------------------------------
-- pca_sugestoes  [permissao: compras]
DROP POLICY IF EXISTS "rls_select" ON public.pca_sugestoes;
CREATE POLICY "rls_select" ON public.pca_sugestoes FOR SELECT TO authenticated
  USING (((public.can_access_module(auth.uid(), 'compras')) AND (public.has_permission_code(auth.uid(), 'compras.pca.visualizar') OR public.has_permission_code(auth.uid(), 'compras.pca.editar'))));
DROP POLICY IF EXISTS "rls_insert" ON public.pca_sugestoes;
CREATE POLICY "rls_insert" ON public.pca_sugestoes FOR INSERT TO authenticated
  WITH CHECK ((public.can_access_module(auth.uid(), 'compras')) AND public.has_permission_code(auth.uid(), 'compras.pca.editar'));
DROP POLICY IF EXISTS "rls_update" ON public.pca_sugestoes;
CREATE POLICY "rls_update" ON public.pca_sugestoes FOR UPDATE TO authenticated
  USING ((public.can_access_module(auth.uid(), 'compras')) AND public.has_permission_code(auth.uid(), 'compras.pca.editar'))
  WITH CHECK ((public.can_access_module(auth.uid(), 'compras')) AND public.has_permission_code(auth.uid(), 'compras.pca.editar'));
DROP POLICY IF EXISTS "rls_delete" ON public.pca_sugestoes;
