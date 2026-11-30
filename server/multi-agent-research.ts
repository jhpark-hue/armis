/**
 * Multi-Agent Research System for Document Tracking
 * Doc-Researcher 패턴 기반 멀티에이전트 아키텍처
 * 
 * 에이전트 구성:
 * - Orchestrator: 질문 분해 및 작업 분배
 * - Retriever: RAG 기반 문서 검색
 * - Analyzer: 문서 분석 및 인사이트 추출
 * - Synthesizer: 결과 종합 및 최종 응답 생성
 */

import { storage } from "./storage";

// TrackedDocumentInfo 타입 (schema에서 추론된 타입과 호환)
interface TrackedDocumentInfo {
  id: string;
  title: string;
  filename: string;
  fileType: string;
  fileSize: number;
  categoryId: string | null;
  weekNumber: number | null;
  year: number | null;
  yearMonth: number | null;
  reportDate: Date | null;
  projectName: string | null;
  author: string | null;
  rawContent: string | null;
  structuredData: any;
  isIndexed: boolean;
  isGraphIndexed: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// 에이전트 타입 정의
export type AgentType = 'orchestrator' | 'retriever' | 'analyzer' | 'synthesizer';

// 에이전트 상태
export type AgentStatus = 'idle' | 'working' | 'completed' | 'failed';

// 서브태스크 정의
export interface SubTask {
  id: string;
  type: 'retrieve' | 'analyze' | 'compare' | 'summarize' | 'predict';
  query: string;
  context?: string;
  priority: number;
  status: AgentStatus;
  result?: SubTaskResult;
}

// 서브태스크 결과
export interface SubTaskResult {
  success: boolean;
  data?: any;
  documents?: TrackedDocumentInfo[];
  insights?: string[];
  evidence?: Evidence[];
  error?: string;
}

// 증거 (출처 추적용)
export interface Evidence {
  documentId: string;
  documentTitle: string;
  excerpt: string;
  relevanceScore: number;
  pageNumber?: number;
}

// 멀티에이전트 리서치 결과
export interface MultiAgentResearchResult {
  success: boolean;
  query: string;
  decomposedQuestions: string[];
  subTasks: SubTask[];
  synthesizedAnswer: string;
  evidence: Evidence[];
  confidence: number;
  processingTime: number;
  agentLogs: AgentLog[];
}

// 에이전트 로그
export interface AgentLog {
  agent: AgentType;
  action: string;
  timestamp: Date;
  details?: any;
}

/**
 * Orchestrator Agent
 * 복잡한 질문을 분해하고 하위 에이전트에 작업을 분배합니다.
 */
export class OrchestratorAgent {
  private logs: AgentLog[] = [];

  /**
   * 질문을 분석하고 서브태스크로 분해합니다.
   */
  async decomposeQuery(query: string): Promise<SubTask[]> {
    this.log('decompose_query', { query });
    
    const subTasks: SubTask[] = [];
    const normalized = query.toLowerCase();
    
    // 복합 질문 패턴 감지
    const isComparisonQuery = /비교|차이|변화|vs|대비/.test(normalized);
    const isTimeRangeQuery = /(\d+)\s*주차.*(\d+)\s*주차|(\d+)\s*월.*(\d+)\s*월/.test(normalized);
    const isTrendQuery = /추이|추세|변화|트렌드/.test(normalized);
    const isPredictionQuery = /예측|전망|향후|앞으로/.test(normalized);
    const isSummaryQuery = /요약|정리|현황|종합/.test(normalized);
    const isIssueQuery = /이슈|문제|리스크|위험/.test(normalized);
    
    let taskId = 0;
    
    // 1. 검색 태스크 (항상 필요)
    subTasks.push({
      id: `task-${taskId++}`,
      type: 'retrieve',
      query: this.extractSearchQuery(query),
      priority: 1,
      status: 'idle'
    });
    
    // 2. 비교 태스크
    if (isComparisonQuery || isTimeRangeQuery) {
      const ranges = this.extractTimeRanges(query);
      subTasks.push({
        id: `task-${taskId++}`,
        type: 'compare',
        query: `${ranges.from}~${ranges.to} 기간 비교 분석`,
        context: JSON.stringify(ranges),
        priority: 2,
        status: 'idle'
      });
    }
    
    // 3. 분석 태스크
    if (isTrendQuery || isIssueQuery) {
      subTasks.push({
        id: `task-${taskId++}`,
        type: 'analyze',
        query: isTrendQuery ? '추이 분석' : '이슈 분석',
        priority: 2,
        status: 'idle'
      });
    }
    
    // 4. 예측 태스크
    if (isPredictionQuery) {
      subTasks.push({
        id: `task-${taskId++}`,
        type: 'predict',
        query: '향후 전망 예측',
        priority: 3,
        status: 'idle'
      });
    }
    
    // 5. 요약 태스크 (마지막에 항상 실행)
    if (isSummaryQuery || subTasks.length > 1) {
      subTasks.push({
        id: `task-${taskId++}`,
        type: 'summarize',
        query: '결과 종합 및 요약',
        priority: 10,
        status: 'idle'
      });
    }
    
    this.log('tasks_created', { count: subTasks.length });
    return subTasks;
  }

  /**
   * 검색 쿼리 추출
   */
  private extractSearchQuery(query: string): string {
    // 핵심 키워드 추출
    const keywords = query
      .replace(/[0-9]+\s*주차/g, '')
      .replace(/[0-9]+\s*월/g, '')
      .replace(/비교|차이|변화|요약|정리|예측|향후|전망/g, '')
      .trim();
    return keywords || query;
  }

  /**
   * 시간 범위 추출
   */
  private extractTimeRanges(query: string): { from: string; to: string } {
    const weekMatch = query.match(/(\d+)\s*주차.*?(\d+)\s*주차/);
    if (weekMatch) {
      return { from: `${weekMatch[1]}주차`, to: `${weekMatch[2]}주차` };
    }
    
    const monthMatch = query.match(/(\d+)\s*월.*?(\d+)\s*월/);
    if (monthMatch) {
      return { from: `${monthMatch[1]}월`, to: `${monthMatch[2]}월` };
    }
    
    return { from: '최근', to: '현재' };
  }

  private log(action: string, details?: any) {
    this.logs.push({
      agent: 'orchestrator',
      action,
      timestamp: new Date(),
      details
    });
  }

  getLogs(): AgentLog[] {
    return this.logs;
  }
}

/**
 * Retriever Agent
 * RAG 시스템을 통해 관련 문서를 검색합니다.
 */
export class RetrieverAgent {
  private logs: AgentLog[] = [];

  /**
   * 문서 검색 실행
   */
  async retrieve(task: SubTask): Promise<SubTaskResult> {
    this.log('retrieve_start', { query: task.query });
    
    try {
      // 문서 추적 시스템에서 관련 문서 검색
      const documents = await this.searchDocuments(task.query);
      
      // 증거 추출
      const evidence = this.extractEvidence(documents, task.query);
      
      this.log('retrieve_complete', { documentCount: documents.length });
      
      return {
        success: true,
        documents,
        evidence,
        insights: [`${documents.length}개의 관련 문서를 찾았습니다.`]
      };
    } catch (error) {
      this.log('retrieve_error', { error: String(error) });
      return {
        success: false,
        error: String(error)
      };
    }
  }

  /**
   * 문서 검색 (storage 연동)
   */
  private async searchDocuments(query: string): Promise<TrackedDocumentInfo[]> {
    const allDocuments = await storage.getTrackedDocuments() as TrackedDocumentInfo[];
    
    // 키워드 기반 필터링
    const keywords = query.toLowerCase().split(/\s+/).filter(k => k.length > 1);
    
    if (keywords.length === 0) {
      return allDocuments.slice(0, 10); // 최근 10개
    }
    
    const scored = allDocuments.map(doc => {
      let score = 0;
      const summary = doc.structuredData?.summary || doc.rawContent?.substring(0, 200) || '';
      const docText = `${doc.title} ${summary}`.toLowerCase();
      
      for (const keyword of keywords) {
        if (docText.includes(keyword)) {
          score += 1;
        }
      }
      
      return { doc, score };
    });
    
    return scored
      .filter(s => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 10)
      .map(s => s.doc);
  }

  /**
   * 증거 추출
   */
  private extractEvidence(documents: TrackedDocumentInfo[], query: string): Evidence[] {
    return documents.slice(0, 5).map((doc, index) => {
      const summary = doc.structuredData?.summary || doc.rawContent?.substring(0, 200) || doc.title;
      return {
        documentId: String(doc.id),
        documentTitle: doc.title,
        excerpt: typeof summary === 'string' ? summary.substring(0, 200) : doc.title,
        relevanceScore: 1 - (index * 0.1),
        pageNumber: 1
      };
    });
  }

  private log(action: string, details?: any) {
    this.logs.push({
      agent: 'retriever',
      action,
      timestamp: new Date(),
      details
    });
  }

  getLogs(): AgentLog[] {
    return this.logs;
  }
}

/**
 * Analyzer Agent
 * 검색된 문서를 분석하고 인사이트를 추출합니다.
 */
export class AnalyzerAgent {
  private logs: AgentLog[] = [];

  /**
   * 문서 분석 실행
   */
  async analyze(task: SubTask, documents: TrackedDocumentInfo[]): Promise<SubTaskResult> {
    this.log('analyze_start', { taskType: task.type, documentCount: documents.length });
    
    try {
      let insights: string[] = [];
      let data: any = {};
      
      switch (task.type) {
        case 'compare':
          const compareResult = await this.compareDocuments(documents, task.context);
          insights = compareResult.insights;
          data = compareResult.data;
          break;
          
        case 'analyze':
          const analyzeResult = await this.analyzeContent(documents, task.query);
          insights = analyzeResult.insights;
          data = analyzeResult.data;
          break;
          
        case 'predict':
          const predictResult = await this.predictTrends(documents);
          insights = predictResult.insights;
          data = predictResult.data;
          break;
          
        default:
          insights = ['일반 분석 완료'];
      }
      
      this.log('analyze_complete', { insightCount: insights.length });
      
      return {
        success: true,
        data,
        insights
      };
    } catch (error) {
      this.log('analyze_error', { error: String(error) });
      return {
        success: false,
        error: String(error)
      };
    }
  }

  /**
   * 문서 비교 분석
   */
  private async compareDocuments(documents: TrackedDocumentInfo[], contextJson?: string): Promise<{ insights: string[]; data: any }> {
    const insights: string[] = [];
    
    if (documents.length < 2) {
      return { insights: ['비교할 문서가 부족합니다.'], data: {} };
    }
    
    // 시간순 정렬
    const sorted = [...documents].sort((a, b) => 
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    
    insights.push(`${sorted.length}개 문서 비교 분석`);
    insights.push(`기간: ${first.title} ~ ${last.title}`);
    
    // 진척률 변화 분석 (structuredData에서 추출)
    const progressChanges = sorted.map(doc => ({
      title: doc.title,
      progress: doc.structuredData?.progress || 0
    }));
    
    if (progressChanges.some(p => p.progress > 0)) {
      const firstProgress = progressChanges[0]?.progress || 0;
      const lastProgress = progressChanges[progressChanges.length - 1]?.progress || 0;
      const change = lastProgress - firstProgress;
      
      insights.push(`진척률 변화: ${firstProgress}% → ${lastProgress}% (${change > 0 ? '+' : ''}${change}%)`);
    }
    
    return { 
      insights,
      data: { 
        documentCount: documents.length,
        progressChanges
      }
    };
  }

  /**
   * 콘텐츠 분석
   */
  private async analyzeContent(documents: TrackedDocumentInfo[], query: string): Promise<{ insights: string[]; data: any }> {
    const insights: string[] = [];
    
    // 이슈 추출
    const issues: string[] = [];
    for (const doc of documents) {
      if (doc.structuredData?.issues) {
        issues.push(...(doc.structuredData.issues as string[]));
      }
    }
    
    if (issues.length > 0) {
      insights.push(`발견된 이슈: ${issues.length}개`);
      insights.push(...issues.slice(0, 3).map((issue, i) => `${i + 1}. ${issue}`));
    }
    
    // 키워드 빈도 분석
    const keywordCounts: Record<string, number> = {};
    for (const doc of documents) {
      const summary = doc.structuredData?.summary || doc.rawContent?.substring(0, 200) || '';
      const text = `${doc.title} ${summary}`;
      const words = text.split(/\s+/).filter(w => w.length > 2);
      for (const word of words) {
        keywordCounts[word] = (keywordCounts[word] || 0) + 1;
      }
    }
    
    const topKeywords = Object.entries(keywordCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([word]) => word);
    
    if (topKeywords.length > 0) {
      insights.push(`주요 키워드: ${topKeywords.join(', ')}`);
    }
    
    return {
      insights,
      data: { issues, topKeywords }
    };
  }

  /**
   * 트렌드 예측
   */
  private async predictTrends(documents: TrackedDocumentInfo[]): Promise<{ insights: string[]; data: any }> {
    const insights: string[] = [];
    
    // 최근 문서 기반 예측
    const recent = documents.slice(0, 3);
    
    if (recent.length > 0) {
      insights.push('최근 동향 기반 예측:');
      
      // 진척률 추세 분석
      const progressValues = recent.map(d => d.structuredData?.progress || 0).filter(p => p > 0);
      if (progressValues.length >= 2) {
        const trend = progressValues[progressValues.length - 1] - progressValues[0];
        const avgChange = trend / (progressValues.length - 1);
        const prediction = Math.min(100, Math.max(0, progressValues[progressValues.length - 1] + avgChange));
        
        insights.push(`예상 진척률: ${prediction.toFixed(1)}% (추세 ${avgChange > 0 ? '+' : ''}${avgChange.toFixed(1)}%/주)`);
      }
      
      // 이슈 예측
      insights.push('주의 필요 사항: 기존 이슈의 지속적 모니터링 권장');
    }
    
    return {
      insights,
      data: { basedOnDocuments: recent.length }
    };
  }

  private log(action: string, details?: any) {
    this.logs.push({
      agent: 'analyzer',
      action,
      timestamp: new Date(),
      details
    });
  }

  getLogs(): AgentLog[] {
    return this.logs;
  }
}

/**
 * Synthesizer Agent
 * 모든 분석 결과를 종합하여 최종 응답을 생성합니다.
 */
export class SynthesizerAgent {
  private logs: AgentLog[] = [];

  /**
   * 결과 종합
   */
  async synthesize(
    query: string,
    subTasks: SubTask[],
    evidence: Evidence[]
  ): Promise<string> {
    this.log('synthesize_start', { taskCount: subTasks.length });
    
    const sections: string[] = [];
    
    // 헤더
    sections.push(`## 분석 결과\n`);
    
    // 검색 결과 요약
    const retrieveTask = subTasks.find(t => t.type === 'retrieve');
    if (retrieveTask?.result?.success) {
      const docCount = retrieveTask.result.documents?.length || 0;
      sections.push(`### 관련 문서\n- ${docCount}개의 관련 문서를 분석했습니다.\n`);
    }
    
    // 분석 인사이트 종합
    const allInsights: string[] = [];
    for (const task of subTasks) {
      if (task.result?.insights) {
        allInsights.push(...task.result.insights);
      }
    }
    
    if (allInsights.length > 0) {
      sections.push(`### 주요 발견사항\n`);
      for (const insight of allInsights.slice(0, 10)) {
        sections.push(`- ${insight}`);
      }
      sections.push('');
    }
    
    // 증거 출처
    if (evidence.length > 0) {
      sections.push(`### 참조 문서\n`);
      for (const e of evidence.slice(0, 3)) {
        sections.push(`- **${e.documentTitle}** (관련도: ${(e.relevanceScore * 100).toFixed(0)}%)`);
      }
      sections.push('');
    }
    
    this.log('synthesize_complete', { sectionCount: sections.length });
    
    return sections.join('\n');
  }

  private log(action: string, details?: any) {
    this.logs.push({
      agent: 'synthesizer',
      action,
      timestamp: new Date(),
      details
    });
  }

  getLogs(): AgentLog[] {
    return this.logs;
  }
}

/**
 * Multi-Agent Research Coordinator
 * 모든 에이전트를 조율하여 복잡한 질문에 대한 리서치를 수행합니다.
 */
export class MultiAgentResearchCoordinator {
  private orchestrator: OrchestratorAgent;
  private retriever: RetrieverAgent;
  private analyzer: AnalyzerAgent;
  private synthesizer: SynthesizerAgent;

  constructor() {
    this.orchestrator = new OrchestratorAgent();
    this.retriever = new RetrieverAgent();
    this.analyzer = new AnalyzerAgent();
    this.synthesizer = new SynthesizerAgent();
  }

  /**
   * 멀티에이전트 리서치 실행
   */
  async research(query: string): Promise<MultiAgentResearchResult> {
    const startTime = Date.now();
    
    try {
      // 1. Orchestrator: 질문 분해
      const subTasks = await this.orchestrator.decomposeQuery(query);
      const decomposedQuestions = subTasks.map(t => t.query);
      
      // 2. Retriever: 문서 검색 (첫 번째 태스크)
      const retrieveTask = subTasks.find(t => t.type === 'retrieve');
      let documents: TrackedDocumentInfo[] = [];
      let allEvidence: Evidence[] = [];
      
      if (retrieveTask) {
        retrieveTask.status = 'working';
        retrieveTask.result = await this.retriever.retrieve(retrieveTask);
        retrieveTask.status = retrieveTask.result.success ? 'completed' : 'failed';
        
        if (retrieveTask.result.documents) {
          documents = retrieveTask.result.documents;
        }
        if (retrieveTask.result.evidence) {
          allEvidence.push(...retrieveTask.result.evidence);
        }
      }
      
      // 3. Analyzer: 분석 태스크들 실행
      for (const task of subTasks.filter(t => ['compare', 'analyze', 'predict'].includes(t.type))) {
        task.status = 'working';
        task.result = await this.analyzer.analyze(task, documents);
        task.status = task.result.success ? 'completed' : 'failed';
      }
      
      // 4. Synthesizer: 결과 종합
      const synthesizedAnswer = await this.synthesizer.synthesize(query, subTasks, allEvidence);
      
      // 5. 모든 에이전트 로그 수집
      const agentLogs = [
        ...this.orchestrator.getLogs(),
        ...this.retriever.getLogs(),
        ...this.analyzer.getLogs(),
        ...this.synthesizer.getLogs()
      ];
      
      // 신뢰도 계산
      const successfulTasks = subTasks.filter(t => t.status === 'completed').length;
      const confidence = successfulTasks / subTasks.length;
      
      return {
        success: true,
        query,
        decomposedQuestions,
        subTasks,
        synthesizedAnswer,
        evidence: allEvidence,
        confidence,
        processingTime: Date.now() - startTime,
        agentLogs
      };
    } catch (error) {
      return {
        success: false,
        query,
        decomposedQuestions: [],
        subTasks: [],
        synthesizedAnswer: `분석 중 오류가 발생했습니다: ${String(error)}`,
        evidence: [],
        confidence: 0,
        processingTime: Date.now() - startTime,
        agentLogs: []
      };
    }
  }

  /**
   * 질문이 멀티에이전트 처리가 필요한지 판단
   */
  static requiresMultiAgent(query: string): boolean {
    const normalized = query.toLowerCase();
    
    // 복합 질문 패턴
    const complexPatterns = [
      /비교.*분석/,
      /추이.*예측/,
      /(\d+)\s*주차.*(\d+)\s*주차/,
      /(\d+)\s*월.*(\d+)\s*월/,
      /종합.*분석/,
      /전체.*현황.*분석/,
      /이슈.*해결.*방안/
    ];
    
    return complexPatterns.some(pattern => pattern.test(normalized));
  }
}

// 싱글톤 인스턴스
let coordinatorInstance: MultiAgentResearchCoordinator | null = null;

export function getMultiAgentCoordinator(): MultiAgentResearchCoordinator {
  if (!coordinatorInstance) {
    coordinatorInstance = new MultiAgentResearchCoordinator();
  }
  return coordinatorInstance;
}
