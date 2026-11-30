import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { Save, ChevronDown, ChevronUp, Layers } from "lucide-react";
import type { ColumnBusinessMetadata, AnalysisDataset } from "@shared/schema";

interface ColumnMetadataDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dataset: AnalysisDataset;
}

interface ColumnForm {
  columnName: string;
  businessDescription: string;
  aggregationHint: string;
  aliases: string;
  allowedValues: string;
  isMeasure: boolean;
  isDimension: boolean;
  isPrimaryKey: boolean;
}

const emptyForm = (colName: string): ColumnForm => ({
  columnName: colName,
  businessDescription: "",
  aggregationHint: "none",
  aliases: "",
  allowedValues: "",
  isMeasure: false,
  isDimension: false,
  isPrimaryKey: false,
});

export function ColumnMetadataDialog({ open, onOpenChange, dataset }: ColumnMetadataDialogProps) {
  const { toast } = useToast();
  const [expandedCol, setExpandedCol] = useState<string | null>(null);
  const [forms, setForms] = useState<Record<string, ColumnForm>>({});
  const [dirtyColumns, setDirtyColumns] = useState<Set<string>>(new Set());

  const { data: existingMeta = [], isLoading, isError } = useQuery<ColumnBusinessMetadata[]>({
    queryKey: ["/api/datasets", dataset.id, "column-metadata"],
    queryFn: () => apiRequest(`/api/datasets/${dataset.id}/column-metadata`).then(r => r.json()),
    enabled: open,
  });

  // 기존 메타데이터로 폼 초기화
  useEffect(() => {
    if (!open) return;
    const initialForms: Record<string, ColumnForm> = {};
    for (const col of (Array.isArray(dataset.columns) ? dataset.columns : [])) {
      const existing = existingMeta.find(m => m.columnName === col);
      if (existing) {
        initialForms[col] = {
          columnName: col,
          businessDescription: existing.businessDescription ?? "",
          aggregationHint: existing.aggregationHint ?? "none",
          aliases: (existing.aliases ?? []).join(", "),
          allowedValues: (existing.allowedValues ?? []).join(", "),
          isMeasure: existing.isMeasure ?? false,
          isDimension: existing.isDimension ?? false,
          isPrimaryKey: existing.isPrimaryKey ?? false,
        };
      } else {
        initialForms[col] = emptyForm(col);
      }
    }
    setForms(initialForms);
    setDirtyColumns(new Set());
  }, [open, existingMeta, dataset.columns]);

  const saveMutation = useMutation({
    mutationFn: async (items: any[]) =>
      apiRequest(`/api/datasets/${dataset.id}/column-metadata/batch`, {
        method: "PUT",
        body: JSON.stringify({ items }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/datasets", dataset.id, "column-metadata"] });
      setDirtyColumns(new Set());
      toast({ title: "컬럼 비즈니스 메타데이터 저장 완료" });
    },
    onError: (e: any) => toast({ title: "저장 실패", description: e.message, variant: "destructive" }),
  });

  function updateForm(col: string, field: keyof ColumnForm, value: any) {
    setForms(prev => ({ ...prev, [col]: { ...prev[col], [field]: value } }));
    setDirtyColumns(prev => new Set(prev).add(col));
  }

  function handleSaveAll() {
    const dirty = [...dirtyColumns].map(col => {
      const f = forms[col];
      return {
        columnName: col,
        businessDescription: f.businessDescription || null,
        aggregationHint: f.aggregationHint || null,
        aliases: f.aliases ? f.aliases.split(",").map(a => a.trim()).filter(Boolean) : [],
        allowedValues: f.allowedValues ? f.allowedValues.split(",").map(a => a.trim()).filter(Boolean) : [],
        isMeasure: f.isMeasure,
        isDimension: f.isDimension,
        isPrimaryKey: f.isPrimaryKey,
      };
    }).filter(item => item.businessDescription || item.aliases.length > 0 || item.isMeasure || item.isDimension || item.allowedValues.length > 0);

    if (dirty.length === 0) {
      toast({ title: "변경된 내용이 없습니다" });
      return;
    }
    saveMutation.mutate(dirty);
  }

  function handleSaveColumn(col: string) {
    const f = forms[col];
    const payload = [{
      columnName: col,
      businessDescription: f.businessDescription || null,
      aggregationHint: f.aggregationHint || null,
      aliases: f.aliases ? f.aliases.split(",").map(a => a.trim()).filter(Boolean) : [],
      allowedValues: f.allowedValues ? f.allowedValues.split(",").map(a => a.trim()).filter(Boolean) : [],
      isMeasure: f.isMeasure,
      isDimension: f.isDimension,
      isPrimaryKey: f.isPrimaryKey,
    }];
    saveMutation.mutate(payload);
  }

  const columns = Array.isArray(dataset.columns) ? dataset.columns : [];
  const hasChanges = dirtyColumns.size > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Layers className="w-5 h-5" />
            컬럼 비즈니스 메타데이터 — {dataset.name}
          </DialogTitle>
        </DialogHeader>

        <p className="text-sm text-muted-foreground -mt-1">
          각 컬럼의 비즈니스 의미, 집계 방식, 별칭을 정의하면 채팅 SQL 생성 정확도가 향상됩니다.
        </p>

        <div className="flex justify-end">
          <Button
            size="sm"
            onClick={handleSaveAll}
            disabled={!hasChanges || saveMutation.isPending}
            data-testid="button-save-all-column-meta"
          >
            <Save className="w-4 h-4 mr-1" />
            {saveMutation.isPending ? "저장 중..." : `변경사항 저장 (${dirtyColumns.size}개)`}
          </Button>
        </div>

        {isLoading ? (
          <div className="text-center py-8 text-muted-foreground text-sm">로딩 중...</div>
        ) : isError ? (
          <div className="text-center py-10 text-destructive text-sm border rounded-md border-destructive/30 bg-destructive/5">
            <p className="font-medium">메타데이터를 불러오지 못했습니다.</p>
            <p className="text-xs mt-1 text-muted-foreground">관리자 로그인 상태를 확인하세요.</p>
          </div>
        ) : columns.length === 0 ? (
          <div className="text-center py-10 text-muted-foreground text-sm border rounded-md">
            <Layers className="w-8 h-8 mx-auto mb-2 opacity-40" />
            <p>컬럼 정보가 없습니다.</p>
          </div>
        ) : (
          <div className="space-y-1">
            {columns.map(col => {
              const form = forms[col] ?? emptyForm(col);
              const isDirty = dirtyColumns.has(col);
              const hasMeta = existingMeta.some(m => m.columnName === col);
              const isExpanded = expandedCol === col;

              return (
                <div key={col} className="border rounded-md overflow-hidden" data-testid={`col-meta-row-${col}`}>
                  <div
                    className="flex items-center gap-3 px-4 py-2.5 cursor-pointer hover-elevate"
                    onClick={() => setExpandedCol(isExpanded ? null : col)}
                  >
                    <div className="flex-1 min-w-0 flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-sm font-medium truncate">{col}</span>
                      {hasMeta && <Badge variant="outline" className="text-xs">정의됨</Badge>}
                      {isDirty && <Badge variant="secondary" className="text-xs">수정됨</Badge>}
                      {form.isMeasure && <Badge className="text-xs bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-300">측정값</Badge>}
                      {form.isDimension && <Badge className="text-xs bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300">차원</Badge>}
                      {form.businessDescription && (
                        <span className="text-xs text-muted-foreground truncate max-w-[200px]">{form.businessDescription}</span>
                      )}
                    </div>
                    {isExpanded ? <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0" /> : <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />}
                  </div>

                  {isExpanded && (
                    <div className="px-4 pb-4 pt-2 border-t bg-muted/20 space-y-3">
                      <div className="space-y-1">
                        <Label className="text-xs">비즈니스 설명</Label>
                        <Textarea
                          data-testid={`input-col-desc-${col}`}
                          placeholder="이 컬럼이 의미하는 바를 설명하세요. 예: 부가세 포함 최종 결제 금액"
                          value={form.businessDescription}
                          onChange={e => updateForm(col, "businessDescription", e.target.value)}
                          className="min-h-[60px] text-sm"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <Label className="text-xs">집계 방식 힌트</Label>
                          <Select value={form.aggregationHint} onValueChange={v => updateForm(col, "aggregationHint", v)}>
                            <SelectTrigger data-testid={`select-col-agg-${col}`} className="text-sm">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">집계 없음 (GROUP BY·WHERE용)</SelectItem>
                              <SelectItem value="sum">SUM (합계)</SelectItem>
                              <SelectItem value="avg">AVG (평균)</SelectItem>
                              <SelectItem value="count">COUNT (개수)</SelectItem>
                              <SelectItem value="max">MAX / MIN</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="space-y-1">
                          <Label className="text-xs">별칭 / 동의어 <span className="text-muted-foreground">(쉼표 구분)</span></Label>
                          <Input
                            data-testid={`input-col-aliases-${col}`}
                            placeholder="매출, revenue, 판매액"
                            value={form.aliases}
                            onChange={e => updateForm(col, "aliases", e.target.value)}
                            className="text-sm"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <Label className="text-xs">허용 값 목록 <span className="text-muted-foreground">(범주형, 쉼표 구분)</span></Label>
                        <Input
                          data-testid={`input-col-allowed-${col}`}
                          placeholder="Y, N 또는 완료, 취소, 진행중"
                          value={form.allowedValues}
                          onChange={e => updateForm(col, "allowedValues", e.target.value)}
                          className="text-sm"
                        />
                      </div>

                      <div className="flex items-center gap-6">
                        <div className="flex items-center gap-2">
                          <Switch
                            data-testid={`switch-col-measure-${col}`}
                            checked={form.isMeasure}
                            onCheckedChange={v => updateForm(col, "isMeasure", v)}
                          />
                          <Label className="text-xs">측정값 (SUM/AVG 가능)</Label>
                        </div>
                        <div className="flex items-center gap-2">
                          <Switch
                            data-testid={`switch-col-dimension-${col}`}
                            checked={form.isDimension}
                            onCheckedChange={v => updateForm(col, "isDimension", v)}
                          />
                          <Label className="text-xs">차원 (GROUP BY용)</Label>
                        </div>
                        <div className="flex items-center gap-2">
                          <Switch
                            data-testid={`switch-col-pk-${col}`}
                            checked={form.isPrimaryKey}
                            onCheckedChange={v => updateForm(col, "isPrimaryKey", v)}
                          />
                          <Label className="text-xs">기본키</Label>
                        </div>
                      </div>

                      <div className="flex justify-end">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleSaveColumn(col)}
                          disabled={saveMutation.isPending}
                          data-testid={`button-save-col-meta-${col}`}
                        >
                          <Save className="w-3 h-3 mr-1" /> 저장
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
