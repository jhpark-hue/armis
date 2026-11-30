import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { Plus, Trash2, Edit2, ChevronDown, ChevronUp, BookOpen, Tag } from "lucide-react";
import type { MetricDefinition, AnalysisDataset } from "@shared/schema";

interface MetricRegistryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dataset: AnalysisDataset;
}

const EMPTY_FORM = {
  name: "",
  displayName: "",
  description: "",
  sqlExpression: "",
  filters: "",
  keywords: "",
  dimensions: "",
  aggregationType: "sum",
  isActive: true,
};

export function MetricRegistryDialog({ open, onOpenChange, dataset }: MetricRegistryDialogProps) {
  const { toast } = useToast();
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { data: metrics = [], isLoading, isError } = useQuery<MetricDefinition[]>({
    queryKey: ["/api/datasets", dataset.id, "metrics"],
    queryFn: () => apiRequest(`/api/datasets/${dataset.id}/metrics`).then(r => r.json()),
    enabled: open,
  });

  const createMutation = useMutation({
    mutationFn: (data: any) => apiRequest(`/api/datasets/${dataset.id}/metrics`, { method: "POST", body: JSON.stringify(data) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/datasets", dataset.id, "metrics"] });
      setShowForm(false);
      setForm(EMPTY_FORM);
      toast({ title: "메트릭 추가 완료" });
    },
    onError: (e: any) => toast({ title: "추가 실패", description: e.message, variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) =>
      apiRequest(`/api/datasets/${dataset.id}/metrics/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/datasets", dataset.id, "metrics"] });
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
      toast({ title: "메트릭 수정 완료" });
    },
    onError: (e: any) => toast({ title: "수정 실패", description: e.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/datasets/${dataset.id}/metrics/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/datasets", dataset.id, "metrics"] });
      toast({ title: "메트릭 삭제 완료" });
    },
    onError: (e: any) => toast({ title: "삭제 실패", description: e.message, variant: "destructive" }),
  });

  const toggleActiveMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiRequest(`/api/datasets/${dataset.id}/metrics/${id}`, { method: "PATCH", body: JSON.stringify({ isActive }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/datasets", dataset.id, "metrics"] }),
  });

  function handleEdit(metric: MetricDefinition) {
    setEditingId(metric.id);
    setForm({
      name: metric.name,
      displayName: metric.displayName,
      description: metric.description,
      sqlExpression: metric.sqlExpression,
      filters: metric.filters ?? "",
      keywords: (metric.keywords ?? []).join(", "),
      dimensions: (metric.dimensions ?? []).join(", "),
      aggregationType: metric.aggregationType,
      isActive: metric.isActive,
    });
    setShowForm(true);
  }

  function handleSubmit() {
    if (!form.name || !form.displayName || !form.sqlExpression) {
      toast({ title: "필수 항목을 입력하세요", description: "식별자, 표시명, SQL 집계식은 필수입니다", variant: "destructive" });
      return;
    }
    const payload = {
      ...form,
      keywords: form.keywords ? form.keywords.split(",").map(k => k.trim()).filter(Boolean) : [],
      dimensions: form.dimensions ? form.dimensions.split(",").map(d => d.trim()).filter(Boolean) : [],
      filters: form.filters || null,
    };
    if (editingId) {
      updateMutation.mutate({ id: editingId, data: payload });
    } else {
      createMutation.mutate(payload);
    }
  }

  function handleCancel() {
    setShowForm(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
  }

  const isPending = createMutation.isPending || updateMutation.isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <BookOpen className="w-5 h-5" />
            Semantic Metric Registry — {dataset.name}
          </DialogTitle>
        </DialogHeader>

        <p className="text-sm text-muted-foreground -mt-1">
          사전 정의된 KPI 메트릭을 등록하면, 채팅에서 해당 메트릭을 묻는 질문에
          LLM 자유 SQL 대신 검증된 SQL 템플릿이 사용됩니다.
        </p>

        <div className="flex justify-end">
          <Button size="sm" onClick={() => { setShowForm(true); setEditingId(null); setForm(EMPTY_FORM); }} data-testid="button-add-metric">
            <Plus className="w-4 h-4 mr-1" /> 메트릭 추가
          </Button>
        </div>

        {showForm && (
          <div className="border rounded-md p-4 space-y-3 bg-muted/30">
            <h4 className="font-medium text-sm">{editingId ? "메트릭 수정" : "새 메트릭 정의"}</h4>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">식별자 * <span className="text-muted-foreground">(영문, 예: net_revenue)</span></Label>
                <Input
                  data-testid="input-metric-name"
                  placeholder="net_revenue"
                  value={form.name}
                  onChange={e => setForm(f => ({ ...f, name: e.target.value.replace(/\s/g, '_') }))}
                  disabled={!!editingId}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">표시명 * <span className="text-muted-foreground">(한글 가능)</span></Label>
                <Input
                  data-testid="input-metric-display-name"
                  placeholder="순매출액"
                  value={form.displayName}
                  onChange={e => setForm(f => ({ ...f, displayName: e.target.value }))}
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs">비즈니스 정의 *</Label>
              <Textarea
                data-testid="input-metric-description"
                placeholder='예: 반품·취소 주문을 제외한 실제 판매 금액 합계'
                value={form.description}
                onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                className="min-h-[60px]"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs">SQL 집계식 * <span className="text-muted-foreground">(DuckDB SQL, 컬럼명은 따옴표 사용)</span></Label>
              <Input
                data-testid="input-metric-sql"
                placeholder='SUM("판매금액") 또는 COUNT(DISTINCT "고객번호")'
                value={form.sqlExpression}
                onChange={e => setForm(f => ({ ...f, sqlExpression: e.target.value }))}
                className="font-mono text-sm"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs">기본 WHERE 조건 <span className="text-muted-foreground">(선택)</span></Label>
              <Input
                data-testid="input-metric-filters"
                placeholder={`"상태" != '취소' AND "결제완료" = 'Y'`}
                value={form.filters}
                onChange={e => setForm(f => ({ ...f, filters: e.target.value }))}
                className="font-mono text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">매칭 키워드 <span className="text-muted-foreground">(쉼표 구분)</span></Label>
                <Input
                  data-testid="input-metric-keywords"
                  placeholder="매출, 판매액, 매출액, revenue"
                  value={form.keywords}
                  onChange={e => setForm(f => ({ ...f, keywords: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">허용 GROUP BY 차원 <span className="text-muted-foreground">(쉼표 구분)</span></Label>
                <Input
                  data-testid="input-metric-dimensions"
                  placeholder="날짜, 지역, 고객등급"
                  value={form.dimensions}
                  onChange={e => setForm(f => ({ ...f, dimensions: e.target.value }))}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 items-center">
              <div className="space-y-1">
                <Label className="text-xs">집계 유형</Label>
                <Select value={form.aggregationType} onValueChange={v => setForm(f => ({ ...f, aggregationType: v }))}>
                  <SelectTrigger data-testid="select-metric-agg-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="sum">SUM (합계)</SelectItem>
                    <SelectItem value="count">COUNT (개수)</SelectItem>
                    <SelectItem value="avg">AVG (평균)</SelectItem>
                    <SelectItem value="custom">Custom (직접 지정)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center gap-2 pt-5">
                <Switch
                  data-testid="switch-metric-active"
                  checked={form.isActive}
                  onCheckedChange={v => setForm(f => ({ ...f, isActive: v }))}
                />
                <Label className="text-xs">활성화</Label>
              </div>
            </div>

            <div className="flex gap-2 justify-end pt-2">
              <Button variant="outline" size="sm" onClick={handleCancel} data-testid="button-metric-cancel">취소</Button>
              <Button size="sm" onClick={handleSubmit} disabled={isPending} data-testid="button-metric-save">
                {isPending ? "저장 중..." : editingId ? "수정" : "추가"}
              </Button>
            </div>
          </div>
        )}

        {isLoading ? (
          <div className="text-center py-8 text-muted-foreground text-sm">로딩 중...</div>
        ) : isError ? (
          <div className="text-center py-10 text-destructive text-sm border rounded-md border-destructive/30 bg-destructive/5">
            <p className="font-medium">메트릭을 불러오지 못했습니다.</p>
            <p className="text-xs mt-1 text-muted-foreground">관리자 로그인 상태를 확인하세요.</p>
          </div>
        ) : metrics.length === 0 ? (
          <div className="text-center py-10 text-muted-foreground text-sm border rounded-md">
            <BookOpen className="w-8 h-8 mx-auto mb-2 opacity-40" />
            <p>등록된 메트릭이 없습니다.</p>
            <p className="text-xs mt-1">위 버튼을 눌러 첫 번째 KPI 메트릭을 정의하세요.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {metrics.map(metric => (
              <div key={metric.id} className="border rounded-md overflow-hidden" data-testid={`metric-item-${metric.id}`}>
                <div
                  className="flex items-center gap-3 px-4 py-3 cursor-pointer hover-elevate"
                  onClick={() => setExpandedId(expandedId === metric.id ? null : metric.id)}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-sm">{metric.displayName}</span>
                      <Badge variant="outline" className="text-xs font-mono">{metric.name}</Badge>
                      {!metric.isActive && <Badge variant="secondary" className="text-xs">비활성</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground truncate mt-0.5">{metric.description}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Switch
                      checked={metric.isActive}
                      onCheckedChange={v => toggleActiveMutation.mutate({ id: metric.id, isActive: v })}
                      onClick={e => e.stopPropagation()}
                      data-testid={`switch-metric-active-${metric.id}`}
                    />
                    <Button variant="ghost" size="icon" onClick={e => { e.stopPropagation(); handleEdit(metric); }} data-testid={`button-edit-metric-${metric.id}`}>
                      <Edit2 className="w-3.5 h-3.5" />
                    </Button>
                    <Button variant="ghost" size="icon" onClick={e => { e.stopPropagation(); deleteMutation.mutate(metric.id); }} data-testid={`button-delete-metric-${metric.id}`}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                    {expandedId === metric.id ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
                  </div>
                </div>
                {expandedId === metric.id && (
                  <div className="px-4 pb-3 space-y-2 border-t bg-muted/20">
                    <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <span className="text-muted-foreground">SQL:</span>
                        <code className="ml-1 font-mono bg-muted px-1 py-0.5 rounded text-xs">{metric.sqlExpression}</code>
                      </div>
                      {metric.filters && (
                        <div>
                          <span className="text-muted-foreground">WHERE:</span>
                          <code className="ml-1 font-mono bg-muted px-1 py-0.5 rounded text-xs">{metric.filters}</code>
                        </div>
                      )}
                    </div>
                    {metric.keywords && metric.keywords.length > 0 && (
                      <div className="flex items-center gap-1 flex-wrap">
                        <Tag className="w-3 h-3 text-muted-foreground" />
                        {metric.keywords.map(kw => (
                          <Badge key={kw} variant="secondary" className="text-xs">{kw}</Badge>
                        ))}
                      </div>
                    )}
                    {metric.dimensions && metric.dimensions.length > 0 && (
                      <div className="text-xs text-muted-foreground">
                        GROUP BY 허용: {metric.dimensions.join(", ")}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
