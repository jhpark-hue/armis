import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Play, Plus, Trash2, Edit2, CheckCircle2, XCircle, Clock, BarChart3, Database, Loader2, FlaskConical, ChevronDown, RefreshCw, FileText } from "lucide-react";
import type { SqlEvalCase, SqlEvalRun, AnalysisDataset } from "@shared/schema";

const DIFFICULTY_LABELS: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  easy:   { label: "쉬움",   variant: "secondary" },
  medium: { label: "보통",   variant: "default" },
  hard:   { label: "어려움", variant: "destructive" },
};

const CATEGORY_OPTIONS = [
  { value: "general",     label: "일반" },
  { value: "aggregation", label: "집계 (SUM/COUNT/AVG)" },
  { value: "filter",      label: "필터 (WHERE)" },
  { value: "groupby",     label: "그룹핑 (GROUP BY)" },
  { value: "sort",        label: "정렬 (ORDER BY)" },
  { value: "join",        label: "조인 (JOIN)" },
  { value: "subquery",    label: "서브쿼리" },
  { value: "window",      label: "윈도우 함수" },
  { value: "date",        label: "날짜/시간" },
  { value: "string",      label: "문자열" },
];

// ── 케이스 폼 ────────────────────────────────────────────────────────────
interface CaseFormProps {
  initial?: Partial<SqlEvalCase>;
  datasets: AnalysisDataset[];
  onSave: (data: any) => void;
  onCancel: () => void;
  isSaving: boolean;
}

function CaseForm({ initial, datasets, onSave, onCancel, isSaving }: CaseFormProps) {
  const [form, setForm] = useState({
    question:    initial?.question    ?? "",
    goldSql:     initial?.goldSql     ?? "",
    datasetId:   initial?.datasetId   ?? "",
    description: initial?.description ?? "",
    difficulty:  initial?.difficulty  ?? "medium",
    category:    initial?.category    ?? "general",
  });

  const set = (k: string) => (e: any) => setForm(f => ({ ...f, [k]: e.target?.value ?? e }));

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <Label>자연어 질문 *</Label>
        <Textarea
          placeholder="예: 지역별 총 매출을 내림차순으로 조회해줘"
          value={form.question}
          onChange={set("question")}
          rows={2}
          data-testid="input-eval-question"
        />
      </div>
      <div className="space-y-1">
        <Label>정답(Gold) SQL *</Label>
        <Textarea
          placeholder={`SELECT region, SUM(sales) as total\nFROM "dataset_..."\nGROUP BY region\nORDER BY total DESC`}
          value={form.goldSql}
          onChange={set("goldSql")}
          rows={5}
          className="font-mono text-sm"
          data-testid="input-eval-gold-sql"
        />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1">
          <Label>데이터셋 *</Label>
          <Select value={form.datasetId} onValueChange={v => setForm(f => ({ ...f, datasetId: v }))}>
            <SelectTrigger data-testid="select-eval-dataset">
              <SelectValue placeholder="데이터셋 선택" />
            </SelectTrigger>
            <SelectContent>
              {datasets.filter(d => d.storageType === "duckdb").map(d => (
                <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label>난이도</Label>
          <Select value={form.difficulty} onValueChange={v => setForm(f => ({ ...f, difficulty: v }))}>
            <SelectTrigger data-testid="select-eval-difficulty">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="easy">쉬움</SelectItem>
              <SelectItem value="medium">보통</SelectItem>
              <SelectItem value="hard">어려움</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label>카테고리</Label>
          <Select value={form.category} onValueChange={v => setForm(f => ({ ...f, category: v }))}>
            <SelectTrigger data-testid="select-eval-category">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CATEGORY_OPTIONS.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label>설명 (선택)</Label>
          <Input
            placeholder="케이스 설명"
            value={form.description}
            onChange={set("description")}
            data-testid="input-eval-description"
          />
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onCancel} disabled={isSaving}>취소</Button>
        <Button
          onClick={() => onSave(form)}
          disabled={!form.question || !form.goldSql || !form.datasetId || isSaving}
          data-testid="button-eval-save-case"
        >
          {isSaving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
          저장
        </Button>
      </DialogFooter>
    </div>
  );
}

// ── 지표 카드 ────────────────────────────────────────────────────────────
function MetricCard({ title, value, unit, color, icon: Icon }: { title: string; value: number | string; unit?: string; color: string; icon: any }) {
  return (
    <Card>
      <CardContent className="pt-5 pb-4">
        <div className="flex items-center justify-between gap-2 mb-1">
          <span className="text-sm text-muted-foreground">{title}</span>
          <Icon className={`h-4 w-4 ${color}`} />
        </div>
        <div className={`text-2xl font-bold ${color}`}>
          {value}{unit && <span className="text-base font-normal text-muted-foreground ml-1">{unit}</span>}
        </div>
      </CardContent>
    </Card>
  );
}

// ── 케이스별 결과 행 ─────────────────────────────────────────────────────
function CaseResultRow({ result, idx }: { result: any; idx: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <TableRow
        className="cursor-pointer hover-elevate"
        onClick={() => setOpen(o => !o)}
        data-testid={`row-eval-result-${idx}`}
      >
        <TableCell>{idx + 1}</TableCell>
        <TableCell>
          {result.isPassed
            ? <CheckCircle2 className="h-4 w-4 text-green-500" />
            : <XCircle className="h-4 w-4 text-red-500" />}
        </TableCell>
        <TableCell>
          {result.isValidSql
            ? <Badge variant="secondary" className="text-xs">유효</Badge>
            : <Badge variant="destructive" className="text-xs">무효</Badge>}
        </TableCell>
        <TableCell className="max-w-[320px] truncate" title={result.question}>{result.question}</TableCell>
        <TableCell>
          {result.difficulty && (
            <Badge variant={DIFFICULTY_LABELS[result.difficulty]?.variant ?? "secondary"} className="text-xs">
              {DIFFICULTY_LABELS[result.difficulty]?.label ?? result.difficulty}
            </Badge>
          )}
        </TableCell>
        <TableCell className="text-right text-muted-foreground text-sm">{result.responseMs}ms</TableCell>
        <TableCell><ChevronDown className={`h-3 w-3 transition-transform ${open ? "rotate-180" : ""}`} /></TableCell>
      </TableRow>
      {open && (
        <TableRow>
          <TableCell colSpan={7} className="bg-muted/30 p-4">
            <div className="space-y-3 text-sm">
              {result.error && (
                <div className="text-red-600 bg-red-50 dark:bg-red-950/20 rounded p-2">
                  <strong>오류:</strong> {result.error}
                </div>
              )}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="font-medium mb-1 text-muted-foreground text-xs uppercase tracking-wide">생성된 SQL</p>
                  <pre className="bg-background rounded p-2 font-mono text-xs overflow-auto max-h-40 border">
                    {result.generatedSql ?? "(없음)"}
                  </pre>
                  {result.generatedRows !== undefined && (
                    <p className="text-xs text-muted-foreground mt-1">결과: {result.generatedRows}행</p>
                  )}
                </div>
                <div>
                  <p className="font-medium mb-1 text-muted-foreground text-xs uppercase tracking-wide">Gold SQL</p>
                  <pre className="bg-background rounded p-2 font-mono text-xs overflow-auto max-h-40 border">
                    {result.goldSql}
                  </pre>
                  {result.goldRows !== undefined && (
                    <p className="text-xs text-muted-foreground mt-1">결과: {result.goldRows}행</p>
                  )}
                </div>
              </div>
            </div>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

// ── 메인 컴포넌트 ────────────────────────────────────────────────────────
export function SqlEvaluator() {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState("cases");
  const [showCaseDialog, setShowCaseDialog] = useState(false);
  const [editingCase, setEditingCase] = useState<SqlEvalCase | null>(null);
  const [showRunDialog, setShowRunDialog] = useState(false);
  const [runName, setRunName] = useState("");
  const [runNotes, setRunNotes] = useState("");
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [filterDatasetId, setFilterDatasetId] = useState<string>("all");

  // 데이터 조회
  const { data: cases = [], isLoading: casesLoading } = useQuery<SqlEvalCase[]>({
    queryKey: ["/api/sql-eval/cases"],
    queryFn: () => fetch("/api/sql-eval/cases").then(r => r.json()),
  });

  const { data: runs = [], isLoading: runsLoading } = useQuery<SqlEvalRun[]>({
    queryKey: ["/api/sql-eval/runs"],
    queryFn: () => fetch("/api/sql-eval/runs").then(r => r.json()),
  });

  const { data: datasets = [] } = useQuery<AnalysisDataset[]>({
    queryKey: ["/api/analysis-datasets"],
  });

  const { data: selectedRun } = useQuery<SqlEvalRun>({
    queryKey: ["/api/sql-eval/runs", selectedRunId],
    queryFn: () => fetch(`/api/sql-eval/runs/${selectedRunId}`).then(r => r.json()),
    enabled: !!selectedRunId,
  });

  // Mutations
  const createCaseMutation = useMutation({
    mutationFn: (data: any) => apiRequest("POST", "/api/sql-eval/cases", data).then(r => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sql-eval/cases"] });
      setShowCaseDialog(false);
      setEditingCase(null);
      toast({ title: "케이스 저장 완료" });
    },
    onError: (e: any) => toast({ title: "저장 실패", description: e.message, variant: "destructive" }),
  });

  const updateCaseMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) =>
      apiRequest("PUT", `/api/sql-eval/cases/${id}`, data).then(r => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sql-eval/cases"] });
      setShowCaseDialog(false);
      setEditingCase(null);
      toast({ title: "케이스 수정 완료" });
    },
    onError: (e: any) => toast({ title: "수정 실패", description: e.message, variant: "destructive" }),
  });

  const deleteCaseMutation = useMutation({
    mutationFn: (id: string) => apiRequest("DELETE", `/api/sql-eval/cases/${id}`).then(r => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sql-eval/cases"] });
      toast({ title: "케이스 삭제 완료" });
    },
    onError: (e: any) => toast({ title: "삭제 실패", description: e.message, variant: "destructive" }),
  });

  const runEvalMutation = useMutation({
    mutationFn: (data: { name: string; notes?: string }) =>
      apiRequest("POST", "/api/sql-eval/run", data).then(r => r.json()),
    onSuccess: (run: SqlEvalRun) => {
      queryClient.invalidateQueries({ queryKey: ["/api/sql-eval/runs"] });
      setShowRunDialog(false);
      setRunName("");
      setRunNotes("");
      setSelectedRunId(run.id);
      setActiveTab("results");
      toast({
        title: `평가 완료: EX ${run.exScore}%`,
        description: `${run.passedCases}/${run.totalCases} 케이스 통과, Valid SQL ${run.validSqlPct}%`,
      });
    },
    onError: (e: any) => toast({ title: "평가 실행 실패", description: e.message, variant: "destructive" }),
  });

  const deleteRunMutation = useMutation({
    mutationFn: (id: string) => apiRequest("DELETE", `/api/sql-eval/runs/${id}`).then(r => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sql-eval/runs"] });
      if (selectedRunId) setSelectedRunId(null);
      toast({ title: "실행 결과 삭제 완료" });
    },
  });

  const handleSaveCase = (formData: any) => {
    if (editingCase) {
      updateCaseMutation.mutate({ id: editingCase.id, data: formData });
    } else {
      createCaseMutation.mutate(formData);
    }
  };

  const isSavingCase = createCaseMutation.isPending || updateCaseMutation.isPending;

  const getDatasetName = (id: string) => datasets.find(d => d.id === id)?.name ?? id.slice(0, 8);

  const filteredCases = filterDatasetId === "all" ? cases : cases.filter(c => c.datasetId === filterDatasetId);

  const duckdbDatasets = datasets.filter(d => d.storageType === "duckdb");

  // 실행 결과 상세
  const runResults: any[] = Array.isArray((selectedRun ?? (runs[0]))?.caseResults)
    ? (selectedRun ?? runs[0])?.caseResults as any[]
    : [];
  const displayRun = selectedRun ?? runs[0];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">Text-to-SQL 자체 평가</h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            골드 SQL과 생성된 SQL의 실행 결과를 비교하여 정확도를 측정합니다.
          </p>
        </div>
        <Button
          onClick={() => setShowRunDialog(true)}
          disabled={cases.length === 0 || runEvalMutation.isPending}
          data-testid="button-run-eval"
        >
          {runEvalMutation.isPending
            ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />평가 중...</>
            : <><Play className="h-4 w-4 mr-2" />평가 실행</>}
        </Button>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="cases" data-testid="tab-eval-cases">
            <FlaskConical className="h-4 w-4 mr-1.5" />
            테스트 케이스 ({cases.length})
          </TabsTrigger>
          <TabsTrigger value="results" data-testid="tab-eval-results">
            <BarChart3 className="h-4 w-4 mr-1.5" />
            평가 결과
          </TabsTrigger>
          <TabsTrigger value="history" data-testid="tab-eval-history">
            <FileText className="h-4 w-4 mr-1.5" />
            실행 이력 ({runs.length})
          </TabsTrigger>
        </TabsList>

        {/* ── 테스트 케이스 탭 ── */}
        <TabsContent value="cases" className="space-y-4 mt-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <Select value={filterDatasetId} onValueChange={setFilterDatasetId}>
                <SelectTrigger className="w-52" data-testid="select-filter-dataset">
                  <SelectValue placeholder="전체 데이터셋" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">전체 데이터셋</SelectItem>
                  {duckdbDatasets.map(d => (
                    <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span className="text-sm text-muted-foreground">{filteredCases.length}개 케이스</span>
            </div>
            <Button
              size="sm"
              onClick={() => { setEditingCase(null); setShowCaseDialog(true); }}
              disabled={duckdbDatasets.length === 0}
              data-testid="button-add-case"
            >
              <Plus className="h-4 w-4 mr-1" />케이스 추가
            </Button>
          </div>

          {duckdbDatasets.length === 0 && (
            <Card>
              <CardContent className="py-8 text-center text-muted-foreground">
                <Database className="h-8 w-8 mx-auto mb-2 opacity-40" />
                <p className="text-sm">DuckDB 데이터셋이 없습니다.</p>
                <p className="text-xs mt-1">분석 데이터 탭에서 CSV/Parquet 파일을 먼저 업로드하세요.</p>
              </CardContent>
            </Card>
          )}

          {filteredCases.length === 0 && duckdbDatasets.length > 0 && (
            <Card>
              <CardContent className="py-8 text-center text-muted-foreground">
                <FlaskConical className="h-8 w-8 mx-auto mb-2 opacity-40" />
                <p className="text-sm">테스트 케이스가 없습니다.</p>
                <p className="text-xs mt-1">케이스 추가 버튼으로 질문과 정답 SQL을 등록하세요.</p>
              </CardContent>
            </Card>
          )}

          {filteredCases.length > 0 && (
            <Card>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">#</TableHead>
                    <TableHead>질문</TableHead>
                    <TableHead>데이터셋</TableHead>
                    <TableHead>카테고리</TableHead>
                    <TableHead>난이도</TableHead>
                    <TableHead>상태</TableHead>
                    <TableHead className="text-right">작업</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredCases.map((c, i) => (
                    <TableRow key={c.id} data-testid={`row-eval-case-${c.id}`}>
                      <TableCell className="text-muted-foreground text-sm">{i + 1}</TableCell>
                      <TableCell className="max-w-[280px]">
                        <p className="truncate text-sm" title={c.question}>{c.question}</p>
                        {c.description && (
                          <p className="text-xs text-muted-foreground truncate">{c.description}</p>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-xs">
                          <Database className="h-3 w-3 mr-1" />
                          {getDatasetName(c.datasetId)}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <span className="text-xs text-muted-foreground">
                          {CATEGORY_OPTIONS.find(o => o.value === c.category)?.label ?? c.category}
                        </span>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={DIFFICULTY_LABELS[c.difficulty ?? "medium"]?.variant ?? "secondary"}
                          className="text-xs"
                        >
                          {DIFFICULTY_LABELS[c.difficulty ?? "medium"]?.label ?? c.difficulty}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {c.isActive
                          ? <Badge variant="secondary" className="text-xs">활성</Badge>
                          : <Badge variant="outline" className="text-xs text-muted-foreground">비활성</Badge>}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => { setEditingCase(c); setShowCaseDialog(true); }}
                            data-testid={`button-edit-case-${c.id}`}
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => { if (confirm("케이스를 삭제하시겠습니까?")) deleteCaseMutation.mutate(c.id); }}
                            data-testid={`button-delete-case-${c.id}`}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          )}
        </TabsContent>

        {/* ── 평가 결과 탭 ── */}
        <TabsContent value="results" className="space-y-4 mt-4">
          {runs.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-muted-foreground">
                <BarChart3 className="h-8 w-8 mx-auto mb-2 opacity-40" />
                <p className="text-sm">아직 평가 결과가 없습니다.</p>
                <p className="text-xs mt-1">케이스를 등록한 후 평가 실행 버튼을 눌러 측정하세요.</p>
              </CardContent>
            </Card>
          ) : (
            <>
              {/* 실행 선택 */}
              {runs.length > 1 && (
                <div className="flex items-center gap-2">
                  <Label className="text-sm">실행 선택:</Label>
                  <Select
                    value={selectedRunId ?? runs[0]?.id}
                    onValueChange={setSelectedRunId}
                  >
                    <SelectTrigger className="w-72" data-testid="select-run">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {runs.map(r => (
                        <SelectItem key={r.id} value={r.id}>
                          {r.name} — {new Date(r.createdAt).toLocaleDateString("ko-KR")}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {displayRun && (
                <>
                  {/* 지표 카드 */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <MetricCard
                      title="실행 정확도 (EX)"
                      value={displayRun.exScore}
                      unit="%"
                      color={displayRun.exScore >= 80 ? "text-green-600" : displayRun.exScore >= 50 ? "text-yellow-600" : "text-red-600"}
                      icon={CheckCircle2}
                    />
                    <MetricCard
                      title="유효 SQL 생성율"
                      value={displayRun.validSqlPct}
                      unit="%"
                      color={displayRun.validSqlPct >= 90 ? "text-green-600" : "text-yellow-600"}
                      icon={Database}
                    />
                    <MetricCard
                      title="통과 케이스"
                      value={`${displayRun.passedCases}/${displayRun.totalCases}`}
                      color="text-foreground"
                      icon={BarChart3}
                    />
                    <MetricCard
                      title="평균 응답 시간"
                      value={displayRun.avgResponseMs}
                      unit="ms"
                      color="text-blue-600"
                      icon={Clock}
                    />
                  </div>

                  {/* 실행 정보 */}
                  <Card>
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <CardTitle className="text-base">{displayRun.name}</CardTitle>
                          {displayRun.modelName && (
                            <CardDescription>모델: {displayRun.modelName}</CardDescription>
                          )}
                        </div>
                        <span className="text-xs text-muted-foreground">
                          {new Date(displayRun.createdAt).toLocaleString("ko-KR")}
                        </span>
                      </div>
                      {displayRun.notes && (
                        <p className="text-sm text-muted-foreground">{displayRun.notes}</p>
                      )}
                    </CardHeader>
                  </Card>

                  {/* 케이스별 결과 */}
                  {runResults.length > 0 && (
                    <Card>
                      <CardHeader className="pb-2">
                        <CardTitle className="text-sm">케이스별 상세 결과</CardTitle>
                        <CardDescription className="text-xs">행 클릭 시 SQL 비교 확인</CardDescription>
                      </CardHeader>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="w-8">#</TableHead>
                            <TableHead className="w-12">결과</TableHead>
                            <TableHead className="w-16">SQL</TableHead>
                            <TableHead>질문</TableHead>
                            <TableHead className="w-20">난이도</TableHead>
                            <TableHead className="w-20 text-right">시간</TableHead>
                            <TableHead className="w-6"></TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {runResults.map((r, i) => (
                            <CaseResultRow key={i} result={r} idx={i} />
                          ))}
                        </TableBody>
                      </Table>
                    </Card>
                  )}
                </>
              )}
            </>
          )}
        </TabsContent>

        {/* ── 실행 이력 탭 ── */}
        <TabsContent value="history" className="space-y-4 mt-4">
          {runsLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : runs.length === 0 ? (
            <Card>
              <CardContent className="py-8 text-center text-muted-foreground">
                <FileText className="h-8 w-8 mx-auto mb-2 opacity-40" />
                <p className="text-sm">실행 이력이 없습니다.</p>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>실행 이름</TableHead>
                    <TableHead className="text-center">EX 정확도</TableHead>
                    <TableHead className="text-center">Valid SQL</TableHead>
                    <TableHead className="text-center">통과/전체</TableHead>
                    <TableHead className="text-center">평균 응답</TableHead>
                    <TableHead>모델</TableHead>
                    <TableHead>실행일</TableHead>
                    <TableHead className="text-right">작업</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {runs.map(r => (
                    <TableRow
                      key={r.id}
                      className="cursor-pointer hover-elevate"
                      onClick={() => { setSelectedRunId(r.id); setActiveTab("results"); }}
                      data-testid={`row-eval-run-${r.id}`}
                    >
                      <TableCell className="font-medium">{r.name}</TableCell>
                      <TableCell className="text-center">
                        <span className={`font-bold ${r.exScore >= 80 ? "text-green-600" : r.exScore >= 50 ? "text-yellow-600" : "text-red-600"}`}>
                          {r.exScore}%
                        </span>
                      </TableCell>
                      <TableCell className="text-center">
                        <span className={r.validSqlPct >= 90 ? "text-green-600" : "text-yellow-600"}>
                          {r.validSqlPct}%
                        </span>
                      </TableCell>
                      <TableCell className="text-center text-muted-foreground">
                        {r.passedCases}/{r.totalCases}
                      </TableCell>
                      <TableCell className="text-center text-muted-foreground text-sm">
                        {r.avgResponseMs}ms
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{r.modelName ?? "-"}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {new Date(r.createdAt).toLocaleDateString("ko-KR")}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (confirm("실행 결과를 삭제하시겠습니까?")) deleteRunMutation.mutate(r.id);
                          }}
                          data-testid={`button-delete-run-${r.id}`}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          )}
        </TabsContent>
      </Tabs>

      {/* ── 케이스 추가/수정 다이얼로그 ── */}
      <Dialog open={showCaseDialog} onOpenChange={v => { if (!v) { setShowCaseDialog(false); setEditingCase(null); } }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingCase ? "테스트 케이스 수정" : "테스트 케이스 추가"}</DialogTitle>
          </DialogHeader>
          <CaseForm
            initial={editingCase ?? undefined}
            datasets={datasets}
            onSave={handleSaveCase}
            onCancel={() => { setShowCaseDialog(false); setEditingCase(null); }}
            isSaving={isSavingCase}
          />
        </DialogContent>
      </Dialog>

      {/* ── 평가 실행 다이얼로그 ── */}
      <Dialog open={showRunDialog} onOpenChange={setShowRunDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>평가 실행 설정</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1">
              <Label>실행 이름 *</Label>
              <Input
                placeholder="예: v2.3 릴리즈 전 평가"
                value={runName}
                onChange={e => setRunName(e.target.value)}
                data-testid="input-run-name"
              />
            </div>
            <div className="space-y-1">
              <Label>메모 (선택)</Label>
              <Textarea
                placeholder="이번 평가의 목적 또는 변경사항을 기록하세요"
                value={runNotes}
                onChange={e => setRunNotes(e.target.value)}
                rows={2}
                data-testid="input-run-notes"
              />
            </div>
            <div className="bg-muted/40 rounded-md p-3 text-sm text-muted-foreground space-y-1">
              <p>활성 케이스 <strong>{cases.filter(c => c.isActive).length}개</strong>를 순차적으로 평가합니다.</p>
              <p>각 케이스당 LLM 호출 + DuckDB 실행이 포함되어 시간이 소요될 수 있습니다.</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowRunDialog(false)}>취소</Button>
            <Button
              onClick={() => runEvalMutation.mutate({ name: runName, notes: runNotes || undefined })}
              disabled={!runName || runEvalMutation.isPending}
              data-testid="button-confirm-run"
            >
              {runEvalMutation.isPending
                ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />평가 중...</>
                : <><Play className="h-4 w-4 mr-2" />시작</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
