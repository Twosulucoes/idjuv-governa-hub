-- ============================================================================
-- CONTRATOS — entrega C3: execução financeira (notas fiscais, empenhos, medições e saldo do contrato)
-- ============================================================================
-- Spec: docs/superpowers/specs/2026-10-27-contratos-gestao-completa-design.md (§4, C3)
-- Plano: docs/superpowers/plans/2026-12-04-contratos-c3-execucao-financeira.md
--
--   contrato_notas_fiscais   nota do contratado: nº, emissão, recebimento, valor, empenho que paga, medição de origem e
--                            a situação recebida → atestada (atesto no SEI) → liquidada → paga (com a OB/NOB) ou
--                            cancelada. Generaliza as faturas das passagens; o FIPLAN continua sendo o oficial.
--   contrato_nota_itens      quantas unidades de cada item do contrato a nota cobra (saldo por item).
--   contrato_empenhos        empenhos do FIP 614 ligados ao contrato (o FIP 614 não traz o contrato). O contrato da
--                            agência continua com passagem_contrato_empenhos; as leituras somam as duas ligações.
--   medicoes_contrato        (já existia, sem tela) ganha nº automático, fluxo rascunho → aprovada/rejeitada e RLS
--                            por permissão; a medição aprovada é a origem da nota.
--   valor executado          deixa de ser a soma das medições: passa a ser notas liquidadas e pagas mais faturas das
--                            passagens liquidadas e pagas; saldo do contrato = valor atual − executado.
--   itens_contrato.quantidade_entregue  soma das notas não canceladas (só nos itens que entram em nota).
--   contrato_empenhos_resumo / contrato_empenhos_candidatos / contrato_nobs
--                            leituras estreitas do Financeiro (fin_empenhos e os documentos do FIPLAN seguem fechados).
--
-- Leitura: módulo Compras ou Contratos. Escrita: contratos.financeiro (nova; medição também com contratos.editar).
-- A permissão nova vai para quem já tem contratos.passagens.financeiro. Nada é apagado; idempotente.
-- ============================================================================

SET lock_timeout = '10s';

-- ----------------------------------------------------------------------------
-- 1. Tabelas novas
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contrato_empenhos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contrato_id uuid NOT NULL REFERENCES public.contratos(id) ON DELETE CASCADE,
  empenho_id uuid NOT NULL REFERENCES public.fin_empenhos(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CONSTRAINT contrato_empenhos_key UNIQUE (contrato_id, empenho_id)
);
CREATE INDEX IF NOT EXISTS idx_contrato_empenhos_empenho ON public.contrato_empenhos (empenho_id);
COMMENT ON TABLE public.contrato_empenhos IS
  'Empenhos do FIPLAN (FIP 614) ligados ao contrato (C3). O contrato da agência de passagens também usa passagem_contrato_empenhos; contrato_empenhos_resumo soma as duas.';

CREATE TABLE IF NOT EXISTS public.contrato_notas_fiscais (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contrato_id uuid NOT NULL REFERENCES public.contratos(id),
  medicao_id uuid REFERENCES public.medicoes_contrato(id),
  empenho_id uuid REFERENCES public.fin_empenhos(id),
  numero text NOT NULL CHECK (char_length(btrim(numero)) BETWEEN 1 AND 40),
  serie text CHECK (char_length(serie) <= 10),
  data_emissao date NOT NULL,
  data_recebimento date NOT NULL DEFAULT ((now() AT TIME ZONE 'America/Boa_Vista')::date),
  valor numeric(15,2) NOT NULL CHECK (valor > 0),
  periodo_inicio date,
  periodo_fim date,
  descricao text CHECK (char_length(descricao) <= 1000),
  processo_sei_pagamento text CHECK (char_length(processo_sei_pagamento) <= 60),
  situacao text NOT NULL DEFAULT 'recebida' CHECK (situacao IN ('recebida', 'atestada', 'liquidada', 'paga', 'cancelada')),
  atesto_data date,
  atesto_documento_sei text CHECK (char_length(atesto_documento_sei) <= 60),
  liquidacao_data date,
  liquidacao_numero text CHECK (char_length(liquidacao_numero) <= 40),
  pagamento_data date,
  ob_numero text CHECK (char_length(ob_numero) <= 40),
  cancelamento_motivo text CHECK (char_length(cancelamento_motivo) <= 1000),
  observacoes text CHECK (char_length(observacoes) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CONSTRAINT contrato_notas_periodo_check CHECK (periodo_fim IS NULL OR periodo_inicio IS NULL OR periodo_fim >= periodo_inicio),
  CONSTRAINT contrato_notas_recebimento_check CHECK (data_recebimento >= data_emissao),
  CONSTRAINT contrato_notas_atesto_check CHECK (
    situacao NOT IN ('atestada', 'liquidada', 'paga')
    OR (atesto_data IS NOT NULL AND char_length(btrim(coalesce(atesto_documento_sei, ''))) >= 1)
  ),
  CONSTRAINT contrato_notas_liquidacao_check CHECK (situacao NOT IN ('liquidada', 'paga') OR liquidacao_data IS NOT NULL),
  CONSTRAINT contrato_notas_pagamento_check CHECK (
    situacao <> 'paga' OR (pagamento_data IS NOT NULL AND char_length(btrim(coalesce(ob_numero, ''))) >= 1)
  ),
  CONSTRAINT contrato_notas_cancelamento_check CHECK (
    situacao <> 'cancelada' OR char_length(btrim(coalesce(cancelamento_motivo, ''))) >= 3
  )
);
-- O mesmo nº (e série) não entra duas vezes no contrato, a não ser que a primeira tenha sido cancelada
CREATE UNIQUE INDEX IF NOT EXISTS uq_contrato_notas_numero
  ON public.contrato_notas_fiscais (contrato_id, numero, coalesce(serie, '')) WHERE situacao <> 'cancelada';
-- Uma medição vira uma nota só (cancelada solta a medição)
CREATE UNIQUE INDEX IF NOT EXISTS uq_contrato_notas_medicao
  ON public.contrato_notas_fiscais (medicao_id) WHERE medicao_id IS NOT NULL AND situacao <> 'cancelada';
CREATE INDEX IF NOT EXISTS idx_contrato_notas_contrato ON public.contrato_notas_fiscais (contrato_id, data_emissao DESC);
CREATE INDEX IF NOT EXISTS idx_contrato_notas_empenho ON public.contrato_notas_fiscais (empenho_id);
CREATE INDEX IF NOT EXISTS idx_contrato_notas_situacao ON public.contrato_notas_fiscais (situacao, data_recebimento);
COMMENT ON TABLE public.contrato_notas_fiscais IS
  'Notas fiscais do contrato (C3) e a situação até paga (com a OB/NOB). O atesto é assinado no SEI e a liquidação e o pagamento são do FIPLAN: aqui fica o registro. Paga não muda; só recebida se apaga.';

CREATE TABLE IF NOT EXISTS public.contrato_nota_itens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nota_id uuid NOT NULL REFERENCES public.contrato_notas_fiscais(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.itens_contrato(id),
  quantidade numeric(18,4) NOT NULL CHECK (quantidade > 0),
  valor numeric(15,2) NOT NULL CHECK (valor >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CONSTRAINT contrato_nota_itens_key UNIQUE (nota_id, item_id)
);
CREATE INDEX IF NOT EXISTS idx_contrato_nota_itens_item ON public.contrato_nota_itens (item_id);
COMMENT ON TABLE public.contrato_nota_itens IS
  'Itens do contrato cobrados por cada nota (C3): a quantidade entregue do item é a soma das notas não canceladas.';

ALTER TABLE public.contrato_empenhos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contrato_notas_fiscais ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contrato_nota_itens ENABLE ROW LEVEL SECURITY;

-- Medições: nº por contrato único e ligação com a nota
-- (o índice único só nasce se não houver nº repetido: a tabela não tinha tela e pode ter lixo antigo)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.medicoes_contrato GROUP BY contrato_id, numero_medicao HAVING count(*) > 1) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS uq_medicoes_contrato_numero ON public.medicoes_contrato (contrato_id, numero_medicao);
  ELSE
    RAISE NOTICE 'C3: medições com nº repetido no mesmo contrato; índice único não criado (o nº novo continua sequencial).';
  END IF;
END;
$$;
CREATE INDEX IF NOT EXISTS idx_medicoes_contrato_contrato ON public.medicoes_contrato (contrato_id, periodo_inicio DESC);
ALTER TABLE public.medicoes_contrato
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_by uuid;
ALTER TABLE public.medicoes_contrato DROP CONSTRAINT IF EXISTS medicoes_contrato_periodo_check;
ALTER TABLE public.medicoes_contrato ADD CONSTRAINT medicoes_contrato_periodo_check
  CHECK (periodo_fim >= periodo_inicio) NOT VALID;
ALTER TABLE public.medicoes_contrato DROP CONSTRAINT IF EXISTS medicoes_contrato_valores_check;
ALTER TABLE public.medicoes_contrato ADD CONSTRAINT medicoes_contrato_valores_check
  CHECK (valor_medido >= 0 AND (valor_aprovado IS NULL OR valor_aprovado >= 0)) NOT VALID;
COMMENT ON TABLE public.medicoes_contrato IS
  'Medições do serviço por medição e da obra (C3): rascunho → aprovada (com o valor aprovado) ou rejeitada. A aprovada vira nota fiscal; o executado do contrato sai das notas.';

-- ----------------------------------------------------------------------------
-- 2. Quem pode o quê (funções de apoio)
-- ----------------------------------------------------------------------------
-- Empenho que pode ser ligado ao contrato: já aponta para ele, ou é de elemento que contrato paga (30 material, 35
-- consultoria, 37 locação de mão de obra, 39 serviços PJ, 40 TI, 51 obras, 52 equipamentos; 33 só no contrato da
-- agência) E é do mesmo fornecedor, do mesmo código de credor do FIPLAN ou do mesmo processo SEI. Credor que é servidor
-- (fin_credores_servidores) nunca entra: diárias e indenizações são dado pessoal do Financeiro e do RH, e o código de
-- credor do fornecedor e o processo do contrato podem ser editados por quem tem o módulo.
CREATE OR REPLACE FUNCTION public.contrato_empenho_candidato(_contrato_id uuid, _empenho_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.fin_empenhos e
      JOIN public.contratos c ON c.id = _contrato_id
      LEFT JOIN public.fornecedores f ON f.id = c.fornecedor_id
      LEFT JOIN public.fin_naturezas_despesa nd ON nd.id = e.natureza_despesa_id
     CROSS JOIN LATERAL (SELECT coalesce(nullif(nd.elemento, ''),
                                         substr(regexp_replace(coalesce(nd.codigo, ''), '[^0-9]', '', 'g'), 5, 2)) AS elemento) el
     WHERE e.id = _empenho_id
       AND NOT EXISTS (SELECT 1 FROM public.fin_credores_servidores cs
                        WHERE cs.credor_codigo = regexp_replace(coalesce(e.credor_codigo_fiplan, ''), '\D', '', 'g'))
       AND (e.contrato_id = c.id
            OR ((el.elemento IN ('30', '35', '37', '39', '40', '51', '52') OR (c.controla_passagens AND el.elemento = '33'))
                AND ((c.fornecedor_id IS NOT NULL AND e.fornecedor_id = c.fornecedor_id)
                     OR (nullif(regexp_replace(coalesce(f.codigo_credor_fiplan, ''), '\D', '', 'g'), '')
                           = regexp_replace(coalesce(e.credor_codigo_fiplan, ''), '\D', '', 'g'))
                     OR (nullif(regexp_replace(coalesce(c.processo_sei, ''), '\D', '', 'g'), '')
                           = regexp_replace(coalesce(e.processo_sei, ''), '\D', '', 'g'))
                     OR c.controla_passagens))));
$$;
REVOKE EXECUTE ON FUNCTION public.contrato_empenho_candidato(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Empenho ligado ao contrato por qualquer das duas ligações
CREATE OR REPLACE FUNCTION public.contrato_empenho_ligado(_contrato_id uuid, _empenho_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.contrato_empenhos l WHERE l.contrato_id = _contrato_id AND l.empenho_id = _empenho_id)
      OR EXISTS (SELECT 1 FROM public.passagem_contrato_empenhos l WHERE l.contrato_id = _contrato_id AND l.empenho_id = _empenho_id);
$$;
REVOKE EXECUTE ON FUNCTION public.contrato_empenho_ligado(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Quem chama vê os empenhos ligados pelas passagens (mesma regra de passagem_contrato_empenhos)
CREATE OR REPLACE FUNCTION public.contrato_ve_passagens()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(public.has_permission_code(auth.uid(), 'contratos.passagens.visualizar')
                  OR public.has_permission_code(auth.uid(), 'contratos.passagens.editar')
                  OR public.has_permission_code(auth.uid(), 'contratos.passagens.financeiro'), false);
$$;
REVOKE EXECUTE ON FUNCTION public.contrato_ve_passagens() FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Regras de gravação
-- ----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_contrato_empenhos_carimbar ON public.contrato_empenhos;
CREATE TRIGGER trg_contrato_empenhos_carimbar BEFORE INSERT OR UPDATE ON public.contrato_empenhos
  FOR EACH ROW EXECUTE FUNCTION public.passagem_carimbar();
DROP TRIGGER IF EXISTS trg_contrato_notas_carimbar ON public.contrato_notas_fiscais;
CREATE TRIGGER trg_contrato_notas_carimbar BEFORE INSERT OR UPDATE ON public.contrato_notas_fiscais
  FOR EACH ROW EXECUTE FUNCTION public.passagem_carimbar();
DROP TRIGGER IF EXISTS trg_contrato_nota_itens_carimbar ON public.contrato_nota_itens;
CREATE TRIGGER trg_contrato_nota_itens_carimbar BEFORE INSERT OR UPDATE ON public.contrato_nota_itens
  FOR EACH ROW EXECUTE FUNCTION public.passagem_carimbar();

-- Ligação de empenho: só candidato (mesmo credor, processo ou contrato); o contrato não muda.
CREATE OR REPLACE FUNCTION public.contrato_conferir_ligacao_empenho()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.contrato_id, NEW.empenho_id) IS DISTINCT FROM (OLD.contrato_id, OLD.empenho_id) THEN
    RAISE EXCEPTION 'A ligação não muda: desligue e ligue de novo.' USING ERRCODE = '22023';
  END IF;
  IF TG_OP = 'INSERT' AND NOT public.contrato_empenho_candidato(NEW.contrato_id, NEW.empenho_id) THEN
    RAISE EXCEPTION 'Só se liga empenho do mesmo credor ou do mesmo processo do contrato, de elemento que contrato paga (não diária nem pessoal).' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.contrato_conferir_ligacao_empenho() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_contrato_empenhos_conferir ON public.contrato_empenhos;
CREATE TRIGGER trg_contrato_empenhos_conferir BEFORE INSERT OR UPDATE ON public.contrato_empenhos
  FOR EACH ROW EXECUTE FUNCTION public.contrato_conferir_ligacao_empenho();

-- Empenho desligado não pode deixar nota apontando para ele
CREATE OR REPLACE FUNCTION public.contrato_conferir_desligar_empenho()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.contrato_notas_fiscais n
              WHERE n.contrato_id = OLD.contrato_id AND n.empenho_id = OLD.empenho_id AND n.situacao <> 'cancelada')
     AND NOT EXISTS (SELECT 1 FROM public.passagem_contrato_empenhos l
                      WHERE l.contrato_id = OLD.contrato_id AND l.empenho_id = OLD.empenho_id) THEN
    RAISE EXCEPTION 'O empenho paga notas deste contrato: tire o empenho das notas antes de desligar.' USING ERRCODE = '22023';
  END IF;
  RETURN OLD;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.contrato_conferir_desligar_empenho() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_contrato_empenhos_desligar ON public.contrato_empenhos;
CREATE TRIGGER trg_contrato_empenhos_desligar BEFORE DELETE ON public.contrato_empenhos
  FOR EACH ROW EXECUTE FUNCTION public.contrato_conferir_desligar_empenho();

-- Nota: nasce recebida em contrato assinado; anda um passo por vez; paga e cancelada travadas; empenho ligado ao
-- contrato; medição aprovada do mesmo contrato. SECURITY DEFINER: lê contratos, medições e ligações por inteiro.
CREATE OR REPLACE FUNCTION public.contrato_conferir_nota()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status public.status_contrato;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.situacao <> 'recebida' THEN
      RAISE EXCEPTION 'Só nota recebida pode ser apagada: depois do atesto, cancele com o motivo.' USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  NEW.numero := btrim(NEW.numero);
  NEW.serie := nullif(btrim(NEW.serie), '');
  NEW.processo_sei_pagamento := nullif(btrim(NEW.processo_sei_pagamento), '');
  NEW.atesto_documento_sei := nullif(btrim(NEW.atesto_documento_sei), '');
  NEW.liquidacao_numero := nullif(btrim(NEW.liquidacao_numero), '');
  NEW.ob_numero := nullif(btrim(NEW.ob_numero), '');

  IF TG_OP = 'UPDATE' AND NEW.contrato_id IS DISTINCT FROM OLD.contrato_id THEN
    RAISE EXCEPTION 'O contrato da nota não muda: cancele e lance de novo.' USING ERRCODE = '22023';
  END IF;

  IF TG_OP = 'INSERT' THEN
    SELECT c.status INTO v_status FROM public.contratos c WHERE c.id = NEW.contrato_id;
    IF v_status IS NULL OR v_status = 'rascunho' THEN
      RAISE EXCEPTION 'Nota fiscal só em contrato assinado (fora de rascunho).' USING ERRCODE = '22023';
    END IF;
    IF NEW.situacao <> 'recebida' THEN
      RAISE EXCEPTION 'A nota nasce recebida.' USING ERRCODE = '22023';
    END IF;
  ELSE
    IF OLD.situacao = 'cancelada' THEN
      RAISE EXCEPTION 'Nota cancelada não muda: lance uma nova.' USING ERRCODE = '22023';
    END IF;
    -- um passo à frente ou atrás; cancela antes de paga (mesmo FLUXO de src/lib/contratos/financeiro.ts)
    IF NEW.situacao IS DISTINCT FROM OLD.situacao AND NOT (OLD.situacao, NEW.situacao) IN (
         ('recebida', 'atestada'), ('recebida', 'cancelada'),
         ('atestada', 'liquidada'), ('atestada', 'recebida'), ('atestada', 'cancelada'),
         ('liquidada', 'paga'), ('liquidada', 'atestada'), ('liquidada', 'cancelada'),
         ('paga', 'liquidada')) THEN
      RAISE EXCEPTION 'A nota não vai de % para % (anda um passo por vez; paga só volta para liquidada).', OLD.situacao, NEW.situacao
        USING ERRCODE = '22023';
    END IF;
    IF OLD.situacao = 'paga'
       AND ((NEW.numero, NEW.serie, NEW.data_emissao, NEW.valor, NEW.empenho_id, NEW.medicao_id)
              IS DISTINCT FROM (OLD.numero, OLD.serie, OLD.data_emissao, OLD.valor, OLD.empenho_id, OLD.medicao_id)
            OR (NEW.situacao = 'paga' AND (NEW.ob_numero, NEW.pagamento_data) IS DISTINCT FROM (OLD.ob_numero, OLD.pagamento_data))) THEN
      RAISE EXCEPTION 'Nota paga não muda de nº, data, valor, empenho, medição nem OB: volte para liquidada antes.' USING ERRCODE = '22023';
    END IF;
    -- voltando, o registro do passo desfeito sai
    IF NEW.situacao = 'recebida' THEN
      NEW.atesto_data := NULL; NEW.atesto_documento_sei := NULL;
    END IF;
    IF NEW.situacao IN ('recebida', 'atestada') AND OLD.situacao IN ('liquidada', 'paga') THEN
      NEW.liquidacao_data := NULL; NEW.liquidacao_numero := NULL;
    END IF;
    IF NEW.situacao = 'liquidada' AND OLD.situacao = 'paga' THEN
      NEW.pagamento_data := NULL; NEW.ob_numero := NULL;
    END IF;
  END IF;

  IF NEW.situacao IN ('liquidada', 'paga') AND NEW.empenho_id IS NULL THEN
    RAISE EXCEPTION 'Informe o empenho que paga a nota antes de liquidar.' USING ERRCODE = '22023';
  END IF;
  IF NEW.empenho_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.empenho_id IS DISTINCT FROM OLD.empenho_id)
     AND NOT public.contrato_empenho_ligado(NEW.contrato_id, NEW.empenho_id) THEN
    RAISE EXCEPTION 'O empenho não está ligado a este contrato (aba Empenhos).' USING ERRCODE = '22023';
  END IF;
  IF NEW.medicao_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.medicao_id IS DISTINCT FROM OLD.medicao_id)
     AND NOT EXISTS (SELECT 1 FROM public.medicoes_contrato m
                      WHERE m.id = NEW.medicao_id AND m.contrato_id = NEW.contrato_id AND m.status IN ('aprovada', 'paga')) THEN
    RAISE EXCEPTION 'Só medição aprovada deste contrato vira nota.' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.contrato_conferir_nota() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_contrato_notas_conferir ON public.contrato_notas_fiscais;
CREATE TRIGGER trg_contrato_notas_conferir BEFORE INSERT OR UPDATE OR DELETE ON public.contrato_notas_fiscais
  FOR EACH ROW EXECUTE FUNCTION public.contrato_conferir_nota();

DROP TRIGGER IF EXISTS trg_audit_contrato_notas_fiscais ON public.contrato_notas_fiscais;
CREATE TRIGGER trg_audit_contrato_notas_fiscais AFTER INSERT OR DELETE OR UPDATE ON public.contrato_notas_fiscais
  FOR EACH ROW EXECUTE FUNCTION public.fn_audit_log_licitacoes();

-- Item da nota: item do mesmo contrato; nota paga ou cancelada não muda de itens; o item não troca de nota.
CREATE OR REPLACE FUNCTION public.contrato_conferir_nota_item()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_situacao text;
  v_contrato uuid;
BEGIN
  SELECT n.situacao, n.contrato_id INTO v_situacao, v_contrato
    FROM public.contrato_notas_fiscais n WHERE n.id = coalesce(NEW.nota_id, OLD.nota_id);
  IF TG_OP = 'DELETE' THEN
    -- a nota recebida apagada leva os itens (cascata); nota paga não perde item
    IF v_situacao = 'paga' THEN
      RAISE EXCEPTION 'Nota paga não muda de itens.' USING ERRCODE = '22023';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.nota_id, NEW.item_id) IS DISTINCT FROM (OLD.nota_id, OLD.item_id) THEN
    RAISE EXCEPTION 'O item não troca de nota: tire e ponha de novo.' USING ERRCODE = '22023';
  END IF;
  IF v_situacao IN ('paga', 'cancelada') THEN
    RAISE EXCEPTION 'Nota % não muda de itens.', v_situacao USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.itens_contrato i WHERE i.id = NEW.item_id AND i.contrato_id = v_contrato) THEN
    RAISE EXCEPTION 'O item não é deste contrato.' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.contrato_conferir_nota_item() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_contrato_nota_itens_conferir ON public.contrato_nota_itens;
CREATE TRIGGER trg_contrato_nota_itens_conferir BEFORE INSERT OR UPDATE OR DELETE ON public.contrato_nota_itens
  FOR EACH ROW EXECUTE FUNCTION public.contrato_conferir_nota_item();

-- Medição: nº automático, autoria e aprovação carimbadas pelo banco; rascunho → aprovada | rejeitada (e de volta a
-- rascunho enquanto não há nota); só rascunho se apaga; aprovada pede o valor aprovado.
CREATE OR REPLACE FUNCTION public.contrato_conferir_medicao()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status public.status_contrato;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'rascunho' THEN
      RAISE EXCEPTION 'Só medição em rascunho pode ser apagada.' USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    SELECT c.status INTO v_status FROM public.contratos c WHERE c.id = NEW.contrato_id;
    IF v_status IS NULL OR v_status = 'rascunho' THEN
      RAISE EXCEPTION 'Medição só em contrato assinado (fora de rascunho).' USING ERRCODE = '22023';
    END IF;
    IF NEW.status <> 'rascunho' THEN
      RAISE EXCEPTION 'A medição nasce em rascunho.' USING ERRCODE = '22023';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext('medicoes_contrato:' || NEW.contrato_id::text));
    IF coalesce(NEW.numero_medicao, 0) <= 0 THEN
      SELECT coalesce(max(m.numero_medicao), 0) + 1 INTO NEW.numero_medicao
        FROM public.medicoes_contrato m WHERE m.contrato_id = NEW.contrato_id;
    END IF;
    NEW.created_by := coalesce(auth.uid(), NEW.created_by);
    NEW.created_at := now();
    NEW.aprovado_por := NULL; NEW.data_aprovacao := NULL;
  ELSE
    IF NEW.contrato_id IS DISTINCT FROM OLD.contrato_id OR NEW.numero_medicao IS DISTINCT FROM OLD.numero_medicao THEN
      RAISE EXCEPTION 'O contrato e o nº da medição não mudam.' USING ERRCODE = '22023';
    END IF;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
    IF NEW.status IS DISTINCT FROM OLD.status AND NOT (OLD.status::text, NEW.status::text) IN (
         ('rascunho', 'aprovada'), ('rascunho', 'rejeitada'), ('aprovada', 'rascunho'), ('rejeitada', 'rascunho'),
         ('enviada', 'rascunho'), ('enviada', 'aprovada'), ('enviada', 'rejeitada')) THEN
      RAISE EXCEPTION 'A medição não vai de % para %.', OLD.status, NEW.status USING ERRCODE = '22023';
    END IF;
    IF OLD.status IN ('aprovada', 'paga') AND EXISTS (
         SELECT 1 FROM public.contrato_notas_fiscais n WHERE n.medicao_id = OLD.id AND n.situacao <> 'cancelada')
       AND (NEW.status IS DISTINCT FROM OLD.status
            OR (NEW.valor_medido, NEW.valor_aprovado, NEW.periodo_inicio, NEW.periodo_fim)
               IS DISTINCT FROM (OLD.valor_medido, OLD.valor_aprovado, OLD.periodo_inicio, OLD.periodo_fim)) THEN
      RAISE EXCEPTION 'A medição já virou nota fiscal: cancele a nota antes de mudar a medição.' USING ERRCODE = '22023';
    END IF;
    IF NEW.status = 'aprovada' AND OLD.status = 'aprovada'
       AND (NEW.valor_medido, NEW.valor_aprovado, NEW.periodo_inicio, NEW.periodo_fim)
           IS DISTINCT FROM (OLD.valor_medido, OLD.valor_aprovado, OLD.periodo_inicio, OLD.periodo_fim) THEN
      RAISE EXCEPTION 'Medição aprovada não muda de valor nem de período: volte para rascunho antes.' USING ERRCODE = '22023';
    END IF;
    IF NEW.status = 'aprovada' AND OLD.status IS DISTINCT FROM 'aprovada' THEN
      -- aprovado_por aponta para servidores: o servidor do perfil de quem aprova (vazio se o perfil não tem servidor)
      NEW.aprovado_por := (SELECT p.servidor_id FROM public.profiles p WHERE p.id = auth.uid());
      NEW.data_aprovacao := now();
      NEW.motivo_rejeicao := NULL;
    ELSIF NEW.status = 'rascunho' THEN
      NEW.aprovado_por := NULL; NEW.data_aprovacao := NULL; NEW.valor_aprovado := NULL;
    ELSE
      NEW.aprovado_por := OLD.aprovado_por; NEW.data_aprovacao := OLD.data_aprovacao;
    END IF;
  END IF;

  IF NEW.periodo_fim < NEW.periodo_inicio THEN
    RAISE EXCEPTION 'O fim do período vem antes do início.' USING ERRCODE = '22023';
  END IF;
  IF NEW.status = 'aprovada' AND NEW.valor_aprovado IS NULL THEN
    RAISE EXCEPTION 'Informe o valor aprovado da medição.' USING ERRCODE = '22023';
  END IF;
  IF NEW.status = 'rejeitada' AND nullif(btrim(coalesce(NEW.motivo_rejeicao, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Informe o motivo da rejeição.' USING ERRCODE = '22023';
  END IF;
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.contrato_conferir_medicao() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_medicoes_contrato_conferir ON public.medicoes_contrato;
CREATE TRIGGER trg_medicoes_contrato_conferir BEFORE INSERT OR UPDATE OR DELETE ON public.medicoes_contrato
  FOR EACH ROW EXECUTE FUNCTION public.contrato_conferir_medicao();

-- ----------------------------------------------------------------------------
-- 4. Executado, saldo e quantidade entregue
-- ----------------------------------------------------------------------------
-- Executado = notas liquidadas e pagas + faturas das passagens liquidadas e pagas + medições aprovadas (ou pagas, do
-- tempo sem tela) que ainda não têm nota liquidada ou paga (o serviço medido e aprovado já foi executado; quando a nota
-- dela é liquidada, conta a nota e não a medição). A atualização do contrato roda
-- dentro de gatilho (pg_trigger_depth > 1): contratos_conferir_permissao deixa passar e contratos_preparar não mexe
-- no saldo (só quando o valor atual muda), por isso o saldo vai junto.
CREATE OR REPLACE FUNCTION public.contrato_recalcular_executado(_contrato_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_exec numeric(15,2);
BEGIN
  SELECT coalesce((SELECT sum(n.valor) FROM public.contrato_notas_fiscais n
                    WHERE n.contrato_id = _contrato_id AND n.situacao IN ('liquidada', 'paga')), 0)
       + coalesce((SELECT sum(f.valor) FROM public.passagem_faturas f
                    WHERE f.contrato_id = _contrato_id AND f.situacao IN ('liquidada', 'paga')), 0)
       + coalesce((SELECT sum(m.valor_aprovado) FROM public.medicoes_contrato m
                    WHERE m.contrato_id = _contrato_id AND m.status IN ('aprovada', 'paga')
                      AND NOT EXISTS (SELECT 1 FROM public.contrato_notas_fiscais n
                                       WHERE n.medicao_id = m.id AND n.situacao IN ('liquidada', 'paga'))), 0)
    INTO v_exec;
  UPDATE public.contratos c
     SET valor_executado = v_exec,
         saldo_contrato = c.valor_atual - v_exec
   WHERE c.id = _contrato_id
     AND (c.valor_executado IS DISTINCT FROM v_exec OR c.saldo_contrato IS DISTINCT FROM c.valor_atual - v_exec);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.contrato_recalcular_executado(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.contrato_recalcular_executado_gatilho()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- só o que entra, sai ou muda de valor entre as liquidadas e pagas mexe no executado
  IF NOT ((TG_OP <> 'INSERT' AND OLD.situacao IN ('liquidada', 'paga'))
          OR (TG_OP <> 'DELETE' AND NEW.situacao IN ('liquidada', 'paga'))) THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.situacao IN ('liquidada', 'paga')) = (OLD.situacao IN ('liquidada', 'paga'))
     AND NEW.valor IS NOT DISTINCT FROM OLD.valor THEN
    RETURN NULL;
  END IF;
  PERFORM public.contrato_recalcular_executado(coalesce(NEW.contrato_id, OLD.contrato_id));
  RETURN NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.contrato_recalcular_executado_gatilho() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_contrato_notas_executado ON public.contrato_notas_fiscais;
CREATE TRIGGER trg_contrato_notas_executado AFTER INSERT OR UPDATE OR DELETE ON public.contrato_notas_fiscais
  FOR EACH ROW EXECUTE FUNCTION public.contrato_recalcular_executado_gatilho();
DROP TRIGGER IF EXISTS trg_passagem_faturas_executado ON public.passagem_faturas;
CREATE TRIGGER trg_passagem_faturas_executado AFTER INSERT OR UPDATE OR DELETE ON public.passagem_faturas
  FOR EACH ROW EXECUTE FUNCTION public.contrato_recalcular_executado_gatilho();

-- A medição aprovada soma pelo mesmo recálculo (o gatilho antigo, só de medições, sai)
DROP TRIGGER IF EXISTS trg_atualizar_saldo_contrato ON public.medicoes_contrato;
DROP FUNCTION IF EXISTS public.atualizar_saldo_contrato();

CREATE OR REPLACE FUNCTION public.contrato_medicoes_executado()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT ((TG_OP <> 'INSERT' AND OLD.status IN ('aprovada', 'paga'))
          OR (TG_OP <> 'DELETE' AND NEW.status IN ('aprovada', 'paga'))) THEN
    RETURN NULL;
  END IF;
  PERFORM public.contrato_recalcular_executado(coalesce(NEW.contrato_id, OLD.contrato_id));
  RETURN NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.contrato_medicoes_executado() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_medicoes_contrato_executado ON public.medicoes_contrato;
CREATE TRIGGER trg_medicoes_contrato_executado AFTER INSERT OR UPDATE OR DELETE ON public.medicoes_contrato
  FOR EACH ROW EXECUTE FUNCTION public.contrato_medicoes_executado();

-- I1 da revisão: valor executado, saldo e quantidade entregue não se gravam pela API (só os recálculos do banco, que
-- rodam como dono, e a carga das migrações). SECURITY INVOKER de propósito: current_user é o papel de quem grava.
CREATE OR REPLACE FUNCTION public.contratos_travar_execucao()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    NEW.valor_executado := CASE WHEN TG_OP = 'INSERT' THEN 0 ELSE OLD.valor_executado END;
    NEW.saldo_contrato := NEW.valor_atual - coalesce(NEW.valor_executado, 0);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.contratos_travar_execucao() FROM PUBLIC, anon, authenticated;
-- roda depois de trg_contratos_preparar (ordem alfabética), que já calculou o valor atual
DROP TRIGGER IF EXISTS trg_contratos_travar_execucao ON public.contratos;
CREATE TRIGGER trg_contratos_travar_execucao BEFORE INSERT OR UPDATE ON public.contratos
  FOR EACH ROW EXECUTE FUNCTION public.contratos_travar_execucao();

CREATE OR REPLACE FUNCTION public.itens_contrato_travar_entregue()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    NEW.quantidade_entregue := CASE WHEN TG_OP = 'INSERT' THEN 0 ELSE OLD.quantidade_entregue END;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.itens_contrato_travar_entregue() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_itens_contrato_travar_entregue ON public.itens_contrato;
CREATE TRIGGER trg_itens_contrato_travar_entregue BEFORE INSERT OR UPDATE ON public.itens_contrato
  FOR EACH ROW EXECUTE FUNCTION public.itens_contrato_travar_entregue();

-- Quantidade entregue do item = soma das notas não canceladas
CREATE OR REPLACE FUNCTION public.contrato_recalcular_item(_item_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.itens_contrato i
     SET quantidade_entregue = s.qtd, updated_at = now()
    FROM (SELECT coalesce(sum(ni.quantidade), 0) AS qtd
            FROM public.contrato_nota_itens ni
            JOIN public.contrato_notas_fiscais n ON n.id = ni.nota_id
           WHERE ni.item_id = _item_id AND n.situacao <> 'cancelada') s
   WHERE i.id = _item_id AND i.quantidade_entregue IS DISTINCT FROM s.qtd;
$$;
REVOKE EXECUTE ON FUNCTION public.contrato_recalcular_item(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.contrato_nota_itens_recalcular()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    PERFORM public.contrato_recalcular_item(OLD.item_id);
  END IF;
  IF TG_OP <> 'DELETE' AND (TG_OP = 'INSERT' OR NEW.item_id IS DISTINCT FROM OLD.item_id OR NEW.quantidade IS DISTINCT FROM OLD.quantidade) THEN
    PERFORM public.contrato_recalcular_item(NEW.item_id);
  END IF;
  RETURN NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.contrato_nota_itens_recalcular() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_contrato_nota_itens_recalcular ON public.contrato_nota_itens;
CREATE TRIGGER trg_contrato_nota_itens_recalcular AFTER INSERT OR UPDATE OR DELETE ON public.contrato_nota_itens
  FOR EACH ROW EXECUTE FUNCTION public.contrato_nota_itens_recalcular();

-- Nota cancelada (ou reaberta, nunca: cancelada não muda) deixa de contar nos itens
CREATE OR REPLACE FUNCTION public.contrato_notas_recalcular_itens()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item uuid;
BEGIN
  IF (NEW.situacao = 'cancelada') IS DISTINCT FROM (OLD.situacao = 'cancelada') THEN
    FOR v_item IN SELECT ni.item_id FROM public.contrato_nota_itens ni WHERE ni.nota_id = NEW.id LOOP
      PERFORM public.contrato_recalcular_item(v_item);
    END LOOP;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.contrato_notas_recalcular_itens() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_contrato_notas_itens ON public.contrato_notas_fiscais;
CREATE TRIGGER trg_contrato_notas_itens AFTER UPDATE OF situacao ON public.contrato_notas_fiscais
  FOR EACH ROW EXECUTE FUNCTION public.contrato_notas_recalcular_itens();

-- ----------------------------------------------------------------------------
-- 5. Gravar a nota e os itens numa transação
-- ----------------------------------------------------------------------------
-- _nota: {id (null = nova), contrato_id, numero, serie, data_emissao, data_recebimento, valor, empenho_id, medicao_id,
--         periodo_inicio, periodo_fim, descricao, processo_sei_pagamento, observacoes};
-- _itens: [{item_id, quantidade, valor}] (pode ser vazio). SECURITY INVOKER: a RLS e os gatilhos valem.
CREATE OR REPLACE FUNCTION public.contrato_salvar_nota(_nota jsonb, _itens jsonb DEFAULT '[]'::jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_id uuid := nullif(_nota->>'id', '')::uuid;
  v_itens uuid[];
  n int;
BEGIN
  _itens := coalesce(_itens, '[]'::jsonb);
  IF jsonb_typeof(_itens) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Itens da nota em formato inválido.' USING ERRCODE = '22023';
  END IF;
  SELECT coalesce(array_agg((i->>'item_id')::uuid), '{}') INTO v_itens FROM jsonb_array_elements(_itens) i;

  IF v_id IS NULL THEN
    INSERT INTO public.contrato_notas_fiscais (contrato_id, numero, serie, data_emissao, data_recebimento, valor, empenho_id,
                                               medicao_id, periodo_inicio, periodo_fim, descricao, processo_sei_pagamento,
                                               observacoes)
    VALUES ((_nota->>'contrato_id')::uuid, _nota->>'numero', _nota->>'serie', (_nota->>'data_emissao')::date,
            coalesce(nullif(_nota->>'data_recebimento', '')::date, (now() AT TIME ZONE 'America/Boa_Vista')::date),
            (_nota->>'valor')::numeric, nullif(_nota->>'empenho_id', '')::uuid, nullif(_nota->>'medicao_id', '')::uuid,
            nullif(_nota->>'periodo_inicio', '')::date, nullif(_nota->>'periodo_fim', '')::date,
            nullif(btrim(_nota->>'descricao'), ''), _nota->>'processo_sei_pagamento', nullif(btrim(_nota->>'observacoes'), ''))
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.contrato_notas_fiscais
       SET numero = _nota->>'numero',
           serie = _nota->>'serie',
           data_emissao = (_nota->>'data_emissao')::date,
           data_recebimento = coalesce(nullif(_nota->>'data_recebimento', '')::date, data_recebimento),
           valor = (_nota->>'valor')::numeric,
           empenho_id = nullif(_nota->>'empenho_id', '')::uuid,
           medicao_id = nullif(_nota->>'medicao_id', '')::uuid,
           periodo_inicio = nullif(_nota->>'periodo_inicio', '')::date,
           periodo_fim = nullif(_nota->>'periodo_fim', '')::date,
           descricao = nullif(btrim(_nota->>'descricao'), ''),
           processo_sei_pagamento = _nota->>'processo_sei_pagamento',
           observacoes = nullif(btrim(_nota->>'observacoes'), '')
     WHERE id = v_id;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n = 0 THEN
      RAISE EXCEPTION 'Nota não encontrada ou sem permissão para alterar.' USING ERRCODE = '42501';
    END IF;
    DELETE FROM public.contrato_nota_itens WHERE nota_id = v_id AND NOT (item_id = ANY (v_itens));
  END IF;

  UPDATE public.contrato_nota_itens ni
     SET quantidade = (i->>'quantidade')::numeric, valor = (i->>'valor')::numeric
    FROM jsonb_array_elements(_itens) i
   WHERE ni.nota_id = v_id AND ni.item_id = (i->>'item_id')::uuid
     AND (ni.quantidade, ni.valor) IS DISTINCT FROM ((i->>'quantidade')::numeric, (i->>'valor')::numeric);
  INSERT INTO public.contrato_nota_itens (nota_id, item_id, quantidade, valor)
  SELECT v_id, (i->>'item_id')::uuid, (i->>'quantidade')::numeric, (i->>'valor')::numeric
    FROM jsonb_array_elements(_itens) i
   WHERE NOT EXISTS (SELECT 1 FROM public.contrato_nota_itens ni WHERE ni.nota_id = v_id AND ni.item_id = (i->>'item_id')::uuid);
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.contrato_salvar_nota(jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contrato_salvar_nota(jsonb, jsonb) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. Leituras estreitas do Financeiro (fin_empenhos e fin_empenho_documentos_fiplan seguem do módulo financeiro)
-- ----------------------------------------------------------------------------
-- Empenhos ligados ao contrato (pelas duas ligações) com os totais do FIP 614. Para quem lê o contrato.
CREATE OR REPLACE FUNCTION public.contrato_empenhos_resumo(_contrato_id uuid)
RETURNS TABLE (
  empenho_id uuid,
  numero text,
  exercicio integer,
  data_empenho date,
  natureza text,
  credor text,
  processo_sei text,
  valor_empenhado numeric,
  valor_anulado numeric,
  valor_liquidado numeric,
  valor_pago numeric,
  pelas_passagens boolean,
  data_referencia date
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT coalesce(public.can_access_module(auth.uid(), 'compras') OR public.can_access_module(auth.uid(), 'contratos'), false) THEN
    RAISE EXCEPTION 'Requer o módulo Contratos.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  WITH lig AS (
    SELECT l.empenho_id, bool_and(l.passagens) AS passagens
      FROM (SELECT ce.empenho_id, false AS passagens FROM public.contrato_empenhos ce WHERE ce.contrato_id = _contrato_id
            UNION ALL
            SELECT pe.empenho_id, true FROM public.passagem_contrato_empenhos pe
             WHERE pe.contrato_id = _contrato_id AND public.contrato_ve_passagens()) l
     GROUP BY l.empenho_id
  )
  SELECT e.id, e.numero::text, e.exercicio, e.data_empenho, nd.codigo::text, coalesce(e.credor_nome, ''),
         e.processo_sei::text, e.valor_empenhado, coalesce(e.valor_anulado, 0), coalesce(e.valor_liquidado, 0),
         coalesce(e.valor_pago, 0), lig.passagens, e.data_referencia_fiplan
    FROM lig
    JOIN public.fin_empenhos e ON e.id = lig.empenho_id
    LEFT JOIN public.fin_naturezas_despesa nd ON nd.id = e.natureza_despesa_id
   ORDER BY e.exercicio DESC, e.data_empenho DESC, e.numero;
END;
$$;
REVOKE ALL ON FUNCTION public.contrato_empenhos_resumo(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contrato_empenhos_resumo(uuid) TO authenticated;

-- Candidatos a ligar (mesmo credor, processo ou contrato; no da agência, elemento 33), do exercício pedido (sem
-- exercício, o corrente) mais os já ligados. Só para quem tem o financeiro dos contratos.
CREATE OR REPLACE FUNCTION public.contrato_empenhos_candidatos(_contrato_id uuid, _exercicio integer DEFAULT NULL)
RETURNS TABLE (
  empenho_id uuid,
  numero text,
  exercicio integer,
  data_empenho date,
  natureza text,
  credor text,
  processo_sei text,
  valor_empenhado numeric,
  valor_anulado numeric,
  ligado boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT coalesce((public.can_access_module(auth.uid(), 'compras') OR public.can_access_module(auth.uid(), 'contratos'))
                  AND public.has_permission_code(auth.uid(), 'contratos.financeiro'), false) THEN
    RAISE EXCEPTION 'Requer a permissão "Financeiro dos contratos".' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT e.id, e.numero::text, e.exercicio, e.data_empenho, nd.codigo::text, coalesce(e.credor_nome, ''), e.processo_sei::text,
         e.valor_empenhado, coalesce(e.valor_anulado, 0), (l.empenho_id IS NOT NULL)
    FROM public.fin_empenhos e
    LEFT JOIN public.fin_naturezas_despesa nd ON nd.id = e.natureza_despesa_id
    LEFT JOIN public.contrato_empenhos l ON l.empenho_id = e.id AND l.contrato_id = _contrato_id
   WHERE (e.exercicio = coalesce(_exercicio, extract(year FROM (now() AT TIME ZONE 'America/Boa_Vista'))::integer)
          OR l.empenho_id IS NOT NULL)
     AND (l.empenho_id IS NOT NULL OR public.contrato_empenho_candidato(_contrato_id, e.id))
   ORDER BY (l.empenho_id IS NOT NULL) DESC, e.exercicio DESC, e.data_empenho DESC, e.numero
   LIMIT 300;
END;
$$;
REVOKE ALL ON FUNCTION public.contrato_empenhos_candidatos(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contrato_empenhos_candidatos(uuid, integer) TO authenticated;

-- NOBs (e liquidações) dos empenhos ligados, do relatório do FIP 614: para escolher a OB da nota paga.
CREATE OR REPLACE FUNCTION public.contrato_documentos_fiplan(_contrato_id uuid)
RETURNS TABLE (
  empenho_id uuid,
  empenho_numero text,
  tipo text,
  numero text,
  data date,
  valor numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT coalesce(public.can_access_module(auth.uid(), 'compras') OR public.can_access_module(auth.uid(), 'contratos'), false) THEN
    RAISE EXCEPTION 'Requer o módulo Contratos.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT d.empenho_id, e.numero::text, d.tipo, d.numero, d.data,
         CASE d.tipo WHEN 'LIQ' THEN d.valor_liq ELSE d.valor_nob END
    FROM public.fin_empenho_documentos_fiplan d
    JOIN public.fin_empenhos e ON e.id = d.empenho_id
   WHERE d.tipo IN ('LIQ', 'NOB')
     AND (EXISTS (SELECT 1 FROM public.contrato_empenhos l WHERE l.contrato_id = _contrato_id AND l.empenho_id = d.empenho_id)
          OR (public.contrato_ve_passagens()
              AND EXISTS (SELECT 1 FROM public.passagem_contrato_empenhos l
                           WHERE l.contrato_id = _contrato_id AND l.empenho_id = d.empenho_id)))
   ORDER BY d.data DESC, d.numero
   LIMIT 500;
END;
$$;
REVOKE ALL ON FUNCTION public.contrato_documentos_fiplan(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contrato_documentos_fiplan(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. Permissão contratos.financeiro (a quem já tem o financeiro das passagens)
-- ----------------------------------------------------------------------------
INSERT INTO public.module_permissions_catalog (module_code, permission_code, label, category, action_type, sort_order)
VALUES ('contratos', 'contratos.financeiro', 'Financeiro dos contratos (notas, empenhos e medições)', 'Contratos', 'gerenciar', 4)
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO public.role_permissions (role, permission)
SELECT DISTINCT rp.role, 'contratos.financeiro'
  FROM public.role_permissions rp
 WHERE rp.permission = 'contratos.passagens.financeiro'
ON CONFLICT (role, permission) DO NOTHING;

INSERT INTO public.user_permissions (user_id, permission, created_by)
SELECT up.user_id, 'contratos.financeiro', up.created_by
  FROM public.user_permissions up
 WHERE up.permission = 'contratos.passagens.financeiro'
ON CONFLICT (user_id, permission) DO NOTHING;

UPDATE public.user_modules
   SET permissions = permissions || ARRAY['contratos.financeiro']
 WHERE module = 'contratos'
   AND 'contratos.passagens.financeiro' = ANY (permissions)
   AND NOT ('contratos.financeiro' = ANY (permissions));

-- ----------------------------------------------------------------------------
-- 8. Carga: executado recalculado pelas notas e faturas
-- ----------------------------------------------------------------------------
-- Só os contratos que têm nota, fatura das passagens ou medição aprovada são recalculados; o executado digitado antes,
-- sem nenhuma dessas fontes, fica como está até a primeira nota (a migração conta os dois casos).
DO $$
DECLARE
  v_mudou int;
  v_manual int;
  r record;
BEGIN
  SELECT count(*) INTO v_manual
    FROM public.contratos c
   WHERE coalesce(c.valor_executado, 0) <> 0
     AND NOT EXISTS (SELECT 1 FROM public.passagem_faturas f WHERE f.contrato_id = c.id AND f.situacao IN ('liquidada', 'paga'))
     AND NOT EXISTS (SELECT 1 FROM public.medicoes_contrato m WHERE m.contrato_id = c.id AND m.status IN ('aprovada', 'paga'))
     AND NOT EXISTS (SELECT 1 FROM public.contrato_notas_fiscais n WHERE n.contrato_id = c.id);
  v_mudou := 0;
  FOR r IN
    SELECT c.id, c.valor_executado FROM public.contratos c
     WHERE EXISTS (SELECT 1 FROM public.passagem_faturas f WHERE f.contrato_id = c.id AND f.situacao IN ('liquidada', 'paga'))
        OR EXISTS (SELECT 1 FROM public.medicoes_contrato m WHERE m.contrato_id = c.id AND m.status IN ('aprovada', 'paga'))
        OR EXISTS (SELECT 1 FROM public.contrato_notas_fiscais n WHERE n.contrato_id = c.id)
  LOOP
    PERFORM public.contrato_recalcular_executado(r.id);
    IF (SELECT c.valor_executado FROM public.contratos c WHERE c.id = r.id) IS DISTINCT FROM r.valor_executado THEN
      v_mudou := v_mudou + 1;
    END IF;
  END LOOP;
  RAISE NOTICE 'C3: % contrato(s) com executado recalculado; % com executado digitado sem nota, fatura ou medição (mantido).', v_mudou, v_manual;
END;
$$;

-- ----------------------------------------------------------------------------
-- 9. RLS (gerado de supabase/baseline/rls/mapa.csv por scripts/db/gerar-rls.mjs)
-- ----------------------------------------------------------------------------
-- contrato_empenhos  [permissao: compras | contratos]
DROP POLICY IF EXISTS "rls_select" ON public.contrato_empenhos;
CREATE POLICY "rls_select" ON public.contrato_empenhos FOR SELECT TO authenticated
  USING ((public.can_access_module(auth.uid(), 'compras') OR public.can_access_module(auth.uid(), 'contratos')));
DROP POLICY IF EXISTS "rls_insert" ON public.contrato_empenhos;
CREATE POLICY "rls_insert" ON public.contrato_empenhos FOR INSERT TO authenticated
  WITH CHECK ((public.can_access_module(auth.uid(), 'compras') OR public.can_access_module(auth.uid(), 'contratos')) AND public.has_permission_code(auth.uid(), 'contratos.financeiro'));
DROP POLICY IF EXISTS "rls_update" ON public.contrato_empenhos;
CREATE POLICY "rls_update" ON public.contrato_empenhos FOR UPDATE TO authenticated
  USING ((public.can_access_module(auth.uid(), 'compras') OR public.can_access_module(auth.uid(), 'contratos')) AND public.has_permission_code(auth.uid(), 'contratos.financeiro'))
  WITH CHECK ((public.can_access_module(auth.uid(), 'compras') OR public.can_access_module(auth.uid(), 'contratos')) AND public.has_permission_code(auth.uid(), 'contratos.financeiro'));
DROP POLICY IF EXISTS "rls_delete" ON public.contrato_empenhos;
CREATE POLICY "rls_delete" ON public.contrato_empenhos FOR DELETE TO authenticated
  USING ((public.can_access_module(auth.uid(), 'compras') OR public.can_access_module(auth.uid(), 'contratos')) AND public.has_permission_code(auth.uid(), 'contratos.financeiro'));

-- contrato_nota_itens  [permissao: compras | contratos]
DROP POLICY IF EXISTS "rls_select" ON public.contrato_nota_itens;
CREATE POLICY "rls_select" ON public.contrato_nota_itens FOR SELECT TO authenticated
  USING ((public.can_access_module(auth.uid(), 'compras') OR public.can_access_module(auth.uid(), 'contratos')));
DROP POLICY IF EXISTS "rls_insert" ON public.contrato_nota_itens;
CREATE POLICY "rls_insert" ON public.contrato_nota_itens FOR INSERT TO authenticated
  WITH CHECK ((public.can_access_module(auth.uid(), 'compras') OR public.can_access_module(auth.uid(), 'contratos')) AND public.has_permission_code(auth.uid(), 'contratos.financeiro'));
DROP POLICY IF EXISTS "rls_update" ON public.contrato_nota_itens;
CREATE POLICY "rls_update" ON public.contrato_nota_itens FOR UPDATE TO authenticated
  USING ((public.can_access_module(auth.uid(), 'compras') OR public.can_access_module(auth.uid(), 'contratos')) AND public.has_permission_code(auth.uid(), 'contratos.financeiro'))
  WITH CHECK ((public.can_access_module(auth.uid(), 'compras') OR public.can_access_module(auth.uid(), 'contratos')) AND public.has_permission_code(auth.uid(), 'contratos.financeiro'));
DROP POLICY IF EXISTS "rls_delete" ON public.contrato_nota_itens;
CREATE POLICY "rls_delete" ON public.contrato_nota_itens FOR DELETE TO authenticated
  USING ((public.can_access_module(auth.uid(), 'compras') OR public.can_access_module(auth.uid(), 'contratos')) AND public.has_permission_code(auth.uid(), 'contratos.financeiro'));

-- contrato_notas_fiscais  [permissao: compras | contratos]
DROP POLICY IF EXISTS "rls_select" ON public.contrato_notas_fiscais;
CREATE POLICY "rls_select" ON public.contrato_notas_fiscais FOR SELECT TO authenticated
  USING ((public.can_access_module(auth.uid(), 'compras') OR public.can_access_module(auth.uid(), 'contratos')));
DROP POLICY IF EXISTS "rls_insert" ON public.contrato_notas_fiscais;
CREATE POLICY "rls_insert" ON public.contrato_notas_fiscais FOR INSERT TO authenticated
  WITH CHECK ((public.can_access_module(auth.uid(), 'compras') OR public.can_access_module(auth.uid(), 'contratos')) AND public.has_permission_code(auth.uid(), 'contratos.financeiro'));
DROP POLICY IF EXISTS "rls_update" ON public.contrato_notas_fiscais;
CREATE POLICY "rls_update" ON public.contrato_notas_fiscais FOR UPDATE TO authenticated
  USING ((public.can_access_module(auth.uid(), 'compras') OR public.can_access_module(auth.uid(), 'contratos')) AND public.has_permission_code(auth.uid(), 'contratos.financeiro'))
  WITH CHECK ((public.can_access_module(auth.uid(), 'compras') OR public.can_access_module(auth.uid(), 'contratos')) AND public.has_permission_code(auth.uid(), 'contratos.financeiro'));
DROP POLICY IF EXISTS "rls_delete" ON public.contrato_notas_fiscais;
CREATE POLICY "rls_delete" ON public.contrato_notas_fiscais FOR DELETE TO authenticated
  USING ((public.can_access_module(auth.uid(), 'compras') OR public.can_access_module(auth.uid(), 'contratos')) AND public.has_permission_code(auth.uid(), 'contratos.financeiro'));

-- medicoes_contrato  [permissao: compras | contratos]
DROP POLICY IF EXISTS "comp_module_delete" ON public.medicoes_contrato;
DROP POLICY IF EXISTS "comp_module_select" ON public.medicoes_contrato;
DROP POLICY IF EXISTS "comp_module_update" ON public.medicoes_contrato;
DROP POLICY IF EXISTS "comp_module_write" ON public.medicoes_contrato;
DROP POLICY IF EXISTS "rls_select" ON public.medicoes_contrato;
CREATE POLICY "rls_select" ON public.medicoes_contrato FOR SELECT TO authenticated
  USING ((public.can_access_module(auth.uid(), 'compras') OR public.can_access_module(auth.uid(), 'contratos')));
DROP POLICY IF EXISTS "rls_insert" ON public.medicoes_contrato;
CREATE POLICY "rls_insert" ON public.medicoes_contrato FOR INSERT TO authenticated
  WITH CHECK ((public.can_access_module(auth.uid(), 'compras') OR public.can_access_module(auth.uid(), 'contratos')) AND (public.has_permission_code(auth.uid(), 'contratos.financeiro') OR public.has_permission_code(auth.uid(), 'contratos.editar')));
DROP POLICY IF EXISTS "rls_update" ON public.medicoes_contrato;
CREATE POLICY "rls_update" ON public.medicoes_contrato FOR UPDATE TO authenticated
  USING ((public.can_access_module(auth.uid(), 'compras') OR public.can_access_module(auth.uid(), 'contratos')) AND (public.has_permission_code(auth.uid(), 'contratos.financeiro') OR public.has_permission_code(auth.uid(), 'contratos.editar')))
  WITH CHECK ((public.can_access_module(auth.uid(), 'compras') OR public.can_access_module(auth.uid(), 'contratos')) AND (public.has_permission_code(auth.uid(), 'contratos.financeiro') OR public.has_permission_code(auth.uid(), 'contratos.editar')));
DROP POLICY IF EXISTS "rls_delete" ON public.medicoes_contrato;
CREATE POLICY "rls_delete" ON public.medicoes_contrato FOR DELETE TO authenticated
  USING ((public.can_access_module(auth.uid(), 'compras') OR public.can_access_module(auth.uid(), 'contratos')) AND public.has_permission_code(auth.uid(), 'contratos.financeiro'));

