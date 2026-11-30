/**
 * 임베딩 기반 하이브리드 컬럼 매칭 시스템
 * 
 * 1단계: 임베딩으로 상위 N개 후보 컬럼 추출 (빠름, 저비용)
 * 2단계: LLM에게 후보 컬럼만 제공하여 최종 선택 (정확도 ↑, 토큰 ↓)
 */

import { generateEmbedding as ollamaGenerateEmbedding } from './ollama-client';
import { generateEmbedding as openaiGenerateEmbedding } from './openai-client';

interface ColumnCandidate {
  column: string;
  similarity: number;
  matchedTerm: string;
}

interface ColumnMatchResult {
  candidates: ColumnCandidate[];
  method: 'embedding' | 'keyword' | 'fallback';
  processingTime: number;
}

// 컬럼 임베딩 캐시 (데이터셋별) - 스키마 해시 기반 무효화 포함
interface CachedEmbeddings {
  schemaHash: string; // 컬럼 목록의 해시
  embeddings: Map<string, number[]>;
}
const columnEmbeddingCache: Map<string, CachedEmbeddings> = new Map();

// 임베딩 제공자 사용 불가 플래그 (반복 재시도 방지)
let embeddingProviderUnavailable: boolean = false;

/**
 * 컬럼 목록의 해시 생성 (스키마 변경 감지용)
 * 대소문자 구분, 순서 유지하여 정확한 식별 보장
 */
function generateSchemaHash(columns: string[]): string {
  // 순서 유지 + 대소문자 구분 (정확한 식별)
  return columns.map((col, idx) => `${idx}:${col}`).join('|');
}

// 한국어 불용어 (컬럼 매칭에서 제외)
const STOPWORDS = new Set([
  '의', '가', '이', '은', '는', '을', '를', '에', '에서', '로', '으로', '와', '과',
  '도', '만', '까지', '부터', '보다', '처럼', '같이', '대로', '에게', '한테',
  '해서', '하고', '하면', '하는', '한', '할', '했', '될', '된', '되는',
  '그', '저', '이', '그것', '저것', '이것', '뭐', '무엇', '어떤', '어느',
  '좀', '잘', '더', '가장', '제일', '많이', '적게', '크게', '작게',
  '보여', '보여줘', '알려', '알려줘', '해줘', '해주세요', '주세요', '분석', '조회',
]);

// 동의어 확장 사전 (질문 용어 → 가능한 컬럼명 변형)
const TERM_EXPANSIONS: Record<string, string[]> = {
  '날짜': ['일자', '운행일자', '기준일', '등록일', '발생일', '접수일', 'date'],
  '역': ['역명', '역이름', '정거장', 'station'],
  '승차': ['승차인원', '총승차', '승차수', '탑승'],
  '하차': ['하차인원', '총하차', '하차수', '하차량'],
  '인원': ['인원수', '사람수', '총인원', '명수'],
  '금액': ['금', '요금', '비용', '수익', '매출', '총액'],
  '지역': ['구', '동', '시', '구역', '지구', 'area', 'region'],
  '고객': ['고객번호', '회원', '사용자', 'customer', 'user'],
  '상품': ['상품명', '제품', '품목', 'product', 'item'],
  '시간': ['시각', '시분', '타임', 'time'],
  '번호': ['ID', 'id', '코드', 'code', 'no', 'num'],
};

/**
 * 코사인 유사도 계산
 */
function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0;
  
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  
  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  
  const denominator = Math.sqrt(normA) * Math.sqrt(normB);
  return denominator === 0 ? 0 : dotProduct / denominator;
}

/**
 * 임베딩 생성 (Ollama → OpenAI 폴백, 재시도 방지)
 */
async function generateEmbedding(text: string): Promise<number[] | null> {
  // 이미 임베딩 제공자가 불가능하다면 즉시 null 반환 (재시도 방지)
  if (embeddingProviderUnavailable) {
    return null;
  }
  
  try {
    // 1차: Ollama
    const ollamaEmbedding = await ollamaGenerateEmbedding(text);
    if (ollamaEmbedding) {
      return ollamaEmbedding;
    }
    
    // 2차: OpenAI
    const openaiEmbedding = await openaiGenerateEmbedding(text);
    if (openaiEmbedding) {
      return openaiEmbedding;
    }
    
    // 두 제공자 모두 실패 → 플래그 설정
    embeddingProviderUnavailable = true;
    console.log('[ColumnMatcher] 임베딩 제공자 불가, 키워드 매칭으로 영구 폴백');
    return null;
  } catch (error) {
    // 예외 발생 시에도 플래그 설정
    embeddingProviderUnavailable = true;
    console.log('[ColumnMatcher] 임베딩 오류, 키워드 매칭으로 영구 폴백');
    return null;
  }
}

/**
 * 질문에서 핵심 용어 추출
 */
function extractTermsFromQuestion(question: string): string[] {
  // 공백, 특수문자로 분리
  const tokens = question
    .replace(/[?!.,;:'"()[\]{}]/g, ' ')
    .split(/\s+/)
    .filter(t => t.length > 1);
  
  // 불용어 제거 및 중복 제거
  const terms = tokens.filter(t => !STOPWORDS.has(t));
  
  // 동의어 확장
  const expandedTerms = new Set<string>();
  for (const term of terms) {
    expandedTerms.add(term);
    
    // 동의어 추가
    for (const [key, expansions] of Object.entries(TERM_EXPANSIONS)) {
      if (term.includes(key) || key.includes(term)) {
        expansions.forEach(exp => expandedTerms.add(exp));
      }
    }
  }
  
  return Array.from(expandedTerms);
}

/**
 * 키워드 기반 컬럼 매칭 (폴백용)
 */
function keywordBasedMatching(
  terms: string[],
  columns: string[]
): ColumnCandidate[] {
  const candidates: ColumnCandidate[] = [];
  
  for (const column of columns) {
    const colLower = column.toLowerCase();
    let bestScore = 0;
    let bestTerm = '';
    
    for (const term of terms) {
      const termLower = term.toLowerCase();
      let score = 0;
      
      // 정확히 일치
      if (colLower === termLower) {
        score = 1.0;
      }
      // 컬럼이 용어를 포함
      else if (colLower.includes(termLower)) {
        score = 0.8;
      }
      // 용어가 컬럼을 포함
      else if (termLower.includes(colLower)) {
        score = 0.7;
      }
      // 부분 일치 (3글자 이상으로 변경 - 2글자 일치는 너무 느슨함)
      // 예: "날짜"와 "주소"가 매칭되는 것을 방지
      else {
        for (let len = Math.min(termLower.length, colLower.length); len >= 3; len--) {
          for (let i = 0; i <= termLower.length - len; i++) {
            const substr = termLower.substring(i, i + len);
            if (colLower.includes(substr)) {
              // 최소 3글자 이상 일치해야 점수 부여, 임계값 상향
              score = Math.max(score, 0.4 + (len / colLower.length) * 0.3);
              break;
            }
          }
        }
      }
      
      if (score > bestScore) {
        bestScore = score;
        bestTerm = term;
      }
    }
    
    // 최소 임계값 0.5로 상향 (느슨한 매칭 방지)
    if (bestScore > 0.5) {
      candidates.push({
        column,
        similarity: bestScore,
        matchedTerm: bestTerm,
      });
    }
  }
  
  return candidates.sort((a, b) => b.similarity - a.similarity);
}

/**
 * 컬럼 임베딩 생성 및 캐싱 (스키마 해시 기반 무효화)
 */
async function getColumnEmbeddings(
  datasetId: string,
  columns: string[]
): Promise<Map<string, number[]> | null> {
  const currentSchemaHash = generateSchemaHash(columns);
  
  // 캐시 확인 (스키마 해시로 무효화 검사)
  if (columnEmbeddingCache.has(datasetId)) {
    const cached = columnEmbeddingCache.get(datasetId)!;
    
    // 스키마가 변경되었으면 캐시 무효화
    if (cached.schemaHash !== currentSchemaHash) {
      console.log(`[ColumnMatcher] 스키마 변경 감지, 캐시 무효화 (dataset: ${datasetId})`);
      columnEmbeddingCache.delete(datasetId);
    } else {
      console.log(`[ColumnMatcher] 캐시에서 ${columns.length}개 컬럼 임베딩 로드`);
      return cached.embeddings;
    }
  }
  
  // 임베딩 제공자가 이미 불가능하다면 즉시 null 반환
  if (embeddingProviderUnavailable) {
    console.log(`[ColumnMatcher] 임베딩 제공자 불가, 키워드 매칭 사용`);
    return null;
  }
  
  // 새로 생성 (병렬 처리, 예외 안전)
  const embeddings = new Map<string, number[]>();
  
  // 병렬로 임베딩 생성 (최대 5개씩 배치, try-catch로 안전하게)
  const batchSize = 5;
  let anyFailure = false;
  
  for (let i = 0; i < columns.length && !anyFailure; i += batchSize) {
    const batch = columns.slice(i, i + batchSize);
    const results = await Promise.all(
      batch.map(async (column) => {
        try {
          const embedding = await generateEmbedding(column);
          return { column, embedding, error: null };
        } catch (error) {
          return { column, embedding: null, error };
        }
      })
    );
    
    for (const { column, embedding } of results) {
      if (!embedding) {
        console.log(`[ColumnMatcher] 임베딩 생성 실패, 키워드 매칭으로 폴백`);
        anyFailure = true;
        break;
      }
      embeddings.set(column, embedding);
    }
  }
  
  if (anyFailure) {
    return null;
  }
  
  // 캐시 저장 (스키마 해시 포함)
  columnEmbeddingCache.set(datasetId, {
    schemaHash: currentSchemaHash,
    embeddings,
  });
  console.log(`[ColumnMatcher] ${columns.length}개 컬럼 임베딩 생성 및 캐시 저장 (hash: ${currentSchemaHash.substring(0, 20)}...)`);
  
  return embeddings;
}

/**
 * 임베딩 기반 컬럼 매칭
 */
async function embeddingBasedMatching(
  terms: string[],
  columns: string[],
  datasetId: string
): Promise<ColumnCandidate[] | null> {
  // 컬럼 임베딩 가져오기
  const columnEmbeddings = await getColumnEmbeddings(datasetId, columns);
  if (!columnEmbeddings) {
    return null;
  }
  
  const candidates: Map<string, ColumnCandidate> = new Map();
  
  // 각 용어에 대해 유사한 컬럼 찾기
  for (const term of terms) {
    const termEmbedding = await generateEmbedding(term);
    if (!termEmbedding) continue;
    
    for (const [column, colEmbedding] of columnEmbeddings) {
      const similarity = cosineSimilarity(termEmbedding, colEmbedding);
      
      // 기존 결과보다 높은 유사도면 업데이트
      const existing = candidates.get(column);
      if (!existing || similarity > existing.similarity) {
        candidates.set(column, {
          column,
          similarity,
          matchedTerm: term,
        });
      }
    }
  }
  
  // 유사도 순 정렬
  return Array.from(candidates.values())
    .sort((a, b) => b.similarity - a.similarity);
}

/**
 * 하이브리드 컬럼 매칭 (메인 함수)
 * 
 * @param question 사용자 질문
 * @param columns 데이터셋 컬럼 목록
 * @param datasetId 데이터셋 ID (캐싱용)
 * @param topK 반환할 후보 컬럼 수 (기본값: 5)
 * @returns 상위 후보 컬럼 및 유사도 정보
 */
export async function matchColumns(
  question: string,
  columns: string[],
  datasetId: string,
  topK: number = 5
): Promise<ColumnMatchResult> {
  const startTime = Date.now();
  
  // 1. 질문에서 핵심 용어 추출
  const terms = extractTermsFromQuestion(question);
  console.log(`[ColumnMatcher] 추출된 용어: [${terms.slice(0, 10).join(', ')}${terms.length > 10 ? '...' : ''}]`);
  
  if (terms.length === 0) {
    // 용어가 없으면 모든 컬럼 반환 (폴백)
    return {
      candidates: columns.slice(0, topK).map(col => ({
        column: col,
        similarity: 0.5,
        matchedTerm: '',
      })),
      method: 'fallback',
      processingTime: Date.now() - startTime,
    };
  }
  
  // 2. 임베딩 기반 매칭 시도
  const embeddingCandidates = await embeddingBasedMatching(terms, columns, datasetId);
  
  if (embeddingCandidates && embeddingCandidates.length > 0) {
    // 유사도 0.3 이상인 컬럼만 필터링
    const filtered = embeddingCandidates.filter(c => c.similarity > 0.3);
    
    if (filtered.length > 0) {
      console.log(`[ColumnMatcher] 임베딩 매칭 성공: ${filtered.length}개 후보`);
      return {
        candidates: filtered.slice(0, topK),
        method: 'embedding',
        processingTime: Date.now() - startTime,
      };
    }
  }
  
  // 3. 키워드 기반 매칭 (폴백)
  console.log(`[ColumnMatcher] 키워드 매칭으로 폴백`);
  const keywordCandidates = keywordBasedMatching(terms, columns);
  
  return {
    candidates: keywordCandidates.slice(0, topK),
    method: 'keyword',
    processingTime: Date.now() - startTime,
  };
}

/**
 * LLM 프롬프트용 컬럼 힌트 생성
 */
export function generateColumnMatchHints(result: ColumnMatchResult): string {
  if (result.candidates.length === 0) {
    return '';
  }
  
  const methodLabel = result.method === 'embedding' ? '임베딩 유사도' : '키워드 매칭';
  
  const hints = result.candidates.map(c => {
    const similarity = (c.similarity * 100).toFixed(0);
    return `  - "${c.column}" (${similarity}% 유사도, 매칭: "${c.matchedTerm}")`;
  });
  
  return `\n**🎯 추천 컬럼 (${methodLabel}, ${result.processingTime}ms):**\n${hints.join('\n')}`;
}

/**
 * 캐시 초기화 (데이터셋 삭제 시 호출)
 */
export function clearColumnEmbeddingCache(datasetId?: string): void {
  if (datasetId) {
    columnEmbeddingCache.delete(datasetId);
    console.log(`[ColumnMatcher] 캐시 삭제: ${datasetId}`);
  } else {
    columnEmbeddingCache.clear();
    console.log(`[ColumnMatcher] 전체 캐시 초기화`);
  }
}

/**
 * 캐시 상태 조회
 */
export function getCacheStats(): { datasets: number; totalColumns: number } {
  let totalColumns = 0;
  for (const cached of columnEmbeddingCache.values()) {
    totalColumns += cached.embeddings.size;
  }
  return {
    datasets: columnEmbeddingCache.size,
    totalColumns,
  };
}
