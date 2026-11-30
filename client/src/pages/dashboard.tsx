import { useState, useCallback, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { Plus, LayoutDashboard, Trash2, GripVertical, BarChart3, LineChart, PieChart, TrendingUp, Move, Pencil, ChevronRight, ChevronDown, ArrowLeft, TableIcon, Layers } from "lucide-react";
import { Link } from "wouter";
import GridLayout from "react-grid-layout/legacy";
import "react-grid-layout/css/styles.css";
import "react-resizable/css/styles.css";
import type { Dashboard, AnalysisDataset } from "@shared/schema";

interface DrillDownState {
  widgetId: string;
  filters: { column: string; value: string }[];
  breadcrumb: string[];
}

interface LayoutItem {
  i: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
import {
  LineChart as RechartsLineChart,
  Line,
  BarChart,
  Bar,
  PieChart as RechartsPieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  AreaChart,
  Area,
} from "recharts";

interface WidgetConfig {
  id: string;
  type: "bar" | "line" | "pie" | "area" | "kpi" | "pivot" | "table";
  title: string;
  datasetId: string;
  xColumn: string;
  yColumn: string;
  aggregation: "sum" | "avg" | "count" | "max" | "min";
  drillDownColumn?: string;
  tabId?: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface DashboardTab {
  id: string;
  name: string;
}

interface DashboardLayout {
  widgets: WidgetConfig[];
  tabs?: DashboardTab[];
}

const CHART_COLORS = ["#8884d8", "#82ca9d", "#ffc658", "#ff7300", "#00C49F", "#FFBB28", "#FF8042"];

export default function DashboardPage() {
  const { toast } = useToast();
  const [selectedDashboard, setSelectedDashboard] = useState<Dashboard | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [newDashboardName, setNewDashboardName] = useState("");
  const [isAddingWidget, setIsAddingWidget] = useState(false);
  const [isEditingWidget, setIsEditingWidget] = useState(false);
  const [editingWidgetId, setEditingWidgetId] = useState<string | null>(null);
  const [activeTabId, setActiveTabId] = useState<string>("default");
  const [drillDownStates, setDrillDownStates] = useState<Map<string, DrillDownState>>(new Map());
  const [isAddingTab, setIsAddingTab] = useState(false);
  const [newTabName, setNewTabName] = useState("");
  const [newWidget, setNewWidget] = useState<Partial<WidgetConfig>>({
    type: "bar",
    aggregation: "sum",
    tabId: "default",
  });

  const { data: dashboards = [], isLoading: dashboardsLoading } = useQuery<Dashboard[]>({
    queryKey: ["/api/dashboards"],
  });

  const { data: datasets = [] } = useQuery<AnalysisDataset[]>({
    queryKey: ["/api/analysis-datasets"],
  });

  const createDashboard = useMutation({
    mutationFn: async (name: string) => {
      return apiRequest("/api/dashboards", {
        method: "POST",
        body: JSON.stringify({ name, layout: { widgets: [] } }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/dashboards"] });
      setIsCreating(false);
      setNewDashboardName("");
      toast({ title: "대시보드 생성 완료" });
    },
  });

  const updateDashboard = useMutation({
    mutationFn: async ({ id, layout }: { id: string; layout: DashboardLayout }) => {
      return apiRequest(`/api/dashboards/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ layout }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/dashboards"] });
      toast({ title: "대시보드 저장 완료" });
    },
  });

  const deleteDashboard = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest(`/api/dashboards/${id}`, { method: "DELETE" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/dashboards"] });
      setSelectedDashboard(null);
      toast({ title: "대시보드 삭제 완료" });
    },
  });

  const handleAddWidget = useCallback(() => {
    if (!selectedDashboard || !newWidget.title || !newWidget.datasetId || !newWidget.xColumn || !newWidget.yColumn) {
      toast({ title: "모든 필드를 입력해주세요", variant: "destructive" });
      return;
    }

    const layout = (selectedDashboard.layout as DashboardLayout) || { widgets: [], tabs: [] };
    const newWidgetConfig: WidgetConfig = {
      id: `widget-${Date.now()}`,
      type: newWidget.type as WidgetConfig["type"],
      title: newWidget.title,
      datasetId: newWidget.datasetId,
      xColumn: newWidget.xColumn,
      yColumn: newWidget.yColumn,
      aggregation: newWidget.aggregation as WidgetConfig["aggregation"],
      drillDownColumn: newWidget.drillDownColumn,
      tabId: newWidget.tabId || "default",
      x: 0,
      y: layout.widgets.filter(w => (w.tabId || "default") === (newWidget.tabId || "default")).length,
      w: 6,
      h: 4,
    };

    const updatedLayout = { ...layout, widgets: [...layout.widgets, newWidgetConfig] };
    updateDashboard.mutate({ id: selectedDashboard.id, layout: updatedLayout });
    setIsAddingWidget(false);
    setNewWidget({ type: "bar", aggregation: "sum", tabId: activeTabId });
  }, [selectedDashboard, newWidget, activeTabId, updateDashboard, toast]);

  const handleRemoveWidget = useCallback((widgetId: string) => {
    if (!selectedDashboard) return;
    const layout = (selectedDashboard.layout as DashboardLayout) || { widgets: [] };
    const updatedLayout = { widgets: layout.widgets.filter(w => w.id !== widgetId) };
    updateDashboard.mutate({ id: selectedDashboard.id, layout: updatedLayout });
  }, [selectedDashboard, updateDashboard]);

  const handleEditWidget = useCallback((widget: WidgetConfig) => {
    setNewWidget({
      type: widget.type,
      title: widget.title,
      datasetId: widget.datasetId,
      xColumn: widget.xColumn,
      yColumn: widget.yColumn,
      aggregation: widget.aggregation,
    });
    setEditingWidgetId(widget.id);
    setIsEditingWidget(true);
  }, []);

  const handleSaveEditedWidget = useCallback(() => {
    if (!selectedDashboard || !editingWidgetId || !newWidget.title || !newWidget.datasetId || !newWidget.xColumn || !newWidget.yColumn) {
      toast({ title: "모든 필드를 입력해주세요", variant: "destructive" });
      return;
    }

    const layout = (selectedDashboard.layout as DashboardLayout) || { widgets: [] };
    const updatedWidgets = layout.widgets.map(w => {
      if (w.id === editingWidgetId) {
        return {
          ...w,
          type: newWidget.type as WidgetConfig["type"],
          title: newWidget.title!,
          datasetId: newWidget.datasetId!,
          xColumn: newWidget.xColumn!,
          yColumn: newWidget.yColumn!,
          aggregation: newWidget.aggregation as WidgetConfig["aggregation"],
        };
      }
      return w;
    });

    updateDashboard.mutate({ id: selectedDashboard.id, layout: { widgets: updatedWidgets } });
    setIsEditingWidget(false);
    setEditingWidgetId(null);
    setNewWidget({ type: "bar", aggregation: "sum" });
  }, [selectedDashboard, editingWidgetId, newWidget, updateDashboard, toast]);

  const handleLayoutChange = useCallback((newLayout: LayoutItem[]) => {
    if (!selectedDashboard) return;
    const currentLayout = (selectedDashboard.layout as DashboardLayout) || { widgets: [] };
    const updatedWidgets = currentLayout.widgets.map(widget => {
      const layoutItem = newLayout.find(l => l.i === widget.id);
      if (layoutItem) {
        return { ...widget, x: layoutItem.x, y: layoutItem.y, w: layoutItem.w, h: layoutItem.h };
      }
      return widget;
    });
    updateDashboard.mutate({ id: selectedDashboard.id, layout: { widgets: updatedWidgets } });
  }, [selectedDashboard, updateDashboard]);

  const selectedDataset = datasets.find(d => d.id === newWidget.datasetId);
  const selectedDatasetColumns = selectedDataset?.columns || [];

  const currentLayout = selectedDashboard ? (selectedDashboard.layout as DashboardLayout) : null;
  const dashboardTabs = useMemo(() => {
    return currentLayout?.tabs || [{ id: "default", name: "기본" }];
  }, [currentLayout?.tabs]);

  const handleDrillDown = useCallback((widgetId: string, column: string, value: string) => {
    setDrillDownStates(prev => {
      const newMap = new Map(prev);
      const existing = newMap.get(widgetId);
      if (existing) {
        newMap.set(widgetId, {
          ...existing,
          filters: [...existing.filters, { column, value }],
          breadcrumb: [...existing.breadcrumb, value]
        });
      } else {
        newMap.set(widgetId, {
          widgetId,
          filters: [{ column, value }],
          breadcrumb: [value]
        });
      }
      return newMap;
    });
  }, []);

  const handleDrillUp = useCallback((widgetId: string) => {
    setDrillDownStates(prev => {
      const newMap = new Map(prev);
      const existing = newMap.get(widgetId);
      if (existing && existing.filters.length > 1) {
        newMap.set(widgetId, {
          ...existing,
          filters: existing.filters.slice(0, -1),
          breadcrumb: existing.breadcrumb.slice(0, -1)
        });
      } else {
        newMap.delete(widgetId);
      }
      return newMap;
    });
  }, []);

  const handleResetDrillDown = useCallback((widgetId: string) => {
    setDrillDownStates(prev => {
      const newMap = new Map(prev);
      newMap.delete(widgetId);
      return newMap;
    });
  }, []);

  const handleAddTab = useCallback(() => {
    if (!selectedDashboard || !newTabName.trim()) return;
    const layout = currentLayout || { widgets: [], tabs: [] };
    const tabs = layout.tabs || [{ id: "default", name: "기본" }];
    const newTab: DashboardTab = { id: `tab-${Date.now()}`, name: newTabName.trim() };
    updateDashboard.mutate({ 
      id: selectedDashboard.id, 
      layout: { ...layout, tabs: [...tabs, newTab] } 
    });
    setIsAddingTab(false);
    setNewTabName("");
  }, [selectedDashboard, newTabName, currentLayout, updateDashboard]);

  const handleDeleteTab = useCallback((tabId: string) => {
    if (!selectedDashboard || tabId === "default") return;
    const layout = currentLayout || { widgets: [], tabs: [] };
    const updatedTabs = (layout.tabs || []).filter(t => t.id !== tabId);
    const updatedWidgets = layout.widgets.map(w => 
      w.tabId === tabId ? { ...w, tabId: "default" } : w
    );
    updateDashboard.mutate({ 
      id: selectedDashboard.id, 
      layout: { widgets: updatedWidgets, tabs: updatedTabs } 
    });
    if (activeTabId === tabId) setActiveTabId("default");
  }, [selectedDashboard, currentLayout, activeTabId, updateDashboard]);

  const getChartIcon = (type: string) => {
    switch (type) {
      case "bar": return <BarChart3 className="h-4 w-4" />;
      case "line": return <LineChart className="h-4 w-4" />;
      case "pie": return <PieChart className="h-4 w-4" />;
      case "area": return <TrendingUp className="h-4 w-4" />;
      case "pivot": return <Layers className="h-4 w-4" />;
      case "table": return <TableIcon className="h-4 w-4" />;
      default: return <BarChart3 className="h-4 w-4" />;
    }
  };

  const renderWidget = (widget: WidgetConfig) => {
    const dataset = datasets.find(d => d.id === widget.datasetId);
    if (!dataset) return <div className="text-muted-foreground text-center p-4">데이터셋을 찾을 수 없습니다</div>;

    const rawData = dataset.data as unknown;
    if (!rawData || !Array.isArray(rawData) || rawData.length === 0) {
      return <div className="text-muted-foreground text-center p-4">데이터가 없습니다</div>;
    }
    
    const columns = dataset.columns || [];
    let data: Record<string, unknown>[];
    
    if (Array.isArray(rawData[0])) {
      data = (rawData as unknown[][]).map(row => {
        const obj: Record<string, unknown> = {};
        columns.forEach((col, idx) => {
          obj[col] = row[idx];
        });
        return obj;
      });
    } else {
      data = rawData as Record<string, unknown>[];
    }

    const drillState = drillDownStates.get(widget.id);
    let filteredData = data;
    if (drillState && drillState.filters.length > 0) {
      filteredData = data.filter(row => {
        return drillState.filters.every(f => String(row[f.column]) === f.value);
      });
    }
    
    const aggregatedData = aggregateData(filteredData, widget.xColumn, widget.yColumn, widget.aggregation);
    
    if (aggregatedData.length === 0) {
      return <div className="text-muted-foreground text-center p-4">집계된 데이터가 없습니다. 컬럼명을 확인해주세요.</div>;
    }

    const handleChartClick = (chartData: { name: string }) => {
      if (widget.drillDownColumn && chartData?.name) {
        handleDrillDown(widget.id, widget.xColumn, chartData.name);
      }
    };

    const renderDrillBreadcrumb = () => {
      if (!drillState) return null;
      return (
        <div className="flex items-center gap-1 text-xs text-muted-foreground mb-2 flex-wrap">
          <Button variant="ghost" size="sm" className="h-5 px-1" onClick={() => handleResetDrillDown(widget.id)}>
            <ArrowLeft className="h-3 w-3 mr-1" /> 전체
          </Button>
          {drillState.breadcrumb.map((crumb, idx) => (
            <span key={idx} className="flex items-center">
              <ChevronRight className="h-3 w-3" />
              <span className="px-1">{crumb}</span>
            </span>
          ))}
          {drillState.filters.length > 0 && (
            <Button variant="ghost" size="sm" className="h-5 px-1 ml-auto" onClick={() => handleDrillUp(widget.id)}>
              한 단계 위로
            </Button>
          )}
        </div>
      );
    };

    switch (widget.type) {
      case "bar":
        return (
          <div className="h-full">
            {renderDrillBreadcrumb()}
            <ResponsiveContainer width="100%" height={drillState ? 170 : 200}>
              <BarChart data={aggregatedData} onClick={(e) => e?.activePayload && handleChartClick(e.activePayload[0]?.payload)}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="value" fill="#8884d8" cursor={widget.drillDownColumn ? "pointer" : "default"} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        );
      case "line":
        return (
          <div className="h-full">
            {renderDrillBreadcrumb()}
            <ResponsiveContainer width="100%" height={drillState ? 170 : 200}>
              <RechartsLineChart data={aggregatedData} onClick={(e) => e?.activePayload && handleChartClick(e.activePayload[0]?.payload)}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Line type="monotone" dataKey="value" stroke="#8884d8" />
              </RechartsLineChart>
            </ResponsiveContainer>
          </div>
        );
      case "pie":
        return (
          <div className="h-full">
            {renderDrillBreadcrumb()}
            <ResponsiveContainer width="100%" height={drillState ? 170 : 200}>
              <RechartsPieChart>
                <Pie 
                  data={aggregatedData} 
                  dataKey="value" 
                  nameKey="name" 
                  cx="50%" cy="50%" 
                  outerRadius={60} 
                  label
                  onClick={(_, idx) => widget.drillDownColumn && handleChartClick(aggregatedData[idx])}
                  cursor={widget.drillDownColumn ? "pointer" : "default"}
                >
                  {aggregatedData.map((_, index) => (
                    <Cell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend />
              </RechartsPieChart>
            </ResponsiveContainer>
          </div>
        );
      case "area":
        return (
          <div className="h-full">
            {renderDrillBreadcrumb()}
            <ResponsiveContainer width="100%" height={drillState ? 170 : 200}>
              <AreaChart data={aggregatedData} onClick={(e) => e?.activePayload && handleChartClick(e.activePayload[0]?.payload)}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Area type="monotone" dataKey="value" stroke="#8884d8" fill="#8884d8" fillOpacity={0.3} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        );
      case "kpi":
        const total = aggregatedData.reduce((sum, item) => sum + (item.value || 0), 0);
        return (
          <div className="flex flex-col items-center justify-center h-[200px]">
            <span className="text-4xl font-bold">{total.toLocaleString()}</span>
            <span className="text-muted-foreground">{widget.yColumn} ({widget.aggregation})</span>
          </div>
        );
      case "pivot":
        return renderPivotTable(filteredData, widget.xColumn, widget.yColumn, widget.aggregation);
      case "table":
        return renderDataTable(filteredData, columns.slice(0, 6));
      default:
        return null;
    }
  };

  const renderPivotTable = (
    data: Record<string, unknown>[], 
    rowColumn: string, 
    valueColumn: string, 
    aggregation: string
  ) => {
    const grouped = new Map<string, number>();
    data.forEach(row => {
      const key = String(row[rowColumn] ?? "기타");
      const val = Number(row[valueColumn]) || 0;
      const existing = grouped.get(key) || 0;
      switch (aggregation) {
        case "sum": grouped.set(key, existing + val); break;
        case "count": grouped.set(key, existing + 1); break;
        case "max": grouped.set(key, Math.max(existing || -Infinity, val)); break;
        case "min": grouped.set(key, Math.min(existing || Infinity, val)); break;
        default: grouped.set(key, existing + val);
      }
    });
    
    const sortedEntries = Array.from(grouped.entries()).sort((a, b) => b[1] - a[1]).slice(0, 15);
    const grandTotal = sortedEntries.reduce((sum, [, v]) => sum + v, 0);

    return (
      <ScrollArea className="h-[200px]">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="font-semibold">{rowColumn}</TableHead>
              <TableHead className="text-right font-semibold">{valueColumn} ({aggregation})</TableHead>
              <TableHead className="text-right font-semibold">비율</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sortedEntries.map(([name, value]) => (
              <TableRow key={name}>
                <TableCell className="py-1">{name}</TableCell>
                <TableCell className="text-right py-1">{value.toLocaleString()}</TableCell>
                <TableCell className="text-right py-1">{grandTotal > 0 ? ((value / grandTotal) * 100).toFixed(1) : 0}%</TableCell>
              </TableRow>
            ))}
            <TableRow className="bg-muted/50 font-semibold">
              <TableCell className="py-1">합계</TableCell>
              <TableCell className="text-right py-1">{grandTotal.toLocaleString()}</TableCell>
              <TableCell className="text-right py-1">100%</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </ScrollArea>
    );
  };

  const renderDataTable = (data: Record<string, unknown>[], columns: string[]) => {
    const displayData = data.slice(0, 50);
    return (
      <ScrollArea className="h-[200px]">
        <Table>
          <TableHeader>
            <TableRow>
              {columns.map(col => (
                <TableHead key={col} className="font-semibold text-xs">{col}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {displayData.map((row, idx) => (
              <TableRow key={idx}>
                {columns.map(col => (
                  <TableCell key={col} className="py-1 text-xs truncate max-w-[100px]">
                    {String(row[col] ?? "")}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {data.length > 50 && (
          <div className="text-center text-xs text-muted-foreground py-2">
            {data.length}개 중 50개 표시
          </div>
        )}
      </ScrollArea>
    );
  };

  return (
    <div className="h-full flex flex-col">
      <div className="border-b p-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <LayoutDashboard className="h-5 w-5" />
          <h1 className="text-xl font-semibold">대시보드</h1>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/">
            <Button variant="outline" size="sm" data-testid="link-back-chat">채팅으로 돌아가기</Button>
          </Link>
          <Dialog open={isCreating} onOpenChange={setIsCreating}>
            <DialogTrigger asChild>
              <Button size="sm" data-testid="button-create-dashboard">
                <Plus className="h-4 w-4 mr-1" /> 새 대시보드
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>새 대시보드 생성</DialogTitle>
              </DialogHeader>
              <div className="space-y-4">
                <div>
                  <Label>대시보드 이름</Label>
                  <Input
                    value={newDashboardName}
                    onChange={(e) => setNewDashboardName(e.target.value)}
                    placeholder="월간 매출 현황"
                    data-testid="input-dashboard-name"
                  />
                </div>
              </div>
              <DialogFooter>
                <Button onClick={() => createDashboard.mutate(newDashboardName)} disabled={!newDashboardName} data-testid="button-confirm-create">
                  생성
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="flex-1 flex overflow-hidden">
        <div className="w-64 border-r bg-muted/30">
          <ScrollArea className="h-full">
            <div className="p-4 space-y-2">
              <p className="text-sm text-muted-foreground mb-3">대시보드 목록</p>
              {dashboardsLoading ? (
                <p className="text-sm text-muted-foreground">로딩 중...</p>
              ) : dashboards.length === 0 ? (
                <p className="text-sm text-muted-foreground">대시보드가 없습니다</p>
              ) : (
                dashboards.map((dashboard) => (
                  <Card
                    key={dashboard.id}
                    className={`cursor-pointer hover-elevate ${selectedDashboard?.id === dashboard.id ? "ring-2 ring-primary" : ""}`}
                    onClick={() => setSelectedDashboard(dashboard)}
                    data-testid={`card-dashboard-${dashboard.id}`}
                  >
                    <CardContent className="p-3">
                      <div className="flex items-center justify-between">
                        <span className="font-medium truncate">{dashboard.name}</span>
                        <Badge variant="secondary" className="ml-2">
                          {((dashboard.layout as DashboardLayout)?.widgets || []).length}
                        </Badge>
                      </div>
                    </CardContent>
                  </Card>
                ))
              )}
            </div>
          </ScrollArea>
        </div>

        <div className="flex-1 overflow-auto p-4">
          {selectedDashboard ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold">{selectedDashboard.name}</h2>
                  <p className="text-sm text-muted-foreground">
                    위젯 {((selectedDashboard.layout as DashboardLayout)?.widgets || []).length}개
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Dialog open={isAddingWidget} onOpenChange={setIsAddingWidget}>
                    <DialogTrigger asChild>
                      <Button size="sm" data-testid="button-add-widget">
                        <Plus className="h-4 w-4 mr-1" /> 위젯 추가
                      </Button>
                    </DialogTrigger>
                    <DialogContent className="max-w-md">
                      <DialogHeader>
                        <DialogTitle>위젯 추가</DialogTitle>
                      </DialogHeader>
                      <div className="space-y-4">
                        <div>
                          <Label>위젯 제목</Label>
                          <Input
                            value={newWidget.title || ""}
                            onChange={(e) => setNewWidget({ ...newWidget, title: e.target.value })}
                            placeholder="월별 매출 추이"
                            data-testid="input-widget-title"
                          />
                        </div>
                        <div>
                          <Label>차트 유형</Label>
                          <Select value={newWidget.type} onValueChange={(v) => setNewWidget({ ...newWidget, type: v as WidgetConfig["type"] })}>
                            <SelectTrigger data-testid="select-chart-type">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="bar">막대 차트</SelectItem>
                              <SelectItem value="line">선 차트</SelectItem>
                              <SelectItem value="pie">파이 차트</SelectItem>
                              <SelectItem value="area">영역 차트</SelectItem>
                              <SelectItem value="kpi">KPI 지표</SelectItem>
                              <SelectItem value="pivot">피벗 테이블</SelectItem>
                              <SelectItem value="table">데이터 테이블</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div>
                          <Label>데이터셋</Label>
                          <Select value={newWidget.datasetId || ""} onValueChange={(v) => setNewWidget({ ...newWidget, datasetId: v, xColumn: "", yColumn: "" })}>
                            <SelectTrigger data-testid="select-dataset">
                              <SelectValue placeholder="데이터셋 선택" />
                            </SelectTrigger>
                            <SelectContent>
                              {datasets && datasets.length > 0 ? (
                                datasets.map((d) => (
                                  <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                                ))
                              ) : (
                                <SelectItem value="__no_datasets__" disabled>데이터셋이 없습니다</SelectItem>
                              )}
                            </SelectContent>
                          </Select>
                        </div>
                        {newWidget.datasetId && (
                          <>
                            <div>
                              <Label>X축 컬럼 (그룹)</Label>
                              <Select value={newWidget.xColumn} onValueChange={(v) => setNewWidget({ ...newWidget, xColumn: v })}>
                                <SelectTrigger data-testid="select-x-column">
                                  <SelectValue placeholder="컬럼 선택" />
                                </SelectTrigger>
                                <SelectContent>
                                  {selectedDatasetColumns.map((col) => (
                                    <SelectItem key={col} value={col}>{col}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                            <div>
                              <Label>Y축 컬럼 (값)</Label>
                              <Select value={newWidget.yColumn} onValueChange={(v) => setNewWidget({ ...newWidget, yColumn: v })}>
                                <SelectTrigger data-testid="select-y-column">
                                  <SelectValue placeholder="컬럼 선택" />
                                </SelectTrigger>
                                <SelectContent>
                                  {selectedDatasetColumns.map((col) => (
                                    <SelectItem key={col} value={col}>{col}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                            <div>
                              <Label>집계 방식</Label>
                              <Select value={newWidget.aggregation} onValueChange={(v) => setNewWidget({ ...newWidget, aggregation: v as WidgetConfig["aggregation"] })}>
                                <SelectTrigger data-testid="select-aggregation">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="sum">합계</SelectItem>
                                  <SelectItem value="avg">평균</SelectItem>
                                  <SelectItem value="count">개수</SelectItem>
                                  <SelectItem value="max">최대값</SelectItem>
                                  <SelectItem value="min">최소값</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                            <div>
                              <Label>드릴다운 컬럼 (선택)</Label>
                              <Select value={newWidget.drillDownColumn || "none"} onValueChange={(v) => setNewWidget({ ...newWidget, drillDownColumn: v === "none" ? undefined : v })}>
                                <SelectTrigger data-testid="select-drilldown-column">
                                  <SelectValue placeholder="클릭 시 상세보기 컬럼" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="none">없음</SelectItem>
                                  {selectedDatasetColumns.map((col) => (
                                    <SelectItem key={col} value={col}>{col}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                            {dashboardTabs.length > 1 && (
                              <div>
                                <Label>탭 선택</Label>
                                <Select value={newWidget.tabId || "default"} onValueChange={(v) => setNewWidget({ ...newWidget, tabId: v })}>
                                  <SelectTrigger data-testid="select-widget-tab">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {dashboardTabs.map((tab) => (
                                      <SelectItem key={tab.id} value={tab.id}>{tab.name}</SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                      <DialogFooter>
                        <Button onClick={handleAddWidget} data-testid="button-confirm-widget">추가</Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                  <Button variant="destructive" size="sm" onClick={() => deleteDashboard.mutate(selectedDashboard.id)} data-testid="button-delete-dashboard">
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              {/* 위젯 수정 다이얼로그 */}
              <Dialog open={isEditingWidget} onOpenChange={(open) => {
                setIsEditingWidget(open);
                if (!open) {
                  setEditingWidgetId(null);
                  setNewWidget({ type: "bar", aggregation: "sum" });
                }
              }}>
                <DialogContent className="max-w-md">
                  <DialogHeader>
                    <DialogTitle>위젯 수정</DialogTitle>
                  </DialogHeader>
                  <div className="space-y-4">
                    <div>
                      <Label>위젯 제목</Label>
                      <Input
                        value={newWidget.title || ""}
                        onChange={(e) => setNewWidget({ ...newWidget, title: e.target.value })}
                        placeholder="월별 매출 추이"
                        data-testid="input-edit-widget-title"
                      />
                    </div>
                    <div>
                      <Label>차트 유형</Label>
                      <Select value={newWidget.type} onValueChange={(v) => setNewWidget({ ...newWidget, type: v as WidgetConfig["type"] })}>
                        <SelectTrigger data-testid="select-edit-chart-type">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="bar">막대 차트</SelectItem>
                          <SelectItem value="line">선 차트</SelectItem>
                          <SelectItem value="pie">원형 차트</SelectItem>
                          <SelectItem value="area">영역 차트</SelectItem>
                          <SelectItem value="kpi">KPI 카드</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label>데이터셋</Label>
                      <Select value={newWidget.datasetId || ""} onValueChange={(v) => setNewWidget({ ...newWidget, datasetId: v, xColumn: "", yColumn: "" })}>
                        <SelectTrigger data-testid="select-edit-dataset">
                          <SelectValue placeholder="데이터셋 선택" />
                        </SelectTrigger>
                        <SelectContent>
                          {datasets && datasets.length > 0 ? (
                            datasets.map((ds) => (
                              <SelectItem key={ds.id} value={ds.id}>{ds.name}</SelectItem>
                            ))
                          ) : (
                            <SelectItem value="__no_datasets__" disabled>데이터셋이 없습니다</SelectItem>
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                    {newWidget.datasetId && (
                      <>
                        <div>
                          <Label>X축 컬럼 (그룹)</Label>
                          <Select value={newWidget.xColumn} onValueChange={(v) => setNewWidget({ ...newWidget, xColumn: v })}>
                            <SelectTrigger data-testid="select-edit-x-column">
                              <SelectValue placeholder="컬럼 선택" />
                            </SelectTrigger>
                            <SelectContent>
                              {selectedDatasetColumns.map((col) => (
                                <SelectItem key={col} value={col}>{col}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div>
                          <Label>Y축 컬럼 (값)</Label>
                          <Select value={newWidget.yColumn} onValueChange={(v) => setNewWidget({ ...newWidget, yColumn: v })}>
                            <SelectTrigger data-testid="select-edit-y-column">
                              <SelectValue placeholder="컬럼 선택" />
                            </SelectTrigger>
                            <SelectContent>
                              {selectedDatasetColumns.map((col) => (
                                <SelectItem key={col} value={col}>{col}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div>
                          <Label>집계 방식</Label>
                          <Select value={newWidget.aggregation} onValueChange={(v) => setNewWidget({ ...newWidget, aggregation: v as WidgetConfig["aggregation"] })}>
                            <SelectTrigger data-testid="select-edit-aggregation">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="sum">합계</SelectItem>
                              <SelectItem value="avg">평균</SelectItem>
                              <SelectItem value="count">개수</SelectItem>
                              <SelectItem value="max">최대값</SelectItem>
                              <SelectItem value="min">최소값</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </>
                    )}
                  </div>
                  <DialogFooter>
                    <Button variant="outline" onClick={() => setIsEditingWidget(false)}>취소</Button>
                    <Button onClick={handleSaveEditedWidget} data-testid="button-save-widget">저장</Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>

              {/* 탭 네비게이션 */}
              <div className="border rounded-lg p-1 bg-muted/30">
                <div className="flex items-center gap-1 flex-wrap">
                  {dashboardTabs.map((tab) => (
                    <Button
                      key={tab.id}
                      variant={activeTabId === tab.id ? "default" : "ghost"}
                      size="sm"
                      onClick={() => setActiveTabId(tab.id)}
                      className="gap-1"
                      data-testid={`button-tab-${tab.id}`}
                    >
                      {tab.name}
                      {tab.id !== "default" && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-4 w-4 ml-1 hover:bg-destructive/20"
                          onClick={(e) => { e.stopPropagation(); handleDeleteTab(tab.id); }}
                          data-testid={`button-delete-tab-${tab.id}`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      )}
                    </Button>
                  ))}
                  <Dialog open={isAddingTab} onOpenChange={setIsAddingTab}>
                    <DialogTrigger asChild>
                      <Button variant="outline" size="sm" className="gap-1" data-testid="button-add-tab">
                        <Plus className="h-3 w-3" /> 탭 추가
                      </Button>
                    </DialogTrigger>
                    <DialogContent className="max-w-sm">
                      <DialogHeader>
                        <DialogTitle>새 탭 추가</DialogTitle>
                      </DialogHeader>
                      <div>
                        <Label>탭 이름</Label>
                        <Input
                          value={newTabName}
                          onChange={(e) => setNewTabName(e.target.value)}
                          placeholder="월간 분석"
                          data-testid="input-tab-name"
                        />
                      </div>
                      <DialogFooter>
                        <Button onClick={handleAddTab} disabled={!newTabName.trim()} data-testid="button-confirm-tab">
                          추가
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                </div>
              </div>

              {((selectedDashboard.layout as DashboardLayout)?.widgets || []).filter(w => (w.tabId || "default") === activeTabId).length > 0 && (
                <div className="relative">
                  <div className="flex items-center gap-2 mb-2 text-sm text-muted-foreground">
                    <Move className="h-4 w-4" />
                    <span>위젯을 드래그하여 이동하거나 크기를 조절하세요</span>
                  </div>
                  {/* @ts-ignore - react-grid-layout types compatibility */}
                  <GridLayout
                    className="layout"
                    layout={((selectedDashboard.layout as DashboardLayout)?.widgets || []).filter(w => (w.tabId || "default") === activeTabId).map(w => ({
                      i: w.id,
                      x: w.x || 0,
                      y: w.y || 0,
                      w: w.w || 6,
                      h: w.h || 4,
                      minW: 3,
                      minH: 3,
                    }))}
                    cols={12}
                    rowHeight={60}
                    width={800}
                    onLayoutChange={handleLayoutChange as (layout: unknown) => void}
                    draggableHandle=".drag-handle"
                    isResizable={true}
                    isDraggable={true}
                  >
                    {((selectedDashboard.layout as DashboardLayout)?.widgets || []).filter(w => (w.tabId || "default") === activeTabId).map((widget) => (
                      <div key={widget.id} data-testid={`widget-${widget.id}`}>
                        <Card className="h-full overflow-hidden">
                          <CardHeader className="pb-2">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2 flex-1">
                                <GripVertical className="h-4 w-4 text-muted-foreground cursor-grab drag-handle" />
                                <CardTitle className="text-sm font-medium flex items-center gap-2">
                                  {getChartIcon(widget.type)}
                                  {widget.title}
                                </CardTitle>
                              </div>
                              <div className="flex items-center gap-1">
                                <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => handleEditWidget(widget)} data-testid={`button-edit-widget-${widget.id}`}>
                                  <Pencil className="h-3 w-3" />
                                </Button>
                                <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => handleRemoveWidget(widget.id)} data-testid={`button-remove-widget-${widget.id}`}>
                                  <Trash2 className="h-3 w-3" />
                                </Button>
                              </div>
                            </div>
                            <CardDescription className="text-xs">
                              {widget.xColumn} / {widget.yColumn} ({widget.aggregation})
                            </CardDescription>
                          </CardHeader>
                          <CardContent className="overflow-hidden">
                            {renderWidget(widget)}
                          </CardContent>
                        </Card>
                      </div>
                    ))}
                  </GridLayout>
                </div>
              )}

              {((selectedDashboard.layout as DashboardLayout)?.widgets || []).filter(w => (w.tabId || "default") === activeTabId).length === 0 && (
                <div className="text-center py-12 text-muted-foreground">
                  <LayoutDashboard className="h-12 w-12 mx-auto mb-4 opacity-50" />
                  <p>이 탭에 위젯이 없습니다. 위젯을 추가해주세요.</p>
                </div>
              )}
            </div>
          ) : (
            <div className="h-full flex items-center justify-center text-muted-foreground">
              <div className="text-center">
                <LayoutDashboard className="h-16 w-16 mx-auto mb-4 opacity-30" />
                <p className="text-lg font-medium">대시보드를 선택하세요</p>
                <p className="text-sm">왼쪽에서 대시보드를 선택하거나 새로 만드세요</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function aggregateData(
  data: Record<string, unknown>[],
  xColumn: string,
  yColumn: string,
  aggregation: "sum" | "avg" | "count" | "max" | "min"
): { name: string; value: number }[] {
  if (!data || data.length === 0) return [];
  
  const grouped = new Map<string, number[]>();
  
  // 컬럼명 찾기 (대소문자 무시, 공백 무시)
  const normalizeKey = (key: string) => key.toLowerCase().replace(/\s+/g, '');
  const findColumn = (row: Record<string, unknown>, columnName: string) => {
    // 정확히 일치하는 키 먼저 시도
    if (columnName in row) return row[columnName];
    // 대소문자/공백 무시하고 찾기
    const normalizedTarget = normalizeKey(columnName);
    for (const key of Object.keys(row)) {
      if (normalizeKey(key) === normalizedTarget) return row[key];
    }
    return undefined;
  };


  for (const row of data) {
    const xVal = findColumn(row, xColumn);
    const yVal = findColumn(row, yColumn);
    
    const key = xVal !== undefined && xVal !== null && xVal !== '' 
      ? String(xVal) 
      : "기타";
    const val = Number(yVal) || 0;
    
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(val);
  }
  

  const result: { name: string; value: number }[] = [];
  for (const [name, values] of grouped) {
    let value: number;
    switch (aggregation) {
      case "sum":
        value = values.reduce((a, b) => a + b, 0);
        break;
      case "avg":
        value = values.reduce((a, b) => a + b, 0) / values.length;
        break;
      case "count":
        value = values.length;
        break;
      case "max":
        value = Math.max(...values);
        break;
      case "min":
        value = Math.min(...values);
        break;
    }
    result.push({ name, value: Math.round(value * 100) / 100 });
  }

  // 값이 큰 순서로 정렬
  result.sort((a, b) => b.value - a.value);

  return result.slice(0, 20);
}
