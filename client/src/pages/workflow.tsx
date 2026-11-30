import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useToast } from "@/hooks/use-toast";
import { Plus, Workflow, Play, Pause, Trash2, Clock, CheckCircle2, XCircle, RefreshCw, ArrowRight } from "lucide-react";
import { Link } from "wouter";
import type { AnalysisWorkflow, AnalysisDataset } from "@shared/schema";

interface WorkflowStep {
  id: string;
  type: "query" | "transform" | "export" | "alert";
  name: string;
  config: Record<string, unknown>;
  order: number;
}

const STEP_TYPES = [
  { value: "query", label: "SQL 쿼리", description: "데이터 조회" },
  { value: "transform", label: "데이터 변환", description: "필터링, 집계 등" },
  { value: "export", label: "내보내기", description: "PDF, Excel 저장" },
  { value: "alert", label: "알림", description: "조건부 알림 발송" },
];

const SCHEDULE_PRESETS = [
  { value: "manual", label: "수동 실행만" },
  { value: "0 9 * * *", label: "매일 오전 9시" },
  { value: "0 9 * * 1", label: "매주 월요일 오전 9시" },
  { value: "0 9 1 * *", label: "매월 1일 오전 9시" },
  { value: "0 */6 * * *", label: "6시간마다" },
];

export default function WorkflowPage() {
  const { toast } = useToast();
  const [selectedWorkflow, setSelectedWorkflow] = useState<AnalysisWorkflow | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [newWorkflow, setNewWorkflow] = useState({ name: "", description: "", datasetId: "", schedule: "manual" });
  const [isAddingStep, setIsAddingStep] = useState(false);
  const [newStep, setNewStep] = useState<Partial<WorkflowStep>>({ type: "query", name: "", config: {} });

  const { data: workflows = [], isLoading } = useQuery<AnalysisWorkflow[]>({
    queryKey: ["/api/workflows"],
  });

  const { data: datasets = [] } = useQuery<AnalysisDataset[]>({
    queryKey: ["/api/analysis-datasets"],
  });

  const createWorkflow = useMutation({
    mutationFn: async () => {
      return apiRequest("/api/workflows", {
        method: "POST",
        body: JSON.stringify({
          ...newWorkflow,
          schedule: newWorkflow.schedule === "manual" ? "" : newWorkflow.schedule,
          steps: [],
        }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/workflows"] });
      setIsCreating(false);
      setNewWorkflow({ name: "", description: "", datasetId: "", schedule: "manual" });
      toast({ title: "워크플로우 생성 완료" });
    },
  });

  const updateWorkflow = useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Partial<AnalysisWorkflow> }) => {
      return apiRequest(`/api/workflows/${id}`, {
        method: "PATCH",
        body: JSON.stringify(updates),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/workflows"] });
      toast({ title: "워크플로우 저장 완료" });
    },
  });

  const deleteWorkflow = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest(`/api/workflows/${id}`, { method: "DELETE" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/workflows"] });
      setSelectedWorkflow(null);
      toast({ title: "워크플로우 삭제 완료" });
    },
  });

  const runWorkflow = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest(`/api/workflows/${id}/run`, { method: "POST" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/workflows"] });
      toast({ title: "워크플로우 실행 시작" });
    },
  });

  const handleAddStep = () => {
    if (!selectedWorkflow || !newStep.name || !newStep.type) {
      toast({ title: "단계 정보를 입력해주세요", variant: "destructive" });
      return;
    }

    const steps = (selectedWorkflow.steps as WorkflowStep[]) || [];
    const step: WorkflowStep = {
      id: `step-${Date.now()}`,
      type: newStep.type as WorkflowStep["type"],
      name: newStep.name,
      config: newStep.config || {},
      order: steps.length,
    };

    updateWorkflow.mutate({
      id: selectedWorkflow.id,
      updates: { steps: [...steps, step] },
    });
    setIsAddingStep(false);
    setNewStep({ type: "query", name: "", config: {} });
  };

  const handleRemoveStep = (stepId: string) => {
    if (!selectedWorkflow) return;
    const steps = (selectedWorkflow.steps as WorkflowStep[]) || [];
    updateWorkflow.mutate({
      id: selectedWorkflow.id,
      updates: { steps: steps.filter(s => s.id !== stepId).map((s, i) => ({ ...s, order: i })) },
    });
  };

  const getStatusBadge = (status?: string | null) => {
    switch (status) {
      case "success":
        return <Badge className="bg-green-500"><CheckCircle2 className="h-3 w-3 mr-1" />성공</Badge>;
      case "failed":
        return <Badge variant="destructive"><XCircle className="h-3 w-3 mr-1" />실패</Badge>;
      case "running":
        return <Badge className="bg-blue-500"><RefreshCw className="h-3 w-3 mr-1 animate-spin" />실행 중</Badge>;
      default:
        return <Badge variant="secondary">대기</Badge>;
    }
  };

  return (
    <div className="h-full flex flex-col">
      <div className="border-b p-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <Workflow className="h-5 w-5" />
          <h1 className="text-xl font-semibold">워크플로우 자동화</h1>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/">
            <Button variant="outline" size="sm" data-testid="link-back-chat">채팅으로 돌아가기</Button>
          </Link>
          <Dialog open={isCreating} onOpenChange={setIsCreating}>
            <DialogTrigger asChild>
              <Button size="sm" data-testid="button-create-workflow">
                <Plus className="h-4 w-4 mr-1" /> 새 워크플로우
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>새 워크플로우 생성</DialogTitle>
              </DialogHeader>
              <div className="space-y-4">
                <div>
                  <Label>워크플로우 이름</Label>
                  <Input
                    value={newWorkflow.name}
                    onChange={(e) => setNewWorkflow({ ...newWorkflow, name: e.target.value })}
                    placeholder="일일 매출 리포트"
                    data-testid="input-workflow-name"
                  />
                </div>
                <div>
                  <Label>설명</Label>
                  <Textarea
                    value={newWorkflow.description}
                    onChange={(e) => setNewWorkflow({ ...newWorkflow, description: e.target.value })}
                    placeholder="매일 오전 9시에 전일 매출 데이터를 분석하고 리포트를 생성합니다."
                    data-testid="input-workflow-description"
                  />
                </div>
                <div>
                  <Label>데이터셋</Label>
                  <Select value={newWorkflow.datasetId} onValueChange={(v) => setNewWorkflow({ ...newWorkflow, datasetId: v })}>
                    <SelectTrigger data-testid="select-workflow-dataset">
                      <SelectValue placeholder="데이터셋 선택" />
                    </SelectTrigger>
                    <SelectContent>
                      {datasets.map((d) => (
                        <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>실행 스케줄</Label>
                  <Select value={newWorkflow.schedule} onValueChange={(v) => setNewWorkflow({ ...newWorkflow, schedule: v })}>
                    <SelectTrigger data-testid="select-workflow-schedule">
                      <SelectValue placeholder="스케줄 선택" />
                    </SelectTrigger>
                    <SelectContent>
                      {SCHEDULE_PRESETS.map((p) => (
                        <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <DialogFooter>
                <Button onClick={() => createWorkflow.mutate()} disabled={!newWorkflow.name} data-testid="button-confirm-create">
                  생성
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="flex-1 flex overflow-hidden">
        <div className="w-72 border-r bg-muted/30">
          <ScrollArea className="h-full">
            <div className="p-4 space-y-2">
              <p className="text-sm text-muted-foreground mb-3">워크플로우 목록</p>
              {isLoading ? (
                <p className="text-sm text-muted-foreground">로딩 중...</p>
              ) : workflows.length === 0 ? (
                <p className="text-sm text-muted-foreground">워크플로우가 없습니다</p>
              ) : (
                workflows.map((wf) => (
                  <Card
                    key={wf.id}
                    className={`cursor-pointer hover-elevate ${selectedWorkflow?.id === wf.id ? "ring-2 ring-primary" : ""}`}
                    onClick={() => setSelectedWorkflow(wf)}
                    data-testid={`card-workflow-${wf.id}`}
                  >
                    <CardContent className="p-3">
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-medium truncate">{wf.name}</span>
                        {wf.isActive ? (
                          <Badge variant="secondary" className="text-xs">활성</Badge>
                        ) : (
                          <Badge variant="outline" className="text-xs">비활성</Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Clock className="h-3 w-3" />
                        {wf.schedule || "수동 실행"}
                      </div>
                      <div className="mt-2">
                        {getStatusBadge(wf.lastRunStatus)}
                      </div>
                    </CardContent>
                  </Card>
                ))
              )}
            </div>
          </ScrollArea>
        </div>

        <div className="flex-1 overflow-auto p-4">
          {selectedWorkflow ? (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold">{selectedWorkflow.name}</h2>
                  {selectedWorkflow.description && (
                    <p className="text-sm text-muted-foreground">{selectedWorkflow.description}</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-2 mr-4">
                    <Label htmlFor="active-switch" className="text-sm">활성화</Label>
                    <Switch
                      id="active-switch"
                      checked={selectedWorkflow.isActive}
                      onCheckedChange={(checked) => updateWorkflow.mutate({
                        id: selectedWorkflow.id,
                        updates: { isActive: checked }
                      })}
                      data-testid="switch-workflow-active"
                    />
                  </div>
                  <Button size="sm" onClick={() => runWorkflow.mutate(selectedWorkflow.id)} data-testid="button-run-workflow">
                    <Play className="h-4 w-4 mr-1" /> 실행
                  </Button>
                  <Button variant="destructive" size="sm" onClick={() => deleteWorkflow.mutate(selectedWorkflow.id)} data-testid="button-delete-workflow">
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">워크플로우 단계</CardTitle>
                  <CardDescription>순서대로 실행되는 분석 단계들입니다</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="space-y-3">
                    {((selectedWorkflow.steps as WorkflowStep[]) || []).map((step, index) => (
                      <div key={step.id} className="flex items-center gap-3">
                        <div className="flex items-center gap-2 flex-1 p-3 border rounded-lg">
                          <Badge variant="outline">{index + 1}</Badge>
                          <div className="flex-1">
                            <p className="font-medium">{step.name}</p>
                            <p className="text-xs text-muted-foreground">
                              {STEP_TYPES.find(t => t.value === step.type)?.label}
                            </p>
                          </div>
                          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => handleRemoveStep(step.id)}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                        {index < ((selectedWorkflow.steps as WorkflowStep[]) || []).length - 1 && (
                          <ArrowRight className="h-4 w-4 text-muted-foreground" />
                        )}
                      </div>
                    ))}
                    {((selectedWorkflow.steps as WorkflowStep[]) || []).length === 0 && (
                      <p className="text-sm text-muted-foreground text-center py-4">단계가 없습니다</p>
                    )}
                  </div>
                  <Dialog open={isAddingStep} onOpenChange={setIsAddingStep}>
                    <DialogTrigger asChild>
                      <Button variant="outline" className="w-full mt-4" data-testid="button-add-step">
                        <Plus className="h-4 w-4 mr-1" /> 단계 추가
                      </Button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>단계 추가</DialogTitle>
                      </DialogHeader>
                      <div className="space-y-4">
                        <div>
                          <Label>단계 이름</Label>
                          <Input
                            value={newStep.name || ""}
                            onChange={(e) => setNewStep({ ...newStep, name: e.target.value })}
                            placeholder="전일 매출 집계"
                            data-testid="input-step-name"
                          />
                        </div>
                        <div>
                          <Label>단계 유형</Label>
                          <Select value={newStep.type} onValueChange={(v) => setNewStep({ ...newStep, type: v as WorkflowStep["type"] })}>
                            <SelectTrigger data-testid="select-step-type">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {STEP_TYPES.map((t) => (
                                <SelectItem key={t.value} value={t.value}>
                                  <div>
                                    <p>{t.label}</p>
                                    <p className="text-xs text-muted-foreground">{t.description}</p>
                                  </div>
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        {newStep.type === "query" && (
                          <div>
                            <Label>SQL 쿼리</Label>
                            <Textarea
                              value={(newStep.config?.sql as string) || ""}
                              onChange={(e) => setNewStep({ ...newStep, config: { ...newStep.config, sql: e.target.value } })}
                              placeholder="SELECT * FROM ..."
                              className="font-mono text-sm"
                              data-testid="input-step-sql"
                            />
                          </div>
                        )}
                        {newStep.type === "export" && (
                          <div>
                            <Label>내보내기 형식</Label>
                            <Select
                              value={(newStep.config?.format as string) || "pdf"}
                              onValueChange={(v) => setNewStep({ ...newStep, config: { ...newStep.config, format: v } })}
                            >
                              <SelectTrigger data-testid="select-export-format">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="pdf">PDF</SelectItem>
                                <SelectItem value="excel">Excel</SelectItem>
                                <SelectItem value="csv">CSV</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        )}
                      </div>
                      <DialogFooter>
                        <Button onClick={handleAddStep} data-testid="button-confirm-step">추가</Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                </CardContent>
              </Card>

              {selectedWorkflow.lastRunAt && (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm">마지막 실행</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="flex items-center gap-4">
                      {getStatusBadge(selectedWorkflow.lastRunStatus)}
                      <span className="text-sm text-muted-foreground">
                        {new Date(selectedWorkflow.lastRunAt).toLocaleString("ko-KR")}
                      </span>
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          ) : (
            <div className="h-full flex items-center justify-center text-muted-foreground">
              <div className="text-center">
                <Workflow className="h-16 w-16 mx-auto mb-4 opacity-30" />
                <p className="text-lg font-medium">워크플로우를 선택하세요</p>
                <p className="text-sm">자동화된 분석 파이프라인을 만들고 스케줄링하세요</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
