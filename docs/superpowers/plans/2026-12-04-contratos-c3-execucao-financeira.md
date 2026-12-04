# Contratos, entrega C3 (execução financeira): plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Situação:** aprovado pelo dono em 04/12/2026 ("Sim, pode fazer como está") e construído na mesma data (PR rascunho).

## Em poucas palavras (para o Fabiano)

1. **Aba Notas fiscais na ficha do contrato.** Cada nota do contratado entra como *recebida*; depois *atestada* (com o
   nº do atesto do fiscal no SEI), *liquidada* (com a data da liquidação no FIPLAN) e *paga* (com a OB/NOB). É o mesmo
   fluxo das faturas das passagens, agora para qualquer contrato. Nota que fica mais de **10 dias** sem atesto ganha
   um selo vermelho e aparece no painel de Contratos.
2. **Aba Empenhos.** Você liga ao contrato os empenhos que vieram do FIPLAN (FIP 614), escolhendo numa lista dos
   empenhos de serviço ou obra do mesmo credor ou do mesmo processo (diárias e outros credores servidores ficam de fora). A aba mostra, por exercício, quanto foi empenhado, liquidado e
   pago. Ao marcar a nota como paga, o sistema oferece as NOBs desses empenhos para escolher (sem digitar).
3. **Aba Medições** (só para serviço por medição e obra): período, valor medido e valor aprovado. A medição aprovada
   vira nota fiscal com um clique.
4. **Saldo do contrato** no alto da ficha: valor atual − executado (notas liquidadas e pagas, e medições aprovadas
   que ainda não viraram nota liquidada), empenhado − pago, e o
   saldo por item quando o contrato tem itens (a nota diz quantas unidades de cada item ela cobra).
5. **O contrato das passagens não muda.** As faturas da agência continuam em Passagens aéreas e entram no executado
   do contrato. Os empenhos que você já ligou lá aparecem na aba Empenhos para quem tem permissão das passagens.
6. **Quem faz:** permissão nova **"Financeiro dos contratos"** (`contratos.financeiro`), dada automaticamente a quem
   já tem "Faturas e empenhos das passagens". Ela registra notas, atesto, liquidação, pagamento e liga empenhos.
   O fiscal assina o atesto no SEI; nesta entrega quem registra o nº no sistema é a DiCOF ou o NuAC. O próprio fiscal
   lançando o atesto fica para a C4 (fiscalização), junto do livro de ocorrências.

## Decisões para o dono

1. **(Obrigatória: regra de acesso.)** Notas, medições e empenhos ligados: **ler** com o módulo Contratos (ou Compras)
   e `contratos.visualizar`, `criar`, `editar` ou `financeiro`; **gravar** só com `contratos.financeiro`; medição
   também com `contratos.editar`. Apagar só nota *recebida* ou medição *rascunho*.
2. **(Muda regra existente.)** O "valor executado" do contrato deixa de contar só medições: passa a ser a soma das notas
   liquidadas e pagas, das faturas liquidadas e pagas das passagens e das medições aprovadas que ainda não têm nota
   liquidada (para não sumir o que já foi medido). Contrato sem nenhuma dessas origens mantém o executado digitado.
3. A ligação de empenhos das passagens (`passagem_contrato_empenhos`) continua do Gabinete; a ligação geral
   (`contrato_empenhos`) é nova, e as leituras de Contratos somam as duas. (Mudou na construção: copiar e apagar a
   tabela das passagens mexeria nas telas do Gabinete sem ganho.)
4. Prazo do selo "sem atesto": 10 dias corridos depois de recebida (fixo nesta entrega).

## Goal

A DiCOF e o NuAC acompanham o dinheiro de cada contrato: quais notas chegaram e em que pé estão, quais empenhos do
FIPLAN pagam o contrato, quanto já foi executado e quanto falta, por contrato e por item.

**Architecture:** uma migração (`20261129090000_contratos_c3_financeiro.sql`) cria `contrato_notas_fiscais`,
`contrato_nota_itens` e `contrato_empenhos` (RLS pela matriz), mantém `passagem_contrato_empenhos` (as leituras somam as duas ligações), ajusta `medicoes_contrato` (RLS por permissão,
número automático, ligação com a nota), troca `atualizar_saldo_contrato` por um recálculo a partir das notas, recalcula
`itens_contrato.quantidade_entregue` pelas notas e cria as leituras estreitas do Financeiro
(`contrato_empenhos_resumo`, `contrato_empenhos_candidatos`, `contrato_nobs`). Front: abas Notas fiscais, Empenhos e
Medições, cartão de saldo na ficha, selo no painel, planilha das notas.

**Tech Stack:** Postgres/Supabase (RLS gerada do `mapa.csv`, gatilhos), React 18 + shadcn/ui + react-hook-form/zod,
React Query, vitest, motor de documentos.

**Spec:** [`docs/superpowers/specs/2026-10-27-contratos-gestao-completa-design.md`](../specs/2026-10-27-contratos-gestao-completa-design.md) §4, C3.

## Global Constraints

- Português em nomes, comentários e rótulos; páginas `*Page.tsx`; hooks `use<Dominio>`; imports `@/`.
- RLS de toda tabela nova na mesma migração; policies geradas por `node scripts/db/gerar-rls.mjs` a partir de
  `supabase/baseline/rls/mapa.csv`. Função nova com `SET search_path = public`, `REVOKE ... FROM PUBLIC, anon`.
- `fin_empenhos` e `fin_empenho_documentos_fiplan` continuam fechados ao módulo Financeiro: Contratos lê só por
  funções `SECURITY DEFINER` estreitas (nº, exercício, natureza, credor, totais; NOB: nº, data, valor).
- O ato é do SEI e o dinheiro é do FIPLAN: nada de redigir atesto nem lançar liquidação/pagamento.
- A migração não apaga dado: `passagem_contrato_empenhos` fica como está; o executado recalculado sai em
  `RAISE NOTICE` (quantos contratos mudaram).
- Não editar `src/integrations/supabase/client.ts`; `types.ts` sai de `bash scripts/db/gerar-tipos.sh`.
- `bash scripts/gate.sh` verde; docs da matriz + `docs/planejamento/ROADMAP.md` na mesma PR.

## Review Focus

1. Só `contratos.financeiro` grava nota e liga empenho; `visualizar`, `criar` e `editar` recebem recusa do banco.
2. A nota anda um passo por vez (recebida → atestada → liquidada → paga; cancela antes de paga) e paga fica travada.
3. Executado, saldo do contrato e quantidade entregue por item batem depois de incluir, avançar, cancelar e apagar notas.
4. As passagens continuam funcionando: ligação de empenhos, saldo, faturas (nenhuma tela das passagens muda).
5. Quem não é do Financeiro não lê `fin_empenhos` por nenhuma das funções novas fora do contrato pedido.

## Tarefas

- [ ] **T1. Migração** `supabase/migrations/20261129090000_contratos_c3_financeiro.sql` (agente `dev-banco-supabase`).
  Tabelas, gatilhos de fluxo e de trava, recálculo do executado e dos itens, cópia da ligação das passagens,
  funções de leitura, permissão nova e concessão, RLS gerada do `mapa.csv`. Verificação:
  `scripts/db/validar-baseline.sh` com `PG_REPLAY` + testes SQL dos cenários do Review Focus.
- [ ] **T2. Tipos e regras puras** `src/types/contratos.ts`, `src/lib/contratos/financeiro.ts` (+ teste vitest):
  próximo passo da nota, selo "sem atesto", saldo por item, totais por exercício.
- [ ] **T3. Hook** `src/hooks/useContratosFinanceiro.ts` (React Query): notas, itens da nota, salvar, avançar,
  cancelar, apagar; empenhos ligados, candidatos, ligar/desligar, NOBs; medições.
- [ ] **T4. Componentes** `src/components/contratos/NotasFiscaisContratoTab.tsx`, `EmpenhosContratoTab.tsx`,
  `MedicoesContratoTab.tsx`, `SaldoContratoCard.tsx`; abas na `ContratoFichaPage.tsx`; selo no painel de Contratos.
- [x] **T5. Passagens** sem mudança: a ligação do Gabinete ficou na tabela dela (ver decisão 3).
- [ ] **T6. Docs** `docs/BANCO_DE_DADOS.md`, `docs/RBAC_PERMISSOES.md`, `docs/MODULOS.md`, ROADMAP, estado do sistema.
- [ ] **T7. Revisão e verificação**: `revisor-codigo-idjuv`, `revisor-seguranca-idjuv`, `bash scripts/gate.sh`,
  prints (claro, escuro, celular) e guia passo a passo em `/mnt/project-files/40-49-compras-e-contratos/43-contratos/c3/`.
