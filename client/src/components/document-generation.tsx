import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FileText, Download, ChevronRight, Check, X, Loader2, RefreshCw, BookOpen } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Label } from "@/components/ui/label";

interface DocumentTemplate {
  id: string;
  name: string;
  description?: string;
  category: string;
  sectionCount: number;
}

interface DocumentSection {
  id: string;
  title: string;
  order: number;
  description?: string;
  slotType: string;
  required: boolean;
  options?: string[];
}

interface DocumentSlotFillingState {
  templateId: string;
  templateName: string;
  sections: DocumentSection[];
  filledSlots: { sectionId: string; value: any }[];
  currentSectionIndex: number;
  status: 'collecting' | 'generating' | 'complete' | 'cancelled';
}

interface GeneratedSection {
  sectionId: string;
  title: string;
  content: string;
}

type Stage = 'select' | 'filling' | 'generating' | 'preview' | 'complete';

interface DocumentGenerationProps {
  onComplete?: () => void;
  onCancel?: () => void;
}

export function DocumentGeneration({ onComplete, onCancel }: DocumentGenerationProps) {
  const { toast } = useToast();
  const [stage, setStage] = useState<Stage>('select');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [documentTitle, setDocumentTitle] = useState<string>('');
  const [sessionState, setSessionState] = useState<DocumentSlotFillingState | null>(null);
  const [currentInput, setCurrentInput] = useState('');
  const [currentPrompt, setCurrentPrompt] = useState<string | null>(null);
  const [generatedSections, setGeneratedSections] = useState<GeneratedSection[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRegisteringToKB, setIsRegisteringToKB] = useState(false);

  const { data: templates = [], isLoading: templatesLoading } = useQuery<DocumentTemplate[]>({
    queryKey: ['/api/document-templates'],
  });

  const startSessionMutation = useMutation({
    mutationFn: async (templateId: string) => {
      const response = await apiRequest('/api/document-generation/start', {
        method: 'POST',
        body: JSON.stringify({ templateId }),
      });
      return response.json();
    },
    onSuccess: (data) => {
      if (data.success) {
        setSessionState(data.state);
        setCurrentPrompt(data.currentPrompt);
        setStage('filling');
      }
    },
    onError: (error: any) => {
      toast({ title: "오류", description: error.message, variant: "destructive" });
    },
  });

  const respondMutation = useMutation({
    mutationFn: async ({ state, input }: { state: DocumentSlotFillingState; input: string }) => {
      const response = await apiRequest('/api/document-generation/respond', {
        method: 'POST',
        body: JSON.stringify({ state, input }),
      });
      return response.json();
    },
    onSuccess: (data) => {
      if (data.success) {
        setSessionState(data.state);
        setCurrentPrompt(data.currentPrompt);
        setCurrentInput('');
        
        if (data.state.status === 'generating') {
          setStage('generating');
          generateFullDocument(data.state);
        }
      } else if (data.error) {
        toast({ title: "입력 오류", description: data.error, variant: "destructive" });
      }
      setIsSubmitting(false);
    },
    onError: (error: any) => {
      toast({ title: "오류", description: error.message, variant: "destructive" });
      setIsSubmitting(false);
    },
  });

  const generateFullMutation = useMutation({
    mutationFn: async (state: DocumentSlotFillingState) => {
      const response = await apiRequest('/api/document-generation/generate-full', {
        method: 'POST',
        body: JSON.stringify({ state }),
      });
      return response.json();
    },
    onSuccess: (data) => {
      if (data.success) {
        setGeneratedSections(data.sections);
        setStage('preview');
      }
    },
    onError: (error: any) => {
      toast({ title: "문서 생성 실패", description: error.message, variant: "destructive" });
      setStage('filling');
    },
  });

  const generateFullDocument = (state: DocumentSlotFillingState) => {
    generateFullMutation.mutate(state);
  };

  const handleTemplateSelect = (templateId: string) => {
    setSelectedTemplateId(templateId);
  };

  const handleStartSession = () => {
    if (selectedTemplateId) {
      startSessionMutation.mutate(selectedTemplateId);
    }
  };

  const handleSubmitInput = () => {
    if (!sessionState || !currentInput.trim()) return;
    setIsSubmitting(true);
    respondMutation.mutate({ state: sessionState, input: currentInput });
  };

  const handleSkip = () => {
    if (!sessionState) return;
    setIsSubmitting(true);
    respondMutation.mutate({ state: sessionState, input: '건너뛰기' });
  };

  const handleExportDocx = async () => {
    if (!sessionState || generatedSections.length === 0) return;
    
    const finalTitle = documentTitle || sessionState.templateName;
    
    try {
      const response = await fetch('/api/document-generation/export-docx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          templateName: finalTitle,
          sections: generatedSections,
        }),
      });
      
      if (!response.ok) throw new Error('다운로드 실패');
      
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${finalTitle}_${new Date().toISOString().slice(0, 10)}.docx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
      
      toast({ title: "다운로드 완료", description: "문서가 다운로드되었습니다" });
      setStage('complete');
    } catch (error: any) {
      toast({ title: "다운로드 실패", description: error.message, variant: "destructive" });
    }
  };

  const handleReset = () => {
    setStage('select');
    setSelectedTemplateId('');
    setDocumentTitle('');
    setSessionState(null);
    setCurrentInput('');
    setCurrentPrompt(null);
    setGeneratedSections([]);
  };

  const handleRegisterToKnowledgeBase = async () => {
    if (!sessionState || generatedSections.length === 0) return;
    
    setIsRegisteringToKB(true);
    try {
      const fullContent = generatedSections.map(section => 
        `## ${section.title}\n\n${section.content}`
      ).join('\n\n');
      
      const finalTitle = (documentTitle || sessionState.templateName).trim();
      
      const res = await fetch('/api/sas/documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          title: finalTitle,
          content: fullContent,
          category: '문서 작성',
          fileType: 'txt',
          size: `${new Blob([fullContent]).size}`,
          isIndexed: true,
        }),
      });
      
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.message || errorData.error || '등록 실패');
      }
      
      queryClient.invalidateQueries({ queryKey: ['/api/sas/documents'] });
      queryClient.invalidateQueries({ queryKey: ['/api/knowledge/filters'] });
      queryClient.invalidateQueries({ queryKey: ['/api/knowledge/documents'] });
      toast({ title: "등록 완료", description: "문서가 지식베이스에 등록되었습니다" });
    } catch (error: any) {
      toast({ title: "등록 실패", description: error.message, variant: "destructive" });
    } finally {
      setIsRegisteringToKB(false);
    }
  };

  const getProgress = () => {
    if (!sessionState) return 0;
    return Math.round((sessionState.currentSectionIndex / sessionState.sections.length) * 100);
  };

  if (templatesLoading) {
    return (
      <Card className="w-full max-w-2xl mx-auto">
        <CardContent className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          <span className="ml-2 text-muted-foreground">템플릿 로딩 중...</span>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="w-full max-w-2xl mx-auto" data-testid="card-document-generation">
      <CardHeader>
        <CardTitle className="flex items-center gap-2" data-testid="title-document-generation">
          <FileText className="h-5 w-5" />
          문서 작성 도우미
        </CardTitle>
        <CardDescription>
          {stage === 'select' && '작성할 문서 템플릿을 선택하세요'}
          {stage === 'filling' && '각 섹션의 내용을 입력해주세요'}
          {stage === 'generating' && 'AI가 문서를 작성하고 있습니다...'}
          {stage === 'preview' && '생성된 문서를 확인하세요'}
          {stage === 'complete' && '문서 작성이 완료되었습니다'}
        </CardDescription>
      </CardHeader>
      
      <CardContent className="space-y-4">
        {stage === 'select' && (
          <div className="space-y-4">
            {templates.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                사용 가능한 템플릿이 없습니다.
              </div>
            ) : (
              <>
                <Select value={selectedTemplateId} onValueChange={handleTemplateSelect}>
                  <SelectTrigger data-testid="select-template">
                    <SelectValue placeholder="문서 템플릿 선택..." />
                  </SelectTrigger>
                  <SelectContent>
                    {templates.map((template) => (
                      <SelectItem 
                        key={template.id} 
                        value={template.id}
                        data-testid={`select-item-template-${template.id}`}
                      >
                        <div className="flex items-center gap-2">
                          <span>{template.name}</span>
                          <Badge variant="outline" className="text-xs">
                            {template.sectionCount}개 섹션
                          </Badge>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                
                {selectedTemplateId && (
                  <>
                    <div className="p-4 bg-muted rounded-lg">
                      {templates.find(t => t.id === selectedTemplateId)?.description || '설명 없음'}
                    </div>
                    
                    <div className="space-y-2">
                      <Label htmlFor="document-title">문서 제목</Label>
                      <Input
                        id="document-title"
                        value={documentTitle}
                        onChange={(e) => setDocumentTitle(e.target.value)}
                        placeholder="문서 제목을 입력하세요..."
                        data-testid="input-document-title"
                      />
                      <p className="text-xs text-muted-foreground">
                        제목을 입력하지 않으면 템플릿 이름이 사용됩니다.
                      </p>
                    </div>
                  </>
                )}
                
                <div className="flex gap-2 justify-end">
                  {onCancel && (
                    <Button variant="outline" onClick={onCancel} data-testid="button-cancel">
                      취소
                    </Button>
                  )}
                  <Button 
                    onClick={handleStartSession} 
                    disabled={!selectedTemplateId || startSessionMutation.isPending}
                    data-testid="button-start-session"
                  >
                    {startSessionMutation.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin mr-2" />
                    ) : null}
                    시작하기
                    <ChevronRight className="h-4 w-4 ml-1" />
                  </Button>
                </div>
              </>
            )}
          </div>
        )}
        
        {stage === 'filling' && sessionState && (
          <div className="space-y-4">
            <div className="flex items-center gap-4">
              <Progress value={getProgress()} className="flex-1" />
              <span className="text-sm text-muted-foreground whitespace-nowrap">
                {sessionState.currentSectionIndex + 1} / {sessionState.sections.length}
              </span>
            </div>
            
            {currentPrompt && (
              <div 
                className="p-4 bg-muted rounded-lg prose prose-sm max-w-none"
                dangerouslySetInnerHTML={{ 
                  __html: currentPrompt
                    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
                    .replace(/\n/g, '<br/>') 
                }}
                data-testid="text-current-prompt"
              />
            )}
            
            <div className="space-y-2">
              {sessionState.sections[sessionState.currentSectionIndex]?.slotType === 'text' && (
                <Textarea
                  value={currentInput}
                  onChange={(e) => setCurrentInput(e.target.value)}
                  placeholder="내용을 입력하세요..."
                  rows={4}
                  data-testid="input-section-content"
                />
              )}
              {sessionState.sections[sessionState.currentSectionIndex]?.slotType !== 'text' && (
                <Input
                  value={currentInput}
                  onChange={(e) => setCurrentInput(e.target.value)}
                  placeholder="내용을 입력하세요..."
                  onKeyDown={(e) => e.key === 'Enter' && handleSubmitInput()}
                  data-testid="input-section-content"
                />
              )}
            </div>
            
            <div className="flex gap-2 justify-between">
              <div className="flex gap-2">
                <Button variant="outline" onClick={handleReset} data-testid="button-reset">
                  <X className="h-4 w-4 mr-1" />
                  처음으로
                </Button>
                {!sessionState.sections[sessionState.currentSectionIndex]?.required && (
                  <Button 
                    variant="ghost" 
                    onClick={handleSkip}
                    disabled={isSubmitting}
                    data-testid="button-skip"
                  >
                    건너뛰기
                  </Button>
                )}
              </div>
              <Button 
                onClick={handleSubmitInput}
                disabled={!currentInput.trim() || isSubmitting}
                data-testid="button-submit-input"
              >
                {isSubmitting ? (
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                ) : null}
                다음
                <ChevronRight className="h-4 w-4 ml-1" />
              </Button>
            </div>
          </div>
        )}
        
        {stage === 'generating' && (
          <div className="flex flex-col items-center justify-center py-12 space-y-4">
            <Loader2 className="h-12 w-12 animate-spin text-primary" />
            <p className="text-lg font-medium">AI가 문서를 작성하고 있습니다...</p>
            <p className="text-sm text-muted-foreground">잠시만 기다려 주세요</p>
          </div>
        )}
        
        {stage === 'preview' && (
          <div className="space-y-4">
            <div className="border rounded-lg p-4 max-h-96 overflow-y-auto">
              <h3 className="text-xl font-bold mb-4" data-testid="text-preview-title">
                {documentTitle || sessionState?.templateName}
              </h3>
              {generatedSections.map((section, index) => (
                <div key={section.sectionId} className="mb-4">
                  <h4 className="font-semibold text-lg border-b pb-1 mb-2">
                    {section.title}
                  </h4>
                  <p className="whitespace-pre-wrap text-sm">{section.content || '(내용 없음)'}</p>
                </div>
              ))}
            </div>
            
            <div className="flex gap-2 justify-between flex-wrap">
              <Button variant="outline" onClick={handleReset} data-testid="button-start-over">
                <RefreshCw className="h-4 w-4 mr-1" />
                다시 시작
              </Button>
              <div className="flex gap-2">
                <Button 
                  variant="outline" 
                  onClick={handleRegisterToKnowledgeBase}
                  disabled={isRegisteringToKB}
                  data-testid="button-register-kb"
                >
                  {isRegisteringToKB ? (
                    <Loader2 className="h-4 w-4 animate-spin mr-1" />
                  ) : (
                    <BookOpen className="h-4 w-4 mr-1" />
                  )}
                  지식베이스 등록
                </Button>
                <Button onClick={handleExportDocx} data-testid="button-download-docx">
                  <Download className="h-4 w-4 mr-1" />
                  DOCX 다운로드
                </Button>
              </div>
            </div>
          </div>
        )}
        
        {stage === 'complete' && (
          <div className="flex flex-col items-center justify-center py-8 space-y-4">
            <div className="rounded-full bg-green-100 p-3">
              <Check className="h-8 w-8 text-green-600" />
            </div>
            <p className="text-lg font-medium">문서 작성이 완료되었습니다!</p>
            <div className="flex gap-2">
              <Button variant="outline" onClick={handleReset} data-testid="button-new-document">
                새 문서 작성
              </Button>
              {onComplete && (
                <Button onClick={onComplete} data-testid="button-complete">
                  완료
                </Button>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default DocumentGeneration;
