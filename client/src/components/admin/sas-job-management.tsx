import { sasExecutionFailureResponseSchema, sasExecutionSuccessResponseSchema } from "@shared/analysis-contracts";
import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Trash2, X, Play, RefreshCw, Sparkles, FileCode2 } from "lucide-react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { SasJob, SasIntegration } from "@shared/schema";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";

interface SasModel {
  id: string;
  name: string;
  program: string;
  description: string;
  parameters: Array<{
    name: string;
    type: string;
    description: string;
    required: boolean;
  }>;
}

export function SasJobManagement() {
  const { toast } = useToast();
  const [showForm, setShowForm] = useState(false);
  const [showQuickTest, setShowQuickTest] = useState(false);
  const [selectedModel, setSelectedModel] = useState<SasModel | null>(null);
  const [modelParams, setModelParams] = useState<Record<string, string>>({});
  const [sasCredentials, setSasCredentials] = useState({ userId: "", password: "" });
  const [newJob, setNewJob] = useState({
    name: "",
    sasIntegrationId: "",
    jobType: "Stored Process",
    endpoint: "",
    parameters: "",
  });

  const { data: sasModels = [] } = useQuery<SasModel[]>({
    queryKey: ["/api/sas/models"],
  });

  const { data: jobs = [], isLoading: jobsLoading } = useQuery<SasJob[]>({
    queryKey: ["/api/sas/jobs"],
  });

  const { data: integrations = [] } = useQuery<SasIntegration[]>({
    queryKey: ["/api/sas/integrations"],
  });

  const createMutation = useMutation({
    mutationFn: async (data: typeof newJob) => {
      const params = data.parameters ? JSON.parse(data.parameters) : null;
      return apiRequest("/api/sas/jobs", {
        method: "POST",
        body: JSON.stringify({
          ...data,
          parameters: params,
        }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sas/jobs"] });
      setShowForm(false);
      setNewJob({
        name: "",
        sasIntegrationId: "",
        jobType: "CAS Action",
        endpoint: "",
        parameters: "",
      });
      toast({
        title: "SAS 작업 추가 완료",
        description: "SAS 작업이 성공적으로 추가되었습니다.",
      });
    },
    onError: () => {
      toast({
        title: "오류",
        description: "SAS 작업 추가 중 오류가 발생했습니다.",
        variant: "destructive",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest(`/api/sas/jobs/${id}`, {
        method: "DELETE",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sas/jobs"] });
      toast({
        title: "SAS 작업 삭제 완료",
        description: "SAS 작업이 성공적으로 삭제되었습니다.",
      });
    },
  });

  const [executionResult, setExecutionResult] = useState<{
    jobId: string;
    html?: string;
    error?: string;
  } | null>(null);


  const handleModelSelect = (modelId: string) => {
    const model = sasModels.find(m => m.id === modelId);
    if (model) {
      setSelectedModel(model);
      const defaultParams: Record<string, string> = {};
      model.parameters.forEach(p => {
        if (p.name === 'data') {
          defaultParams[p.name] = 'hbi.hmeq';
        } else if (p.name === 'target') {
          defaultParams[p.name] = 'BAD';
        } else if (p.name === 'class') {
          defaultParams[p.name] = 'JOB REASON';
        } else if (p.name === 'interval') {
          defaultParams[p.name] = 'LOAN MORTDUE VALUE';
        } else {
          defaultParams[p.name] = '';
        }
      });
      setModelParams(defaultParams);
    }
  };

  const quickTestMutation = useMutation({
    mutationFn: async () => {
      if (!selectedModel) throw new Error("모델을 선택해주세요");
      if (!sasCredentials.userId || !sasCredentials.password) {
        throw new Error("SAS 사용자 ID와 비밀번호를 입력해주세요");
      }
      
      const response = await fetch("/api/sas/quick-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          modelId: selectedModel.id,
          program: selectedModel.program,
          parameters: modelParams,
          credentials: {
            userId: sasCredentials.userId,
            password: sasCredentials.password,
          },
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        const failure = sasExecutionFailureResponseSchema.safeParse(data);
        throw new Error(failure.success ? failure.data.error : data?.error || "SAS 작업 실행 실패");
      }
      return data;
    },
    onSuccess: (data) => {
      if (data.html) {
        setExecutionResult({ jobId: "quick-test", html: data.html });
      }
      toast({
        title: "SAS 모델 실행 완료",
        description: `${selectedModel?.name} 실행이 ${data.duration}ms 내에 완료되었습니다.`,
      });
    },
    onError: (error: Error) => {
      toast({
        title: "SAS 모델 실행 실패",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const executeMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await fetch(`/api/sas/jobs/${id}/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const data = await response.json();
      if (!response.ok) {
        const failure = sasExecutionFailureResponseSchema.safeParse(data);
        throw new Error(failure.success ? failure.data.error : data?.error || "SAS 작업 실행 실패");
      }
      return { id, ...sasExecutionSuccessResponseSchema.parse(data) };
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/sas/jobs"] });
      if (data.html) {
        setExecutionResult({ jobId: data.id, html: data.html });
      }
      toast({
        title: "SAS 작업 완료",
        description: `작업이 ${data.duration}ms 내에 완료되었습니다.`,
      });
    },
    onError: (error: Error) => {
      queryClient.invalidateQueries({ queryKey: ["/api/sas/jobs"] });
      toast({
        title: "SAS 작업 실패",
        description: error.message,
        variant: "destructive",
      });
    },
  });


  const handleSubmit = () => {
    if (!newJob.name || !newJob.endpoint) {
      toast({
        title: "입력 오류",
        description: "작업 이름과 엔드포인트는 필수 입력 항목입니다.",
        variant: "destructive",
      });
      return;
    }

    if (newJob.parameters) {
      try {
        JSON.parse(newJob.parameters);
      } catch {
        toast({
          title: "입력 오류",
          description: "파라미터는 유효한 JSON 형식이어야 합니다.",
          variant: "destructive",
        });
        return;
      }
    }

    createMutation.mutate(newJob);
  };

  const getStatusVariant = (status: string): "default" | "secondary" | "destructive" => {
    switch (status) {
      case "completed":
        return "default";
      case "running":
        return "secondary";
      case "failed":
        return "destructive";
      default:
        return "secondary";
    }
  };

  const getStatusText = (status: string): string => {
    switch (status) {
      case "pending":
        return "대기 중";
      case "running":
        return "실행 중";
      case "completed":
        return "완료";
      case "failed":
        return "실패";
      default:
        return status;
    }
  };

  if (jobsLoading) {
    return <div className="text-center py-8">로딩 중...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold mb-2" data-testid="text-sas-job-title">
            SAS 작업 관리
          </h2>
          <p className="text-sm text-muted-foreground">
            SAS Viya 작업을 생성하고 관리합니다.
          </p>
        </div>
        {!showForm && !showQuickTest && (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setShowQuickTest(true)} data-testid="button-quick-test">
              <Sparkles className="mr-2 h-4 w-4" />
              빠른 테스트
            </Button>
            <Button onClick={() => setShowForm(true)} data-testid="button-add-sas-job">
              <Plus className="mr-2 h-4 w-4" />
              작업 추가
            </Button>
          </div>
        )}
      </div>

      {showQuickTest && (
        <Card className="border-orange-200 dark:border-orange-900">
          <CardContent className="p-6">
            <div className="flex items-center justify-between gap-4 mb-6 border-b pb-4">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-orange-600 dark:text-orange-400" />
                <h2 className="text-xl font-semibold">SAS 모델 빠른 테스트</h2>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setShowQuickTest(false);
                  setSelectedModel(null);
                  setModelParams({});
                  setSasCredentials({ userId: "", password: "" });
                }}
                data-testid="button-cancel-quick-test"
              >
                <X className="mr-2 h-4 w-4" />
                닫기
              </Button>
            </div>

            <div className="space-y-6">
              <div className="space-y-2">
                <Label>SAS 모델 선택</Label>
                <Select onValueChange={handleModelSelect}>
                  <SelectTrigger data-testid="select-sas-model">
                    <SelectValue placeholder="분석 모델을 선택하세요" />
                  </SelectTrigger>
                  <SelectContent>
                    {sasModels.map((model) => (
                      <SelectItem key={model.id} value={model.id}>
                        <div className="flex items-center gap-2">
                          <FileCode2 className="h-4 w-4" />
                          <span>{model.name}</span>
                          <span className="text-xs text-muted-foreground">({model.id})</span>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {selectedModel && (
                <>
                  <Card className="bg-muted/50">
                    <CardContent className="p-4">
                      <p className="text-sm text-muted-foreground mb-2">{selectedModel.description}</p>
                      <div className="text-xs font-mono text-muted-foreground">
                        프로그램: {selectedModel.program}
                      </div>
                    </CardContent>
                  </Card>

                  <div className="space-y-4">
                    <Label>SAS 인증 정보</Label>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="sas-user-id" className="text-sm">
                          사용자 ID <span className="text-red-500">*</span>
                        </Label>
                        <Input
                          id="sas-user-id"
                          value={sasCredentials.userId}
                          onChange={(e) => setSasCredentials({ ...sasCredentials, userId: e.target.value })}
                          placeholder="SAS 사용자 ID"
                          autoComplete="username"
                          data-testid="input-sas-user-id"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="sas-password" className="text-sm">
                          비밀번호 <span className="text-red-500">*</span>
                        </Label>
                        <Input
                          id="sas-password"
                          type="password"
                          value={sasCredentials.password}
                          onChange={(e) => setSasCredentials({ ...sasCredentials, password: e.target.value })}
                          placeholder="SAS 비밀번호"
                          autoComplete="current-password"
                          data-testid="input-sas-password"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <Label>파라미터 설정</Label>
                    {selectedModel.parameters.map((param) => (
                      <div key={param.name} className="space-y-2">
                        <div className="flex items-center gap-2">
                          <Label htmlFor={`param-${param.name}`} className="text-sm">
                            {param.name}
                            {param.required && <span className="text-red-500 ml-1">*</span>}
                          </Label>
                          <span className="text-xs text-muted-foreground">({param.description})</span>
                        </div>
                        <Input
                          id={`param-${param.name}`}
                          value={modelParams[param.name] || ''}
                          onChange={(e) => setModelParams({ ...modelParams, [param.name]: e.target.value })}
                          placeholder={param.description}
                          data-testid={`input-param-${param.name}`}
                        />
                      </div>
                    ))}
                  </div>

                  <Button
                    className="w-full bg-orange-500 hover:bg-orange-600"
                    size="lg"
                    onClick={() => quickTestMutation.mutate()}
                    disabled={quickTestMutation.isPending}
                    data-testid="button-run-quick-test"
                  >
                    {quickTestMutation.isPending ? (
                      <>
                        <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                        실행 중...
                      </>
                    ) : (
                      <>
                        <Play className="mr-2 h-4 w-4" />
                        {selectedModel.name} 실행
                      </>
                    )}
                  </Button>
                </>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {!showForm && (
        <div className="grid gap-4">
          {jobs.map((job, index) => (
            <Card key={job.id} data-testid={`card-sas-job-${index}`}>
              <CardHeader>
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-2">
                      <CardTitle className="text-lg" data-testid={`text-job-name-${index}`}>
                        {job.name}
                      </CardTitle>
                      <Badge variant={getStatusVariant(job.status)}>
                        {getStatusText(job.status)}
                      </Badge>
                      <Badge variant="outline">{job.jobType}</Badge>
                    </div>
                    
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-sm">
                        <span className="text-muted-foreground">엔드포인트:</span>
                        <span className="font-mono text-xs">{job.endpoint}</span>
                      </div>
                      {job.executedAt && (
                        <div className="flex items-center gap-2 text-sm">
                          <span className="text-muted-foreground">실행 시간:</span>
                          <span>{format(new Date(job.executedAt), "yyyy-MM-dd HH:mm:ss")}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={() => executeMutation.mutate(job.id)}
                      disabled={job.status === "running"}
                      data-testid={`button-execute-job-${index}`}
                    >
                      {job.status === "running" ? (
                        <RefreshCw className="h-4 w-4 animate-spin" />
                      ) : (
                        <Play className="h-4 w-4" />
                      )}
                    </Button>
                    <Button
                      variant="destructive"
                      size="icon"
                      onClick={() => deleteMutation.mutate(job.id)}
                      data-testid={`button-delete-job-${index}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </CardHeader>
            </Card>
          ))}

          {jobs.length === 0 && (
            <Card>
              <CardContent className="p-12 text-center">
                <p className="text-muted-foreground">등록된 SAS 작업이 없습니다.</p>
                <Button
                  variant="outline"
                  className="mt-4"
                  onClick={() => setShowForm(true)}
                  data-testid="button-add-first-job"
                >
                  <Plus className="mr-2 h-4 w-4" />
                  첫 번째 작업 추가
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {executionResult && (
        <Card className="border-green-200 dark:border-green-900" data-testid="card-execution-result">
          <CardHeader>
            <div className="flex items-center justify-between gap-4">
              <CardTitle className="text-lg">SAS 실행 결과</CardTitle>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setExecutionResult(null)}
                data-testid="button-dismiss-result"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div 
              className="bg-white dark:bg-gray-900 p-4 rounded border max-h-96 overflow-auto"
              dangerouslySetInnerHTML={{ __html: executionResult.html || '' }}
            />
          </CardContent>
        </Card>
      )}

      {showForm && (
        <Card>
          <CardContent className="p-6">
            <div className="flex items-center justify-between gap-4 mb-6 border-b pb-4">
              <h2 className="text-xl font-semibold">새 SAS 작업 추가</h2>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setShowForm(false);
                  setNewJob({
                    name: "",
                    sasIntegrationId: "",
                    jobType: "CAS Action",
                    endpoint: "",
                    parameters: "",
                  });
                }}
                data-testid="button-cancel-job"
              >
                <X className="mr-2 h-4 w-4" />
                추가 취소
              </Button>
            </div>

            <div className="space-y-6">
              <div className="space-y-2">
                <Label htmlFor="job-name">작업 이름</Label>
                <Input
                  id="job-name"
                  value={newJob.name}
                  onChange={(e) => setNewJob({ ...newJob, name: e.target.value })}
                  placeholder="예: 고객 데이터 분석"
                  autoComplete="off"
                  data-testid="input-job-name"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="job-integration">SAS 연계 (선택사항)</Label>
                <Select
                  value={newJob.sasIntegrationId}
                  onValueChange={(value) => setNewJob({ ...newJob, sasIntegrationId: value === "none" ? "" : value })}
                >
                  <SelectTrigger id="job-integration" data-testid="select-job-integration">
                    <SelectValue placeholder="연계를 선택하세요" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">없음</SelectItem>
                    {integrations.map((integration) => (
                      <SelectItem key={integration.id} value={integration.id}>
                        {integration.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="job-type">작업 유형</Label>
                  <Select
                    value={newJob.jobType}
                    onValueChange={(value) => setNewJob({ ...newJob, jobType: value })}
                  >
                    <SelectTrigger id="job-type" data-testid="select-job-type">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="CAS Action">CAS Action</SelectItem>
                      <SelectItem value="Stored Process">Stored Process</SelectItem>
                      <SelectItem value="Report">Report</SelectItem>
                      <SelectItem value="Compute">Compute</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="job-endpoint">엔드포인트</Label>
                  <Input
                    id="job-endpoint"
                    value={newJob.endpoint}
                    onChange={(e) => setNewJob({ ...newJob, endpoint: e.target.value })}
                    placeholder="/cas/actions/table.fetch"
                    autoComplete="off"
                    data-testid="input-job-endpoint"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="job-parameters">파라미터 (JSON, 선택사항)</Label>
                <Textarea
                  id="job-parameters"
                  value={newJob.parameters}
                  onChange={(e) => setNewJob({ ...newJob, parameters: e.target.value })}
                  placeholder='{"table": {"name": "YOUR_TABLE", "caslib": "YOUR_CASLIB"}}'
                  className="font-mono text-xs"
                  rows={4}
                  data-testid="input-job-parameters"
                />
              </div>

              <Button
                className="w-full"
                size="lg"
                onClick={handleSubmit}
                disabled={createMutation.isPending}
                data-testid="button-submit-job"
              >
                <Plus className="mr-2 h-4 w-4" />
                {createMutation.isPending ? "추가 중..." : "SAS 작업 추가"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
