import { INTENT_EXAMPLES } from '@shared/intent-examples';
import type { IntentType } from '@shared/intent-types';
import { generateEmbedding as ollamaGenerateEmbedding, getEmbeddingModelName } from './ollama-client';

interface IntentEmbedding {
  intent: IntentType;
  embedding: number[];
  example: string;
}

let intentEmbeddingsCache: IntentEmbedding[] | null = null;
let embeddingUnavailable: boolean = false;
let embeddingUnavailableAt: number = 0;
const EMBEDDING_RETRY_INTERVAL = 5 * 60 * 1000; // 5분 후 재시도
let initializationPromise: Promise<IntentEmbedding[] | null> | null = null;

/**
 * 텍스트를 임베딩 벡터로 변환 (Ollama 기반)
 * 실패 시 null 반환 (graceful degradation)
 */
async function generateEmbedding(text: string): Promise<number[] | null> {
  return ollamaGenerateEmbedding(text);
}

/**
 * 코사인 유사도 계산
 */
function cosineSimilarity(a: number[], b: number[]): number {
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  
  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * 동시성 제한이 있는 병렬 임베딩 생성
 * @param tasks 임베딩 작업 목록
 * @param concurrency 최대 동시 처리 수
 */
async function parallelEmbedWithLimit<T>(
  tasks: (() => Promise<T | null>)[],
  concurrency: number
): Promise<(T | null)[]> {
  const results: (T | null)[] = new Array(tasks.length).fill(null);
  let index = 0;

  async function worker(): Promise<void> {
    while (index < tasks.length) {
      const i = index++;
      results[i] = await tasks[i]();
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, tasks.length) }, worker);
  await Promise.all(workers);
  return results;
}

/**
 * Intent 예시 문장들의 임베딩 생성 (내부 함수)
 * 병렬 처리(동시 3개)로 초기화 시간 단축 + 전체 60초 타임아웃 적용
 */
async function doInitializeIntentEmbeddings(): Promise<IntentEmbedding[] | null> {
  try {
    console.log(`📊 [IntentClassifier] Generating intent embeddings using ${getEmbeddingModelName()} (parallel, concurrency=3)...`);

    // 전체 예시 목록 평탄화
    const allExamples: Array<{ intent: IntentType; example: string }> = [];
    for (const intentExample of INTENT_EXAMPLES) {
      for (const example of intentExample.examples) {
        allExamples.push({ intent: intentExample.intent, example });
      }
    }

    // 첫 번째 임베딩으로 모델 가용성 빠르게 확인 (타임아웃 15초 이내)
    const testEmbedding = await generateEmbedding(allExamples[0].example);
    if (!testEmbedding) {
      console.log('ℹ️ [IntentClassifier] 임베딩 모델 사용 불가 → 키워드 기반 분류로 동작');
      console.log(`   다운로드 방법: ./scripts/pull-ollama-models.sh`);
      embeddingUnavailable = true;
      embeddingUnavailableAt = Date.now();
      return null;
    }

    // 전체 60초 타임아웃으로 병렬 임베딩 생성 (동시 3개씩)
    const tasks = allExamples.map(({ intent, example }) => async () => {
      const embedding = await generateEmbedding(example);
      if (!embedding) return null;
      return { intent, embedding, example } as IntentEmbedding;
    });

    const INIT_TIMEOUT_MS = parseInt(process.env.INTENT_EMBEDDING_TIMEOUT || '60000', 10);
    const timeoutPromise = new Promise<null>((_, reject) =>
      setTimeout(() => reject(new Error(`Intent embedding init timeout (${INIT_TIMEOUT_MS}ms)`)), INIT_TIMEOUT_MS)
    );

    const rawResults = await Promise.race([
      parallelEmbedWithLimit(tasks, 3),
      timeoutPromise,
    ]);

    if (!rawResults) return null;

    // null 결과(개별 실패) 필터링
    const embeddings = rawResults.filter((r): r is IntentEmbedding => r !== null);

    if (embeddings.length === 0) {
      embeddingUnavailable = true;
      embeddingUnavailableAt = Date.now();
      return null;
    }

    intentEmbeddingsCache = embeddings;
    console.log(`✅ [IntentClassifier] Generated ${embeddings.length}/${allExamples.length} intent embeddings (dim: ${embeddings[0]?.embedding.length || 0})`);
    return embeddings;
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    console.log(`ℹ️ [IntentClassifier] 임베딩 초기화 실패: ${errorMsg}`);
    embeddingUnavailable = true;
    embeddingUnavailableAt = Date.now();
    return null;
  }
}

/**
 * Intent 예시 문장들의 임베딩 생성 및 캐싱
 * 동시 요청 시 동일한 Promise를 공유하여 중복 초기화 방지
 * 임베딩 모델 불가 시 null 반환
 */
export async function initializeIntentEmbeddings(): Promise<IntentEmbedding[] | null> {
  if (intentEmbeddingsCache) {
    return intentEmbeddingsCache;
  }
  
  // 실패 후 5분이 지나지 않았으면 재시도하지 않음
  if (embeddingUnavailable && Date.now() - embeddingUnavailableAt < EMBEDDING_RETRY_INTERVAL) {
    return null;
  }
  
  // 재시도 가능한 시간이 지났으면 상태 초기화
  if (embeddingUnavailable) {
    embeddingUnavailable = false;
  }
  
  if (initializationPromise) {
    return initializationPromise;
  }
  
  initializationPromise = doInitializeIntentEmbeddings().finally(() => {
    initializationPromise = null;
  });
  
  return initializationPromise;
}

export interface EmbeddingIntentResult {
  intent: IntentType;
  confidence: number;
  topMatches: Array<{
    intent: IntentType;
    similarity: number;
    example: string;
  }>;
}

/**
 * 임베딩 기반 Intent 분류
 * 
 * @param text 사용자 질문
 * @param topK 상위 K개 유사 예시 사용 (기본값: 5)
 * @returns Intent 및 신뢰도, 임베딩 불가 시 null 반환
 */
export async function classifyIntentByEmbedding(
  text: string,
  topK: number = 5
): Promise<EmbeddingIntentResult | null> {
  const intentEmbeddings = await initializeIntentEmbeddings();
  if (!intentEmbeddings || intentEmbeddings.length === 0) {
    return null;
  }
  
  const queryEmbedding = await generateEmbedding(text);
  if (!queryEmbedding) {
    return null;
  }
  
  const similarities = intentEmbeddings.map(ie => ({
    intent: ie.intent,
    similarity: cosineSimilarity(queryEmbedding, ie.embedding),
    example: ie.example,
  }));
  
  similarities.sort((a, b) => b.similarity - a.similarity);
  
  const topMatches = similarities.slice(0, topK);
  
  const intentScores = new Map<IntentType, number>();
  let totalWeight = 0;
  
  topMatches.forEach((match, index) => {
    const weight = 1.0 - (index * 0.1);
    const weightedScore = match.similarity * weight;
    
    const current = intentScores.get(match.intent) || 0;
    intentScores.set(match.intent, current + weightedScore);
    totalWeight += weight;
  });
  
  const normalizedScores: Array<{ intent: IntentType; score: number }> = [];
  intentScores.forEach((score, intent) => {
    normalizedScores.push({
      intent,
      score: score / totalWeight,
    });
  });
  
  normalizedScores.sort((a, b) => b.score - a.score);
  const bestIntent = normalizedScores[0];
  
  console.log(`[IntentClassifier] Embedding scores:`, normalizedScores.map(s => `${s.intent}:${s.score.toFixed(3)}`).join(', '));
  
  return {
    intent: bestIntent.intent,
    confidence: bestIntent.score,
    topMatches: topMatches,
  };
}

/**
 * 하이브리드 Intent 분류 (키워드 + 임베딩)
 * 임베딩 불가 시 키워드 기반으로 fallback
 * 
 * @param text 사용자 질문
 * @param keywordScores 키워드 기반 점수 객체 { statistics: number, inference: number }
 * @returns 통합 Intent 결과
 */
export async function classifyIntentHybrid(
  text: string,
  keywordScores: { statistics: number; inference: number; sas_viya?: number }
): Promise<{
  intent: IntentType;
  confidence: number;
  method: 'keyword' | 'embedding' | 'hybrid';
}> {
  const hasSasWord = /\bsas\b/i.test(text);
  const sasAnalysisKeywords = ['분석', '회귀', '로지스틱', '선형', '상관', '예측', '모델', 'regression', 'logistic', 'linear', 'correlation'];
  const hasSasAnalysis = hasSasWord && sasAnalysisKeywords.some(kw => text.toLowerCase().includes(kw));
  const sasViyaScore = hasSasAnalysis ? 1.5 : (hasSasWord ? 0.8 : 0);
  
  const embeddingResult = await classifyIntentByEmbedding(text);
  
  const maxKeywordScore = Math.max(keywordScores.statistics, keywordScores.inference, sasViyaScore, 1.0);
  const normalizedKeywordScores = {
    statistics: Math.min(keywordScores.statistics / maxKeywordScore, 1.0),
    inference: Math.min(keywordScores.inference / maxKeywordScore, 1.0),
    general: 0.3,
    sas_viya: Math.min(sasViyaScore / maxKeywordScore, 1.0),
  };
  
  if (!embeddingResult) {
    const entries = Object.entries(normalizedKeywordScores) as Array<[IntentType, number]>;
    entries.sort((a, b) => b[1] - a[1]);
    const [bestIntent, bestScore] = entries[0];
    
    console.log(`[IntentClassifier] Keyword-only (embedding unavailable): ${bestIntent} (${bestScore.toFixed(3)})`);
    
    return {
      intent: bestIntent,
      confidence: bestScore,
      method: 'keyword',
    };
  }
  
  const KEYWORD_WEIGHT = 0.6;
  const EMBEDDING_WEIGHT = 0.4;
  
  const hybridScores = {
    statistics: 
      (normalizedKeywordScores.statistics * KEYWORD_WEIGHT) +
      (embeddingResult.intent === 'statistics' ? embeddingResult.confidence * EMBEDDING_WEIGHT : 0),
    inference:
      (normalizedKeywordScores.inference * KEYWORD_WEIGHT) +
      (embeddingResult.intent === 'inference' ? embeddingResult.confidence * EMBEDDING_WEIGHT : 0),
    general:
      (normalizedKeywordScores.general * KEYWORD_WEIGHT) +
      (embeddingResult.intent === 'general' ? embeddingResult.confidence * EMBEDDING_WEIGHT : 0),
    sas_viya:
      (normalizedKeywordScores.sas_viya * KEYWORD_WEIGHT) +
      (embeddingResult.intent === 'sas_viya' ? embeddingResult.confidence * EMBEDDING_WEIGHT : 0),
  };
  
  const entries = Object.entries(hybridScores) as Array<[IntentType, number]>;
  entries.sort((a, b) => b[1] - a[1]);
  const [bestIntent, bestScore] = entries[0];
  
  console.log(`[IntentClassifier] Hybrid scores:`, 
    `Statistics:${hybridScores.statistics.toFixed(3)}, ` +
    `Inference:${hybridScores.inference.toFixed(3)}, ` +
    `General:${hybridScores.general.toFixed(3)}, ` +
    `SAS_Viya:${hybridScores.sas_viya.toFixed(3)}`
  );
  
  let method: 'keyword' | 'embedding' | 'hybrid';
  if (keywordScores.statistics < 1.0 && keywordScores.inference < 1.0) {
    method = 'embedding';
  } else if (Math.abs(normalizedKeywordScores[bestIntent as 'statistics' | 'inference' | 'general'] - 
                      (embeddingResult.intent === bestIntent ? embeddingResult.confidence : 0)) < 0.2) {
    method = 'hybrid';
  } else {
    method = 'keyword';
  }
  
  return {
    intent: bestIntent,
    confidence: bestScore,
    method,
  };
}

/**
 * 임베딩 캐시 초기화 (모델 다운로드 후 재시도용)
 */
export function resetEmbeddingCache(): void {
  intentEmbeddingsCache = null;
  embeddingUnavailable = false;
  initializationPromise = null;
  console.log('[IntentClassifier] Embedding cache reset');
}

/**
 * 임베딩 모델 상태 확인
 */
export function getEmbeddingStatus(): {
  available: boolean;
  model: string;
  cachedEmbeddings: number;
} {
  return {
    available: !embeddingUnavailable && intentEmbeddingsCache !== null,
    model: getEmbeddingModelName(),
    cachedEmbeddings: intentEmbeddingsCache?.length || 0,
  };
}
