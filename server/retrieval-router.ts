/**
 * Retrieval Router - 질문 복잡도 기반 검색 전략 선택
 * 
 * Medium 기사 참조 (Self-Optimizing GraphRAG):
 * - Cognitive routing: 질문 유형에 따라 적합한 검색 전략 선택
 * - 단순 질문 → Vanilla RAG (빠름)
 * - 복잡한 연결 관계 → Deep Search (정확함)
 */

export type RetrievalStrategy = 'vanilla' | 'deep' | 'hybrid' | 'graph';

export interface QueryComplexity {
  score: number;
  level: 'simple' | 'moderate' | 'complex';
  indicators: string[];
}

export interface RetrievalConfig {
  strategy: RetrievalStrategy;
  topK: number;
  similarityThreshold: number;
  useReranking: boolean;
  maxChunks: number;
  reasoningDepth: 'shallow' | 'medium' | 'deep';
}

export interface RoutingDecision {
  strategy: RetrievalStrategy;
  config: RetrievalConfig;
  complexity: QueryComplexity;
  reasoning: string;
}

const SIMPLE_KEYWORDS = [
  '뭐야', '뭔가요', '알려줘', '설명해', '정의',
  'what is', 'define', 'explain', 'tell me',
  '간단히', '요약', '핵심', '기본',
];

const COMPLEX_KEYWORDS = [
  '왜', '어떻게', '비교', '차이점', '관계',
  '원인', '결과', '영향', '분석', '추론',
  'why', 'how', 'compare', 'difference', 'relationship',
  '연결', '상관', '인과', '종합', '심층',
  '전략', '최적화', '개선', '문제해결',
];

const MULTI_HOP_INDICATORS = [
  '그리고', '또한', '뿐만 아니라', '동시에',
  '먼저', '그 다음', '결과적으로', '따라서',
  'and then', 'also', 'furthermore', 'consequently',
  '각각', '모든', '전체', '종합적으로',
];

const GRAPH_INDICATORS = [
  '관계', '연결', '네트워크', '구조',
  '계층', '트리', '그래프', '흐름',
  '의존성', '참조', '링크', '매핑',
];

export function analyzeQueryComplexity(query: string): QueryComplexity {
  const normalizedQuery = query.toLowerCase();
  const indicators: string[] = [];
  let score = 0;

  const simpleMatches = SIMPLE_KEYWORDS.filter(kw => normalizedQuery.includes(kw));
  if (simpleMatches.length > 0) {
    score -= simpleMatches.length * 0.5;
    indicators.push(`단순 키워드: ${simpleMatches.slice(0, 3).join(', ')}`);
  }

  const complexMatches = COMPLEX_KEYWORDS.filter(kw => normalizedQuery.includes(kw));
  if (complexMatches.length > 0) {
    score += complexMatches.length * 1.5;
    indicators.push(`복잡 키워드: ${complexMatches.slice(0, 3).join(', ')}`);
  }

  const multiHopMatches = MULTI_HOP_INDICATORS.filter(kw => normalizedQuery.includes(kw));
  if (multiHopMatches.length > 0) {
    score += multiHopMatches.length * 1.0;
    indicators.push(`다단계 연결: ${multiHopMatches.slice(0, 3).join(', ')}`);
  }

  const graphMatches = GRAPH_INDICATORS.filter(kw => normalizedQuery.includes(kw));
  if (graphMatches.length > 0) {
    score += graphMatches.length * 2.0;
    indicators.push(`그래프 패턴: ${graphMatches.slice(0, 3).join(', ')}`);
  }

  const wordCount = query.split(/\s+/).length;
  if (wordCount > 20) {
    score += 1.5;
    indicators.push(`긴 질문 (${wordCount}단어)`);
  } else if (wordCount > 10) {
    score += 0.5;
  }

  const questionMarks = (query.match(/\?/g) || []).length;
  if (questionMarks > 1) {
    score += questionMarks * 0.5;
    indicators.push(`복합 질문 (${questionMarks}개)`);
  }

  const normalizedScore = Math.max(0, Math.min(10, score));
  
  let level: 'simple' | 'moderate' | 'complex';
  if (normalizedScore < 2) {
    level = 'simple';
  } else if (normalizedScore < 5) {
    level = 'moderate';
  } else {
    level = 'complex';
  }

  return {
    score: normalizedScore,
    level,
    indicators,
  };
}

export function selectRetrievalStrategy(complexity: QueryComplexity): RetrievalConfig {
  switch (complexity.level) {
    case 'simple':
      return {
        strategy: 'vanilla',
        topK: 3,
        similarityThreshold: 0.6,
        useReranking: false,
        maxChunks: 3,
        reasoningDepth: 'shallow',
      };
    
    case 'moderate':
      return {
        strategy: 'hybrid',
        topK: 5,
        similarityThreshold: 0.5,
        useReranking: true,
        maxChunks: 5,
        reasoningDepth: 'medium',
      };
    
    case 'complex':
      return {
        strategy: 'deep',
        topK: 8,
        similarityThreshold: 0.4,
        useReranking: true,
        maxChunks: 8,
        reasoningDepth: 'deep',
      };
    
    default:
      return {
        strategy: 'hybrid',
        topK: 5,
        similarityThreshold: 0.5,
        useReranking: false,
        maxChunks: 5,
        reasoningDepth: 'medium',
      };
  }
}

export function routeQuery(query: string): RoutingDecision {
  const complexity = analyzeQueryComplexity(query);
  const config = selectRetrievalStrategy(complexity);

  let reasoning: string;
  switch (config.strategy) {
    case 'vanilla':
      reasoning = '단순 질문으로 판단되어 빠른 Vanilla RAG를 사용합니다.';
      break;
    case 'hybrid':
      reasoning = '중간 복잡도의 질문으로 키워드+의미 하이브리드 검색을 사용합니다.';
      break;
    case 'deep':
      reasoning = '복잡한 질문으로 판단되어 심층 검색을 수행합니다.';
      break;
    case 'graph':
      reasoning = '관계 기반 질문으로 그래프 검색을 사용합니다.';
      break;
    default:
      reasoning = '기본 하이브리드 검색을 사용합니다.';
  }

  console.log(`🔀 Retrieval Router: ${config.strategy} (complexity: ${complexity.score.toFixed(1)}, level: ${complexity.level})`);
  if (complexity.indicators.length > 0) {
    console.log(`   Indicators: ${complexity.indicators.join(', ')}`);
  }

  return {
    strategy: config.strategy,
    config,
    complexity,
    reasoning,
  };
}

export function adjustConfigBasedOnContext(
  config: RetrievalConfig,
  hasDocuments: boolean,
  conversationLength: number
): RetrievalConfig {
  const adjusted = { ...config };

  if (!hasDocuments) {
    adjusted.topK = Math.min(adjusted.topK, 3);
    adjusted.maxChunks = Math.min(adjusted.maxChunks, 3);
  }

  if (conversationLength > 10) {
    adjusted.similarityThreshold = Math.max(0.3, adjusted.similarityThreshold - 0.1);
  }

  return adjusted;
}

export interface RouterStats {
  totalQueries: number;
  byStrategy: Record<RetrievalStrategy, number>;
  byComplexity: Record<string, number>;
  avgComplexityScore: number;
}

class RetrievalRouterStats {
  private queries: Array<{ strategy: RetrievalStrategy; complexity: QueryComplexity; timestamp: number }> = [];
  private maxHistory = 1000;

  record(decision: RoutingDecision): void {
    this.queries.push({
      strategy: decision.strategy,
      complexity: decision.complexity,
      timestamp: Date.now(),
    });

    if (this.queries.length > this.maxHistory) {
      this.queries.shift();
    }
  }

  getStats(): RouterStats {
    const byStrategy: Record<RetrievalStrategy, number> = {
      vanilla: 0,
      deep: 0,
      hybrid: 0,
      graph: 0,
    };

    const byComplexity: Record<string, number> = {
      simple: 0,
      moderate: 0,
      complex: 0,
    };

    let totalScore = 0;

    for (const q of this.queries) {
      byStrategy[q.strategy]++;
      byComplexity[q.complexity.level]++;
      totalScore += q.complexity.score;
    }

    return {
      totalQueries: this.queries.length,
      byStrategy,
      byComplexity,
      avgComplexityScore: this.queries.length > 0 ? totalScore / this.queries.length : 0,
    };
  }
}

export const routerStats = new RetrievalRouterStats();
