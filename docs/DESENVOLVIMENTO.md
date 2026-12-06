# Desenvolvimento

## Pré-requisitos

- **Node.js** (LTS) ou **Bun**. O repo tem `bun.lock` e
  `package-lock.json` — prefira **bun** se disponível; senão `npm`.
- Acesso ao projeto **Supabase** (URL + chave anônima) configurado no `.env`.

## Setup

```bash
bun install           # ou: npm install
cp .env .env.local    # se precisar de overrides locais (Vite lê ambos)
bun run dev           # http://localhost:8080 (Vite, ver vite.config.ts)
```

Desde o P12 (17/10/2026), o `xlsx` vem do CDN oficial da SheetJS
(`https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` no `package.json`), não do registro do npm, onde a
última versão é a 0.18.5, com falha de segurança conhecida. O install precisa alcançar `cdn.sheetjs.com`.

Variáveis necessárias (`.env`):

```
VITE_SUPABASE_URL=...
VITE_SUPABASE_PUBLISHABLE_KEY=...   # chave anônima
VITE_SUPABASE_PROJECT_ID=...
```

## Comandos

```bash
bun run dev          # servidor de desenvolvimento
bun run build        # build do sistema (não checa tipos; o typecheck está no gate)
bun run build:site   # build do site institucional (VITE_APP_MODE=site → dist-site/)
bun run build:dev    # build em modo development
bun run lint         # ESLint
bun run test         # testes vitest (src/ e scripts/)
bun run estado       # regenera docs/ESTADO_DO_SISTEMA.md (contagens do sistema)
bun run gate         # gate completo (o mesmo do pre-push e do CI)
bun run preview      # serve o build localmente
```

> **Verificação:** `bash scripts/gate.sh` (guards, testes vitest de `src/` e
> `scripts/`, typecheck, lint, build do sistema e do site). Entre os guards estão o
> do estado do sistema (`npm run estado:checar`: `docs/ESTADO_DO_SISTEMA.md` igual
> ao que o código gera; corrija com `npm run estado`; no push da `main` ele só avisa, para que dois PRs
> que mudam a mesma contagem não travem o deploy, e o próximo PR corrige) e o de número escrito à mão
> nas docs vivas (`npm run check:numeros`; detalhes em `CONTRIBUTING.md`). Antes da PR, confira a documentação que a
> matriz exige com `node scripts/check-docs-matriz.mjs --base origin/main` (é o
> que o `docs-guard` cobra em toda PR, ver `CONTRIBUTING.md`). Quando possível,
> rode `bun run dev` e valide o fluxo no navegador com diferentes perfis.

## Banco de dados

- Migrações em `supabase/migrations/*.sql`. Para mudanças de schema, **crie uma
  migração nova** — não edite migrações antigas.
- Após mudar o schema, **regenere** `src/integrations/supabase/types.ts` antes de abrir o PR, com
  `bash scripts/db/gerar-tipos.sh` (`npm run db:tipos`): gera do replay das migrações num Postgres local
  (pré-requisitos de `scripts/db/validar-migracoes.sh`), não de um banco remoto; `npm run check:tipos` só
  confere. Commite o arquivo no mesmo PR da migração. Esse arquivo é **gerado** — não editar à mão. Detalhes em
  [BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md).
- No mesmo PR, regenere o schema do baseline e classifique tabela nova em `supabase/baseline/rls/mapa.csv`: o CI
  **Banco do zero e RLS** (abaixo) reprova sem isso.
- Edge Functions: ver [EDGE_FUNCTIONS.md](./EDGE_FUNCTIONS.md).

### Aplicação automática das migrações (CI)

O workflow `.github/workflows/migracoes-banco.yml` leva `supabase/migrations/` ao banco de produção
(Supabase self-hosted da VPS), com aprovação do dono (P05):

| Quando | O que faz |
|---|---|
| PR que muda `supabase/migrations/` | sem segredo e sem tocar a produção: confere versões duplicadas e lista no resumo as migrações que o PR traz (avisa se altera ou remove uma já existente). O replay do zero e o teste de RLS são do workflow **Banco do zero e RLS** |
| Merge na `main` | espera o **Banco do zero e RLS** passar no mesmo commit, pede aprovação no ambiente `producao` e, aprovado, simula (`--dry-run`), confere a trava e aplica (`supabase db push`) |
| Manual (`workflow_dispatch` na `main`) | o mesmo do merge; o **Banco do zero e RLS** precisa ter passado no mesmo commit (se o último commit não mexeu no banco, rode antes o **Banco do zero e RLS** à mão na `main`) |

- A CLI do Supabase tem versão fixa (`SUPABASE_CLI_VERSAO` no workflow, instalada do npm); atualize de propósito.
- **O Postgres da VPS não é exposto na internet.** O job abre um túnel SSH até a VPS e fala com o banco
  por ele (mesma premissa do backup). Segredos **só no ambiente `producao`** (ver
  [Ambientes protegidos](#ambientes-protegidos-do-github-segredos-de-produção)), nunca no nível do repositório:

  | Segredo | Conteúdo |
  |---|---|
  | `VPS_SSH_HOST` | endereço da VPS |
  | `VPS_SSH_USER` | usuário só para isto (sem sudo; basta poder abrir túnel) |
  | `VPS_SSH_KEY` | chave privada desse usuário (gere uma só para o CI) |
  | `VPS_SSH_KNOWN_HOSTS` | saída de `ssh-keyscan <host>`: fixa a identidade da VPS |
  | `SUPABASE_DB_SENHA` | senha do papel `postgres` |

  Variável opcional `DB_DESTINO_NA_VPS` (padrão `127.0.0.1:5432`): onde o Postgres escuta, visto de
  dentro da VPS. Sem os segredos o job **falha** (o merge trouxe migração e ela não foi aplicada).
- **Trava:** se houver mais pendentes que `LIMITE_MIGRACOES` (variável do repositório, padrão 10), o job
  falha sem aplicar nada. Isso pega o caso de o banco não reconhecer o histórico (tabela
  `supabase_migrations.schema_migrations` vazia ou divergente), em que o push tentaria rodar centenas de
  migrações antigas. Conserto: marcar como aplicadas as que já estão no banco com
  `supabase migration repair --db-url <url pelo túnel> --status applied <versão>...` (de dentro da VPS ou com o mesmo túnel SSH) e rodar de novo.
- **Fora de ordem:** o push usa `--include-all`, então uma migração com número menor que a última do banco
  (PRs mergeados fora da ordem) também é aplicada, em vez de travar a fila. Ainda assim, numere a migração nova
  depois da última da `main`.
- Por isso toda migração precisa ser segura para rodar sozinha no merge: idempotente quando possível
  (`IF NOT EXISTS`), sem depender de passo manual, com RLS na própria migração.
- **Conferências depois de aplicar** (só no merge): o job falha, com o banco já alterado, se faltar o que uma
  migração só consegue avisar — os 3 triggers `trilha_rh_storage_*` em `storage.objects` (E2) e, desde a E3, os 3
  índices únicos da remessa CNAB e do eSocial e o `BYPASSRLS` do dono de `remessa_integridade()` (detalhes em
  [BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md#integridade-da-remessa-cnab-e-do-esocial--onda-e3-banco)).
- Os tipos não se regeneram depois do merge: o `types.ts` regenerado já vem no PR da migração (ver abaixo).

### Tipos do banco (CI)

O workflow `.github/workflows/tipos-banco.yml` (**Tipos do banco**) roda em PR que muda
`supabase/migrations/`, `src/integrations/supabase/types.ts` ou os scripts do replay/gerador (e no push na
`main`): sobe um Postgres descartável, roda `bash scripts/db/gerar-tipos.sh --checar` e falha se o `types.ts`
commitado difere do que as migrações geram. Não usa segredo.

### Banco do zero e RLS (CI)

O workflow `.github/workflows/banco-rls.yml` (**Banco do zero e RLS**, P04) roda em PR que muda
`supabase/migrations/`, `supabase/baseline/` ou os scripts do replay/teste de RLS (e no push na `main`). Num
Postgres descartável do runner, sem segredo e sem falar com a produção:

1. faz o replay de todas as migrações do zero (`scripts/db/validar-migracoes.sh`) e reprova se algum arquivo falhar;
2. roda `scripts/db/validar-baseline.sh` com `PG_REPLAY` e `EXIGIR_REPLAY=1`: aplica o baseline num banco vazio,
   roda o teste de RLS por persona (`scripts/db/testar-rls.sql`) e exige schema, privilégios e storage idênticos
   ao replay.

O mesmo teste confere a folha contra os vetores comuns com o hrms_brasil (`scripts/db/casos-folha.json`, cópia do
arquivo casos/folha.json do hrms_brasil): `testar-rls.sh` passa o arquivo ao `psql` como variável, e cada caso de INSS e IRRF
precisa dar os mesmos centavos na função do banco. Mudar o arquivo também dispara o workflow. Caso novo nasce no
hrms_brasil e é copiado para cá, sem edição.

Na prática, uma migração nova só fica verde se, no mesmo PR, o schema do baseline for regenerado
(`scripts/db/gerar-baseline.sh`) e toda tabela nova estiver classificada em `supabase/baseline/rls/mapa.csv`
(tabela fora do mapa reprova no teste de RLS). Passo a passo local em
[supabase/baseline/README.md](../supabase/baseline/README.md#verificação); leva menos de um minuto num Postgres local.
O teste de RLS roda no banco do baseline, não no do replay: o replay traz os 74 servidores da migração
`20260110184920` e o teste parte de tabelas vazias. Como o passo 5 exige os dois schemas idênticos, as policies
testadas são as mesmas.

### Fotografia do banco de produção (CI, manual)

O workflow `.github/workflows/fotografia-banco.yml` responde "a produção é o que as migrações dizem?". Só roda
à mão e só na `main`: Actions → **Fotografia do banco** → Run workflow (e aprovar no ambiente `producao`). Usa o
mesmo túnel e os mesmos segredos da tabela acima, mais `FOTO_ARTEFATO_SENHA` (senha do arquivo cifrado, ver abaixo),
todos no ambiente `producao`; sem eles o job falha.

- Monta num Postgres descartável do runner o replay das migrações e o baseline, tira a fotografia da
  **estrutura** de cada um e da produção (`scripts/db/fotografia-schema.sql`: tabelas e RLS, colunas,
  constraints, índices, views, funções com `SECURITY DEFINER`/`search_path`/corpo, `EXECUTE` e privilégios de
  `anon`/`authenticated`, triggers, policies, enums, extensões e buckets) e compara com
  `scripts/db/comparar-fotografias.mjs`.
- **Só leitura na produção:** cada consulta é uma transação única aberta com `set transaction read only` e tempo
  limite. Lê o catálogo, `storage.buckets` (id e público) e as versões de `supabase_migrations.schema_migrations`;
  nenhum dado de tabela. A garantia é o código revisado na `main` (o papel usado é o `postgres`), por isso o job
  recusa outras branches. Falta um papel só leitura próprio para isso (pendência do P01 no ROADMAP).
- **O repositório é público**, e o relatório aponta as falhas reais da produção. Por isso o resumo do job mostra
  só contagens, e o relatório completo sai no artefato `fotografia-banco` como `.7z` cifrado (AES-256, nomes
  cifrados), guardado por 3 dias. Abra com o 7-Zip e a senha de `FOTO_ARTEFATO_SENHA` (crie o segredo com uma
  senha forte e guarde-a no cofre de senhas do time).
- O relatório traz produção × migrações (cada diferença marcada se bate com o baseline, ou seja, correção que só
  existe no baseline), o histórico de migrações (aplicadas × arquivos do repositório) e baseline × migrações.
  Se uma migração falhar no replay, a fotografia sai mesmo assim, com aviso e o `replay-resumo.tsv`.
- Localmente: `bash scripts/db/fotografia-banco.sh` (pré-requisitos de `validar-migracoes.sh`; apaga e recria
  os bancos `idjuv_foto_replay` e `idjuv_foto_baseline`). Com `FOTO_PROD_URL=<url sem senha>` e
  `FOTO_PROD_SENHA` compara também com esse banco.

## Como adicionar uma feature (receita)

1. **Tipos** — `src/types/<dominio>.ts`.
2. **Dados** — hook em `src/hooks/use<Dominio>.ts` (React Query + `supabase`).
   Se precisar de schema novo: migração + regenerar tipos.
3. **UI** — componentes em `src/components/<dominio>/` (shadcn/ui + Tailwind).
4. **Página** — `src/pages/<dominio>/<Nome>Page.tsx`.
5. **Rota** — importar a page e registrar a `<Route>` no bloco do módulo em
   `src/App.tsx`, com o guard apropriado (`PublicPageGuard` ou `ProtectedRoute`).
6. **Menu/módulo** — item em `src/config/menu.config.ts`; módulo novo em
   `src/shared/config/modules.config.ts`.
7. **Permissões** — `requiredPermissions` no `ProtectedRoute` da rota (`src/App.tsx`), a mesma no item de
   menu e, se o caminho for de módulo novo, a rota em `MODULES_CONFIG.rotas` (`modules.config.ts`).
8. **Verificar** — `bash scripts/gate.sh` (`npm run gate`).

Rota do **site institucional** (portal público) vai em `src/AppSite.tsx`, entrada `src/main-site.tsx`, e o
caminho precisa estar em `ROTAS_DO_SITE` (`src/core/modo-app.ts`); rota do sistema vai em `src/App.tsx`.

## Ambiente de desenvolvimento em nuvem (Claude Code na web)

Sessões do Claude Code na nuvem clonam o repo num container novo. O hook
`.claude/hooks/session-start.sh` (registrado em `.claude/settings.json`) prepara o
ambiente sozinho:

1. instala as dependências (`npm install --no-package-lock`) — lint, typecheck,
   build e `npm run gate` funcionam sem configuração nenhuma;
2. se o ambiente de nuvem tiver `VITE_SUPABASE_URL` e
   `VITE_SUPABASE_PUBLISHABLE_KEY` (e opcionalmente `VITE_SUPABASE_PROJECT_ID`,
   `VITE_TENANT_SLUG`), grava o `.env` (gitignored) para `npm run dev` conectar
   no Supabase;
3. imprime um resumo do ambiente para o Claude.

Para o app rodar de verdade na nuvem, cadastre essas variáveis nas
**configurações do ambiente** do Claude Code na web (variáveis de ambiente do
environment). Só valores públicos: a publishable key é a chave anônima
protegida por RLS. **Nunca** coloque a service role key ali nem no `.env` do
front. Use um Supabase de **desenvolvimento**, não o de produção. Com instância
**self-hosted** (caso do IDJUV, na VPS do cliente), `VITE_SUPABASE_URL` é a URL
dessa instância, a publishable key é a `anon key` dela e `VITE_SUPABASE_PROJECT_ID`
pode ficar vazio; branches do Supabase só existem na nuvem oficial, então o
ambiente de dev é uma segunda instância ou um `supabase start` local.

Gerador de prompts para o dia a dia: [`prompts/README.md`](../prompts/README.md)
(`/prompt`, `/pendencias`, `/finalizar`).

## Convenções

- Idioma do domínio: **português** (nomes, comentários, labels).
- Imports com alias `@/...`. Páginas `*Page.tsx`; hooks `use<Dominio>`.
- Combine com o estilo do arquivo vizinho. Veja [GUIA_FRONTEND.md](./GUIA_FRONTEND.md).

## Fluxo Git

- **Não** faça commit direto na `main`. Trabalhe em uma branch
  (`claude/<descricao>` ou `feature/<descricao>`).
- Commits descritivos. Push: `git push -u origin <branch>`.
- Abra **Pull Request** (draft) para revisão antes do merge.
- Repositório: `twosulucoes/idjuv-governa-hub`.

## Diffs focados

- Mantenha alterações **focadas**; evite reformatações massivas sem necessidade.
- Faça `git pull` antes de começar e antes de dar push.

## Deploy

A **VPS é a única produção**: o sistema em `app.idjuv.online` (build `MODO=sistema`), o site institucional
em `idjuv.online` (build `MODO=site`) e o Supabase self-hosted (`bd.idjuv.online`). O front é publicado pelo
CI: pelo Coolify quando a variável `COOLIFY_APP_UUID` existe ([Publicação pelo Coolify](#publicação-pelo-coolify)),
senão por `rsync` para o nginx. A Vercel foi desligada em 2026-10-09 para não existir um segundo site com outra
versão ou outro banco. Não há prévia por PR: teste local com `bun run dev`.

### Ambientes protegidos do GitHub (segredos de produção)

O repositório é público e qualquer PR pode alterar um workflow. Segredo guardado no nível do repositório
(Settings → Secrets and variables → Actions → Repository secrets) fica ao alcance de um PR de branch do próprio
repositório. Por isso, desde o P05, todo segredo de produção mora num **ambiente** (Settings → Environments), que só
libera os segredos para jobs da branch `main`:

| Ambiente | Regras | Segredos | Usado por |
|---|---|---|---|
| `producao` | *Required reviewers*: o dono; *Deployment branches*: só `main`; marcar *Prevent self-review* só se houver outro aprovador | `VPS_SSH_HOST`, `VPS_SSH_USER`, `VPS_SSH_KEY`, `VPS_SSH_KNOWN_HOSTS`, `SUPABASE_DB_SENHA`, `FOTO_ARTEFATO_SENHA`, `VPS_FUNCOES_USER`, `VPS_FUNCOES_KEY` | Migrações do banco (aplicar), Fotografia do banco, Deploy das Edge Functions |
| `deploy-front` | *Deployment branches*: só `main` (sem aprovação: o front sobe a cada merge) | `VPS_SSH_HOST`, `VPS_SSH_KNOWN_HOSTS`, `VPS_DEPLOY_USER`, `VPS_DEPLOY_KEY` | Deploy do front |
| `backup` | *Deployment branches*: só `main` (sem aprovação: o teste é agendado) | `BACKUP_RCLONE_CONF`, `BACKUP_RCLONE_REMOTE`, `BACKUP_AGE_KEY` | Teste de restauração do backup e Vigia do backup ([BACKUP.md](./BACKUP.md)) |

Passo a passo (uma vez, por quem administra o repositório):

1. Settings → Environments → **New environment** → nome exato da tabela.
2. Em *Deployment branches and tags*, escolher **Selected branches and tags** e adicionar a regra `main`.
3. Só no `producao`: marcar **Required reviewers** e adicionar o aprovador.
4. Em *Environment secrets*, recriar cada segredo da tabela com o mesmo nome e valor (o GitHub não mostra o valor
   antigo; use o que está no cofre de senhas, ou gere uma chave nova e troque na VPS).
5. Depois que os três ambientes estiverem prontos, apagar os mesmos segredos em **Repository secrets** (e conferir que
   não há segredos da organização com os mesmos nomes). Enquanto existirem lá, continuam ao alcance de PRs.
6. Recomendado: Settings → Actions → General → *Fork pull request workflows from outside collaborators* →
   **Require approval for all outside collaborators**.

Um job que cita um ambiente inexistente faz o GitHub criá-lo **sem regra nenhuma**: crie os ambientes antes do
primeiro merge que precise deles, ou confira as regras logo depois. Variáveis (`vars.*`) continuam no nível do
repositório: são públicas por natureza.

### Deploy do front (CI)

O workflow `.github/workflows/deploy-front.yml` roda a cada merge na `main` (e manualmente por
`workflow_dispatch`):

1. Job `esperar` (sem segredo): exige o **Quality Gates** (`scripts/gate.sh`) verde no mesmo commit e, se o
   commit traz migração, o workflow de migrações do mesmo commit terminado com sucesso, aprovação incluída (o front
   novo nunca chega antes do schema). Commit sem migração exige a execução mais recente das migrações na `main`
   com sucesso (de um commit anterior a este): migração recusada ou com falha segura também os merges seguintes, até
   alguém rodar as migrações de novo. Espera até 5h30; se a aprovação vier depois disso, rode **Deploy do front** à mão.
   Execuções de PR nunca contam nessa espera (nem de fork com branch chamada `main`).
2. Faz o build com as variáveis do repositório e confere que o bundle aponta para `VITE_SUPABASE_URL`.
3. Copia por `rsync` para a pasta do nginx: primeiro os arquivos com hash (`assets/`), depois
   os pontos de entrada (index, service worker do PWA e manifest). Quem está com o sistema aberto
   não quebra; assets antigos são apagados depois de `DIAS_ASSETS_ANTIGOS` dias (padrão 14).
   O `rsync` não apaga nada no destino: arquivo retirado de `public/` continua no ar até alguém
   apagá-lo. Por isso o workflow apaga explicitamente os retirados por vazamento
   (data/cargos.json e data/cargos.csv, que publicavam a indicação dos ocupantes); ao retirar outro
   arquivo sensível de `public/`, acrescente-o a essa lista.
4. Se `VPS_APP_DIR` existir, copia o mesmo build para a pasta do `app.idjuv.online` (sistema interno; por ora cópia completa do site, com `noindex` no nginx). Sem a variável o passo é ignorado.
5. Se `VPS_SITE_DIR` existir, faz também o **build `site`** (`npm run build:site` → `dist-site/`: só as páginas do site institucional, sem PWA e sem o sistema interno; `scripts/check-bundle-site.mjs` reprova vazamento) e publica na pasta do site. Endereços do sistema e do site vêm de `VITE_APP_URL` e `VITE_SITE_URL`, nunca do código.
6. Confere que `FRONT_URL` serve o build novo e que data/cargos.json não está mais no ar.

Configuração: segredos **só no ambiente `deploy-front`** (ver
[Ambientes protegidos](#ambientes-protegidos-do-github-segredos-de-produção)); variáveis em Settings → Secrets and
variables → Actions → Variables (valores públicos):

| Tipo | Nome | Conteúdo |
|---|---|---|
| Segredo (ambiente `deploy-front`) | `VPS_SSH_HOST`, `VPS_SSH_KNOWN_HOSTS` | os mesmos das migrações |
| Segredo (ambiente `deploy-front`) | `VPS_DEPLOY_USER` | usuário só para o deploy, dono apenas da pasta do site (sem sudo) |
| Segredo (ambiente `deploy-front`) | `VPS_DEPLOY_KEY` | chave privada desse usuário (gere uma só para o CI) |
| Variável | `VPS_FRONT_DIR` | pasta que o nginx serve (ex.: `/var/www/idjuv`) |
| Variável | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_PROJECT_ID`, `VITE_TENANT_SLUG` | os mesmos do `.env` de produção (valores públicos; a chave é a anon) |
| Variável (opcional) | `VPS_SITE_DIR`, `VITE_APP_URL`, `VITE_SITE_URL` | pasta do build `site` (`/var/www/idjuv-site`) e os endereços do sistema (`https://app.idjuv.online`) e do site (`https://idjuv.online`). `VITE_APP_URL` também vale no build do sistema: aberto por esse host, `/` vai direto para `/sistema` (logado) ou `/auth`, em vez da home pública; sem a variável nada redireciona |
| Variável (opcional) | `VPS_APP_DIR` | pasta que o nginx do `app.idjuv.online` serve (`/var/www/idjuv-app`, dono do usuário de deploy) |
| Variável (opcional) | `FRONT_URL`, `DIAS_ASSETS_ANTIGOS` | padrão `https://idjuv.online` e `14` |

Sem a configuração o job **falha** e não publica. O nginx precisa do fallback de SPA
(`try_files $uri $uri/ /index.html;`); recomenda-se `Cache-Control: no-cache` no index e no
service worker e cache longo em `/assets/`.

O service worker do PWA guarda só os arquivos do build: desde o P12, a regra de cache das respostas da API do
Supabase (`supabase-cache`) saiu do `vite.config.ts`, e o `src/main.tsx` apaga esse cache nos aparelhos que já o
tinham (as respostas da API, com dados do usuário, deixam de ficar guardadas no aparelho).

#### Cabeçalhos de segurança (nginx)

`deploy/nginx/cabecalhos-seguranca.conf` (P12) versiona a CSP (fontes do Google, imagens `https:`/`data:`/`blob:`,
`connect-src` para o host do banco + `wss` + `brasilapi.com.br`, worker `blob:`, `frame-ancestors 'none'`,
`object-src 'none'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy` e
`Permissions-Policy` (câmera e geolocalização só do próprio site). O CI **não** aplica esse arquivo: o dono inclui
à mão, com `include /caminho/para/deploy/nginx/cabecalhos-seguranca.conf;`, dentro do `server { }` de cada site que
serve o build (ou o equivalente no Traefik), e também em todo `location` que tenha `add_header` próprio (o nginx não
herda os cabeçalhos nesse caso). O host do banco no arquivo é o de `VITE_SUPABASE_URL` da produção atual: em outra
instalação, troque pelos valores do `.env` dela. Recurso externo novo no app (fonte, API, mapa) exige ajustar a CSP
na mesma PR. A impressão de etiquetas de patrimônio não usa mais script inline, para funcionar com essa CSP.

#### Publicação pelo Coolify

Com a variável `COOLIFY_APP_UUID`, o job `deploy-coolify` substitui o `deploy` (rsync): depois da mesma espera
pelo gate e pelas migrações, `scripts/ci/deploy-coolify.sh` pede o deploy ao Coolify pela API e espera terminar.
O Coolify baixa a `main` pelo GitHub App e builda com o `Dockerfile` da raiz (nginx com fallback de SPA, cache e
os cabeçalhos de `deploy/nginx/cabecalhos-seguranca.conf`); domínio e HTTPS ficam no Traefik do Coolify.

- Dois apps no Coolify (projeto `idjuv`), mesmo repositório: **sistema** (build arg `MODO=sistema`,
  `app.idjuv.online`) e **site** (`MODO=site`, `idjuv.online`). Variáveis `VITE_*` de cada app como
  *Build Variable*. Deploy automático por push **desligado** nos dois: quem dispara é o workflow, para o front
  nunca subir antes da migração de que depende.
- No site, endereço que ele não serve (favorito antigo, link de "esqueci a senha" que o Auth manda para o
  `SITE_URL`) vai para o mesmo caminho no `VITE_APP_URL`, com query e hash (`destinoForaDoSite` em
  `src/core/modo-app.ts`); o resto continua 404.
- GitHub: `COOLIFY_APP_UUID` como variável **do repositório** (Settings → Secrets and variables → Actions →
  Variables). O `if` dos jobs que escolhe Coolify ou rsync é avaliado antes do ambiente, e variável só do ambiente
  não aparece ali: o rsync roda no lugar. No ambiente `deploy-front` (ou no repositório): variáveis `COOLIFY_URL`,
  `COOLIFY_SITE_UUID`, `FRONT_URL` e `VITE_SITE_URL`; segredo `COOLIFY_TOKEN` (Coolify → Keys & Tokens → API
  tokens, permissão de deploy).
- Domínios no Coolify: `app.idjuv.online` (sistema) e `idjuv.online`/`www` (site), com labels do Traefik editáveis
  (*Container labels → Label management* fora do automático) e `priority=1000` nos roteadores desses domínios, para
  passarem na frente da rota antiga do proxy da VPS. Para voltar ao servidor antigo, tire os domínios dos apps.
- O `Dockerfile` troca, na CSP de `deploy/nginx/cabecalhos-seguranca.conf`, o host do banco pelo de
  `VITE_SUPABASE_URL` do build: o mesmo `Dockerfile` serve a produção e o **ambiente de teste** (ambiente `teste` do
  projeto `idjuv` no Coolify, com Supabase próprio e dados fictícios; [NOVO_BANCO.md](./NOVO_BANCO.md#9-ambiente-de-teste-com-dados-fictícios)).
  O app de teste não entra no `deploy-front.yml`: é publicado pelo próprio Coolify.
- Sem `COOLIFY_APP_UUID` nada muda: segue o rsync descrito acima.

### Deploy das Edge Functions (CI)

O workflow `.github/workflows/deploy-funcoes.yml` roda a cada merge na `main` que muda `supabase/functions/**` (e
manualmente por `workflow_dispatch`). O job `esperar` é igual ao do front (gate verde e migrações); o job `publicar`
roda no ambiente `producao` (aprovação do dono), copia `supabase/functions/` por `rsync --delete` para a pasta que o
container de Edge Functions lê (sem tocar em `main/`), reinicia o container e confere que o runtime voltou, que cada
função sobe e que a pasta da VPS ficou igual ao repositório. Sem a configuração o job **falha**. Preparação da VPS,
segredos e variáveis: [EDGE_FUNCTIONS.md](./EDGE_FUNCTIONS.md#publicação-pelo-ci). Ninguém publica função à mão.

### Convênios federais (Transferegov, CI diário)

O workflow `.github/workflows/transferegov.yml` roda todo dia às 13:00 UTC (09:00 em Boa Vista) e à mão
(`workflow_dispatch`), só na `main`, no ambiente `transferegov`. Ele roda `node scripts/transferegov/sincronizar.mjs`:
baixa os CSV do Transferegov, guarda só o que é do CNPJ da instituição e manda para a Edge Function `transferegov`
(segredo `TRANSFEREGOV_TOKEN` no cabeçalho). O log é público: só saem contagens. Sem configuração o job **falha** com a
explicação. Configuração (uma vez): [INTEGRACOES_EXTERNAS.md](./INTEGRACOES_EXTERNAS.md) §4.5. Teste local sem gravar:
`node scripts/transferegov/sincronizar.mjs --cnpj <14 dígitos> --saida /tmp/carga.json`.

### Prazos de processos por e-mail (CI diário)

O workflow `.github/workflows/processos-prazos-email.yml` roda todo dia às 11:00 UTC (07:00 em Boa Vista) e à mão
(`workflow_dispatch`, com a opção "simular"), só na `main`, no ambiente `rotinas`. Ele chama a Edge Function
`processos-prazos-email` (segredo `ROTINAS_TOKEN` no cabeçalho), que manda ao responsável o e-mail dos prazos do dia.
O log é público: só saem contagens. Sem configuração o job **falha** com a explicação; e-mail que falha também
reprova o job. Configuração: [EDGE_FUNCTIONS.md](./EDGE_FUNCTIONS.md#prazos-de-processos-por-e-mail-processos-prazos-email).

- **Backend / Edge Functions**: Supabase self-hosted da VPS; migrações e funções pelo CI (seções acima).
