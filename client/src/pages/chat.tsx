import type { RecommendationSelection } from "@/contexts/chat-input-context";
import { analysisExecutionUnavailableEventSchema } from "@shared/analysis-contracts";
import { useState, useRef, useEffect, useCallback } from "react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ChatMessage } from "@/components/chat-message";
import { ChatInput } from "@/components/chat-input";
import { DataVisualization } from "@/components/data-visualization";
import { AnalyticsResultView } from "@/components/analytics-result-view";
import { BasicAnalysisResult } from "@/components/basic-analysis-result";
import { PythonVisualization } from "@/components/python-visualization";
import { ChiSquareHeatmap, isChiSquareHeatmapData } from "@/components/chi-square-heatmap";
import { TimeseriesDecomposeChart, TimeseriesForecastChart } from "@/components/timeseries-chart";
import { KeywordAnalysisChart } from "@/components/keyword-analysis-chart";
import { NlpAnalysisChart } from "@/components/nlp-analysis-chart";
import { FeatureImportanceChart } from "@/components/feature-importance-chart";
import { DataQualityChart } from "@/components/data-quality-chart";
import { SchemaBrowser } from "@/components/schema-browser";
import { CitationDisplay } from "@/components/citation-display";
import { DocumentGeneration } from "@/components/document-generation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BarChart3, Brain, MessageSquare, Download, Sparkles, Loader2, TrendingUp, FileText, Database, FileEdit, Heart, AlertTriangle, Columns, Languages, FilePlus, Code, ChevronDown, ChevronRight, Shield, Copy, Check, ClipboardList, SquareCheckBig } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import { useQuery, useMutation } from "@tanstack/react-query";
import type { AnalysisDataset } from "@shared/schema";
import { classifyIntent, type IntentType, getSystemPromptForIntent } from "@/lib/keyword-intent";
import { useToast } from "@/hooks/use-toast";
import { useAssistantMode } from "@/contexts/assistant-mode-context";
import { ASSISTANT_MODES, type AssistantMode } from "@shared/assistant-modes";
import { apiRequest, queryClient, safeJsonParse } from "@/lib/queryClient";
import { useAnalysisProgress } from "@/contexts/analysis-progress-context";
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from "@/components/ui/collapsible";

// 문서 작성 인텐트 감지
function isDocumentGenerationIntent(message: string): boolean {
  // EDA 보고서 요청은 문서 작성 도우미가 아닌 채팅에서 처리
  const edaExclusionPatterns = [
    /eda\s*(보고서|리포트|분석)/i,
    /탐색적\s*(데이터\s*)?분석/i,
    /데이터\s*(탐색|품질|현황)/i,
    /컬럼\s*분석/i,
    /변수\s*분석/i,
  ];
  if (edaExclusionPatterns.some(p => p.test(message))) {
    return false;
  }
  
  const patterns = [
    /문서\s*(작성|생성|만들|쓰기)/i,
    /보고서\s*(작성|생성|만들)/i,
    /기안서?\s*(작성|생성|만들)/i,
    /(회의록|제안서|계획서)\s*(작성|생성|만들)?/i,
    /템플릿으로?\s*(문서|보고서)/i,
    /문서\s*도우미/i,
  ];
  return patterns.some(p => p.test(message));
}

// 턴바이턴 슬롯 수집 질문 생성
function generateSlotTurnQuestion(
  slotLabelKo: string,
  slotDescriptionKo: string,
  turnIndex: number,
  totalTurns: number,
  analysisTypeKo: string,
  slotMultiple?: boolean
): string {
  const progress = totalTurns > 1 ? ` (${turnIndex + 1}/${totalTurns})` : '';
  const multipleHint = slotMultiple ? ' 여러 개 선택 가능합니다.' : '';
  return `**${analysisTypeKo}** 분석을 위해 **${slotLabelKo}**${progress}을(를) 선택해 주세요.${multipleHint}\n\n${slotDescriptionKo}`;
}

// LLM 응답에서 시스템 지시사항 제거 (사용자 친화적인 메시지 표시)
function cleanMessageContent(text: string): string {
  let cleaned = text;
  
  // 1. "**역할 지시**: ..." 패턴 제거 (전체 문장)
  cleaned = cleaned.replace(/\*\*역할 지시\*\*:.*?(?=\n\n|\n###|$)/gs, '');
  
  // 2. "**엄격한 역할**: ..." 패턴 제거
  cleaned = cleaned.replace(/\*\*엄격한 역할.*?\*\*:.*?(?=\n\n|\n###|$)/gs, '');
  
  // 3. "### 자연스러운 답변 :" 헤더 제거
  cleaned = cleaned.replace(/###\s*자연스러운 답변\s*:\s*/g, '');
  
  // 4. 연속된 빈 줄을 하나로 압축
  cleaned = cleaned.replace(/\n\s*\n\s*\n/g, '\n\n');
  
  // 5. 앞뒤 공백 제거
  cleaned = cleaned.trim();
  
  return cleaned;
}

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  visualization?: {
    title: string;
    data: { label: string; value: number }[];
    type: "bar" | "line" | "scatter";
  };
  intentType?: 'statistics' | 'inference' | 'general' | 'attachment_summary' | 'sas_viya' | 'list_documents' | 'list_datasets' | 'keyword_analysis' | 'feature_importance' | 'data_quality' | 'schema_browser' | 'document_generation';
  isRecommendationResult?: boolean;
  pipelineName?: string;
  pipelineSources?: string[];
  privateConversation?: true;
  modelUsed?: string;
  analysisResult?: any;
  visualizationOptions?: Array<{ label: string; type: string }>;
  suggestAnalytics?: {
    datasetId: string;
    analysisTypes: string[];
    reason: string;
  };
  datasetId?: string;
  sources?: Array<{
    filename: string;
    fileType: string;
    category?: string;
    chunkIndex: number;
    similarity: number;
    isKnowledgeBase: boolean;
  }>;
  sasResult?: {
    html: string;
    model: string;
    duration?: number;
  };
  heatmapData?: any;
  timeseriesDecompose?: {
    dates: string[];
    original: number[];
    trend: number[];
    seasonal: number[];
    residual: number[];
    period?: number;
    title: string;
  };
  timeseriesForecast?: {
    historical: Array<{ date: string; value: number }>;
    forecast: Array<{ date: string; value: number }>;
    confidence: Array<{ date: string; lower: number; upper: number }> | null;
    model: string;
    title: string;
  };
  columnError?: {
    invalidColumns: string[];
    availableColumns: string[];
    suggestedMappings?: Record<string, string[]>;
    originalQuestion?: string;
  };
  slotRequest?: {
    analysisType: string;
    analysisTypeKo: string;
    missingSlots: Array<{
      key: string;
      labelKo: string;
      descriptionKo: string;
      dataType: 'numeric' | 'categorical' | 'datetime' | 'any';
      multiple?: boolean;
    }>;
    candidateColumns: Record<string, Array<{
      name: string;
      dataType: string;
      sampleValues?: string[];
      recommended?: boolean;
      recommendReason?: string;
    }>>;
    prompt: string;
    datasetId?: string;
    originalQuery: string;
  };
  slotTurnContext?: {
    slotKey: string;
    slotLabelKo: string;
    slotDescriptionKo: string;
    slotDataType: 'numeric' | 'categorical' | 'datetime' | 'any';
    slotMultiple?: boolean;
    candidates: Array<{
      name: string;
      dataType: string;
      sampleValues?: string[];
      recommended?: boolean;
    }>;
    turnIndex: number;
    totalTurns: number;
    analysisTypeKo: string;
  };
  dateRangeRequest?: {
    datasetId: string;
    datasetName: string;
    aggregationType: 'monthly' | 'weekly' | 'daily' | 'hourly' | 'weekday';
    dateColumn: string;
    minDate: string;
    maxDate: string;
    totalDays: number;
    prompt: string;
    originalQuery: string;
  };
  citations?: Array<{
    id: string;
    documentName: string;
    chunkIndex: number;
    totalChunks: number;
    similarity: number;
    snippet: string;
    category?: string;
    fileType?: string;
    fileUrl?: string;
  }>;
  sqlPreview?: {
    sql: string;
    sanitizedSql: string;
    tableName: string;
    description: string;
    valid: boolean;
    warnings: string[];
    metrics: {
      hasLimit: boolean;
      estimatedComplexity: 'low' | 'medium' | 'high';
      subqueryDepth: number;
      joinCount: number;
    };
  };
}

// 분석 타입별 아이콘 및 라벨
const getIntentBadge = (intentType?: string) => {
  switch (intentType) {
    case 'statistics':
      return {
        icon: BarChart3,
        label: '통계 분석',
        variant: 'default' as const,
      };
    case 'inference':
      return {
        icon: Brain,
        label: '추론 분석',
        variant: 'secondary' as const,
      };
    case 'attachment_summary':
      return {
        icon: MessageSquare,
        label: '첨부 파일',
        variant: 'secondary' as const,
      };
    case 'list_documents':
      return {
        icon: FileText,
        label: '지식 문서',
        variant: 'outline' as const,
      };
    case 'list_datasets':
      return {
        icon: Database,
        label: '분석 데이터',
        variant: 'outline' as const,
      };
    case 'keyword_analysis':
      return {
        icon: FileText,
        label: '키워드 분석',
        variant: 'default' as const,
      };
    case 'feature_importance':
      return {
        icon: TrendingUp,
        label: '변수 중요도',
        variant: 'default' as const,
      };
    case 'general':
      return {
        icon: MessageSquare,
        label: '일반 대화',
        variant: 'outline' as const,
      };
    case 'document_generation':
      return {
        icon: FilePlus,
        label: '문서 작성',
        variant: 'default' as const,
      };
    default:
      return null;
  }
};

interface ChatPageProps {
  modelStatus: "online" | "offline";
  messages: Message[];
  onUpdateMessages: (messagesOrUpdater: Message[] | ((prev: Message[]) => Message[])) => void;
  conversationId: string;
  uploadedFiles: { id: string; name: string; status: string; progress: number; chunks?: number }[];
  visitorName?: string;
  onLoginFlow?: (message: string) => Promise<boolean>;
  historyHeaders?: Record<string, string>;
  historyPending?: boolean;
}

// 비서 모드별 아이콘 컴포넌트
const getModeIcon = (mode: AssistantMode) => {
  switch (mode) {
    case 'work_assistant':
      return <FileEdit className="h-4 w-4" />;
    case 'counseling_assistant':
      return <Heart className="h-4 w-4" />;
    case 'english_assistant':
      return <Languages className="h-4 w-4" />;
    case 'sr_assistant':
    default:
      return <Brain className="h-4 w-4" />;
  }
};

function SqlPreviewBlock({ sqlPreview }: { sqlPreview: NonNullable<Message['sqlPreview']> }) {
  const [isOpen, setIsOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(sqlPreview.sanitizedSql || sqlPreview.sql);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const complexityColor = sqlPreview.metrics.estimatedComplexity === 'high'
    ? 'text-red-500'
    : sqlPreview.metrics.estimatedComplexity === 'medium'
    ? 'text-amber-500'
    : 'text-green-500';

  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen}>
      <CollapsibleTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="gap-2 text-muted-foreground"
          data-testid="button-toggle-sql-preview"
        >
          <Code className="h-4 w-4" />
          <span>SQL 미리보기</span>
          {isOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
          {sqlPreview.valid ? (
            <Badge variant="outline" className="text-xs gap-1">
              <Shield className="h-3 w-3 text-green-500" />
              검증 통과
            </Badge>
          ) : (
            <Badge variant="destructive" className="text-xs">
              검증 실패
            </Badge>
          )}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mt-2 rounded-md border bg-muted/50 dark:bg-muted/20">
          <div className="flex items-center justify-between gap-2 px-3 py-2 border-b">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-xs text-muted-foreground">
                테이블: <span className="font-mono font-medium">{sqlPreview.tableName}</span>
              </span>
              <span className={`text-xs ${complexityColor}`}>
                복잡도: {sqlPreview.metrics.estimatedComplexity}
              </span>
              {sqlPreview.metrics.joinCount > 0 && (
                <span className="text-xs text-muted-foreground">
                  JOIN: {sqlPreview.metrics.joinCount}
                </span>
              )}
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={handleCopy}
              data-testid="button-copy-sql"
            >
              {copied ? <Check className="h-3 w-3 text-green-500" /> : <Copy className="h-3 w-3" />}
            </Button>
          </div>
          <pre className="p-3 text-sm font-mono overflow-x-auto whitespace-pre-wrap break-all" data-testid="text-sql-preview">
            {sqlPreview.sanitizedSql || sqlPreview.sql}
          </pre>
          {sqlPreview.warnings.length > 0 && (
            <div className="px-3 pb-3 space-y-1">
              {sqlPreview.warnings.map((warning, idx) => (
                <div key={idx} className="flex items-start gap-2 text-xs text-amber-600 dark:text-amber-400">
                  <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" />
                  <span>{warning}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

// ─── 턴바이턴 슬롯 수집 UI 컴포넌트 ───────────────────────────────────────────
interface SlotTurnUIProps {
  slotTurnContext: {
    slotKey: string;
    slotLabelKo: string;
    slotDescriptionKo: string;
    slotDataType: 'numeric' | 'categorical' | 'datetime' | 'any';
    slotMultiple?: boolean;
    candidates: Array<{ name: string; dataType: string; sampleValues?: string[]; recommended?: boolean }>;
    turnIndex: number;
    totalTurns: number;
    analysisTypeKo: string;
  };
  isActive: boolean;
  multipleSelections: string[];
  onAnswer: (value: string | string[]) => void;
  onToggleMultiple: (colName: string) => void;
  onConfirmMultiple: () => void;
}

function SlotTurnUI({ slotTurnContext, isActive, multipleSelections, onAnswer, onToggleMultiple, onConfirmMultiple }: SlotTurnUIProps) {
  const { slotKey, slotLabelKo, slotDataType, slotMultiple, candidates, turnIndex, totalTurns } = slotTurnContext;
  const recommended = candidates.filter(c => c.recommended);
  const others = candidates.filter(c => !c.recommended);
  const dataTypeLabel = slotDataType === 'numeric' ? '수치형' : slotDataType === 'categorical' ? '범주형' : slotDataType === 'datetime' ? '날짜형' : '모든 타입';

  if (!isActive) {
    return null;
  }

  return (
    <div className="mt-3 px-1" data-testid="slot-turn-ui">
      {/* 진행 표시 */}
      {totalTurns > 1 && (
        <div className="flex items-center gap-1.5 mb-3">
          {Array.from({ length: totalTurns }).map((_, i) => (
            <div
              key={i}
              className={`h-1.5 rounded-full transition-all ${
                i < turnIndex ? 'w-5 bg-green-500' : i === turnIndex ? 'w-8 bg-blue-500' : 'w-5 bg-muted'
              }`}
            />
          ))}
          <span className="text-xs text-muted-foreground ml-1">{turnIndex + 1} / {totalTurns}</span>
        </div>
      )}

      {/* 타입 배지 */}
      <div className="flex items-center gap-2 mb-2">
        <Columns className="h-3.5 w-3.5 text-blue-500 shrink-0" />
        <span className="text-xs text-muted-foreground">{slotLabelKo}</span>
        <Badge variant="outline" className="text-xs px-1.5 py-0">{dataTypeLabel}</Badge>
        {slotMultiple && <Badge variant="outline" className="text-xs px-1.5 py-0 text-blue-600 border-blue-300">복수 선택</Badge>}
      </div>

      {/* 추천 컬럼 버튼들 */}
      {recommended.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-2">
          {recommended.slice(0, 8).map((col) => {
            const isSelected = slotMultiple && multipleSelections.includes(col.name);
            return (
              <Button
                key={col.name}
                variant={isSelected ? 'default' : 'outline'}
                size="sm"
                className="h-7 text-xs gap-1"
                onClick={() => slotMultiple ? onToggleMultiple(col.name) : onAnswer(col.name)}
                data-testid={`button-slot-turn-${slotKey}-${col.name}`}
              >
                <Columns className="h-3 w-3" />
                {col.name}
                {col.sampleValues && col.sampleValues.length > 0 && (
                  <span className="text-muted-foreground font-normal">
                    ({col.sampleValues[0]})
                  </span>
                )}
              </Button>
            );
          })}
        </div>
      )}

      {/* 다른 컬럼 (접기) */}
      {others.length > 0 && (
        <details className="mb-2">
          <summary className="cursor-pointer text-xs text-muted-foreground hover-elevate rounded px-1 py-0.5 inline-block">
            다른 컬럼 보기 ({others.length}개)
          </summary>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {others.map((col) => {
              const isSelected = slotMultiple && multipleSelections.includes(col.name);
              return (
                <Button
                  key={col.name}
                  variant={isSelected ? 'secondary' : 'ghost'}
                  size="sm"
                  className="h-6 text-xs font-mono"
                  onClick={() => slotMultiple ? onToggleMultiple(col.name) : onAnswer(col.name)}
                >
                  {col.name}
                </Button>
              );
            })}
          </div>
        </details>
      )}

      {/* 복수 선택 확인 버튼 */}
      {slotMultiple && multipleSelections.length > 0 && (
        <div className="flex items-center gap-2 mt-2">
          <span className="text-xs text-muted-foreground">선택됨: {multipleSelections.join(', ')}</span>
          <Button
            size="sm"
            className="h-7 text-xs"
            onClick={onConfirmMultiple}
            data-testid="button-slot-multiple-confirm"
          >
            선택 완료 ({multipleSelections.length}개)
          </Button>
        </div>
      )}
    </div>
  );
}

export default function ChatPage({ modelStatus, messages, onUpdateMessages, conversationId, uploadedFiles, visitorName, onLoginFlow, historyHeaders, historyPending }: ChatPageProps) {
  const [isProcessing, setIsProcessing] = useState(false);
  const [analyzingMessageId, setAnalyzingMessageId] = useState<string | null>(null);
  const [progressStage, setProgressStage] = useState<'understanding' | 'searching' | 'generating' | null>(null);
  const [showProgress, setShowProgress] = useState(false);
  const [showDocumentGeneration, setShowDocumentGeneration] = useState(false);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const progressTimerRef = useRef<NodeJS.Timeout | null>(null);
  const progressIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const { toast } = useToast();
  const { addTask, updateTask, completeTask, failTask } = useAnalysisProgress();
  
  // 비서 모드 관리
  const [pipelineSelection, setPipelineSelection] = useState<{ conversationId: string; id: string }>();
  const { data: chatGraphs } = useQuery<{ defaultId: string; pipelines: Array<{ id: string; name: string }> }>({
    queryKey: ["/api/language-pipeline/chat-graphs"],
  });
  const chatPipelineId = pipelineSelection?.conversationId === conversationId
    ? pipelineSelection.id
    : chatGraphs?.defaultId ?? "auto";
  const { currentMode, modeConfig, checkAndSwitchMode, setMode, setOnModeChangeCallback } = useAssistantMode();
  
  // 모드 변경 시 대화 초기화 콜백 등록
  useEffect(() => {
    setOnModeChangeCallback((newMode, oldMode) => {
      // 모드가 변경되면 새로운 대화로 시작
      const modeConfig = ASSISTANT_MODES[newMode];
      const welcomeMessage: Message = {
        id: `mode-change-${Date.now()}`,
        role: 'assistant',
        content: `${modeConfig.name} 모드로 전환되었습니다. 새로운 대화를 시작합니다. ${modeConfig.description}`,
      };
      onUpdateMessages([welcomeMessage]);
      
      toast({
        title: `${modeConfig.name} 모드로 전환`,
        description: modeConfig.description,
      });
    });
    
    // 컴포넌트 언마운트 시 콜백 해제
    return () => {
      setOnModeChangeCallback(null);
    };
  }, [setOnModeChangeCallback, onUpdateMessages, toast]);
  
  // 상담 비서 테마 클래스 적용
  useEffect(() => {
    const root = document.documentElement;
    if (currentMode === 'counseling_assistant') {
      root.classList.add('counseling-theme');
    } else {
      root.classList.remove('counseling-theme');
    }
    return () => {
      root.classList.remove('counseling-theme');
    };
  }, [currentMode]);
  
  // Statistics analysis task tracking
  const statisticsTaskIdRef = useRef<string | null>(null);
  
  // 턴바이턴 슬롯 수집 컨텍스트
  const [pendingSlotCtx, setPendingSlotCtx] = useState<{
    originalQuery: string;
    analysisType: string;
    analysisTypeKo: string;
    datasetId?: string;
    totalSlots: number;
    currentSlotKey: string;
    currentSlotLabelKo: string;
    remainingSlots: Array<{
      key: string;
      labelKo: string;
      descriptionKo: string;
      dataType: 'numeric' | 'categorical' | 'datetime' | 'any';
      multiple?: boolean;
    }>;
    filledSlotsWithLabels: Record<string, { labelKo: string; value: string | string[] }>;
    candidateColumns: Record<string, Array<{
      name: string;
      dataType: string;
      sampleValues?: string[];
      recommended?: boolean;
    }>>;
    multipleSelections: string[];
  } | null>(null);
  
  // Timeout warning state
  const [showTimeoutWarning, setShowTimeoutWarning] = useState(false);
  const [remainingTime, setRemainingTime] = useState(10);
  const abortControllerRef = useRef<AbortController | null>(null);
  
  // Advanced Analytics state
  const [showAnalyticsDialog, setShowAnalyticsDialog] = useState(false);
  const [selectedAnalytics, setSelectedAnalytics] = useState<{
    datasetId: string;
    analysisTypes: string[];
    reason: string;
  } | null>(null);
  const [selectedAnalysisType, setSelectedAnalysisType] = useState<string>('');
  const [analyticsColumns, setAnalyticsColumns] = useState<{
    dateColumn: string;
    valueColumns: string[];
    valueColumn: string;
    featureColumns: string[];
  }>({
    dateColumn: '',
    valueColumns: [],
    valueColumn: '',
    featureColumns: [],
  });
  
  // Python Visualization state
  const [showPythonVizDialog, setShowPythonVizDialog] = useState(false);
  const [pythonVizDatasetId, setPythonVizDatasetId] = useState<string>('');
  
  // Detailed analysis request state
  const [requestingDetailedAnalysis, setRequestingDetailedAnalysis] = useState<string | null>(null);

  // Report generation state
  const [showReportDialog, setShowReportDialog] = useState(false);
  const [selectedReportMsgIds, setSelectedReportMsgIds] = useState<Set<string>>(new Set());
  const [reportTitle, setReportTitle] = useState('분석 결과 보고서');
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);
  const [generatedReport, setGeneratedReport] = useState<string | null>(null);
  const [showReportPreview, setShowReportPreview] = useState(false);
  const [reportChartImages, setReportChartImages] = useState<Array<{ question: string; images: string[] }>>([]);

  // 메시지 내 차트 SVG를 Base64 data URL 배열로 반환 (아이콘 제외)
  const captureChartImages = (messageId: string): string[] => {
    const msgEl = document.querySelector(`[data-message-id="${messageId}"]`);
    if (!msgEl) return [];
    const results: string[] = [];
    const svgEls = msgEl.querySelectorAll('svg');
    for (const svgEl of Array.from(svgEls)) {
      const rect = svgEl.getBoundingClientRect();
      if (rect.width < 100 || rect.height < 60) continue;
      try {
        const clone = svgEl.cloneNode(true) as SVGElement;
        clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        if (!clone.getAttribute('width')) clone.setAttribute('width', String(Math.round(rect.width)));
        if (!clone.getAttribute('height')) clone.setAttribute('height', String(Math.round(rect.height)));
        const originals = [svgEl, ...svgEl.querySelectorAll("*")];
        const copies = [clone, ...clone.querySelectorAll("*")];
        originals.forEach((element, index) => {
          const computed = getComputedStyle(element);
          for (const attribute of ["fill", "stroke"] as const) {
            const value = element.getAttribute(attribute);
            if (value?.includes("var(") || value === "currentColor") {
              copies[index].setAttribute(attribute, computed.getPropertyValue(attribute));
            }
          }
        });
        const svgStr = new XMLSerializer().serializeToString(clone);
        results.push(`data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svgStr)))}`);
      } catch { /* 캡처 실패 시 무시 */ }
    }
    return results;
  };

  // Dataset query for advanced analytics
  const { data: analyticsDataset } = useQuery<AnalysisDataset>({
    queryKey: ['/api/analysis-datasets', selectedAnalytics?.datasetId],
    enabled: !!selectedAnalytics?.datasetId,
  });

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleOpenAnalyticsDialog = (suggestAnalytics: { datasetId: string; analysisTypes: string[]; reason: string }) => {
    setSelectedAnalytics(suggestAnalytics);
    const firstType = suggestAnalytics.analysisTypes[0] || '';
    setSelectedAnalysisType(firstType);
    setShowAnalyticsDialog(true);
  };

  const handleStopGeneration = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsProcessing(false);
    setProgressStage(null);
    setShowProgress(false);
    if (progressTimerRef.current) {
      clearTimeout(progressTimerRef.current);
    }
    toast({ title: "생성 중단됨", description: "응답 생성이 중단되었습니다." });
  };

  const handleRegenerate = async (messageIndex: number) => {
    if (isProcessing) return;
    
    const userMessageIndex = messageIndex - 1;
    if (userMessageIndex < 0 || messages[userMessageIndex]?.role !== 'user') return;
    
    const userContent = messages[userMessageIndex].content;
    
    onUpdateMessages(prev => prev.slice(0, messageIndex));
    
    setTimeout(() => {
      handleSendMessage(userContent);
    }, 100);
  };

  // 상세 분석 요청 핸들러 - LLM에게 분석 결과 해석 요청
  // analysisResult가 객체이면 통계 분석 결과, 문자열이면 SAS 응답 내용
  const handleRequestDetailedAnalysis = async (messageId: string, analysisResult: any, isSasResponse?: boolean) => {
    if (requestingDetailedAnalysis) return;
    
    setRequestingDetailedAnalysis(messageId);
    
    try {
      let analysisTypeName = '분석';
      let resultSummary = '';
      
      if (isSasResponse && typeof analysisResult === 'string') {
        // SAS Viya 응답인 경우
        analysisTypeName = 'SAS Viya';
        resultSummary = `SAS Viya 분석 결과:\n${analysisResult}`;
      } else {
        // 기존 통계 분석 결과 처리
        const analysisType = analysisResult.type || '분석';
        analysisTypeName = analysisType === 'timeseries' ? '시계열' : 
                                 analysisType === 'clustering' ? '군집' :
                                 analysisType === 'differencing' ? '차분법' :
                                 analysisType === 'gap_filling' ? '갭 채우기' : analysisType;
        
        resultSummary = `${analysisTypeName} 분석 결과:\n`;
        
        if (analysisType === 'timeseries' && analysisResult.statistics) {
          const stats = analysisResult.statistics;
          resultSummary += `- 평균값: ${stats.mean?.toLocaleString('ko-KR')}\n`;
          resultSummary += `- 표준편차: ${stats.std?.toLocaleString('ko-KR')}\n`;
          resultSummary += `- 추세 기울기: ${stats.trend_slope?.toLocaleString('ko-KR')}\n`;
          resultSummary += `- R² (적합도): ${(stats.trend_r_squared * 100)?.toFixed(2)}%\n`;
        } else if (analysisType === 'clustering' && analysisResult.cluster_statistics) {
          resultSummary += `- 군집 수: ${analysisResult.n_clusters}개\n`;
          resultSummary += `- 군집 방법: ${analysisResult.method}\n`;
          analysisResult.cluster_statistics.forEach((cluster: any) => {
            resultSummary += `- 군집 ${cluster.cluster_id}: ${cluster.count}개 데이터\n`;
          });
        } else if (analysisType === 'differencing' && analysisResult.columns) {
          resultSummary += `- 차분 차수: ${analysisResult.order}\n`;
          Object.entries(analysisResult.columns).forEach(([col, stats]: [string, any]) => {
            resultSummary += `- ${col}: 평균 변화 ${stats.mean_diff?.toLocaleString('ko-KR')}\n`;
          });
        } else if (analysisType === 'gap_filling' && analysisResult.summary) {
          resultSummary += `- 보간 방법: ${analysisResult.method}\n`;
          resultSummary += `- 원본 데이터 수: ${analysisResult.original_count}\n`;
          resultSummary += `- 채워진 갭 수: ${analysisResult.gaps_filled}\n`;
          resultSummary += `- 보간 비율: ${analysisResult.summary.fill_percentage}%\n`;
        }
      }
      
      // LLM에게 상세 분석 요청
      const detailedAnalysisPrompt = `다음 ${analysisTypeName} 분석 결과를 비즈니스 관점에서 해석해주세요. 
주요 인사이트, 의사결정에 활용할 수 있는 시사점, 주의해야 할 점을 포함해주세요.

${resultSummary}

분석 결과를 다음 형식으로 설명해주세요:
1. 핵심 발견사항 (2-3개)
2. 비즈니스 시사점
3. 추천 액션 또는 추가 분석 제안`;

      // 사용자 메시지 추가
      const userMsgId = Date.now().toString() + '-user';
      onUpdateMessages(prev => [...prev, {
        id: userMsgId,
        role: 'user' as const,
        content: `${analysisTypeName} 분석 결과에 대한 상세 해석을 요청합니다.`,
      }]);

      // SSE로 LLM 응답 받기
      const assistantMsgId = Date.now().toString() + '-assistant';
      onUpdateMessages(prev => [...prev, {
        id: assistantMsgId,
        role: 'assistant' as const,
        content: '',
        intentType: 'inference' as any,
      }]);

      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...historyHeaders },
        body: JSON.stringify({
          message: detailedAnalysisPrompt,
          conversationId,
          contextDatasetId: null,
          systemPrompt: `당신은 데이터 분석 전문가입니다. 통계 분석 결과를 비즈니스 관점에서 해석하고, 
실무자가 이해하기 쉽게 설명해주세요. 전문 용어는 쉬운 말로 풀어서 설명해주세요.`,
        }),
      });

      if (!response.body) throw new Error('응답을 받을 수 없습니다.');

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let accumulatedContent = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        const lines = chunk.split('\n');

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const dataStr = line.slice(6).trim();
            if (dataStr === '[DONE]') {
              break;
            }
            try {
              const data = JSON.parse(dataStr);
              // 서버에서 { content: chunk } 또는 { type: 'content', content: ... } 형식으로 전송
              if (data.content) {
                accumulatedContent += data.content;
                const cleanedContent = cleanMessageContent(accumulatedContent);
                onUpdateMessages(prev => prev.map(msg => 
                  msg.id === assistantMsgId 
                    ? { ...msg, content: cleanedContent }
                    : msg
                ));
              }
              // 완료 또는 오류 처리
              if (data.done || data.error) {
                break;
              }
            } catch (e) {
              // JSON 파싱 오류 무시
            }
          }
        }
      }
      
      // 최종 정리
      const finalContent = cleanMessageContent(accumulatedContent);
      onUpdateMessages(prev => prev.map(msg => 
        msg.id === assistantMsgId 
          ? { ...msg, content: finalContent }
          : msg
      ));

      toast({
        title: "상세 분석 완료",
        description: `${analysisTypeName} 분석에 대한 AI 해석이 생성되었습니다.`,
      });

    } catch (error) {
      console.error('Detailed analysis error:', error);
      toast({
        title: "상세 분석 실패",
        description: "AI 해석 요청 중 오류가 발생했습니다.",
        variant: "destructive",
      });
    } finally {
      setRequestingDetailedAnalysis(null);
    }
  };

  const handleFeedback = async (messageId: string, type: 'positive' | 'negative') => {
    // 상담비서 모드에서는 피드백을 저장하지 않음 (개인정보 보호)
    if (currentMode === 'counseling_assistant') {
      return;
    }
    
    try {
      await apiRequest('/api/feedback', {
        method: 'POST',
        body: JSON.stringify({
          messageId,
          conversationId,
          feedbackType: type,
          timestamp: new Date().toISOString()
        })
      });
    } catch (error) {
      // Feedback not saved
    }
  };

  const getNumericColumns = (dataset: AnalysisDataset): string[] => {
    const columns = dataset.columns as string[];
    const data = dataset.data as any[];
    
    if (!data || data.length === 0) return columns;

    const sampleSize = Math.min(10, data.length);
    const sampleRows = data.slice(0, sampleSize);

    const numericCols = columns.filter((col, colIdx) => {
      let numericCount = 0;
      
      for (const row of sampleRows) {
        const value = Array.isArray(row) ? row[colIdx] : row[col];
        
        if (value === null || value === undefined || value === '') {
          continue;
        }
        
        if (typeof value === 'number' && !isNaN(value)) {
          numericCount++;
          continue;
        }
        
        const strValue = String(value).trim().replace(/,/g, '');
        
        if (/^-?\d+(\.\d+)?$/.test(strValue)) {
          numericCount++;
        }
      }
      
      const validRatio = numericCount / sampleRows.length;
      return validRatio >= 0.5;
    });

    return numericCols;
  };

  useEffect(() => {
    if (analyticsDataset && selectedAnalysisType) {
      const columns = analyticsDataset.columns as string[];
      const numericColumns = getNumericColumns(analyticsDataset);
      const dateColumn = columns[0] || '';
      const numericExcludingDate = numericColumns.filter(c => c !== dateColumn);
      
      setAnalyticsColumns({
        dateColumn,
        valueColumns: numericExcludingDate.slice(0, 2),
        valueColumn: numericExcludingDate[0] || '',
        featureColumns: numericColumns.slice(0, 3),
      });
    }
  }, [analyticsDataset, selectedAnalysisType]);

  const analysisTaskIdRef = useRef<string | null>(null);

  const getAnalysisTypeLabel = useCallback((type: string) => {
    const labels: Record<string, string> = {
      timeseries: '시계열 분석',
      clustering: '군집 분석',
      differencing: '차분법 분석',
      arima: 'ARIMA 모형 분석',
      regression: '회귀 분석',
      anova: 'ANOVA 분석',
      correlation: '상관관계 분석',
      ttest: 'T-검정 분석',
      chi_square: '카이제곱 검정',
      forecast: '예측 분석',
    };
    return labels[type] || `${type} 분석`;
  }, []);

  const estimatedDurations: Record<string, number> = {
    statistics: 15000,
    timeseries: 30000,
    clustering: 20000,
    differencing: 15000,
    arima: 45000,
    regression: 20000,
    anova: 15000,
    correlation: 10000,
    ttest: 10000,
    chi_square: 10000,
    forecast: 40000,
  };

  const startProgressSimulation = useCallback((taskId: string, analysisType: string) => {
    const duration = estimatedDurations[analysisType] || 20000;
    const startTime = Date.now();
    
    progressIntervalRef.current = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const progress = Math.min(Math.floor((elapsed / duration) * 95), 95);
      updateTask(taskId, { progress });
      
      if (progress >= 95) {
        if (progressIntervalRef.current) {
          clearInterval(progressIntervalRef.current);
          progressIntervalRef.current = null;
        }
      }
    }, 500);
  }, [updateTask]);

  const stopProgressSimulation = useCallback(() => {
    if (progressIntervalRef.current) {
      clearInterval(progressIntervalRef.current);
      progressIntervalRef.current = null;
    }
  }, []);

  const analyticsMutation = useMutation({
    mutationFn: async (params: { datasetId: string; analysisType: string; options: any }) => {
      const analysisLabel = getAnalysisTypeLabel(params.analysisType);
      const taskId = addTask({
        type: params.analysisType,
        title: analysisLabel,
      });
      analysisTaskIdRef.current = taskId;
      startProgressSimulation(taskId, params.analysisType);
      
      const response = await apiRequest('/api/advanced-analytics', {
        method: 'POST',
        body: JSON.stringify(params),
      });
      return await safeJsonParse(response);
    },
    onSuccess: (data: any) => {
      stopProgressSimulation();
      
      if (analysisTaskIdRef.current) {
        completeTask(analysisTaskIdRef.current, data.result);
        analysisTaskIdRef.current = null;
      }
      
      toast({
        title: "분석 완료",
        description: "고급 분석이 성공적으로 완료되었습니다.",
      });
      setShowAnalyticsDialog(false);
      
      const analysisTypeLabel = getAnalysisTypeLabel(selectedAnalysisType);

      onUpdateMessages(prev => [...prev, {
        id: `analytics-${Date.now()}`,
        role: 'assistant',
        content: `**${analysisTypeLabel} 완료**\n\n분석 결과를 아래에서 확인하세요.`,
        analysisResult: data.result,
      }]);
    },
    onError: (error: any) => {
      stopProgressSimulation();
      
      if (analysisTaskIdRef.current) {
        failTask(analysisTaskIdRef.current, error.message || "분석 중 오류가 발생했습니다.");
        analysisTaskIdRef.current = null;
      }
      
      toast({
        title: "분석 실패",
        description: error.message || "분석 중 오류가 발생했습니다.",
        variant: "destructive",
      });
    },
  });

  const handleRunAnalytics = () => {
    if (!selectedAnalytics) return;

    let options: any = {};

    if (selectedAnalysisType === 'differencing') {
      const valueColumns = analyticsColumns.valueColumns.length > 0 ? analyticsColumns.valueColumns : 
        (analyticsDataset?.columns as string[])?.filter(c => c !== analyticsColumns.dateColumn).slice(0, 2) || [];
      
      if (!analyticsColumns.dateColumn || valueColumns.length === 0) {
        toast({
          title: "입력 오류",
          description: "날짜 컬럼과 최소 1개의 값 컬럼이 필요합니다.",
          variant: "destructive",
        });
        return;
      }
      
      options = {
        date_column: analyticsColumns.dateColumn,
        value_columns: valueColumns,
        order: 1,
      };
    } else if (selectedAnalysisType === 'clustering') {
      const featureColumns = analyticsColumns.featureColumns.length > 0 ? analyticsColumns.featureColumns :
        (analyticsDataset ? getNumericColumns(analyticsDataset).slice(0, 3) : []);
      
      if (featureColumns.length < 2) {
        toast({
          title: "입력 오류",
          description: "군집 분석은 최소 2개의 컬럼이 필요합니다.",
          variant: "destructive",
        });
        return;
      }
      
      options = {
        feature_columns: featureColumns,
        method: 'kmeans',
        n_clusters: 3,
      };
    } else if (selectedAnalysisType === 'timeseries') {
      if (!analyticsColumns.dateColumn || !analyticsColumns.valueColumn) {
        toast({
          title: "입력 오류",
          description: "날짜 컬럼과 값 컬럼이 필요합니다.",
          variant: "destructive",
        });
        return;
      }
      
      options = {
        date_column: analyticsColumns.dateColumn,
        value_column: analyticsColumns.valueColumn,
        window: 7,
      };
    }

    analyticsMutation.mutate({
      datasetId: selectedAnalytics.datasetId,
      analysisType: selectedAnalysisType,
      options,
    });
  };

  const handleAnalyzeMessage = async (messageId: string) => {
    const message = messages.find(m => m.id === messageId);
    if (!message || message.role !== 'assistant') return;

    setAnalyzingMessageId(messageId);

    try {
      const response = await fetch('/api/analyze-for-visualization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: message.content }),
      });

      if (!response.ok) throw new Error('Failed to analyze message');

      const data = await safeJsonParse(response);
      
      // 시각화 옵션을 메시지에 추가
      onUpdateMessages(prev => prev.map(m => 
        m.id === messageId 
          ? { ...m, visualizationOptions: data.options || [] }
          : m
      ));
      
      if (!data.options || data.options.length === 0) {
        toast({
          title: "시각화 불가",
          description: "이 답변에는 시각화 가능한 데이터가 없습니다.",
          variant: "default",
        });
      }
    } catch (error) {
      console.error('Analysis error:', error);
      toast({
        title: "분석 실패",
        description: "데이터 분석 중 오류가 발생했습니다. 다시 시도해주세요.",
        variant: "destructive",
      });
    } finally {
      setAnalyzingMessageId(null);
    }
  };

  const handleSelectVisualization = async (messageId: string, option: { label: string; type: string }) => {
    const message = messages.find(m => m.id === messageId);
    if (!message) return;

    try {
      const response = await fetch('/api/generate-visualization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          content: message.content,
          visualizationType: option.type,
        }),
      });

      if (!response.ok) throw new Error('Failed to generate visualization');

      const data = await safeJsonParse(response);
      
      // 시각화를 메시지에 추가
      onUpdateMessages(prev => prev.map(m => 
        m.id === messageId 
          ? { ...m, visualization: data.visualization, visualizationOptions: [] }
          : m
      ));
      
      toast({
        title: "시각화 완료",
        description: "차트가 생성되었습니다.",
      });
    } catch (error) {
      console.error('Visualization generation error:', error);
      toast({
        title: "시각화 실패",
        description: "차트 생성 중 오류가 발생했습니다. 다시 시도해주세요.",
        variant: "destructive",
      });
    }
  };

  const handleCloseVisualization = (messageId: string) => {
    onUpdateMessages(prev => prev.map(m => 
      m.id === messageId 
        ? { ...m, visualization: undefined }
        : m
    ));
  };

  // 턴바이턴 슬롯 답변 처리
  const handleSlotAnswer = (slotKey: string, slotLabelKo: string, value: string | string[], isMultipleConfirm?: boolean) => {
    if (!pendingSlotCtx) return;

    const displayValue = Array.isArray(value) ? value.join(', ') : value;

    // 사용자 확인 메시지 추가
    const userMsgId = `${Date.now()}-slot-user`;
    onUpdateMessages(prev => [...prev, {
      id: userMsgId,
      role: 'user' as const,
      content: displayValue,
    }]);

    const newFilledSlotsWithLabels = {
      ...pendingSlotCtx.filledSlotsWithLabels,
      [slotKey]: { labelKo: slotLabelKo, value },
    };

    if (pendingSlotCtx.remainingSlots.length === 0) {
      // 모든 슬롯 수집 완료 - 최종 질의 구성
      const paramsStr = Object.values(newFilledSlotsWithLabels)
        .map(({ labelKo, value: v }) => `(${labelKo}: ${Array.isArray(v) ? v.join(', ') : v})`)
        .join(' ');

      const finalQuery = `${pendingSlotCtx.originalQuery} ${paramsStr}`;

      // 분석 시작 안내 메시지
      const confirmMsgId = `${Date.now() + 1}-slot-confirm`;
      onUpdateMessages(prev => [...prev, {
        id: confirmMsgId,
        role: 'assistant' as const,
        content: `모든 정보가 입력되었습니다. **${pendingSlotCtx.analysisTypeKo}** 분석을 시작합니다...`,
        intentType: 'statistics' as const,
      }]);

      setPendingSlotCtx(null);

      // 슬롯 체크 우회 플래그를 포함하여 즉시 분석 실행
      handleSendMessage(finalQuery, true);
    } else {
      // 다음 슬롯 질문
      const nextSlot = pendingSlotCtx.remainingSlots[0];
      const turnIndex = pendingSlotCtx.totalSlots - pendingSlotCtx.remainingSlots.length;

      const nextMsgId = `${Date.now() + 2}-slot-next`;
      onUpdateMessages(prev => [...prev, {
        id: nextMsgId,
        role: 'assistant' as const,
        content: generateSlotTurnQuestion(
          nextSlot.labelKo,
          nextSlot.descriptionKo,
          turnIndex,
          pendingSlotCtx.totalSlots,
          pendingSlotCtx.analysisTypeKo,
          nextSlot.multiple
        ),
        slotTurnContext: {
          slotKey: nextSlot.key,
          slotLabelKo: nextSlot.labelKo,
          slotDescriptionKo: nextSlot.descriptionKo,
          slotDataType: nextSlot.dataType,
          slotMultiple: nextSlot.multiple,
          candidates: pendingSlotCtx.candidateColumns[nextSlot.key] || [],
          turnIndex,
          totalTurns: pendingSlotCtx.totalSlots,
          analysisTypeKo: pendingSlotCtx.analysisTypeKo,
        },
      }]);

      setPendingSlotCtx({
        ...pendingSlotCtx,
        currentSlotKey: nextSlot.key,
        currentSlotLabelKo: nextSlot.labelKo,
        filledSlotsWithLabels: newFilledSlotsWithLabels,
        remainingSlots: pendingSlotCtx.remainingSlots.slice(1),
        multipleSelections: [],
      });
    }
  };

  const executeRecommendation = async (selection: RecommendationSelection) => {
    const id = globalThis.crypto?.randomUUID?.() ?? `recommendation-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    onUpdateMessages((previous) => [...previous,
      { id: id + "-user", role: "user", content: selection.question },
      { id, role: "assistant", content: "추천 질문을 실행하고 있습니다." },
    ]);
    let content: string;
    let visualization: Message["visualization"];
    let isRecommendationResult = false;
    try {
      const url = `/api/analysis-datasets/${encodeURIComponent(selection.datasetId)}/suggestions/${encodeURIComponent(selection.planId)}/execute`;
      const response = await fetch(url, { method: "POST" });
      const result = await response.json();
      if (response.status === 409) {
        void queryClient.invalidateQueries({ queryKey: [`/api/analysis-datasets/${encodeURIComponent(selection.datasetId)}/suggestions`] });
      }
      if (!response.ok) throw new Error(result.error || "추천 질문 실행에 실패했습니다.");
      const labels: Record<string, string> = {
        period: "기간", count: "건수", category: "범주", average: "평균", valid_count: "유효 값 수",
        total: "합계", active_days: "기록 일수", daily_average: "일평균 건수", daily_max: "일최대 건수",
      };
      const records = result.rows as Record<string, unknown>[];
      isRecommendationResult = result.hasResult && records.length > 0;
      if (isRecommendationResult) {
        const valueKey = ["total", "daily_average", "average", "count"].find((key) =>
          records.some((record) => typeof record[key] === "number" && Number.isFinite(record[key])));
        if (valueKey) {
          const grouped = records.some((record) => record.category != null);
          const hasPeriod = records.some((record) => record.period != null);
          const data = records.flatMap((record) => {
            const value = record[valueKey];
            if (typeof value !== "number" || !Number.isFinite(value)) return [];
            const label = [record.period, record.category].filter((part) => part != null).join(" · ") || labels[valueKey];
            return [{ label, value }];
          });
          if (hasPeriod && !grouped) data.sort((a, b) => a.label.localeCompare(b.label));
          visualization = {
            title: `${selection.question} · ${labels[valueKey]}`,
            data,
            type: hasPeriod && !grouped && data.length > 1 ? "line" : "bar",
          };
        }
      }
      const rows = records.map((row) =>
        Object.entries(row).map(([key, value]) =>
          `${labels[key] ?? key}: ${String(value ?? "결측").replace(/[\\`*_{}\[\]#+!<>|~]/g, "\\$&").replace(/\r?\n/g, " ")}`,
        ).join(" · "),
      );
      content = result.hasResult ? rows.join("\n\n") : "조건에 맞는 분석 결과가 없습니다.";
    } catch (error) {
      content = error instanceof Error ? error.message : "추천 질문 실행에 실패했습니다.";
    }
    onUpdateMessages((previous) => previous.map((message) => message.id === id ? { ...message, content, visualization, isRecommendationResult } : message));
  };

  const handleSendMessage = async (content: string, _bypassSlotCheck = false) => {
    if (historyPending) return;
    // 로그인 흐름 먼저 처리
    if (onLoginFlow) {
      const handled = await onLoginFlow(content);
      if (handled) {
        return; // 로그인 흐름에서 처리됨
      }
    }
    
    // 슬롯 수집 진행 중일 때 - 사용자 입력을 슬롯 답변으로 처리
    // (_bypassSlotCheck=true인 경우는 슬롯 수집 완료 후 최종 분석 실행)
    if (pendingSlotCtx && !_bypassSlotCheck) {
      const trimmed = content.trim();
      if (trimmed) {
        handleSlotAnswer(pendingSlotCtx.currentSlotKey, pendingSlotCtx.currentSlotLabelKo, trimmed);
        return;
      }
    }
    
    // 문서 작성 인텐트 감지
    if (isDocumentGenerationIntent(content)) {
      const userMessage: Message = {
        id: Date.now().toString(),
        role: "user",
        content: content,
        intentType: 'document_generation',
      };
      const assistantMessage: Message = {
        id: (Date.now() + 1).toString(),
        role: "assistant",
        content: "문서 작성 도우미를 시작합니다. 아래에서 템플릿을 선택해 주세요.",
        intentType: 'document_generation',
      };
      onUpdateMessages(prev => [...prev, userMessage, assistantMessage]);
      setShowDocumentGeneration(true);
      return;
    }
    
    // 비서 모드 전환 감지 (전환 트리거 문구만 있는 경우에만 조기 반환)
    const { switched, newMode } = checkAndSwitchMode(content);
    if (switched && newMode) {
      const newModeConfig = ASSISTANT_MODES[newMode];
      const trimmedContent = content.trim().toLowerCase();
      const isModeOnlyMessage = newModeConfig.triggerPhrases.some(
        phrase => trimmedContent === phrase.toLowerCase() || 
                  trimmedContent === phrase.toLowerCase().replace(/\s/g, '')
      );
      
      // 모드 전환 트리거만 있는 경우: 안내 메시지만 표시
      if (isModeOnlyMessage) {
        const modeChangeMessage: Message = {
          id: Date.now().toString(),
          role: "assistant",
          content: `${newModeConfig.name}로 전환되었습니다. ${newModeConfig.description}\n\n무엇을 도와드릴까요?`,
        };
        onUpdateMessages(prev => [...prev, 
          { id: (Date.now() - 1).toString(), role: "user" as const, content },
          modeChangeMessage
        ]);
        
        toast({
          title: `${newModeConfig.name} 모드`,
          description: newModeConfig.description,
        });
        return;
      }
      
      // 모드 전환과 함께 질문이 있는 경우: 토스트만 표시하고 계속 진행
      toast({
        title: `${newModeConfig.name} 모드로 전환`,
        description: newModeConfig.description,
      });
    }
    
    // 첨부 파일명 추출 (completed 상태의 파일만)
    const attachedFilenames = uploadedFiles
      .filter(f => f.status === 'completed')
      .map(f => f.name);
    
    const classificationResult = classifyIntent(content, attachedFilenames);
    const detectedIntent = classificationResult.intent;

    const userMessage: Message = {
      id: Date.now().toString(),
      role: "user",
      ...(currentMode === "counseling_assistant" && { privateConversation: true as const }),
      content: content,
      intentType: detectedIntent,
    };

    const assistantMessageId = (Date.now() + 1).toString();
    const assistantMessage: Message = {
      id: assistantMessageId,
      role: "assistant",
      content: "",
    };

    onUpdateMessages(prev => [...prev, userMessage, assistantMessage]);
    setIsProcessing(true);
    setProgressStage(null);
    setShowProgress(false);

    // 5초 후 프로그레스 표시
    progressTimerRef.current = setTimeout(() => {
      setShowProgress(true);
    }, 5000);

    try {
      await handleServerModelMessage(content, assistantMessageId, detectedIntent, classificationResult.kureIntent, classificationResult.sqlHint);
    } catch (error: any) {
      // AbortError 처리 - 사용자가 중단한 경우 조용히 종료
      if (error.name === 'AbortError') {
        if (statisticsTaskIdRef.current) {
          stopProgressSimulation();
          statisticsTaskIdRef.current = null;
        }
        return;
      }
      
      console.error('Chat error:', error);
      const errorMessage = error.message || "죄송합니다. 오류가 발생했습니다. 다시 시도해주세요.";
      
      // 통계 분석 진행 상태 실패 처리
      if (statisticsTaskIdRef.current) {
        stopProgressSimulation();
        failTask(statisticsTaskIdRef.current, errorMessage);
        statisticsTaskIdRef.current = null;
      }
      
      onUpdateMessages(prev => {
        const updated = [...prev];
        const lastIndex = updated.length - 1;
        if (updated[lastIndex]?.id === assistantMessageId) {
          updated[lastIndex] = {
            ...updated[lastIndex],
            content: `오류가 발생했습니다: ${errorMessage}`,
          };
        }
        return updated;
      });
      
      toast({
        title: "오류",
        description: errorMessage,
        variant: "destructive",
      });
    } finally {
      setIsProcessing(false);
      setProgressStage(null);
      setShowProgress(false);
      if (progressTimerRef.current) {
        clearTimeout(progressTimerRef.current);
      }
    }
  };


  const handleListRequest = async (assistantMessageId: string, listType: 'documents' | 'datasets') => {
    try {
      const endpoint = listType === 'documents' ? '/api/sas-documents' : '/api/analysis-datasets';
      const response = await fetch(endpoint);
      
      if (!response.ok) {
        throw new Error('목록을 불러오는 데 실패했습니다');
      }
      
      const items = await safeJsonParse(response);
      
      let responseContent = '';
      if (listType === 'documents') {
        if (items.length === 0) {
          responseContent = '등록된 지식 문서가 없습니다. 관리자 화면에서 문서를 등록할 수 있습니다.';
        } else {
          responseContent = `**등록된 지식 문서 목록** (총 ${items.length}건)\n\n`;
          items.forEach((doc: any, index: number) => {
            const indexedStatus = doc.isIndexed ? '✅ 인덱싱 완료' : '⏳ 대기중';
            responseContent += `${index + 1}. **${doc.name}**\n`;
            responseContent += `   - 유형: ${doc.fileType || '기타'}\n`;
            responseContent += `   - 상태: ${indexedStatus}\n`;
            if (doc.description) {
              responseContent += `   - 설명: ${doc.description}\n`;
            }
            responseContent += '\n';
          });
        }
      } else {
        if (items.length === 0) {
          responseContent = '등록된 분석 데이터가 없습니다. 관리자 화면에서 데이터를 등록할 수 있습니다.';
        } else {
          responseContent = `**등록된 분석 데이터 목록** (총 ${items.length}건)\n\n`;
          items.forEach((dataset: any, index: number) => {
            responseContent += `${index + 1}. **${dataset.name}**\n`;
            responseContent += `   - 파일: ${dataset.filename || '없음'}\n`;
            if (dataset.description) {
              responseContent += `   - 설명: ${dataset.description}\n`;
            }
            if (dataset.rowCount) {
              responseContent += `   - 데이터 수: ${dataset.rowCount.toLocaleString()}건\n`;
            }
            responseContent += '\n';
          });
        }
      }
      
      onUpdateMessages(prev => {
        const updated = [...prev];
        const lastIndex = updated.length - 1;
        if (updated[lastIndex]?.id === assistantMessageId) {
          updated[lastIndex] = { ...updated[lastIndex], content: responseContent };
        }
        return updated;
      });
    } catch (error: any) {
      onUpdateMessages(prev => {
        const updated = [...prev];
        const lastIndex = updated.length - 1;
        if (updated[lastIndex]?.id === assistantMessageId) {
          updated[lastIndex] = { ...updated[lastIndex], content: `❌ ${error.message}` };
        }
        return updated;
      });
    }
  };

  const handleServerModelMessage = async (content: string, assistantMessageId: string, detectedIntent?: IntentType, kureIntent?: string, sqlHint?: string) => {
    // 목록 요청 처리
    if (detectedIntent === 'list_documents') {
      await handleListRequest(assistantMessageId, 'documents');
      return;
    }
    if (detectedIntent === 'list_datasets') {
      await handleListRequest(assistantMessageId, 'datasets');
      return;
    }

    // 시스템 프롬프트: 비서 모드 우선, 없으면 의도 기반
    const systemPrompt = modeConfig.systemPrompt || (detectedIntent ? getSystemPromptForIntent(detectedIntent) : undefined);
    
    // AbortController 생성
    abortControllerRef.current = new AbortController();
    
    // 이전 통계 분석 task가 남아있으면 정리
    if (statisticsTaskIdRef.current) {
      stopProgressSimulation();
      statisticsTaskIdRef.current = null;
    }
    
    // Statistics intent일 때 진행 상태 표시기 시작 (비동기 처리)
    if (detectedIntent === 'statistics') {
      const taskId = addTask({
        type: 'statistics',
        title: '통계 분석 준비 중...',
      });
      statisticsTaskIdRef.current = taskId;
      startProgressSimulation(taskId, 'statistics');
    }
    
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...historyHeaders,
      },
      body: JSON.stringify({
        message: content,
        conversationId: conversationId,
        model: 'auto',
        systemPrompt,
        intentType: detectedIntent,
        kureIntent,
        sqlHint,
        assistantMode: currentMode,
        modelPreference: modeConfig.modelPreference,
        chatPipelineId: chatPipelineId !== "auto" && currentMode !== "counseling_assistant" ? chatPipelineId : undefined,
      }),
      signal: abortControllerRef.current.signal,
    });

    if (!response.ok) {
      throw new Error('Failed to get AI response');
    }

    const reader = response.body?.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let aiResponse = '';
    let retryableAnalysisError: string | undefined;

    if (reader) {
      while (!retryableAnalysisError) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            try {
              const data = JSON.parse(line.slice(6));
              
              const executionError = analysisExecutionUnavailableEventSchema.safeParse(data);
              if (executionError.success) {
                retryableAnalysisError = executionError.data.content;
                break;
              }

              // 타임아웃 경고 처리
              if (data.timeout_warning) {
                setShowTimeoutWarning(true);
                setRemainingTime(data.remainingTime || 10);
              }
              
              // 프로그레스 업데이트
              if (data.progress) {
                setProgressStage(data.progress.stage);
                
                // Statistics 분석 진행 상태 업데이트
                if (data.progress.stage === 'statistics' && statisticsTaskIdRef.current) {
                  const progressLabel = data.progress.label || data.progress.message || '통계 분석 중...';
                  updateTask(statisticsTaskIdRef.current, { 
                    title: progressLabel,
                  });
                  
                  // 완료 메시지 감지
                  if (progressLabel.includes('완료')) {
                    stopProgressSimulation();
                  }
                }
              }
              
              if (data.content) {
                aiResponse += data.content;
                onUpdateMessages(prev => {
                  const updated = [...prev];
                  const lastIndex = updated.length - 1;
                  if (updated[lastIndex]?.id === assistantMessageId) {
                    updated[lastIndex] = { ...updated[lastIndex], content: aiResponse, ...(data.pipelineName ? { pipelineName: data.pipelineName, pipelineSources: data.pipelineSources } : {}) };
                  }
                  return updated;
                });
              }
              
              // 🔥 히트맵 데이터 처리
              if (data.type === 'heatmap' && data.heatmapData) {
                onUpdateMessages(prev => {
                  const updated = [...prev];
                  const lastIndex = updated.length - 1;
                  if (updated[lastIndex]?.id === assistantMessageId) {
                    updated[lastIndex] = { 
                      ...updated[lastIndex], 
                      heatmapData: data.heatmapData 
                    };
                  }
                  return updated;
                });
              }
              
              // 🕐 STL 시계열 분해 차트 처리
              if (data.type === 'timeseriesDecompose' && data.timeseriesDecompose) {
                onUpdateMessages(prev => {
                  const updated = [...prev];
                  const lastIndex = updated.length - 1;
                  if (updated[lastIndex]?.id === assistantMessageId) {
                    updated[lastIndex] = { 
                      ...updated[lastIndex], 
                      timeseriesDecompose: data.timeseriesDecompose 
                    };
                  }
                  return updated;
                });
              }
              
              // 📈 ARIMA 예측 차트 처리
              if (data.type === 'timeseriesForecast' && data.timeseriesForecast) {
                onUpdateMessages(prev => {
                  const updated = [...prev];
                  const lastIndex = updated.length - 1;
                  if (updated[lastIndex]?.id === assistantMessageId) {
                    updated[lastIndex] = { 
                      ...updated[lastIndex], 
                      timeseriesForecast: data.timeseriesForecast 
                    };
                  }
                  return updated;
                });
              }
              
              // 📚 출처 인용 처리
              if (data.type === 'citations' && data.citations) {
                onUpdateMessages(prev => {
                  const updated = [...prev];
                  const lastIndex = updated.length - 1;
                  if (updated[lastIndex]?.id === assistantMessageId) {
                    updated[lastIndex] = { 
                      ...updated[lastIndex], 
                      citations: data.citations 
                    };
                  }
                  return updated;
                });
              }
              
              // 🔧 컬럼 매핑 오류 처리 - 사용자 선택 UI 표시
              if (data.columnError) {
                onUpdateMessages(prev => {
                  const updated = [...prev];
                  const lastIndex = updated.length - 1;
                  if (updated[lastIndex]?.id === assistantMessageId) {
                    updated[lastIndex] = { 
                      ...updated[lastIndex], 
                      columnError: data.columnError 
                    };
                  }
                  return updated;
                });
              }
              
              // 📋 v2.1+ 슬롯 요청 처리 - 턴바이턴 대화형 수집
              if (data.slotRequest) {
                const sr = data.slotRequest;
                const missingSlots = sr.missingSlots || [];
                if (missingSlots.length > 0) {
                  const firstSlot = missingSlots[0];
                  // 턴바이턴 컨텍스트 초기화
                  setPendingSlotCtx({
                    originalQuery: sr.originalQuery,
                    analysisType: sr.analysisType,
                    analysisTypeKo: sr.analysisTypeKo,
                    datasetId: sr.datasetId,
                    totalSlots: missingSlots.length,
                    currentSlotKey: firstSlot.key,
                    currentSlotLabelKo: firstSlot.labelKo,
                    remainingSlots: missingSlots.slice(1),
                    filledSlotsWithLabels: {},
                    candidateColumns: sr.candidateColumns,
                    multipleSelections: [],
                  });
                  // 첫 번째 질문으로 메시지 업데이트
                  onUpdateMessages(prev => {
                    const updated = [...prev];
                    const lastIndex = updated.length - 1;
                    if (updated[lastIndex]?.id === assistantMessageId) {
                      updated[lastIndex] = {
                        ...updated[lastIndex],
                        content: generateSlotTurnQuestion(
                          firstSlot.labelKo,
                          firstSlot.descriptionKo,
                          0,
                          missingSlots.length,
                          sr.analysisTypeKo,
                          firstSlot.multiple
                        ),
                        slotTurnContext: {
                          slotKey: firstSlot.key,
                          slotLabelKo: firstSlot.labelKo,
                          slotDescriptionKo: firstSlot.descriptionKo,
                          slotDataType: firstSlot.dataType,
                          slotMultiple: firstSlot.multiple,
                          candidates: (sr.candidateColumns || {})[firstSlot.key] || [],
                          turnIndex: 0,
                          totalTurns: missingSlots.length,
                          analysisTypeKo: sr.analysisTypeKo,
                        },
                      };
                    }
                    return updated;
                  });
                }
              }
              
              // 📅 v2.2 기간 설정 요청 처리 - 날짜 범위 선택 UI 표시
              if (data.dateRangeRequest) {
                onUpdateMessages(prev => {
                  const updated = [...prev];
                  const lastIndex = updated.length - 1;
                  if (updated[lastIndex]?.id === assistantMessageId) {
                    updated[lastIndex] = { 
                      ...updated[lastIndex], 
                      dateRangeRequest: data.dateRangeRequest,
                      content: data.dateRangeRequest.prompt
                    };
                  }
                  return updated;
                });
              }
              
              // 🔗 SAS 분석 결과 처리 - HTML 먼저 표시
              if (data.sasResult) {
                onUpdateMessages(prev => {
                  const updated = [...prev];
                  const lastIndex = updated.length - 1;
                  if (updated[lastIndex]?.id === assistantMessageId) {
                    updated[lastIndex] = { 
                      ...updated[lastIndex], 
                      sasResult: data.sasResult,
                    };
                  }
                  return updated;
                });
              }
              
              if (data.sqlPreview) {
                onUpdateMessages(prev => {
                  const updated = [...prev];
                  const lastIndex = updated.length - 1;
                  if (updated[lastIndex]?.id === assistantMessageId) {
                    updated[lastIndex] = { 
                      ...updated[lastIndex], 
                      sqlPreview: data.sqlPreview,
                    };
                  }
                  return updated;
                });
              }
              
              if (data.done) {
                // 통계 분석 진행 상태 완료 처리
                if (statisticsTaskIdRef.current) {
                  stopProgressSimulation();
                  
                  // 분석 결과가 있으면 완료, 없으면 실패
                  if (data.message?.analysisResult) {
                    completeTask(statisticsTaskIdRef.current, data.message.analysisResult);
                  } else {
                    completeTask(statisticsTaskIdRef.current, { summary: aiResponse || '분석 완료' });
                  }
                  statisticsTaskIdRef.current = null;
                }
                
                // 최종 메시지 업데이트 (analysisResult를 자동으로 시각화로 변환)
                onUpdateMessages(prev => {
                  const updated = [...prev];
                  const lastIndex = updated.length - 1;
                  if (updated[lastIndex]?.id === assistantMessageId) {
                    let visualization = null;
                    
                    // analysisResult가 있고 visualizable이면 자동 시각화
                    if (data.message?.analysisResult && data.message.analysisResult.visualizable && data.message.analysisResult.data) {
                      const labelCol = data.message.analysisResult.labelColumn;
                      const valueCol = data.message.analysisResult.valueColumn;
                      
                      const chartData = data.message.analysisResult.data.map((row: any) => {
                        // 서버가 제공한 컬럼 이름 사용, 없으면 자동 감지
                        let label = labelCol ? row[labelCol] : null;
                        let value = valueCol ? row[valueCol] : null;
                        
                        // 폴백: 자동 감지
                        if (label === null || label === undefined) {
                          const keys = Object.keys(row);
                          const nonNumericKey = keys.find(k => typeof row[k] !== 'number');
                          label = nonNumericKey ? row[nonNumericKey] : row[keys[0]];
                        }
                        
                        if (value === null || value === undefined) {
                          const keys = Object.keys(row);
                          const numericKey = keys.find(k => typeof row[k] === 'number');
                          value = numericKey ? row[numericKey] : 0;
                        }
                        
                        return { label: String(label), value: Number(value) || 0 };
                      });
                      
                      visualization = {
                        title: data.message.analysisResult.summary || '분석 결과',
                        data: chartData,
                        type: data.message.analysisResult.chartType || 'bar',
                      };
                    }
                    
                    updated[lastIndex] = data.message ? {
                      ...data.message,
                      content: aiResponse || data.message.content || '',
                      intentType: data.meta?.intentType,
                      modelUsed: data.meta?.ollamaModel || data.meta?.model,
                      analysisResult: data.message.analysisResult,
                      visualization: visualization,
                      suggestAnalytics: data.meta?.suggestAnalytics || null,
                    } : {
                      ...updated[lastIndex],
                      content: aiResponse || updated[lastIndex].content,
                      intentType: data.meta?.intentType,
                      modelUsed: data.meta?.ollamaModel || data.meta?.model,
                      suggestAnalytics: data.meta?.suggestAnalytics || null,
                    };
                  }
                  return updated;
                });
              }
            } catch (parseError) {
              console.warn('Failed to parse SSE data:', line);
            }
          }
        }
      }
    }
    if (retryableAnalysisError) throw new Error(retryableAnalysisError);
  };

  // 보고서 생성 가능한 어시스턴트 메시지 필터링
  const reportableMessages = messages.filter(m => m.role === 'assistant' && m.content && m.content.length > 20);

  // 메시지 앞에 나오는 유저 질문 찾기
  const findUserQuestion = (msgId: string): string => {
    const idx = messages.findIndex(m => m.id === msgId);
    if (idx > 0 && messages[idx - 1].role === 'user') {
      return messages[idx - 1].content.slice(0, 200);
    }
    return '';
  };

  const handleToggleReportMsg = (id: string) => {
    setSelectedReportMsgIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAllReportMsgs = () => {
    if (selectedReportMsgIds.size === reportableMessages.length) {
      setSelectedReportMsgIds(new Set());
    } else {
      setSelectedReportMsgIds(new Set(reportableMessages.map(m => m.id)));
    }
  };

  const handleGenerateReport = async () => {
    if (selectedReportMsgIds.size === 0) {
      toast({ title: "항목을 선택해 주세요", variant: "destructive" });
      return;
    }
    setIsGeneratingReport(true);
    try {
      // 차트 이미지 캡처 (DOM SVG → Base64)
      const capturedCharts: Array<{ question: string; images: string[] }> = [];

      const items = Array.from(selectedReportMsgIds).map(id => {
        const msg = messages.find(m => m.id === id)!;
        const question = findUserQuestion(id);
        const images = captureChartImages(id);
        if (images.length > 0) {
          capturedCharts.push({ question, images });
        }
        return {
          question,
          answer: msg.isRecommendationResult ? msg.content : cleanMessageContent(msg.content).slice(0, 3000),
          intentType: msg.intentType || 'general',
        };
      });

      setReportChartImages(capturedCharts);

      const resp = await fetch('/api/chat/generate-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items, reportTitle, useAI: !messages.filter((msg) => selectedReportMsgIds.has(msg.id)).every((msg) => msg.isRecommendationResult) }),
      });

      if (!resp.ok) throw new Error('보고서 생성에 실패했습니다.');
      const data = await resp.json();
      setGeneratedReport(data.report);
      setShowReportDialog(false);
      setShowReportPreview(true);
    } catch (e: any) {
      toast({ title: "보고서 생성 실패", description: e.message, variant: "destructive" });
    } finally {
      setIsGeneratingReport(false);
    }
  };

  const buildReportHtml = (
    md: string,
    title: string,
    forPrint = false,
    chartImages: Array<{ question: string; images: string[] }> = []
  ): string => {
    const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[char] ?? char);
    // Markdown → HTML 변환 (라인 단위 처리)
    const lines = md.split('\n');
    let htmlLines: string[] = [];
    let inList = false;

    for (const line of lines) {
      if (/^# (.+)$/.test(line)) {
        if (inList) { htmlLines.push('</ul>'); inList = false; }
        htmlLines.push(`<h1>${escapeHtml(line.slice(2).trim())}</h1>`);
      } else if (/^## (.+)$/.test(line)) {
        if (inList) { htmlLines.push('</ul>'); inList = false; }
        htmlLines.push(`<h2>${escapeHtml(line.slice(3).trim())}</h2>`);
      } else if (/^### (.+)$/.test(line)) {
        if (inList) { htmlLines.push('</ul>'); inList = false; }
        htmlLines.push(`<h3>${escapeHtml(line.slice(4).trim())}</h3>`);
      } else if (/^---$/.test(line.trim())) {
        if (inList) { htmlLines.push('</ul>'); inList = false; }
        htmlLines.push('<hr/>');
      } else if (/^- (.+)$/.test(line)) {
        if (!inList) { htmlLines.push('<ul>'); inList = true; }
        const content = escapeHtml(line.slice(2).trim()).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
        htmlLines.push(`<li>${content}</li>`);
      } else if (line.trim() === '') {
        if (inList) { htmlLines.push('</ul>'); inList = false; }
        htmlLines.push('<br/>');
      } else {
        if (inList) { htmlLines.push('</ul>'); inList = false; }
        const content = escapeHtml(line).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>');
        htmlLines.push(`<p>${content}</p>`);
      }
    }
    if (inList) htmlLines.push('</ul>');

    const printScript = forPrint
      ? `<script>window.onload = function() { setTimeout(function() { window.print(); }, 300); }</script>`
      : '';

    return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${escapeHtml(title)}</title>
${printScript}
<style>
  @import url('https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700&display=swap');
  * { box-sizing: border-box; }
  body {
    font-family: 'Noto Sans KR', 'Malgun Gothic', '맑은 고딕', sans-serif;
    max-width: 860px; margin: 40px auto; padding: 0 24px;
    line-height: 1.75; color: #1f2937; font-size: 14px;
  }
  h1 {
    font-size: 1.9rem; font-weight: 700; color: #1a3a5c;
    border-bottom: 3px solid #3b82f6; padding-bottom: 10px;
    margin: 0 0 28px;
  }
  h2 {
    font-size: 1.25rem; font-weight: 700; color: #1d4ed8;
    margin: 36px 0 14px; padding-left: 12px;
    border-left: 4px solid #3b82f6;
  }
  h3 { font-size: 1.05rem; font-weight: 600; color: #374151; margin: 24px 0 10px; }
  p { margin: 8px 0; }
  ul { margin: 8px 0 8px 20px; padding: 0; }
  li { margin: 5px 0; }
  hr { border: none; border-top: 1px solid #d1d5db; margin: 24px 0; }
  strong { color: #111827; }
  em { color: #4b5563; }
  .meta { color: #6b7280; font-size: 0.85rem; margin-bottom: 32px; }
  .chart-appendix { margin-top: 48px; }
  .chart-appendix h2 { color: #1a3a5c; border-bottom: 2px solid #3b82f6; padding-bottom: 8px; border-left: none; padding-left: 0; }
  .chart-block { margin: 24px 0; page-break-inside: avoid; }
  .chart-block .chart-label { font-size: 0.85rem; color: #6b7280; margin-bottom: 6px; font-style: italic; }
  .chart-block img { max-width: 100%; height: auto; border: 1px solid #e5e7eb; border-radius: 6px; background: #fff; }
  @media print {
    body { margin: 20px; max-width: 100%; font-size: 12px; }
    h1 { font-size: 1.5rem; }
    h2 { font-size: 1.1rem; }
    h3 { font-size: 1rem; }
    @page { margin: 15mm 20mm; }
    .chart-block { page-break-inside: avoid; }
  }
</style>
</head>
<body>
${htmlLines.join('\n')}
${chartImages.length > 0 ? `
<div class="chart-appendix">
  <hr/>
  <h2>분석 차트</h2>
  ${chartImages.map(({ question, images }) => images.map((src, i) => `
  <div class="chart-block">
    ${question ? `<div class="chart-label">${escapeHtml(question.slice(0, 80))}${question.length > 80 ? '...' : ''}</div>` : ''}
    <img src="${src}" alt="분석 차트 ${i + 1}" />
  </div>`).join('')).join('')}
</div>` : ''}
</body>
</html>`;
  };

  const [isDownloadingDocx, setIsDownloadingDocx] = useState(false);

  const handleDownloadReport = async (format: 'md' | 'html' | 'pdf' | 'docx') => {
    if (!generatedReport) return;
    const now = new Date();
    const ts = `${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}_${String(now.getHours()).padStart(2,'0')}${String(now.getMinutes()).padStart(2,'0')}`;

    if (format === 'md') {
      const blob = new Blob([generatedReport], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `report_${ts}.md`; a.click();
      URL.revokeObjectURL(url);

    } else if (format === 'html') {
      const html = buildReportHtml(generatedReport, reportTitle, false, reportChartImages);
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `report_${ts}.html`; a.click();
      URL.revokeObjectURL(url);

    } else if (format === 'pdf') {
      // 브라우저 Print-to-PDF: 인쇄 팝업에서 "PDF로 저장" 선택
      const html = buildReportHtml(generatedReport, reportTitle, true, reportChartImages);
      const win = window.open('', '_blank', 'width=900,height=700,scrollbars=yes');
      if (win) {
        win.document.write(html);
        win.document.close();
      } else {
        toast({ title: "팝업 차단됨", description: "브라우저의 팝업 차단을 해제한 후 다시 시도하세요.", variant: "destructive" });
      }

    } else if (format === 'docx') {
      setIsDownloadingDocx(true);
      try {
        const resp = await fetch('/api/chat/download-report/docx', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ markdown: generatedReport, reportTitle }),
        });
        if (!resp.ok) throw new Error('DOCX 생성 실패');
        const blob = await resp.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `report_${ts}.docx`;
        a.click();
        URL.revokeObjectURL(url);
      } catch (e: any) {
        toast({ title: "DOCX 다운로드 실패", description: e.message, variant: "destructive" });
      } finally {
        setIsDownloadingDocx(false);
      }
    }
  };

  // 프로그레스 단계 레이블
  const getProgressLabel = () => {
    if (!progressStage) return '처리 중...';
    switch (progressStage) {
      case 'understanding':
        return '질문 이해 중';
      case 'searching':
        return '문서 검색 중';
      case 'generating':
        return '답변 작성 중';
      default:
        return '처리 중...';
    }
  };

  // 프로그레스 진행률
  const getProgressValue = () => {
    if (!progressStage) return 0;
    switch (progressStage) {
      case 'understanding':
        return 25;
      case 'searching':
        return 50;
      case 'generating':
        return 75;
      default:
        return 0;
    }
  };

  return (
    <div className="flex h-screen flex-col relative">
      {/* 비서 모드 표시 배지 */}
      {currentMode !== 'sr_assistant' && (
        <div className="fixed top-16 right-4 z-50 flex items-center gap-2 bg-background/95 backdrop-blur-sm rounded-lg p-2 shadow-md border">
          <Badge 
            variant="default" 
            className="gap-1.5 py-1 px-3"
            data-testid={`badge-assistant-mode-${currentMode}`}
          >
            {getModeIcon(currentMode)}
            <span>{modeConfig.name}</span>
          </Badge>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setMode('sr_assistant')}
            className="text-xs"
            data-testid="button-reset-mode"
          >
            통계 비서로 돌아가기
          </Button>
        </div>
      )}

      {/* 보고서 생성 버튼 (우측 상단 고정) */}
      {reportableMessages.length > 0 && (
        <div className="fixed top-16 right-4 z-40" style={{ right: currentMode !== 'sr_assistant' ? '260px' : '16px' }}>
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 bg-background/95 backdrop-blur-sm shadow-md"
            onClick={() => {
              setShowReportDialog(true);
              setSelectedReportMsgIds(new Set());
            }}
            data-testid="button-generate-report"
          >
            <ClipboardList className="h-4 w-4" />
            보고서 생성
          </Button>
        </div>
      )}
      
      {currentMode !== "counseling_assistant" && chatGraphs?.pipelines.length ? (
        <div className="px-4 pt-2">
          <Select value={chatPipelineId} onValueChange={(id) => setPipelineSelection({ conversationId, id })} disabled={isProcessing}>
            <SelectTrigger aria-label="채팅 파이프라인" className="w-fit gap-2"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">기본 자동 처리</SelectItem>
              {chatGraphs.pipelines.map((pipeline) =>
                <SelectItem value={pipeline.id} key={pipeline.id}>{pipeline.name}</SelectItem>
              )}
            </SelectContent>
          </Select>
        </div>
      ) : null}
      <ScrollArea className="flex-1">
        <div className="w-full max-w-7xl 2xl:max-w-[1600px] mx-auto px-4 pt-16 pb-8 sm:px-6 md:px-12 lg:px-16 xl:px-20 2xl:px-24">
          {messages.map((message) => {
            const intentBadge = getIntentBadge(message.intentType);
            const IntentIcon = intentBadge?.icon;
            
            return (
              <div key={message.id} data-message-id={message.id}>
                {message.pipelineName && <Badge variant="outline" className="ml-4">{message.pipelineName}</Badge>}
                {!!message.pipelineSources?.length && (
                  <ul aria-label="파이프라인 검색 근거" className="mx-4 mt-2 text-sm text-muted-foreground">
                    {message.pipelineSources.map(source => <li key={source}>{source}</li>)}
                  </ul>
                )}
                <ChatMessage
                  role={message.role}
                  content={cleanMessageContent(message.content)}
                  isStreaming={message.id === messages[messages.length - 1].id && isProcessing}
                  onAnalyze={message.role === 'assistant' && !isProcessing ? () => handleAnalyzeMessage(message.id) : undefined}
                  visualizationOptions={message.visualizationOptions}
                  onSelectVisualization={message.role === 'assistant' ? (option) => handleSelectVisualization(message.id, option) : undefined}
                  isAnalyzing={analyzingMessageId === message.id}
                  sources={message.sources}
                  isProcessing={message.id === messages[messages.length - 1].id && isProcessing && showProgress}
                  progressStage={message.id === messages[messages.length - 1].id && isProcessing ? progressStage : null}
                  onStop={message.id === messages[messages.length - 1].id && isProcessing ? handleStopGeneration : undefined}
                  onRegenerate={message.role === 'assistant' && !isProcessing ? () => {
                    const msgIndex = messages.findIndex(m => m.id === message.id);
                    if (msgIndex > 0) handleRegenerate(msgIndex);
                  } : undefined}
                  onFeedback={message.role === 'assistant' ? (type) => handleFeedback(message.id, type) : undefined}
                  messageId={message.id}
                />
                
                {/* 📚 출처 인용 표시 */}
                {message.role === 'assistant' && message.citations && message.citations.length > 0 && (
                  <div className="px-4 mb-2">
                    <CitationDisplay citations={message.citations} />
                  </div>
                )}
                
                {/* 분석 타입 표시 (어시스턴트 메시지에만) */}
                {message.role === 'assistant' && intentBadge && (
                  <div className="px-4 mb-4 flex items-center gap-2 flex-wrap">
                    <Badge variant={intentBadge.variant} className="gap-1" data-testid={`badge-intent-${message.intentType}`}>
                      {IntentIcon && <IntentIcon className="h-3 w-3" />}
                      {intentBadge.label}
                    </Badge>
                    {message.modelUsed && (
                      <Badge variant="outline" className="text-xs font-mono" data-testid="badge-model">
                        {message.modelUsed}
                      </Badge>
                    )}
                    
                    {/* SAS Viya 응답에 대한 상세 분석 버튼 */}
                    {message.intentType === 'sas_viya' && !requestingDetailedAnalysis && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleRequestDetailedAnalysis(message.id, message.content, true)}
                        className="gap-1.5 ml-auto"
                        data-testid="button-sas-detailed-analysis"
                      >
                        <Sparkles className="h-3 w-3" />
                        상세 분석 요청
                      </Button>
                    )}
                    {message.intentType === 'sas_viya' && requestingDetailedAnalysis === message.id && (
                      <div className="ml-auto flex items-center gap-2 text-sm text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>AI가 분석 결과를 해석 중입니다...</span>
                      </div>
                    )}
                  </div>
                )}
                
                {/* 고급 분석 버튼 */}
                {message.role === 'assistant' && message.suggestAnalytics && (
                  <div className="px-4 mb-4 flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleOpenAnalyticsDialog(message.suggestAnalytics!)}
                      className="gap-2"
                      data-testid="button-suggest-analytics"
                    >
                      <TrendingUp className="h-4 w-4" />
                      고급 분석 ({message.suggestAnalytics.analysisTypes.length})
                    </Button>
                    
                    {message.suggestAnalytics.datasetId && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setPythonVizDatasetId(message.suggestAnalytics!.datasetId);
                          setShowPythonVizDialog(true);
                        }}
                        className="gap-2"
                        data-testid="button-python-viz"
                      >
                        <BarChart3 className="h-4 w-4" />
                        Python 시각화
                      </Button>
                    )}
                  </div>
                )}
                
                {message.visualization && (
                  <div className="px-4">
                    <DataVisualization
                      title={message.visualization.title}
                      data={message.visualization.data}
                      type={message.visualization.type}
                      onClose={() => handleCloseVisualization(message.id)}
                      datasetId={message.datasetId || message.suggestAnalytics?.datasetId}
                      enableAIRecommendation={!!(message.datasetId || message.suggestAnalytics?.datasetId)}
                    />
                  </div>
                )}

                {/* SQL 미리보기 (Collapsible) */}
                {message.sqlPreview && (
                  <div className="px-4 mt-3" data-testid="sql-preview-container">
                    <SqlPreviewBlock sqlPreview={message.sqlPreview} />
                  </div>
                )}

                {/* Analytics Result View */}
                {message.analysisResult && (
                  <div className="px-4">
                    {/* 고급 분석 결과 (type이 고급 분석 타입인 경우) */}
                    {message.analysisResult.type && 
                     ['differencing', 'clustering', 'timeseries', 'gap_filling'].includes(message.analysisResult.type) ? (
                      <AnalyticsResultView 
                        result={message.analysisResult} 
                        onRequestDetailedAnalysis={(result) => handleRequestDetailedAnalysis(message.id, result)}
                        isRequestingAnalysis={requestingDetailedAnalysis === message.id}
                      />
                    ) : (
                      /* 기본 쿼리 결과 (data 필드가 있는 경우) */
                      message.analysisResult.data && Array.isArray(message.analysisResult.data) && (
                        <BasicAnalysisResult
                          data={message.analysisResult.data}
                          summary={message.analysisResult.summary}
                          visualizable={message.analysisResult.visualizable}
                          chartType={message.analysisResult.chartType}
                        />
                      )
                    )}
                  </div>
                )}
                
                {/* 키워드 분석 시각화 */}
                {message.analysisResult?.keywordAnalysis && (
                  <div className="px-4 mt-4" data-testid="keyword-analysis-container">
                    <KeywordAnalysisChart data={message.analysisResult.keywordAnalysis} />
                  </div>
                )}

                {/* NLP 자연어 분석 시각화 (감성/토픽/연관어/트렌드/엔티티/빈도) */}
                {message.analysisResult?.textAnalysis && (
                  <div className="px-4 mt-4" data-testid="nlp-analysis-container">
                    <NlpAnalysisChart data={message.analysisResult.textAnalysis} />
                  </div>
                )}
                
                {/* 변수 중요도 분석 시각화 */}
                {message.analysisResult?.featureImportance && (
                  <div className="px-4 mt-4" data-testid="feature-importance-container">
                    <FeatureImportanceChart data={message.analysisResult.featureImportance} />
                  </div>
                )}
                
                {/* 데이터 품질 분석 시각화 */}
                {message.analysisResult?.dataQuality && (
                  <div className="px-4 mt-4" data-testid="data-quality-container">
                    <DataQualityChart data={message.analysisResult.dataQuality} />
                  </div>
                )}
                
                {/* 스키마 브라우저 시각화 */}
                {message.analysisResult?.schemaBrowser && (
                  <div className="px-4 mt-4" data-testid="schema-browser-container">
                    <SchemaBrowser data={message.analysisResult.schemaBrowser} />
                  </div>
                )}
                
                {/* 카이제곱 히트맵 시각화 */}
                {message.heatmapData && isChiSquareHeatmapData(message.heatmapData) && (
                  <div className="px-4 mt-4" data-testid="chi-square-heatmap-container">
                    <ChiSquareHeatmap data={message.heatmapData} />
                  </div>
                )}
                
                {/* 🕐 STL 시계열 분해 차트 */}
                {message.timeseriesDecompose && (
                  <div className="px-4 mt-4" data-testid="timeseries-decompose-container">
                    <TimeseriesDecomposeChart {...message.timeseriesDecompose} />
                  </div>
                )}
                
                {/* 📈 ARIMA 시계열 예측 차트 */}
                {message.timeseriesForecast && (
                  <div className="px-4 mt-4" data-testid="timeseries-forecast-container">
                    <TimeseriesForecastChart {...message.timeseriesForecast} />
                  </div>
                )}
                
                {/* 컬럼 매핑 오류 - 사용자 선택 UI */}
                {message.columnError && (
                  <div className="px-4 mt-4" data-testid="column-error-container">
                    <div className="border border-amber-300 dark:border-amber-600 bg-amber-50 dark:bg-amber-900/20 rounded-lg p-4">
                      <div className="flex items-start gap-3">
                        <AlertTriangle className="h-5 w-5 text-amber-500 mt-0.5 shrink-0" />
                        <div className="flex-1 space-y-3">
                          <div>
                            <h4 className="font-medium text-amber-800 dark:text-amber-200">컬럼 매핑 오류</h4>
                            <p className="text-sm text-amber-700 dark:text-amber-300 mt-1">
                              다음 컬럼을 찾을 수 없습니다: <span className="font-mono font-semibold">{message.columnError.invalidColumns.join(', ')}</span>
                            </p>
                          </div>
                          
                          {/* 추천 컬럼 표시 */}
                          {message.columnError.suggestedMappings && Object.keys(message.columnError.suggestedMappings).length > 0 && (
                            <div className="space-y-2">
                              <p className="text-sm font-medium text-amber-800 dark:text-amber-200">추천 컬럼:</p>
                              {Object.entries(message.columnError.suggestedMappings).map(([invalidCol, suggestions]) => (
                                <div key={invalidCol} className="flex flex-wrap items-center gap-2">
                                  <span className="text-xs font-mono bg-amber-200 dark:bg-amber-800 px-2 py-0.5 rounded">
                                    {invalidCol}
                                  </span>
                                  <span className="text-xs text-amber-600 dark:text-amber-400">→</span>
                                  {(suggestions as string[]).map((col) => (
                                    <Button
                                      key={col}
                                      variant="outline"
                                      size="sm"
                                      className="h-6 text-xs bg-white dark:bg-gray-800 hover:bg-amber-100 dark:hover:bg-amber-800"
                                      onClick={() => {
                                        const newQuestion = message.columnError?.originalQuestion?.replace(
                                          new RegExp(invalidCol, 'gi'), 
                                          col
                                        ) || `${col} 분석`;
                                        handleSendMessage(newQuestion);
                                      }}
                                      data-testid={`button-select-column-${col}`}
                                    >
                                      <Columns className="h-3 w-3 mr-1" />
                                      {col}
                                    </Button>
                                  ))}
                                </div>
                              ))}
                            </div>
                          )}
                          
                          {/* 전체 컬럼 목록 (접기/펼치기) */}
                          <details className="text-sm">
                            <summary className="cursor-pointer text-amber-700 dark:text-amber-300 hover:text-amber-900 dark:hover:text-amber-100">
                              사용 가능한 전체 컬럼 보기 ({message.columnError.availableColumns.length}개)
                            </summary>
                            <div className="mt-2 flex flex-wrap gap-1 max-h-32 overflow-y-auto">
                              {message.columnError.availableColumns.map((col) => (
                                <Button
                                  key={col}
                                  variant="ghost"
                                  size="sm"
                                  className="h-6 text-xs font-mono"
                                  onClick={() => {
                                    const newQuestion = `${col} 분석해줘`;
                                    handleSendMessage(newQuestion);
                                  }}
                                  data-testid={`button-column-${col}`}
                                >
                                  {col}
                                </Button>
                              ))}
                            </div>
                          </details>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
                
                {/* 턴바이턴 슬롯 수집 UI */}
                {message.slotTurnContext && (
                  <SlotTurnUI
                    slotTurnContext={message.slotTurnContext}
                    isActive={pendingSlotCtx?.currentSlotKey === message.slotTurnContext.slotKey}
                    multipleSelections={
                      pendingSlotCtx?.currentSlotKey === message.slotTurnContext.slotKey
                        ? pendingSlotCtx.multipleSelections
                        : []
                    }
                    onAnswer={(value) =>
                      handleSlotAnswer(
                        message.slotTurnContext!.slotKey,
                        message.slotTurnContext!.slotLabelKo,
                        value
                      )
                    }
                    onToggleMultiple={(colName) => {
                      if (!pendingSlotCtx) return;
                      const prev = pendingSlotCtx.multipleSelections;
                      const next = prev.includes(colName)
                        ? prev.filter(c => c !== colName)
                        : [...prev, colName];
                      setPendingSlotCtx({ ...pendingSlotCtx, multipleSelections: next });
                    }}
                    onConfirmMultiple={() => {
                      if (!pendingSlotCtx || pendingSlotCtx.multipleSelections.length === 0) return;
                      handleSlotAnswer(
                        message.slotTurnContext!.slotKey,
                        message.slotTurnContext!.slotLabelKo,
                        pendingSlotCtx.multipleSelections,
                        true
                      );
                    }}
                  />
                )}
                
                {/* 📅 기간 설정 요청 UI */}
                {message.dateRangeRequest && (
                  <div className="mt-4 p-4 bg-blue-50 dark:bg-blue-900/20 rounded-lg border border-blue-200 dark:border-blue-800" data-testid="date-range-request">
                    <div className="space-y-4">
                      <div className="flex items-center gap-2">
                        <TrendingUp className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                        <h4 className="font-semibold text-blue-700 dark:text-blue-300">
                          기간 설정 필요
                        </h4>
                        <Badge variant="outline" className="ml-auto">
                          {message.dateRangeRequest.aggregationType === 'monthly' && '월별 분석'}
                          {message.dateRangeRequest.aggregationType === 'weekly' && '주별 분석'}
                          {message.dateRangeRequest.aggregationType === 'daily' && '일별 분석'}
                          {message.dateRangeRequest.aggregationType === 'hourly' && '시간대별 분석'}
                          {message.dateRangeRequest.aggregationType === 'weekday' && '요일별 분석'}
                        </Badge>
                      </div>
                      
                      <div className="bg-white dark:bg-gray-800 p-3 rounded border">
                        <div className="text-sm space-y-1">
                          <p><span className="font-medium">데이터셋:</span> {message.dateRangeRequest.datasetName}</p>
                          <p><span className="font-medium">날짜 컬럼:</span> {message.dateRangeRequest.dateColumn}</p>
                          <p><span className="font-medium">전체 기간:</span> {message.dateRangeRequest.minDate} ~ {message.dateRangeRequest.maxDate} ({message.dateRangeRequest.totalDays}일)</p>
                        </div>
                      </div>
                      
                      <div className="space-y-2">
                        <p className="text-sm text-gray-600 dark:text-gray-300">
                          분석할 기간을 선택하세요:
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            variant="default"
                            size="sm"
                            data-testid="button-date-range-all"
                            onClick={() => {
                              const newQuestion = `${message.dateRangeRequest?.originalQuery} (${message.dateRangeRequest?.minDate} ~ ${message.dateRangeRequest?.maxDate})`;
                              handleSendMessage(newQuestion);
                            }}
                          >
                            전체 기간
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            data-testid="button-date-range-recent-year"
                            onClick={() => {
                              const endDate = new Date(message.dateRangeRequest?.maxDate || '');
                              const startDate = new Date(endDate);
                              startDate.setFullYear(startDate.getFullYear() - 1);
                              const startStr = startDate.toISOString().split('T')[0];
                              const endStr = endDate.toISOString().split('T')[0];
                              const newQuestion = `${message.dateRangeRequest?.originalQuery} (${startStr} ~ ${endStr})`;
                              handleSendMessage(newQuestion);
                            }}
                          >
                            최근 1년
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            data-testid="button-date-range-recent-6months"
                            onClick={() => {
                              const endDate = new Date(message.dateRangeRequest?.maxDate || '');
                              const startDate = new Date(endDate);
                              startDate.setMonth(startDate.getMonth() - 6);
                              const startStr = startDate.toISOString().split('T')[0];
                              const endStr = endDate.toISOString().split('T')[0];
                              const newQuestion = `${message.dateRangeRequest?.originalQuery} (${startStr} ~ ${endStr})`;
                              handleSendMessage(newQuestion);
                            }}
                          >
                            최근 6개월
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            data-testid="button-date-range-recent-3months"
                            onClick={() => {
                              const endDate = new Date(message.dateRangeRequest?.maxDate || '');
                              const startDate = new Date(endDate);
                              startDate.setMonth(startDate.getMonth() - 3);
                              const startStr = startDate.toISOString().split('T')[0];
                              const endStr = endDate.toISOString().split('T')[0];
                              const newQuestion = `${message.dateRangeRequest?.originalQuery} (${startStr} ~ ${endStr})`;
                              handleSendMessage(newQuestion);
                            }}
                          >
                            최근 3개월
                          </Button>
                        </div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">
                          또는 채팅창에 직접 기간을 입력하세요 (예: 2024-01-01 ~ 2024-06-30)
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          <div ref={messagesEndRef} className="h-0" />
        </div>
      </ScrollArea>

      <ChatInput
        onSend={(message, recommendation) => recommendation ? void executeRecommendation(recommendation) : void handleSendMessage(message)}
        disabled={isProcessing || historyPending}
        modelStatus={modelStatus}
        placeholder={historyPending ? "대화 기록 연결 중…" : pendingSlotCtx
          ? `'${pendingSlotCtx.currentSlotLabelKo}' 컬럼명을 직접 입력하거나 위에서 선택하세요...`
          : undefined
        }
      />

      {/* Advanced Analytics Dialog */}
      <Dialog open={showAnalyticsDialog} onOpenChange={setShowAnalyticsDialog}>
        <DialogContent className="max-w-2xl" data-testid="dialog-analytics">
          <DialogHeader>
            <DialogTitle>고급 통계 분석</DialogTitle>
            <DialogDescription>
              {selectedAnalytics?.reason}
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4">
            <div>
              <Label>분석 타입</Label>
              <Select value={selectedAnalysisType} onValueChange={setSelectedAnalysisType}>
                <SelectTrigger data-testid="select-analysis-type">
                  <SelectValue placeholder="분석 타입 선택" />
                </SelectTrigger>
                <SelectContent>
                  {selectedAnalytics?.analysisTypes.map(type => (
                    <SelectItem key={type} value={type}>
                      {type === 'timeseries' && '시계열 분석'}
                      {type === 'clustering' && '군집 분석'}
                      {type === 'differencing' && '차분법 분석'}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {analyticsDataset && selectedAnalysisType && (
              <div className="space-y-3 p-4 border rounded-lg bg-muted/30">
                <p className="text-sm font-medium">데이터셋: {analyticsDataset.name}</p>
                <p className="text-xs text-muted-foreground">
                  컬럼: {(analyticsDataset.columns as string[]).join(', ')}
                </p>
                
                {(selectedAnalysisType === 'differencing' || selectedAnalysisType === 'timeseries') && (
                  <div>
                    <Label className="text-xs">날짜 컬럼</Label>
                    <Select 
                      value={analyticsColumns.dateColumn} 
                      onValueChange={(val) => setAnalyticsColumns(prev => ({ ...prev, dateColumn: val }))}
                    >
                      <SelectTrigger className="h-8">
                        <SelectValue placeholder="선택" />
                      </SelectTrigger>
                      <SelectContent>
                        {(analyticsDataset.columns as string[]).map(col => (
                          <SelectItem key={col} value={col}>{col}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {selectedAnalysisType === 'differencing' && analyticsDataset && (
                  <div>
                    <Label className="text-xs">값 컬럼 (숫자형)</Label>
                    <div className="border rounded-md p-2 space-y-1 max-h-32 overflow-y-auto">
                      {getNumericColumns(analyticsDataset).filter(c => c !== analyticsColumns.dateColumn).map(col => (
                        <label key={col} className="flex items-center gap-2 text-sm cursor-pointer hover-elevate rounded px-2 py-1">
                          <Checkbox
                            checked={analyticsColumns.valueColumns.includes(col)}
                            onCheckedChange={(checked) => {
                              setAnalyticsColumns(prev => ({
                                ...prev,
                                valueColumns: checked
                                  ? [...prev.valueColumns, col]
                                  : prev.valueColumns.filter(c => c !== col)
                              }));
                            }}
                          />
                          <span>{col}</span>
                        </label>
                      ))}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      {analyticsColumns.valueColumns.length}개 선택됨
                    </p>
                  </div>
                )}

                {selectedAnalysisType === 'clustering' && analyticsDataset && (
                  <div>
                    <Label className="text-xs">특성 컬럼 (숫자형, 최소 2개)</Label>
                    <div className="border rounded-md p-2 space-y-1 max-h-32 overflow-y-auto">
                      {getNumericColumns(analyticsDataset).map(col => (
                        <label key={col} className="flex items-center gap-2 text-sm cursor-pointer hover-elevate rounded px-2 py-1">
                          <Checkbox
                            checked={analyticsColumns.featureColumns.includes(col)}
                            onCheckedChange={(checked) => {
                              setAnalyticsColumns(prev => ({
                                ...prev,
                                featureColumns: checked
                                  ? [...prev.featureColumns, col]
                                  : prev.featureColumns.filter(c => c !== col)
                              }));
                            }}
                          />
                          <span>{col}</span>
                        </label>
                      ))}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      {analyticsColumns.featureColumns.length}개 선택됨
                    </p>
                  </div>
                )}

                {selectedAnalysisType === 'timeseries' && analyticsDataset && (
                  <div>
                    <Label className="text-xs">값 컬럼 (숫자형)</Label>
                    <Select 
                      value={analyticsColumns.valueColumn} 
                      onValueChange={(val) => setAnalyticsColumns(prev => ({ ...prev, valueColumn: val }))}
                    >
                      <SelectTrigger className="h-8">
                        <SelectValue placeholder="선택" />
                      </SelectTrigger>
                      <SelectContent>
                        {getNumericColumns(analyticsDataset).filter(c => c !== analyticsColumns.dateColumn).map(col => (
                          <SelectItem key={col} value={col}>{col}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <Button 
                variant="outline" 
                onClick={() => setShowAnalyticsDialog(false)}
                data-testid="button-cancel-analytics"
              >
                취소
              </Button>
              <Button 
                onClick={handleRunAnalytics}
                disabled={analyticsMutation.isPending}
                data-testid="button-run-analytics"
              >
                {analyticsMutation.isPending ? '분석 중...' : '분석 실행'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Timeout Warning Dialog */}
      <Dialog open={showTimeoutWarning} onOpenChange={(open) => {
        if (!open) {
          // 다이얼로그를 닫으면 연장으로 간주
          setShowTimeoutWarning(false);
        }
      }}>
        <DialogContent className="max-w-md" data-testid="dialog-timeout-warning">
          <DialogHeader>
            <DialogTitle>답변 생성 시간 경고</DialogTitle>
            <DialogDescription>
              답변 생성 시간이 110초를 초과했습니다. 약 {remainingTime}초 후에 타임아웃됩니다.
            </DialogDescription>
          </DialogHeader>
          
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">
              계속 기다리시겠습니까, 아니면 지금 중단하시겠습니까?
            </p>
            
            <div className="flex justify-end gap-2">
              <Button 
                variant="outline" 
                onClick={() => {
                  // 취소 - AbortController로 요청 중단
                  if (abortControllerRef.current) {
                    abortControllerRef.current.abort();
                  }
                  setShowTimeoutWarning(false);
                  setIsProcessing(false);
                  setProgressStage(null);
                  setShowProgress(false);
                  
                  toast({
                    title: "답변 생성 취소",
                    description: "사용자가 답변 생성을 중단했습니다.",
                  });
                }}
                data-testid="button-cancel-generation"
              >
                중단
              </Button>
              <Button 
                onClick={() => {
                  // 연장 - 계속 기다림
                  setShowTimeoutWarning(false);
                }}
                data-testid="button-continue-generation"
              >
                계속 기다리기
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Python Visualization Dialog */}
      <Dialog open={showPythonVizDialog} onOpenChange={setShowPythonVizDialog}>
        <DialogContent className="sm:max-w-[800px] max-h-[90vh] overflow-y-auto" data-testid="dialog-python-viz">
          <DialogHeader>
            <DialogTitle>Python 고급 시각화</DialogTitle>
            <DialogDescription>
              matplotlib과 seaborn을 사용한 전문적인 데이터 시각화를 생성합니다.
            </DialogDescription>
          </DialogHeader>
          
          {pythonVizDatasetId && (
            <PythonVisualization datasetId={pythonVizDatasetId} />
          )}
        </DialogContent>
      </Dialog>
      
      {/* ===== 보고서 생성 - 항목 선택 다이얼로그 ===== */}
      <Dialog open={showReportDialog} onOpenChange={open => { setShowReportDialog(open); }}>
        <DialogContent className="sm:max-w-[680px] max-h-[85vh] flex flex-col" data-testid="dialog-report-select">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ClipboardList className="h-5 w-5" />
              보고서 생성
            </DialogTitle>
            <DialogDescription>
              보고서에 포함할 답변을 선택한 후 생성 버튼을 클릭하세요.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 flex-1 overflow-y-auto pr-1">
            {/* 보고서 제목 입력 */}
            <div className="space-y-1.5">
              <Label htmlFor="report-title">보고서 제목</Label>
              <Input
                id="report-title"
                value={reportTitle}
                onChange={e => setReportTitle(e.target.value)}
                placeholder="분석 결과 보고서"
                data-testid="input-report-title"
              />
            </div>

            <Separator />

            {/* 전체 선택/해제 */}
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">
                총 {reportableMessages.length}개 답변 중 {selectedReportMsgIds.size}개 선택됨
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={handleSelectAllReportMsgs}
                className="gap-1.5 text-xs"
                data-testid="button-report-select-all"
              >
                <SquareCheckBig className="h-3.5 w-3.5" />
                {selectedReportMsgIds.size === reportableMessages.length ? '전체 해제' : '전체 선택'}
              </Button>
            </div>

            {/* 메시지 목록 */}
            <div className="space-y-2">
              {reportableMessages.map((msg, idx) => {
                const userQ = findUserQuestion(msg.id);
                const intentBadge = getIntentBadge(msg.intentType);
                const IntentIcon = intentBadge?.icon;
                const isSelected = selectedReportMsgIds.has(msg.id);
                const preview = cleanMessageContent(msg.content).replace(/\n+/g, ' ').slice(0, 120);

                return (
                  <div
                    key={msg.id}
                    className={`rounded-md border p-3 cursor-pointer transition-colors ${
                      isSelected
                        ? 'border-primary bg-primary/5'
                        : 'border-border hover-elevate'
                    }`}
                    onClick={() => handleToggleReportMsg(msg.id)}
                    data-testid={`report-item-${msg.id}`}
                  >
                    <div className="flex items-start gap-3">
                      <Checkbox
                        checked={isSelected}
                        onCheckedChange={() => handleToggleReportMsg(msg.id)}
                        onClick={e => e.stopPropagation()}
                        data-testid={`checkbox-report-${msg.id}`}
                        className="mt-0.5 shrink-0"
                      />
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-mono text-muted-foreground">#{idx + 1}</span>
                          {intentBadge && (
                            <Badge variant={intentBadge.variant} className="gap-1 text-xs">
                              {IntentIcon && <IntentIcon className="h-3 w-3" />}
                              {intentBadge.label}
                            </Badge>
                          )}
                        </div>
                        {userQ && (
                          <p className="text-sm font-medium truncate text-foreground">
                            Q. {userQ}
                          </p>
                        )}
                        <p className="text-xs text-muted-foreground line-clamp-2">{preview}...</p>
                      </div>
                    </div>
                  </div>
                );
              })}

              {reportableMessages.length === 0 && (
                <div className="text-center py-8 text-muted-foreground text-sm">
                  <FileText className="h-8 w-8 mx-auto mb-2 opacity-30" />
                  <p>보고서로 만들 수 있는 답변이 없습니다.</p>
                  <p>먼저 데이터 분석 질문을 입력해 주세요.</p>
                </div>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t">
            <Button
              variant="outline"
              onClick={() => setShowReportDialog(false)}
              data-testid="button-report-cancel"
            >
              취소
            </Button>
            <Button
              onClick={handleGenerateReport}
              disabled={isGeneratingReport || selectedReportMsgIds.size === 0}
              className="gap-1.5"
              data-testid="button-report-generate"
            >
              {isGeneratingReport ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  생성 중...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  보고서 생성 ({selectedReportMsgIds.size}개)
                </>
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ===== 보고서 미리보기 다이얼로그 ===== */}
      <Dialog open={showReportPreview} onOpenChange={setShowReportPreview}>
        <DialogContent className="sm:max-w-[780px] max-h-[90vh] flex flex-col" data-testid="dialog-report-preview">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5" />
              {reportTitle}
            </DialogTitle>
            <DialogDescription>
              선택한 분석 결과를 확인하고 보고서를 다운로드할 수 있습니다.
            </DialogDescription>
          </DialogHeader>

          {/* 보고서 본문 */}
          <div className="flex-1 overflow-y-auto space-y-2">
            <Textarea
              readOnly
              value={generatedReport || ''}
              className="min-h-[400px] font-mono text-xs resize-none"
              data-testid="textarea-report-content"
            />
            {reportChartImages.length > 0 && (
              <section className="space-y-3" data-testid="report-chart-capture-info" aria-label="분석 차트">
                <h3 className="font-medium">분석 차트</h3>
                {reportChartImages.map(({ question, images }, index) =>
                  images.map((src, chartIndex) => (
                    <figure key={`${index}-${chartIndex}`} className="rounded-md border bg-white p-2">
                      <figcaption className="text-sm text-slate-800">{question}</figcaption>
                      <img src={src} alt={`${question} 분석 차트`} className="w-full h-auto" />
                    </figure>
                  )),
                )}
              </section>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 pt-3 border-t flex-wrap">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setShowReportPreview(false);
                setShowReportDialog(true);
              }}
              className="gap-1.5"
              data-testid="button-report-back"
            >
              <ChevronDown className="h-4 w-4 rotate-90" />
              다시 선택
            </Button>
            <div className="flex gap-2 flex-wrap">
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleDownloadReport('docx')}
                disabled={isDownloadingDocx}
                className="gap-1.5"
                data-testid="button-download-docx"
              >
                {isDownloadingDocx ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FileText className="h-4 w-4 text-blue-600" />
                )}
                Word (.docx)
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleDownloadReport('pdf')}
                className="gap-1.5"
                data-testid="button-download-pdf"
              >
                <FileText className="h-4 w-4 text-red-500" />
                PDF 저장
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => handleDownloadReport('md')}
                className="gap-1.5 text-muted-foreground"
                data-testid="button-download-md"
              >
                <Download className="h-4 w-4" />
                MD
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => handleDownloadReport('html')}
                className="gap-1.5 text-muted-foreground"
                data-testid="button-download-html"
              >
                <Download className="h-4 w-4" />
                HTML
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Document Generation Dialog */}
      <Dialog open={showDocumentGeneration} onOpenChange={setShowDocumentGeneration}>
        <DialogContent className="sm:max-w-[700px] max-h-[90vh] overflow-y-auto" data-testid="dialog-document-generation">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FilePlus className="h-5 w-5" />
              문서 작성 도우미
            </DialogTitle>
            <DialogDescription>
              템플릿을 선택하고 각 섹션의 내용을 입력하면 AI가 문서를 작성해 드립니다.
            </DialogDescription>
          </DialogHeader>
          
          <DocumentGeneration 
            onComplete={() => {
              setShowDocumentGeneration(false);
              const completionMessage: Message = {
                id: Date.now().toString(),
                role: 'assistant',
                content: '문서 작성이 완료되었습니다. 다른 문서를 작성하려면 "문서 작성"을 입력해 주세요.',
                intentType: 'document_generation',
              };
              onUpdateMessages(prev => [...prev, completionMessage]);
            }}
            onCancel={() => {
              setShowDocumentGeneration(false);
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
