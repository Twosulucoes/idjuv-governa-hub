# Guia do Front-end

## Estrutura de `src/`

```
src/
├── App.tsx                # Providers + rotas do sistema
├── main.tsx               # Bootstrap do sistema + registro do PWA
├── AppSite.tsx            # Rotas do site institucional (build `site`)
├── main-site.tsx          # Bootstrap do site
├── core/                  # tenant/ (perfil da instituição) + modo-app.ts (sistema × site)
├── pages/                 # páginas por domínio (rh/, financeiro/, admin/, ...)
├── components/            # componentes
│   ├── ui/                # shadcn/ui (base — evitar editar à toa)
│   ├── auth/, layout/, menu/, navigation/, public/
│   └── <dominio>/         # rh/, financeiro/, inventario/, folha/, cms/, ...
├── hooks/                 # hooks use<Dominio> (camada de dados)
├── contexts/              # AuthContext, MenuContext
├── config/                # menu.config.ts, module-menus.config.ts, segadFieldsConfig.ts
├── shared/config/         # modules.config.ts (fonte da verdade dos módulos)
├── types/                 # tipos de domínio (auth, rh, folha, financeiro, ...)
├── lib/                   # cálculos + geradores (PDF/CNAB/eSocial) + utils
├── export/                # exportCSV.ts, exportExcel.ts
└── integrations/supabase/ # client.ts (gerado), types.ts (gerado)
```

Contagens de páginas, componentes e hooks: [ESTADO_DO_SISTEMA.md](./ESTADO_DO_SISTEMA.md).

Alias de import: **`@` → `src/`** (use `@/...`, não caminhos relativos longos).

## Hooks (camada de dados)

Toda leitura/escrita no Supabase passa por um hook `use<Coisa>` (React Query +
`supabase`). Categorias:

- **Dashboards**: `use<Modulo>DashboardStats` (Admin, RH, Financeiro, Patrimônio,
  Compras, Contratos, Comunicação, Governança, Integridade, Programas,
  Transparência, Workflow, Gestores Escolares).
- **Governança**: `useRelatorioGovernanca` (relatório anual do exercício escolhido: checklists de conformidade,
  processos da matriz RACI, riscos, plano de tratamento, avaliações de controle e, só com `integridade.gerenciar`,
  a contagem de denúncias por situação; seção sem registro vem vazia, sem número de exemplo), `useMatrizRaci`
  (papéis, processos e atribuições de `matriz_raci_*`), `useEstruturaOrganizacional` (em `useOrganograma.ts`).
- **Transparência**: `useResumoQuadroCargos` (em `useTransparenciaCargos.ts`; total, custo e divisão por diretoria do
  quadro, calculados em `src/lib/quadroCargos.ts` a partir da RPC pública `transparencia_cargos_publicos`) e
  `usePrazosLai` (prazos de `prazos_lai`; sem linha, o padrão legal de `src/lib/prazosLai.ts`).
- **RH / folha**: `useServidorCompleto`, `useServidoresPorUnidade`,
  `useVinculosServidor`, `useGestaoLotacao`,
  `useDesignacoes`, `useComissoes` (comissões e membros), `useFrequencia`, `useFrequenciaPacotes`,
  `useParametrizacoesFrequencia`, `useGerarFrequenciaPDF`, `useFolhaPagamento`,
  `useFolhaCalculos`, `useFechamentoFolha`, `useAtosRemuneratorios` (atos que mudam valores da folha e a RPC
  `aplicar_ato_remuneratorio`), `useContracheque`,
  `useRelatorios`, `usePortarias`, `usePreCadastro`, `useDesignacoesChefiaUnidade` (designação de chefia de
  unidade local, na ficha do servidor: registro e edição do ciclo do ato no SEI).
- **Financeiro**: `useFinanceiro` (inclui `useResumoOrcamentario`, `useUltimaImportacaoQdd`,
  `useCriarSolicitacao`, `useCriarContaBancaria`), `useAlteracoesOrcamentarias` (inclui
  `useConfirmarAlteracaoFiplan`), `useSubEmpenhos`, `useRestosAPagar`,
  `useConciliacaoBancaria` (movimentos dos arquivos do banco, conciliação manual, reenvio Gestão MAX, detalhe do
  pagamento e chamadas à Edge Function `bb-api`: `useStatusBB`, `useValidarContaBB`, `useImportarExtratoBB`).
  Tipos da conciliação em `src/types/conciliacaoBancaria.ts`.
  `useConciliacaoMensal` (`useConciliacoesMensais`, `useMesConciliacao`, `useSalvarConciliacaoMensal`,
  `useReabrirConciliacaoMensal`): aba "Fechamento mensal" da Conciliação (quadro da SEFAZ); leitura do FIP630,
  FIP103 e OFX e o casamento em `src/lib/conciliacao/` (testes em `conciliacao.test.ts`).
  `useConveniosFederais` (`useConveniosFederais`, `useConvenioFederal`, `useMovimentosConvenioFederal`,
  `useUltimaSincronizacaoTransferegov`): espelho do Transferegov, só leitura (`/financeiro/convenios`); alertas de
  prazo, espelho desatualizado e rótulos em `src/lib/financeiro/conveniosFederais.ts` (testes vitest).
  `useDiariasFiplan` (`useDiariasFiplan`, `useUltimaImportacaoDiarias`, `useDiariasFiplanDoServidor`,
  `useDiariasPagasPorViagem`): diárias do FIP 002, só leitura (`/financeiro/diarias`, a aba Viagens da ficha do servidor
  e o selo "Paga no FIPLAN" em `/rh/viagens`); prazo de 10 dias da prestação de contas e
  totais em `src/lib/financeiro/diariasFiplan.ts` (testes vitest).
  `useFavorecidos` (`useFavorecidos`, `useSalvarFavorecido`): favorecidos da tela Financeiro → Favorecidos (tabela
  `fornecedores`); agência e conta validadas por `src/lib/bancario/favorecido.ts`, com a regra da remessa OBN600.
- **Compras:** `usePca` (`usePcaPlanos`, `usePcaPlano`, `useCriarPcaPlano`, `usePcaTetos`, `useSalvarPcaTeto`,
  `useUsarQddPca`, `usePcaItens`, `useSalvarPcaItem`, `useExcluirPcaItem`, `useClassificadoresPca`, `useBuscarCatalogo`,
  `useItensDoPdm`, `useSincronizarCatalogo`): telas `/compras/pca` e `/compras/pca/:exercicio` (componentes em
  `src/components/compras/pca/`). Orçamento por ação × fonte em `src/lib/pca/orcamento.ts` e leitura de número
  digitado em `src/lib/pca/numero.ts` (testes vitest). Itens de um PDM e a atualização do catálogo passam pela Edge
  Function `catalogo-compras`.
  `usePesquisaPrecos` (`usePesquisasPrecos`, `usePesquisaPrecos`, `useItensPesquisa`, `useSalvarPesquisa`,
  `useSituacaoPesquisa`, `useSalvarItemPesquisa`, `useExcluirItemPesquisa`, `useIncluirAmostras`, `useAlterarAmostra`,
  `useExcluirAmostra`, e as buscas `buscarPrecosComprasGov`, `buscarCompraPncp`, `buscarResultadosPncp`; na entrega 2,
  `buscarPrecosPncp`, `useSugestaoCatalogo`, `useSalvarItensPesquisa`, `useItensPcaDoSei`, `usePcaDosItens` e
  `useLevarAoPca`): telas `/compras/pesquisa-precos` e `/compras/pesquisa-precos/:id` (componentes em
  `src/components/compras/pesquisa-precos/`: um botão "Buscar preços" por item, com `BuscarPrecosDialog`, que sugere o
  código do catálogo pelo nome e junta Compras.gov.br e PNCP numa lista com os preços já marcados; "Adicionar outro
  preço" para o edital do PNCP pelo link e o lançamento à mão; `ColarItensDialog` para a tabela de itens do TR, lida em
  `src/lib/compras/itensColados.ts`; `ImportarPcaDialog` para os itens do PCA do mesmo processo SEI).
  Saneamento, CV, método, prazos, unidade equivalente, preços pré-marcados e comparação com a ata em
  `src/lib/compras/pesquisaPrecos.ts`; relatório, formatação e texto de apoio da
  nota técnica em `src/lib/compras/relatorioPesquisaPrecos.ts` (testes vitest). As buscas passam pela Edge Function
  `pesquisa-precos`.
  `useProcessosContratacao` (`useProcessos`, `useProcesso`, `useSalvarProcesso`, `useAndamentos`, `useNovaMovimentacao`,
  `useEmpenhosDosProcessos`, `somarEmpenhado`): telas `/compras/processos` e `/compras/processos/:id` (componentes em
  `src/components/compras/processos/`; etapas e formas em `src/types/processos.ts`). A planilha de acompanhamento
  entra pelo importador `processos_planilha` (abas "Processos" e "Andamento"; leitor em `lerAbas` de
  `src/lib/importacao/planilha.ts`), aberto pelo botão "Importar planilha" da lista ou pela Central.
  Prazos dos processos (P3): `src/hooks/useProcessoPrazos.ts` (`usePrazosDoProcesso`, `useRemarcacoesDoProcesso`,
  `useTiposPrazo`, `useNovoPrazo`, `useAlterarPrazo`, `useSalvarTiposPrazo`, `useProximosPrazos`, `useMeusPrazos` e
  `invalidarPrazos`), regras e textos em `src/lib/compras/prazos.ts` (testes vitest). Usados pela aba Prazos da ficha
  (`ProcessoPrazosTab`, `PrazoDialog`), pela lista, pelo sino e pelo pop-up `PrazosVencidosDialog`
  (`src/components/avisos/`, montado no `ModuleHeader`, uma vez por entrada).
- **Emendas parlamentares** (`src/hooks/useEmendas.ts`: `useEmendas`, `useEmpenhosDeEmendas`, `useSalvarEmenda`,
  `useDesativarEmenda`, `useDefinirEmendaEmpenho`): tela `/financeiro/emendas` (`EmendaFormDialog` em
  `src/components/financeiro/`) e o cartão "Emenda do empenho" no detalhe do empenho. Origem da dotação (comum ou
  emenda pelo IDU), agrupamento do QDD por natureza e saldo de cada emenda em `src/lib/financeiro/origemDotacao.ts`
  (testes vitest).
- **Gabinete (passagens aéreas; até a migração `20261110120000` ficavam em Contratos):** `usePassagens` (`usePedidos`, `usePedido`, `useHistoricoPedido`, `useSalvarPedido`,
  `useMudarSituacao`, `useSalvarPassageiro`, `useRemoverPassageiro`, `useSalvarTrecho`, `useAlterarTrecho`,
  `useRemoverTrecho`, `useSalvarCotacao`, `useRemoverCotacao`, `useEscolherCotacao`, `useBeneficiarios`,
  `useSalvarBeneficiario`, `useBuscarServidores`, `useViagensServidor`, `useContratosPassagens`,
  `useOutrosContratos`, `useMarcarContratoPassagens`, `useFornecedoresContrato`, `useCadastrarContrato`; o saldo só olha
  contratos com `controla_passagens`): telas `/gabinete/passagens*` em `src/pages/gabinete/` (componentes continuam em
  `src/components/contratos/passagens/`; tipos e rótulos em `src/types/passagens.ts`). Valor do trecho, saldo do
  contrato, fluxo de situações e máscara de CPF em `src/lib/passagens/regras.ts` (testes vitest). A busca de servidor
  usa a RPC `passagem_buscar_servidores`, que devolve só nome, matrícula e cargo. Prestação de contas (entrega 2):
  `usePrazoPrestacao`, `useSalvarPrazoPrestacao`, `useRelatorioRh`, `useSalvarPrestacaoPassageiro`,
  `useSalvarPrestacaoPedido`, `usePedidosParaPendencias`, `useAnexosPedido`, `useEnviarAnexo`, `useRemoverAnexo` e
  `abrirAnexo` (bucket privado `passagens`, URL assinada de 60 s por `abrirArquivoPrivado`); retorno, vencimento, atraso e
  pendências por modo em `src/lib/passagens/prestacao.ts` (vitest). Aba em `PrestacaoTab.tsx`; tela
  `PassagensPendenciasPage`. Faturas e empenhos (entrega 3): `usePassagensFaturas` (`useBilhetesContrato`,
  `useFaturas` e `buscarBilhetesPeriodo` (paginados com `buscarTodasPaginas`), `useFaturasDosTrechos`,
  `useSalvarFatura` (RPC `passagem_salvar_fatura`: nota e bilhetes numa transação só), `useMudarSituacaoFatura` (falha
  se nenhuma linha mudou), `useEmpenhosContrato`, `useEmpenhosCandidatos` (por exercício) e `useLigarEmpenho`); conferência da nota, a faturar (30 dias), saldo do
  contrato e empenho por exercício em `src/lib/passagens/faturas.ts` e linhas das planilhas em
  `src/lib/passagens/planilhas.ts` (vitest). Tela `PassagensFaturasPage`; diálogos `FaturaDialog`,
  `SituacaoFaturaDialog`, `PlanilhaPassagensDialog`; aba `EmpenhosContratoTab`.
- **Contratos (entrega C1):** `useContratos` (`useContratosLista` (até `LIMITE_LISTA`, com contratado, setor e
  responsáveis), `useContrato`, `useSalvarContrato`, `useExcluirContrato` (só rascunho), `useProcessosContratacao`,
  `useContratados`, `useCadastrarContratado`, `useItensContrato`, `useSalvarItem`, `useExcluirItem`,
  `useResponsaveisContrato`, `useBuscarServidoresContrato` (RPC `contrato_buscar_servidores`: só nome, matrícula e
  cargo), `useDesignarResponsavel`, `useEncerrarDesignacao` e `useHistoricoContrato`): telas `/contratos/lista`
  (`ContratosListaPage`, filtros de situação e de prazo na URL, `?prazo=` e `?novo=1`) e `/contratos/:id`
  (`ContratoFichaPage`, abas Dados, Itens, Gestor e fiscais e Histórico, `?aba=`). Componentes em
  `src/components/contratos/` (`ContratoFormDialog`, `ItensContratoTab`, `ResponsaveisContratoTab`,
  `HistoricoContratoTab`, `SeloVigencia`); tipos e rótulos em `src/types/contratos.ts`. Regras puras com testes vitest
  em `src/lib/contratos/`: `vigencia.ts` (dias para vencer, situação da vigência e tom da situação), `lista.ts` (filtros
  de prazo, números do painel e linhas da planilha), `responsaveis.ts` (portaria, período e ordem por papel),
  `historico.ts` (texto de cada registro da trilha) e `ficha.ts` (dados do PDF). A carga entra pelo importador
  `contratos_planilha`, aberto na própria lista (`/contratos/lista?importador=contratos_planilha`, botão "Importar
  planilha"). O painel `/contratos` usa `resumoPainel` em `useContratosDashboardStats`. A busca de servidor reaproveita
  `ServidorBusca` das passagens com a prop `useBusca`. CPF de contratado pessoa física aparece mascarado na ficha, no
  PDF e na planilha (`mascararDocumento` de `src/lib/bancario/comum.ts`). Valores digitados passam por `lerNumeroBr`
  (`src/lib/pca/numero.ts`), que desde a C1 lê "120.000" como milhar, como nos outros formulários de Compras. No menu do
  módulo, `algumaPermissao` (`ModuleMenuItem`) mostra o item para quem tem uma das permissões da rota.
- **Contratos (entrega C2):** `useContratos` ganha `useAlteracoesContrato`, `useSalvarAlteracao` (na correção não
  troca o contrato e confere que a linha mudou), `useRegistrarRetomada`, `useExcluirAlteracao` e `useSalvarProvidencia`;
  `src/hooks/useContratosVencimentos.ts` tem `useVencimentos` (contratos em vigor que vencem em até 120 dias, já
  venceram ou têm garantia vencendo) e `useMeusVencimentos` (RPC `contratos_meus_vencimentos`, usada pelo sino). Aba
  `AlteracoesContratoTab` (quadro de valor e prazo, linha do tempo e avisos) com `AlteracaoFormDialog` (campos por
  espécie e prévia do valor e do fim) e a retomada da suspensão; tela `ContratosVencimentosPage` com
  `ProvidenciaRenovacaoDialog`. O `ContratoFormDialog` não pede mais valor atual nem fim atual (saem das alterações) e
  ganha "Reforma". Regras puras com testes vitest: `src/lib/contratos/alteracoes.ts` (valor e fim calculados, limite de
  prorrogação, percentuais de acréscimo e supressão sobre o valor inicial atualizado, avisos de limite, títulos e
  efeitos de cada alteração, documento no SEI) e `src/lib/contratos/vencimentos.ts` (faixas, ação esperada, garantia vencendo, filtros,
  resumo e planilha); `vigencia.ts` ganha `textoDias` e `lista.ts` conta os vencimentos sem providência.
- **Contratos (entrega C3):** `src/hooks/useContratosFinanceiro.ts` tem as notas (`useNotasContrato` com os itens,
  salvar pela RPC `contrato_salvar_nota`, mudar situação, apagar só a recebida, `useNotasSemAtesto` para o painel), os
  empenhos (RPCs estreitas `contrato_empenhos_resumo`, `contrato_empenhos_candidatos` e `contrato_documentos_fiplan`;
  ligar e desligar em `contrato_empenhos`) e as medições (nº automático pelo banco, aprovar, rejeitar, voltar a
  rascunho). Nunca envia `valor_executado`, `saldo_contrato` nem `quantidade_entregue` (o banco calcula). Componentes:
  `SaldoContratoCard` (executado e saldo do banco; a tela só decompõe), `NotasFiscaisContratoTab` com
  `NotaFiscalFormDialog` e `SituacaoNotaDialog` (LIQ/NOB escolhidas do FIP 614 ou digitadas), `EmpenhosContratoTab`,
  `MedicoesContratoTab` com `MedicaoFormDialog`; o `ItensContratoTab` ganha entregue e saldo. Regras puras com testes
  vitest em `src/lib/contratos/financeiro.ts` (fluxo da nota e da medição iguais aos gatilhos, selo "sem atesto" de 10
  dias no fuso local, saldo e executado, totais dos empenhos por exercício, planilha das notas).
- **Localizador de processos do SEI** (`src/hooks/useLocalizadorSei.ts`: `useLocalizarProcessos(termo)`, com 300 ms de
  espera depois da última tecla e só com 3 caracteres ou mais, e `useProcessosParados()`): RPCs INVOKER
  `localizar_processos_sei` e `processos_parados`, tipadas pelo `types.ts` (a `origem` é estreitada para as fontes de `OrigemLocalizador`; o contrato entrou na C1). Chave do nº SEI em `src/lib/processos/numeroSei.ts` (espelha `sei_normalizar` do banco) e
  agrupamento por processo e links de cada fonte em `src/lib/processos/localizador.ts`, os dois com testes vitest.
  Tela `/processos/localizar`. No menu lateral do módulo (`ModuleSidebar`), item com filtro na URL (`?aba=`,
  `?status=`) só acende com o filtro, e o item sem filtro de mesmo caminho cede a vez a ele.
- **Exercício do Financeiro** (`src/hooks/useExercicioFinanceiro.ts`): ano orçamentário compartilhado pelas telas
  do módulo. Lê `?exercicio=` da URL; sem ele, o último ano escolhido no navegador (`localStorage`,
  chave `financeiro:exercicio`); sem nenhum, o ano atual. Faixa: 2024 até o ano seguinte ao atual. Devolve
  `exercicio`, `setExercicio` (grava na URL com `replace` e no navegador), `exercicios` (anos do seletor) e
  `comExercicio(href)` para links internos levarem o ano. A UI é `SeletorExercicio`
  (`src/components/financeiro/SeletorExercicio.tsx`). Tela nova do financeiro que filtra por ano deve usar este
  hook, não um `useState` próprio.
- **Gerador de relatórios** (`src/hooks/useRelatoriosDinamicos.ts`): `useLinhasFonte(fonte, exercicio)` carrega as
  linhas de uma fonte do catálogo (`src/config/relatoriosDinamicos/`, cache de 5 min, teto de linhas com aviso);
  `useModelosRelatorio(modulo)`, `useSalvarModeloRelatorio` e `useExcluirModeloRelatorio` leem e gravam os modelos
  em `relatorios_modelos` (o RLS decide quem vê o compartilhado). Montagem, filtros, totais e exportação são puros, em
  `src/lib/relatoriosDinamicos/`; a tela é `/financeiro/relatorios`. Fonte nova entra no catálogo, não na tela.
- **Patrimônio**: `usePatrimonio`, `useCadastroLote`, `useCadastroBemSimplificado`,
  `useMovimentacaoLote`, `useAlmoxarifado`, `useColetaOffline`, `useTermosCessao` (termos de cessão da unidade
  local: registro da reserva aprovada e ciclo do SEI; a etapa e a validação ficam em `src/lib/registroSei.ts`, com
  os campos `CamposAtoSei` compartilhados com a designação). Inventário de
  campo: `useVistoriaInventario` (unidades da campanha, situação, fotos com URL
  assinada, importação de KML), `useFilaFotosVistoria` (fila offline de fotos),
  `useGeolocalizacao` (posição e precisão do GPS); tipos em
  `src/types/inventarioCampo.ts`.
- **Comunicação/CMS**: `useCMSConteudos`, `useCMSBanners`, `useCMSGalerias`,
  `useCalendarioComunicacao`, `useDemandasAscom`.
- **Admin/segurança**: `useAdminUsuarios`, `useUsuarios`, `usePermissions`,
  `useApprovalRequests`, `useAuditLog`,
  `useTrilhaAuditoria` (trilha de auditoria e `useRegistrarEvento`; ver abaixo),
  `useLancamentoPorSetor` (regra de lançamento por setor; ver abaixo),
  `useDatabaseSchema`, `useModuleSettings`,
  `useConfigPaginasPublicas`, `useFormFieldConfig`.
- **Organização**: `useOrganograma`, `useInstituicoes`, `useAgrupamentoUnidades`,
  `usePortalDiretoria`, `useEscolasJer`, `useFederacoesRelatorio`,
  `useGestoresEscolares`.
- **Transparência (portal público)**: `useTransparenciaPublicacoes`, `useTransparenciaCargos`
  (quadro de cargos pela RPC pública `transparencia_cargos_publicos`; como a RPC ainda não está nos
  tipos gerados, a chamada usa `supabase.rpc("…" as never)` e tipa a linha no próprio hook).
- **UI/navegação**: `useSidebarCollapse`, `useModuleRouter`, `useModulosUsuario`,
  `use-toast`.

**Padrão:** ao precisar de dados de um domínio, estenda o hook existente em vez
de chamar `supabase` direto dentro da página.

## Lib (`src/lib`)

- **PDF**: modelos do motor único em `src/lib/documentos/` ([PADRAO_DOCUMENTOS.md](./PADRAO_DOCUMENTOS.md)); os `pdf*.ts` restantes só chamam o motor.
  Exemplos: `pdfContracheque`, `pdfFrequenciaMensalGenerator`, `pdfPortarias`,
  `pdfOrganograma`, `pdfRelatorioFederacoes`, `pdfRelatoriosRH`,
  `pdfRelatoriosAfastamentos` (férias, licenças, viagens), blocos de unidade em `pdf/`.
- **Relatórios gerenciais de RH** (exemplo de separação hook / regras / PDF / UI):
  `src/hooks/useRelatoriosRH.ts` (queries com colunas explícitas, filtro de período por
  sobreposição no banco, paginação), `src/lib/relatoriosRHRegras.ts` (regras puras, sem
  DOM nem Supabase: agrupamento, somas, validação de período, linhas para planilha),
  `src/lib/relatoriosFolhaRegras.ts` (mesmo padrão para a folha: agregação por unidade e
  rubrica, totais, `folhaPermiteDetalhe`), `src/lib/pdfRelatoriosAfastamentos.ts`,
  `src/lib/pdfRelatoriosFolha.ts` e os cards/filtros em `src/components/rh/relatorios/`.
- **Planilhas**: `exportarPlanilha.ts`, `exportarFederacoes.ts`, e `src/export/`.
- **Fiscal/folha**: `cnabGenerator.ts` (CNAB240), `esocialGenerator.ts` +
  `esocialXmlGenerator.ts`, `folhaCalculos.ts` (INSS,
  IRRF, consignações), `frequenciaCalculoService.ts`. Fluxo da remessa e do eSocial em
  [Arquivos da folha](#arquivos-da-folha-remessa-cnab-e-esocial-onda-e3).
- **Arquivos bancários** (`src/lib/bancario/`, funções puras, sem Supabase nem DOM):
  `src/lib/bancario/obn600.ts` (leitor da remessa/retorno de ordens bancárias do FIPLAN, linhas de 350 posições),
  `src/lib/bancario/cnab240.ts` (leitor CNAB 240: SEGAD e Gestão MAX, segmentos A e B, ocorrências do retorno),
  `src/lib/bancario/gestaoMaxCnab240.ts` (gerador do arquivo de reenvio no leiaute BB Gestão MAX, com
  `validarRemessaGestaoMax`), `src/lib/bancario/comum.ts` (tipos, decodificação e campos por posição) e
  `src/lib/bancario/exibicao.ts` (rótulos, datas e CPF/CNPJ mascarado para a tela). Não há manual oficial do
  OBN600 no repositório: posições e códigos deduzidos dos arquivos estão marcados "conferir no manual" no código.
- **Utils**: `formatters.ts` (máscaras), `utils.ts` (`cn`, helpers),
  `matriculaUtils.ts`, `statusColors.ts`, `supabase.ts`.
- **Arquivos em bucket privado**: `src/lib/storageArquivos.ts`. Use ao gravar ou abrir arquivo de bucket
  privado do Storage: o banco guarda o **caminho** dentro do bucket (não a URL pública) e a leitura é por URL
  assinada de curta duração.
  - `abrirArquivoPrivado(bucket, valor)`: abre em nova aba por URL assinada (60 s por padrão,
    `validadeSegundos` muda). A aba abre ainda no clique, para não ser barrada pelo bloqueador de pop-up. Em
    erro lança `Error` com mensagem em português pronta para toast, sem detalhe do servidor.
  - `caminhoNoBucket(bucket, valor)`: devolve o caminho a partir de um caminho ou de uma URL antiga do Storage
    (`/object/public|sign/<bucket>/...`), o que mantém abrindo os links gravados antes, sem migração de dados.
    Devolve `null` para URL de outro bucket ou caminho inseguro (`.`/`..`, `/` inicial, `\`, `%`, `?`, `#`).
  - `abrirUrlExterna(valor)`: abre um link já gravado só se for `http(s)` (barra `javascript:` e afins), pela
    mesma regra de `urlHttpAbsoluta` (`src/lib/urlSegura.ts`). Para
    links que ainda não passaram para caminho + URL assinada (hoje, os documentos expedidos da tabela
    `documentos` na mesma aba).
  - Primeiro uso: `DocumentosServidorTab` (bucket `documentos-requerimento`, Onda B / B3).
- **Links vindos do banco** (`src/lib/urlSegura.ts`, com teste, P12): **todo** `href` ou `window.open` com URL
  vinda do banco passa por `urlSegura(valor)`, que devolve o link só se for `http(s)` absoluto ou caminho interno
  (`/x`, nunca `//host`) e `undefined` para o resto (`javascript:`, `data:`, relativo sem barra). Já está aplicado
  em ASCOM, reuniões, cargos, editais, transparência, documentos, processos, bens, links úteis, portal da
  diretoria, seletiva, CMS, Instagram e frequência. `urlHttpAbsoluta` é a versão que aceita só `http(s)`.
  Formulário que grava link valida o campo no zod com `REGEX_URL_HTTP` (e `MENSAGEM_URL_HTTP`); hoje: reunião,
  cargo, federação, ASCOM e links úteis.
- **Inventário de campo**: `src/lib/filaFotosOffline.ts` (IndexedDB sem dependência,
  banco `inventario-campo`, store `fotos-pendentes`; também comprime a imagem e
  calcula o SHA-256) e `src/lib/kml.ts` (lê KML no navegador com `DOMParser` e devolve
  ponto/polígono em GeoJSON por placemark).

## Fila offline de fotos (IndexedDB)

Usada na vistoria de unidade do `/patrimonio-mobile`. `useFilaFotosVistoria`
captura, comprime, calcula o hash e grava a foto (Blob + metadados) no IndexedDB;
envia ao montar, quando o navegador volta a ficar `online` e sob demanda. O envio
é idempotente: o `id` da foto é gerado no aparelho, o upload no storage usa
`upsert: false` e trata "já existe" como enviado, e violação de unicidade
(`23505`) no INSERT também conta como enviado. Diferente de `useColetaOffline`
(coleta de bens), esta fila guarda arquivos binários.

## Mapa (Leaflet)

`src/components/inventario/MapaUnidadesCampanha.tsx` usa `leaflet` +
`react-leaflet` 4.x (compatível com React 18), com camadas de satélite (Esri
World Imagery) e ruas (OpenStreetMap), ambas com atribuição visível. Os tiles
vêm direto desses serviços, sem cache offline. Os termos de uso da Esri para uso
institucional ainda precisam ser confirmados antes de produção.

## Importação de dados (`src/lib/importacao`)

Estrutura genérica para trazer dados de arquivos de outros sistemas, sempre em três passos:
**ler** (no navegador) → **simular** (o banco diz o que mudaria, nada é gravado) → **aplicar**
(transação + log em `importacoes`).

- `types.ts` — contrato `Importador<TLinha>`: `id` (vira `importacoes.tipo`), `modulo`, `permissao`,
  `local` (tela do setor que abre o assistente, `rota` com `?importador=<id>`, e o `caminho` no menu), `aceita`, `colunas` da pré-visualização, `ler(arquivo)` → `ResultadoLeitura` (linhas + problemas
  `erro`/`aviso` + cabeçalho + parâmetros) e `enviar(leitura, arquivo, simular)` → `ResultadoBanco`
  (ação por linha: `inserir`/`atualizar`/`sem_alteracao`, cadastros criados, ausentes, totais).
- `registro.ts` — lista `IMPORTADORES` e `obterImportador(id)`. Não há mais uma central que importa: cada setor
  importa no próprio menu. Na tela do setor, `useImportadorDaUrl(ids)` (de `@/components/importacao`) lê
  `?importador=<id>`, devolve o importador só se ele estiver na lista da tela e o usuário tiver a permissão, e
  `ImportacaoDialog` mostra o assistente numa janela; `abrir(id)` põe o parâmetro e `fechar()` o tira. Usado em
  `/financeiro/atualizar`, `/folha`, `/gabinete/portarias`, `/compras/processos` e `/contratos/lista`.
  `/admin/importacoes` é só o histórico com a lista de onde cada arquivo entra (`admin.auditoria`). Importador novo:
  escolha a tela do setor, ligue o hook nela e preencha `local`; `registro.test.ts` reprova `local` fora do `App.tsx`.
- `pdfTexto.ts` — texto posicionado de PDF via pdf.js (carregado sob demanda), agrupado em linhas,
  para relatórios tabulares em que colunas vazias somem no texto corrido.
- `importadores/qddFiplan*.ts` — primeiro importador: PDF do QDD do FIPLAN → `importar_qdd_fiplan`.
- `src/lib/importacao/importadores/arquivoBancario.ts` — arquivo do banco → `importar_arquivo_bancario`
  (`id` `arquivo_bancario`, permissão `pagamento.conciliar`, aceita `.txt`, `.ret`, `.rem`). Decide o formato
  pela largura da primeira linha (350 = OBN600, 240 = CNAB 240) e usa os leitores de `src/lib/bancario/`;
  largura diferente é erro de leitura. O cabeçalho da prévia mostra formato, remessa/retorno, data, quantidade,
  total e se o total confere com o trailer. CPF/CNPJ aparece mascarado na prévia.
- `importadores/portariasPlanilha.ts` + `portariasPlanilhaParser.ts` — planilha de portarias (XLSX, XLS ou CSV) →
  `importar_portarias_planilha` (`id` `portarias_planilha`, módulo `gabinete`, permissão `gabinete.portarias.importar`).
  Uma linha por portaria, no modelo do assistente; o parser (função pura, testada com vitest) valida formato,
  obrigatórios, datas e número repetido no arquivo e monta o contrato da RPC (`paraContrato`: datas AAAA-MM-DD,
  vazio = `null`, matrículas em lista, `status_informado` `true` quando a coluna Situação veio preenchida e `false`
  quando o parser aplicou o padrão); a RPC confere tudo de novo, inclusive matrículas e o que já existe.
  Identifica o servidor só por matrícula (sem CPF). Invalida as chaves de `usePortarias` (`portarias`, `portaria`,
  `portarias-servidor`, a seção da ficha do servidor) e `portarias-para-ato` (`useGestaoLotacao`). Regras de negócio: [BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md#importar-portarias-importar_portarias_planilha).
- `importadores/folhaSigrh.ts` + `folhaSigrhParser.ts` — espelho da folha do SIGRH → `importar_folha_sigrh` (`id`
  `folha_sigrh`, módulo `rh`, permissão `financeiro.folha.processar`; a RPC também exige poder fechar a folha). Aceita
  o PDF FPAG10 (Folha Analítica por Funcionário), o PDF "Relatório analítico de conferência de folha" do SIGRH novo e a
  planilha analítica por evento (`CdNomeacao`, `CPF`, `NmEvento`, `TpEvento`, `Valor`…; o mês e o ano saem do nome do
  arquivo, e sem ano usa o atual com aviso). O parser (função pura, testada com vitest) separa provento e desconto pela
  coluna (FPAG10: à direita do título "Desconto"; o número vai para Qtde ou Valor pela borda direita mais próxima, e a
  rubrica impressa sem valor, como o IRRF isento, não entra), guarda a competência do retroativo ("(202602)"), confere
  a soma de cada servidor e a do órgão com o total impresso (diferença de um centavo é erro) e junta numa ficha os
  vínculos do mesmo CPF no mês. Valores em centavos. A prévia mostra o CPF mascarado. Invalida `folhas-pagamento`,
  `fichas-financeiras`, `contracheques-rh` e `meus-contracheques`. Regras de negócio:
  [BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md#importar-a-folha-do-sigrh-importar_folha_sigrh).
- `importadores/servidoresSigrh.ts` + `servidoresSigrhParser.ts` — arquivo de créditos bancários da Seplan (SIGRH) →
  `rh_importar_servidores_sigrh` (`id` `servidores_sigrh`, módulo `rh`, permissão `rh.servidores.importar`; menu
  "Importar → Servidores do SIGRH" em RH → Servidores). Aceita o PDF "Relação de Crédito Bancário — Servidores Ativos" (matrícula,
  nome, CPF, banco, agência, conta, proventos, descontos e líquido; confere o nº de pessoas e o líquido com os totais do
  fim do relatório) e o TXT CNAB 240 do banco (`_Fun`; lê conta e endereço do segmento B e confere a soma com o trailer
  do lote). Os arquivos `_Pen` (pensão alimentícia) são recusados. Valores em centavos; a prévia mostra o CPF mascarado.
  Invalida `servidores-rh`, `servidores-gestao`, `servidores-tipo-derivado` e `servidores-situacao`. Regras de negócio:
  [BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md#importar-servidores-do-sigrh-rh_importar_servidores_sigrh).
- `importadores/cargosOcupantes.ts` + `cargosOcupantesParser.ts` — planilha de ocupantes dos cargos comissionados
  (aba "ativos": CARGO, CODIGO, NOME DO OCUPANTE, MUNIC., LOCAL) → `rh_importar_cargos_ocupantes` (`id`
  `cargos_ocupantes`, módulo `rh`, permissão `rh.servidores.importar`). A leitura busca os servidores (em páginas de 1000)
  e as unidades ativas e casa no navegador: nome igual ou, se não houver, o mais parecido (Levenshtein ≥ 0,72 e 0,15 à
  frente do segundo), sempre com aviso; lotação pela parte depois da "/" da coluna LOCAL, pela sigla ou pelo nome quase
  igual. Nome sem par seguro e pessoa repetida são erro de leitura; lotação fora da estrutura é aviso (entra só o cargo).
  O nome do servidor não vai para a RPC, só os ids. As duas importações ficam no menu "Importar" de RH → Servidores.
  Regras de negócio: [BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md#cargo-e-lotacao-pela-planilha-de-ocupantes-rh_importar_cargos_ocupantes).
- `importadores/estruturaPlanilha.ts` + `estruturaPlanilhaParser.ts` — planilha da estrutura organizacional (Sigla,
  Nome da unidade, Tipo, Responde a (sigla), Descrição, Lei de criação, Data da lei) → `governanca_importar_estrutura`
  (`id` `estrutura_planilha`, módulo `governanca`, permissão `governanca.estrutura.editar`; botão "Importar planilha"
  em Governança → Gestão do organograma). O parser (função pura, testada com vitest) traduz o tipo pelo rótulo, acusa
  sigla repetida e hierarquia em ciclo, e `ordemDeEnvio` manda o superior antes do subordinado (a leitura fica na
  ordem da planilha, que é como o assistente casa resultado e linha). A tela recarrega a lista ao fechar o assistente.
  Regras de negócio: [BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md#estrutura-organizacional-pela-planilha-governanca_importar_estrutura).
- `importadores/classificadoresFiplan.ts` + `classificadoresFiplanParser.ts` — tabelas do FIPLAN (`.xls` das consultas
  "Consultar ...") → `importar_classificadores_fiplan` (`id` `classificadores_fiplan`, módulo `financeiro`, permissão
  `orcamento.importar`). Um arquivo por tabela; o parser (função pura, testada com vitest) reconhece a tabela pelo
  título, acha o cabeçalho, pula o cabeçalho repetido e o aviso "Continua na próxima planilha", exige um exercício só e
  não guarda coluna que possa ser dado pessoal (responsável, CPF, e-mail, telefone, matrícula). Regras: [BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md#tabelas-do-fiplan-fin_classificadores_fiplan).
- `tabelaHtml.ts` — "Excel" que é tabela HTML (o `.xls` do FIPLAN): `pareceTabelaHtml`, `decodificarHtml` (charset do
  `<meta>`, padrão windows-1252) e `linhasDaTabelaHtml` (texto de cada célula como está, com a coluna real contando o
  `colspan`). A biblioteca de planilhas lê esse arquivo, mas troca dia e mês e estraga números como `-20.329,08`.
- `importadores/empenhosFip614.ts` + `empenhosFip614Parser.ts` — PDF ou Excel do "FIP 614 - Situação de Empenho" do FIPLAN →
  `importar_empenhos_fip614` (`id` `empenhos_fip614`, módulo `financeiro`, permissão `financeiro.execucao.importar`
  desde 29/10/2026; antes `orcamento.importar`). O parser
  (função pura, testada com vitest e dados fictícios) põe cada valor na coluna pela borda direita, junta credor e
  dotação quebrados, guarda o histórico da liquidação, trata o estorno (EST) na coluna onde o valor cai e confere cada
  bloco com o TOTAL e a soma com o TOTAL UG. O Excel vira linhas posicionadas (`linhasFip614DoExcel`, uma posição por
  coluna) e passa pelo mesmo parser; o exercício sai do número dos empenhos. O empenho importado aparece com o selo FIPLAN em Empenhos e o detalhe
  (`EmpenhoDetalhePage`) mostra o histórico e a escolha da dotação. Regras: [BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md#empenhos-do-fiplan-fip-614).
- `planilha.ts` — helpers de planilha compartilhados (mesma lógica da importação do quadro de vagas, que mantém a
  sua cópia): `lerPrimeiraAba`
  (XLSX/XLS/CSV; CSV em UTF-8 ou Windows-1252; devolve cabeçalhos e linhas com o número da linha no Excel),
  `lerLinhasDasAbas` (todas as linhas de todas as abas como arrays, para relatórios com título e cabeçalho no meio),
  `normalizarCabecalho` (sem acento, minúsculo, `_`), `campoDoCabecalho`/`mapearColunas` (cabeçalho → chave por
  sinônimos; só chaves próprias do mapa, então "constructor"/"__proto__" não casam),
  `cabecalhosIgnorados`, `linhaVazia`, `paraTexto`, `paraDataIso` (série do Excel, `Date`, `dd/mm/aaaa` ou
  `AAAA-MM-DD`, sem deslocar o fuso; `null` vazio, `undefined` inválida) e `montarModeloPlanilha`/
  `baixarModeloPlanilha` (gera o `.xlsx`; `colunasTexto` formata colunas como texto `@` até a linha 501, para o
  Excel não converter `3/2026` em data nem tirar zero à esquerda).
- UI: `ImportacaoWizard` e `HistoricoImportacoes` (`src/components/importacao/`), usados por
  `ImportacoesPage` e por telas de módulo (ex.: `QDDPage`, `ConciliacaoBancariaPage`); hook `useImportacoes`.

**Importador novo:** (1) migração com uma RPC `importar_<algo>(…, p_simular boolean)` `SECURITY DEFINER`
que confere a permissão, valida cada linha, devolve o formato de `ResultadoBanco` e, ao aplicar, insere em
`importacoes`; (2) `importadores/<algo>.ts` implementando `Importador`; (3) incluir em `registro.ts`.
Erro de leitura bloqueia a importação; aviso só informa.

**Campos opcionais do contrato `Importador`:** `modelo` (`{ nomeArquivo, gerar }`) mostra o botão "Baixar modelo
(<arquivo>)" no assistente (o de portarias gera `modelo_portarias.xlsx` com a aba "Portarias", só com o cabeçalho e
"Número"/"Matrículas" em formato de texto, e a aba "Como preencher", com as regras e dois exemplos fictícios); `identificarLinha` cita a linha nas mensagens (ex.: "Linha 5 (001/2026)");
`aceitaArquivoVazio`. O `ResultadoBanco` traz `avisos` por linha (informam, não impedem) e `erros`
(`{ indice, mensagem }` por linha, achados pelo banco): com qualquer erro o botão de confirmar fica bloqueado
("Corrija os erros para importar"), o assistente lista os problemas e marca a linha na tabela; a aplicação com erro
não grava nada.

Fora dessa estrutura: a planilha do **quadro de vagas** (`ImportarQuadroVagasDialog`, em `/cargos/vagas`) lê
XLSX/XLS/CSV com `xlsx` e chama a RPC `rh_importar_quadro_vagas` pelo hook `src/hooks/useQuadroVagas.ts` (simular,
depois gravar); não grava em `importacoes` nem aparece na Central. As views e a RPC vêm tipadas de `types.ts`.

## Trilha de auditoria no front (onda E2)

Spec: [`superpowers/specs/2026-10-10-rh-trilha-tela-design.md`](./superpowers/specs/2026-10-10-rh-trilha-tela-design.md).
O banco grava quem fez cada lançamento (onda E1); o front consulta a trilha e registra o que não é gravação.

- **Hook** `src/hooks/useTrilhaAuditoria.ts` (colunas de `audit_logs` e RPC `registrar_evento` tipadas por
  `types.ts`; as linhas da trilha têm tipos próprios no hook):
  - `useTrilhaAuditoria(filtros, cursor)`: lista paginada **no servidor** por cursor na `sequencia`
    (`sequencia < cursor`, `limit(n + 1)`; a tela guarda a pilha de cursores para "Anterior"), sem
    `before_data`/`after_data`, ordem só `sequencia` desc (é o que usa os índices); filtros por período, módulo, ação,
    origem, tabela, ID do registro, usuário, servidor responsável (nome/matrícula ou ID) e recorte de ficha (`escopo`):
    servidor (`alvos` contém `s:<id>`) ou folha (`alvos` contém `f:<id>`, módulos `rh` e `folha`). `alvos` é a coluna
    gerada de `audit_logs` com índice GIN (onda E2): junta o `servidor_id`/`folha_id` do antes/depois e dos metadados e
    o `servidor_alvo_id` dos arquivos do Storage (só quando `metadata.fonte = 'storage'`). Com filtro de período, o hook
    busca antes a faixa de `sequencia` do período (com 1 h de folga nas pontas, porque `timestamp` é o início da
    transação) e manda os dois filtros juntos, para não varrer tudo o que é mais novo;
  - `useDetalheTrilha(id)` + `calcularDiff`: a linha completa ao abrir, diff campo a campo (valores já mascarados pelo
    banco; na atualização, os carimbos `updated_*` fora de `campos_alterados` não aparecem);
  - `useRegistrarEvento()`: `registrarAntes(evento)` para exportação, impressão e arquivo — espera o banco e, se
    falhar, mostra o erro e devolve `false` (quem chama **não entrega** o arquivo); `registrarSemBloquear(evento)` para
    visualização. Ações e entidades seguem as listas fechadas da RPC (tipos `AcaoEvento`/`EntidadeEvento`). Metadados
    sem dado pessoal (filtros, formato, quantidade, IDs); `servidor_id`/`folha_id` nos metadados ligam o evento às
    abas de histórico.
- **Componentes** em `src/components/auditoria/`: `TrilhaAuditoria` (filtros, tabela com fonte da linha, paginação,
  diálogo de detalhe e CSV registrado antes do download; o botão só aparece para o admin e para quem tem o módulo
  `rh`, que a RPC exige), `DetalheTrilhaDialog` e
  `HistoricoAlteracoesTab` (aba na ficha do servidor e no detalhe da folha). Descrição e metadados são texto: nada
  vira HTML.
- **CSV sem fórmula:** `celulaCsv` (`src/export/csvSeguro.ts`) põe a célula entre aspas e um apóstrofo antes de
  texto que começa com `=`, `+`, `-`, `@`, tab ou CR (números passam). Usada no CSV da trilha, em
  `src/export/exportCSV.ts` e no CSV de servidores (`src/lib/exportarPlanilha.ts`).
- **Páginas:** `/admin/auditoria` (todos os módulos) e `/rh/auditoria` (mesmo componente, travado no módulo `rh`).
- **Onde `registrar_evento` está ligado:** contracheque (`useLogAcessoContracheque`, que trocou `log_audit` pela
  RPC; impressão individual e em lote em `/rh/contracheques`, `/rh/meu-contracheque`, detalhe da folha e ficha
  financeira), XML do eSocial (baixar e copiar, no diálogo e na aba), arquivo CNAB (registrado antes de gravar a
  remessa; o "baixar de novo" registra de novo),
  planilhas (`/rh/exportar`, `ExportacaoServidoresCard`, cards de `src/components/rh/relatorios/*`, aniversariantes),
  PDFs do RH (relatórios de `/rh/relatorios` e cards avulsos, pendências cadastrais, frequência individual, em lote e
  geral, pacote de frequência, fichas e declarações do servidor, memorando de designação) e o CSV da trilha.
  Visualização sem bloquear: ficha do servidor, ficha financeira, contracheque na consulta, pré-visualização da
  frequência e documentos abertos na ficha.

## Lançamento por setor (fase 1)

Spec: [`superpowers/specs/2026-10-11-lancamento-por-setor-design.md`](./superpowers/specs/2026-10-11-lancamento-por-setor-design.md).
Quem lança no módulo é o servidor lotado no setor dele ou designado para o setor; login sem servidor só consulta. Na
fase 1 a comissão é só cadastro (não vale como fundamento). O banco decide (migração
`supabase/migrations/20261011020000_lancamento_por_setor.sql`, ver [BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md)); nesta
fase só as tabelas do RH são checadas, em modo **registrar** (nada é bloqueado). O modo **exigir** só entra por
migração, módulo a módulo: o banco o recusa pela API. As tabelas e RPCs novas vêm tipadas de `types.ts`.

- **Hook** `src/hooks/useLancamentoPorSetor.ts`:
  - `useFundamentosLancamento(habilitado?)`: RPC `meus_fundamentos_lancamento()` chamada sem argumento, uma linha por
    módulo (`modo`, `permitido`, `bloqueado` = exigir e não permitido, `via`, unidade, `lotacao_id`/`cessao_id`/
    `designacao_id`/`comissao_id` e `ato` jsonb `{tipo, numero, data, doe_numero, doe_data}`), cache de 30 s, sem
    retry; erro (42501 para usuário inativo) não quebra o layout: nenhum aviso. Expõe `doModulo(m)`. A RPC só fala de
    fundamento de **setor**: autoatendimento e chefia não aparecem nela e continuam valendo, então `bloqueado` não
    serve para travar telas do próprio servidor nem de aprovação da chefia (hoje só o aviso o lê);
  - `useRegrasLancamento`/`useSalvarModoRegra` (`regra_lancamento`, upsert por módulo, só `desligado`/`registrar`) e
    `useSetoresModulo`/`useAdicionarSetorModulo`/`useAlterarSetorModulo` (`setores_modulo`; retirar desativa a linha e
    incluir de novo a reativa). Gravar é só do papel admin (RLS);
  - `useSaneamentoLancamento` (RPC `saneamento_lancamento()`) e `useBloqueiosLancamento(filtros, habilitado)`:
    gravações (`create`, `update`, `delete`; leituras não contam) com `fundamento->>permitido = 'false'` (predicado do
    índice parcial `idx_audit_logs_fundamento_negado`) no período, sem as gravações em cascata
    (`fundamento->>em_cascata = 'true'`: levam o fundamento de quem disparou e não são checadas), lidas pelo cursor da
    `sequencia` (`buscarTrilhaParaExportar`, até 5000 linhas; lê 5001 para saber se cortou e a tela avisa).
    `useTrilhaAuditoria` ganhou os filtros `fundamentoNegado` (só com ele `via` e `em_cascata` entram no select),
    `acoes` e `semCascata`; o detalhe da linha mostra o fundamento (via, ato e se foi em cascata).
- **Regras puras** `src/lib/lancamentoSetorRegras.ts`: designação como fundamento com o critério do banco (aprovada,
  vigente, com número e data do ato, `aprovado_por` preenchido e diferente de quem criou e do próprio servidor, destino
  que é setor ativo de algum módulo, por `modulosDaUnidade`, que sobe a hierarquia quando o setor inclui as
  subordinadas; devolve o que falta), agrupamento do relatório por responsável, tabela e motivo, normalização das
  respostas das RPCs, `hojeISO` no fuso local e `MODULOS_COM_REGRA_NO_BANCO` (hoje `["rh"]`).
- **Aviso** `AvisoSomenteConsulta` (`src/components/lancamento-setor/`), no `ModuleLayout` (um ponto só, não tela por
  tela), só nos módulos de `MODULOS_COM_REGRA_NO_BANCO` e só com `bloqueado` (modo exigir): "Somente consulta" dos
  lançamentos do setor, com o motivo e o que fazer. Cita só o que o banco libera sem fundamento de setor: os pedidos do
  próprio servidor (abono, ajuste e justificativa de ponto, requerimento de documentos), a assinatura da própria
  frequência e a validação da chefia na frequência. Férias e licenças não têm autoatendimento nem chefia no banco. Em
  `registrar` nada aparece. É aviso: quem recusa é o banco.
- **Erro `RHS01`** (recusa da regra no modo exigir): `descreverErroBanco` (e `mensagemErroBanco`, que o repassa) mostra
  a mensagem do banco ("seu login não tem servidor vinculado", "você não está lotado nem designado no setor de
  <módulo>") seguida do HINT (o que vale como fundamento); o DETAIL (via e tabela) não vai para a tela.
- **Telas:**
  - `/admin/setores-modulos` (`SetoresModulosPage`): por módulo habilitado (menos `admin`, premissa 1), as unidades da
    estrutura que são o setor (busca por nome/sigla; "incluir subordinadas" desmarcado por padrão, como no banco, com o
    aviso do efeito) e o modo da regra. O modo só é editável nos módulos que o banco já checa e só entre desligado e
    registrar ("Exigir" aparece desabilitado: liga por migração, módulo a módulo; não é mostrado em verde). Retirar
    setor pede confirmação. Quantos seriam bloqueados nos últimos 30 dias só é lido quando o admin pede (botão no
    cabeçalho). Sem o papel admin, só consulta;
  - `/rh/comissoes` (`ComissoesPage`, `ComissaoFormDialog`, `MembrosComissaoDialog`): lista com ato, período, membros
    e situação, com o selo "cadastro; não vale como fundamento na fase 1"; criar/editar (react-hook-form + zod: ato
    com tipo, número e data obrigatórios, período, motivo, módulo, objeto obrigatório exceto no tipo "Outra") e
    membros (servidor, papel, período; o próprio servidor não aparece na lista). `mensagemErroComissao` traduz as
    recusas do banco (objeto obrigatório, membro repetido, autoinclusão ou criador da comissão pelo texto do RAISE);
    os servidores para escolher são lidos em todas as páginas (`buscarTodasPaginas`);
  - `/rh/designacoes`: coluna "Fundamento de lançamento" (`FundamentoDesignacaoBadge`) com os módulos em que vale ou o
    que falta (o aprovador vem de `profiles` com `servidor_id`; se a RLS não deixar ler, o banco ainda confere);
  - `/rh/auditoria`, aba "Lançamento por setor" (`RelatorioLancamentoSetor`): quem seria bloqueado no período
    (agrupado por responsável, tabela e motivo) e o saneamento (servidores ativos sem login, sem lotação vigente, com
    lotação divergente ou com fundamento autoconcedido, com a unidade da lotação, a do cadastro e login inativo).
- `SeletorBusca` (`src/components/lancamento-setor/`): combobox com busca (Popover + Command) para listas longas
  (servidores, unidades).

## Arquivos da folha: remessa CNAB e eSocial (onda E3)

Spec: [`superpowers/specs/2026-10-11-rh-vazamentos-arquivos-design.md`](./superpowers/specs/2026-10-11-rh-vazamentos-arquivos-design.md).
Regras do banco (folha fechada, número da remessa, arquivo guardado, cancelamento, índice único do eSocial) na
migração `supabase/migrations/20261011010000_rh_cnab_esocial_integridade.sql`; ver [BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md).

- **Hook** `src/hooks/useArquivosFolha.ts` (colunas novas e RPC `cancelar_remessa` tipadas por `types.ts`).
  `mensagemErroBanco` mostra o texto do `RAISE`
  (RHE01 folha não fechada, RHE02/RHE03, 22023, o 42501 das funções) e a mensagem dos erros do Storage, e esconde a
  recusa da RLS e o `DETAIL`.
- **Retorno do banco** (migração `20261021090000`): `ImportarRetornoDialog` e `RetornosDaFolha`
  (`src/components/folha/RetornoRemessa.tsx`) na aba Remessas CNAB; lê o `.ret` com `lerCnab240`, casa com os créditos
  da remessa (`casarRetorno` em `src/lib/bancario/retornoFolha.ts`, créditos de `creditosRetornoServidores` ou
  `creditosRetornoPensao`) e grava com `useRegistrarRetorno` (RPC `registrar_retorno_remessa`); lista com
  `useRetornosFolha`.
- **Folha fechada:** no detalhe da folha (`/folha/:id`) os botões "Gerar CNAB", "Nova Remessa", "eSocial" e "Gerar
  Eventos" aparecem com fichas, mas ficam desabilitados com a explicação enquanto a folha não está `fechada`; os
  diálogos repetem o aviso. O banco recusa de qualquer forma (RHE01) e a tela mostra o erro.
- **Fichas completas:** os dois diálogos leem **todas** as fichas da folha em páginas (`buscarTodasPaginas`, de
  `useRelatoriosRH.ts`) e recusam gerar se não leram nenhuma ou se leram menos que `folhas_pagamento.quantidade_servidores`
  (`faltaFichas`: a RLS esconde fichas de outros servidores de quem não pode lê-las, e o arquivo sairia incompleto).
  Erro de consulta aparece no diálogo e o botão de gerar fica desabilitado enquanto carrega ou com erro.
- **Remessa CNAB 240** (`GerarRemessaDialog` → `useGerarRemessaCNAB`):
  1. `montarDadosRemessa` monta pagador e favorecidos (fichas com líquido > 0) e `validarRemessaCNAB` lista o que
     falta (CNPJ, razão social, banco e nome do banco da conta, dígito da conta, endereço, cidade, CEP e UF da
     instituição; por servidor: CPF, banco, agência, conta, dígito da conta; dígito com mais de 1 caractere também é
     recusado). Faltou algo: a tela recusa e diz o quê e de quem. Os dados bancários do servidor vêm da **ficha da
     folha** (copiados no processamento): a mensagem avisa que corrigir exige reabrir, reprocessar e fechar de novo;
  2. INSERT em `remessas_bancarias` sem número (o banco atribui, por conta, e devolve no `.select()`; o banco também
     recalcula `valor_total` e `quantidade_registros`) → arquivo gerado com esse número → sha256 no navegador (Web
     Crypto, `calcularSha256`) → upload em `remessas-cnab/<remessa_id>.rem` → UPDATE de `arquivo_path`/`arquivo_sha256`
     → registro na trilha (`registrarAntes`, com `remessa_id`, `numero_remessa` e o sha256) → download do mesmo Blob.
     Se o upload ou o UPDATE falhar, o arquivo não é entregue e a remessa sem arquivo é cancelada pela RPC (se isso
     também falhar, a tela pede para cancelar na aba); sem registro na trilha, o arquivo fica guardado e não é
     entregue (baixa-se pela aba). O `.select()` do INSERT lê também `valor_total` e `quantidade_registros`
     (calculados pelo banco pelas fichas com líquido > 0 e dados bancários): divergiu do arquivo, a remessa é
     cancelada sem subir nem entregar e a tela mostra a diferença. Erros com texto próprio (`mensagemErroBanco`):
     remessa ativa da mesma folha e conta (23505, índice `remessas_bancarias_folha_conta_ativa_uidx`: "cancele-a
     antes"), objeto ausente no bucket ao ligar o arquivo (P0002) e arquivo de remessa gerada por outro (42501);
  3. o gerador (`src/lib/cnabGenerator.ts`, FEBRABAN 240 v10) usa tipo de serviço `30` (salários) e **um lote por forma
     de pagamento** (`formaDoFavorecido`): `01` crédito em conta no mesmo banco, `05` poupança no mesmo banco, `41`
     TED para outro banco (câmara `018`, finalidade TED `00004`); complemento de finalidade `CC`/`PP`; tudo marcado
     "conferir no manual do banco". Sequencial, contagem e soma (em centavos inteiros) por lote; o trailer do arquivo
     conta lotes e todas as linhas. Segmento A: data e valor reais (155-177) zerados e ocorrências (231-240) em branco
     na remessa; header de lote com forma de pagamento do serviço `01` (223-224). Nome do banco de `bancos_cnab` (ou da
     lista `BANCOS` de `src/types/rh.ts`), dígitos separados de "12345-6", endereço do pagador de `config_autarquia`
     ou, sem logradouro lá, do perfil do tenant (`endereco`), e o endereço do servidor no segmento B. Linha fora de 240
     posições: erro, sem arquivo.
- **Aba Remessas:** "baixar" lê o arquivo guardado com `storage.download` (autenticado), confere o sha256 da remessa,
  registra o download (`remessas_bancarias`) e entrega. Hash divergente: registra na trilha (`download` com
  `hash_divergente: true`, `esperado` e `obtido`) e não entrega. Remessa cancelada: download desabilitado ("não envie
  ao banco"); remessa antiga sem arquivo mostra "arquivo não guardado". Não há excluir: "Cancelar" abre
  `CancelarRemessaDialog` (motivo obrigatório, zod) e chama `cancelar_remessa`. Gerar, baixar e cancelar pedem
  `financeiro.folha.processar` (o banco exige o mesmo; sem ela os botões ficam desabilitados).
- **Reabrir folha** (`ReabrirFolhaDialog`): `reabrir_folha` recusa com remessa ativa (`{success: false, error}`); o
  diálogo não fecha e mostra o motivo (além do toast). Cancele a remessa antes de reabrir.
- **Permissão de tela:** gerar e baixar eventos do eSocial também pedem `financeiro.folha.processar`. Sem
  `rh.contracheques.visualizar` nem `processar`, o detalhe da folha avisa "Você vê apenas a sua ficha" e esconde os
  totais, e o card de folha dos relatórios não soma por unidade/rubrica (ver
  [RBAC_PERMISSOES.md](./RBAC_PERMISSOES.md#contracheques-e-exportação-do-rh-rotas-onda-e3)).
- **eSocial** (`GerarESocialDialog`): rascunho, não transmitido — aviso no diálogo e na aba, status "Rascunho (não
  transmitido)", comentário `<!-- RASCUNHO NAO TRANSMITIDO -->` no XML (`COMENTARIO_RASCUNHO`) e arquivo
  `RASCUNHO_NAO_TRANSMITIDO_<evento>_<AAAA-MM>_<id do evento>.xml` (nunca o nome do servidor). Ambiente lido de
  `config_autarquia.esocial_ambiente` (`ambienteESocial`; sem ambiente, não gera). Data de pagamento (`dtPgto` do
  S-1210) informada no diálogo, sugerida pelo `dia_pagamento` de `config_fechamento_folha`; fora do mês da
  competência a geração é bloqueada (pediria o S-1299 do mês do pagamento, que a tela não gera). Fichas em ordem
  estável (matrícula, id) e `ideDmDev` derivado do id da ficha. Cada evento é gravado com `servidor_id` e o erro
  conferido um a um; conflito do índice único (23505) = o evento já existe: o diálogo mostra o gravado e oferece
  baixá-lo, sem duplicar. Na aba, cada evento baixa o XML gravado (registrado antes). Categoria, rubricas e lotação
  continuam fixas (comentado no código; onda G).

## Padrões de UI

- **shadcn/ui** (Radix) em `@/components/ui/*` + **Tailwind**. Componha; evite CSS
  solto. Use os tokens de cor existentes (ex.: `MODULO_COR_CLASSES`,
  `statusColors.ts`) e suporte a dark mode (`next-themes`). O botão claro/escuro fica no topo de todas as telas: nos
  módulos pelo `AlternarTema` (`src/components/layout/AlternarTema.tsx`, no `ModuleHeader`), no Admin pelo `TopBarDesktop` e no
  portal pelo `Header`.
- **Design System** (direção em
  [`superpowers/specs/2026-10-09-design-system-design.md`](./superpowers/specs/2026-10-09-design-system-design.md),
  fases em [`superpowers/plans/2026-10-09-design-system.md`](./superpowers/plans/2026-10-09-design-system.md);
  vitrine viva em `/admin/design-system`, `src/pages/admin/DesignSystemPage.tsx`):
  - **Cor só por token** (`bg-primary`, `text-muted-foreground`, `border-input`). Cor crua
    (`bg-blue-500`, hex) é contada no gate e não pode aumentar.
  - **Texto de estado:** `text-success|warning|info|accent|secondary` já resolvem para a versão
    legível do matiz (`--*-text`, configurado em `textColor` no `tailwind.config.ts`); `bg-*`
    continua sendo o preenchimento. Badge suave: `bg-warning/15 text-warning`.
  - **Contraste AA:** texto ≥ 4,5:1, borda de campo (`--input`) e foco (`--ring`) ≥ 3:1, claro e
    escuro — `npm run check:contraste` (roda no gate). `--border` é só divisória decorativa.
  - **Tipografia:** IBM Plex Sans (`font-sans`) em tudo, inclusive `h1`–`h3`; Merriweather
    (`font-serif`) só quando pedido explicitamente. Escala: `text-display`, `text-h1`, `text-h2`,
    `text-h3`, `text-body` (14px, corpo do sistema), `text-body-lg`, `text-caption` (12px, mínimo).
    Tabelas usam números tabulares por padrão. O `cn` (`@/lib/utils`) conhece essa escala, então
    `cn("text-h3", "text-lg")` fica só com `text-lg`; `CardTitle` usa `text-h3` por padrão. As tags `h1`–`h3` ainda têm o tamanho antigo
    (base de `src/index.css`); telas novas ou migradas usam as classes da escala (`text-h1`…), e
    o tamanho base é alinhado quando o `PageHeader` da Fase 2 existir.
  - **Espaçamento de `Card` e `Table`:** o padrão (`p-4 sm:p-6` no cartão, `p-3 sm:p-4` na célula, altura e texto do
    cabeçalho) mora na camada de componentes de `src/index.css` (`card-*-espaco`, `table-*-espaco`). Assim, o que a tela
    passa em `className` (`p-0`, `p-4`, `pb-2`, `py-2`, `h-9`, `text-xs`) vale em todas as larguras; antes o `sm:` do
    padrão ganhava no desktop, porque o `cn` não troca variantes diferentes.
  - **Gráficos:** série `--chart-1` a `--chart-8` via `ChartContainer`/`chartConfig` de
    `@/components/ui/chart` — nada de `fill="#…"`.
  - **Movimento:** `--duration-fast` (150ms) / `--duration-base` (200ms); `prefers-reduced-motion`
    é respeitado globalmente em `src/index.css` (exceto `animate-spin`, que sinaliza carregamento).
  - **Componentes de padrão** em `@/components/design-system` (use-os em telas novas e migradas):
    - `PageHeader` — migalhas, `h1` na escala nova, situação, descrição e ações (uma primária);
      `midia` põe foto/ícone à esquerda do título (ex.: ficha do servidor).
    - `DataTable` — busca (`buscarPor`), ordenação (`ordenarPor`), seleção + `acoesEmLote`,
      `acoesLinha`, paginação no cliente, densidade lembrada no navegador, estados
      `carregando`/`erro`/`vazio` e cartões abaixo de `md` (`mobile: "titulo" | "oculta"` por coluna).
    - **Filtros dinâmicos** (`filtros/`): declare os filtros da tela como `FiltroDef<T>[]` (tipos
      `lista` com várias escolhas e quantidade por opção, `periodo` com atalhos relativos e datas,
      `faixa` de valor e `booleano`; `principal: true` deixa à vista, o resto vai para "Mais filtros"),
      ligue com `useEstadoFiltros("<modulo>.<tela>", defs)` e passe para `DataTable` em
      `filtrosDinamicos`. O estado vai para a URL (link já filtrado; o `id` do filtro é o nome do
      parâmetro, então `?status=pago` continua valendo) e o navegador lembra o último de cada tela.
      Chips com ✕, "Limpar filtros", contador e gaveta no celular vêm prontos. Tela sem `DataTable`
      usa `BarraFiltros` + `ChipsFiltros` + `aplicarFiltros` (ex.: QDD); cartões de totais que devem
      acompanhar o filtro usam `aplicarFiltros` na página. Regras puras e testadas em `filtros/logica.ts`.
    - `StatusBadge` — cor + ícone + texto; o tom sai do texto (`tomDaSituacao`: ativo, pendente,
      em análise, cancelado…) ou de `tom` explícito.
    - `EmptyState`, `KpiCard` (variação com sinal e ícone; `subirEhBom={false}` para despesas/faltas;
      `detalhe` para texto secundário abaixo do valor, que fica só com o número),
      `ChartCard` (gráfico com alternância para tabela de dados).
    - `FormSection` (fieldset com legenda) e `ErrorSummary` (resumo focável dos erros do
      react-hook-form, com link para cada campo; use `shouldFocusError: false` no `useForm`).
    - `Button` aceita `loading` (spinner, `disabled` e `aria-busy`).
  - **Shell (`ModuleLayout`)** já entrega "Pular para o conteúdo", marcos (`header`, `nav`
    rotulados, `main` focável), `aria-current` no menu e menu do celular como diálogo. A página não
    repete isso: começa no `PageHeader` (um único `h1`). Referência migrada: RH (painel, lista e
    ficha do servidor) e Patrimônio (painéis, listas e fichas); selos de domínio em
    `@/components/rh/SituacaoServidorBadge` e `@/components/unidades/StatusUnidadeBadge`.
  - Consulte o skill `ui-ux-pro-max` (`.claude/skills/UI-UX-PRO-MAX-VENDOR.md`) para decisões
    de UI/UX e acessibilidade.
- **Ícones**: `lucide-react`.
- **Formulários**: `react-hook-form` + `zod` (`zodResolver`).
- **Notificações**: `useToast` (`@/hooks/use-toast`) ou `sonner`.
- **Gráficos**: `recharts`. **Diagramas/fluxo**: `reactflow` (organograma, workflow).
- **Tabelas/listas**: padrões dos componentes de domínio existentes.

## Convenções de código

- Domínio, comentários e rótulos **em português** (não traduzir nomes existentes).
- **Páginas**: `*Page.tsx` (PascalCase). **Hooks**: `use<Dominio>` (camelCase).
  **Tipos**: `src/types/<dominio>.ts`.
- Combine com o estilo do arquivo vizinho (densidade de comentários, nomes).
- **Arquivos gerados — não editar**: `src/integrations/supabase/client.ts` e
  `src/integrations/supabase/types.ts`.
- **Client sempre tipado**: não contorne os tipos do Supabase (`supabase as any`, `.from("x" as any)`,
  `.rpc("x" as never)`, `as unknown as SupabaseClient`). Tabela ou RPC de migração nova fica tipada ao
  regenerar o `types.ts` (ver [BANCO_DE_DADOS.md](./BANCO_DE_DADOS.md)).

## Adicionando uma página (resumo)

1. Tipos em `src/types/<dominio>.ts`.
2. Hook de dados em `src/hooks/use<Dominio>.ts`.
3. Componentes em `src/components/<dominio>/`.
4. Página em `src/pages/<dominio>/<Nome>Page.tsx`.
5. Rota em `src/App.tsx` (bloco do módulo, com o guard apropriado).
6. Item de menu em `src/config/menu.config.ts` (se navegável).
7. `bun run lint` + `bun run build`.

Detalhes em [DESENVOLVIMENTO.md](./DESENVOLVIMENTO.md).
