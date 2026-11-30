import { Bot, User, BarChart3, FileText, BookOpen, Loader2, ExternalLink, Check, Copy, RefreshCw, Square, ThumbsUp, ThumbsDown, Sparkles, Search, Brain, PenTool, FileEdit, Heart, Feather, Languages } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useState, useEffect, useMemo, useRef } from "react";
import { useToast } from "@/hooks/use-toast";
import { useAssistantMode } from "@/contexts/assistant-mode-context";

// SAS 결과 카드 컴포넌트 (prop으로 직접 전달받은 경우)
function SasResultCard({ sasResult }: { sasResult: { html: string; model: string; duration?: number } }) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [iframeHeight, setIframeHeight] = useState(400);
  
  useEffect(() => {
    if (!sasResult.html || !iframeRef.current) return;
    
    const iframe = iframeRef.current;
    const handleLoad = () => {
      try {
        const doc = iframe.contentDocument || iframe.contentWindow?.document;
        if (doc) {
          const height = Math.min(doc.body.scrollHeight + 40, 800);
          setIframeHeight(Math.max(height, 200));
        }
      } catch {
        // 크로스 오리진 오류 무시
      }
    };
    
    iframe.addEventListener('load', handleLoad);
    return () => iframe.removeEventListener('load', handleLoad);
  }, [sasResult.html]);
  
  const styledHtml = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body {
          margin: 0;
          padding: 16px;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
          font-size: 13px;
          line-height: 1.5;
          background: transparent;
          color: inherit;
        }
        table {
          border-collapse: collapse;
          margin: 8px 0;
          width: 100%;
          max-width: 100%;
        }
        th, td {
          border: 1px solid #e5e7eb;
          padding: 6px 10px;
          text-align: left;
        }
        th {
          background: #f3f4f6;
          font-weight: 600;
        }
        img, svg {
          max-width: 100%;
          height: auto;
        }
        @media (prefers-color-scheme: dark) {
          body { color: #e5e7eb; }
          th, td { border-color: #4b5563; }
          th { background: #374151; }
        }
      </style>
    </head>
    <body>${sasResult.html}</body>
    </html>
  `;
  
  return (
    <div className="relative rounded-lg border bg-white dark:bg-gray-900 overflow-hidden" data-testid="sas-result-card">
      <div className="flex items-center justify-between px-3 py-2 bg-green-50 dark:bg-green-950/50 border-b border-green-200 dark:border-green-800">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-green-600 dark:text-green-400" />
          <span className="text-sm font-medium text-green-800 dark:text-green-200">SAS 분석 결과</span>
          <span className="text-xs text-green-600 dark:text-green-400">({sasResult.model})</span>
        </div>
        {sasResult.duration && (
          <span className="text-xs text-green-600 dark:text-green-400">{sasResult.duration}ms</span>
        )}
      </div>
      <iframe
        ref={iframeRef}
        srcDoc={styledHtml}
        className="w-full border-0"
        style={{ height: iframeHeight, minHeight: 200 }}
        sandbox="allow-same-origin"
        title="SAS Analysis Result"
        data-testid="sas-result-card-iframe"
      />
    </div>
  );
}

// SAS 결과 HTML 렌더링 컴포넌트 (content 내 마커 방식)
function SasResultRenderer({ content }: { content: string }) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [iframeHeight, setIframeHeight] = useState(400);
  
  // SAS 결과 HTML 추출
  const { textBefore, sasHtml } = useMemo(() => {
    const startMarker = '<!-- SAS_RESULT_START -->';
    const endMarker = '<!-- SAS_RESULT_END -->';
    
    const startIdx = content.indexOf(startMarker);
    const endIdx = content.indexOf(endMarker);
    
    if (startIdx === -1) {
      return { textBefore: content, sasHtml: null };
    }
    
    const before = content.substring(0, startIdx).trim();
    const htmlStart = startIdx + startMarker.length;
    const htmlEnd = endIdx !== -1 ? endIdx : content.length;
    const html = content.substring(htmlStart, htmlEnd).trim();
    
    return { textBefore: before, sasHtml: html };
  }, [content]);
  
  // iframe 높이 자동 조절
  useEffect(() => {
    if (!sasHtml || !iframeRef.current) return;
    
    const iframe = iframeRef.current;
    const handleLoad = () => {
      try {
        const doc = iframe.contentDocument || iframe.contentWindow?.document;
        if (doc) {
          const height = Math.min(doc.body.scrollHeight + 40, 800);
          setIframeHeight(Math.max(height, 200));
        }
      } catch {
        // 크로스 오리진 오류 무시
      }
    };
    
    iframe.addEventListener('load', handleLoad);
    return () => iframe.removeEventListener('load', handleLoad);
  }, [sasHtml]);
  
  if (!sasHtml) {
    return <>{content}</>;
  }
  
  // 다크 모드 스타일 주입
  const styledHtml = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body {
          margin: 0;
          padding: 16px;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
          font-size: 13px;
          line-height: 1.5;
          background: transparent;
          color: inherit;
        }
        table {
          border-collapse: collapse;
          margin: 8px 0;
          width: 100%;
          max-width: 100%;
        }
        th, td {
          border: 1px solid #e5e7eb;
          padding: 6px 10px;
          text-align: left;
        }
        th {
          background: #f3f4f6;
          font-weight: 600;
        }
        .body { margin: 0; padding: 0; }
        @media (prefers-color-scheme: dark) {
          body { color: #e5e7eb; }
          th, td { border-color: #4b5563; }
          th { background: #374151; }
        }
      </style>
    </head>
    <body>${sasHtml}</body>
    </html>
  `;
  
  return (
    <div className="flex flex-col gap-3">
      {/* 텍스트 설명 부분 */}
      {textBefore && (
        <div className="whitespace-pre-wrap">{textBefore}</div>
      )}
      
      {/* SAS HTML 결과 - iframe으로 렌더링 */}
      <div className="relative rounded-lg border bg-white dark:bg-gray-900 overflow-hidden" data-testid="sas-result-container">
        <div className="flex items-center gap-2 px-3 py-2 bg-muted/50 border-b">
          <BarChart3 className="h-4 w-4 text-primary" />
          <span className="text-sm font-medium">SAS 분석 결과</span>
        </div>
        <iframe
          ref={iframeRef}
          srcDoc={styledHtml}
          className="w-full border-0"
          style={{ height: iframeHeight, minHeight: 200 }}
          sandbox="allow-same-origin"
          title="SAS Analysis Result"
          data-testid="sas-result-iframe"
        />
      </div>
    </div>
  );
}

interface OcrBoundingBox {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
}

interface SasResultData {
  html: string;
  model: string;
  duration?: number;
}

interface ChatMessageProps {
  role: "user" | "assistant";
  content: string;
  isStreaming?: boolean;
  onAnalyze?: () => void;
  visualizationOptions?: Array<{ label: string; type: string }>;
  onSelectVisualization?: (option: { label: string; type: string }) => void;
  isAnalyzing?: boolean;
  sources?: Array<{
    filename: string;
    fileType: string;
    fileUrl?: string;
    category?: string;
    chunkIndex: number;
    similarity: number;
    isKnowledgeBase: boolean;
    content?: string;
    ocrBoundingBoxes?: OcrBoundingBox[];
  }>;
  isProcessing?: boolean;
  progressStage?: 'understanding' | 'searching' | 'statistics' | 'generating' | null;
  onStop?: () => void;
  onRegenerate?: () => void;
  onFeedback?: (type: 'positive' | 'negative') => void;
  suggestedQuestions?: string[];
  onSuggestedQuestionClick?: (question: string) => void;
  messageId?: string;
  sasResult?: SasResultData;
}

const getModeDisplayInfo = (mode: string) => {
  switch (mode) {
    case 'work_assistant':
      return { name: '업무비서', Icon: FileEdit, gradient: 'from-amber-500 to-amber-600' };
    case 'counseling_assistant':
      return { name: '상담비서', Icon: Heart, gradient: 'from-teal-500 to-teal-600' };
    case 'english_assistant':
      return { name: '영어비서', Icon: Languages, gradient: 'from-blue-500 to-blue-600' };
    case 'sr_assistant':
    default:
      return { name: '통계 비서', Icon: Bot, gradient: 'from-primary to-primary/80' };
  }
};

export function ChatMessage({ 
  role, 
  content, 
  isStreaming = false, 
  onAnalyze,
  visualizationOptions,
  onSelectVisualization,
  isAnalyzing = false,
  sources,
  isProcessing = false,
  progressStage = null,
  onStop,
  onRegenerate,
  onFeedback,
  suggestedQuestions,
  onSuggestedQuestionClick,
  messageId,
  sasResult
}: ChatMessageProps) {
  const { toast } = useToast();
  const { currentMode } = useAssistantMode();
  const [showOptions, setShowOptions] = useState(false);
  const [showSources, setShowSources] = useState(false);
  const [feedbackGiven, setFeedbackGiven] = useState<'positive' | 'negative' | null>(null);
  const [selectedSource, setSelectedSource] = useState<{
    filename: string;
    content: string;
    chunkIndex: number;
    category?: string;
    fileUrl?: string;
    fileType?: string;
    ocrBoundingBoxes?: OcrBoundingBox[];
  } | null>(null);
  const [imageSize, setImageSize] = useState<{ width: number; height: number } | null>(null);
  
  useEffect(() => {
    if (visualizationOptions && visualizationOptions.length > 0) {
      setShowOptions(true);
    } else {
      setShowOptions(false);
    }
  }, [visualizationOptions]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      toast({ title: "복사됨", description: "응답이 클립보드에 복사되었습니다." });
    } catch {
      toast({ title: "복사 실패", variant: "destructive" });
    }
  };

  const handleFeedback = (type: 'positive' | 'negative') => {
    setFeedbackGiven(type);
    onFeedback?.(type);
    toast({ 
      title: type === 'positive' ? "감사합니다!" : "피드백 감사합니다",
      description: type === 'positive' ? "도움이 되어 기쁩니다." : "더 나은 답변을 위해 개선하겠습니다."
    });
  };

  const getProgressLabel = () => {
    if (!progressStage) return '처리 중...';
    switch (progressStage) {
      case 'understanding':
        return '질문 이해 중...';
      case 'searching':
        return '관련 정보 검색 중...';
      case 'statistics':
        return '통계 계산 중...';
      case 'generating':
        return '답변 생성 중...';
      default:
        return '처리 중...';
    }
  };

  const getProgressValue = () => {
    if (!progressStage) return 10;
    switch (progressStage) {
      case 'understanding':
        return 25;
      case 'searching':
        return 50;
      case 'statistics':
        return 70;
      case 'generating':
        return 90;
      default:
        return 10;
    }
  };

  const progressSteps = [
    { id: 'understanding', label: '이해', Icon: Search },
    { id: 'searching', label: '검색', Icon: BookOpen },
    { id: 'statistics', label: '분석', Icon: BarChart3 },
    { id: 'generating', label: '생성', Icon: PenTool },
  ];

  const getCurrentStepIndex = () => {
    if (!progressStage) return -1;
    return progressSteps.findIndex(s => s.id === progressStage);
  };

  const isCounselingMode = currentMode === 'counseling_assistant';
  
  return (
    <div
      className={cn(
        "flex gap-4 py-6 group",
        role === "user" ? "justify-end px-4" : "justify-start"
      )}
      data-testid={`message-${role}${messageId ? `-${messageId}` : ''}`}
    >
      {role === "assistant" && (() => {
        const modeInfo = getModeDisplayInfo(currentMode);
        const ModeIcon = modeInfo.Icon;
        return (
          <div className="flex flex-col items-center gap-1 shrink-0">
            <div className={cn(
              "flex h-10 w-10 shrink-0 select-none items-center justify-center rounded-full bg-gradient-to-br text-white shadow-md",
              modeInfo.gradient
            )}>
              <ModeIcon className="h-5 w-5" />
            </div>
            <span className="text-xs text-muted-foreground whitespace-nowrap font-medium">{modeInfo.name}</span>
          </div>
        );
      })()}
      <div className="flex flex-col gap-3 max-w-4xl md:max-w-5xl lg:max-w-6xl xl:max-w-7xl">
        <div
          className={cn(
            "rounded-2xl px-5 py-4 relative",
            role === "user"
              ? isCounselingMode 
                ? "bg-gradient-to-br from-amber-50 to-orange-50 dark:from-amber-950/40 dark:to-orange-950/40 text-amber-900 dark:text-amber-100 shadow-md border-2 border-amber-200/60 dark:border-amber-800/40"
                : "bg-primary text-primary-foreground shadow-sm"
              : isCounselingMode
                ? "bg-gradient-to-br from-teal-50/80 to-emerald-50/80 dark:from-teal-950/50 dark:to-emerald-950/50 border-2 border-teal-200/60 dark:border-teal-800/40 shadow-md"
                : "bg-card border shadow-sm"
          )}
        >
          {/* 상담비서 편지지 장식 - 상단 라인 */}
          {isCounselingMode && (
            <div className="absolute top-0 left-0 right-0 h-1 rounded-t-2xl bg-gradient-to-r from-teal-300/50 via-emerald-300/50 to-teal-300/50 dark:from-teal-600/30 dark:via-emerald-600/30 dark:to-teal-600/30" />
          )}
          
          {/* 상담비서 편지지 장식 - 깃펜 아이콘 */}
          {isCounselingMode && role === "assistant" && (
            <div className="absolute -top-2 -right-2 p-1.5 rounded-full bg-gradient-to-br from-teal-100 to-emerald-100 dark:from-teal-900 dark:to-emerald-900 border border-teal-200/60 dark:border-teal-700/40 shadow-sm">
              <Feather className="h-3 w-3 text-teal-600 dark:text-teal-400" />
            </div>
          )}
          
          {/* 상담비서 편지지 장식 - 하트 아이콘 (사용자 메시지) */}
          {isCounselingMode && role === "user" && (
            <div className="absolute -top-2 -left-2 p-1.5 rounded-full bg-gradient-to-br from-amber-100 to-orange-100 dark:from-amber-900 dark:to-orange-900 border border-amber-200/60 dark:border-amber-700/40 shadow-sm">
              <Heart className="h-3 w-3 text-amber-600 dark:text-amber-400 fill-amber-400/50 dark:fill-amber-600/50" />
            </div>
          )}
          <div className={cn(
            "whitespace-pre-wrap break-words leading-relaxed",
            role === "assistant" && "text-foreground"
          )}>
            {/* SAS 결과가 prop으로 전달된 경우: 결과 먼저 표시 후 LLM 해석 */}
            {sasResult ? (
              <div className="flex flex-col gap-4">
                {/* SAS 분석 결과 HTML 표시 */}
                <SasResultCard sasResult={sasResult} />
                
                {/* LLM 해석 (content가 있을 때만) */}
                {content && (
                  <div className="bg-blue-50 dark:bg-blue-950/50 rounded-lg p-4 border border-blue-200 dark:border-blue-800">
                    <div className="flex items-center gap-2 mb-2 text-blue-700 dark:text-blue-300">
                      <Brain className="h-4 w-4" />
                      <span className="text-sm font-medium">AI 분석 해석</span>
                    </div>
                    <div className="text-sm text-blue-900 dark:text-blue-100">
                      {content}
                    </div>
                  </div>
                )}
              </div>
            ) : content.includes('<!-- SAS_RESULT_START -->') ? (
              <SasResultRenderer content={content} />
            ) : (
              content
            )}
            {isStreaming && (
              <span className="ml-1 inline-block h-5 w-0.5 animate-pulse bg-primary rounded-full" />
            )}
          </div>
          
          {/* 상담비서 모드 전용 간단한 로딩 표시 */}
          {role === "assistant" && isProcessing && content === '' && isCounselingMode && (
            <div className="flex items-center gap-3 py-2" data-testid="counseling-loading">
              <div className="flex items-center gap-2 text-teal-600 dark:text-teal-400">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span className="text-sm">마음을 담아 답변을 준비하고 있습니다...</span>
              </div>
              {onStop && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={onStop}
                  className="h-7 text-xs"
                  data-testid="button-stop-counseling"
                >
                  <Square className="h-3 w-3 mr-1 fill-current" />
                  중단
                </Button>
              )}
            </div>
          )}
          
          {/* 진행 상태 표시 (개선된 UI) - 상담비서 모드에서는 숨김 */}
          {role === "assistant" && isProcessing && content === '' && !isCounselingMode && (
            <div className="flex flex-col gap-4 min-w-[380px]" data-testid="progress-overlay">
              {/* 진행 단계 스텝 인디케이터 */}
              <div className="flex items-center justify-between gap-2 px-2">
                {progressSteps.map((step, idx) => {
                  const currentIdx = getCurrentStepIndex();
                  const isActive = step.id === progressStage;
                  const isCompleted = currentIdx > idx;
                  const isPending = currentIdx < idx;
                  
                  const StepIcon = step.Icon;
                  return (
                    <div key={step.id} className="flex items-center flex-1">
                      <div className="flex flex-col items-center gap-1.5">
                        <div className={cn(
                          "flex items-center justify-center w-10 h-10 rounded-full transition-all duration-300",
                          isActive && "bg-primary text-primary-foreground shadow-lg scale-110",
                          isCompleted && "bg-primary/20 text-primary",
                          isPending && "bg-muted text-muted-foreground"
                        )}>
                          {isCompleted ? (
                            <Check className="h-5 w-5" />
                          ) : isActive ? (
                            <Loader2 className="h-5 w-5 animate-spin" />
                          ) : (
                            <StepIcon className="h-5 w-5" />
                          )}
                        </div>
                        <span className={cn(
                          "text-xs font-medium transition-colors",
                          isActive && "text-primary",
                          isCompleted && "text-muted-foreground",
                          isPending && "text-muted-foreground/60"
                        )}>
                          {step.label}
                        </span>
                      </div>
                      {idx < progressSteps.length - 1 && (
                        <div className={cn(
                          "flex-1 h-0.5 mx-2 rounded-full transition-colors",
                          currentIdx > idx ? "bg-primary/50" : "bg-muted"
                        )} />
                      )}
                    </div>
                  );
                })}
              </div>

              {/* 현재 상태 메시지 */}
              <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
                <Sparkles className="h-4 w-4 text-primary animate-pulse" />
                <span>{getProgressLabel()}</span>
              </div>
              
              {/* 프로그레스 바 */}
              <Progress value={getProgressValue()} className="h-1.5" data-testid="progress-bar" />
              
              {/* 중단 버튼 */}
              {onStop && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={onStop}
                  className="self-center"
                  data-testid="button-stop-generation"
                >
                  <Square className="h-3 w-3 mr-2 fill-current" />
                  중단
                </Button>
              )}
            </div>
          )}
        </div>

        {/* 액션 버튼들 (복사, 재생성, 피드백) - 응답 완료 후 표시 */}
        {role === "assistant" && content && !isStreaming && !isProcessing && (
          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  onClick={handleCopy}
                  data-testid="button-copy-response"
                >
                  <Copy className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>복사</TooltipContent>
            </Tooltip>

            {onRegenerate && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    onClick={onRegenerate}
                    data-testid="button-regenerate"
                  >
                    <RefreshCw className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>다시 생성</TooltipContent>
              </Tooltip>
            )}

            <div className="w-px h-4 bg-border mx-1" />

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className={cn("h-8 w-8", feedbackGiven === 'positive' && "text-green-500")}
                  onClick={() => handleFeedback('positive')}
                  disabled={feedbackGiven !== null}
                  data-testid="button-feedback-positive"
                >
                  <ThumbsUp className={cn("h-4 w-4", feedbackGiven === 'positive' && "fill-current")} />
                </Button>
              </TooltipTrigger>
              <TooltipContent>도움이 됐어요</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className={cn("h-8 w-8", feedbackGiven === 'negative' && "text-red-500")}
                  onClick={() => handleFeedback('negative')}
                  disabled={feedbackGiven !== null}
                  data-testid="button-feedback-negative"
                >
                  <ThumbsDown className={cn("h-4 w-4", feedbackGiven === 'negative' && "fill-current")} />
                </Button>
              </TooltipTrigger>
              <TooltipContent>개선이 필요해요</TooltipContent>
            </Tooltip>
          </div>
        )}

        {/* 빠른 응답 제안 버튼들 */}
        {role === "assistant" && suggestedQuestions && suggestedQuestions.length > 0 && !isStreaming && !isProcessing && (
          <div className="flex flex-col gap-2 mt-2">
            <span className="text-xs text-muted-foreground flex items-center gap-1">
              <Sparkles className="h-3 w-3" />
              관련 질문
            </span>
            <div className="flex flex-wrap gap-2">
              {suggestedQuestions.map((question, idx) => (
                <Button
                  key={idx}
                  variant="outline"
                  size="sm"
                  className="text-xs h-auto py-1.5 px-3 whitespace-normal text-left"
                  onClick={() => onSuggestedQuestionClick?.(question)}
                  data-testid={`button-suggested-question-${idx}`}
                >
                  {question}
                </Button>
              ))}
            </div>
          </div>
        )}

        {/* 출처 정보 표시 */}
        {role === "assistant" && sources && sources.length > 0 && (
          <div className="flex flex-col gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowSources(!showSources)}
              className="self-start text-xs text-muted-foreground hover:text-foreground"
              data-testid="button-toggle-sources"
            >
              <BookOpen className="h-3 w-3 mr-1" />
              {showSources ? '출처 숨기기' : `출처 ${sources.length}개`}
            </Button>
            
            {showSources && (
              <div className="flex flex-col gap-2 p-3 bg-muted/30 rounded-lg border border-border">
                <div className="flex flex-col gap-2">
                  {sources.map((source, idx) => (
                    <Button
                      key={idx}
                      variant="ghost"
                      className="flex items-start gap-2 text-xs h-auto py-2 px-3 justify-start hover-elevate"
                      onClick={() => {
                        if (source.content) {
                          setSelectedSource({
                            filename: source.filename,
                            content: source.content,
                            chunkIndex: source.chunkIndex,
                            category: source.category,
                            fileUrl: source.fileUrl,
                            fileType: source.fileType,
                            ocrBoundingBoxes: source.ocrBoundingBoxes,
                          });
                          setImageSize(null);
                        }
                      }}
                      disabled={!source.content}
                      data-testid={`source-${idx}`}
                    >
                      {source.isKnowledgeBase ? (
                        <BookOpen className="h-4 w-4 mt-0.5 text-primary flex-shrink-0" />
                      ) : (
                        <FileText className="h-4 w-4 mt-0.5 text-accent flex-shrink-0" />
                      )}
                      <div className="flex-1 min-w-0 text-left">
                        <div className="font-medium truncate flex items-center gap-2" title={source.filename}>
                          <span>{source.filename}</span>
                          {source.content && (
                            <ExternalLink className="h-3 w-3 flex-shrink-0" />
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-muted-foreground">
                          {source.isKnowledgeBase && source.category && (
                            <Badge variant="outline" className="text-xs">
                              {source.category}
                            </Badge>
                          )}
                          <Badge variant="secondary" className="text-xs">
                            유사도 {(source.similarity * 100).toFixed(0)}%
                          </Badge>
                        </div>
                      </div>
                    </Button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
        
        {role === "assistant" && !isStreaming && onAnalyze && visualizationOptions && visualizationOptions.length > 0 && (
          <div className="flex flex-col gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowOptions(!showOptions)}
              disabled={isAnalyzing}
              data-testid="button-data-analysis"
              className="self-start"
            >
              <BarChart3 className={`h-4 w-4 mr-2 ${isAnalyzing ? 'animate-pulse' : ''}`} />
              {isAnalyzing ? '분석 중...' : '데이터 시각화'}
            </Button>
            
            {showOptions && (
              <div className="flex flex-wrap gap-2 p-3 bg-muted/30 rounded-lg border border-border">
                <span className="text-xs text-muted-foreground w-full mb-1">시각화 유형 선택:</span>
                {visualizationOptions.map((option, idx) => (
                  <Button
                    key={idx}
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      if (onSelectVisualization) {
                        onSelectVisualization(option);
                        setShowOptions(false);
                      }
                    }}
                    data-testid={`button-viz-option-${idx}`}
                  >
                    {option.label}
                  </Button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      {role === "user" && (
        <div className="flex flex-col items-center gap-1 shrink-0">
          <div className="flex h-10 w-10 shrink-0 select-none items-center justify-center rounded-full bg-muted shadow-sm">
            <User className="h-5 w-5" />
          </div>
          <span className="text-xs text-muted-foreground whitespace-nowrap font-medium">사용자</span>
        </div>
      )}

      {/* 출처 상세 보기 Dialog */}
      <Dialog open={selectedSource !== null} onOpenChange={(open) => !open && setSelectedSource(null)}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto" data-testid="dialog-source-detail">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5" />
              {selectedSource?.filename}
            </DialogTitle>
            <DialogDescription className="flex items-center gap-2 text-sm">
              {selectedSource?.category && (
                <Badge variant="outline" className="text-xs">
                  {selectedSource.category}
                </Badge>
              )}
              <span>청크 {(selectedSource?.chunkIndex ?? 0) + 1}</span>
              {selectedSource?.fileType === 'image' && (
                <Badge variant="secondary" className="text-xs">이미지 OCR</Badge>
              )}
            </DialogDescription>
          </DialogHeader>
          
          {selectedSource?.fileType === 'image' && selectedSource?.fileUrl && (
            <div className="mt-4">
              <div className="text-sm font-medium text-muted-foreground mb-2">
                원본 이미지 (OCR 영역 표시):
              </div>
              <div className="relative inline-block border border-border rounded-lg overflow-hidden bg-muted/30">
                <img 
                  src={selectedSource.fileUrl} 
                  alt={selectedSource.filename}
                  className="max-w-full h-auto"
                  onLoad={(e) => {
                    const img = e.target as HTMLImageElement;
                    setImageSize({ width: img.naturalWidth, height: img.naturalHeight });
                  }}
                  data-testid="source-image-preview"
                />
                {imageSize && selectedSource.ocrBoundingBoxes && selectedSource.ocrBoundingBoxes.length > 0 && (
                  <svg 
                    className="absolute top-0 left-0 w-full h-full pointer-events-none"
                    viewBox={`0 0 ${imageSize.width} ${imageSize.height}`}
                    preserveAspectRatio="xMidYMid meet"
                  >
                    {selectedSource.ocrBoundingBoxes.map((box, idx) => (
                      <rect
                        key={idx}
                        x={box.x}
                        y={box.y}
                        width={box.width}
                        height={box.height}
                        fill="none"
                        stroke="red"
                        strokeWidth={Math.max(1, Math.min(imageSize.width, imageSize.height) / 500)}
                        opacity={0.7 + (box.confidence * 0.3)}
                        data-testid={`ocr-box-${idx}`}
                      />
                    ))}
                  </svg>
                )}
              </div>
              {selectedSource.ocrBoundingBoxes && (
                <div className="mt-2 text-xs text-muted-foreground">
                  {selectedSource.ocrBoundingBoxes.length}개 단어 영역 감지됨
                </div>
              )}
            </div>
          )}
          
          <div className="mt-4">
            <div className="text-sm font-medium text-muted-foreground mb-2">
              {selectedSource?.fileType === 'image' ? 'OCR 추출 텍스트:' : '문서 내용:'}
            </div>
            <div className="bg-muted/50 rounded-lg p-4 border border-border">
              <p className="text-sm whitespace-pre-wrap break-words">
                {selectedSource?.content}
              </p>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
