# Plano — PCA, entrega 2: relatório em PDF e planilhas (inclusive a do PNCP)

- **Data:** 2026-12-04
- **Spec:** `docs/superpowers/specs/2026-10-23-compras-gerador-pca-design.md` §6 (aprovada em 23/10; "sim" para as
  entregas 2 a 4 em 04/12/2026).
- **Migração:** não.

## Premissas (registradas porque o dono segue sem resposta a cada passo)

1. **O PNCP não recebe PCA por planilha.** O Manual de Integração do PNCP (v2.6) só tem a carga pela API
   (9.1 "Inserir Plano de Contratação", 9.8 "Inserir Itens"); não há modelo de planilha. A "planilha do PNCP" é então
   uma aba com uma coluna por campo do item na API, com o nome exato, para quem publica copiar sem redigitar.
2. Códigos de domínio conferidos em `GET https://pncp.gov.br/api/pncp/v1/categoriaItemPcas` e `/v1/catalogos`
   (04/12/2026): categoria 1 Material, 2 Serviço (3 Obra, 4 Serviços de Engenharia, 5 Soluções de TIC, 6 Locação de
   Imóveis, 7 Alienação/Concessão/Permissão, 8 Obras e Serviços de Engenharia); catálogo 1 = Compras.gov.br.
3. Categoria pelo tipo do item (o PCA só tem material e serviço); a aba "Leia-me PNCP" diz como trocar para obra,
   engenharia ou TIC. Classificação superior: classe do CATMAT ou grupo do CATSER (sem grupo, a classe, a divisão ou a
   seção). Data desejada: dia 1º do mês. Valor do orçamento do exercício = valor total. Contratação futura = processo
   SEI do DFD.
4. Uma planilha completa (abas Itens, Por setor, Por fonte, Por mês, Por grupo, PNCP, Leia-me PNCP) em vez de cinco
   arquivos; e um botão só para a do PNCP.

## Tarefas

1. `src/lib/pca/relatorios.ts` (puro): `montarItensRelatorio`, `agruparItensPca`, `totalItensPca`, `linhasPncp`,
   `pendenciasPncp`, `montarPlanilhaPca`, `montarPlanilhaPncp`. Testes em `relatorios.test.ts`.
2. Modelo `compras-pca` em `src/lib/documentos/modelos/compras/pca.ts`, registro, fixture e teste
   (`__testes__/compras-pca.test.ts`), amostra em `amostras.test.ts`.
3. `exportarAbasParaExcel` em `src/export/exportExcel.ts`.
4. Hook `useCatalogoDoPlano` (`usePca.ts`): PDM com classe e grupo, serviço com a hierarquia, itens de material.
5. Aba Documentos (`PcaDocumentosTab.tsx`) em `PcaPlanoPage`.
6. Docs: `PADRAO_DOCUMENTOS.md`, `ROADMAP.md`.
7. Verificação: `bash scripts/gate.sh`; prints da aba em desktop, celular e escuro; PDF e planilha de amostra.
