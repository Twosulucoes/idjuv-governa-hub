# Controle de Acesso (RBAC) e Permissões

## Modelo

O sistema usa **RBAC baseado em permissões dinâmicas vindas do banco** — papéis
(perfis) não são hardcoded no código; são derivados das tabelas do Postgres.

- Formato da permissão: **`{dominio}.{recurso}.{acao}`** ou `{dominio}.{capacidade}`.
  - Exemplos: `rh.servidores.criar`, `governanca.portarias.visualizar`,
    `workflow.tramitar`, `orcamento.aprovar`, `admin.usuarios`.
- Ações comuns: `visualizar`, `criar`, `editar`, `excluir`, `tramitar`, `aprovar`,
  `gerenciar`, `configurar`. Capacidades de workflow: `despachar`, `arquivar`.
- **Super admin** (`isSuperAdmin`) faz *bypass* de todas as permissões.

### Módulo ≠ permissão

São dois eixos distintos, e a distinção é o coração do modelo:

- **Módulo** (`user_modules.module`) responde **ONDE** o usuário atua — se o
  módulo RH aparece para ele. Fica em `AuthUser.modules`.
- **Permissão granular** (`modulo.recurso.acao`) responde **O QUE** ele pode
  fazer lá dentro. Fica em `AuthUser.permissions`.

Ter o módulo `rh` **não** concede `rh.*`. Cada ação — em especial `excluir` —
exige o código granular correspondente, concedido por uma das três fontes
abaixo. (Até a migração `20260916120000_permissoes_granulares.sql` era o
contrário: o módulo concedia tudo dentro dele por herança de prefixo.)

## Tabelas envolvidas

`profiles`, `user_roles`, `user_modules`, `user_org_units`,
`module_access_scopes`, `module_permissions_catalog`, `module_settings`,
`role_permissions`, `user_permissions`.
Ver [BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md).

### As três fontes de permissão

O conjunto efetivo do usuário é a **união** de:

| Fonte | Tabela | Para quê |
|---|---|---|
| Papel | `role_permissions` (via `user_roles`) | Padrão por papel: `admin` tudo, `manager` tudo menos `excluir`, `user` só `visualizar`. **Recortado pelos módulos do usuário** — o papel define o quê, o módulo define onde. |
| Módulo | `user_modules.permissions[]` | Ajuste fino dentro de um módulo. É o que o Painel de Permissões (`/admin/permissoes`) edita. |
| Avulsa | `user_permissions` | Concessão pontual a um usuário, fora do que papel e módulo dão. |

Todo código concedido precisa existir em `module_permissions_catalog` — é o
catálogo que dá rótulo, categoria e `action_type` a cada permissão, e as duas
tabelas acima têm FK para ele.

> ⚠️ Hoje só a fonte **Módulo** tem UI. `role_permissions` vem semeada pela
> migração e `user_permissions` é concedida via SQL — uma tela para ambas é
> trabalho em aberto.

### Identidade no banco só de migrações

Num banco montado só por `supabase/migrations/` (sem o baseline), `profiles`, `user_roles` e
`user_modules` tinham as policies `acesso_total_*` (`auth.uid() IS NOT NULL`), que somadas por OR
anulavam as de administrador: qualquer logado se dava o papel `admin`, ganhava módulos, trocava o
próprio `servidor_id`/`is_active` e lia todos os perfis. A migração
`supabase/migrations/20261010080000_s0_identidade_policies.sql` deixa as três tabelas como no baseline
(`supabase/baseline/overlay/12_protecao_profiles.sql` e classe `proprio_user` do mapa de RLS):

- `profiles`: cada um lê e edita a própria linha (só `full_name`, `avatar_url`,
  `requires_password_change`); identidade, vínculo e bloqueio só o papel admin muda (trigger
  `profiles_proteger_colunas`); INSERT e DELETE só admin; admin lê todos.
- `user_roles` e `user_modules`: usuário ativo lê as próprias linhas; só o papel admin escreve.

Consequência no front para quem não tem o **papel** admin: nomes de outros usuários vindos de
`profiles` (autor de importação, aprovador, responsável no organograma, nomes na auditoria) chegam
vazios, e telas de gestão de usuários/permissões abertas por permissão `admin.*` concedida via módulo
não listam nem gravam papéis e módulos de terceiros.

A migração `supabase/migrations/20261010170000_onda0_permissoes_urgente.sql` (Onda 0 da revisão de
permissões de 10/10/2026) fecha o restante do mesmo tipo de furo nesse banco:

- `module_permissions_catalog` e `module_settings`: usuário ativo lê; só o papel admin escreve. Antes
  qualquer logado renomeava um código do catálogo e, pelo `ON UPDATE CASCADE` de `role_permissions`,
  dava ao próprio papel a permissão que quisesse. `module_access_scopes` só admin; `user_org_units`
  como `user_roles`.
- `fn_gerar_numero_financeiro` aceita só a lista fechada de tipos (havia injeção de SQL executável sem
  login).
- `usuario_eh_super_admin`, `is_active_user()`, `has_role`, `has_module`, `can_access_module(app_module)`,
  `usuario_tem_permissao` e `usuario_tem_permissao_financeira` deixam de responder "sim" a qualquer
  logado e seguem papel/módulo/`has_permission_code`. `is_admin_user` e `has_permission_code` ainda
  **não** exigem perfil ativo nesse banco (o baseline exige).
- `gestores_escolares`, `escolas_jer` (escrita), `cadastro_arbitros` e `cadastro_arbitros_modalidades`:
  gestão só com o módulo dono; o público só insere (gestores com status `aguardando`, pelas RPCs
  `registrar_gestor_publico` e `consultar_gestor_por_cpf`). `gestores_escolares_historico` vira trilha:
  o módulo lê, ninguém escreve por API.
- `anon` executa só as RPCs dos formulários públicos (`registrar_denuncia_publica`, `obter_dado_oficial`,
  `arbitro_cpf_cadastrado`, `obter_protocolo_arbitro`, `consultar_gestor_por_cpf`,
  `registrar_gestor_publico`, `gerar_codigo_pre_cadastro`); `authenticated` mantém o que tinha. Função
  nova criada pelo `postgres` nasce sem EXECUTE para `anon`.

A migração `supabase/migrations/20261010200000_onda1_remover_acesso_total.sql` (Onda 1) fecha as
demais: em 166 tabelas troca as `acesso_total_*` (`TO authenticated USING (true)`) pelo bloco gerado <!-- numero-datado -->
do baseline (`35_policies_geradas.sql`, a partir do `mapa.csv`). Sem o módulo dono, o usuário não lê
nem grava; trilhas (`*_audit_log`, históricos) ficam só leitura; catálogos são lidos por qualquer
usuário ativo e escritos só pelo módulo. Tabelas usadas por telas de mais de um módulo têm vários
donos no mapa (ex.: `documentos` = workflow|rh|gabinete|governanca|admin). Ficam de fora
`frequencia_pacotes`, `frequencia_arquivos` e `documentos_requerimento_servidor`, fechadas pela migração de storage do RH
(PR da Onda B do RH). Leitura de `anon` não muda. Num banco do baseline é no-op.

Efeitos conhecidos: contadores de painel que somam tabelas de outro módulo mostram zero para quem não
tem aquele módulo (ex.: processos no painel `/admin`); `cms_*` e `contatos_eventos_esportivos` só
aparecem para quem tem `comunicacao`; o histórico de `/admin/paginas` é só do papel admin.

Onda 2 (anexos e Edge Functions): o bucket `arbitros-docs` ficou privado (só o módulo `arbitros` lê, por URL
assinada; o formulário público só envia), `database-schema` exige o papel admin, um admin não redefine a senha
nem exclui outro admin, e o assistente de IA (`compras`) e o convite de reunião têm limites de uso. Detalhes em
[`EDGE_FUNCTIONS.md`](./EDGE_FUNCTIONS.md).

## Fluxo em tempo de execução

1. Login via Supabase Auth → `onAuthStateChange` no `AuthContext`.
   O primeiro evento desliga o timeout de segurança de 5 s; ele só libera o carregamento se nenhum evento
   chegar (antes disparava em toda carga e podia liberar a tela antes das permissões; teste do RH de 06/11/2026).
2. `AuthContext` lê `user_roles`, `user_modules`, `user_permissions`,
   `role_permissions` e o catálogo, e faz a união das três fontes.
   (O RPC **`listar_permissoes_usuario`** e a função
   **`get_user_permission_codes`** resolvem a mesma união no banco, para uso
   em RLS e em consultas fora do front; desde o P12, pela API, só para o
   próprio usuário ou o admin.)
3. `AuthUser.permissions` recebe os códigos granulares e `AuthUser.modules` os
   módulos (cache em memória, TTL ~60s).
4. UI consulta `hasPermission(codigo)`, `hasAnyPermission([...])`,
   `hasAllPermissions([...])`, `hasModule(modulo)`, `isSuperAdmin` para
   mostrar/ocultar e proteger.

### Como `hasPermission` resolve um código

1. Super admin → `true`.
2. Código presente em `AuthUser.permissions` → `true`.
3. Código **sem ponto** (`rh`, `admin`) é um módulo → checa `AuthUser.modules`.
4. Prefixo granular concedido (ter `rh.servidores` concede
   `rh.servidores.editar`). O módulo **não** entra aqui — era exatamente essa
   herança que fazia `rh` conceder `rh.servidores.excluir`.

Funções de banco que apoiam o RLS e a checagem: `get_user_permission_codes`,
`has_permission_code`, `has_permission`, `has_role`,
`usuario_tem_permissao`, `usuario_eh_super_admin`, `user_has_unit_access`, `can_approve`
(`usuario_tem_acesso_modulo` e `usuario_tem_acesso_rota` foram removidas no P02, migração
`20261014120000_convergencia_baseline.sql`).

## Escopo de acesso (`AccessScope`)

Definido em `src/types/auth.ts` (`module_access_scopes` no banco):

| Escopo | Significado |
|---|---|
| `all` | Tudo |
| `org_unit` | Apenas o setor do usuário |
| `local_unit` | Apenas a unidade local |
| `own` | Apenas os próprios registros |
| `readonly` | Somente leitura |

## Onde isso aparece no código

- **`src/types/auth.ts`** — tipos (`PermissionCode`, `AuthUser`, `AccessScope`) e
  **`MODULE_PERMISSIONS`** (catálogo de permissões agrupadas por módulo). O antigo mapa
  `ROUTE_PERMISSIONS` saiu no P08: a permissão de cada rota fica só no `ProtectedRoute` do `App.tsx`.
- **`src/config/menu.config.ts`** — cada item de menu declara a `permission`
  necessária (tipo `PermissaoInstitucional`); o menu é filtrado por permissão.
- **`src/contexts/AuthContext.tsx`** — busca, cache e API de checagem.
- **`src/components/auth/ProtectedRoute.tsx`** — guarda de rota.
- **`src/shared/config/protected-users.config.ts`** — usuários protegidos.
- Hooks: `usePermissions`, `useModulosUsuario` (os antigos `useRBAC` e `usePermissoesUsuario`, sem uso, saíram no P10).

### Avisos e datas importantes

`avisos.gerenciar` (catálogo do módulo `comunicacao`, concedida em `user_modules.permissions` ou
`user_permissions`; admin passa por cima) libera publicar avisos e cadastrar datas. A mesma permissão
é exigida pela RLS de `avisos` e `datas_importantes` e mostra a aba Gerenciar em `/avisos`. Ler avisos
não exige permissão: a RLS filtra pelo público-alvo (`can_access_module` dos módulos do aviso).

### Frequência: validação e autoatendimento

- `/rh/frequencia/validacao` (`ValidacaoFrequenciaPage`) abre para quem tem `rh.aprovar` **ou**
  `rh.frequencia.lancar` (rota, `ROUTE_PERMISSIONS` e item de menu com `permissions`). Dentro da
  página, a etapa da chefia (aprovar abono, validar fechamento) aparece só com `rh.aprovar`; as
  etapas do RH (aprovar como RH, consolidar, reabrir) só com `rh.frequencia.lancar`; fechar a
  competência só com `rh.frequencia.configurar` (mesma permissão de `/rh/frequencia/configuracao`).
  Ninguém decide sobre a própria solicitação nem sobre o próprio fechamento (comparação com o
  servidor vinculado ao usuário, `useMeuServidor`). Não há permissão fina
  `rh.frequencia.validar/consolidar` no catálogo.
- **No banco**, a separação por etapa e a trava de autoaprovação vêm da B2 (mesclada na PR #69; ver
  [a subseção da B2](#férias-licenças-viagens-e-frequência-rls-por-permissão-onda-b--b2)). Ficam de fora:
  chefia **sem** o módulo `rh` (vê a tela, o banco recusa), `permite_reabertura` e restringir
  `rh.aprovar` à própria equipe.
- `/rh/minha-frequencia` (`MinhaFrequenciaPage`) só exige login, como `/rh/meus-dados`. As queries
  usam o servidor do perfil (`user.servidorId` do `AuthContext`, vindo de `profiles.servidor_id`), a
  mesma chave da RLS (`meu_servidor_id()`). Antes usavam `servidores.user_id`, coluna que nada preenche.
  A leitura da própria linha em `servidores`, `vinculos_servidor` e `lotacoes` vem da B2.

### Folha: RLS por permissão (Onda B / B1)

Migração `supabase/migrations/20261010070000_onda_b_folha_rls_permissao.sql` (spec
`docs/superpowers/specs/2026-10-10-onda-b-folha-seguranca-design.md`; mesclada na PR #63). A folha pertence ao módulo `rh`: **ler** exige o módulo; **escrever** exige o módulo **e** a
permissão granular que o front já usava como gate, conferida no banco por `can_access_module` +
`has_permission_code` (o papel admin passa pelos dois; o perfil precisa estar ativo; uma permissão avulsa em
`user_permissions` sem o módulo `rh` não escreve). As policies `acesso_total_*` dessas dez tabelas são
removidas na mesma transação, e a migração também tira de `anon` todo privilégio nas dez tabelas e de
`authenticated` o TRUNCATE/TRIGGER/REFERENCES (no banco só de migrações a API tinha tudo).

| Tabela | Leitura (SELECT) | Escrita (INSERT/UPDATE/DELETE) |
|---|---|---|
| `folhas_pagamento` | módulo `rh` **ou** o servidor que tem ficha nela (contracheque: `/rh/meu-contracheque` lê `folhas_pagamento!inner`) | módulo `rh` + `financeiro.folha.processar` |
| `lancamentos_folha`, `consignacoes`, `dependentes_irrf` | módulo `rh`; desde a E3, `lancamentos_folha` e `consignacoes` como `fichas_financeiras` (sem a posse) | módulo `rh` + `financeiro.folha.processar` |
| `fichas_financeiras` | módulo `rh` **ou** o próprio servidor (`servidor_id = meu_servidor_id()`); desde a E3, módulo `rh` **e** `rh.contracheques.visualizar` ou `financeiro.folha.processar` (seção "Contracheques, remessas e eventos do eSocial: RLS") | módulo `rh` + `financeiro.folha.processar` |
| `itens_ficha_financeira` | módulo `rh` **ou** itens da própria ficha; desde a E3, como `fichas_financeiras` | módulo `rh` + `financeiro.folha.processar` |
| `parametros_folha`, `rubricas`, `tabela_inss`, `tabela_irrf` | módulo `rh` | módulo `rh` + `financeiro.folha.configurar` |

- **RPC `processar_folha_pagamento`**: exige `financeiro.folha.processar` no início do corpo (erro `42501`,
  que o handler de erros da função não engole) e volta a ser executável por `authenticated` — no baseline
  estava sem EXECUTE e o botão Processar falhava; `anon` não executa. Fechar/reabrir folha não mudou:
  `usuario_pode_fechar_folha` exige `rh.admin`, código que não existe no catálogo, logo só o papel admin
  fecha e reabre (decisão de negócio pendente).
- **Folha fechada** barra também o INSERT em `fichas_financeiras` e `itens_ficha_financeira`, o DELETE da
  própria folha (trigger `trg_folhas_proteger_exclusao`; antes, quem tinha `processar` apagava a folha fechada
  com fichas e itens em cascata) e a saída de ficha/item de uma folha fechada para outra (os triggers de
  UPDATE passam a olhar a origem, não só o destino). Admin passa; erro `42501` em todos.
- **Catálogo**: `financeiro.folha.visualizar|processar|configurar` passam a `module_code = 'rh'` em
  `module_permissions_catalog` (e de `MODULE_PERMISSIONS.financeiro` para `.rh` em `src/types/auth.ts`)
  **sem mudar de código** — gates do front, `role_permissions` e `user_permissions` continuam iguais. Como a
  permissão de papel só vale para quem tem o módulo dela, `manager` com o módulo `rh` passa a ter
  `processar` e `configurar` por papel; quem só tem o módulo `financeiro` deixa de recebê-las por papel.
  `user` (só `visualizar`) perde escrita na folha.
- **Rotas** (`ProtectedRoute` e `ROUTE_PERMISSIONS`): `/folha`, `/folha/fichas`, `/folha/gestao` e
  `/folha/:id` exigem o módulo `rh` e `financeiro.folha.visualizar`; `/folha/rubricas` e
  `/folha/configuracao`, o módulo `rh` e `financeiro.folha.configurar`. `ProtectedRoute` e `AuthContext`
  não mudaram.
- **Auditoria** (`fn_audit_trigger('rh')`) em `folhas_pagamento`, `itens_ficha_financeira` e `consignacoes`.
  `fichas_financeiras` (dados bancários, PIS) e `dependentes_irrf` (CPF) ficam **sem** o trigger genérico,
  que copia a linha inteira para `audit_logs`. Sem CPF nem dado bancário na trilha, mas `consignacoes` e
  `itens_ficha_financeira` ainda são dado financeiro de pessoa identificável (`servidor_id`, valores); só o
  papel admin lê `audit_logs`, e a auditoria com mascaramento é pendência.
- Quem perde acesso: usuário com o módulo `rh` que escrevia na folha **sem** a permissão, direto na API; e
  quem tinha a permissão avulsa sem o módulo `rh`. No banco só de migrações, quem não tem o módulo `rh` deixa
  de ler `folhas_pagamento` inteira (lia tudo pelas `acesso_total_*`); o servidor continua lendo a folha das
  suas fichas.

Conferência pós-merge, pelo administrador, no banco real:

```sql
SELECT count(*) FROM pg_policies
 WHERE policyname ILIKE 'acesso_total%'
   AND tablename IN ('folhas_pagamento','fichas_financeiras','itens_ficha_financeira','consignacoes',
                     'dependentes_irrf','lancamentos_folha','parametros_folha','rubricas','tabela_inss','tabela_irrf');
-- esperado: 0
SELECT has_function_privilege('authenticated', 'public.processar_folha_pagamento(uuid)', 'EXECUTE'),  -- true
       has_function_privilege('anon',          'public.processar_folha_pagamento(uuid)', 'EXECUTE');  -- false
SELECT permission_code, module_code FROM module_permissions_catalog
 WHERE permission_code LIKE 'financeiro.folha.%';  -- module_code = rh nas três linhas
```

Fora desta entrega, com spec própria: férias, licenças, viagens e frequência por permissão,
leitura da própria linha em `servidores` e autoatendimento (B2, subseção abaixo); storage
`frequencias`/`documentos-requerimento`/`documentos` e a Edge Function `download-frequencia` (B3, subseção
abaixo).
Também pendentes: RPC de recálculo atômico da ficha e preservação dos itens manuais no reprocessamento
(dependem da PR #56), quem fecha a folha e auditoria mascarada das tabelas com dado pessoal. O motor de folha
no cliente (`useMotorFolha.ts`, sem uso por página) saiu no P10.

### Férias, licenças, viagens e frequência: RLS por permissão (Onda B / B2)

Migração `supabase/migrations/20261010090000_onda_b_rh_permissoes.sql` (spec
`docs/superpowers/specs/2026-10-10-onda-b-rh-permissoes-design.md`; mesclada na PR #69 em 2026-10-10), mais
a correção de contornos `supabase/migrations/20261010100000_onda_b_rh_contornos.sql` (mesclada na PR #71;
achados da segunda revisão de segurança). Depende da S0
(`supabase/migrations/20261010080000_s0_identidade_policies.sql`, PR #67) e da B1 (PR #63). Sem a S0, no
banco só de migrações, qualquer logado trocaria o próprio `profiles.servidor_id` e a leitura da "própria
linha" exporia qualquer servidor. O que muda com a migração de contornos está marcado como "(contornos)".

Regra geral: nas 12 tabelas de férias, licenças, viagens, ponto e frequência, **gravar** exige o módulo <!-- numero-datado -->
`rh` **e** um código do catálogo (nenhum código novo); `tipos_abono` também, desde os contornos.
`servidores`, `vinculos_servidor`, `lotacoes` e `cargos` seguem gravados pelo módulo, com as exceções da
tabela. O papel admin passa em tudo. As `acesso_total_*` (e as `rh_module_*`/`vinculos_*` que sobravam) são
removidas; `anon` perde todo privilégio nessas tabelas e `authenticated` perde TRUNCATE/TRIGGER/REFERENCES. A migração também tira de PUBLIC, `anon` e `authenticated` o EXECUTE de
`fn_atualizar_situacao_servidor` (só os triggers a chamam), como o overlay 40.

Posse ("próprio") e a trava "nunca a própria":

- **Leitura própria**: `servidor_id = meu_servidor_id()`. Em `banco_horas`, `lancamentos_banco_horas` (pelo
  banco de horas pai) e `solicitacoes_ajuste_ponto` a coluna `servidor_id` aponta para `profiles`, então a
  posse é do **usuário**: `servidor_id = auth.uid()`.
- **Nunca a própria** (sufixo `;sem_autoaprovacao`): quem grava pelo caminho da permissão não grava a linha
  que é sua. A conferência usa `eh_meu_servidor(<servidor>)`: verdadeira se o servidor é o do perfil
  (`meu_servidor_id()`) ou, se o perfil não tem vínculo, se os dígitos do CPF do perfil batem com os do
  servidor, completados com zeros à esquerda até 11 (contornos; CPF vazio nunca casa). Na posse por
  usuário, compara com `auth.uid()`. O papel admin passa.

| Tabela | Leitura | Gravação (INSERT/UPDATE) | Exclusão |
|---|---|---|---|
| `ferias_servidor` | `rh` ou o próprio | `rh` + `rh.ferias.criar\|editar\|gerenciar`, nunca a própria | só o papel admin |
| `licencas_afastamentos` | `rh` ou o próprio | `rh` + `rh.licencas.criar\|editar\|gerenciar`, nunca a própria | `rh` + `rh.licencas.gerenciar`, nunca a própria |
| `viagens_diarias` | `rh` ou `financeiro`, ou o próprio | `rh` ou `financeiro` + `rh.viagens.criar\|editar\|gerenciar` ou `financeiro.diarias.gerenciar`, nunca a própria | só o papel admin |
| `registros_ponto`, `frequencia_mensal` | `rh` ou o próprio | `rh` + `rh.frequencia.lancar\|criar\|editar`, nunca a própria | igual à gravação |
| `banco_horas` | `rh` ou o próprio usuário | `rh` + `rh.frequencia.lancar`, nunca o próprio saldo | igual à gravação |
| `lancamentos_banco_horas` | `rh` ou os do próprio banco de horas (usuário) | `rh` + `rh.frequencia.lancar`, nunca no próprio banco | igual à gravação |
| `solicitacoes_abono` | `rh` ou o próprio | o servidor insere o próprio pedido (status e decisão forçados por `forcar_campos_iniciais`); quem decide: `rh` + `rh.aprovar` ou `rh.frequencia.lancar`, nunca a própria; etapas pelo trigger | `rh` + `rh.frequencia.lancar`, nunca a própria |
| `solicitacoes_ajuste_ponto` | `rh` ou o próprio usuário | o usuário insere o próprio pedido (campos forçados); quem decide: `rh` + `rh.aprovar` ou `rh.frequencia.lancar`, nunca o próprio; etapas pelo trigger (contornos) | `rh` + `rh.frequencia.lancar`, nunca o próprio (contornos; antes, um dos dois códigos) |
| `justificativas_ponto` | `rh` ou as do próprio ponto (posse por `registros_ponto`) | o servidor insere para o próprio ponto; quem decide: `rh` + `rh.aprovar` ou `rh.frequencia.lancar`, nunca sobre o próprio ponto; etapas pelo trigger (contornos) | `rh` + `rh.frequencia.lancar`, nunca sobre o próprio ponto |
| `frequencia_fechamento` | `rh` ou o próprio | `rh` + `rh.aprovar` ou `rh.frequencia.lancar`, nunca a própria; etapas pelo trigger | `rh` + `rh.frequencia.lancar`, nunca a própria |
| `config_fechamento_frequencia` | `rh` | `rh` + `rh.frequencia.configurar` | idem |
| `servidores` | `rh` ou a própria linha (`id = meu_servidor_id()`) | módulo `rh`, nunca a própria ficha (contornos) | `rh` + `rh.servidores.excluir`, nunca a própria (contornos) |
| `vinculos_servidor`, `lotacoes` | `rh` ou os próprios | módulo `rh` | módulo `rh` |
| `cargos` | qualquer usuário ativo (catálogo, sem dado pessoal) | módulo `rh` | módulo `rh` |
| `tipos_abono` (contornos) | qualquer usuário ativo (catálogo) | `rh` + `rh.frequencia.configurar` | idem |

`tipos_abono` entrou na lista porque `exige_aprovacao_rh` decide se a chefia encerra o fluxo do abono:
antes, quem tinha o módulo trocava o tipo, encerrava o fluxo e desfazia. Em `servidores`, sem a trava o RH
sem vínculo trocava o CPF da própria ficha para escapar de `eh_meu_servidor`.

O trigger `validar_etapa_frequencia` (BEFORE INSERT, UPDATE e DELETE) separa as etapas em
`solicitacoes_abono` e `frequencia_fechamento` e, desde a migração de contornos, também em
`justificativas_ponto` e `solicitacoes_ajuste_ponto`. O papel admin, a service role e funções internas
passam; a recusa é erro `42501` com a etapa na mensagem. "Chefia" abaixo é quem tem `rh.aprovar` sem
`rh.frequencia.lancar`.

Abono:

- `created_by` é sempre quem insere (`auth.uid()`, também para quem tem a permissão) e não muda depois
  (contornos).
- A chefia nunca muda `servidor_id`, `tipo_abono_id`, datas, horas, justificativa nem `documento_url`,
  nem com o pedido em `pendente` (contornos: a chefia decide, não edita). `motivo_rejeicao` ela só grava ao
  rejeitar um pendente; `aprovado_chefia_*`, só junto com a decisão sobre um pendente.
- A chefia só decide a partir de `pendente`, para `aprovado_chefia`, `rejeitado` ou `aprovado`. O
  `aprovado` vale só com a aprovação da chefia no mesmo comando e quando o tipo de abono da linha (o de
  antes do comando) dispensa o RH (`tipos_abono.exige_aprovacao_rh = false`), como `chefiaEncerraFluxo` no
  front.
- `aprovado_chefia_*` e o status `aprovado_chefia` exigem `rh.aprovar`, também para o RH.
- `aprovado_rh_*` e qualquer outra mudança de status (rebaixar o aprovado, reabrir o rejeitado, cancelar)
  exigem `rh.frequencia.lancar`.

Fechamento:

- `servidor_id`, `ano` e `mes` não mudam depois de criados (só o papel admin corrige).
- `assinado_servidor`/`assinado_servidor_em` só o dono da linha muda.
- Linha já consolidada (`consolidado_rh`): nada muda sem `rh.frequencia.lancar`.
- Validar (`validado_chefia*`) exige `rh.aprovar`. Desfazer a validação, `consolidado_rh*`, `reaberto*` e
  `justificativa_reabertura` exigem `rh.frequencia.lancar`.

Justificativa e ajuste de ponto (contornos):

- Sem `rh.frequencia.lancar`, o texto do pedido não muda (justificativa: ponto, tipo, descrição, arquivo;
  ajuste: servidor, ponto, data, tipo, campo, horários, motivo, comprovante).
- A chefia só decide com `rh.aprovar`, de `pendente` para `aprovada` ou `rejeitada`; `aprovador_id`,
  `data_aprovacao` e `observacao_aprovador` ela só grava junto com essa decisão. Outras mudanças de status
  exigem `rh.frequencia.lancar`.

Nas quatro tabelas:

- Excluir exige `rh.frequencia.lancar` (na policy e no trigger).
- **Autoria pelo banco**: a etapa que acontece no comando grava o seu par (`<etapa>_por`/`<etapa>_em`, ou
  `aprovador_id`/`data_aprovacao`) com `auth.uid()` e `now()`, mesmo que o cliente não o envie; o valor
  enviado é ignorado. Enquanto a etapa vale (status ou flag ativos), o par não pode ser apagado
  (contornos). No abono, ir para `aprovado` grava o par da chefia quando é ela quem encerra o fluxo, e o do
  RH nos demais casos; a rejeição do abono não tem coluna de autoria.
- No INSERT a comparação é com a linha vazia: o upsert do front não cria linha já consolidada por quem só
  valida.
- **Não bloqueado**: o RH (`rh.frequencia.lancar`) aprovar um pendente que exige chefia, pulando a chefia.
- **Pedido nasce pendente** (contornos): sem `rh.frequencia.lancar`, o INSERT de abono, justificativa ou
  ajuste com status já decidido dá `42501`, e os campos de decisão nascem vazios. A chefia ainda registra um
  pedido pendente em nome de outro servidor; o `created_by` fica sendo ela.
- Status nulo é recusado, e o status legado `aprovado_rh` do abono só o admin grava (contornos).
- Fora da etapa ativa, os pares de autoria ficam vazios; o par de uma etapa que já aconteceu fica como
  estava, sem aceitar valor novo (contornos).

`forcar_campos_iniciais` nos pedidos do RH (abono, ajuste, justificativa) isenta só quem tem o módulo
**e** `rh.aprovar` ou `rh.frequencia.lancar`, e nunca na própria linha (`eh_meu_servidor`; no ajuste, posse
por usuário): quem pede para si sempre grava `status = pendente` e campos de decisão vazios. Formato em
[BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md).

Front:

- `GestaoLicencasPage`: criar com `rh.licencas.criar|gerenciar`, editar com `rh.licencas.editar|gerenciar`,
  excluir com `rh.licencas.gerenciar`; alterar e excluir pedem `.select('id')` e não mostram sucesso
  quando a RLS não alterou nenhuma linha. `GestaoFrequenciaPage`: lançar falta ou ocorrência
  (`LancarFaltaDialog`) com `rh.frequencia.lancar|criar|editar`. Super admin passa.
- Validação da frequência: "Rejeitar" um abono já aprovado pela chefia só aparece para o RH
  (`rh.frequencia.lancar`).
- Autoatendimento: `useMeuServidor` (`src/hooks/useMeusDados.ts`), `useMeusContracheques` e
  `useServidorLogado` (`src/hooks/useContracheque.ts`) buscam pelo `user.servidorId` do perfil (antes,
  por `servidores.user_id`, que nada preenche). Atalhos para Meus Dados, Minha Frequência e Meu
  Contracheque em `/meu-perfil` (a seção RH do menu não aparece para quem não tem o módulo).
- Menu: `/rh/frequencia/configuracao` pede `rh.frequencia.configurar`, como a rota.
- `MODULE_PERMISSIONS.rh` (`src/types/auth.ts`) traz os códigos do catálogo do RH que faltavam.

**Quem perde acesso** (padrão adotado: "só com permissão"; decisão ainda pendente com o usuário):

- o papel `user` (só `visualizar`) e quem tem o módulo `rh` sem o código deixam de gravar licenças e de
  lançar frequência, ponto e banco de horas;
- quem tem o módulo sem o código deixa de gravar férias, viagens, abono, ajuste, justificativa e fechamento;
- ninguém (exceto o papel admin) decide sobre o próprio pedido ou o próprio fechamento;
- **ninguém grava a própria linha** pelo caminho da permissão: RH ou gestor que também é servidor não
  lança o próprio ponto, frequência, férias, licença, viagem ou banco de horas; outro colega lança;
- a chefia (sem `rh.frequencia.lancar`) só decide: não edita os dados de abono, justificativa ou ajuste
  (nem pendentes, desde os contornos) e não mexe em fechamento já consolidado;
- quem tem o módulo `rh` não edita nem exclui a própria ficha em `servidores` (contornos): servidor do RH
  não altera os próprios dados em `ServidorFormPage`, e as mutações de vínculo que atualizam `servidores`
  (ativação, situação, cargo e unidade atuais) falham na própria ficha; outro colega altera;
- só quem tem `rh.frequencia.configurar` grava `tipos_abono` (contornos);
- só o admin muda o número do CPF em `servidores` (trigger `trg_servidores_proteger_cpf`, compara só os
  dígitos; regravar o mesmo CPF com ou sem pontuação continua livre), porque `eh_meu_servidor` casa pelo CPF
  (contornos). Ainda depende de cadastro: perfil sem vínculo **e** sem CPF não tem proteção contra
  autoaprovação; o admin deve vincular quem tem `rh.aprovar` ou `rh.frequencia.lancar`;
- excluir férias e viagens passa a ser só do papel admin; excluir abono, fechamento, justificativa e ajuste
  exige `rh.frequencia.lancar`; excluir servidor exige `rh.servidores.excluir`.

Leitura não diminui: o servidor passa a ler a própria linha em `servidores`, `vinculos_servidor` e
`lotacoes`, e qualquer usuário ativo lê `cargos`.

Fora da B2: chefia sem o módulo `rh` validando a equipe; pedido de férias ou de viagem pelo servidor;
subunidades na chefia; storage e `download-frequencia` (B3, subseção abaixo); `pensoes_alimenticias`,
`historico_funcional`, `portarias_servidor`, `designacoes`, `provimentos` e `cessoes` (seguem por módulo);
máscara de CID em licenças. **Assinatura do servidor no fechamento**: o trigger já restringe
`assinado_servidor*` ao dono, mas o servidor ainda não assina pela API, porque não há policy de UPDATE para
o dono da linha (e a assinatura não tem tela).

Pendente, anterior à B2: quem tem o módulo `rh` muda `servidores.situacao` de outro servidor, e isso
bloqueia o perfil vinculado (sincronização por situação do servidor).

#### Dimensionamento de quem perde acesso

Para saber quem perde acesso, o administrador pode rodar no banco de produção, numa conexão de
administrador do banco (`postgres`, que não é barrado pela RLS de `audit_logs`). Só leitura. As consultas
olham os 90 dias anteriores; não cobrem `tipos_abono` nem a trava da própria ficha em `servidores`
(contornos).

A primeira consulta usa `audit_logs`. Das 16 tabelas, 8 têm o trigger de auditoria <!-- numero-datado -->
(`fn_audit_trigger('rh')`, migração `20260214235823`); a consulta olha 7: `ferias_servidor`,
`licencas_afastamentos`, `viagens_diarias`, `registros_ponto`, `frequencia_mensal`, `banco_horas` e
`servidores` (`lotacoes` fica de fora porque a regra de gravação dela não muda). Em `servidores` só a
exclusão muda. Linhas com `user_id` nulo (service role) ficam de fora. A coluna `linha_propria` marca quem
gravou a própria linha (pelo `profiles.servidor_id`; em `banco_horas`, pelo id do usuário); o caso sem
vínculo, conferido por CPF em `eh_meu_servidor`, não entra.

```sql
-- Escritas dos últimos 90 dias por tabela, usuário e ação, e se o usuário continua gravando depois da B2.
WITH regra(tabela, modulos, codigos, excluir) AS (
  VALUES
    ('ferias_servidor',       '{rh}'::text[],    '{rh.ferias.criar,rh.ferias.editar,rh.ferias.gerenciar}'::text[], 'admin'),
    ('licencas_afastamentos', '{rh}',            '{rh.licencas.criar,rh.licencas.editar,rh.licencas.gerenciar}', 'rh.licencas.gerenciar'),
    ('viagens_diarias',       '{rh,financeiro}', '{rh.viagens.criar,rh.viagens.editar,rh.viagens.gerenciar,financeiro.diarias.gerenciar}', 'admin'),
    ('registros_ponto',       '{rh}',            '{rh.frequencia.lancar,rh.frequencia.criar,rh.frequencia.editar}', NULL),
    ('frequencia_mensal',     '{rh}',            '{rh.frequencia.lancar,rh.frequencia.criar,rh.frequencia.editar}', NULL),
    ('banco_horas',           '{rh}',            '{rh.frequencia.lancar}', NULL),
    ('servidores',            '{rh}',            NULL,                     'rh.servidores.excluir')
),
escritas AS (
  SELECT a.entity_type::text AS tabela, a.user_id, a.action::text AS acao,
         CASE a.entity_type::text
           WHEN 'servidores'  THEN false                                    -- sem trava de linha própria
           WHEN 'banco_horas' THEN coalesce(coalesce(a.after_data, a.before_data) ->> 'servidor_id'
                                            = a.user_id::text, false)       -- posse por usuário
           ELSE coalesce(coalesce(a.after_data, a.before_data) ->> 'servidor_id' = pa.servidor_id::text, false)
         END AS linha_propria,
         count(*) AS qtd
    FROM public.audit_logs a
    JOIN regra r ON r.tabela = a.entity_type::text
    LEFT JOIN public.profiles pa ON pa.id = a.user_id
   WHERE a."timestamp" >= now() - interval '90 days'
     AND a.action IN ('create', 'update', 'delete')
     AND a.user_id IS NOT NULL
     AND (r.codigos IS NOT NULL OR a.action = 'delete')   -- servidores: só o DELETE mudou
   GROUP BY 1, 2, 3, 4
)
SELECT e.tabela, e.acao, e.user_id, p.full_name, p.email, e.linha_propria, e.qtd,
       CASE
         WHEN public.is_admin_user(e.user_id) THEN true
         WHEN e.linha_propria THEN false                   -- nunca a própria linha pelo caminho da permissão
         WHEN e.acao = 'delete' AND r.excluir = 'admin' THEN false
         WHEN e.acao = 'delete' AND r.excluir IS NOT NULL THEN
              EXISTS (SELECT 1 FROM unnest(r.modulos) m WHERE public.can_access_module(e.user_id, m))
              AND public.has_permission_code(e.user_id, r.excluir)
         ELSE EXISTS (SELECT 1 FROM unnest(r.modulos) m WHERE public.can_access_module(e.user_id, m))
              AND EXISTS (SELECT 1 FROM unnest(r.codigos) c WHERE public.has_permission_code(e.user_id, c))
       END AS continua_gravando
  FROM escritas e
  JOIN regra r ON r.tabela = e.tabela
  LEFT JOIN public.profiles p ON p.id = e.user_id
 ORDER BY continua_gravando, e.tabela, e.qtd DESC;
```

Abono e fechamento não têm auditoria. As colunas de autoria guardam o `user.id` de quem decidiu: antes da
B2 é o que o front envia; depois, o trigger grava `auth.uid()`. A segunda consulta conta as decisões dos
últimos 90 dias, marca quem decidiu o próprio pedido (pelo `profiles.servidor_id`) e confere a permissão de
cada etapa:

```sql
WITH decisoes AS (
  SELECT 'solicitacoes_abono' AS tabela, s.servidor_id AS dono, x.uid, x.codigo
    FROM public.solicitacoes_abono s
   CROSS JOIN LATERAL (VALUES
     (s.aprovado_chefia_por, s.aprovado_chefia_em, 'rh.aprovar'),
     (s.aprovado_rh_por,     s.aprovado_rh_em,     'rh.frequencia.lancar')) AS x(uid, em, codigo)
   WHERE x.uid IS NOT NULL AND x.em >= now() - interval '90 days'
  UNION ALL
  SELECT 'frequencia_fechamento', f.servidor_id, x.uid, x.codigo
    FROM public.frequencia_fechamento f
   CROSS JOIN LATERAL (VALUES
     (f.validado_chefia_por, f.validado_chefia_em, 'rh.aprovar'),
     (f.consolidado_rh_por,  f.consolidado_rh_em,  'rh.frequencia.lancar'),
     (f.reaberto_por,        f.reaberto_em,        'rh.frequencia.lancar')) AS x(uid, em, codigo)
   WHERE x.uid IS NOT NULL AND x.em >= now() - interval '90 days'
),
marcadas AS (
  SELECT d.tabela, d.codigo, d.uid, coalesce(d.dono = p.servidor_id, false) AS pedido_proprio
    FROM decisoes d
    LEFT JOIN public.profiles p ON p.id = d.uid
)
SELECT m.tabela, m.codigo AS etapa_exige, m.uid AS user_id, p.full_name, m.pedido_proprio, count(*) AS qtd,
       public.is_admin_user(m.uid)
       OR (NOT m.pedido_proprio
           AND public.can_access_module(m.uid, 'rh')
           AND public.has_permission_code(m.uid, m.codigo)) AS continua_decidindo
  FROM marcadas m
  LEFT JOIN public.profiles p ON p.id = m.uid
 GROUP BY m.tabela, m.codigo, m.uid, p.full_name, m.pedido_proprio
 ORDER BY continua_decidindo, m.tabela, qtd DESC;
```

As linhas com `continua_gravando`/`continua_decidindo` = `false` são de quem perde acesso. As consultas não
cobrem `config_fechamento_frequencia`, `solicitacoes_ajuste_ponto`, `justificativas_ponto` e
`lancamentos_banco_horas` (sem auditoria nem coluna de autoria confiável), nem as mudanças que a chefia
fazia em abono fora de `pendente`.

Conferência pós-merge:

```sql
SELECT tablename, policyname FROM pg_policies
 WHERE (policyname ILIKE 'acesso_total%' OR policyname ILIKE 'rh_module%' OR policyname ILIKE 'vinculos_%')
   AND tablename IN ('ferias_servidor','licencas_afastamentos','viagens_diarias','registros_ponto',
                     'frequencia_mensal','solicitacoes_abono','frequencia_fechamento','config_fechamento_frequencia',
                     'solicitacoes_ajuste_ponto','justificativas_ponto','banco_horas','lancamentos_banco_horas',
                     'servidores','vinculos_servidor','lotacoes','cargos');
-- esperado: nenhuma linha
SELECT tgrelid::regclass, tgname FROM pg_trigger WHERE tgname = 'trg_validar_etapa_frequencia';
-- esperado: solicitacoes_abono e frequencia_fechamento; com os contornos, também justificativas_ponto e
-- solicitacoes_ajuste_ponto
SELECT policyname FROM pg_policies WHERE tablename = 'tipos_abono' AND policyname ILIKE 'acesso_total%';
-- esperado (com os contornos): nenhuma linha
SELECT has_function_privilege('authenticated', 'public.eh_meu_servidor(uuid)', 'EXECUTE'),  -- true
       has_function_privilege('anon',          'public.eh_meu_servidor(uuid)', 'EXECUTE');  -- false
```

### Arquivos do RH e download de frequência (Onda B / B3)

Migração `supabase/migrations/20261010210000_onda_b_rh_storage.sql` (spec
`docs/superpowers/specs/2026-10-10-onda-b-rh-storage-design.md`; **em PR rascunho**). Vem depois da
`supabase/migrations/20261010170000_onda0_permissoes_urgente.sql` e depende da B1 e da B2 (formato `perm:` de
`forcar_campos_iniciais`). É idempotente e vale nos dois estados do banco: no baseline o mesmo texto está nos
overlays 10, 20, 40 e 50 e em `rls/mapa.csv`; no só-migrações ela remove as policies antigas por nome. Mesmo
critério da B2: **ler** continua pelo módulo `rh` (mais o dono do arquivo); **gravar** exige o módulo **e** um
código que o catálogo já tem. Nenhum código novo. O papel admin passa em tudo.

Storage (policies `st_<bucket>_{select,insert,update,delete}`; os três buckets ficam privados):

| Bucket | Leitura | Gravação (INSERT/UPDATE/DELETE) |
|---|---|---|
| `frequencias` | módulo `rh` ou o servidor dono do PDF (`eh_meu_arquivo_frequencia`) | `rh` + `rh.frequencia.lancar\|criar\|editar` |
| `documentos-requerimento` | módulo `rh` ou o servidor na própria pasta `<servidor_id>/` (`eh_minha_pasta_servidor`) | `rh` + `rh.servidores.editar` (o servidor não envia arquivo) |
| `documentos` | módulo `workflow` ou `rh` | módulo `workflow` ou `rh` |

- `documentos` só alinha o replay ao baseline: no só-migrações qualquer logado gravava e não havia policy de
  SELECT. Dono do bucket e permissões finas ficam para depois (ver "Fora da B3").
- `documentos-requerimento` passa a ter limite de 10 MB e aceitar PDF, JPEG, PNG e WebP.
- As duas funções de dono (`SECURITY DEFINER`, `search_path` fixo, EXECUTE só para `authenticated`, exigem
  perfil ativo) estão descritas em [BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md).

Tabelas (as `acesso_total_*` saem das três; `anon` perde todo privilégio e `authenticated` perde
TRUNCATE/TRIGGER/REFERENCES):

| Tabela | Leitura | Gravação |
|---|---|---|
| `frequencia_pacotes` | `rh` | `rh` + `rh.frequencia.lancar\|criar\|editar` |
| `frequencia_arquivos` | `rh` ou o próprio | `rh` + `rh.frequencia.lancar\|criar\|editar` |
| `documentos_requerimento_servidor` | `rh` ou o próprio | INSERT: `rh` + `rh.servidores.editar`, ou o servidor no próprio pedido; UPDATE e DELETE: `rh` + `rh.servidores.editar` |

- Sem a trava "nunca a própria" da B2: o lote da unidade inclui o próprio RH, e o arquivo é gerado, não
  decidido.
- Em `documentos_requerimento_servidor`, `forcar_campos_iniciais` isenta só quem tem o módulo **e**
  `rh.servidores.editar`, e nunca no próprio pedido. Quem não está isento (inclusive o servidor que pede o
  próprio documento) grava `status = pendente`, arquivo assinado, data do envio e link de modelo vazios e
  `created_by` = o usuário logado. Antes, bastava o módulo `rh`.
- `arquivo_path` de `frequencia_pacotes` e `frequencia_arquivos` só aceita caminho relativo sem `..`, `/`
  inicial, `%`, `\`, `?` e `#` (CHECK `NOT VALID`; detalhe em [BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md)).

Edge Function `download-frequencia`: antes de qualquer leitura com a service role, exige o módulo `rh` e
`rh.frequencia.visualizar` (o mesmo da rota `/rh/frequencia/pacotes`), conferidos pelo banco com o id do
usuário do token; as duas funções já exigem perfil ativo. Recusa caminho inseguro e não loga e-mail nem link
([EDGE_FUNCTIONS.md](./EDGE_FUNCTIONS.md)).

Front:

- `DocumentosServidorTab` (aba de `ServidorDetalhePage`): criar pedido, anexar o assinado e mudar o status
  exigem `rh.servidores.editar` (além do `isAdmin` que a página passa). O anexo grava o caminho no bucket
  (`<servidor_id>/<doc_id>.<ext>`), não a URL pública, e abre por URL assinada de 60 s; links antigos, gravados
  como URL pública, são convertidos em caminho na leitura e continuam abrindo. Os documentos expedidos
  (tabela `documentos`) abrem pelo link gravado, só se for `http(s)`. Utilitários em `src/lib/storageArquivos.ts`
  ([GUIA_FRONTEND.md](./GUIA_FRONTEND.md)).
- `useFrequenciaPacotes`: o upload do PDF de frequência não usa mais `upsert` (o caminho já leva carimbo de
  tempo).

**Quem perde acesso:**

- quem tem o módulo `rh` sem `rh.frequencia.lancar|criar|editar` deixa de gravar PDFs no bucket
  `frequencias` e linhas em `frequencia_pacotes`/`frequencia_arquivos`;
- quem tem o módulo `rh` sem `rh.servidores.editar` deixa de criar pedido de documento para outro servidor, de
  anexar o documento assinado e de mudar o status (tabela e bucket `documentos-requerimento`);
- quem não tem o módulo `rh` e `rh.frequencia.visualizar`, ou está com o perfil inativo, recebe `403` de
  `download-frequencia`;
- no banco só de migrações, qualquer logado deixa de ler e gravar `frequencias` e
  `documentos-requerimento`, de gravar em `documentos` sem o módulo `workflow` ou `rh` e de ler ou gravar as
  três tabelas pelas `acesso_total_*`.

O servidor ganha leitura do próprio PDF de frequência e da própria pasta em `documentos-requerimento`.

Limitações conhecidas:

- Policies permissivas de storage se combinam por OR, também no WITH CHECK do UPDATE: quem grava em dois
  buckets (por exemplo, `frequencias` e `documentos`) pode mover um objeto entre eles por UPDATE. Isso não dá
  leitura nova a ninguém.
- Policies de `storage.objects` criadas fora das migrações no banco ao vivo (Studio, SQL à mão) não são
  removidas: a migração só apaga os nomes conhecidos e emite `WARNING` com as que ainda valem para os três
  buckets. Como policies permissivas somam, uma dessas anularia a regra acima.
- O CHECK de `arquivo_path` é `NOT VALID`: linha antiga com caminho inseguro continua no banco (a Edge
  Function recusa assinar).

Conferência pós-deploy, pelo operador, no banco real (esperado: **0 linhas** nas duas consultas; qualquer
linha na primeira é policy a revisar à mão):

```sql
SELECT policyname, cmd, roles, qual, with_check
  FROM pg_policies
 WHERE schemaname = 'storage' AND tablename = 'objects'
   AND policyname !~ '^st_(frequencias|documentos|documentos-requerimento)_(select|insert|update|delete)$'
   AND (coalesce(qual, '') || ' ' || coalesce(with_check, ''))
       ~ ('bucket_id = (''(frequencias|documentos|documentos-requerimento)''|ANY \(ARRAY\[[^]]*''(frequencias|documentos|documentos-requerimento)'')'
          || '|^((?!bucket_id).)*$')
 ORDER BY policyname;

SELECT tablename, policyname FROM pg_policies
 WHERE policyname ILIKE 'acesso_total%'
   AND tablename IN ('frequencia_pacotes', 'frequencia_arquivos', 'documentos_requerimento_servidor');
```

Fora da B3: dono e permissões do bucket `documentos` e os links públicos de portarias, atos e cedência
(`NovaPortariaSimplificada`, `RegistrarAssinaturaDialog`, `RegistrarPublicacaoDialog`, `GestaoDocumentosPage`,
`DocumentosCedenciaUpload`); o ZIP do pacote de frequência, que nunca é gravado (o download fica sem arquivo
até isso existir); o nome do servidor no caminho do PDF de frequência; buckets de outros módulos; CORS das
Edge Functions por origem (`download-frequencia` segue com `*`, porque só aceita `Authorization: Bearer`).

### Trilha de auditoria do RH (Onda E1)

Migrações `supabase/migrations/20261011000000_rh_autoria_trilha.sql` (autoria e trilha) e
`supabase/migrations/20261011000100_rh_auditoria_leitura.sql` (permissão e policy de leitura; separada porque mexe
em RLS existente e precisa do "sim" do dono, podendo ser segurada sem segurar a outra). Spec
`superpowers/specs/2026-10-10-rh-trilha-auditoria-design.md`. Detalhes de autoria, máscara e imutabilidade em
[`BANCO_DE_DADOS.md`](./BANCO_DE_DADOS.md#trilha-de-auditoria-e-servidor-responsável-do-rh--onda-e1).

- **Permissão nova** (migração 20261011000100): `rh.auditoria.visualizar` ("Visualizar Trilha de Auditoria do RH",
  categoria `Auditoria`, módulo `rh`, `action_type = 'auditar'`), no catálogo `module_permissions_catalog`.
  **Nenhum papel a recebe por padrão:** o gestor concede por usuário. O `action_type` não é `visualizar` de propósito:
  a carga de `20260916120000_permissoes_granulares.sql` dá ao papel `user` todo código `visualizar`. A carga do papel
  `manager` ("tudo menos `excluir`") ainda a alcançaria se fosse reexecutada: carga futura por `action_type` precisa
  excluir este código. O teste de RLS reprova se algum papel a receber.
- **Policy nova em `audit_logs`** (migração 20261011000100, `audit_logs_rh_auditoria_select`, SELECT para
  `authenticated`): lê as linhas com `module_name = 'rh'` quem tem o módulo `rh` (`can_access_module`) **e**
  `rh.auditoria.visualizar` (`has_permission_code`). A permissão avulsa, sem o módulo, não lê nada; quem tem só o
  módulo também não. A policy `admin_only_select` continua: o papel admin lê a trilha inteira, de todos os módulos.
  Sem esta migração, só o admin lê (como antes da E1).
- **Escrita:** ninguém grava em `audit_logs` pela API. Gravam os triggers (`fn_audit_trigger`), `log_audit` e a
  RPC `registrar_evento`:
  - `registrar_evento`: só `authenticated` com perfil ativo; ações `view`, `export` e `download`; entidades do RH
    numa lista fechada; exige o módulo `rh`. Sem o módulo, só o **próprio** contracheque (ficha do servidor vinculado
    ao perfil);
  - `log_audit`: no módulo `rh`, só `view`, `export` e `download`, sem antes/depois (não forja lançamento do RH); em
    qualquer módulo, as chaves de linha de trigger saem dos metadados e há limite de 32 KB.
  UPDATE, DELETE e TRUNCATE (DML) são recusados por trigger até para o dono da tabela e o superusuário; DDL (`DROP`/
  `DISABLE TRIGGER`) continua possível para eles.
- **Trilha do módulo `admin`:** inclusão e exclusão de perfil e mudanças em `profiles` (vínculo com servidor,
  ativo/bloqueado, tipo de usuário, CPF, e-mail, restrição de módulos), `user_permissions`, `user_org_units` e
  `audit_colunas_sensiveis` vão para `audit_logs` com `module_name = 'admin'`; `admin-create-user` e `delete-user`
  gravam também o administrador que pediu. Só o papel admin lê essas linhas.
- `fechar_folha` e `reabrir_folha` continuam gravando com `module_name = 'folha'`: essas linhas não aparecem
  para quem tem só `rh.auditoria.visualizar`.

**Telas (onda E2,** [spec](./superpowers/specs/2026-10-10-rh-trilha-tela-design.md)**):**

- `/rh/auditoria` (`AuditoriaRHPage`): `ProtectedRoute requiredPermissions="rh.auditoria.visualizar"` e a mesma
  entrada em `ROUTE_PERMISSIONS`; item "Trilha de Auditoria" no menu do RH (`menu.config.ts` e
  `module-menus.config.ts`, id `auditoria-rh` nos dois; o menu por módulo passou a aceitar `permission` por item e
  por filho e esconde o que o usuário não tem). A tela
  pede só o módulo `rh`; o que volta é o que a policy libera (com o módulo e a permissão).
- `/admin/auditoria` continua com `admin.auditoria` e mostra todos os módulos (o que a RLS libera: admin lê tudo). O
  botão de exportar CSV só aparece para o admin e para quem tem o módulo `rh`: o registro da exportação usa
  `registrar_evento`, que exige o módulo.
- Abas "Histórico de alterações" na ficha do servidor e no detalhe da folha: aparecem só para quem tem
  `rh.auditoria.visualizar` (o admin passa pelo `hasPermission`). Esconder a aba é UX; a fronteira é a policy.
- Exportações, impressões e arquivos do RH chamam `registrar_evento` antes de entregar (ver
  [GUIA_FRONTEND.md](./GUIA_FRONTEND.md#trilha-de-auditoria-no-front-onda-e2)); como a RPC exige o módulo `rh`,
  telas usadas por quem não tem o módulo (portarias do Gabinete) ficaram de fora.

### Folha: edição da ficha

- No detalhe da folha (`/folha/:id` → `FichaFinanceiraDialog`), incluir/editar/excluir itens da
  ficha, cadastrar/suspender/quitar/lançar consignações e manter dependentes IRRF exige
  `financeiro.folha.processar` (desde a B1, catalogada no módulo `rh`; super admin passa por cima) **e** folha em
  `previa`, `aberta` ou `reaberta` (`podeEditarFicha`, `src/lib/folhaFichaRegras.ts`). Sem isso os
  botões não aparecem e o diálogo marca "Somente leitura". A rota `/folha/:id` exige o módulo `rh` e
  `financeiro.folha.visualizar` (B1).
- No banco, a mesma regra vale desde a B1 (seção acima): escrita exige o módulo `rh` e
  `financeiro.folha.processar`, e a folha fechada barra também o INSERT de fichas e itens. Continuam
  pendentes o recálculo atômico de totais (hoje feito pelo cliente em quatro comandos) e a
  preservação dos itens manuais no reprocessamento — ver
  `superpowers/specs/2026-10-09-folha-detalhe-edicao-design.md`.
- Erros do banco (RLS 42501, trigger P0001, CHECK 23514, duplicidade 23505, obrigatório 23502,
  "0 linhas" PGRST116) chegam ao usuário em toast legível via `descreverErroBanco`. Só o texto do
  `RAISE` dos triggers (P0001) é repassado; os demais viram mensagem fixa com o código, sem nome de
  tabela/constraint nem o `DETAIL` do Postgres (que em CHECK traz a linha inteira, com dados pessoais).

### Contracheques e exportação do RH: rotas (Onda E3)

Spec [`2026-10-11-rh-vazamentos-arquivos-design.md`](./superpowers/specs/2026-10-11-rh-vazamentos-arquivos-design.md)
(itens 1 e 2). Commit separado do resto da onda porque muda a permissão de rotas existentes (decisão 3 da revisão do
RH: o dono decide no merge).

| Rota | Antes | Agora | Menu |
|---|---|---|---|
| `/rh/contracheques` (contracheque de outros servidores) | `rh.servidores.visualizar` | `rh.contracheques.visualizar` | "Consultar Contracheques" (`menu.config.ts`) e "Contracheques" (`module-menus.config.ts`) pedem a mesma permissão |
| `/rh/exportar` (planilha com CPF, PIS e conta) | só login | `rh.exportar` | "Exportar Planilha" e "Exportar" pedem `rh.exportar` |

- `ROUTE_PERMISSIONS` (`src/types/auth.ts`) ganhou as duas rotas; a entrada antiga `/rh/exportacao` apontava para
  uma rota que não existe e passou a `/rh/exportar`.
- `rh.exportar` já estava no catálogo e é dada aos papéis `admin` e `manager`; quem tinha só o módulo `rh` deixa de
  ver e de abrir a exportação. O registro da exportação na trilha entrou na E2.
- `rh.contracheques.visualizar` é a permissão nova da migração
  `supabase/migrations/20261011010100_rh_contracheques_leitura.sql` (papéis `admin` e `manager`), a mesma da RLS de
  `fichas_financeiras` e `itens_ficha_financeira`. Não é `financeiro.folha.visualizar` (premissa 2 da spec) porque o
  catálogo dá essa ao papel `user`: restringir por ela não restringiria nada. A RLS também deixa ler as fichas a quem
  tem `financeiro.folha.processar` (conferência antes de fechar); a rota não: essa pessoa vê as fichas pelo detalhe da
  folha (`/folha/:id`).
- `/rh/meu-contracheque` continua só com login: o servidor vê o próprio. O menu do módulo RH
  (`module-menus.config.ts`) ganhou "Meu Contracheque", sem permissão, para quem deixou de ver "Contracheques"
  (`menu.config.ts` já tinha o item, com `rh.self`).
- **Detalhe da folha (`/folha/:id`, rota com `financeiro.folha.visualizar`):** sem `rh.contracheques.visualizar` nem
  `financeiro.folha.processar` a RLS devolve só a ficha do próprio servidor. A tela mostra "Você vê apenas a sua
  ficha", esconde os totais da folha (cards de resumo e encargos) e o alerta de dados bancários, e troca o "processe a
  folha" da lista vazia pela explicação.
- **Arquivos da folha na tela:** gerar a remessa CNAB, baixar de novo e cancelar, gerar eventos do eSocial e baixar o
  XML de um evento exigem `financeiro.folha.processar` (o banco exige o mesmo para gravar e ler); sem ela os botões
  ficam desabilitados com a explicação e o diálogo do eSocial recusa.
- **Listas que a RLS esvazia** (migrações `20261011010100` e seguintes: `consignacoes`, `eventos_esocial`,
  `lancamentos_folha`, `pensoes_alimenticias`, `itens_retorno_bancario` só com `rh.contracheques.visualizar` ou
  `financeiro.folha.processar`): onde há tela, ela mostra o aviso de permissão em vez de "nenhum registro" — aba
  "Consignações" da ficha financeira (`ConsignacoesFichaTab`, sem a margem) e aba "Eventos eSocial" do detalhe da folha.
  `lancamentos_folha`, `pensoes_alimenticias` e `itens_retorno_bancario` não têm tela hoje.
- **Card "Folha de pagamento" em `/rh/relatorios`:** "por unidade" e "por rubrica" somam fichas e itens; sem
  `rh.contracheques.visualizar` nem `financeiro.folha.processar` o card mostra o aviso em vez de um total parcial. O
  resumo do ano (totais de `folhas_pagamento`) continua.
- Esconder o item de menu e barrar a rota é UX; a fronteira é a RLS de `fichas_financeiras` e
  `itens_ficha_financeira` (ver [BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md)).

### Contracheques, remessas e eventos do eSocial: RLS (Onda E3, banco)

Migração `supabase/migrations/20261011010100_rh_contracheques_leitura.sql`, **em PR rascunho**, separada da
`20261011010000` porque muda RLS existente (decisão 3 da revisão do RH: o dono decide no merge; pode ser segurada sem
segurar a outra). Mesmas policies em `supabase/baseline/rls/mapa.csv` → `35_policies_geradas.sql`.

"Código de leitura" abaixo = módulo `rh` **e** (`rh.contracheques.visualizar` **ou** `financeiro.folha.processar`).

| Tabela | Leitura (SELECT) | Escrita (INSERT/UPDATE) | DELETE pela API |
|---|---|---|---|
| `fichas_financeiras` | código de leitura, **ou** o próprio servidor | módulo + `processar` (sem mudança) | módulo + `processar` (sem mudança) |
| `itens_ficha_financeira` | código de leitura, ou itens da própria ficha | igual | igual |
| `lancamentos_folha`, `consignacoes` | código de leitura (antes: o módulo) | igual | igual |
| `pensoes_alimenticias` (CPF e conta do beneficiário) | código de leitura (antes: o módulo) | módulo + `processar` (antes: o módulo) | módulo + `processar` |
| `itens_retorno_bancario` (valor pago por servidor) | código de leitura (antes: o módulo) | módulo + `processar` (antes: o módulo) | módulo + `processar` |
| `eventos_esocial` (payload com CPF e remuneração) | código de leitura (antes: o módulo) | módulo + `processar` (antes: o módulo) | **nenhum** (`42501`); retificação fica para a onda G |
| `remessas_bancarias` (só totais) | módulo `rh` (sem mudança) | módulo + `processar` (antes: o módulo); arquivo e cancelamento já exigiam `processar` (`20261011010000`) | **nenhum**: sem policy e sem o privilégio (`42501`); cancela pela RPC `cancelar_remessa` |

- **`rh.contracheques.visualizar`** (módulo `rh`, categoria Folha, `action_type = 'consultar'`), concedida aos papéis
  `admin` e `manager`. Não é `financeiro.folha.visualizar` porque a carga de `20260916120000` dá ao papel `user` todo
  código com `action_type = 'visualizar'` (e o backfill gravou-a em `user_modules.permissions`): todo usuário do RH a
  tem. O `action_type` diferente impede que uma carga por tipo a entregue ao `user`; carga futura precisa excluí-la de
  propósito. O teste confere o catálogo e a premissa (`get_user_permission_codes` do papel `user` contém
  `financeiro.folha.visualizar`).
- Só o módulo `rh` (sem um dos dois códigos) deixa de ler fichas, lançamentos, consignações, pensões, retorno e
  eventos do eSocial de todos; o servidor continua lendo o próprio contracheque (`/rh/meu-contracheque`).
  `folhas_pagamento` não muda (só totais).
- A service role continua podendo apagar remessas e eventos (operação manual, fora da API do navegador).
- RPCs: `fn_validar_margem_consignavel` segue a mesma regra de leitura (`42501` fora dela; o próprio servidor consulta
  a sua) e passa a `SECURITY INVOKER`; `get_proximo_numero_remessa` exige o módulo `rh` e `cancelar_remessa`,
  `financeiro.folha.processar` (migração `20261011010000`). Guardar o arquivo da remessa exige também ter gerado a
  remessa e enviado o objeto ao bucket (ver [BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md)).
- **Impacto no front (pendência):** telas que leem essas tabelas de todos, para quem não tem nenhum dos dois
  códigos, passam a receber lista vazia, sem erro — `useRelatoriosRH.ts` (card "Folha de pagamento", gate
  `financeiro.folha.visualizar`), `useArquivosFolha.ts`, `useFolhaPagamento.ts` (consignações, eventos),
  `useMotorFolha.ts`, `useContracheque.ts` e o detalhe da folha (`FolhaDetalhePage.tsx`, rota com
  `financeiro.folha.visualizar`). Quem processa a folha (`processar`) continua vendo tudo. Gerar evento do eSocial
  (`useArquivosFolha.ts`, `useRHIntegracoes.ts`) passa a exigir `processar` no banco (`42501`); a geração da remessa
  já era condicionada a `processar` na tela.
- Ficaram de fora, e por quê: [BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md) (seção "Leitura dos contracheques e da
  remuneração"): `retornos_bancarios` e `exportacoes_folha` (totais), `dependentes_irrf` (dado pessoal sem valor),
  `adicionais_tempo_servico` (registro funcional) e as colunas de remuneração e banco de `servidores`,
  `vinculos_servidor` e `pre_cadastros` (pedem restrição por coluna).

### Relatórios de RH (`/rh/relatorios`)

- A rota exige `rh.relatorios.visualizar` (`App.tsx`, `ROUTE_PERMISSIONS`) e o item "Relatórios" do
  menu do RH pede a mesma permissão (antes pedia `rh.visualizar`, o que mostrava o link a quem a rota
  recusava). O catálogo concede `rh.relatorios.visualizar` aos papéis `admin`, `manager` e `user`
  (`supabase/baseline/schema/02_dados_catalogo.sql`), então na prática quem tem o módulo `rh` acessa.
- Não há permissão por relatório. A RLS de `ferias_servidor`, `licencas_afastamentos` e
  `frequencia_mensal` libera SELECT a quem tem o módulo `rh` (ou à própria linha); `viagens_diarias`,
  a quem tem `rh` ou `financeiro` (`supabase/baseline/rls/35_policies_geradas.sql`). Os relatórios
  de férias, licenças, frequência e viagens só leem essas tabelas, sem RPC nem view nova, portanto
  não expõem nada além do que `/rh/ferias`, `/rh/licencas`, `/rh/frequencia` e `/rh/viagens` já
  mostram. A B2 (PR #69) passou a escrita dessas tabelas para permissão; a leitura continua pelo
  módulo.
- LGPD: os quatro relatórios novos identificam o servidor por nome e matrícula e não selecionam
  CPF, CID/CRM/médico, documento comprobatório, observações de licença nem dados bancários
  (`src/hooks/useRelatoriosRH.ts`, colunas explícitas). Os PDFs antigos de `pdfRelatoriosRH.ts`
  continuam imprimindo CPF — dívida registrada, fora desta entrega.
- O card "Folha de pagamento" (`RelatorioFolhaCard.tsx`) só é renderizado com
  `financeiro.folha.visualizar` ou super admin (`RelatoriosRHPage.tsx`, mesmo gate das rotas
  `/folha*` em `ROUTE_PERMISSIONS`; o catálogo concede essa permissão a admin, manager e user, então
  na prática só perfis customizados ficam de fora). É UX: a fronteira é a RLS de `folhas_pagamento` (SELECT a quem
  tem o módulo `rh`) e de `fichas_financeiras`/`itens_ficha_financeira` (desde a E3, módulo `rh` com
  `rh.contracheques.visualizar` ou `financeiro.folha.processar`, ou a própria ficha), em `35_policies_geradas.sql`.
  Quem tem só `financeiro.folha.visualizar` vê o card, mas os relatórios que somam fichas e itens voltam vazios para
  ele desde a migração `20261011010100` (pendência de front registrada na seção da E3 abaixo). Nenhuma permissão nova no catálogo. Os três relatórios são
  agregados (sem nome, CPF, PIS ou dados bancários); o relatório nominal de folha ficou fora até
  decisão do usuário, pois exigiria gate próprio e `log_audit` como no contracheque.

### Viagens: edição, cancelamento e exclusão

- `/rh/viagens` (`GestaoViagensPage`) exige `rh.viagens.visualizar` na rota e no item de menu.
  Dentro da página, criar exige `rh.viagens.criar` ou `rh.viagens.gerenciar`; editar, mudar
  status e cancelar exigem `rh.viagens.editar` ou `rh.viagens.gerenciar`; o workflow DIRAF,
  `rh.viagens.gerenciar` ou `financeiro.diarias.gerenciar`; excluir fisicamente só super admin,
  e só viagem `solicitada` sem nº de SEI e sem portaria (`podeExcluir`,
  `src/lib/diariasRegras.ts`). As quatro permissões `rh.viagens.*` existem no catálogo
  (`admin` e `manager` têm todas; `user` só `visualizar`).
- **No banco, desde a B2 (PR #69):** gravar em `viagens_diarias` exige o módulo `rh` ou
  `financeiro` **e** `rh.viagens.criar|editar|gerenciar` ou `financeiro.diarias.gerenciar`, nunca na
  própria viagem; DELETE só o papel admin (ver
  [a subseção da B2](#férias-licenças-viagens-e-frequência-rls-por-permissão-onda-b--b2)). O banco
  ainda não separa criar de editar nem confere status e campos: quem tem um dos códigos consegue,
  pela API, alterar valor/quantidade de viagem concluída, voltar `concluida` para `solicitada` e
  inserir direto em `concluida`; o admin exclui viagem com SEI e portaria (o front só deixa excluir
  `solicitada` sem SEI e sem portaria). Não há trigger de bloqueio por status nem CHECK em
  `tipo_onus`, `data_retorno >= data_saida`, `valor_total` ou valores negativos, e o motivo de
  cancelamento continua em `observacoes`. Pendência: trigger `BEFORE UPDATE` com as transições de
  `statusPermitidos` e o bloqueio de valores com DIRAF concluído, os CHECKs acima e a coluna
  `motivo_cancelamento` — ver `superpowers/specs/2026-10-10-viagens-diarias-design.md`.
- Usuário com módulo `financeiro` sem `rh` escreve em `viagens_diarias` mas não lê
  `servidores`/`cargos`. A trilha fica em `audit_logs` (`audit_viagens_diarias`, before/after
  completos, `user_id = auth.uid()`), legível apenas por admin.
- A tabela de valores de diária fica no perfil do tenant (`rh.diarias`, ver `WHITE_LABEL.md`),
  portanto vai no bundle do front; são valores públicos (ato normativo de diárias), sem dado
  pessoal.

### Lançamento por setor (fase 1)

Spec [`2026-10-11-lancamento-por-setor-design.md`](./superpowers/specs/2026-10-11-lancamento-por-setor-design.md).
Além da permissão, a gravação passa a exigir um **fundamento** no setor do módulo (lotação, designação aprovada por
outra pessoa e vigente com ato, autoatendimento ou chefia; na fase 1 a comissão é só cadastro e não vale); login sem
servidor só consulta. Quem decide é o
banco (migração `supabase/migrations/20261011020000_lancamento_por_setor.sql`, ver [BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md)); nesta fase
só nas tabelas do RH e em modo `registrar` (anota na trilha, não bloqueia); `exigir` só entra por migração, módulo a
módulo (a tela não oferece). No modo `exigir` a recusa vem com o SQLSTATE `RHS01` e a tela mostra a mensagem e o HINT
do banco. Telas e hooks em
[GUIA_FRONTEND.md](./GUIA_FRONTEND.md#lançamento-por-setor-fase-1).

| Rota | Guarda (`ProtectedRoute` no `App.tsx`) | Menu | Gravação |
|---|---|---|---|
| `/admin/setores-modulos` (setores de cada módulo e modo da regra) | módulo `admin` e `admin.config` | "Setores dos Módulos" em Administração (`menu.config.ts` e `module-menus.config.ts`, `admin.config`) | só o **papel** admin (RLS de `setores_modulo` e `regra_lancamento`); sem o papel a tela é só consulta |
| `/rh/comissoes` (comissões e membros) | módulo `rh` (`requiredModule="rh"`) | "Comissões" no RH, nos dois menus com a mesma exigência da rota: `permission: "rh"` (código sem ponto = o módulo) | `rh.comissoes.gerenciar` (botões e RLS de `comissoes` e `comissoes_membros`) |
| `/rh/auditoria`, aba "Lançamento por setor" | `rh.auditoria.visualizar` (a mesma da trilha) | — | — (leitura: RLS de `audit_logs` e RPC `saneamento_lancamento`, que pede admin ou a mesma permissão) |

- O aviso "somente consulta" (`AvisoSomenteConsulta`, no `ModuleLayout`, só no modo `exigir`) é UX: a fronteira é o
  trigger do banco. Vale só para lançamentos do setor: autoatendimento e chefia não aparecem em
  `meus_fundamentos_lancamento()`, então o `bloqueado` dela não deve travar telas do próprio servidor nem de aprovação
  da chefia.
- Configuração de acesso (usuários, papéis, permissões, setores dos módulos) continua com o admin (premissa 1): o
  módulo `admin` não aparece na tela de setores.
- No banco: `rh.comissoes.gerenciar` ("Gerenciar Comissões", módulo `rh`, `action_type = 'gerenciar'`) vem **só para
  o papel `admin`** até o órgão decidir quem cadastra comissões (a migração tira do `manager` onde já estava).
  `setores_modulo` e `regra_lancamento` são `catalogo_admin` (todo ativo lê, só o papel admin grava, mesmo sem
  servidor; ficam fora da regra de setor); `regra_lancamento` não tem policy de DELETE e o trigger
  `trg_regra_lancamento_exigir` recusa (`42501`) levar um módulo a `exigir` com usuário na sessão (só por migração).
  `comissoes` e `comissoes_membros` são `permissao` com `escrita=rh.comissoes.gerenciar` (INSERT, UPDATE e DELETE);
  `trg_comissoes_membros_validar` recusa (`42501`) incluir quem cadastrou a comissão e incluir a si mesmo (exceto o
  papel admin). A regra de setor é um trigger por cima da RLS: a
  permissão continua necessária, e em modo `exigir` falta também o fundamento. O papel admin não tem atalho: sem
  servidor vinculado, ele é recusado no RH em `exigir`. Chefia: quem tem `rh.aprovar` sem `rh.frequencia.lancar`
  decide a etapa da frequência fora do setor (detalhe em [BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md#lançamento-por-setor-fase-1-banco)).

### Importação de dados

**Cada setor importa no próprio menu** (desde 29/10/2026). Cada importador declara a sua permissão e a tela do setor
onde abre (`permissao` e `local` em `src/lib/importacao/importadores/`); a tela só abre o assistente para quem tem a
permissão e a RPC confere a mesma no banco. A rota da tela continua com a permissão própria dela (módulo do setor).
`/admin/importacoes` virou só o histórico, com `admin.auditoria` na rota e no menu.

| Importador | Permissão | Tela do setor |
|---|---|---|
| QDD do FIPLAN, Tabelas do FIPLAN | `orcamento.importar` | Financeiro → Atualizar dados (e o QDD) |
| Empenhos (FIP 614), PEDs do FIPLAN | `financeiro.execucao.importar` | Financeiro → Atualizar dados |
| Retorno do banco (OBN600/CNAB 240) | `pagamento.conciliar` | Financeiro → Atualizar dados (e a Conciliação) |
| Folha do SIGRH | `financeiro.folha.processar` (catálogo do RH) | RH → Folha → Importar do SIGRH |
| Servidores pelo arquivo da Seplan (SIGRH) | `rh.servidores.importar` (dada a quem tem `rh.servidores.criar`) | RH → Servidores → Importar → Servidores do SIGRH |
| Cargo e lotação (planilha de ocupantes) | `rh.servidores.importar` | RH → Servidores → Importar → Cargo e lotação |
| Portarias (planilha) | `gabinete.portarias.importar` | Gabinete → Central de Portarias |
| Processos de contratação | `compras.processos.editar` | Compras → Processos |
| Contratos | `contratos.criar` | Contratos → Contratos |

`financeiro.execucao.importar` (migração `20261109090000_importacao_permissao_execucao.sql`) separa a execução
(Finanças e Contabilidade: empenhos e PEDs) do orçamento (Programação Orçamentária: QDD e tabelas). A migração deu a
permissão nova a quem já tinha `orcamento.importar`; a separação de fato vem quando o administrador tira de cada pessoa
a que não é dela, no Painel de Permissões.

`orcamento.importar` (catálogo do módulo `financeiro`) é exigida pela RPC `importar_qdd_fiplan` (junto com acesso ao
módulo financeiro) e pelo botão "Importar QDD (FIPLAN)" em `/financeiro/qdd`. Quem só tem
`orcamento.visualizar` vê o QDD mas não importa. Atenção: a RLS atual de `fin_dotacoes` e dos
catálogos orçamentários libera escrita a quem acessa o módulo financeiro, então `orcamento.importar`
controla a tela e a RPC (e garante o registro em `importacoes`), não a escrita direta nessas tabelas.
Restringir isso é mudança de RLS existente (pendente, exige decisão). O histórico (`importacoes`) é lido por quem acessa o
módulo da importação.

O arquivo do banco (OBN600/CNAB 240) declara `pagamento.conciliar` (ver abaixo).

A planilha de processos de contratação declara `compras.processos.editar` (RPC `importar_processos_planilha`, que
confere também o módulo `compras`). As telas `/compras/processos` e `/compras/processos/:id` exigem o módulo `compras` e
`compras.processos.visualizar` ou `compras.processos.editar`; só `editar` cadastra, edita e registra movimentação
(RLS de `processo_andamentos`). Os dados do processo em `processos_licitatorios` seguem com as policies por módulo
(`compras` ou `contratos`) que já tinham; apertá-las é mudança de RLS existente e fica para decisão própria.

O terceiro, planilha de portarias, declara `gabinete.portarias.importar` — permissão nova do catálogo do módulo
`gabinete` (categoria "Portarias", `action_type` `importar`), criada pela migração
`supabase/migrations/20261015120000_gab_importar_portarias.sql`. A RPC `importar_portarias_planilha` exige perfil
ativo, o módulo `gabinete` e essa permissão (`has_permission_code`; o papel admin passa), senão `42501`. Ter só o
módulo `gabinete` (ver ou editar portarias) não importa, e a permissão sem o módulo também não. RH não importa nesta
versão. Quem importa precisa receber a permissão em `user_modules` (nada é concedido pela migração além do atalho do
papel admin). O botão "Importar planilha" da Central de Portarias só aparece com a permissão; a RPC é quem barra. Detalhes da RPC em [BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md#importar-portarias-importar_portarias_planilha).

### Conciliação bancária e Banco do Brasil (`pagamento.conciliar`)

Permissão nova do catálogo do módulo `financeiro` (categoria "Pagamentos"), criada pela migração
`supabase/migrations/20261011100100_fin_movimentos_bancarios.sql`. Spec:
[`2026-10-11-financeiro-fiplan-banco-design.md`](./superpowers/specs/2026-10-11-financeiro-fiplan-banco-design.md).

- **Quem tem por padrão:** papéis `admin` e `manager` (`role_permissions`), recortados pelo módulo `financeiro`
  como as demais permissões de papel. O papel `user` não recebe; conceda pelo Painel de Permissões ou em
  `user_permissions`.
- **Rota:** `/financeiro/conciliacao` (`ProtectedRoute requiredModule="financeiro" requiredPermissions="pagamento.conciliar"`).
  O item "Conciliação Bancária" do menu lateral (`menu.config.ts`) filtra pela mesma permissão. A rota não está em
  `ROUTE_PERMISSIONS`: a exigência fica só no `App.tsx`.
- **Banco:** as RPCs `importar_arquivo_bancario`, `conciliar_movimento_bancario`, `registrar_remessa_bancaria` e
  `confirmar_remessa_bancaria` exigem perfil ativo, `can_access_module(…, 'financeiro')` e
  `has_permission_code(…, 'pagamento.conciliar')` (erro `42501`). A permissão avulsa sem o módulo não basta.
  `pode_conciliar_pagamentos()` faz a mesma checagem para a tela e para a Edge Function. Também `corrigir_conta_movimento`,
  `obter_remessa_bancaria` e `cancelar_remessa_bancaria` (esta: autor da reserva ou papel admin).
- **Baixa do pagamento (migração `20261011100400`):** marcar `fin_pagamentos` como `pago` (ou gravar
  `data_efetivacao`) deixou de ser possível pela API para qualquer papel, admin inclusive (`42501`): só o retorno do
  banco ou a conciliação bancária baixam, logo, na prática, quem tem `pagamento.conciliar`.
- **Edge Function `bb-api`:** chama `pode_conciliar_pagamentos()` como o próprio usuário antes de usar a service
  role; sem permissão responde `403` (ver [EDGE_FUNCTIONS.md](./EDGE_FUNCTIONS.md#banco-do-brasil-bb-api)).
- **Leitura:** `fin_movimentos_bancarios`, `fin_remessas_bancarias` e `fin_extrato_lancamentos` são lidas por quem
  tem perfil ativo e o módulo `financeiro`, mesmo sem `pagamento.conciliar` (é o que alimenta o histórico bancário
  em `/financeiro/pagamentos/:id`, rota com `orcamento.aprovar`). Ninguém escreve nelas direto pela API.
- **Alteração orçamentária no FIPLAN:** "Confirmar no FIPLAN" em `/financeiro/alteracoes-orcamentarias` usa a RPC
  `confirmar_alteracao_fiplan`, que exige o módulo `financeiro` e `orcamento.aprovar` (não há permissão própria de
  alteração no catálogo). Confirmada, a alteração não muda valor/dotações/tipo/exercício/status nem é excluída pela
  API (admin inclusive). Detalhes das tabelas e RPCs em [BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md).

### Convênios federais (`financeiro.convenios.visualizar`)

- **Rotas:** `/financeiro/convenios` e `/financeiro/convenios/:id` (`ProtectedRoute
  requiredPermissions="financeiro.convenios.visualizar"`); item de menu com a mesma permissão nos dois arquivos de menu.
- **Banco:** `fin_tg_*` com RLS classe `trilha` e `leitura=financeiro.convenios.visualizar`: lê quem tem o módulo
  `financeiro` e a permissão; ninguém escreve pela API (admin inclusive). A carga é só pela RPC `fin_tg_carregar`, que
  só a `service_role` executa (Edge Function `transferegov`, chamada pela rotina diária com segredo próprio).
- **Concessão inicial:** a migração `20261105090000` deu a permissão a quem já tinha `orcamento.visualizar` (papéis,
  usuários avulsos e concessões do módulo). Depois, concede-se pelo painel de permissões como as outras.

### Envio de e-mail e WhatsApp

`admin.envios` (ver a tela `/admin/envios` e o histórico) e `admin.envios.configurar` (editar a
configuração, gravar credenciais e enviar teste), no catálogo do módulo `admin`; admin passa por cima.
Nenhuma das duas vem por padrão de papel: conceda em `user_permissions` a quem administra o envio (as duas juntas: o item de menu filtra por `admin.envios`). A
rota aceita qualquer das duas; a RLS de `config_envio`/`envios_log`, a RPC `salvar_segredo_envio` e a
Edge Function `enviar-notificacao` exigem a mesma permissão.

### Configuração do cliente

`admin.configuracao_cliente` (ver a tela `/admin/configuracao-cliente`), no catálogo do módulo `admin`,
com `action_type` `consultar`, para que nenhuma carga por tipo a conceda ao papel `user`. Gravar exige o papel
admin: a RLS de `dados_oficiais` (classe `publico_admin`) só deixa o admin escrever, e a tela só habilita
o formulário para ele. Leitura de `dados_oficiais` é pública (anon). Ver `docs/CONFIGURACAO_CLIENTE.md`.

### Backup externo (aposentado no P06)

A rota `/admin/backup` saiu do `App.tsx` e do `ROUTE_PERMISSIONS`, junto com a tela, o hook e a Edge Function
`backup-offsite`. O código `admin.backup` continua no catálogo e em `role_permissions` (e no tipo `PermissionCode`)
até a limpeza do P13; hoje não libera nada.

### Workflow: acompanhamento de processos do SEI

Migrações `20261013100000` a `20261013100300` ([BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md#acompanhamento-de-processos-do-sei)).
As seis permissões `workflow.*` agora são cobradas **no banco**, por `has_permission_code`; esconder botão é só UX.
Os papéis padrão dão `workflow.visualizar`, `workflow.criar` e `workflow.tramitar`. `workflow.concluir`,
`workflow.arquivar` e `workflow.admin` entram no catálogo pela migração `20261013100300`, mas nenhum papel as recebe
por padrão: concedem-se por usuário (`user_permissions`). O papel `admin` passa por cima de todas.

| Ação | Permissão | Onde é cobrada |
|---|---|---|
| Ver processo público e abrir `/workflow/processos` | módulo `workflow` **e** `workflow.visualizar` | `wf_pode_ver_processo` (RLS de SELECT) e `ProtectedRoute` |
| Abrir processo | módulo `workflow` **e** `workflow.criar` (a permissão avulsa sem o módulo não abre) | `wf_abrir_processo` |
| Marcar item do checklist, avançar, devolver, corrigir número SEI | `workflow.tramitar` | `wf_marcar_item`, `wf_avancar_etapa`, `wf_devolver_etapa`, `wf_atualizar_numero_sei` |
| Suspender, reativar, concluir | `workflow.concluir` | `wf_suspender`, `wf_reativar`, `wf_concluir` |
| Arquivar | `workflow.arquivar` | `wf_arquivar` |
| Conceder, revogar e listar credenciais (e listar os usuários ativos que podem recebê-las); apagar linhas do processo; escrever nos modelos de fluxo | `workflow.admin` | `wf_conceder_acesso`, `wf_revogar_acesso`, `wf_listar_credenciais`, `wf_listar_usuarios_ativos`; policies `wf_delete`; policies de `processo_modelos*` (junto com o módulo `workflow`) |

- **Escrita só por RPC.** `processos_administrativos`, `movimentacoes_processo`, `despachos`, `documentos_processo`,
  `prazos_processo` e `processo_checklist_respostas` não têm policy de INSERT nem de UPDATE para `authenticated`.
- **Sigilo.** Processo `restrito` ou `sigiloso` só é visto por quem o abriu, por quem tem credencial em
  `acesso_processo_sigiloso` e por quem tem `workflow.admin` (mesmo sem o módulo `workflow`). Processo público exige o
  módulo **e** `workflow.visualizar`: a permissão avulsa sem o módulo não basta. Quem não vê o processo recebe, nas
  RPCs, a mesma mensagem de processo inexistente (`42501`).
- **Níveis de credencial** (`acesso_processo_sigiloso.nivel_acesso`): `leitura`, `tramitacao` e `total`. Em processo
  restrito ou sigiloso, `leitura` **não altera nada**: as RPCs de escrita respondem `42501`. `tramitacao` e `total`
  alteram, mas a permissão da ação continua valendo (a credencial não substitui `workflow.tramitar`, por exemplo).
  Conceder e revogar funcionam em processo de qualquer situação e só para usuário ativo.
- **Telas `/processos/*`** (compras, diárias, convênios, almoxarifado, pagamentos, patrimônio): ver a página exige
  `processos.<tipo>.visualizar` (`ROUTE_PERMISSIONS`); o fluxo (etapas e checklist), "Iniciar processo" e a aba
  "Processos" exigem o módulo `workflow` (a RLS dos modelos) e, respectivamente, `workflow.criar` e
  `workflow.visualizar`. Sem o módulo, a tela pede acesso ("Peça acesso ao módulo Processos para ver o fluxo") em vez
  de dizer que o modelo não existe; sem a permissão, mostra o aviso no lugar do botão ou da lista.
  `/processos/veiculos` só exige `processos.veiculos.visualizar` e mostra "ainda não implantado".
- **Aba Credenciais** do detalhe do processo aparece só com `workflow.admin`; a escolha do usuário lê
  `wf_listar_usuarios_ativos` (só id e nome).
- **Modelos de fluxo**: além da RLS (módulo **e** `workflow.admin` para escrever), o trigger `wf_recusar_etapa_em_uso`
  recusa (`22023`) apagar ou renumerar etapa onde há processo, para qualquer papel.

### Contratos: cadastro, ficha e responsáveis (C1)

Migração `20261104090000_contratos_c1_cadastro.sql` ([BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md#compras-licitações-e-contratos)).
Sem permissão nova: usa `contratos.visualizar`, `contratos.criar` e `contratos.editar`. Decisão do dono em 27/10/2026:
antes, qualquer pessoa com o módulo Compras ou Contratos gravava e apagava contrato e item.

| Ação | Permissão | Onde é cobrada |
|---|---|---|
| Ver a lista, a ficha, os itens, os responsáveis e o histórico | módulo `compras` ou `contratos` (RLS); a rota pede o módulo `contratos` **e** `contratos.visualizar`, `criar` ou `editar` | RLS de SELECT de `contratos`, `itens_contrato` e `contrato_responsaveis`; `ProtectedRoute` de `/contratos/lista` e `/contratos/:id` |
| Cadastrar contrato | `contratos.criar` | RLS de INSERT e gatilho `contratos_conferir_permissao` (`42501`) |
| Alterar contrato | `contratos.editar` (marcar só `controla_passagens` basta `criar` ou `contratos.passagens.editar`; desmarcar pede `editar`) | RLS de UPDATE e gatilho `contratos_conferir_permissao` |
| Apagar contrato | `contratos.editar`, só em rascunho (assinado se marca como rescindido ou encerrado e não volta a rascunho, nem com admin) | RLS de DELETE e gatilho `contratos_conferir_permissao` |
| Incluir e alterar item; designar e encerrar gestor ou fiscal | `contratos.criar` ou `contratos.editar` | RLS de INSERT/UPDATE de `itens_contrato` e `contrato_responsaveis` |
| Apagar item ou designação | `contratos.editar` | RLS de DELETE |
| Buscar servidor para designar | módulo **e** `contratos.criar` ou `contratos.editar` | `contrato_buscar_servidores` (SECURITY DEFINER, só nome, matrícula e cargo; `%` e `_` não são curinga) |
| Importar a planilha de contratos | `contratos.criar` (completar contrato que já existe pede também `editar`) | `contratos_importar_planilha` (SECURITY DEFINER, com os gatilhos de `contratos` valendo) e botão "Importar planilha" |

- O menu e os botões seguem as mesmas permissões (Novo contrato e Importar com `criar`; Editar e Apagar rascunho com
  `editar`), mas quem decide é o banco.

### Contratos: alterações e vencimentos (C2)

Migração `20261115090000_contratos_c2_alteracoes.sql` ([BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md#compras-licitações-e-contratos)).
Sem permissão nova. Decisão do dono em 30/10/2026: alteração muda o valor e o prazo do contrato, então registrar,
corrigir e apagar pedem `contratos.editar` (designar gestor e incluir item continuam com `criar` ou `editar`).

| Ação | Permissão | Onde é cobrada |
|---|---|---|
| Ver a aba Alterações | módulo `compras` ou `contratos` (RLS); a ficha pede o módulo `contratos` **e** `contratos.visualizar`, `criar` ou `editar` | RLS de SELECT de `contrato_alteracoes`; `ProtectedRoute` de `/contratos/:id` |
| Registrar, corrigir ou apagar alteração (aditivo, apostilamento, suspensão, retomada, rescisão, situação anterior) | `contratos.editar` | RLS de INSERT/UPDATE/DELETE de `contrato_alteracoes`; o recálculo do contrato (`contratos_preparar`, `contrato_alteracoes_aplicar`) é SECURITY DEFINER e não passa pelo gatilho de permissão |
| Situação anterior ao sistema pela importação | `contratos.criar` (só no contrato novo da planilha com valor atual diferente do inicial; equivale a digitar o valor atual, como na C1) | `contratos_importar_planilha` (SECURITY DEFINER) |
| Ver a tela Vencimentos | módulo `contratos` **e** `contratos.visualizar`, `criar` ou `editar` | `ProtectedRoute` de `/contratos/vencimentos`; os dados vêm da RLS de `contratos` |
| Registrar a providência do vencimento | `contratos.editar` | RLS de UPDATE e gatilho `contratos_conferir_permissao` (é alteração do contrato); o cadastro não a traz e a data dela é do banco (`contratos_preparar`) |
| Ver "Contratos vencendo" no sino | gestor ou fiscal em exercício do contrato (pelo servidor do perfil), sem precisar do módulo; com o módulo Compras ou Contratos e `contratos.editar`, todos | `contratos_meus_vencimentos` (SECURITY DEFINER, perfil ativo; só nº, objeto resumido, fim e papel); o link para a ficha só aparece para quem tem a rota |

- O valor atual, o fim atual e a situação rescindido/suspenso saem das alterações: não se digitam no cadastro, nem com
  `editar` (`contratos_preparar` recalcula o valor e o fim e recusa a situação sem a alteração, `22023`; a planilha de
  importação também não as aceita).
- Os botões (Registrar alteração, Corrigir, Apagar, Registrar retomada, Providência) só aparecem com `editar`, mas
  quem decide é o banco.

### Contratos: execução financeira (C3)

Migração `20261129090000_contratos_c3_financeiro.sql` ([BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md#compras-licitações-e-contratos)).
Permissão nova `contratos.financeiro` ("Financeiro dos contratos"), dada pela migração a quem já tinha
`contratos.passagens.financeiro`. Decisão do dono em 04/12/2026: a DiCOF e o NuAC registram o atesto (o fiscal assina no
SEI); o próprio fiscal lançando o atesto fica para a C4.

| Ação | Permissão | Onde é cobrada |
|---|---|---|
| Ver as abas Notas fiscais, Empenhos e Medições e o saldo | módulo `compras` ou `contratos` (RLS); a ficha pede o módulo `contratos` **e** `contratos.visualizar`, `criar` ou `editar` | RLS de SELECT; `contrato_empenhos_resumo` e `contrato_documentos_fiplan` conferem o módulo; `ProtectedRoute` de `/contratos/:id` |
| Lançar, corrigir, atestar, liquidar, pagar, cancelar e apagar nota (só recebida se apaga) | `contratos.financeiro` | RLS de `contrato_notas_fiscais` e `contrato_nota_itens`; fluxo e travas no gatilho `contrato_conferir_nota` |
| Ligar e desligar empenho | `contratos.financeiro` | RLS de `contrato_empenhos`; só candidato (serviço ou obra do mesmo fornecedor, credor ou processo; nunca credor servidor) no gatilho |
| Listar empenhos candidatos | módulo **e** `contratos.financeiro` | `contrato_empenhos_candidatos` (SECURITY DEFINER, só nº, exercício, natureza, credor, processo e valores) |
| Lançar e aprovar medição | `contratos.financeiro` ou `contratos.editar` | RLS de `medicoes_contrato` (antes bastava o módulo) |
| Apagar medição (só rascunho) | `contratos.financeiro` | RLS de DELETE e gatilho `contrato_conferir_medicao` |

- O valor executado, o saldo do contrato e a quantidade entregue de cada item são do banco
  (`contrato_recalcular_executado`, SECURITY DEFINER, e as travas `contratos_travar_execucao` e
  `itens_contrato_travar_entregue`): ninguém os grava pela tela, nem com `contratos.editar`.
- Os empenhos ligados pelo Gabinete ao contrato da agência só aparecem nas leituras de Contratos para quem tem uma
  permissão `contratos.passagens.*`.
- Os botões só aparecem com a permissão, mas quem decide é o banco.

### Gabinete: passagens aéreas

Desde a migração `20261110120000_passagens_gabinete.sql` as passagens são do **Gabinete da Presidência**: as telas
ficam em `/gabinete/passagens*` (`requiredModule="gabinete"`) e toda regra abaixo que dizia "módulo `contratos`" aceita
o módulo `gabinete` **ou** `contratos` (RLS das tabelas `passagem_*`, bucket `passagens` e as RPCs estreitas). Os códigos
continuam `contratos.passagens.*` (concessões avulsas e as feitas dentro de um módulo valem como antes); no catálogo eles
passaram ao módulo `gabinete`, então o padrão do papel só os dá a quem tem o módulo Gabinete. O contrato da agência é do
setor de Contratos: quem só tem o Gabinete não lê `contratos` nem `fornecedores` e vê o contrato da agência pela RPC
`passagem_contratos_agencia` (SECURITY DEFINER; nº, objeto, valor, vigência e nome da agência, só dos contratos com
`controla_passagens`, para quem tem `visualizar`, `editar` ou `financeiro`). Cadastrar ou ligar o contrato continua
pedindo `contratos.criar` e o módulo Compras ou Contratos.


Migração `20261031090000_contratos_passagens.sql` ([BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md#compras-licitações-e-contratos)).
Duas permissões novas, concedidas pela migração a todo papel, usuário e módulo que já tinha `contratos.criar`.

| Ação | Permissão | Onde é cobrada |
|---|---|---|
| Ver pedidos, passageiros, trechos, cotações, beneficiários e histórico | módulo `gabinete` ou `contratos` **e** `contratos.passagens.visualizar` ou `contratos.passagens.editar` | RLS de SELECT (`mapa.csv`, classe `permissao`; histórico na classe `trilha` com `leitura=`) e `ProtectedRoute` das três rotas |
| Registrar e editar pedido, passageiro, trecho, cotação e beneficiário; mudar situação | `contratos.passagens.editar` | RLS de INSERT/UPDATE |
| Apagar passageiro, trecho ou cotação | `contratos.passagens.editar`; trecho com localizador não se apaga (`passagem_proteger_emitido`, `42501`) | RLS de DELETE e gatilho |
| Apagar pedido ou beneficiário | ninguém pela API (pedido cancela, beneficiário fica inativo) | `excluir=ninguem` no `mapa.csv` |
| Buscar servidor e listar as viagens dele | módulo `gabinete` ou `contratos` **e** `contratos.passagens.editar` (quem só vê não percorre o RH) | `passagem_buscar_servidores` e `passagem_viagens_servidor` (SECURITY DEFINER, devolvem só nome, matrícula, cargo e as viagens; `%` e `_` da busca não são curinga) |
| Cadastrar o contrato da agência ou ligar um contrato existente às passagens | `contratos.passagens.editar` **e** `contratos.criar` (botão); no banco, cadastrar pede `contratos.criar` e ligar (só `controla_passagens`) pede `contratos.criar` ou `contratos.passagens.editar` (gatilho `contratos_conferir_permissao`, desde a C1) | `PassagensPedidosPage` |

- Quem tem passagens não lê `servidores` nem `instituicoes`: o nome do passageiro e do solicitante é copiado pelo
  gatilho `passagem_copiar_nome` (SECURITY DEFINER), que também confere se a viagem do RH é do servidor e recusa id
  inexistente (não serve de leitura indireta por id).
- A lista de beneficiários traz o CPF inteiro ao navegador de quem lê e o mascara só na tela; levar a lista para uma
  consulta sem CPF fica como melhoria (minimização da LGPD).
- O histórico (`passagem_historico`) só é escrito pelos gatilhos `passagem_registrar_historico` e
  `passagem_registrar_prestacao`.

Prestação de contas (entrega 2, migração `20261101090000_contratos_passagens_prestacao.sql`):

| Ação | Permissão | Onde é cobrada |
|---|---|---|
| Ver a aba Prestação de contas, a tela de Pendências e baixar anexos | módulo `gabinete` ou `contratos` **e** `visualizar` ou `editar` | RLS de `passagem_anexos` (`mapa.csv`), `st_passagens_select` no bucket privado `passagens` (URL assinada de 60 s) e `ProtectedRoute` de `/gabinete/passagens/pendencias` |
| Registrar entrega, dispensa e responsável; enviar e apagar anexo | `contratos.passagens.editar` | RLS de UPDATE/INSERT/DELETE; `st_passagens_insert` (pasta de pedido existente) e `st_passagens_delete`; sem policy de UPDATE no bucket |
| Ver se o relatório da viagem do RH foi apresentado | módulo `gabinete` ou `contratos` **e** `visualizar` ou `editar` | `passagem_relatorio_rh` (SECURITY DEFINER; só `passageiro_id`, situação e data) |
| Mudar o prazo da prestação | papel admin | `module_settings` (classe `catalogo_admin`) |
| Concluir o pedido | `contratos.passagens.editar`, só sem pendência; depois disso a prestação e os anexos ficam travados | gatilhos `passagem_conferir_conclusao` e `passagem_conferir_anexo` |

Faturas e empenhos (entrega 3, migração `20261103090000_contratos_passagens_faturas.sql`), com a permissão nova
`contratos.passagens.financeiro` ("Faturas e empenhos das passagens aéreas", dada pela migração a quem já tinha
`contratos.criar`):

| Ação | Permissão | Onde é cobrada |
|---|---|---|
| Ver faturas, bilhetes da nota, a faturar, saldo e os empenhos ligados | módulo `gabinete` ou `contratos` **e** `visualizar`, `editar` ou `financeiro` | RLS de `passagem_faturas`, `passagem_fatura_itens` e `passagem_contrato_empenhos` (`mapa.csv`); `passagem_empenhos_contrato` (só totais); `ProtectedRoute` de `/gabinete/passagens/faturas` |
| Lançar e editar fatura com os bilhetes; apagar só fatura recebida; mudar a situação pelo fluxo até paga (com a OB) | `contratos.passagens.financeiro` | RLS de INSERT/UPDATE/DELETE; `passagem_salvar_fatura` (SECURITY INVOKER: a RLS vale); gatilhos `passagem_conferir_fatura` e `passagem_conferir_fatura_item` (fluxo, paga travada, bilhete numa nota só, só do mesmo contrato) |
| Listar empenhos candidatos e ligar ou desligar empenho do contrato | `contratos.passagens.financeiro` | `passagem_empenhos_candidatos` (SECURITY DEFINER, contrato da agência); RLS de `passagem_contrato_empenhos` e gatilho `passagem_conferir_ligacao_empenho` (só empenho candidato: elemento 33 ou que aponta para o contrato) |

- Quem tem só `editar` (cuida dos pedidos) não lança fatura: separa quem emite de quem paga.
- `financeiro` sozinha não lê os pedidos nem os bilhetes (essas tabelas seguem com `visualizar` ou `editar`): dê junto
  com `visualizar` para montar a nota.
- Quem tem passagens não lê `fin_empenhos`: o saldo do empenho chega só pelas duas RPCs.

## Enforcement de rota (`ProtectedRoute`)

O componente `src/components/auth/ProtectedRoute.tsx` aplica o controle de acesso
nesta ordem:

1. **Loader** enquanto a sessão carrega (`isLoading`).
2. **Não autenticado** → redireciona para `/auth` (guardando a origem).
3. **Troca de senha obrigatória** (`requiresPasswordChange`) → força
   `/trocar-senha-obrigatoria`.
4. **Módulo não contratado** pela instituição → 404, antes do bypass, valendo também para o
   super admin. O módulo é o `requiredModule` da rota ou, sem ele, o da própria URL
   (`moduloDaRota`, prefixo mais longo de `MODULES_CONFIG.rotas`). Este passo não dá nem tira
   acesso de usuário; só esconde o que a instituição não contratou.
5. **Super admin** → bypass total.
6. **`requiredModule`** → o usuário precisa ter o módulo (`hasPermission(<módulo>)`).
7. **`requiredPermissions`** → basta um dos códigos (`hasAnyPermission`). O código
   granular vem das três fontes acima; ter o módulo `rh` **não** concede `rh.*`.
   Sem acesso, redireciona para `/acesso-negado`.

> **Nota histórica:** até o hardening de usuários, o `ProtectedRoute` estava em
> modo "acesso total" (liberava qualquer autenticado). Ver
> [AUDITORIA_USUARIOS.md](./AUDITORIA_USUARIOS.md).

Camadas complementares:

- O **RLS no Postgres** é a fronteira de segurança real dos dados (independe do
  front). Ver item C2 da auditoria sobre o reforço pendente das tabelas de usuário.
- O **menu** (`menu.config.ts`) é filtrado por permissão — controla o que aparece.

### Permissões nas rotas (P08, 16/10/2026)

- **Módulo pela URL:** antes, só as 48 rotas com `requiredModule` davam 404 para módulo não contratado; nas <!-- numero-datado -->
  outras 152 a URL digitada abria a tela. Agora o passo 4 descobre o módulo pela URL. `MODULES_CONFIG.rotas`
  ganhou `/patrimonio`, `/comunicacao` e `/acesso`, e `findModuleByRoute`/`moduloDaRota` usam o prefixo mais
  longo (`/admin/federacoes` e `/admin/instituicoes` são de `organizacoes`, não de `admin`).
  `src/shared/config/modules.config.test.ts` reprova rota protegida nova que não caia em módulo nem esteja na
  lista de transversais (área do próprio usuário, `/processos`, `/manuais/*` e 4 formulários).
- **Telas que pediam só login** passam a exigir: `/rh/servidores/:id/editar` → `rh.servidores.editar`;
  `/admin/paginas`, `/admin/menu-site`, `/admin/links-uteis` → `admin.config` (gravar continua só para o papel
  admin, pela RLS); `/comunicacao/aniversariantes` → `rh.servidores.visualizar` ou `ascom.gerenciar`; `/ascom` e
  `/comunicacao/calendario` → `comunicacao.visualizar`; `/governanca/relatorio` →
  `governanca.relatorios.visualizar`; `/integridade/codigo-etica`, `/conflito`, `/politica` →
  `integridade.visualizar`; 5 páginas de programas → `programas.visualizar`; 6 formulários →
  `formularios.visualizar`. Pelo catálogo, só as duas primeiras ficam restritas a admin e manager; as demais
  todos os papéis têm, e barram apenas login sem papel. Os itens de menu dessas telas pedem a mesma permissão.
  O manager abre a gestão do portal, mas só o papel admin grava (RLS de `config_paginas_publicas`,
  `config_menu_publico` e `links_uteis`).
- **A URL é comparada como o react-router compara:** sem diferenciar maiúsculas e decodificada, para
  `/Programas/...` ou `/%70rogramas/...` não escaparem do 404 de módulo não contratado.
- **`ROUTE_PERMISSIONS` removido** de `src/types/auth.ts` (84 entradas, nenhuma lida pelo `ProtectedRoute`, 11
  de rotas inexistentes). As menções a ele nas seções acima são registro histórico.
- **D6 confirmada pelo dono (16/10/2026):** fica como a Onda B2 deixou; o papel `user` não grava férias,
  licenças, viagens, ponto nem frequência.

### Login, senha e funções de permissão (P12, 17/10/2026)

- **Login sem pista:** o `AuthContext` mostra "E-mail ou senha inválidos" para qualquer erro de credencial (não
  revela se o e-mail existe ou não foi confirmado); erro de rede tem mensagem própria.
- **Senha mínima de 8 caracteres** ao criar ou trocar (`MeuPerfilPage`, `TrocaSenhaObrigatoriaPage` e a
  redefinição em `AuthPage`); no login a senha só é obrigatória. A regra é de tela: o GoTrue da instância ainda
  precisa exigir o mínimo de 8 e a senha atual na troca (configuração do servidor). `requires_password_change`
  também só é aplicado pela tela (passo 3 acima).
- **Permissões de outro usuário:** `get_user_permission_codes`, `listar_permissoes_usuario`,
  `get_permissions_from_servidor` e `get_user_permissions` respondem pela API só ao próprio usuário ou ao papel
  admin (`42501` nos demais); service role e chamadas internas (policies com `auth.uid()`) continuam.
  `get_chefe_unidade_atual` responde só a quem lê `nomeacoes_chefe_unidade` (módulos `rh` ou `patrimonio`; admin).
  `has_permission_code`, `can_access_module` e `is_admin_user` ainda aceitam o uuid de outro usuário (pendência
  em [AUDITORIA_USUARIOS.md](./AUDITORIA_USUARIOS.md)). Detalhes em [BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md).

### Exemplo: inventário de campo (fase 1)

- Rota `/inventario/campanhas/:id/painel`: `patrimonio.visualizar` no
  `ProtectedRoute`. O modo "Vistoria de Unidade" fica dentro de
  `/patrimonio-mobile`.
- No banco (migração `20261009160000`): ler e gravar a situação das unidades e
  enviar fotos exige o módulo `patrimonio` ou `patrimonio_mobile`. A permissão
  granular `patrimonio.tramitar` (`has_permission_code`) é exigida para apagar
  foto de evidência, para alterar foto de outro autor e para sobrescrever ou
  apagar arquivo no bucket `inventario-evidencias`. Detalhes em
  [BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md).

### Exemplo: patrimônio e unidades (P14, entrega 4)

- Rotas: editar bem e item do almoxarifado exigem `patrimonio.editar` (concedida pela migração
  `20261023100000` a quem já tinha `patrimonio.criar`); listas e detalhes de baixas e movimentações exigem
  `patrimonio.visualizar` (aprovar/concluir seguem com `patrimonio.tramitar`, na tela e na RPC); `/unidades`,
  `/unidades/gestao` e `/unidades/:id` exigem `unidades.visualizar`, relatórios `unidades.relatorios.visualizar`
  e cedência `unidades.cedencias.visualizar`. Botões: nova baixa `patrimonio.criar`, nova movimentação
  `patrimonio.tramitar`, criar/editar unidade e importar KML `unidades.gerenciar`, agenda e termo de cessão
  `unidades.cedencias.gerenciar`.
- No banco: o app de coleta (módulo `patrimonio_mobile`) só lê e cadastra bem, registra coleta, pede baixa e
  movimentação e atualiza a situação da unidade na vistoria; UPDATE de bem exige `patrimonio.editar`, DELETE só
  admin; escrita em `unidades_locais` exige `unidades.gerenciar` e em agenda, termos e documentos de cedência
  `unidades.cedencias.gerenciar`. Valor, data, forma de aquisição e situação do bem só o admin altera (gatilho
  `trg_bens_proteger_colunas`; as funções de baixa e movimentação passam). Detalhes em
  [BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md).

## Rotas públicas

Rotas sob `<PublicPageGuard rota="...">` não exigem login; verificam apenas o
status de publicação/manutenção da rota (tabela `config_paginas_publicas`). Ex.:
`/`, `/transparencia/*`, `/curriculo`, `/cadastrogestores`, `/cadastro-arbitros`,
`/ascom/solicitar`, notícias e galerias públicas.

<!-- doc-links-absent: useMotorFolha.ts, useRHIntegracoes.ts -->
