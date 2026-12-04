import React, { useState, useEffect, useMemo } from 'react';
import { ModuleLayout } from "@/components/layout";
import { ProtectedRoute } from '@/components/auth';
import { supabase } from '@/integrations/supabase/client';
import { useNomeTipoEspacoDasUnidades, useTiposEspacoUnidade } from '@/hooks/useTiposEspacoUnidade';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import {
  Building2,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  MapPin,
  Package,
  Calendar,
  Users,
  TrendingUp,
  BarChart3,
  Loader2,
  Search,
  X,
  ChevronDown,
  CheckCircle,
  Clock,
  RefreshCw,
  Eye,
  Settings2,
  FileDown,
  List,
  LayoutGrid
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Switch } from '@/components/ui/switch';
import { PageHeader } from '@/components/design-system';
import { StatusUnidadeBadge } from '@/components/unidades/StatusUnidadeBadge';

import {
  downloadRelatorioUnidadesPDF,
  type UnidadeRelatorioData,
  type CamposRelatorio,
  type ConfiguracaoRelatorio,
} from '@/lib/pdfRelatorioUnidades';

// Tipos
interface UnidadeRelatorio {
  id: string;
  codigo_unidade: string;
  nome_unidade: string;
  tipo_unidade: string;
  /** Nome do tipo de espaço cadastrado (Campo de futebol, Praça...); preenchido na tela. */
  tipo_espaco_nome?: string;
  municipio: string;
  endereco_completo: string | null;
  status: string;
  natureza_uso: string | null;
  diretoria_vinculada: string | null;
  unidade_administrativa: string | null;
  autoridade_autorizadora: string | null;
  capacidade: number | null;
  horario_funcionamento: string | null;
  estrutura_disponivel: string | null;
  areas_disponiveis: string[];
  regras_de_uso: string | null;
  observacoes: string | null;
  fotos: string[];
  documentos: string[];
  created_at: string;
  updated_at: string;
  chefe_atual_id: string | null;
  chefe_atual_nome: string | null;
  chefe_atual_cargo: string | null;
  chefe_ato_numero: string | null;
  chefe_data_inicio: string | null;
  total_patrimonio: number;
  patrimonio_valor_total: number;
  patrimonio_bom_estado: number;
  patrimonio_manutencao: number;
  total_agendamentos: number;
  agendamentos_aprovados: number;
  agendamentos_pendentes: number;
  total_termos_cessao: number;
  termos_vigentes: number;
}

// Labels
const STATUS_LABELS: Record<string, string> = {
  ativa: 'Ativa',
  inativa: 'Inativa',
  manutencao: 'Em Manutenção',
  interditada: 'Interditada'
};

const NATUREZA_LABELS: Record<string, string> = {
  esportivo: 'Esportivo',
  cultural: 'Cultural',
  misto: 'Misto',
  lazer: 'Lazer'
};

const MUNICIPIOS_RORAIMA = [
  'Alto Alegre', 'Amajari', 'Boa Vista', 'Bonfim', 'Cantá',
  'Caracaraí', 'Caroebe', 'Iracema', 'Mucajaí', 'Normandia',
  'Pacaraima', 'Rorainópolis', 'São João da Baliza', 'São Luiz', 'Uiramutã'
];

// Campos disponíveis para exportação
const CAMPOS_DISPONIVEIS = [
  { key: 'codigo', label: 'Código', grupo: 'Identificação' },
  { key: 'nome', label: 'Nome', grupo: 'Identificação' },
  { key: 'tipo', label: 'Tipo', grupo: 'Identificação' },
  { key: 'municipio', label: 'Município', grupo: 'Localização' },
  { key: 'endereco', label: 'Endereço', grupo: 'Localização' },
  { key: 'status', label: 'Status', grupo: 'Situação' },
  { key: 'natureza', label: 'Natureza de Uso', grupo: 'Situação' },
  { key: 'diretoria', label: 'Diretoria Vinculada', grupo: 'Estrutura' },
  { key: 'capacidade', label: 'Capacidade', grupo: 'Características' },
  { key: 'horario', label: 'Horário de Funcionamento', grupo: 'Características' },
  { key: 'chefe', label: 'Chefe/Responsável', grupo: 'Gestão' },
  { key: 'patrimonio', label: 'Patrimônio', grupo: 'Acervos' },
  { key: 'agendamentos', label: 'Agendamentos', grupo: 'Acervos' },
  { key: 'termos', label: 'Termos de Cessão', grupo: 'Acervos' },
  { key: 'areas', label: 'Áreas Disponíveis', grupo: 'Características' },
  { key: 'regras', label: 'Regras de Uso', grupo: 'Características' },
  { key: 'observacoes', label: 'Observações', grupo: 'Outros' },
] as const;

// Componente de estatísticas
const StatCard = ({ title, value, icon: Icon, description, variant = 'default' }: {
  title: string;
  value: string | number;
  icon: React.ElementType;
  description?: string;
  variant?: 'default' | 'success' | 'warning' | 'danger';
}) => {
  const variantClasses = {
    default: 'bg-card border-border',
    success: 'bg-success/10 border-success/30',
    warning: 'bg-warning/10 border-warning/30',
    danger: 'bg-destructive/10 border-destructive/30'
  };

  return (
    <Card className={`${variantClasses[variant]} transition-shadow hover:shadow-md`}>
      <CardContent className="p-4">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-primary/10 rounded-lg">
            <Icon className="h-5 w-5 text-primary" aria-hidden="true" />
          </div>
          <div>
            <p className="text-2xl font-bold tabular-nums">{value}</p>
            <p className="text-sm text-muted-foreground">{title}</p>
            {description && (
              <p className="text-xs text-muted-foreground mt-1">{description}</p>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
};

function RelatoriosUnidadesLocaisContent() {
  const [unidades, setUnidades] = useState<UnidadeRelatorio[]>([]);
  const [loading, setLoading] = useState(true);
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Filtros
  const [searchTerm, setSearchTerm] = useState('');
  const [filterMunicipio, setFilterMunicipio] = useState<string>('all');
  const [filterTipo, setFilterTipo] = useState<string>('all');
  const { data: tiposEspaco } = useTiposEspacoUnidade();
  const nomeTipo = useNomeTipoEspacoDasUnidades();
  // Relatórios agrupam e filtram pelo tipo de espaço cadastrado, não pelo tipo antigo da view.
  const unidadesComTipo = useMemo(
    () => unidades.map(u => ({ ...u, tipo_espaco_nome: nomeTipo(u) })),
    [unidades, nomeTipo]
  );
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [filterNatureza, setFilterNatureza] = useState<string>('all');
  const [filterDiretoria, setFilterDiretoria] = useState<string>('all');
  const [filterComChefe, setFilterComChefe] = useState<boolean | 'all'>('all');
  const [filterComPatrimonio, setFilterComPatrimonio] = useState<boolean | 'all'>('all');
  const [filterComAgendamentos, setFilterComAgendamentos] = useState<boolean | 'all'>('all');
  
  // Colunas visíveis na tela
  const [visibleColumns, setVisibleColumns] = useState({
    codigo: true,
    nome: true,
    tipo: true,
    municipio: true,
    status: true,
    chefe: true,
    patrimonio: true,
    agendamentos: true,
    termos: false,
    diretoria: false,
    capacidade: false,
    natureza: false
  });

  // Configuração de exportação
  const [exportMode, setExportMode] = useState<'lista' | 'detalhado' | 'resumo'>('lista');
  const [exportCampos, setExportCampos] = useState<CamposRelatorio>({
    codigo: true,
    nome: true,
    tipo: true,
    municipio: true,
    endereco: false,
    status: true,
    natureza: false,
    diretoria: false,
    capacidade: false,
    horario: false,
    chefe: true,
    patrimonio: true,
    agendamentos: false,
    termos: false,
    areas: false,
    regras: false,
    observacoes: false,
  });
  const [exportIncluirEstatisticas, setExportIncluirEstatisticas] = useState(true);
  const [exportIncluirTotalizadores, setExportIncluirTotalizadores] = useState(true);

  useEffect(() => {
    loadUnidades();
  }, []);

  const loadUnidades = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('v_relatorio_unidades_locais')
        .select('*')
        .order('municipio')
        .order('nome_unidade');

      if (error) throw error;
      setUnidades((data as any[]) || []);
    } catch (error: any) {
      console.error('Erro ao carregar unidades:', error);
      toast.error('Erro ao carregar dados das unidades');
    } finally {
      setLoading(false);
    }
  };

  // Filtrar unidades
  const filteredUnidades = useMemo(() => {
    return unidadesComTipo.filter(u => {
      // Busca textual
      if (searchTerm) {
        const search = searchTerm.toLowerCase();
        const matchSearch = 
          u.nome_unidade?.toLowerCase().includes(search) ||
          u.codigo_unidade?.toLowerCase().includes(search) ||
          u.municipio?.toLowerCase().includes(search) ||
          u.chefe_atual_nome?.toLowerCase().includes(search);
        if (!matchSearch) return false;
      }

      // Filtros de select
      if (filterMunicipio !== 'all' && u.municipio !== filterMunicipio) return false;
      if (filterTipo !== 'all' && u.tipo_espaco_nome !== filterTipo) return false;
      if (filterStatus !== 'all' && u.status !== filterStatus) return false;
      if (filterNatureza !== 'all' && u.natureza_uso !== filterNatureza) return false;
      if (filterDiretoria !== 'all' && u.diretoria_vinculada !== filterDiretoria) return false;

      // Filtros booleanos
      if (filterComChefe === true && !u.chefe_atual_id) return false;
      if (filterComChefe === false && u.chefe_atual_id) return false;
      if (filterComPatrimonio === true && u.total_patrimonio === 0) return false;
      if (filterComPatrimonio === false && u.total_patrimonio > 0) return false;
      if (filterComAgendamentos === true && u.total_agendamentos === 0) return false;
      if (filterComAgendamentos === false && u.total_agendamentos > 0) return false;

      return true;
    });
  }, [unidadesComTipo, searchTerm, filterMunicipio, filterTipo, filterStatus, filterNatureza, filterDiretoria, filterComChefe, filterComPatrimonio, filterComAgendamentos]);

  // Estatísticas
  const stats = useMemo(() => {
    const total = filteredUnidades.length;
    const ativas = filteredUnidades.filter(u => u.status === 'ativa').length;
    const manutencao = filteredUnidades.filter(u => u.status === 'manutencao').length;
    const interditadas = filteredUnidades.filter(u => u.status === 'interditada').length;
    const comChefe = filteredUnidades.filter(u => u.chefe_atual_id).length;
    const semChefe = total - comChefe;
    const totalPatrimonio = filteredUnidades.reduce((acc, u) => acc + u.total_patrimonio, 0);
    const valorPatrimonio = filteredUnidades.reduce((acc, u) => acc + u.patrimonio_valor_total, 0);
    const totalAgendamentos = filteredUnidades.reduce((acc, u) => acc + u.total_agendamentos, 0);
    const agendamentosPendentes = filteredUnidades.reduce((acc, u) => acc + u.agendamentos_pendentes, 0);
    const termosVigentes = filteredUnidades.reduce((acc, u) => acc + u.termos_vigentes, 0);
    
    // Por tipo
    const contagemPorTipo = new Map<string, number>();
    filteredUnidades.forEach(u => {
      const nome = u.tipo_espaco_nome || 'Não informado';
      contagemPorTipo.set(nome, (contagemPorTipo.get(nome) ?? 0) + 1);
    });
    const porTipo = Array.from(contagemPorTipo, ([nome, quantidade]) => ({ tipo: nome, label: nome, quantidade }))
      .sort((a, b) => b.quantidade - a.quantidade || a.label.localeCompare(b.label, 'pt-BR'));

    // Por município
    const porMunicipio = MUNICIPIOS_RORAIMA.map(mun => ({
      municipio: mun,
      quantidade: filteredUnidades.filter(u => u.municipio === mun).length
    })).filter(m => m.quantidade > 0).sort((a, b) => b.quantidade - a.quantidade);

    return {
      total, ativas, manutencao, interditadas, comChefe, semChefe,
      totalPatrimonio, valorPatrimonio, totalAgendamentos, agendamentosPendentes,
      termosVigentes, porTipo, porMunicipio
    };
  }, [filteredUnidades]);

  // Limpar filtros
  const clearFilters = () => {
    setSearchTerm('');
    setFilterMunicipio('all');
    setFilterTipo('all');
    setFilterStatus('all');
    setFilterNatureza('all');
    setFilterDiretoria('all');
    setFilterComChefe('all');
    setFilterComPatrimonio('all');
    setFilterComAgendamentos('all');
  };

  const hasActiveFilters = searchTerm || filterMunicipio !== 'all' || filterTipo !== 'all' || 
    filterStatus !== 'all' || filterNatureza !== 'all' || filterDiretoria !== 'all' ||
    filterComChefe !== 'all' || filterComPatrimonio !== 'all' || filterComAgendamentos !== 'all';

  // Exportar para CSV
  const exportToCSV = () => {
    const headers = [
      'Código', 'Nome', 'Tipo', 'Município', 'Status', 'Natureza',
      'Diretoria', 'Chefe Atual', 'Total Patrimônio', 'Valor Patrimônio',
      'Total Agendamentos', 'Termos Vigentes', 'Capacidade', 'Endereço'
    ];

    const rows = filteredUnidades.map(u => [
      u.codigo_unidade,
      u.nome_unidade,
      u.tipo_espaco_nome || '',
      u.municipio,
      STATUS_LABELS[u.status] || u.status,
      u.natureza_uso ? NATUREZA_LABELS[u.natureza_uso] || u.natureza_uso : '',
      u.diretoria_vinculada || '',
      u.chefe_atual_nome || '',
      u.total_patrimonio,
      u.patrimonio_valor_total.toFixed(2),
      u.total_agendamentos,
      u.termos_vigentes,
      u.capacidade || '',
      u.endereco_completo || ''
    ]);

    const csvContent = [headers.join(';'), ...rows.map(r => r.join(';'))].join('\n');
    const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `relatorio-unidades-${format(new Date(), 'yyyy-MM-dd')}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success('Relatório CSV exportado com sucesso!');
  };

  // Exportar para PDF
  const exportToPDF = async () => {
    setExporting(true);
    try {
      const config: ConfiguracaoRelatorio = {
        titulo: 'RELATÓRIO DE UNIDADES LOCAIS',
        subtitulo: hasActiveFilters ? 'Relatório com filtros aplicados' : 'Relatório completo do acervo',
        modo: exportMode,
        campos: exportCampos,
        filtros: {
          municipio: filterMunicipio,
          tipo: filterTipo,
          status: filterStatus,
          natureza: filterNatureza,
          diretoria: filterDiretoria,
          comChefe: filterComChefe,
          comPatrimonio: filterComPatrimonio,
          comAgendamentos: filterComAgendamentos,
          busca: searchTerm,
        },
        incluirEstatisticas: exportIncluirEstatisticas,
        incluirTotalizadores: exportIncluirTotalizadores,
      };

      await downloadRelatorioUnidadesPDF(filteredUnidades as UnidadeRelatorioData[], config);
      toast.success('Relatório PDF exportado com sucesso!');
      setExportDialogOpen(false);
    } catch (error) {
      console.error('Erro ao exportar PDF:', error);
      toast.error('Erro ao exportar relatório PDF');
    } finally {
      setExporting(false);
    }
  };

  // Selecionar/desmarcar todos os campos
  const toggleAllCampos = (selected: boolean) => {
    setExportCampos({
      codigo: selected,
      nome: selected,
      tipo: selected,
      municipio: selected,
      endereco: selected,
      status: selected,
      natureza: selected,
      diretoria: selected,
      capacidade: selected,
      horario: selected,
      chefe: selected,
      patrimonio: selected,
      agendamentos: selected,
      termos: selected,
      areas: selected,
      regras: selected,
      observacoes: selected,
    });
  };

  // Diretorias únicas
  const diretorias = useMemo(() => {
    return [...new Set(unidades.map(u => u.diretoria_vinculada).filter(Boolean))];
  }, [unidades]);

  // Agrupar campos por categoria
  const camposPorGrupo = useMemo(() => {
    const grupos: Record<string, typeof CAMPOS_DISPONIVEIS[number][]> = {};
    CAMPOS_DISPONIVEIS.forEach(campo => {
      if (!grupos[campo.grupo]) {
        grupos[campo.grupo] = [];
      }
      grupos[campo.grupo].push(campo);
    });
    return grupos;
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-96" role="status" aria-label="Carregando relatório">
        <Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden="true" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        migalhas={[{ rotulo: "Unidades locais", href: "/unidades" }, { rotulo: "Relatórios" }]}
        titulo="Relatórios de unidades locais"
        descricao="Visão completa do acervo de unidades esportivas e culturais"
        acoes={
          <>
            <Button variant="outline" onClick={loadUnidades}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Atualizar
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Exportar
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setExportDialogOpen(true)}>
                  <FileText className="h-4 w-4 mr-2" aria-hidden="true" />
                  Exportar PDF (personalizado)
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={exportToCSV}>
                  <FileSpreadsheet className="h-4 w-4 mr-2" aria-hidden="true" />
                  Exportar CSV (todos os campos)
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />

      {/* Estatísticas principais */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
        <StatCard
          title="Total de Unidades"
          value={stats.total}
          icon={Building2}
        />
        <StatCard
          title="Ativas"
          value={stats.ativas}
          icon={CheckCircle}
          variant="success"
        />
        <StatCard
          title="Em Manutenção"
          value={stats.manutencao}
          icon={Clock}
          variant="warning"
        />
        <StatCard
          title="Sem Chefe"
          value={stats.semChefe}
          icon={Users}
          variant={stats.semChefe > 0 ? 'danger' : 'default'}
        />
        <StatCard
          title="Itens de Patrimônio"
          value={stats.totalPatrimonio}
          icon={Package}
        />
        <StatCard
          title="Agendamentos Pendentes"
          value={stats.agendamentosPendentes}
          icon={Calendar}
          variant={stats.agendamentosPendentes > 0 ? 'warning' : 'default'}
        />
      </div>

      <Tabs defaultValue="lista" className="space-y-4">
        <TabsList>
          <TabsTrigger value="lista">
            <FileText className="h-4 w-4 mr-2" aria-hidden="true" />
            Lista detalhada
          </TabsTrigger>
          <TabsTrigger value="resumo">
            <BarChart3 className="h-4 w-4 mr-2" aria-hidden="true" />
            Resumo por categoria
          </TabsTrigger>
        </TabsList>

        <TabsContent value="lista" className="space-y-4">
          {/* Filtros */}
          <Collapsible open={filtersOpen} onOpenChange={setFiltersOpen}>
            <Card>
              <CardHeader className="pb-3">
                <CollapsibleTrigger className="flex items-center justify-between w-full">
                  <div className="flex items-center gap-2">
                    <Filter className="h-5 w-5" aria-hidden="true" />
                    <CardTitle className="text-lg">Filtros</CardTitle>
                    {hasActiveFilters && (
                      <Badge variant="secondary" className="ml-2">
                        {filteredUnidades.length} de {unidades.length}
                      </Badge>
                    )}
                  </div>
                  <ChevronDown className={`h-5 w-5 transition-transform ${filtersOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
                </CollapsibleTrigger>
              </CardHeader>
              <CollapsibleContent>
                <CardContent className="space-y-4">
                  {/* Busca */}
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    <Input
                      aria-label="Buscar por nome, código, município ou chefe"
                      placeholder="Buscar por nome, código, município ou chefe..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="pl-10"
                    />
                  </div>

                  {/* Filtros principais */}
                  <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="filtro-municipio">Município</Label>
                      <Select value={filterMunicipio} onValueChange={setFilterMunicipio}>
                        <SelectTrigger id="filtro-municipio">
                          <SelectValue placeholder="Todos" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Todos</SelectItem>
                          {MUNICIPIOS_RORAIMA.map(mun => (
                            <SelectItem key={mun} value={mun}>{mun}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="filtro-tipo">Tipo</Label>
                      <Select value={filterTipo} onValueChange={setFilterTipo}>
                        <SelectTrigger id="filtro-tipo">
                          <SelectValue placeholder="Todos" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Todos</SelectItem>
                          {(tiposEspaco ?? []).map(t => (
                            <SelectItem key={t.id} value={t.nome}>{t.nome}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="filtro-status">Status</Label>
                      <Select value={filterStatus} onValueChange={setFilterStatus}>
                        <SelectTrigger id="filtro-status">
                          <SelectValue placeholder="Todos" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Todos</SelectItem>
                          {Object.entries(STATUS_LABELS).map(([key, label]) => (
                            <SelectItem key={key} value={key}>{label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="filtro-natureza">Natureza de Uso</Label>
                      <Select value={filterNatureza} onValueChange={setFilterNatureza}>
                        <SelectTrigger id="filtro-natureza">
                          <SelectValue placeholder="Todas" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Todas</SelectItem>
                          {Object.entries(NATUREZA_LABELS).map(([key, label]) => (
                            <SelectItem key={key} value={key}>{label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="filtro-diretoria">Diretoria</Label>
                      <Select value={filterDiretoria} onValueChange={setFilterDiretoria}>
                        <SelectTrigger id="filtro-diretoria">
                          <SelectValue placeholder="Todas" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Todas</SelectItem>
                          {diretorias.map(dir => (
                            <SelectItem key={dir} value={dir!}>{dir}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {/* Filtros avançados */}
                  <div className="flex flex-wrap gap-6 pt-2">
                    <div className="flex items-center gap-2">
                      <Label htmlFor="filtro-com-chefe">Com chefe:</Label>
                      <Select 
                        value={filterComChefe === 'all' ? 'all' : filterComChefe ? 'sim' : 'nao'}
                        onValueChange={(v) => setFilterComChefe(v === 'all' ? 'all' : v === 'sim')}
                      >
                        <SelectTrigger id="filtro-com-chefe" className="w-24">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Todos</SelectItem>
                          <SelectItem value="sim">Sim</SelectItem>
                          <SelectItem value="nao">Não</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="flex items-center gap-2">
                      <Label htmlFor="filtro-com-patrimonio">Com patrimônio:</Label>
                      <Select 
                        value={filterComPatrimonio === 'all' ? 'all' : filterComPatrimonio ? 'sim' : 'nao'}
                        onValueChange={(v) => setFilterComPatrimonio(v === 'all' ? 'all' : v === 'sim')}
                      >
                        <SelectTrigger id="filtro-com-patrimonio" className="w-24">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Todos</SelectItem>
                          <SelectItem value="sim">Sim</SelectItem>
                          <SelectItem value="nao">Não</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="flex items-center gap-2">
                      <Label htmlFor="filtro-com-agendamentos">Com agendamentos:</Label>
                      <Select 
                        value={filterComAgendamentos === 'all' ? 'all' : filterComAgendamentos ? 'sim' : 'nao'}
                        onValueChange={(v) => setFilterComAgendamentos(v === 'all' ? 'all' : v === 'sim')}
                      >
                        <SelectTrigger id="filtro-com-agendamentos" className="w-24">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Todos</SelectItem>
                          <SelectItem value="sim">Sim</SelectItem>
                          <SelectItem value="nao">Não</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    {hasActiveFilters && (
                      <Button variant="ghost" size="sm" onClick={clearFilters}>
                        <X className="h-4 w-4 mr-1" aria-hidden="true" />
                        Limpar filtros
                      </Button>
                    )}
                  </div>
                </CardContent>
              </CollapsibleContent>
            </Card>
          </Collapsible>

          {/* Tabela de visualização */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-lg flex items-center gap-2">
                  <Eye className="h-5 w-5" aria-hidden="true" />
                  Visualização em Tela
                </CardTitle>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm">
                      <Settings2 className="h-4 w-4 mr-2" aria-hidden="true" />
                      Colunas
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    <div className="p-2 space-y-2">
                      {Object.entries(visibleColumns).map(([key, value]) => (
                        <div key={key} className="flex items-center gap-2">
                          <Checkbox
                            id={`col-${key}`}
                            checked={value}
                            onCheckedChange={(checked) => 
                              setVisibleColumns(prev => ({ ...prev, [key]: !!checked }))
                            }
                          />
                          <Label htmlFor={`col-${key}`} className="text-sm capitalize cursor-pointer">
                            {key === 'codigo' ? 'Código' :
                             key === 'nome' ? 'Nome' :
                             key === 'tipo' ? 'Tipo' :
                             key === 'municipio' ? 'Município' :
                             key === 'status' ? 'Status' :
                             key === 'chefe' ? 'Chefe' :
                             key === 'patrimonio' ? 'Patrimônio' :
                             key === 'agendamentos' ? 'Agendamentos' :
                             key === 'termos' ? 'Termos' :
                             key === 'diretoria' ? 'Diretoria' :
                             key === 'capacidade' ? 'Capacidade' :
                             key === 'natureza' ? 'Natureza' : key}
                          </Label>
                        </div>
                      ))}
                    </div>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <ScrollArea className="h-[600px]">
                <Table>
                  <TableHeader className="sticky top-0 bg-card z-10">
                    <TableRow>
                      {visibleColumns.codigo && <TableHead className="w-28">Código</TableHead>}
                      {visibleColumns.nome && <TableHead>Nome</TableHead>}
                      {visibleColumns.tipo && <TableHead className="w-32">Tipo</TableHead>}
                      {visibleColumns.municipio && <TableHead className="w-32">Município</TableHead>}
                      {visibleColumns.status && <TableHead className="w-28">Status</TableHead>}
                      {visibleColumns.chefe && <TableHead>Chefe Atual</TableHead>}
                      {visibleColumns.patrimonio && <TableHead className="w-24 text-center">Patrimônio</TableHead>}
                      {visibleColumns.agendamentos && <TableHead className="w-28 text-center">Agendamentos</TableHead>}
                      {visibleColumns.termos && <TableHead className="w-20 text-center">Termos</TableHead>}
                      {visibleColumns.diretoria && <TableHead>Diretoria</TableHead>}
                      {visibleColumns.capacidade && <TableHead className="w-24 text-center">Capacidade</TableHead>}
                      {visibleColumns.natureza && <TableHead className="w-28">Natureza</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredUnidades.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={12} className="text-center py-8 text-muted-foreground">
                          Nenhuma unidade encontrada com os filtros aplicados
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredUnidades.map((unidade) => (
                        <TableRow key={unidade.id} className="hover:bg-muted/50">
                          {visibleColumns.codigo && (
                            <TableCell className="font-mono text-sm">
                              {unidade.codigo_unidade}
                            </TableCell>
                          )}
                          {visibleColumns.nome && (
                            <TableCell className="font-medium">
                              {unidade.nome_unidade}
                            </TableCell>
                          )}
                          {visibleColumns.tipo && (
                            <TableCell>
                              <Badge variant="outline">
                                {unidade.tipo_espaco_nome}
                              </Badge>
                            </TableCell>
                          )}
                          {visibleColumns.municipio && (
                            <TableCell>
                              <div className="flex items-center gap-1">
                                <MapPin className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
                                {unidade.municipio}
                              </div>
                            </TableCell>
                          )}
                          {visibleColumns.status && (
                            <TableCell>
                              <StatusUnidadeBadge status={unidade.status} />
                            </TableCell>
                          )}
                          {visibleColumns.chefe && (
                            <TableCell>
                              {unidade.chefe_atual_nome ? (
                                <div>
                                  <p className="text-sm font-medium">{unidade.chefe_atual_nome}</p>
                                  <p className="text-xs text-muted-foreground">{unidade.chefe_atual_cargo}</p>
                                </div>
                              ) : (
                                <span className="text-muted-foreground text-sm italic">Sem chefe</span>
                              )}
                            </TableCell>
                          )}
                          {visibleColumns.patrimonio && (
                            <TableCell className="text-center">
                              {unidade.total_patrimonio > 0 ? (
                                <div>
                                  <span className="font-medium">{unidade.total_patrimonio}</span>
                                  <p className="text-xs text-muted-foreground">
                                    R$ {unidade.patrimonio_valor_total.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                  </p>
                                </div>
                              ) : (
                                <span className="text-muted-foreground">-</span>
                              )}
                            </TableCell>
                          )}
                          {visibleColumns.agendamentos && (
                            <TableCell className="text-center">
                              {unidade.total_agendamentos > 0 ? (
                                <div>
                                  <span className="font-medium">{unidade.total_agendamentos}</span>
                                  {unidade.agendamentos_pendentes > 0 && (
                                    <Badge variant="outline" className="ml-1 text-xs">
                                      {unidade.agendamentos_pendentes} pend.
                                    </Badge>
                                  )}
                                </div>
                              ) : (
                                <span className="text-muted-foreground">-</span>
                              )}
                            </TableCell>
                          )}
                          {visibleColumns.termos && (
                            <TableCell className="text-center">
                              {unidade.termos_vigentes > 0 ? (
                                <Badge variant="secondary">{unidade.termos_vigentes}</Badge>
                              ) : (
                                <span className="text-muted-foreground">-</span>
                              )}
                            </TableCell>
                          )}
                          {visibleColumns.diretoria && (
                            <TableCell>{unidade.diretoria_vinculada || '-'}</TableCell>
                          )}
                          {visibleColumns.capacidade && (
                            <TableCell className="text-center">
                              {unidade.capacidade || '-'}
                            </TableCell>
                          )}
                          {visibleColumns.natureza && (
                            <TableCell>
                              {unidade.natureza_uso ? NATUREZA_LABELS[unidade.natureza_uso] || unidade.natureza_uso : '-'}
                            </TableCell>
                          )}
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </ScrollArea>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="resumo" className="space-y-4">
          <div className="grid md:grid-cols-2 gap-6">
            {/* Por Tipo */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Building2 className="h-5 w-5" aria-hidden="true" />
                  Por Tipo de Unidade
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {stats.porTipo.map(item => (
                    <div key={item.tipo} className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="w-3 h-3 rounded-full bg-primary" />
                        <span>{item.label}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="secondary">{item.quantidade}</Badge>
                        <span className="text-sm text-muted-foreground w-12 text-right">
                          {((item.quantidade / stats.total) * 100).toFixed(1)}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            {/* Por Município */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <MapPin className="h-5 w-5" aria-hidden="true" />
                  Por Município
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ScrollArea className="h-[300px]">
                  <div className="space-y-3">
                    {stats.porMunicipio.map(item => (
                      <div key={item.municipio} className="flex items-center justify-between">
                        <span>{item.municipio}</span>
                        <div className="flex items-center gap-2">
                          <Badge variant="secondary">{item.quantidade}</Badge>
                          <div className="w-24 h-2 bg-muted rounded-full overflow-hidden">
                            <div 
                              className="h-full bg-primary rounded-full"
                              style={{ width: `${(item.quantidade / stats.total) * 100}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </ScrollArea>
              </CardContent>
            </Card>

            {/* Patrimônio */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Package className="h-5 w-5" aria-hidden="true" />
                  Resumo do Patrimônio
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="p-4 bg-muted rounded-lg">
                      <p className="text-2xl font-bold">{stats.totalPatrimonio}</p>
                      <p className="text-sm text-muted-foreground">Total de Itens</p>
                    </div>
                    <div className="p-4 bg-muted rounded-lg">
                      <p className="text-2xl font-bold">
                        R$ {stats.valorPatrimonio.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </p>
                      <p className="text-sm text-muted-foreground">Valor Estimado</p>
                    </div>
                  </div>
                  <Separator />
                  <div className="space-y-2">
                    <div className="flex justify-between text-sm">
                      <span>Unidades com patrimônio</span>
                      <span className="font-medium">
                        {filteredUnidades.filter(u => u.total_patrimonio > 0).length}
                      </span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span>Unidades sem patrimônio</span>
                      <span className="font-medium">
                        {filteredUnidades.filter(u => u.total_patrimonio === 0).length}
                      </span>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Agendamentos */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Calendar className="h-5 w-5" aria-hidden="true" />
                  Resumo de Agendamentos
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="p-4 bg-muted rounded-lg">
                      <p className="text-2xl font-bold">{stats.totalAgendamentos}</p>
                      <p className="text-sm text-muted-foreground">Total</p>
                    </div>
                    <div className="p-4 bg-warning/10 rounded-lg">
                      <p className="text-2xl font-bold text-warning">
                        {stats.agendamentosPendentes}
                      </p>
                      <p className="text-sm text-muted-foreground">Pendentes</p>
                    </div>
                  </div>
                  <Separator />
                  <div className="space-y-2">
                    <div className="flex justify-between text-sm">
                      <span>Termos de cessão vigentes</span>
                      <span className="font-medium">{stats.termosVigentes}</span>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {/* Modal de Exportação PDF */}
      <Dialog open={exportDialogOpen} onOpenChange={setExportDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileDown className="h-5 w-5" />
              Exportar Relatório PDF
            </DialogTitle>
            <DialogDescription>
              Configure as opções de exportação. Selecione o modo, os campos desejados e as opções adicionais.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-6 py-4">
            {/* Modo de Exportação */}
            <div className="space-y-3">
              <Label className="text-base font-semibold">Modo de Exportação</Label>
              <RadioGroup 
                value={exportMode} 
                onValueChange={(v) => setExportMode(v as 'lista' | 'detalhado' | 'resumo')}
                className="grid grid-cols-3 gap-4"
              >
                <div className="flex items-center space-x-2 border rounded-lg p-3 cursor-pointer hover:bg-muted/50">
                  <RadioGroupItem value="lista" id="mode-lista" />
                  <Label htmlFor="mode-lista" className="cursor-pointer flex-1">
                    <div className="flex items-center gap-2">
                      <List className="h-4 w-4" />
                      <span className="font-medium">Lista</span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      Tabela compacta com todos os registros
                    </p>
                  </Label>
                </div>
                <div className="flex items-center space-x-2 border rounded-lg p-3 cursor-pointer hover:bg-muted/50">
                  <RadioGroupItem value="detalhado" id="mode-detalhado" />
                  <Label htmlFor="mode-detalhado" className="cursor-pointer flex-1">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4" />
                      <span className="font-medium">Detalhado</span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      Ficha completa de cada unidade
                    </p>
                  </Label>
                </div>
                <div className="flex items-center space-x-2 border rounded-lg p-3 cursor-pointer hover:bg-muted/50">
                  <RadioGroupItem value="resumo" id="mode-resumo" />
                  <Label htmlFor="mode-resumo" className="cursor-pointer flex-1">
                    <div className="flex items-center gap-2">
                      <LayoutGrid className="h-4 w-4" />
                      <span className="font-medium">Resumo</span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      Estatísticas e totalizadores
                    </p>
                  </Label>
                </div>
              </RadioGroup>
            </div>

            <Separator />

            {/* Seleção de Campos */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label className="text-base font-semibold">Campos para Exportação</Label>
                <div className="flex gap-2">
                  <Button variant="ghost" size="sm" onClick={() => toggleAllCampos(true)}>
                    Selecionar todos
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => toggleAllCampos(false)}>
                    Limpar
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-6">
                {Object.entries(camposPorGrupo).map(([grupo, campos]) => (
                  <div key={grupo} className="space-y-2">
                    <p className="text-sm font-medium text-muted-foreground">{grupo}</p>
                    <div className="space-y-2">
                      {campos.map(campo => (
                        <div key={campo.key} className="flex items-center gap-2">
                          <Checkbox
                            id={`export-${campo.key}`}
                            checked={exportCampos[campo.key as keyof CamposRelatorio]}
                            onCheckedChange={(checked) => 
                              setExportCampos(prev => ({ ...prev, [campo.key]: !!checked }))
                            }
                          />
                          <Label htmlFor={`export-${campo.key}`} className="text-sm cursor-pointer">
                            {campo.label}
                          </Label>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <Separator />

            {/* Opções Adicionais */}
            <div className="space-y-3">
              <Label className="text-base font-semibold">Opções Adicionais</Label>
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <Label htmlFor="incluir-estatisticas" className="cursor-pointer">
                      Incluir estatísticas
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      Adiciona resumo estatístico no início do relatório
                    </p>
                  </div>
                  <Switch
                    id="incluir-estatisticas"
                    checked={exportIncluirEstatisticas}
                    onCheckedChange={setExportIncluirEstatisticas}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <div>
                    <Label htmlFor="incluir-totalizadores" className="cursor-pointer">
                      Incluir totalizadores
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      Adiciona totais ao final do relatório
                    </p>
                  </div>
                  <Switch
                    id="incluir-totalizadores"
                    checked={exportIncluirTotalizadores}
                    onCheckedChange={setExportIncluirTotalizadores}
                  />
                </div>
              </div>
            </div>

            {/* Info sobre filtros */}
            {hasActiveFilters && (
              <div className="p-3 bg-muted rounded-lg">
                <p className="text-sm">
                  <strong>Nota:</strong> O relatório será gerado com os filtros atualmente aplicados 
                  ({filteredUnidades.length} de {unidades.length} unidades).
                </p>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setExportDialogOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={exportToPDF} disabled={exporting}>
              {exporting ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Gerando PDF...
                </>
              ) : (
                <>
                  <FileDown className="h-4 w-4 mr-2" />
                  Exportar PDF
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function RelatoriosUnidadesLocaisPage() {
  return (
    <ProtectedRoute requiredModule="patrimonio">
      <ModuleLayout module="patrimonio">
        <RelatoriosUnidadesLocaisContent />
      </ModuleLayout>
    </ProtectedRoute>
  );
}
