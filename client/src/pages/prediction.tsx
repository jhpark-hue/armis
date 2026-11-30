import { useState, useEffect } from "react";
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
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/hooks/use-toast";
import { Plus, TrendingUp, Play, Trash2, CheckCircle2, XCircle, RefreshCw, Brain, Target, BarChart3, AlertTriangle, Layers, GitBranch, Zap, Network, CircleDot, Activity } from "lucide-react";
import { Link } from "wouter";
import type { PredictionModel, AnalysisDataset } from "@shared/schema";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  Area,
  ComposedChart,
  ScatterChart,
  Scatter,
  Cell,
  BarChart,
  Bar,
  PieChart,
  Pie,
} from "recharts";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

// 모델 카테고리 정의
const MODEL_CATEGORIES = {
  prediction: { label: "예측 모델", icon: TrendingUp },
  anomaly: { label: "이상치 탐지", icon: AlertTriangle },
  clustering: { label: "클러스터링", icon: CircleDot },
  customer: { label: "고객 분석", icon: Target },
  survival: { label: "생존 분석", icon: Activity },
  deeplearning: { label: "딥러닝", icon: Brain },
};

const MODEL_TYPES = [
  // 예측 모델
  { value: "auto", label: "AutoML (자동 선택)", description: "최적의 모델을 자동으로 선택합니다", category: "prediction" },
  { value: "arima", label: "ARIMA", description: "시계열 예측에 적합", category: "prediction" },
  { value: "sarima", label: "SARIMA", description: "계절성 ARIMA (Seasonal ARIMA)", category: "prediction" },
  { value: "prophet", label: "Prophet", description: "Facebook 시계열 예측 (계절성 자동 감지)", category: "prediction" },
  { value: "xgboost", label: "XGBoost", description: "그래디언트 부스팅 기반 고성능 예측", category: "prediction" },
  { value: "lightgbm", label: "LightGBM", description: "빠른 학습 속도의 부스팅 모델", category: "prediction" },
  { value: "random_forest", label: "Random Forest", description: "앙상블 결정 트리 기반 예측", category: "prediction" },
  { value: "gradient_boosting", label: "Gradient Boosting", description: "순차적 앙상블 학습", category: "prediction" },
  { value: "linear", label: "선형 회귀", description: "간단한 선형 관계 예측", category: "prediction" },
  { value: "ridge", label: "Ridge 회귀", description: "L2 정규화 선형 회귀", category: "prediction" },
  { value: "lasso", label: "Lasso 회귀", description: "L1 정규화 (특성 선택)", category: "prediction" },
  { value: "elasticnet", label: "ElasticNet", description: "L1+L2 정규화 결합", category: "prediction" },
  { value: "svr", label: "SVR", description: "서포트 벡터 회귀", category: "prediction" },
  { value: "mlp", label: "Neural Network (MLP)", description: "다층 퍼셉트론 신경망", category: "prediction" },
  
  // 이상치 탐지
  { value: "isolation_forest", label: "Isolation Forest", description: "트리 기반 이상치 탐지 (비지도)", category: "anomaly" },
  { value: "lof", label: "Local Outlier Factor", description: "밀도 기반 이상치 탐지", category: "anomaly" },
  { value: "one_class_svm", label: "One-Class SVM", description: "단일 클래스 서포트 벡터 머신", category: "anomaly" },
  { value: "dbscan_anomaly", label: "DBSCAN 이상치", description: "클러스터링 기반 이상치 탐지", category: "anomaly" },
  
  // 클러스터링
  { value: "kmeans", label: "K-Means", description: "중심점 기반 클러스터링", category: "clustering" },
  { value: "dbscan", label: "DBSCAN", description: "밀도 기반 클러스터링", category: "clustering" },
  { value: "hierarchical", label: "Hierarchical", description: "계층적 군집화", category: "clustering" },
  
  // 고객 분석
  { value: "rfm", label: "RFM 분석", description: "고객 가치 분석 (최근성/빈도/금액)", category: "customer" },
  { value: "customer_patterns", label: "구매 패턴 분석", description: "노선별/연령별/요일별 구매 패턴", category: "customer" },
  { value: "customer_lead_time", label: "리드타임 분석", description: "예약 리드타임 분포 및 패턴", category: "customer" },
  { value: "did", label: "DID 분석", description: "Difference-in-Differences 효과 분석", category: "customer" },
  { value: "customer_chi_square", label: "카이제곱 분석", description: "고객 세그먼트 간 연관성 분석", category: "customer" },
  
  // 생존 분석 (Time-to-Event)
  { value: "kaplan_meier", label: "Kaplan-Meier", description: "비모수적 생존 함수 추정", category: "survival" },
  { value: "cox_ph", label: "Cox 비례위험 모델", description: "공변량 기반 생존 회귀 분석", category: "survival" },
  { value: "weibull", label: "Weibull 분석", description: "모수적 생존 분포 추정 (shape/scale)", category: "survival" },
  { value: "weibull_aft", label: "Weibull AFT", description: "가속실패시간 모델 (요인별 시간 가속/감속)", category: "survival" },
  { value: "churn_risk", label: "이탈 위험 점수", description: "고객별 이탈 위험도 스코어링", category: "survival" },
  { value: "next_purchase", label: "재구매 확률", description: "기간별 재구매 발생 확률 예측", category: "survival" },
  { value: "customer_transition", label: "고객 이동 분석", description: "세그먼트 간 고객 이동/전환 분석", category: "survival" },
  { value: "time_to_event", label: "이벤트 시간 예측", description: "다음 이벤트까지 예상 시간 예측", category: "survival" },
  { value: "hazard_curves", label: "위험 함수 분석", description: "시간별 위험률 곡선 생성", category: "survival" },
  
  // 딥러닝
  { value: "lstm", label: "LSTM", description: "Long Short-Term Memory 순환 신경망 (시계열)", category: "deeplearning" },
  { value: "gru", label: "GRU", description: "Gated Recurrent Unit (경량 LSTM)", category: "deeplearning" },
  { value: "cnn", label: "CNN", description: "1D-CNN 시계열 패턴 인식", category: "deeplearning" },
  { value: "dnn", label: "DNN", description: "Deep Neural Network 다층 심층 신경망", category: "deeplearning" },
  { value: "tdnn", label: "TDNN", description: "Time Delay Neural Network (음성/시계열)", category: "deeplearning" },
  { value: "transformer", label: "Transformer", description: "Self-Attention 기반 시퀀스 모델", category: "deeplearning" },
  { value: "tcn", label: "TCN", description: "Temporal Convolutional Network", category: "deeplearning" },
  { value: "autoencoder", label: "AutoEncoder", description: "재구성 기반 특성 추출/이상치 탐지", category: "deeplearning" },
  { value: "feature_importance", label: "특성 중요도", description: "XGBoost 기반 특성 중요도 분석", category: "deeplearning" },
];

// 앙상블 조합 추천 결과 타입
interface EnsembleRecommendation {
  name: string;
  models: string[];
  strategy: string;
  weights: Record<string, number>;
  confidence: number;
  reason: string;
}

interface DatasetAnalysis {
  rowCount: number;
  columnCount: number;
  numericColumns: number;
  categoricalColumns: number;
  dateColumns: number;
  hasTimeSeries: boolean;
  targetType: string;
  features: {
    numeric: string[];
    categorical: string[];
    date: string[];
  };
}

// 앙상블 전략 옵션
const ENSEMBLE_STRATEGIES = [
  { value: "average", label: "평균 (Average)", description: "모든 모델 예측값의 단순 평균" },
  { value: "weighted", label: "가중 평균 (Weighted)", description: "가중치를 적용한 예측값 평균" },
  { value: "stacking", label: "스태킹 (Stacking)", description: "메타 모델로 조합" },
  { value: "blending", label: "블렌딩 (Blending)", description: "검증 세트 기반 조합" },
];

export default function PredictionPage() {
  const { toast } = useToast();
  const [selectedModel, setSelectedModel] = useState<PredictionModel | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [isEnsembleMode, setIsEnsembleMode] = useState(false);
  const [ensembleRecommendations, setEnsembleRecommendations] = useState<EnsembleRecommendation[]>([]);
  const [datasetAnalysis, setDatasetAnalysis] = useState<DatasetAnalysis | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [newModel, setNewModel] = useState({
    name: "",
    datasetId: "",
    modelType: "auto",
    targetColumn: "",
    featureColumns: [] as string[],
    // 앙상블 관련
    isEnsemble: false,
    ensembleModels: [] as string[],
    ensembleStrategy: "weighted",
    ensembleWeights: {} as Record<string, number>,
  });

  const selectedTypes = isEnsembleMode ? newModel.ensembleModels : [newModel.modelType];
  const isTimeSeries = selectedTypes.some((type) => ["arima", "sarima", "prophet"].includes(type));
  const requiresDateColumn = selectedTypes.includes("prophet");

  const { data: models = [], isLoading } = useQuery<PredictionModel[]>({
    queryKey: ["/api/prediction-models"],
    refetchInterval: (query) => query.state.data?.some((model) => model.status === "training") ? 2000 : false,
  });

  const { data: datasets = [] } = useQuery<AnalysisDataset[]>({
    queryKey: ["/api/analysis-datasets"],
  });

  // Check system capabilities for Python Stats API availability
  const { data: capabilities } = useQuery<{ pythonStatsApi: boolean; advancedPrediction: boolean; message: string }>({
    queryKey: ["/api/system-capabilities"],
  });

  // selectedModel 상태 동기화: models가 업데이트되면 selectedModel도 업데이트
  useEffect(() => {
    if (selectedModel && models.length > 0) {
      const updatedModel = models.find(m => m.id === selectedModel.id);
      if (updatedModel && JSON.stringify(updatedModel) !== JSON.stringify(selectedModel)) {
        setSelectedModel(updatedModel);
      }
    }
  }, [models, selectedModel]);

  // 앙상블 조합 추천 요청
  const analyzeDataset = async (datasetId: string, targetColumn?: string) => {
    if (!datasetId) return;
    setIsAnalyzing(true);
    try {
      const response = await apiRequest("/api/prediction-models/recommend-ensemble", {
        method: "POST",
        body: JSON.stringify({ datasetId, targetColumn }),
      }) as { recommendations?: EnsembleRecommendation[]; datasetAnalysis?: DatasetAnalysis };
      if (response.recommendations) {
        setEnsembleRecommendations(response.recommendations);
        setDatasetAnalysis(response.datasetAnalysis || null);
      }
    } catch (error) {
      console.error("Failed to analyze dataset:", error);
    } finally {
      setIsAnalyzing(false);
    }
  };

  // 추천 앙상블 적용
  const applyRecommendation = (rec: EnsembleRecommendation) => {
    setNewModel(prev => ({
      ...prev,
      isEnsemble: true,
      modelType: "ensemble",
      ensembleModels: rec.models,
      ensembleStrategy: rec.strategy,
      ensembleWeights: rec.weights,
      name: prev.name || rec.name,
    }));
    setIsEnsembleMode(true);
    toast({ title: "추천 앙상블 적용됨", description: rec.name });
  };

  const createModel = useMutation({
    mutationFn: async () => {
      const modelData = isEnsembleMode ? {
        ...newModel,
        modelType: "ensemble",
        isEnsemble: true,
      } : newModel;
      return apiRequest("/api/prediction-models", {
        method: "POST",
        body: JSON.stringify(modelData),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/prediction-models"] });
      setIsCreating(false);
      setIsEnsembleMode(false);
      setEnsembleRecommendations([]);
      setDatasetAnalysis(null);
      setNewModel({ 
        name: "", datasetId: "", modelType: "auto", targetColumn: "", featureColumns: [],
        isEnsemble: false, ensembleModels: [], ensembleStrategy: "weighted", ensembleWeights: {}
      });
      toast({ title: "예측 모델 생성 완료" });
    },
  });

  const trainModel = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest(`/api/prediction-models/${id}/train`, { method: "POST" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/prediction-models"] });
      toast({ title: "모델 학습 시작" });
    },
    onError: (error: Error & { code?: string }) => {
      if (error.message?.includes("PYTHON_STATS_UNAVAILABLE") || error.message?.includes("예측 분석 서비스")) {
        toast({ 
          title: "Python Stats API 사용 불가", 
          description: "예측 분석 서비스가 응답하지 않습니다. Docker의 python-stats 상태를 확인해 주세요.",
          variant: "destructive" 
        });
      } else {
        toast({ title: "학습 실패", description: error.message, variant: "destructive" });
      }
    },
  });

  const deleteModel = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest(`/api/prediction-models/${id}`, { method: "DELETE" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/prediction-models"] });
      setSelectedModel(null);
      toast({ title: "예측 모델 삭제 완료" });
    },
  });

  const selectedDataset = datasets.find(d => d.id === newModel.datasetId);
  const selectedDatasetColumns = selectedDataset?.columns || [];

  const getStatusBadge = (status?: string | null) => {
    switch (status) {
      case "ready":
        return <Badge className="bg-green-500"><CheckCircle2 className="h-3 w-3 mr-1" />학습 완료</Badge>;
      case "failed":
        return <Badge variant="destructive"><XCircle className="h-3 w-3 mr-1" />실패</Badge>;
      case "training":
        return <Badge className="bg-blue-500"><RefreshCw className="h-3 w-3 mr-1 animate-spin" />학습 중</Badge>;
      default:
        return <Badge variant="secondary">대기</Badge>;
    }
  };

  const getMetricDisplay = (metrics: Record<string, number> | null) => {
    if (!metrics) return null;
    
    const metricCards: Array<{ label: string; value: string; key: string }> = [];
    
    const isPercent = (v: number) => Math.abs(v) <= 1.0;
    const fmtPct = (v: number) => isPercent(v) ? `${(v * 100).toFixed(2)}%` : `${v.toFixed(2)}%`;
    
    if (metrics.accuracy !== undefined) {
      metricCards.push({ key: 'accuracy', label: 'Accuracy', value: fmtPct(metrics.accuracy) });
    }
    if (metrics.mape !== undefined) {
      metricCards.push({ key: 'mape', label: 'MAPE', value: fmtPct(metrics.mape) });
    }
    if (metrics.rmse !== undefined) {
      metricCards.push({ key: 'rmse', label: 'RMSE', value: metrics.rmse.toFixed(2) });
    }
    if (metrics.mae !== undefined) {
      metricCards.push({ key: 'mae', label: 'MAE', value: metrics.mae.toFixed(2) });
    }
    if (metrics.r2 !== undefined) {
      metricCards.push({ key: 'r2', label: 'R² Score', value: fmtPct(metrics.r2) });
    }
    if (metrics.f1_score !== undefined) {
      metricCards.push({ key: 'f1', label: 'F1 Score', value: fmtPct(metrics.f1_score) });
    }
    if (metrics.precision !== undefined) {
      metricCards.push({ key: 'precision', label: 'Precision', value: fmtPct(metrics.precision) });
    }
    if (metrics.recall !== undefined) {
      metricCards.push({ key: 'recall', label: 'Recall', value: fmtPct(metrics.recall) });
    }
    if (metrics.aic !== undefined) {
      metricCards.push({ key: 'aic', label: 'AIC', value: metrics.aic.toFixed(1) });
    }
    if (metrics.bic !== undefined) {
      metricCards.push({ key: 'bic', label: 'BIC', value: metrics.bic.toFixed(1) });
    }
    
    if (metricCards.length === 0) return null;
    
    return (
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-4">
        {metricCards.map(({ key, label, value }) => (
          <Card key={key}>
            <CardContent className="pt-4 text-center">
              <p className="text-2xl font-bold" data-testid={`text-metric-${key}`}>{value}</p>
              <p className="text-xs text-muted-foreground">{label}</p>
            </CardContent>
          </Card>
        ))}
      </div>
    );
  };

  const renderPredictionChart = (predictions: unknown) => {
    if (!predictions || !Array.isArray(predictions) || predictions.length === 0) return null;
    
    const firstItem = predictions[0] as Record<string, unknown>;
    const xKey = firstItem.date !== undefined ? "date" : "index";
    const hasActual = firstItem.actual !== undefined;
    const hasUpper = firstItem.upper !== undefined;
    
    return (
      <ResponsiveContainer width="100%" height={300}>
        <ComposedChart data={predictions}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey={xKey} tick={{ fontSize: 12 }} />
          <YAxis tick={{ fontSize: 12 }} />
          <Tooltip />
          <Legend />
          {hasActual && (
            <Line type="monotone" dataKey="actual" stroke="#8884d8" name="실제값" dot={predictions.length < 100} />
          )}
          <Line type="monotone" dataKey="predicted" stroke="#82ca9d" name="예측값" strokeDasharray={hasActual ? "5 5" : undefined} dot={predictions.length < 100} />
          {hasUpper && (
            <Area type="monotone" dataKey="upper" stackId="1" stroke="none" fill="#82ca9d" fillOpacity={0.1} name="상한" />
          )}
          {hasUpper && (
            <Area type="monotone" dataKey="lower" stackId="2" stroke="none" fill="#82ca9d" fillOpacity={0.1} name="하한" />
          )}
        </ComposedChart>
      </ResponsiveContainer>
    );
  };

  // 이상치 탐지 결과 시각화
  const renderAnomalyChart = (predictions: unknown, metrics: Record<string, number> | null) => {
    if (!predictions || !Array.isArray(predictions)) return null;
    
    const anomalyData = predictions.map((d: Record<string, unknown>, idx) => ({
      index: idx,
      value: d.value as number || 0,
      score: d.anomaly_score as number || 0,
      isAnomaly: d.is_anomaly as boolean || false,
    }));
    
    const anomalyCount = anomalyData.filter(d => d.isAnomaly).length;
    const normalCount = anomalyData.length - anomalyCount;
    
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card>
            <CardContent className="pt-4 text-center">
              <p className="text-2xl font-bold text-red-500">{anomalyCount}</p>
              <p className="text-xs text-muted-foreground">이상치 개수</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4 text-center">
              <p className="text-2xl font-bold text-green-500">{normalCount}</p>
              <p className="text-xs text-muted-foreground">정상 데이터</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4 text-center">
              <p className="text-2xl font-bold">{((anomalyCount / anomalyData.length) * 100).toFixed(1)}%</p>
              <p className="text-xs text-muted-foreground">이상치 비율</p>
            </CardContent>
          </Card>
          {metrics?.threshold !== undefined && (
            <Card>
              <CardContent className="pt-4 text-center">
                <p className="text-2xl font-bold">{metrics.threshold.toFixed(3)}</p>
                <p className="text-xs text-muted-foreground">임계값</p>
              </CardContent>
            </Card>
          )}
        </div>
        
        <div className="grid md:grid-cols-2 gap-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">이상치 점수 분포</CardTitle>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={250}>
                <ScatterChart>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="index" name="인덱스" tick={{ fontSize: 10 }} />
                  <YAxis dataKey="score" name="이상치 점수" tick={{ fontSize: 10 }} />
                  <Tooltip cursor={{ strokeDasharray: '3 3' }} />
                  <Scatter name="데이터" data={anomalyData}>
                    {anomalyData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.isAnomaly ? "#ef4444" : "#22c55e"} />
                    ))}
                  </Scatter>
                </ScatterChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
          
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">이상치 분포</CardTitle>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={250}>
                <PieChart>
                  <Pie
                    data={[
                      { name: '정상', value: normalCount, fill: '#22c55e' },
                      { name: '이상치', value: anomalyCount, fill: '#ef4444' },
                    ]}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    outerRadius={80}
                    label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                  />
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  };

  // 클러스터링 결과 시각화
  const renderClusteringChart = (predictions: unknown, metrics: Record<string, number> | null) => {
    if (!predictions || !Array.isArray(predictions)) return null;
    
    const clusterColors = ['#8884d8', '#82ca9d', '#ffc658', '#ff7300', '#0088fe', '#00C49F', '#FFBB28', '#FF8042'];
    
    const clusterData = predictions.map((d: Record<string, unknown>, idx) => ({
      index: idx,
      x: d.x as number || d.feature1 as number || 0,
      y: d.y as number || d.feature2 as number || 0,
      cluster: d.cluster as number || 0,
    }));
    
    const clusterCounts: Record<number, number> = {};
    clusterData.forEach(d => {
      clusterCounts[d.cluster] = (clusterCounts[d.cluster] || 0) + 1;
    });
    
    const clusterDistribution = Object.entries(clusterCounts).map(([cluster, count]) => ({
      name: `클러스터 ${cluster}`,
      value: count,
      fill: clusterColors[Number(cluster) % clusterColors.length],
    }));
    
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card>
            <CardContent className="pt-4 text-center">
              <p className="text-2xl font-bold">{Object.keys(clusterCounts).length}</p>
              <p className="text-xs text-muted-foreground">클러스터 수</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4 text-center">
              <p className="text-2xl font-bold">{clusterData.length}</p>
              <p className="text-xs text-muted-foreground">총 데이터 수</p>
            </CardContent>
          </Card>
          {metrics?.silhouette !== undefined && (
            <Card>
              <CardContent className="pt-4 text-center">
                <p className="text-2xl font-bold">{metrics.silhouette.toFixed(3)}</p>
                <p className="text-xs text-muted-foreground">실루엣 점수</p>
              </CardContent>
            </Card>
          )}
          {metrics?.inertia !== undefined && (
            <Card>
              <CardContent className="pt-4 text-center">
                <p className="text-2xl font-bold">{metrics.inertia.toFixed(1)}</p>
                <p className="text-xs text-muted-foreground">Inertia</p>
              </CardContent>
            </Card>
          )}
        </div>
        
        <div className="grid md:grid-cols-2 gap-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">클러스터 분포</CardTitle>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={250}>
                <ScatterChart>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="x" name="X" tick={{ fontSize: 10 }} />
                  <YAxis dataKey="y" name="Y" tick={{ fontSize: 10 }} />
                  <Tooltip cursor={{ strokeDasharray: '3 3' }} />
                  <Scatter name="데이터" data={clusterData}>
                    {clusterData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={clusterColors[entry.cluster % clusterColors.length]} />
                    ))}
                  </Scatter>
                </ScatterChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
          
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">클러스터별 데이터 수</CardTitle>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={250}>
                <BarChart data={clusterDistribution}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Bar dataKey="value" name="데이터 수">
                    {clusterDistribution.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  };

  // 모델 카테고리 가져오기
  const getModelCategory = (modelType: string): keyof typeof MODEL_CATEGORIES => {
    const model = MODEL_TYPES.find(t => t.value === modelType);
    return (model?.category || 'prediction') as keyof typeof MODEL_CATEGORIES;
  };

  return (
    <div className="h-full flex flex-col">
      <div className="border-b p-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <TrendingUp className="h-5 w-5" />
          <h1 className="text-xl font-semibold">예측 분석</h1>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/">
            <Button variant="outline" size="sm" data-testid="link-back-chat">채팅으로 돌아가기</Button>
          </Link>
          <Dialog open={isCreating} onOpenChange={(open) => {
            setIsCreating(open);
            if (!open) {
              setIsEnsembleMode(false);
              setEnsembleRecommendations([]);
              setDatasetAnalysis(null);
            }
          }}>
            <DialogTrigger asChild>
              <Button size="sm" data-testid="button-create-model">
                <Plus className="h-4 w-4 mr-1" /> 새 예측 모델
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>새 예측 모델 생성</DialogTitle>
              </DialogHeader>
              
              {/* 모델 유형 선택: 단일 vs 앙상블 */}
              <div className="flex gap-2 mb-4">
                <Button
                  variant={!isEnsembleMode ? "default" : "outline"}
                  size="sm"
                  onClick={() => setIsEnsembleMode(false)}
                  data-testid="button-single-model"
                >
                  <TrendingUp className="h-4 w-4 mr-1" />
                  단일 모델
                </Button>
                <Button
                  variant={isEnsembleMode ? "default" : "outline"}
                  size="sm"
                  onClick={() => setIsEnsembleMode(true)}
                  data-testid="button-ensemble-model"
                >
                  <Layers className="h-4 w-4 mr-1" />
                  앙상블 모델
                </Button>
              </div>
              
              <div className="space-y-4">
                <div>
                  <Label>모델 이름</Label>
                  <Input
                    value={newModel.name}
                    onChange={(e) => setNewModel({ ...newModel, name: e.target.value })}
                    placeholder={isEnsembleMode ? "ARIMA+LSTM 앙상블 예측" : "월별 매출 예측"}
                    data-testid="input-model-name"
                  />
                </div>
                <div>
                  <Label>데이터셋</Label>
                  <div className="flex gap-2">
                    <Select 
                      value={newModel.datasetId} 
                      onValueChange={(v) => {
                        setNewModel({ ...newModel, datasetId: v, targetColumn: "", featureColumns: [] });
                        if (isEnsembleMode && v) {
                          analyzeDataset(v);
                        }
                      }}
                    >
                      <SelectTrigger data-testid="select-model-dataset" className="flex-1">
                        <SelectValue placeholder="데이터셋 선택" />
                      </SelectTrigger>
                      <SelectContent>
                        {datasets.map((d) => (
                          <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {isEnsembleMode && newModel.datasetId && (
                      <Button 
                        variant="outline" 
                        size="icon"
                        onClick={() => analyzeDataset(newModel.datasetId, newModel.targetColumn)}
                        disabled={isAnalyzing}
                        data-testid="button-analyze-dataset"
                      >
                        {isAnalyzing ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
                      </Button>
                    )}
                  </div>
                </div>
                
                {/* 앙상블 모드: 데이터 분석 결과 및 추천 */}
                {isEnsembleMode && datasetAnalysis && (
                  <Card className="bg-muted/50">
                    <CardHeader className="py-3">
                      <CardTitle className="text-sm flex items-center gap-2">
                        <BarChart3 className="h-4 w-4" />
                        데이터 분석 결과
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="py-2">
                      <div className="grid grid-cols-3 gap-2 text-xs">
                        <div className="bg-background rounded p-2">
                          <p className="text-muted-foreground">행 수</p>
                          <p className="font-bold">{datasetAnalysis.rowCount.toLocaleString()}</p>
                        </div>
                        <div className="bg-background rounded p-2">
                          <p className="text-muted-foreground">수치형 컬럼</p>
                          <p className="font-bold">{datasetAnalysis.numericColumns}</p>
                        </div>
                        <div className="bg-background rounded p-2">
                          <p className="text-muted-foreground">시계열 여부</p>
                          <p className="font-bold">{datasetAnalysis.hasTimeSeries ? "예" : "아니오"}</p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )}
                
                {/* 앙상블 추천 목록 */}
                {isEnsembleMode && ensembleRecommendations.length > 0 && (
                  <div>
                    <Label className="flex items-center gap-2">
                      <Zap className="h-4 w-4 text-yellow-500" />
                      AI 추천 앙상블 조합
                    </Label>
                    <div className="space-y-2 mt-2 max-h-48 overflow-y-auto">
                      {ensembleRecommendations.map((rec, idx) => (
                        <Card 
                          key={idx} 
                          className={`cursor-pointer hover-elevate ${
                            newModel.ensembleModels.join(',') === rec.models.join(',') ? 'ring-2 ring-primary' : ''
                          }`}
                          onClick={() => applyRecommendation(rec)}
                          data-testid={`card-recommendation-${idx}`}
                        >
                          <CardContent className="p-3">
                            <div className="flex items-center justify-between mb-1">
                              <span className="font-medium text-sm">{rec.name}</span>
                              <Badge variant="secondary" className="text-xs">
                                신뢰도 {Math.round(rec.confidence * 100)}%
                              </Badge>
                            </div>
                            <div className="flex gap-1 flex-wrap mb-2">
                              {rec.models.map((m, i) => (
                                <Badge key={i} variant="outline" className="text-xs">
                                  {MODEL_TYPES.find(t => t.value === m)?.label || m}
                                </Badge>
                              ))}
                            </div>
                            <p className="text-xs text-muted-foreground">{rec.reason}</p>
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                  </div>
                )}
                
                {/* 앙상블 모드: 모델 직접 선택 */}
                {isEnsembleMode && (
                  <>
                    <div>
                      <Label>앙상블 모델 조합 (2개 이상 선택)</Label>
                      <div className="flex flex-wrap gap-2 mt-2">
                        {MODEL_TYPES.filter(t => t.category === 'prediction').map((t) => (
                          <Badge
                            key={t.value}
                            variant={newModel.ensembleModels.includes(t.value) ? "default" : "outline"}
                            className="cursor-pointer"
                            onClick={() => {
                              const models = newModel.ensembleModels.includes(t.value)
                                ? newModel.ensembleModels.filter(m => m !== t.value)
                                : [...newModel.ensembleModels, t.value];
                              const weights: Record<string, number> = {};
                              models.forEach(m => { weights[m] = 1 / models.length; });
                              setNewModel({ ...newModel, ensembleModels: models, ensembleWeights: weights });
                            }}
                            data-testid={`badge-model-${t.value}`}
                          >
                            {t.label}
                          </Badge>
                        ))}
                      </div>
                    </div>
                    
                    <div>
                      <Label>앙상블 전략</Label>
                      <Select 
                        value={newModel.ensembleStrategy} 
                        onValueChange={(v) => setNewModel({ ...newModel, ensembleStrategy: v })}
                      >
                        <SelectTrigger data-testid="select-ensemble-strategy">
                          <SelectValue placeholder="전략 선택" />
                        </SelectTrigger>
                        <SelectContent>
                          {ENSEMBLE_STRATEGIES.map((s) => (
                            <SelectItem key={s.value} value={s.value}>
                              <div className="flex flex-col">
                                <span className="font-medium">{s.label}</span>
                                <span className="text-xs text-muted-foreground">{s.description}</span>
                              </div>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    
                    {/* 가중치 설정 (가중 평균일 때) */}
                    {newModel.ensembleStrategy === 'weighted' && newModel.ensembleModels.length > 1 && (
                      <div>
                        <Label>모델별 가중치</Label>
                        <div className="space-y-2 mt-2">
                          {newModel.ensembleModels.map((m) => (
                            <div key={m} className="flex items-center gap-2">
                              <span className="text-sm w-24">{MODEL_TYPES.find(t => t.value === m)?.label || m}</span>
                              <Input
                                type="number"
                                min="0"
                                max="1"
                                step="0.1"
                                value={newModel.ensembleWeights[m] || 0}
                                onChange={(e) => {
                                  const val = parseFloat(e.target.value) || 0;
                                  setNewModel({
                                    ...newModel,
                                    ensembleWeights: { ...newModel.ensembleWeights, [m]: val }
                                  });
                                }}
                                className="w-20"
                                data-testid={`input-weight-${m}`}
                              />
                              <span className="text-xs text-muted-foreground">
                                ({Math.round((newModel.ensembleWeights[m] || 0) * 100)}%)
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
                
                {/* 단일 모델 모드 */}
                {!isEnsembleMode && (
                  <div>
                    <Label>모델 유형</Label>
                    <Tabs 
                      defaultValue="prediction" 
                      className="w-full"
                      onValueChange={(category) => {
                        const categoryModels = MODEL_TYPES.filter(t => t.category === category);
                        if (categoryModels.length > 0) {
                          setNewModel(prev => ({ ...prev, modelType: categoryModels[0].value }));
                        }
                      }}
                    >
                      <TabsList className="grid w-full grid-cols-5 h-8">
                        <TabsTrigger value="prediction" className="text-xs px-1" data-testid="tab-prediction">
                          <TrendingUp className="h-3 w-3 mr-0.5" />예측
                        </TabsTrigger>
                        <TabsTrigger value="anomaly" className="text-xs px-1" data-testid="tab-anomaly">
                          <AlertTriangle className="h-3 w-3 mr-0.5" />이상치
                        </TabsTrigger>
                        <TabsTrigger value="clustering" className="text-xs px-1" data-testid="tab-clustering">
                          <CircleDot className="h-3 w-3 mr-0.5" />클러스터
                        </TabsTrigger>
                        <TabsTrigger value="customer" className="text-xs px-1" data-testid="tab-customer">
                          <Target className="h-3 w-3 mr-0.5" />고객
                        </TabsTrigger>
                        <TabsTrigger value="deeplearning" className="text-xs px-1" data-testid="tab-deeplearning">
                          <Brain className="h-3 w-3 mr-0.5" />딥러닝
                        </TabsTrigger>
                      </TabsList>
                      {Object.entries(MODEL_CATEGORIES).map(([category, { label }]) => (
                        <TabsContent key={category} value={category} className="mt-2">
                          <Select value={newModel.modelType} onValueChange={(v) => setNewModel({ ...newModel, modelType: v })}>
                            <SelectTrigger data-testid="select-model-type">
                              <SelectValue placeholder={`${label} 선택`} />
                            </SelectTrigger>
                            <SelectContent>
                              {MODEL_TYPES.filter(t => t.category === category).map((t) => (
                                <SelectItem key={t.value} value={t.value}>
                                  <div className="flex flex-col">
                                    <span className="font-medium">{t.label}</span>
                                    <span className="text-xs text-muted-foreground">{t.description}</span>
                                  </div>
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </TabsContent>
                      ))}
                    </Tabs>
                  </div>
                )}
                
                {newModel.datasetId && (
                  <>
                    <div>
                      <Label>예측 대상 컬럼 (Y)</Label>
                      <Select value={newModel.targetColumn} onValueChange={(v) => setNewModel({ ...newModel, targetColumn: v })}>
                        <SelectTrigger data-testid="select-target-column">
                          <SelectValue placeholder="예측할 컬럼 선택" />
                        </SelectTrigger>
                        <SelectContent>
                          {selectedDatasetColumns.map((col) => (
                            <SelectItem key={col} value={col}>{col}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label>
                        {isTimeSeries ? "날짜 컬럼" : "특성 컬럼 (X)"}
                        {requiresDateColumn ? " - 필수" : " - 선택사항"}
                      </Label>
                      {requiresDateColumn && (
                        <p className="text-xs text-muted-foreground mb-2">
                          Prophet은 일정한 간격의 날짜 컬럼이 필요합니다.
                        </p>
                      )}
                      <Select
                        value={newModel.featureColumns[0] || "none"}
                        onValueChange={(v) => setNewModel({ ...newModel, featureColumns: v === "none" ? [] : [v] })}
                      >
                        <SelectTrigger data-testid="select-feature-columns">
                          <SelectValue placeholder={isTimeSeries ? "날짜 컬럼 선택" : "특성 컬럼 선택"} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">특성 없음 (자동 처리)</SelectItem>
                          {selectedDatasetColumns.filter(c => c !== newModel.targetColumn).map((col) => (
                            <SelectItem key={col} value={col}>{col}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </>
                )}
              </div>
              <DialogFooter>
                <Button 
                  onClick={() => createModel.mutate()} 
                  disabled={
                    !newModel.name || 
                    !newModel.datasetId || 
                    !newModel.targetColumn ||
                    (requiresDateColumn && newModel.featureColumns.length === 0) ||
                    (isEnsembleMode && newModel.ensembleModels.length < 2)
                  } 
                  data-testid="button-confirm-create"
                >
                  {isEnsembleMode ? (
                    <>
                      <Layers className="h-4 w-4 mr-1" />
                      앙상블 모델 생성
                    </>
                  ) : (
                    "생성"
                  )}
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
              <p className="text-sm text-muted-foreground mb-3">예측 모델 목록</p>
              {isLoading ? (
                <p className="text-sm text-muted-foreground">로딩 중...</p>
              ) : models.length === 0 ? (
                <p className="text-sm text-muted-foreground">예측 모델이 없습니다</p>
              ) : (
                models.map((model) => (
                  <Card
                    key={model.id}
                    className={`cursor-pointer hover-elevate ${selectedModel?.id === model.id ? "ring-2 ring-primary" : ""}`}
                    onClick={() => setSelectedModel(model)}
                    data-testid={`card-model-${model.id}`}
                  >
                    <CardContent className="p-3">
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-medium truncate">{model.name}</span>
                        {model.isEnsemble && (
                          <Badge variant="secondary" className="text-xs">
                            <Layers className="h-3 w-3 mr-0.5" />앙상블
                          </Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground mb-2">
                        {model.isEnsemble ? (
                          <>
                            <Layers className="h-3 w-3" />
                            {(model.ensembleModels as string[] || []).map(m => 
                              MODEL_TYPES.find(t => t.value === m)?.label || m
                            ).join(' + ')}
                          </>
                        ) : (
                          <>
                            {(() => {
                              const cat = getModelCategory(model.modelType);
                              const Icon = MODEL_CATEGORIES[cat].icon;
                              return <Icon className="h-3 w-3" />;
                            })()}
                            {MODEL_TYPES.find(t => t.value === model.modelType)?.label || model.modelType}
                          </>
                        )}
                      </div>
                      {getStatusBadge(model.status)}
                    </CardContent>
                  </Card>
                ))
              )}
            </div>
          </ScrollArea>
        </div>

        <div className="flex-1 overflow-auto p-4">
          {selectedModel ? (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold">{selectedModel.name}</h2>
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Target className="h-4 w-4" />
                    예측 대상: {selectedModel.targetColumn}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    onClick={() => trainModel.mutate(selectedModel.id)}
                    disabled={selectedModel.status === "training"}
                    data-testid="button-train-model"
                  >
                    <Play className="h-4 w-4 mr-1" />
                    {selectedModel.status === "training" ? "학습 중..." : "학습 시작"}
                  </Button>
                  <Button variant="destructive" size="sm" onClick={() => deleteModel.mutate(selectedModel.id)} data-testid="button-delete-model">
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              <Card>
                <CardHeader>
                  <CardTitle className="text-sm flex items-center gap-2">
                    {selectedModel.isEnsemble ? <Layers className="h-4 w-4" /> : <Brain className="h-4 w-4" />}
                    {selectedModel.isEnsemble ? "앙상블 모델 정보" : "모델 정보"}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <p className="text-sm text-muted-foreground">모델 유형</p>
                      <p className="font-medium" data-testid="text-model-type">
                        {selectedModel.isEnsemble 
                          ? `앙상블 (${selectedModel.ensembleStrategy || 'weighted'})`
                          : MODEL_TYPES.find(t => t.value === selectedModel.modelType)?.label || selectedModel.modelType}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm text-muted-foreground">상태</p>
                      {getStatusBadge(selectedModel.status)}
                    </div>
                    <div>
                      <p className="text-sm text-muted-foreground">예측 대상</p>
                      <p className="font-medium">{selectedModel.targetColumn}</p>
                    </div>
                    <div>
                      <p className="text-sm text-muted-foreground">특성 컬럼</p>
                      <p className="font-medium">
                        {selectedModel.featureColumns?.length ? selectedModel.featureColumns.join(", ") : "시계열 (없음)"}
                      </p>
                    </div>
                    {selectedModel.isEnsemble && (
                      <>
                        <div className="col-span-2">
                          <p className="text-sm text-muted-foreground">앙상블 모델 조합</p>
                          <div className="flex flex-wrap gap-1 mt-1">
                            {(selectedModel.ensembleModels as string[] || []).map((m, i) => (
                              <Badge key={i} variant="outline">
                                {MODEL_TYPES.find(t => t.value === m)?.label || m}
                              </Badge>
                            ))}
                          </div>
                        </div>
                        <div>
                          <p className="text-sm text-muted-foreground">앙상블 전략</p>
                          <p className="font-medium">
                            {ENSEMBLE_STRATEGIES.find(s => s.value === selectedModel.ensembleStrategy)?.label || selectedModel.ensembleStrategy}
                          </p>
                        </div>
                        {selectedModel.ensembleWeights && Object.keys(selectedModel.ensembleWeights as object).length > 0 && (
                          <div>
                            <p className="text-sm text-muted-foreground">가중치</p>
                            <div className="flex flex-wrap gap-1 mt-1">
                              {Object.entries(selectedModel.ensembleWeights as Record<string, number>).map(([m, w]) => (
                                <Badge key={m} variant="secondary" className="text-xs">
                                  {MODEL_TYPES.find(t => t.value === m)?.label || m}: {Math.round(w * 100)}%
                                </Badge>
                              ))}
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </CardContent>
              </Card>
              
              {/* 앙상블 모델 개별 결과 비교 */}
              {selectedModel.isEnsemble && !!selectedModel.ensembleResults && selectedModel.status === "ready" && (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm flex items-center gap-2">
                      <BarChart3 className="h-4 w-4" />
                      개별 모델 vs 앙상블 성능 비교
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    {(() => {
                      const results = selectedModel.ensembleResults as {
                        individual: Record<string, { status: string; metrics?: Record<string, number> }>;
                        strategy: string;
                        modelCount: number;
                      };
                      const ensembleMetrics = selectedModel.metrics as Record<string, number>;
                      
                      const comparisonData = [
                        ...Object.entries(results.individual || {})
                          .filter(([, r]) => r.status === 'success' && r.metrics)
                          .map(([model, r]) => ({
                            name: MODEL_TYPES.find(t => t.value === model)?.label || model,
                            MAPE: ((r.metrics?.mape || 0) * 100).toFixed(2),
                            RMSE: r.metrics?.rmse?.toFixed(1) || '0',
                            R2: ((r.metrics?.r2 || 0) * 100).toFixed(1),
                            type: 'individual',
                          })),
                        {
                          name: '앙상블',
                          MAPE: ((ensembleMetrics?.mape || 0) * 100).toFixed(2),
                          RMSE: ensembleMetrics?.rmse?.toFixed(1) || '0',
                          R2: ((ensembleMetrics?.r2 || 0) * 100).toFixed(1),
                          type: 'ensemble',
                        },
                      ];
                      
                      return (
                        <div className="space-y-4">
                          <div className="grid grid-cols-3 gap-4 mb-4">
                            {comparisonData.map((d, i) => (
                              <Card key={i} className={d.type === 'ensemble' ? 'ring-2 ring-primary' : ''}>
                                <CardContent className="pt-4">
                                  <div className="text-center">
                                    <p className="font-medium mb-2">{d.name}</p>
                                    <div className="grid grid-cols-3 gap-2 text-xs">
                                      <div>
                                        <p className="text-muted-foreground">MAPE</p>
                                        <p className="font-bold">{d.MAPE}%</p>
                                      </div>
                                      <div>
                                        <p className="text-muted-foreground">RMSE</p>
                                        <p className="font-bold">{d.RMSE}</p>
                                      </div>
                                      <div>
                                        <p className="text-muted-foreground">R²</p>
                                        <p className="font-bold">{d.R2}%</p>
                                      </div>
                                    </div>
                                  </div>
                                </CardContent>
                              </Card>
                            ))}
                          </div>
                          
                          <ResponsiveContainer width="100%" height={200}>
                            <BarChart data={comparisonData}>
                              <CartesianGrid strokeDasharray="3 3" />
                              <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                              <YAxis tick={{ fontSize: 11 }} />
                              <Tooltip />
                              <Legend />
                              <Bar dataKey="R2" name="R² (%)" fill="#22c55e">
                                {comparisonData.map((entry, index) => (
                                  <Cell key={`cell-${index}`} fill={entry.type === 'ensemble' ? '#3b82f6' : '#22c55e'} />
                                ))}
                              </Bar>
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      );
                    })()}
                  </CardContent>
                </Card>
              )}

              {selectedModel.status === "training" && (
                <Card>
                  <CardContent className="pt-6">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-sm">
                        <span>모델 학습 중...</span>
                        <RefreshCw className="h-4 w-4 animate-spin" />
                      </div>
                      <Progress value={50} />
                    </div>
                  </CardContent>
                </Card>
              )}

              {selectedModel.status === "failed" && (
                <Card className="border-destructive">
                  <CardHeader>
                    <CardTitle className="text-sm flex items-center gap-2 text-destructive">
                      <XCircle className="h-4 w-4" />
                      학습 실패
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-sm text-muted-foreground">
                      {(selectedModel as { errorMessage?: string }).errorMessage || 
                        "모델 학습에 실패했습니다. Python Stats API 서비스가 실행 중인지 확인해주세요."}
                    </p>
                    <Button 
                      size="sm" 
                      variant="outline" 
                      className="mt-3"
                      onClick={() => trainModel.mutate(selectedModel.id)}
                      data-testid="button-retry-train"
                    >
                      <RefreshCw className="h-4 w-4 mr-1" /> 다시 시도
                    </Button>
                  </CardContent>
                </Card>
              )}

              {/* 모델 카테고리에 따른 결과 표시 */}
              {(() => {
                const category = getModelCategory(selectedModel.modelType);
                const metrics = selectedModel.metrics as Record<string, number> | null;
                const predictions = selectedModel.predictions as unknown[] | null;
                
                if (category === 'anomaly') {
                  // 이상치 탐지 결과
                  return (
                    <>
                      {predictions && Array.isArray(predictions) && predictions.length > 0 && (
                        <Card>
                          <CardHeader>
                            <CardTitle className="text-sm flex items-center gap-2">
                              <AlertTriangle className="h-4 w-4" />
                              이상치 탐지 결과
                            </CardTitle>
                            <CardDescription>데이터에서 감지된 이상치를 시각화합니다</CardDescription>
                          </CardHeader>
                          <CardContent>
                            {renderAnomalyChart(predictions, metrics)}
                          </CardContent>
                        </Card>
                      )}
                    </>
                  );
                } else if (category === 'clustering') {
                  // 클러스터링 결과
                  return (
                    <>
                      {predictions && Array.isArray(predictions) && predictions.length > 0 && (
                        <Card>
                          <CardHeader>
                            <CardTitle className="text-sm flex items-center gap-2">
                              <CircleDot className="h-4 w-4" />
                              클러스터링 결과
                            </CardTitle>
                            <CardDescription>데이터 그룹화 결과를 시각화합니다</CardDescription>
                          </CardHeader>
                          <CardContent>
                            {renderClusteringChart(predictions, metrics)}
                          </CardContent>
                        </Card>
                      )}
                    </>
                  );
                } else {
                  // 예측 모델 (기본)
                  return (
                    <>
                      {metrics != null && typeof metrics === 'object' && (
                        <Card>
                          <CardHeader>
                            <CardTitle className="text-sm flex items-center gap-2">
                              <BarChart3 className="h-4 w-4" />
                              모델 성능 지표
                            </CardTitle>
                          </CardHeader>
                          <CardContent>
                            {getMetricDisplay(metrics)}
                          </CardContent>
                        </Card>
                      )}

                      {predictions != null && Array.isArray(predictions) && (
                        <Card>
                          <CardHeader>
                            <CardTitle className="text-sm flex items-center gap-2">
                              <TrendingUp className="h-4 w-4" />
                              예측 결과
                            </CardTitle>
                            <CardDescription>실제값과 예측값 비교</CardDescription>
                          </CardHeader>
                          <CardContent>
                            {renderPredictionChart(predictions)}
                          </CardContent>
                        </Card>
                      )}
                    </>
                  );
                }
              })()}
            </div>
          ) : (
            <div className="h-full flex items-center justify-center text-muted-foreground">
              <div className="text-center max-w-md">
                <div className="flex justify-center gap-4 mb-6">
                  <TrendingUp className="h-12 w-12 opacity-30" />
                  <AlertTriangle className="h-12 w-12 opacity-30" />
                  <CircleDot className="h-12 w-12 opacity-30" />
                </div>
                <p className="text-lg font-medium mb-2">예측 분석 모델을 선택하세요</p>
                <div className="text-sm space-y-1">
                  <p><strong>예측 모델:</strong> AutoML, ARIMA, XGBoost, LightGBM, Random Forest 등</p>
                  <p><strong>이상치 탐지:</strong> Isolation Forest, LOF, One-Class SVM, AutoEncoder</p>
                  <p><strong>클러스터링:</strong> K-Means, DBSCAN, Hierarchical</p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
