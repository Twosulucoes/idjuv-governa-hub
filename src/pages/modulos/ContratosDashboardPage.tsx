/**
 * DASHBOARD - CONTRATOS
 * Usa ModuleLayout para navegação modular e os padrões do design system
 * (PageHeader, KpiCard). Desde a C3, mostra as notas fiscais recebidas há mais de DIAS_SEM_ATESTO dias sem atesto,
 * cada uma levando à aba Notas fiscais da ficha.
 */

import { FileText, Calendar, CalendarClock, CalendarX2, ClipboardX, UserX, BarChart3, Globe, AlertCircle, ShoppingCart, FileCheck, Upload, ReceiptText } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { ModuleLayout } from "@/components/layout";
import { useContratosDashboardStats } from "@/hooks/dashboard";
import { useNotasSemAtesto } from "@/hooks/useContratosFinanceiro";
import { DIAS_SEM_ATESTO, diasSemAtesto } from "@/lib/contratos/financeiro";
import { hojeIso } from "@/lib/contratos/vigencia";
import { formatCurrency, formatDateBR } from "@/lib/formatters";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { KpiCard, PageHeader } from "@/components/design-system";
import { Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";

const numero = new Intl.NumberFormat("pt-BR");

// Valor curto para o cartão: "R$ 1,9 mi", "R$ 480 mil"
const moedaCurta = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", notation: "compact", minimumFractionDigits: 0, maximumFractionDigits: 1 });

interface Indicador {
  rotulo: string;
  valor: string;
  icone: LucideIcon;
  /** Sem `href`: não há tela própria para o indicador. */
  href?: string;
}

export default function ContratosDashboardPage() {
  const { data: stats, isLoading, isError, refetch } = useContratosDashboardStats();
  const semAtesto = useNotasSemAtesto();
  const hoje = hojeIso();
  const { hasAnyPermission } = useAuth();
  const PERMISSOES_LISTA = ["contratos.visualizar", "contratos.criar", "contratos.editar"];
  const podeVerLista = hasAnyPermission(PERMISSOES_LISTA);
  const lista = (prazo: string) => (podeVerLista ? `/contratos/lista?prazo=${prazo}` : undefined);
  const vencimentos = (filtro: string) => (podeVerLista ? `/contratos/vencimentos${filtro}` : undefined);

  // Sem dado (erro) mostra "—" em vez de um zero que parece real
  const valor = (n: number | undefined) => (stats ? numero.format(n || 0) : "—");

  const indicadores: Indicador[] = [
    { rotulo: "Contratos em vigor", valor: valor(stats?.emVigor), icone: FileText, href: lista("em_vigor") },
    { rotulo: "Vencem em até 90 dias", valor: valor(stats?.vencem90), icone: Calendar, href: lista("90") },
    { rotulo: "Vencidos sem encerrar", valor: valor(stats?.vencidos), icone: CalendarX2, href: vencimentos("?faixa=vencido") },
    { rotulo: "Sem providência do vencimento", valor: valor(stats?.semProvidencia), icone: ClipboardX, href: vencimentos("?providencia=sem") },
    { rotulo: "Sem gestor ou fiscal", valor: valor(stats?.semResponsavel), icone: UserX, href: lista("sem_responsavel") },
    {
      rotulo: "Valor em vigor",
      valor: stats ? moedaCurta.format(stats.valorEmVigor || 0) : "—",
      icone: BarChart3,
      href: lista("em_vigor"),
    },
  ];

  // Só rotas registradas em App.tsx; aditivos ficam na ficha (C2) e execução, fiscalização e atas entram com as C3 a C6 (P21).
  // Pedidos, emissão e faturas das passagens aéreas são do Gabinete da Presidência; aqui fica só o contrato da agência.
  const quickActions: { label: string; description: string; href: string; icon: LucideIcon; permissoes?: string[] }[] = [
    { label: "Lista de contratos", description: "Vigência, gestor e fiscais", href: "/contratos/lista", icon: FileCheck, permissoes: PERMISSOES_LISTA },
    { label: "Vencimentos", description: "O que vence em 120 dias e a providência", href: "/contratos/vencimentos", icon: CalendarClock, permissoes: PERMISSOES_LISTA },
    { label: "Importar contratos", description: "Planilha dos contratos vigentes", href: "/contratos/lista?importador=contratos_planilha", icon: Upload, permissoes: ["contratos.criar"] },
    { label: "Processos de contratação", description: "Compras até virar contrato", href: "/compras/processos", icon: ShoppingCart, permissoes: ["compras.processos.visualizar", "compras.processos.editar"] },
    { label: "Contratos publicados", description: "Portal da transparência", href: "/transparencia/contratos", icon: Globe },
  ];

  return (
    <ModuleLayout module="contratos">
      <div className="space-y-6">
        <PageHeader
          titulo="Contratos"
          descricao="Gestão e execução contratual"
          acoes={
            podeVerLista ? (
              <Button asChild>
                <Link to="/contratos/lista">
                  <FileCheck className="h-4 w-4" aria-hidden="true" />
                  Lista de contratos
                </Link>
              </Button>
            ) : undefined
          }
        />

        {isError && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" aria-hidden="true" />
            <AlertDescription className="flex flex-wrap items-center gap-2">
              Não foi possível carregar os indicadores.
              <Button variant="outline" size="sm" onClick={() => refetch()}>
                Tentar novamente
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {/* Indicadores: os que têm tela própria levam a ela */}
        <section aria-labelledby="contratos-indicadores">
          <h2 id="contratos-indicadores" className="sr-only">Indicadores</h2>
          <ul className="grid grid-cols-2 gap-4 lg:grid-cols-3">
            {indicadores.map((ind) => {
              const cartao = (
                <KpiCard
                  rotulo={ind.rotulo}
                  valor={ind.valor}
                  icone={ind.icone}
                  carregando={isLoading}
                  className="h-full"
                />
              );
              return (
                <li key={ind.rotulo}>
                  {ind.href ? (
                    <Link
                      to={ind.href}
                      className="block h-full rounded-lg transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    >
                      {cartao}
                    </Link>
                  ) : (
                    cartao
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        {/* Notas fiscais sem atesto (C3): só aparece quando há alguma */}
        {!!semAtesto.data?.total && (
          <Card>
            <CardHeader>
              <h2 className="flex flex-wrap items-center gap-2 text-h2 text-foreground">
                <ReceiptText className="h-5 w-5" aria-hidden="true" />
                Notas sem atesto há mais de {DIAS_SEM_ATESTO} dias
                <Badge variant="destructive">{numero.format(semAtesto.data.total)}</Badge>
              </h2>
              <CardDescription>Recebidas do contratado e ainda sem o atesto do fiscal no SEI. As mais antigas primeiro.</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="divide-y divide-border">
                {semAtesto.data.notas.map((n) => (
                  <li key={n.id}>
                    <Link
                      to={n.contrato ? `/contratos/${n.contrato.id}?aba=notas` : "/contratos/lista"}
                      className="flex flex-col gap-1 rounded-md px-2 py-3 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-row sm:items-center sm:justify-between"
                    >
                      <span className="min-w-0 text-sm">
                        <span className="font-medium">
                          Nota {n.numero}{n.serie ? ` / ${n.serie}` : ""}
                          {n.contrato && ` · contrato ${n.contrato.numero_contrato}/${n.contrato.ano}`}
                        </span>
                        {n.contrato && <span className="block truncate text-muted-foreground">{n.contrato.objeto_resumido || n.contrato.objeto}</span>}
                      </span>
                      <span className="flex shrink-0 items-center gap-2 text-sm">
                        <span className="tabular-nums">{formatCurrency(Number(n.valor))}</span>
                        <Badge variant="destructive">
                          {diasSemAtesto({ situacao: "recebida", data_recebimento: n.data_recebimento }, hoje)} dias · recebida em {formatDateBR(n.data_recebimento)}
                        </Badge>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              {semAtesto.data.total > semAtesto.data.notas.length && (
                <p className="mt-2 text-sm text-muted-foreground">
                  Mostrando {semAtesto.data.notas.length} de {numero.format(semAtesto.data.total)}; as outras estão na aba Notas fiscais de cada contrato.
                </p>
              )}
            </CardContent>
          </Card>
        )}

        {/* Ações rápidas */}
        <Card>
          <CardHeader>
            <h2 className="text-h2 text-foreground">Ações rápidas</h2>
            <CardDescription>Acesse as principais funcionalidades</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
              {quickActions.filter((a) => !a.permissoes || hasAnyPermission(a.permissoes)).map((action) => {
                const Icon = action.icon;
                return (
                  <Button
                    key={action.label}
                    variant="outline"
                    className="h-auto sm:h-auto py-4 flex flex-col items-center gap-2 whitespace-normal"
                    asChild
                  >
                    <Link to={action.href}>
                      <Icon className="h-6 w-6" aria-hidden="true" />
                      <span className="font-medium">{action.label}</span>
                      <span className="text-caption text-muted-foreground">{action.description}</span>
                    </Link>
                  </Button>
                );
              })}
            </div>
          </CardContent>
        </Card>
      </div>
    </ModuleLayout>
  );
}
