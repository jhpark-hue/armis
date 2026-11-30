import ChatPipelineEditor from "@/components/chat-pipeline-editor";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import { Brain, Cpu, GitMerge, Play, Plus, Trash2, Edit, ChevronRight, Layers, Network, MessageSquare, Clock, CheckCircle, AlertCircle, Loader2, Settings2, Zap, FlaskConical } from "lucide-react";

// ─── 타입 정의 ───────────────────────────────────────────────────────────────
interface DomainEmbeddingModel {
  id: string;
  name: string;
  modelPath: string;
  domain: string;
  dimension: number;
  weight: string;
  isActive: boolean;
  isBaseModel: boolean;
  status: string;
  description?: string;
  createdAt: string;
}

interface ExpertLlmProfile {
  id: string;
  name: string;
  domain: string;
  modelPath: string;
  intentTypes: string[];
  systemPrompt?: string;
  priority: number;
  isActive: boolean;
  temperature: string;
  maxTokens: number;
  confidenceThreshold: string;
  description?: string;
  createdAt: string;
}

interface PipelineConfig {
  id: string;
  name: string;
  isActive: boolean;
  embeddingFusionStrategy: string;
  baseEmbeddingWeight: string;
  routingStrategy: string;
  topKExperts: number;
  synthesisStrategy: string;
  enableCognitiveSearch: boolean;
  enableQueryExpansion: boolean;
  description?: string;
}

interface PipelineRun {
  id: string;
  query: string;
  expandedQueries: string[];
  detectedIntent: string;
  intentConfidence: string;
  selectedExperts: string[];
  expertResponses: Array<{
    expertName: string;
    domain: string;
    model: string;
    response: string;
    timeMs: number;
    success: boolean;
    error?: string;
  }>;
  synthesisStrategy: string;
  finalResponse: string;
  executionTimeMs: number;
  status: string;
  createdAt: string;
}

// ─── 도메인 및 전략 옵션 ─────────────────────────────────────────────────────
const DOMAINS = ['일반', '수학', '통계', '언어', '코드', '추론', '의료', '법률', '금융'];
const INTENT_TYPES = ['general', 'statistics', 'inference', 'analysis', 'document', 'summary', 'code', 'sql', 'medical', 'legal'];
const EMBEDDING_STRATEGIES = [
  { value: 'weighted', label: '가중 평균 (Weighted Average)' },
  { value: 'max_pool', label: '최대 풀링 (Max Pooling)' },
  { value: 'concat', label: '연결 (Concatenation)' },
];
const ROUTING_STRATEGIES = [
  { value: 'single_best', label: '단일 최적 전문가' },
  { value: 'top_k', label: '상위 K명 병렬 호출' },
  { value: 'all_experts', label: '전체 전문가 호출' },
];
const SYNTHESIS_STRATEGIES = [
  { value: 'weighted_merge', label: '가중 병합 (LLM 활용)' },
  { value: 'chain_of_thought', label: '추론 체인 구성' },
  { value: 'voting', label: '다수결 선택' },
  { value: 'best_only', label: '최고 신뢰도 답변' },
];

// ─── 유틸리티 ────────────────────────────────────────────────────────────────
function DomainBadge({ domain }: { domain: string }) {
  const colors: Record<string, string> = {
    '수학': 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200',
    '통계': 'bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200',
    '언어': 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200',
    '코드': 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200',
    '추론': 'bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-200',
    '의료': 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200',
    '법률': 'bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-200',
    '금융': 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200',
    '일반': 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${colors[domain] || colors['일반']}`}>
      {domain}
    </span>
  );
}

function StatusIcon({ status }: { status: string }) {
  if (status === 'success') return <CheckCircle className="h-4 w-4 text-green-500" />;
  if (status === 'partial') return <AlertCircle className="h-4 w-4 text-yellow-500" />;
  if (status === 'error') return <AlertCircle className="h-4 w-4 text-red-500" />;
  return <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />;
}

// ─── 임베딩 모델 폼 ──────────────────────────────────────────────────────────
const embeddingModelSchema = z.object({
  name: z.string().min(1, '이름을 입력하세요'),
  modelPath: z.string().min(1, '모델 경로를 입력하세요'),
  domain: z.string().min(1, '도메인을 선택하세요'),
  dimension: z.number().int().min(1).default(768),
  weight: z.string().default('0.5'),
  isActive: z.boolean().default(true),
  isBaseModel: z.boolean().default(false),
  description: z.string().optional(),
});

function EmbeddingModelDialog({
  open, onClose, editItem,
}: { open: boolean; onClose: () => void; editItem?: DomainEmbeddingModel | null }) {
  const { toast } = useToast();
  const form = useForm({
    resolver: zodResolver(embeddingModelSchema),
    defaultValues: editItem
      ? { ...editItem, dimension: editItem.dimension, weight: editItem.weight }
      : { name: '', modelPath: '', domain: '일반', dimension: 768, weight: '0.5', isActive: true, isBaseModel: false },
  });

  const mutation = useMutation({
    mutationFn: (data: z.infer<typeof embeddingModelSchema>) =>
      editItem
        ? apiRequest(`/api/language-pipeline/embedding-models/${editItem.id}`, { method: 'PATCH', body: JSON.stringify(data) })
        : apiRequest('/api/language-pipeline/embedding-models', { method: 'POST', body: JSON.stringify(data) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/language-pipeline/embedding-models'] });
      toast({ title: `임베딩 모델 ${editItem ? '수정' : '등록'} 완료` });
      onClose();
    },
    onError: () => toast({ title: '저장 실패', variant: 'destructive' }),
  });

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{editItem ? '임베딩 모델 수정' : '새 임베딩 모델 등록'}</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(d => mutation.mutate(d))} className="space-y-3">
            <FormField control={form.control} name="name" render={({ field }) => (
              <FormItem><FormLabel>모델 표시명</FormLabel>
                <FormControl><Input {...field} placeholder="예: 의료 도메인 임베딩 v1" data-testid="input-embedding-name" /></FormControl>
                <FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="modelPath" render={({ field }) => (
              <FormItem><FormLabel>Ollama 모델 경로</FormLabel>
                <FormControl><Input {...field} placeholder="예: nomic-embed-text:latest" data-testid="input-embedding-path" /></FormControl>
                <FormMessage /></FormItem>
            )} />
            <div className="grid grid-cols-2 gap-3">
              <FormField control={form.control} name="domain" render={({ field }) => (
                <FormItem><FormLabel>도메인</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value}>
                    <FormControl><SelectTrigger data-testid="select-embedding-domain"><SelectValue /></SelectTrigger></FormControl>
                    <SelectContent>{DOMAINS.map(d => <SelectItem key={d} value={d}>{d}</SelectItem>)}</SelectContent>
                  </Select><FormMessage /></FormItem>
              )} />
              <FormField control={form.control} name="dimension" render={({ field }) => (
                <FormItem><FormLabel>임베딩 차원</FormLabel>
                  <FormControl><Input type="number" {...field} onChange={e => field.onChange(parseInt(e.target.value))} data-testid="input-embedding-dim" /></FormControl>
                  <FormMessage /></FormItem>
              )} />
            </div>
            <FormField control={form.control} name="weight" render={({ field }) => (
              <FormItem><FormLabel>융합 가중치 (0.0~1.0)</FormLabel>
                <FormControl><Input {...field} placeholder="0.5" data-testid="input-embedding-weight" /></FormControl>
                <FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="description" render={({ field }) => (
              <FormItem><FormLabel>설명 (선택)</FormLabel>
                <FormControl><Input {...field} placeholder="모델 설명" data-testid="input-embedding-desc" /></FormControl>
              </FormItem>
            )} />
            <div className="flex gap-4">
              <FormField control={form.control} name="isActive" render={({ field }) => (
                <FormItem className="flex items-center gap-2"><Switch checked={field.value} onCheckedChange={field.onChange} data-testid="switch-embedding-active" /><FormLabel className="mb-0">활성화</FormLabel></FormItem>
              )} />
              <FormField control={form.control} name="isBaseModel" render={({ field }) => (
                <FormItem className="flex items-center gap-2"><Switch checked={field.value} onCheckedChange={field.onChange} data-testid="switch-embedding-base" /><FormLabel className="mb-0">기본 모델</FormLabel></FormItem>
              )} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>취소</Button>
              <Button type="submit" disabled={mutation.isPending} data-testid="button-save-embedding">{mutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : '저장'}</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ─── 전문가 LLM 폼 ───────────────────────────────────────────────────────────
const expertProfileSchema = z.object({
  name: z.string().min(1, '이름을 입력하세요'),
  domain: z.string().min(1, '도메인을 선택하세요'),
  modelPath: z.string().min(1, '모델 경로를 입력하세요'),
  intentTypes: z.array(z.string()).default([]),
  systemPrompt: z.string().optional(),
  priority: z.number().int().default(0),
  isActive: z.boolean().default(true),
  temperature: z.string().default('0.3'),
  maxTokens: z.number().int().default(2048),
  confidenceThreshold: z.string().default('0.6'),
  description: z.string().optional(),
});

function ExpertProfileDialog({
  open, onClose, editItem,
}: { open: boolean; onClose: () => void; editItem?: ExpertLlmProfile | null }) {
  const { toast } = useToast();
  const [intentInput, setIntentInput] = useState('');
  const form = useForm({
    resolver: zodResolver(expertProfileSchema),
    defaultValues: editItem
      ? { ...editItem }
      : { name: '', domain: '일반', modelPath: '', intentTypes: [], priority: 0, isActive: true, temperature: '0.3', maxTokens: 2048, confidenceThreshold: '0.6' },
  });

  const mutation = useMutation({
    mutationFn: (data: z.infer<typeof expertProfileSchema>) =>
      editItem
        ? apiRequest(`/api/language-pipeline/expert-profiles/${editItem.id}`, { method: 'PATCH', body: JSON.stringify(data) })
        : apiRequest('/api/language-pipeline/expert-profiles', { method: 'POST', body: JSON.stringify(data) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/language-pipeline/expert-profiles'] });
      toast({ title: `전문가 프로파일 ${editItem ? '수정' : '등록'} 완료` });
      onClose();
    },
    onError: () => toast({ title: '저장 실패', variant: 'destructive' }),
  });

  const intentTypes = form.watch('intentTypes') || [];

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editItem ? '전문가 프로파일 수정' : '새 전문가 LLM 등록'}</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(d => mutation.mutate(d))} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <FormField control={form.control} name="name" render={({ field }) => (
                <FormItem><FormLabel>전문가명</FormLabel>
                  <FormControl><Input {...field} placeholder="예: 수학/통계 전문가" data-testid="input-expert-name" /></FormControl>
                  <FormMessage /></FormItem>
              )} />
              <FormField control={form.control} name="domain" render={({ field }) => (
                <FormItem><FormLabel>도메인</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value}>
                    <FormControl><SelectTrigger data-testid="select-expert-domain"><SelectValue /></SelectTrigger></FormControl>
                    <SelectContent>{DOMAINS.map(d => <SelectItem key={d} value={d}>{d}</SelectItem>)}</SelectContent>
                  </Select><FormMessage /></FormItem>
              )} />
            </div>
            <FormField control={form.control} name="modelPath" render={({ field }) => (
              <FormItem><FormLabel>Ollama 모델 경로</FormLabel>
                <FormControl><Input {...field} placeholder="예: phi4:14b" data-testid="input-expert-model" /></FormControl>
                <FormMessage /></FormItem>
            )} />
            <div className="grid grid-cols-3 gap-3">
              <FormField control={form.control} name="priority" render={({ field }) => (
                <FormItem><FormLabel>우선순위</FormLabel>
                  <FormControl><Input type="number" {...field} onChange={e => field.onChange(parseInt(e.target.value))} data-testid="input-expert-priority" /></FormControl>
                </FormItem>
              )} />
              <FormField control={form.control} name="temperature" render={({ field }) => (
                <FormItem><FormLabel>Temperature</FormLabel>
                  <FormControl><Input {...field} placeholder="0.3" data-testid="input-expert-temp" /></FormControl>
                </FormItem>
              )} />
              <FormField control={form.control} name="maxTokens" render={({ field }) => (
                <FormItem><FormLabel>최대 토큰</FormLabel>
                  <FormControl><Input type="number" {...field} onChange={e => field.onChange(parseInt(e.target.value))} data-testid="input-expert-tokens" /></FormControl>
                </FormItem>
              )} />
            </div>
            <FormField control={form.control} name="intentTypes" render={({ field }) => (
              <FormItem>
                <FormLabel>처리할 인텐트 유형</FormLabel>
                <div className="flex gap-2 flex-wrap mb-1">
                  {field.value?.map(it => (
                    <Badge key={it} variant="secondary" className="gap-1">
                      {it}
                      <button type="button" onClick={() => field.onChange(field.value.filter(v => v !== it))} className="ml-1 hover-elevate rounded-full">×</button>
                    </Badge>
                  ))}
                </div>
                <div className="flex gap-2">
                  <Select onValueChange={v => { const cur = (field.value as string[]) || []; if (!cur.includes(v)) field.onChange([...cur, v]); }}>
                    <SelectTrigger data-testid="select-intent-type"><SelectValue placeholder="인텐트 추가" /></SelectTrigger>
                    <SelectContent>{INTENT_TYPES.map(it => <SelectItem key={it} value={it}>{it}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </FormItem>
            )} />
            <FormField control={form.control} name="systemPrompt" render={({ field }) => (
              <FormItem><FormLabel>시스템 프롬프트 (선택)</FormLabel>
                <FormControl><Textarea {...field} rows={3} placeholder="이 전문가의 역할을 정의하는 시스템 프롬프트를 입력하세요..." data-testid="textarea-expert-prompt" /></FormControl>
              </FormItem>
            )} />
            <FormField control={form.control} name="confidenceThreshold" render={({ field }) => (
              <FormItem><FormLabel>최소 신뢰도 임계값 (0.0~1.0)</FormLabel>
                <FormControl><Input {...field} placeholder="0.6" data-testid="input-expert-threshold" /></FormControl>
              </FormItem>
            )} />
            <FormField control={form.control} name="isActive" render={({ field }) => (
              <FormItem className="flex items-center gap-2">
                <Switch checked={field.value} onCheckedChange={field.onChange} data-testid="switch-expert-active" />
                <FormLabel className="mb-0">활성화</FormLabel>
              </FormItem>
            )} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>취소</Button>
              <Button type="submit" disabled={mutation.isPending} data-testid="button-save-expert">{mutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : '저장'}</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ─── 파이프라인 테스트 패널 ──────────────────────────────────────────────────
function PipelineTestPanel() {
  const { toast } = useToast();
  const [query, setQuery] = useState('');
  const [strategy, setStrategy] = useState<string>('top_k');
  const [synthesisStrategy, setSynthesisStrategy] = useState<string>('weighted_merge');
  const [topK, setTopK] = useState(2);
  const [result, setResult] = useState<any>(null);
  const [expandedExpert, setExpandedExpert] = useState<number | null>(null);

  const runMutation = useMutation({
    mutationFn: () => apiRequest('/api/language-pipeline/run', {
      method: 'POST',
      body: JSON.stringify({ query, strategy, synthesisStrategy, topK }),
    }).then(r => r.json()),
    onSuccess: (data) => {
      setResult(data);
      queryClient.invalidateQueries({ queryKey: ['/api/language-pipeline/runs'] });
    },
    onError: () => toast({ title: '파이프라인 실행 실패', variant: 'destructive' }),
  });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <div>
          <label className="text-sm font-medium mb-1 block">라우팅 전략</label>
          <Select value={strategy} onValueChange={setStrategy}>
            <SelectTrigger data-testid="select-run-strategy"><SelectValue /></SelectTrigger>
            <SelectContent>{ROUTING_STRATEGIES.map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div>
          <label className="text-sm font-medium mb-1 block">합성 전략</label>
          <Select value={synthesisStrategy} onValueChange={setSynthesisStrategy}>
            <SelectTrigger data-testid="select-run-synthesis"><SelectValue /></SelectTrigger>
            <SelectContent>{SYNTHESIS_STRATEGIES.map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div>
          <label className="text-sm font-medium mb-1 block">상위 K명</label>
          <Input type="number" value={topK} onChange={e => setTopK(parseInt(e.target.value))} min={1} max={10} data-testid="input-run-topk" />
        </div>
      </div>

      <div className="flex gap-2">
        <Textarea
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="파이프라인으로 처리할 질문을 입력하세요..."
          rows={3}
          className="flex-1"
          data-testid="textarea-pipeline-query"
        />
        <Button
          onClick={() => runMutation.mutate()}
          disabled={!query.trim() || runMutation.isPending}
          className="self-end"
          data-testid="button-run-pipeline"
        >
          {runMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
          <span className="ml-1">실행</span>
        </Button>
      </div>

      {result && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <StatusIcon status={result.status} />
            <span className="text-sm font-medium">실행 완료</span>
            <Badge variant="outline">{result.totalTimeMs}ms</Badge>
            <Badge variant="secondary">인텐트: {result.detectedIntent}</Badge>
            <Badge variant="outline">신뢰도: {(parseFloat(result.intentConfidence) * 100).toFixed(0)}%</Badge>
          </div>

          {result.expandedQueries?.length > 1 && (
            <div className="rounded-md border p-3 bg-muted/30">
              <p className="text-xs font-medium text-muted-foreground mb-1">인지검색 확장 쿼리</p>
              <div className="flex flex-wrap gap-1">
                {result.expandedQueries.map((q: string, i: number) => (
                  <Badge key={i} variant={i === 0 ? 'default' : 'outline'} className="text-xs">{i === 0 ? '원본' : `확장 ${i}`}: {q}</Badge>
                ))}
              </div>
            </div>
          )}

          {result.hybridEmbedding && (
            <div className="rounded-md border p-3 bg-muted/30">
              <p className="text-xs font-medium text-muted-foreground mb-1">하이브리드 임베딩</p>
              <div className="flex flex-wrap gap-2">
                <Badge variant="outline">차원: {result.hybridEmbedding.dimension}</Badge>
                <Badge variant="outline">전략: {result.hybridEmbedding.strategy}</Badge>
                {result.hybridEmbedding.modelsUsed?.map((m: string) => (
                  <Badge key={m} variant="secondary" className="text-xs">{m}</Badge>
                ))}
              </div>
            </div>
          )}

          <div>
            <p className="text-sm font-medium mb-2">전문가 응답 ({result.expertResponses?.length || 0}개)</p>
            <div className="space-y-2">
              {result.expertResponses?.map((er: any, i: number) => (
                <div key={i} className="rounded-md border overflow-hidden" data-testid={`card-expert-response-${i}`}>
                  <button
                    type="button"
                    className="w-full flex items-center justify-between p-3 hover-elevate text-left"
                    onClick={() => setExpandedExpert(expandedExpert === i ? null : i)}
                  >
                    <div className="flex items-center gap-2">
                      <DomainBadge domain={er.domain} />
                      <span className="text-sm font-medium">{er.expertName}</span>
                      <span className="text-xs text-muted-foreground">{er.model}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {er.success ? <CheckCircle className="h-4 w-4 text-green-500" /> : <AlertCircle className="h-4 w-4 text-red-500" />}
                      <Badge variant="outline">{er.timeMs}ms</Badge>
                      <ChevronRight className={`h-4 w-4 transition-transform ${expandedExpert === i ? 'rotate-90' : ''}`} />
                    </div>
                  </button>
                  {expandedExpert === i && (
                    <div className="border-t p-3 bg-muted/20">
                      <pre className="text-sm whitespace-pre-wrap font-sans">{er.response || er.error || '응답 없음'}</pre>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {result.synthesis?.finalResponse && (
            <div className="rounded-md border p-4 bg-card">
              <div className="flex items-center gap-2 mb-2">
                <GitMerge className="h-4 w-4 text-primary" />
                <p className="text-sm font-medium">합성된 최종 답변</p>
                <Badge variant="secondary">{result.synthesis.strategy}</Badge>
                <Badge variant="outline">{result.synthesis.synthesisTimeMs}ms</Badge>
              </div>
              <p className="text-sm whitespace-pre-wrap leading-relaxed">{result.synthesis.finalResponse}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── 실행 히스토리 ───────────────────────────────────────────────────────────
function RunHistoryPanel() {
  const { data: runs = [], isLoading } = useQuery<PipelineRun[]>({
    queryKey: ['/api/language-pipeline/runs'],
  });
  const [selected, setSelected] = useState<PipelineRun | null>(null);

  if (isLoading) return <div className="flex justify-center p-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  return (
    <div className="grid grid-cols-2 gap-4 h-[600px]">
      <div className="overflow-y-auto space-y-1 pr-2">
        {runs.length === 0 && <p className="text-sm text-muted-foreground text-center py-8">실행 히스토리가 없습니다</p>}
        {runs.map(run => (
          <button
            key={run.id}
            type="button"
            className={`w-full text-left p-3 rounded-md border hover-elevate transition-all ${selected?.id === run.id ? 'border-primary bg-primary/5' : ''}`}
            onClick={() => setSelected(run)}
            data-testid={`button-run-history-${run.id}`}
          >
            <div className="flex items-center justify-between mb-1">
              <div className="flex items-center gap-1.5">
                <StatusIcon status={run.status} />
                <span className="text-xs font-medium">{run.detectedIntent}</span>
              </div>
              <span className="text-xs text-muted-foreground">{run.executionTimeMs}ms</span>
            </div>
            <p className="text-sm line-clamp-2">{run.query}</p>
            <p className="text-xs text-muted-foreground mt-1">
              {new Date(run.createdAt).toLocaleString('ko-KR')}
            </p>
          </button>
        ))}
      </div>

      <div className="overflow-y-auto border rounded-md p-4">
        {!selected ? (
          <div className="flex flex-col items-center justify-center h-full text-muted-foreground">
            <Clock className="h-8 w-8 mb-2 opacity-40" />
            <p className="text-sm">히스토리를 선택하면 상세 내용이 표시됩니다</p>
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <p className="text-xs text-muted-foreground">질의</p>
              <p className="text-sm font-medium">{selected.query}</p>
            </div>
            <div className="flex flex-wrap gap-1">
              <Badge variant="outline">인텐트: {selected.detectedIntent}</Badge>
              <Badge variant="outline">신뢰도: {(parseFloat(selected.intentConfidence || '0') * 100).toFixed(0)}%</Badge>
              <Badge variant="outline">{selected.executionTimeMs}ms</Badge>
              <Badge variant={selected.status === 'success' ? 'default' : 'destructive'}>{selected.status}</Badge>
            </div>
            {selected.expandedQueries?.length > 1 && (
              <div>
                <p className="text-xs text-muted-foreground mb-1">확장 쿼리 ({selected.expandedQueries.length}개)</p>
                <div className="flex flex-wrap gap-1">
                  {selected.expandedQueries.map((q, i) => <Badge key={i} variant="outline" className="text-xs">{q}</Badge>)}
                </div>
              </div>
            )}
            <div>
              <p className="text-xs text-muted-foreground mb-1">선택된 전문가</p>
              <div className="flex flex-wrap gap-1">
                {selected.selectedExperts?.map((e, i) => <DomainBadge key={i} domain={e} />)}
              </div>
            </div>
            {selected.finalResponse && (
              <div>
                <p className="text-xs text-muted-foreground mb-1">최종 응답 (요약)</p>
                <p className="text-sm whitespace-pre-wrap">{selected.finalResponse}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── 메인 페이지 ────────────────────────────────────────────────────────────
export default function LanguagePipelinePage() {
  const { toast } = useToast();
  const [embeddingDialogOpen, setEmbeddingDialogOpen] = useState(false);
  const [expertDialogOpen, setExpertDialogOpen] = useState(false);
  const [editEmbedding, setEditEmbedding] = useState<DomainEmbeddingModel | null>(null);
  const [editExpert, setEditExpert] = useState<ExpertLlmProfile | null>(null);

  const { data: embeddingModels = [], isLoading: embLoading } = useQuery<DomainEmbeddingModel[]>({
    queryKey: ['/api/language-pipeline/embedding-models'],
  });
  const { data: expertProfiles = [], isLoading: expLoading } = useQuery<ExpertLlmProfile[]>({
    queryKey: ['/api/language-pipeline/expert-profiles'],
  });
  const { data: configs = [] } = useQuery<PipelineConfig[]>({
    queryKey: ['/api/language-pipeline/config'],
  });

  const activeConfig = configs.find(c => c.isActive);

  const deleteMutation = useMutation({
    mutationFn: ({ type, id }: { type: 'embedding' | 'expert'; id: string }) =>
      apiRequest(`/api/language-pipeline/${type === 'embedding' ? 'embedding-models' : 'expert-profiles'}/${id}`, { method: 'DELETE' }),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: [`/api/language-pipeline/${vars.type === 'embedding' ? 'embedding-models' : 'expert-profiles'}`] });
      toast({ title: '삭제 완료' });
    },
    onError: () => toast({ title: '삭제 실패', variant: 'destructive' }),
  });

  const configToggleMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiRequest(`/api/language-pipeline/config/${id}`, { method: 'PATCH', body: JSON.stringify({ isActive }) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/language-pipeline/config'] });
      toast({ title: '파이프라인 설정 업데이트 완료' });
    },
  });

  const seedMutation = useMutation({
    mutationFn: () => apiRequest('/api/language-pipeline/seed', { method: 'POST' }).then(r => r.json()),
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ['/api/language-pipeline/embedding-models'] });
      queryClient.invalidateQueries({ queryKey: ['/api/language-pipeline/expert-profiles'] });
      queryClient.invalidateQueries({ queryKey: ['/api/language-pipeline/config'] });
      toast({ title: '초기화 완료', description: data.message });
    },
    onError: () => toast({ title: '초기화 실패', variant: 'destructive' }),
  });

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      {/* 헤더 */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Network className="h-6 w-6 text-primary" />
            언어 파이프라인
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            도메인 임베딩 모델 · 전문가 LLM 라우팅 · 답변 합성 파이프라인 관리
          </p>
        </div>
        <div className="flex items-center gap-2">
          {activeConfig ? (
            <Badge className="gap-1"><Zap className="h-3 w-3" /> 파이프라인 활성화됨: {activeConfig.name}</Badge>
          ) : (
            <Badge variant="outline">파이프라인 비활성</Badge>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => seedMutation.mutate()}
            disabled={seedMutation.isPending}
            data-testid="button-seed-pipeline"
          >
            {seedMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <FlaskConical className="h-4 w-4" />}
            <span className="ml-1">기본값 초기화</span>
          </Button>
        </div>
      </div>

      {/* 파이프라인 구조 시각화 */}
      <Card>
        <CardContent className="pt-4">
          <div className="flex items-center justify-between text-sm flex-wrap gap-2">
            <div className="flex items-center gap-1.5 px-3 py-2 rounded-md bg-muted/50">
              <MessageSquare className="h-4 w-4 text-primary" />
              <span className="font-medium">사용자 질의</span>
            </div>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
            <div className="flex items-center gap-1.5 px-3 py-2 rounded-md bg-muted/50">
              <Brain className="h-4 w-4 text-blue-500" />
              <span className="font-medium">인지검색</span>
            </div>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
            <div className="flex items-center gap-1.5 px-3 py-2 rounded-md bg-muted/50">
              <Layers className="h-4 w-4 text-purple-500" />
              <span className="font-medium">하이브리드 임베딩</span>
            </div>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
            <div className="flex items-center gap-1.5 px-3 py-2 rounded-md bg-muted/50">
              <Cpu className="h-4 w-4 text-orange-500" />
              <span className="font-medium">전문가 라우팅</span>
            </div>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
            <div className="flex items-center gap-1.5 px-3 py-2 rounded-md bg-muted/50">
              <GitMerge className="h-4 w-4 text-green-500" />
              <span className="font-medium">답변 합성</span>
            </div>
          </div>
        </CardContent>
      </Card>

      <Tabs defaultValue="chat-graphs">
        <TabsList className="grid w-full grid-cols-5">
          <TabsTrigger value="chat-graphs">채팅 흐름</TabsTrigger>
          <TabsTrigger value="experts" data-testid="tab-experts">
            <Cpu className="h-4 w-4 mr-1" />전문가 LLM
          </TabsTrigger>
          <TabsTrigger value="embeddings" data-testid="tab-embeddings">
            <Layers className="h-4 w-4 mr-1" />임베딩 모델
          </TabsTrigger>
          <TabsTrigger value="config" data-testid="tab-pipeline-config">
            <Settings2 className="h-4 w-4 mr-1" />파이프라인 설정
          </TabsTrigger>
          <TabsTrigger value="test" data-testid="tab-pipeline-test">
            <Play className="h-4 w-4 mr-1" />테스트/히스토리
          </TabsTrigger>
        </TabsList>

        <TabsContent value="chat-graphs" className="mt-4"><ChatPipelineEditor /></TabsContent>
        {/* 전문가 LLM 탭 */}
        <TabsContent value="experts" className="mt-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
              <div>
                <CardTitle className="text-base">전문가 LLM 프로파일</CardTitle>
                <CardDescription>도메인별 특화 언어 모델 설정. 질의 인텐트에 따라 자동 라우팅됩니다.</CardDescription>
              </div>
              <Button size="sm" onClick={() => { setEditExpert(null); setExpertDialogOpen(true); }} data-testid="button-add-expert">
                <Plus className="h-4 w-4" /><span className="ml-1">전문가 추가</span>
              </Button>
            </CardHeader>
            <CardContent>
              {expLoading ? (
                <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
              ) : expertProfiles.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  <Cpu className="h-10 w-10 mx-auto mb-2 opacity-30" />
                  <p className="text-sm">등록된 전문가가 없습니다.</p>
                  <Button variant="outline" size="sm" className="mt-3" onClick={() => seedMutation.mutate()} data-testid="button-seed-experts">
                    기본 전문가 불러오기
                  </Button>
                </div>
              ) : (
                <div className="space-y-2">
                  {expertProfiles.map(profile => (
                    <div key={profile.id} className="flex items-center gap-3 p-3 rounded-md border hover-elevate" data-testid={`card-expert-${profile.id}`}>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium text-sm">{profile.name}</span>
                          <DomainBadge domain={profile.domain} />
                          {!profile.isActive && <Badge variant="outline" className="text-xs">비활성</Badge>}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">{profile.modelPath} · 우선순위 {profile.priority} · 온도 {profile.temperature}</p>
                        {profile.intentTypes?.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {profile.intentTypes.map(it => <Badge key={it} variant="outline" className="text-xs">{it}</Badge>)}
                          </div>
                        )}
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <Button size="icon" variant="ghost" onClick={() => { setEditExpert(profile); setExpertDialogOpen(true); }} data-testid={`button-edit-expert-${profile.id}`}>
                          <Edit className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="icon" variant="ghost" onClick={() => deleteMutation.mutate({ type: 'expert', id: profile.id })} data-testid={`button-delete-expert-${profile.id}`}>
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 임베딩 모델 탭 */}
        <TabsContent value="embeddings" className="mt-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
              <div>
                <CardTitle className="text-base">도메인 임베딩 모델</CardTitle>
                <CardDescription>기본 임베딩 모델과 도메인 특화 모델을 등록하여 하이브리드 융합을 구성하세요.</CardDescription>
              </div>
              <Button size="sm" onClick={() => { setEditEmbedding(null); setEmbeddingDialogOpen(true); }} data-testid="button-add-embedding">
                <Plus className="h-4 w-4" /><span className="ml-1">모델 추가</span>
              </Button>
            </CardHeader>
            <CardContent>
              {embLoading ? (
                <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
              ) : embeddingModels.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  <Layers className="h-10 w-10 mx-auto mb-2 opacity-30" />
                  <p className="text-sm">등록된 임베딩 모델이 없습니다.</p>
                  <Button variant="outline" size="sm" className="mt-3" onClick={() => seedMutation.mutate()} data-testid="button-seed-embeddings">
                    기본 모델 불러오기
                  </Button>
                </div>
              ) : (
                <div className="space-y-2">
                  {embeddingModels.map(model => (
                    <div key={model.id} className="flex items-center gap-3 p-3 rounded-md border hover-elevate" data-testid={`card-embedding-${model.id}`}>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium text-sm">{model.name}</span>
                          <DomainBadge domain={model.domain} />
                          {model.isBaseModel && <Badge className="text-xs">기본 모델</Badge>}
                          {!model.isActive && <Badge variant="outline" className="text-xs">비활성</Badge>}
                          <Badge variant="outline" className="text-xs">상태: {model.status}</Badge>
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {model.modelPath} · {model.dimension}차원 · 가중치 {model.weight}
                        </p>
                        {model.description && <p className="text-xs text-muted-foreground">{model.description}</p>}
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <Button size="icon" variant="ghost" onClick={() => { setEditEmbedding(model); setEmbeddingDialogOpen(true); }} data-testid={`button-edit-embedding-${model.id}`}>
                          <Edit className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="icon" variant="ghost" onClick={() => deleteMutation.mutate({ type: 'embedding', id: model.id })} data-testid={`button-delete-embedding-${model.id}`}>
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 파이프라인 설정 탭 */}
        <TabsContent value="config" className="mt-4">
          <div className="space-y-3">
            {configs.length === 0 && (
              <div className="text-center py-8 text-muted-foreground border rounded-md">
                <Settings2 className="h-10 w-10 mx-auto mb-2 opacity-30" />
                <p className="text-sm">등록된 파이프라인 설정이 없습니다.</p>
                <Button variant="outline" size="sm" className="mt-3" onClick={() => seedMutation.mutate()} data-testid="button-seed-config">
                  기본 설정 생성
                </Button>
              </div>
            )}
            {configs.map(cfg => (
              <Card key={cfg.id} className={cfg.isActive ? 'border-primary' : ''} data-testid={`card-config-${cfg.id}`}>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <CardTitle className="text-base">{cfg.name}</CardTitle>
                      {cfg.isActive && <Badge><Zap className="h-3 w-3 mr-1" />활성</Badge>}
                    </div>
                    {!cfg.isActive && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => configToggleMutation.mutate({ id: cfg.id, isActive: true })}
                        data-testid={`button-activate-config-${cfg.id}`}
                      >
                        활성화
                      </Button>
                    )}
                  </div>
                  {cfg.description && <CardDescription>{cfg.description}</CardDescription>}
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-sm">
                    <div>
                      <p className="text-xs text-muted-foreground">임베딩 융합 전략</p>
                      <p className="font-medium">{cfg.embeddingFusionStrategy}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">기본 임베딩 가중치</p>
                      <p className="font-medium">{cfg.baseEmbeddingWeight}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">라우팅 전략</p>
                      <p className="font-medium">{cfg.routingStrategy}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">상위 K 전문가</p>
                      <p className="font-medium">{cfg.topKExperts}명</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">합성 전략</p>
                      <p className="font-medium">{cfg.synthesisStrategy}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">인지검색</p>
                      <p className="font-medium">{cfg.enableCognitiveSearch ? '활성화' : '비활성화'}</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        {/* 테스트 / 히스토리 탭 */}
        <TabsContent value="test" className="mt-4">
          <Tabs defaultValue="test-run">
            <TabsList>
              <TabsTrigger value="test-run" data-testid="tab-test-run">
                <Play className="h-4 w-4 mr-1" />파이프라인 실행
              </TabsTrigger>
              <TabsTrigger value="history" data-testid="tab-run-history">
                <Clock className="h-4 w-4 mr-1" />실행 히스토리
              </TabsTrigger>
            </TabsList>
            <TabsContent value="test-run" className="mt-4">
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">파이프라인 직접 실행</CardTitle>
                  <CardDescription>질의를 입력하면 인지검색 → 하이브리드 임베딩 → 전문가 라우팅 → 답변 합성 과정을 실시간으로 확인합니다.</CardDescription>
                </CardHeader>
                <CardContent>
                  <PipelineTestPanel />
                </CardContent>
              </Card>
            </TabsContent>
            <TabsContent value="history" className="mt-4">
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">실행 히스토리</CardTitle>
                  <CardDescription>과거 파이프라인 실행 결과를 확인합니다.</CardDescription>
                </CardHeader>
                <CardContent>
                  <RunHistoryPanel />
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </TabsContent>
      </Tabs>

      {/* 다이얼로그 */}
      <EmbeddingModelDialog
        open={embeddingDialogOpen}
        onClose={() => { setEmbeddingDialogOpen(false); setEditEmbedding(null); }}
        editItem={editEmbedding}
      />
      <ExpertProfileDialog
        open={expertDialogOpen}
        onClose={() => { setExpertDialogOpen(false); setEditExpert(null); }}
        editItem={editExpert}
      />
    </div>
  );
}
