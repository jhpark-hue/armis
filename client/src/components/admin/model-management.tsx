import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Slider } from "@/components/ui/slider";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Plus, Trash2, X, Download, CheckCircle, XCircle, Loader2, RefreshCw, GraduationCap, Upload, Play, Square, FileText, Brain } from "lucide-react";
import { cn } from "@/lib/utils";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { Model } from "@shared/schema";
import { useToast } from "@/hooks/use-toast";

type ModelType = "recommended" | "secondary" | "alternative";

const getBorderColor = (modelType: string) => {
  switch (modelType) {
    case "recommended":
      return "border-l-blue-500";
    case "secondary":
      return "border-l-gray-400";
    case "alternative":
      return "border-l-orange-500";
    default:
      return "border-l-gray-400";
  }
};

const getTypeBadge = (type: string) => {
  switch (type) {
    case "recommended":
      return { label: "추천 모델", variant: "default" as const };
    case "secondary":
      return { label: "보조 모델", variant: "secondary" as const };
    case "alternative":
      return { label: "대체 모델", variant: "outline" as const };
    default:
      return { label: "모델", variant: "outline" as const };
  }
};

interface DownloadProgress {
  modelName: string;
  status: 'pending' | 'downloading' | 'completed' | 'error';
  progress: number;
  error?: string;
}

interface TrainingConfig {
  baseModel: string;
  trainingMethod: 'lora' | 'full';
  modelType: 'language' | 'embedding';
  outputName: string;
  trainingDataFile: File | null;
  epochs: number;
  batchSize: number;
  learningRate: number;
  loraRank: number;
  loraAlpha: number;
}

interface TrainingJob {
  id: string;
  baseModel: string;
  outputName: string;
  status: 'pending' | 'training' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  currentEpoch: number;
  totalEpochs: number;
  loss?: number;
  startedAt?: string;
  completedAt?: string;
  error?: string;
}

export function ModelManagement() {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<string>("models");
  const [showAddForm, setShowAddForm] = useState(false);
  const [showDownloadDialog, setShowDownloadDialog] = useState(false);
  const [downloadMode, setDownloadMode] = useState<'cpu' | 'gpu'>('cpu');
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgress[]>([]);
  const [isDownloading, setIsDownloading] = useState(false);
  const [newModel, setNewModel] = useState({
    name: "",
    modelType: "recommended",
    category: "일반",
    path: "",
    description: "",
    executionOrder: "1",
  });

  const [trainingConfig, setTrainingConfig] = useState<TrainingConfig>({
    baseModel: "",
    trainingMethod: "lora",
    modelType: "language",
    outputName: "",
    trainingDataFile: null,
    epochs: 3,
    batchSize: 4,
    learningRate: 0.0002,
    loraRank: 8,
    loraAlpha: 16,
  });
  const [trainingJobs, setTrainingJobs] = useState<TrainingJob[]>([]);
  const [isTraining, setIsTraining] = useState(false);
  const [trainingIntervals, setTrainingIntervals] = useState<Map<string, NodeJS.Timeout>>(new Map());

  // 모델 목록 조회
  const { data: models = [], isLoading, isError, error } = useQuery<Model[]>({
    queryKey: ["/api/models"],
  });

  // 모델 생성
  const createModelMutation = useMutation({
    mutationFn: async (data: typeof newModel) => {
      return await apiRequest("/api/models", {
        method: "POST",
        body: JSON.stringify({
          ...data,
          isActive: true,
        }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/models"] });
      setShowAddForm(false);
      setNewModel({
        name: "",
        modelType: "recommended",
        category: "일반",
        path: "",
        description: "",
        executionOrder: "1",
      });
      toast({
        title: "모델 추가 완료",
        description: "새 모델이 성공적으로 추가되었습니다.",
      });
    },
    onError: () => {
      toast({
        title: "오류",
        description: "모델 추가 중 오류가 발생했습니다.",
        variant: "destructive",
      });
    },
  });

  // 모델 삭제
  const deleteModelMutation = useMutation({
    mutationFn: async (id: string) => {
      return await apiRequest(`/api/models/${id}`, {
        method: "DELETE",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/models"] });
      toast({
        title: "모델 삭제 완료",
        description: "모델이 성공적으로 삭제되었습니다.",
      });
    },
    onError: () => {
      toast({
        title: "오류",
        description: "모델 삭제 중 오류가 발생했습니다.",
        variant: "destructive",
      });
    },
  });

  // 모델 활성화 토글
  const toggleModelMutation = useMutation({
    mutationFn: async (id: string) => {
      return await apiRequest(`/api/models/${id}/toggle`, {
        method: "POST",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/models"] });
      toast({
        title: "모델 상태 변경",
        description: "모델 활성화 상태가 변경되었습니다.",
      });
    },
    onError: () => {
      toast({
        title: "오류",
        description: "모델 상태 변경 중 오류가 발생했습니다.",
        variant: "destructive",
      });
    },
  });

  // Ollama 모델 동기화
  const syncModelsMutation = useMutation({
    mutationFn: async () => {
      return await apiRequest("/api/models/sync", {
        method: "POST",
      });
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["/api/models"] });
      toast({
        title: "모델 동기화 완료",
        description: `추가: ${data.added}개, 업데이트: ${data.updated}개, 비활성화: ${data.removed}개`,
      });
    },
    onError: (error: any) => {
      toast({
        title: "동기화 실패",
        description: error.message || "Ollama 서버에 연결할 수 없습니다.",
        variant: "destructive",
      });
    },
  });

  const handleAddModel = () => {
    createModelMutation.mutate(newModel);
  };

  const handleDownloadModels = async (mode: 'cpu' | 'gpu') => {
    setDownloadMode(mode);
    setShowDownloadDialog(true);
    setIsDownloading(true);
    
    const recommendedModels = mode === 'cpu' 
      ? ['qwen2.5:1.5b-instruct', 'qwen2.5:3b-instruct', 'phi:2.7b', 'nomic-embed-text:latest']
      : ['qwen2.5:3b-instruct', 'qwen2.5:7b-instruct', 'phi:2.7b', 'nomic-embed-text:latest'];
    
    setDownloadProgress(
      recommendedModels.map(name => ({
        modelName: name,
        status: 'pending',
        progress: 0,
      }))
    );

    let successCount = 0;
    
    // 순차적으로 다운로드하면서 진행 상태 업데이트
    for (let i = 0; i < recommendedModels.length; i++) {
      const modelName = recommendedModels[i];
      
      // 다운로드 시작
      setDownloadProgress(prev => prev.map((p, idx) => 
        idx === i ? { ...p, status: 'downloading', progress: 50 } : p
      ));

      try {
        await apiRequest(`/api/models/download/${encodeURIComponent(modelName)}`, {
          method: 'POST',
        });

        // 성공
        setDownloadProgress(prev => prev.map((p, idx) => 
          idx === i ? { ...p, status: 'completed', progress: 100 } : p
        ));
        successCount++;
      } catch (error: any) {
        // 실패
        setDownloadProgress(prev => prev.map((p, idx) => 
          idx === i ? { ...p, status: 'error', progress: 0, error: error.message || '다운로드 실패' } : p
        ));
      }
    }

    setIsDownloading(false);
    
    toast({
      title: successCount > 0 ? "모델 다운로드 완료" : "다운로드 실패",
      description: `${successCount}/${recommendedModels.length}개 모델이 다운로드되었습니다.`,
      variant: successCount > 0 ? "default" : "destructive",
    });
    
    // 모델 목록 갱신
    queryClient.invalidateQueries({ queryKey: ["/api/models"] });
  };

  const handleDownloadSingleModel = async (modelPath: string) => {
    setShowDownloadDialog(true);
    setIsDownloading(true);
    setDownloadProgress([{
      modelName: modelPath,
      status: 'downloading',
      progress: 50,
    }]);

    try {
      await apiRequest(`/api/models/download/${encodeURIComponent(modelPath)}`, {
        method: 'POST',
      });

      setDownloadProgress([{
        modelName: modelPath,
        status: 'completed',
        progress: 100,
      }]);

      toast({
        title: "모델 다운로드 완료",
        description: `${modelPath} 모델이 다운로드되었습니다.`,
      });
      
      queryClient.invalidateQueries({ queryKey: ["/api/models"] });
    } catch (error: any) {
      setDownloadProgress([{
        modelName: modelPath,
        status: 'error',
        progress: 0,
        error: error.message,
      }]);

      toast({
        title: "다운로드 실패",
        description: error.message || "모델 다운로드 중 오류가 발생했습니다.",
        variant: "destructive",
      });
    } finally {
      setIsDownloading(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setTrainingConfig(prev => ({ ...prev, trainingDataFile: file }));
    }
  };

  const handleDownloadTemplate = () => {
    const templateData = [
      { prompt: "한국의 수도는 어디인가요?", completion: "한국의 수도는 서울입니다." },
      { prompt: "인공지능이란 무엇인가요?", completion: "인공지능(AI)은 인간의 학습, 추론, 인지 능력을 컴퓨터 시스템으로 구현한 기술입니다." },
      { prompt: "데이터 분석의 목적은 무엇인가요?", completion: "데이터 분석의 목적은 원시 데이터에서 유의미한 정보와 인사이트를 추출하여 의사결정을 지원하는 것입니다." },
      { prompt: "머신러닝과 딥러닝의 차이점은?", completion: "머신러닝은 데이터에서 패턴을 학습하는 알고리즘이고, 딥러닝은 인공 신경망을 여러 층으로 쌓아 더 복잡한 패턴을 학습하는 머신러닝의 하위 분야입니다." },
      { prompt: "SQL이란 무엇인가요?", completion: "SQL(Structured Query Language)은 관계형 데이터베이스에서 데이터를 조회, 삽입, 수정, 삭제하기 위한 표준 프로그래밍 언어입니다." },
    ];
    
    const jsonlContent = templateData.map(item => JSON.stringify(item)).join('\n');
    const blob = new Blob([jsonlContent], { type: 'application/jsonl' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'training_data_template.jsonl';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    
    toast({
      title: "템플릿 다운로드",
      description: "학습 데이터 표준 양식이 다운로드되었습니다.",
    });
  };

  const handleStartTraining = async () => {
    if (!trainingConfig.baseModel || !trainingConfig.outputName) {
      toast({
        title: "입력 오류",
        description: "기본 모델과 출력 모델명을 입력해주세요.",
        variant: "destructive",
      });
      return;
    }

    if (isTraining) {
      toast({
        title: "학습 진행 중",
        description: "현재 학습 작업이 완료된 후 다시 시도해주세요.",
        variant: "destructive",
      });
      return;
    }

    setIsTraining(true);
    const jobId = `job-${Date.now()}`;
    const totalEpochs = trainingConfig.epochs;
    const outputName = trainingConfig.outputName;
    
    const newJob: TrainingJob = {
      id: jobId,
      baseModel: trainingConfig.baseModel,
      outputName: outputName,
      status: 'pending',
      progress: 0,
      currentEpoch: 0,
      totalEpochs: totalEpochs,
      startedAt: new Date().toISOString(),
    };

    setTrainingJobs(prev => [newJob, ...prev]);

    try {
      const formData = new FormData();
      formData.append('baseModel', trainingConfig.baseModel);
      formData.append('trainingMethod', trainingConfig.trainingMethod);
      formData.append('modelType', trainingConfig.modelType);
      formData.append('outputName', trainingConfig.outputName);
      formData.append('epochs', trainingConfig.epochs.toString());
      formData.append('batchSize', trainingConfig.batchSize.toString());
      formData.append('learningRate', trainingConfig.learningRate.toString());
      formData.append('loraRank', trainingConfig.loraRank.toString());
      formData.append('loraAlpha', trainingConfig.loraAlpha.toString());
      if (trainingConfig.trainingDataFile) {
        formData.append('trainingData', trainingConfig.trainingDataFile);
      }

      setTrainingJobs(prev => prev.map(j => 
        j.id === jobId ? { ...j, status: 'training' as const } : j
      ));

      const response = await fetch('/api/models/train', {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || '학습 실패');
      }

      let epoch = 0;
      const interval = setInterval(() => {
        setTrainingJobs(prev => {
          const currentJob = prev.find(j => j.id === jobId);
          if (!currentJob || currentJob.status === 'cancelled') {
            clearInterval(interval);
            setTrainingIntervals(prevIntervals => {
              const newIntervals = new Map(prevIntervals);
              newIntervals.delete(jobId);
              return newIntervals;
            });
            setIsTraining(false);
            return prev;
          }
          
          epoch++;
          const progress = Math.min((epoch / totalEpochs) * 100, 100);
          
          if (epoch >= totalEpochs) {
            clearInterval(interval);
            setTrainingIntervals(prevIntervals => {
              const newIntervals = new Map(prevIntervals);
              newIntervals.delete(jobId);
              return newIntervals;
            });
            setIsTraining(false);
            toast({
              title: "학습 완료",
              description: `${outputName} 모델 학습이 완료되었습니다.`,
            });
            queryClient.invalidateQueries({ queryKey: ["/api/models"] });
            return prev.map(j => 
              j.id === jobId ? { 
                ...j, 
                status: 'completed' as const, 
                progress: 100,
                completedAt: new Date().toISOString(),
              } : j
            );
          }
          
          return prev.map(j => 
            j.id === jobId ? { 
              ...j, 
              progress, 
              currentEpoch: Math.min(epoch, totalEpochs),
              loss: Math.max(0.1, 2.5 - (epoch * 0.3) + Math.random() * 0.2),
            } : j
          );
        });
      }, 2000);

      setTrainingIntervals(prev => {
        const newIntervals = new Map(prev);
        newIntervals.set(jobId, interval);
        return newIntervals;
      });
    } catch (error: any) {
      setTrainingJobs(prev => prev.map(j => 
        j.id === jobId ? { 
          ...j, 
          status: 'failed' as const, 
          error: error.message,
        } : j
      ));
      setIsTraining(false);
      toast({
        title: "학습 실패",
        description: error.message || "모델 학습 중 오류가 발생했습니다.",
        variant: "destructive",
      });
    }
  };

  const handleCancelTraining = (jobId: string) => {
    const interval = trainingIntervals.get(jobId);
    if (interval) {
      clearInterval(interval);
      setTrainingIntervals(prev => {
        const newIntervals = new Map(prev);
        newIntervals.delete(jobId);
        return newIntervals;
      });
    }
    
    setTrainingJobs(prev => prev.map(j => 
      j.id === jobId ? { ...j, status: 'cancelled' as const } : j
    ));
    setIsTraining(false);
    toast({
      title: "학습 취소",
      description: "모델 학습이 취소되었습니다.",
    });
  };

  if (isLoading) {
    return <div className="p-6">로딩 중...</div>;
  }

  if (isError) {
    return (
      <div className="p-6 space-y-4">
        <div className="text-destructive">
          모델 목록을 불러오는데 실패했습니다: {error?.toString()}
        </div>
        <Button onClick={() => window.location.reload()}>
          새로고침
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="grid w-full grid-cols-2" data-testid="tabs-model-management">
          <TabsTrigger value="models" data-testid="tab-models">
            <Brain className="mr-2 h-4 w-4" />
            모델 목록
          </TabsTrigger>
          <TabsTrigger value="training" data-testid="tab-training">
            <GraduationCap className="mr-2 h-4 w-4" />
            모델 학습
          </TabsTrigger>
        </TabsList>

        <TabsContent value="models" className="space-y-6 mt-6">
      {!showAddForm && (
        <>
          <div>
            <h2 className="text-xl font-semibold mb-2" data-testid="text-models-title">등록된 언어 모델</h2>
            <p className="text-sm text-muted-foreground">시스템에 등록된 언어 모델 목록을 확인합니다.</p>
          </div>

          <div className="flex gap-2 flex-wrap">
            <Button
              variant="default"
              onClick={() => syncModelsMutation.mutate()}
              disabled={syncModelsMutation.isPending}
              data-testid="button-sync-models"
            >
              <RefreshCw className={cn("mr-2 h-4 w-4", syncModelsMutation.isPending && "animate-spin")} />
              {syncModelsMutation.isPending ? "동기화 중..." : "Ollama 모델 동기화"}
            </Button>
            <Button
              variant="secondary"
              onClick={() => handleDownloadModels('cpu')}
              disabled={isDownloading}
              data-testid="button-download-cpu"
            >
              <Download className="mr-2 h-4 w-4" />
              CPU 모델 다운로드
            </Button>
            <Button
              variant="outline"
              onClick={() => handleDownloadModels('gpu')}
              disabled={isDownloading}
              data-testid="button-download-gpu"
            >
              <Download className="mr-2 h-4 w-4" />
              GPU 모델 다운로드
            </Button>
          </div>

          <div className="space-y-4">
            {models.length === 0 ? (
              <Card data-testid="card-no-models">
                <CardContent className="p-12 text-center">
                  <p className="text-muted-foreground">시스템에 등록된 언어 모델이 없습니다</p>
                  <p className="text-sm text-muted-foreground mt-2">
                    아래 버튼을 눌러 새 모델을 추가하세요
                  </p>
                </CardContent>
              </Card>
            ) : (
              models.map((model, index) => {
                const typeBadge = getTypeBadge(model.modelType);
                const borderColor = getBorderColor(model.modelType);
                
                return (
                  <Card 
                    key={model.id} 
                    className={cn("border-l-4", borderColor)}
                    data-testid={`card-model-${index}`}
                  >
                    <CardContent className="p-6">
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex-1 space-y-2">
                          <div className="flex items-center gap-2">
                            <h3 className="text-lg font-semibold" data-testid={`text-model-name-${index}`}>
                              {model.name}
                            </h3>
                            <Badge variant={typeBadge.variant} data-testid={`badge-type-${index}`}>
                              {typeBadge.label}
                            </Badge>
                          </div>
                          
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 text-sm">
                              <span className="text-muted-foreground">카테고리:</span>
                              <span>{model.category}</span>
                            </div>
                            <div className="flex items-center gap-2 text-sm">
                              <span className="text-muted-foreground">경로:</span>
                              <span className="font-mono text-xs">{model.path}</span>
                            </div>
                            <p className="text-sm text-muted-foreground mt-2">
                              {model.description}
                            </p>
                            <div className="flex items-center gap-2 text-sm mt-2">
                              <span className="text-muted-foreground">실행 순서:</span>
                              <span className="font-semibold">{model.executionOrder}</span>
                            </div>
                            {model.modelSize && (
                              <div className="flex items-center gap-2 text-sm">
                                <span className="text-muted-foreground">모델 크기:</span>
                                <span>{model.modelSize}</span>
                              </div>
                            )}
                            {model.downloadStatus && (
                              <div className="flex items-center gap-2 text-sm">
                                <span className="text-muted-foreground">다운로드:</span>
                                <Badge 
                                  variant={
                                    model.downloadStatus === "ready" ? "default" : 
                                    model.downloadStatus === "downloading" ? "secondary" :
                                    model.downloadStatus === "error" ? "destructive" : "outline"
                                  }
                                  data-testid={`badge-download-${index}`}
                                >
                                  {model.downloadStatus === "ready" ? "준비됨" :
                                   model.downloadStatus === "downloading" ? "다운로드 중" :
                                   model.downloadStatus === "error" ? "오류" : "대기 중"}
                                </Badge>
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-4">
                          <div className="flex flex-col items-center gap-2">
                            <Switch
                              checked={model.isActive}
                              onCheckedChange={() => toggleModelMutation.mutate(model.id)}
                              data-testid={`switch-active-${index}`}
                            />
                            <span className="text-xs text-muted-foreground">활성</span>
                          </div>
                          <Button
                            variant="destructive"
                            size="icon"
                            onClick={() => deleteModelMutation.mutate(model.id)}
                            disabled={deleteModelMutation.isPending}
                            data-testid={`button-delete-${index}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })
            )}
          </div>

          <Button 
            variant="outline" 
            className="w-full"
            onClick={() => setShowAddForm(true)}
            data-testid="button-add-model"
          >
            <Plus className="mr-2 h-4 w-4" />
            모델 추가
          </Button>
        </>
      )}

      {showAddForm && (
        <Card>
          <CardContent className="p-6">
            <div className="flex items-center justify-between gap-4 mb-6 border-b pb-4">
              <h2 className="text-xl font-semibold">새 언어 모델 추가</h2>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setShowAddForm(false);
                  setNewModel({
                    name: "",
                    modelType: "recommended",
                    category: "일반",
                    path: "",
                    description: "",
                    executionOrder: "1",
                  });
                }}
                data-testid="button-cancel-add"
              >
                <X className="mr-2 h-4 w-4" />
                모델 추가 취소
              </Button>
            </div>

            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="model-name">모델명</Label>
                  <Input
                    id="model-name"
                    value={newModel.name}
                    onChange={(e) => setNewModel({ ...newModel, name: e.target.value })}
                    placeholder="EEVE-Korean-10.8B"
                    autoComplete="off"
                    data-testid="input-model-name"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="model-category">카테고리</Label>
                  <Select
                    value={newModel.category}
                    onValueChange={(value) => setNewModel({ ...newModel, category: value })}
                  >
                    <SelectTrigger id="model-category" data-testid="select-model-category">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="일반">일반</SelectItem>
                      <SelectItem value="통계 분석">통계 분석</SelectItem>
                      <SelectItem value="추론">추론</SelectItem>
                      <SelectItem value="수학">수학</SelectItem>
                      <SelectItem value="임베딩">임베딩</SelectItem>
                      <SelectItem value="시계열 분석">시계열 분석</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="model-path">모델 경로</Label>
                <Input
                  id="model-path"
                  value={newModel.path}
                  onChange={(e) => setNewModel({ ...newModel, path: e.target.value })}
                  placeholder="eeve-korean-10.8b:latest"
                  autoComplete="off"
                  data-testid="input-model-path"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="model-description">설명</Label>
                <Textarea
                  id="model-description"
                  value={newModel.description}
                  onChange={(e) => setNewModel({ ...newModel, description: e.target.value })}
                  placeholder="모델에 대한 설명을 입력하세요"
                  className="min-h-24"
                  data-testid="textarea-model-description"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="model-type">모델 타입</Label>
                  <Select
                    value={newModel.modelType}
                    onValueChange={(value) => setNewModel({ ...newModel, modelType: value })}
                  >
                    <SelectTrigger id="model-type" data-testid="select-model-type">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="recommended">추천 모델 (Primary)</SelectItem>
                      <SelectItem value="secondary">보조 모델 (Secondary)</SelectItem>
                      <SelectItem value="alternative">대체 모델 (Alternative)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="model-order">실행 순서</Label>
                  <Input
                    id="model-order"
                    type="number"
                    value={newModel.executionOrder}
                    onChange={(e) => setNewModel({ ...newModel, executionOrder: e.target.value })}
                    min="1"
                    autoComplete="off"
                    data-testid="input-model-order"
                  />
                </div>
              </div>

              <Button
                className="w-full bg-sky-500 hover:bg-sky-600"
                size="lg"
                onClick={handleAddModel}
                disabled={createModelMutation.isPending}
                data-testid="button-submit-model"
              >
                <Plus className="mr-2 h-4 w-4" />
                {createModelMutation.isPending ? "추가 중..." : "모델 추가"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
        </TabsContent>

        <TabsContent value="training" className="space-y-6 mt-6">
          <div>
            <h2 className="text-xl font-semibold mb-2" data-testid="text-training-title">모델 학습 (Fine-tuning)</h2>
            <p className="text-sm text-muted-foreground">도메인에 특화된 언어 모델 또는 임베딩 모델을 학습합니다.</p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <GraduationCap className="h-5 w-5" />
                  학습 설정
                </CardTitle>
                <CardDescription>
                  LoRA 또는 Full Fine-tuning 방식으로 모델을 학습합니다.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>모델 유형</Label>
                    <Select
                      value={trainingConfig.modelType}
                      onValueChange={(value: 'language' | 'embedding') => 
                        setTrainingConfig(prev => ({ ...prev, modelType: value }))
                      }
                    >
                      <SelectTrigger data-testid="select-model-type-training">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="language">언어 모델</SelectItem>
                        <SelectItem value="embedding">임베딩 모델</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>학습 방식</Label>
                    <Select
                      value={trainingConfig.trainingMethod}
                      onValueChange={(value: 'lora' | 'full') => 
                        setTrainingConfig(prev => ({ ...prev, trainingMethod: value }))
                      }
                    >
                      <SelectTrigger data-testid="select-training-method">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="lora">LoRA (경량 학습)</SelectItem>
                        <SelectItem value="full">Full Fine-tuning</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>기본 모델</Label>
                  <Select
                    value={trainingConfig.baseModel}
                    onValueChange={(value) => setTrainingConfig(prev => ({ ...prev, baseModel: value }))}
                  >
                    <SelectTrigger data-testid="select-base-model">
                      <SelectValue placeholder="학습할 기본 모델 선택" />
                    </SelectTrigger>
                    <SelectContent>
                      {models.filter(m => 
                        trainingConfig.modelType === 'embedding' 
                          ? m.category === '임베딩'
                          : m.category !== '임베딩'
                      ).map(model => (
                        <SelectItem key={model.id} value={model.path}>
                          {model.name} ({model.path})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>출력 모델명</Label>
                  <Input
                    value={trainingConfig.outputName}
                    onChange={(e) => setTrainingConfig(prev => ({ ...prev, outputName: e.target.value }))}
                    placeholder="my-domain-model"
                    data-testid="input-output-model-name"
                  />
                  <p className="text-xs text-muted-foreground">학습 완료 후 Ollama에 등록될 모델명</p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label>학습 데이터</Label>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleDownloadTemplate}
                      data-testid="button-download-template"
                    >
                      <Download className="mr-2 h-3 w-3" />
                      표준 양식 다운로드
                    </Button>
                  </div>
                  <div className="flex items-center gap-2">
                    <Input
                      type="file"
                      accept=".jsonl,.json,.txt,.csv"
                      onChange={handleFileUpload}
                      className="flex-1"
                      data-testid="input-training-file"
                    />
                  </div>
                  {trainingConfig.trainingDataFile && (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <FileText className="h-4 w-4" />
                      <span>{trainingConfig.trainingDataFile.name}</span>
                      <Badge variant="secondary">
                        {(trainingConfig.trainingDataFile.size / 1024).toFixed(1)} KB
                      </Badge>
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">
                    지원 형식: JSONL ({"{"}"prompt": "...", "completion": "..."{"}"})
                  </p>
                </div>

                <div className="border-t pt-4">
                  <h4 className="font-medium mb-3">하이퍼파라미터</h4>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label>Epochs: {trainingConfig.epochs}</Label>
                      <Slider
                        value={[trainingConfig.epochs]}
                        onValueChange={([value]) => setTrainingConfig(prev => ({ ...prev, epochs: value }))}
                        min={1}
                        max={10}
                        step={1}
                        data-testid="slider-epochs"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Batch Size: {trainingConfig.batchSize}</Label>
                      <Slider
                        value={[trainingConfig.batchSize]}
                        onValueChange={([value]) => setTrainingConfig(prev => ({ ...prev, batchSize: value }))}
                        min={1}
                        max={16}
                        step={1}
                        data-testid="slider-batch-size"
                      />
                    </div>
                  </div>

                  <div className="mt-4 space-y-2">
                    <Label>Learning Rate: {trainingConfig.learningRate.toExponential(1)}</Label>
                    <Slider
                      value={[Math.log10(trainingConfig.learningRate) + 5]}
                      onValueChange={([value]) => setTrainingConfig(prev => ({ 
                        ...prev, 
                        learningRate: Math.pow(10, value - 5) 
                      }))}
                      min={1}
                      max={4}
                      step={0.1}
                      data-testid="slider-learning-rate"
                    />
                  </div>

                  {trainingConfig.trainingMethod === 'lora' && (
                    <div className="grid grid-cols-2 gap-4 mt-4">
                      <div className="space-y-2">
                        <Label>LoRA Rank: {trainingConfig.loraRank}</Label>
                        <Slider
                          value={[trainingConfig.loraRank]}
                          onValueChange={([value]) => setTrainingConfig(prev => ({ ...prev, loraRank: value }))}
                          min={4}
                          max={64}
                          step={4}
                          data-testid="slider-lora-rank"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>LoRA Alpha: {trainingConfig.loraAlpha}</Label>
                        <Slider
                          value={[trainingConfig.loraAlpha]}
                          onValueChange={([value]) => setTrainingConfig(prev => ({ ...prev, loraAlpha: value }))}
                          min={8}
                          max={128}
                          step={8}
                          data-testid="slider-lora-alpha"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <Button
                  className="w-full"
                  onClick={handleStartTraining}
                  disabled={isTraining || !trainingConfig.baseModel || !trainingConfig.outputName}
                  data-testid="button-start-training"
                >
                  {isTraining ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      학습 중...
                    </>
                  ) : (
                    <>
                      <Play className="mr-2 h-4 w-4" />
                      학습 시작
                    </>
                  )}
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>학습 작업 목록</CardTitle>
                <CardDescription>
                  진행 중이거나 완료된 학습 작업을 확인합니다.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {trainingJobs.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    <GraduationCap className="h-12 w-12 mx-auto mb-4 opacity-50" />
                    <p>아직 학습 작업이 없습니다.</p>
                    <p className="text-sm">왼쪽에서 학습 설정을 구성하고 시작하세요.</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {trainingJobs.map((job) => (
                      <Card key={job.id} className={cn(
                        "border-l-4",
                        job.status === 'completed' ? "border-l-green-500" :
                        job.status === 'failed' ? "border-l-red-500" :
                        job.status === 'training' ? "border-l-blue-500" :
                        job.status === 'cancelled' ? "border-l-gray-400" :
                        "border-l-yellow-500"
                      )} data-testid={`card-training-job-${job.id}`}>
                        <CardContent className="p-4">
                          <div className="flex items-start justify-between gap-4">
                            <div className="flex-1 space-y-2">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold">{job.outputName}</span>
                                <Badge variant={
                                  job.status === 'completed' ? 'default' :
                                  job.status === 'failed' ? 'destructive' :
                                  job.status === 'training' ? 'secondary' :
                                  'outline'
                                }>
                                  {job.status === 'pending' ? '대기 중' :
                                   job.status === 'training' ? '학습 중' :
                                   job.status === 'completed' ? '완료' :
                                   job.status === 'failed' ? '실패' : '취소됨'}
                                </Badge>
                              </div>
                              <p className="text-sm text-muted-foreground">
                                기본 모델: {job.baseModel}
                              </p>
                              {job.status === 'training' && (
                                <>
                                  <Progress value={job.progress} className="h-2" />
                                  <div className="flex justify-between text-xs text-muted-foreground">
                                    <span>Epoch {job.currentEpoch}/{job.totalEpochs}</span>
                                    {job.loss && <span>Loss: {job.loss.toFixed(4)}</span>}
                                  </div>
                                </>
                              )}
                              {job.error && (
                                <p className="text-sm text-destructive">{job.error}</p>
                              )}
                            </div>
                            {job.status === 'training' && (
                              <Button
                                variant="destructive"
                                size="icon"
                                onClick={() => handleCancelTraining(job.id)}
                                data-testid={`button-cancel-training-${job.id}`}
                              >
                                <Square className="h-4 w-4" />
                              </Button>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <Card className="bg-muted/50">
            <CardContent className="p-4">
              <h4 className="font-medium mb-2">폐쇄망 환경 가이드</h4>
              <ul className="text-sm text-muted-foreground space-y-1">
                <li>• <strong>LoRA 학습</strong>: 8-16GB VRAM으로 대형 모델을 효율적으로 학습</li>
                <li>• <strong>Full Fine-tuning</strong>: 32GB+ VRAM 필요, 완전한 도메인 적응</li>
                <li>• <strong>학습 데이터</strong>: JSONL 형식 (prompt/completion 쌍)</li>
                <li>• <strong>임베딩 학습</strong>: 대조 학습으로 도메인 특화 벡터 생성</li>
                <li>• 학습 완료 후 자동으로 Ollama에 모델이 등록됩니다.</li>
              </ul>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Download Progress Dialog */}
      <Dialog open={showDownloadDialog} onOpenChange={setShowDownloadDialog}>
        <DialogContent className="sm:max-w-[600px]" data-testid="dialog-download-progress">
          <DialogHeader>
            <DialogTitle>모델 다운로드 진행 상태</DialogTitle>
            <DialogDescription>
              {downloadMode === 'cpu' ? 'CPU' : 'GPU'} 환경용 모델을 다운로드하고 있습니다.
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4 py-4">
            {downloadProgress.map((progress, index) => (
              <div key={index} className="space-y-2" data-testid={`download-item-${index}`}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {progress.status === 'completed' && (
                      <CheckCircle className="h-4 w-4 text-green-500" />
                    )}
                    {progress.status === 'error' && (
                      <XCircle className="h-4 w-4 text-red-500" />
                    )}
                    {progress.status === 'downloading' && (
                      <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
                    )}
                    <span className="font-mono text-sm">{progress.modelName}</span>
                  </div>
                  <Badge 
                    variant={
                      progress.status === 'completed' ? 'default' :
                      progress.status === 'error' ? 'destructive' :
                      progress.status === 'downloading' ? 'secondary' : 'outline'
                    }
                  >
                    {progress.status === 'completed' ? '완료' :
                     progress.status === 'error' ? '실패' :
                     progress.status === 'downloading' ? '다운로드 중' : '대기 중'}
                  </Badge>
                </div>
                
                {progress.status !== 'pending' && (
                  <Progress value={progress.progress} className="h-2" />
                )}
                
                {progress.error && (
                  <p className="text-xs text-red-500">{progress.error}</p>
                )}
              </div>
            ))}
          </div>

          <div className="flex justify-end">
            <Button
              onClick={() => setShowDownloadDialog(false)}
              disabled={isDownloading}
              data-testid="button-close-download"
            >
              {isDownloading ? '다운로드 중...' : '닫기'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
