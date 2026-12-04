# Plano — PCA, entrega 3: caça ao esquecido (cruzamento + IA)

- **Data:** 2026-12-04
- **Spec:** `docs/superpowers/specs/2026-10-23-compras-gerador-pca-design.md` §7 (aprovada em 23/10; "sim" para as
  entregas 2 a 4 em 04/12/2026, que inclui a migração pequena prevista na §11).
- **Migração:** `20261129090000_compras_pca_sugestoes.sql`.

## Premissas

1. O cruzamento roda no banco (`pca_gerar_sugestoes`, SECURITY DEFINER): quem tem o PCA não ganha leitura de contratos,
   empenhos, almoxarifado nem patrimônio; recebe só textos resumidos (sem o campo do fornecedor nem dado de servidor; o objeto do contrato e da ata vai como está
   cadastrado, e a Edge Function mascara CPF e CNPJ antes da IA).
2. Regras (spec §7), com as escolhas feitas na implementação:
   - contrato `vigente`/`aditado`/`suspenso` e ata vigente com fim entre 1º/1 do exercício e 31/3 do seguinte; o
     contrato com natureza só entra se nenhum item do PCA tem a mesma natureza (6 dígitos); a ata não tem natureza e
     entra sempre;
   - empenho: natureza (6 dígitos) com gasto líquido em E−2 e E−1 e sem item no PCA; fora grupo 1, 2 e 6 e elementos que
     não são contratação (diárias, auxílios, obrigações, sentenças, indenizações, DEA etc.);
   - almoxarifado: até 50 materiais com saída em 12 meses e sem item do PCA com a primeira palavra (4+ letras) da
     descrição (o almoxarifado não tem CATMAT, então o "mesmo grupo" da spec vira semelhança de nome);
   - patrimônio: bens ativos, em manutenção ou cedidos com a vida útil esgotada até 31/12, por categoria;
   - PCA anterior: PDM/serviço que estava no PCA de E−1 e não está no atual;
   - catálogo: grupos do CATMAT e seções do CATSER sem nenhum item (pode ser descartado de uma vez).
3. A IA (Gemini, mesmo padrão da conciliação) só explica e sugere um termo de busca; não sugere código do catálogo
   (evita código inventado). A pessoa busca o item no catálogo com o termo já digitado.
4. Decidida não volta: a chave é única por plano. Pendente que deixou de valer (item entrou) sai na rodada seguinte.

## Tarefas

1. Migração: tabela, gatilho, `pca_gerar_sugestoes`, `pca_natureza6`, `pca_natureza_fora_do_pca`, RLS do mapa.
   Baseline (schema, mapa, policies, overlay de privilégios) e testes em `testar-rls.sql`.
2. Edge Function `pca-ia-sugestoes` + `config.toml`.
3. Tipos regenerados (`gerar-tipos.sh`).
4. Hooks em `usePca.ts`; `PcaSugestoesTab`; `PcaItemDialog` aceita a sugestão já preenchida; `CatalogoBusca` com termo
   inicial.
5. Docs: `BANCO_DE_DADOS.md`, `NOVO_BANCO.md`, `supabase/baseline/README.md`, `EDGE_FUNCTIONS.md`, `ROADMAP.md`.
6. Verificação: `validar-migracoes.sh`, `validar-baseline.sh` com `PG_REPLAY`, `gate.sh`, prints.
