/**
 * LLM Query Generator (SQL 쿼리 생성기)
 * 
 * 🎯 설계 의도: Dual-Model Pipeline (이중 모델 파이프라인)
 * 
 * 이 모듈은 고성능 모델(32B+)을 우선 사용합니다.
 * 컬럼 매핑(column-translator.ts)과 다른 모델을 사용하지만,
 * 저장된 columnMappings를 활용하여 일관성을 보장합니다.
 * 
 * 📌 columnMappings 활용 방식:
 * 1. 데이터셋 등록 시 경량 모델로 한글→영문 매핑 생성 후 DB 저장
 * 2. SQL 생성 시 저장된 매핑을 프롬프트에 포함 (참조용)
 * 3. findBestColumnMatch()에서 영문→한글 역매핑 지원
 * 4. 사용자가 영문/한글 어느 쪽으로 질문해도 원본 컬럼명 사용
 * 
 * @see server/column-translator.ts - 컬럼 매핑 생성 (경량 모델)
 * @see server/model-selector.ts - SQL 생성 모델 선택 (고성능 모델)
 */

import { generateChat } from './ai-client';
import { matchColumns, generateColumnMatchHints } from './column-matcher';
import { getSQLGenerationModel } from './model-selector';
import type { KUREIntentType } from '@shared/intent-types';
import { 
  ConversationContext, 
  detectReferenceWords, 
  resolveReferences, 
  extractTopicFromQuestion,
  routeDataSource,
  buildSQLContextPrompt
} from './context-manager';
import { buildDCATContextBlock, selectReferencedMetadataVersions } from './dcat-analyzer';
import { 
  preprocessQueryForSQL, 
  normalizeDate, 
  normalizeTime, 
  extractQuantity,
  type NormalizedValue
} from './korean-normalizer';
import { storage } from './storage';
import type { MetricDefinition, ColumnBusinessMetadata } from '@shared/schema';
import { buildSQLSemanticContext } from './sql-semantic-context';

export interface GeneratedQuery {
  sql: string;
  description: string;
  visualizable: boolean;
  metadataVersion?: string;
  datasetMetadataVersions?: Record<string, string>;
  chartType?: 'bar' | 'line' | 'scatter';
  // 컬럼 오류 정보 (사용자 선택 기능 지원)
  columnError?: {
    invalidColumns: string[];       // 수정할 수 없었던 컬럼명
    availableColumns: string[];     // 사용 가능한 전체 컬럼 목록
    suggestedMappings?: Record<string, string[]>; // 각 잘못된 컬럼에 대한 추천 컬럼
  };
}

export interface SQLGenerationDependencies {
  getMetricDefinitions: (datasetId: string) => Promise<MetricDefinition[]>;
  getColumnBusinessMetadata: (datasetId: string) => Promise<ColumnBusinessMetadata[]>;
  matchColumns: typeof matchColumns;
  generateChat: typeof generateChat;
  getSQLGenerationModel: typeof getSQLGenerationModel;
}

export type SemanticMetadataSource = 'metric_definitions' | 'column_business_metadata';

export class SemanticMetadataUnavailableError extends Error {
  readonly code = 'SEMANTIC_METADATA_UNAVAILABLE';
  readonly cause: unknown;

  constructor(
    readonly datasetId: string,
    readonly failedSources: SemanticMetadataSource[],
    cause?: unknown,
  ) {
    super(`SQL generation stopped because semantic metadata could not be loaded for dataset ${datasetId}`);
    this.name = 'SemanticMetadataUnavailableError';
    this.cause = cause;
  }
}

const defaultSQLGenerationDependencies: SQLGenerationDependencies = {
  getMetricDefinitions: (datasetId) => storage.getMetricDefinitions(datasetId),
  getColumnBusinessMetadata: (datasetId) => storage.getColumnBusinessMetadata(datasetId),
  matchColumns,
  generateChat,
  getSQLGenerationModel,
};

async function loadSemanticMetadata(datasetId: string, dependencies: SQLGenerationDependencies) {
  // Policy: a successful empty result means no semantics are registered and generation
  // may continue. A repository error is different: fail closed rather than generate SQL
  // from incomplete business semantics.
  const [metricResult, columnMetadataResult] = await Promise.allSettled([
    dependencies.getMetricDefinitions(datasetId),
    dependencies.getColumnBusinessMetadata(datasetId),
  ]);
  const failedSources: SemanticMetadataSource[] = [];
  if (metricResult.status === 'rejected') failedSources.push('metric_definitions');
  if (columnMetadataResult.status === 'rejected') failedSources.push('column_business_metadata');

  if (failedSources.length > 0) {
    const causes = [
      metricResult.status === 'rejected' ? metricResult.reason : undefined,
      columnMetadataResult.status === 'rejected' ? columnMetadataResult.reason : undefined,
    ].filter((cause) => cause !== undefined);
    console.error(JSON.stringify({
      event: 'semantic_metadata_load_failed',
      code: 'SEMANTIC_METADATA_UNAVAILABLE',
      datasetId,
      failedSources,
    }));
    throw new SemanticMetadataUnavailableError(datasetId, failedSources, causes);
  }

  if (metricResult.status !== 'fulfilled' || columnMetadataResult.status !== 'fulfilled') {
    throw new Error('Unreachable semantic metadata result state');
  }
  return { metricMetadata: metricResult.value, columnBizMeta: columnMetadataResult.value };
}

interface ColumnMetadata {
  type: 'numeric' | 'categorical' | 'datetime' | 'text';
  dateFormat?: 'YYYYMMDD' | 'YYYY-MM-DD' | 'MM/DD/YYYY' | 'DD/MM/YYYY' | 'unknown';
  sampleValues?: any[];
}

/**
 * 잘못된 컬럼명을 올바른 컬럼명으로 자동 수정하기 위한 매칭
 * LLM이 생성한 영어 컬럼명을 한국어 컬럼명으로 변환
 */
function findBestColumnMatchForFix(invalidColumn: string, columns: string[]): string | null {
  const invalidLower = invalidColumn.toLowerCase();
  
  // 1. 대소문자 무시 정확히 일치
  for (const col of columns) {
    if (col.toLowerCase() === invalidLower) {
      return col;
    }
  }
  
  // 2. 영어-한국어 매핑 테이블 (LLM이 자주 생성하는 영어 컬럼명)
  const englishToKoreanMap: Record<string, string[]> = {
    // 고객 관련
    'customer_id': ['고객ID', '고객id', '고객번호', '고객관리번호', '회원번호'],
    'customerid': ['고객ID', '고객id', '고객번호', '고객관리번호'],
    'customer': ['고객', '고객ID', '고객번호'],
    'customer_group': ['고객구분코드', '고객등급코드', '고객등급', '고객분류', '고객상세분류코드'],
    'customergroup': ['고객구분코드', '고객등급코드', '고객등급'],
    'customer_type': ['고객구분코드', '고객분류', '고객상세분류코드'],
    'customer_code': ['고객구분코드', '고객관리분류코드', '고객상세분류코드'],
    
    // 그룹/분류 관련 (t-검정 등 통계 분석 시 LLM이 생성)
    'group1': ['고객구분코드', '연령대', '성별구분코드'],
    'group2': ['고객구분코드', '연령대', '성별구분코드'],
    'group': ['고객구분코드', '연령대', '그룹'],
    'category': ['고객구분코드', '할인종류명', '분류'],
    'segment': ['구간', '노선구간', '고객구분코드'],
    
    // 구매/결제 관련
    'purchase_amount': ['영수총액', '구매금액', '결제금액', '운송수익'],
    'purchaseamount': ['영수총액', '구매금액', '결제금액'],
    'purchase': ['영수총액', '구매', '구매금액'],
    'payment': ['영수총액', '결제금액', '지불금액'],
    'spend': ['영수총액', '지출', '구매금액'],
    'total_spent': ['영수총액', '총구매금액', '총지출'],
    'totalspent': ['영수총액', '총구매금액'],
    
    // 연령/성별 관련
    'age_group': ['연령대', '연령', '나이대', '나이'],
    'agegroup': ['연령대', '연령', '나이대'],
    'age': ['연령대', '연령', '나이'],
    'gender': ['성별구분코드', '성별', '성'],
    'sex': ['성별구분코드', '성별', '성'],
    
    // 역/교통 관련
    'departure_station': ['출발역', '출발역명', '출발지'],
    'departurestation': ['출발역', '출발역명'],
    'arrival_station': ['도착역', '도착역명', '도착지'],
    'arrivalstation': ['도착역', '도착역명'],
    'station': ['역', '역명', '출발역', '도착역'],
    'boarding': ['승차', '승차인원', '총승차'],
    'alighting': ['하차', '하차인원', '총하차'],
    'passenger': ['승객', '인원', '승차인원'],
    'passenger_count': ['승차인원', '하차인원', '이용인원'],
    
    // 노선/거리 관련
    'route': ['노선', '노선명', '경로'],
    'distance': ['거리', '이동거리', '운행거리'],
    
    // 금액 관련
    'fare': ['영수총액', '운임', '요금', '금액', '결제금액'],
    'total_amount': ['영수총액', '총금액', '결제금액', '금액'],
    'totalamount': ['영수총액', '총금액', '결제금액'],
    'amount': ['영수총액', '금액', '결제금액', '구매금액'],
    'price': ['영수총액', '금액', '가격', '요금'],
    'discount': ['운임할인금액', '할인', '할인금액', '할인율'],
    'revenue': ['운송수익', '수익', '매출'],
    
    // 좌석/등급 관련
    'seat_class': ['객실등급', '좌석등급', '좌석', '등급'],
    'seatclass': ['객실등급', '좌석등급', '좌석'],
    'train_class': ['객실등급', '좌석등급', '열차등급'],
    'tier': ['고객등급코드', '등급', '고객등급', '회원등급'],
    'loyalty': ['충성도', '고객등급코드', '고객등급', '회원등급'],
    'class': ['객실등급', '등급', '좌석등급'],
    
    // 날짜 관련
    'purchase_date': ['발매일시', '구매일자', '구매일', '주문일자', '결제일'],
    'purchasedate': ['발매일시', '구매일자', '구매일'],
    'departure_date': ['출발일시', '출발일자', '출발일', '운행일자'],
    'departuredate': ['출발일시', '출발일자', '출발일'],
    'date': ['발매일시', '일자', '날짜', '운행일자', '발생일자'],
    
    // 리드타임/요일 관련
    'lead_time': ['리드타임', '선구매일수', '예약기간'],
    'leadtime': ['리드타임', '선구매일수'],
    'weekday': ['요일', '주중'],
    'day': ['요일', '일'],
    
    // 정기권/할인 관련
    'subscription': ['정기권여부', '정기권', '정기이용권'],
    'pass': ['정기권여부', '정기권', '이용권'],
    'free_ride': ['무임', '무임승차'],
    'freeride': ['무임', '무임승차'],
    'discount_type': ['할인종류명', '할인종류코드', '할인유형'],
    
    // 회원/등급 관련
    'membership': ['우수회원여부', '회원', '회원등급'],
    'vip': ['우수회원여부', 'VIP', '우수회원'],
    'dormant': ['휴면고객여부', '휴면', '휴면고객'],
  };
  
  // 영어-한국어 매핑으로 검색
  const mapping = englishToKoreanMap[invalidLower];
  if (mapping) {
    for (const koreanCol of mapping) {
      for (const col of columns) {
        if (col.toLowerCase() === koreanCol.toLowerCase() || col.includes(koreanCol)) {
          return col;
        }
      }
    }
  }
  
  // 3. 부분 일치 (잘못된 컬럼이 실제 컬럼에 포함되거나 그 반대)
  for (const col of columns) {
    const colLower = col.toLowerCase();
    if (colLower.includes(invalidLower) || invalidLower.includes(colLower)) {
      return col;
    }
  }
  
  // 4. 언더스코어 제거 후 비교
  const invalidNoUnderscore = invalidLower.replace(/_/g, '');
  for (const col of columns) {
    if (col.toLowerCase().replace(/_/g, '') === invalidNoUnderscore) {
      return col;
    }
  }
  
  return null;
}

/**
 * MySQL 호환 SQL을 DuckDB 호환 SQL로 변환
 * LLM이 MySQL 스타일 함수를 생성할 경우 자동 변환
 */
function convertMySQLToDuckDB(sql: string): string {
  let result = sql;
  
  // DATE_FORMAT 변환 (MySQL → DuckDB strftime)
  // MySQL: DATE_FORMAT(column, '%Y-%m') → DuckDB: strftime('%Y-%m', column)
  // 주의: DuckDB strftime은 포맷이 첫 번째 인자!
  result = result.replace(
    /DATE_FORMAT\s*\(\s*([^,]+?)\s*,\s*(['"][^'"]+['"])\s*\)/gi,
    (_, column, format) => `strftime(${format}, ${column})`
  );
  
  // 이미 strftime(column, format) 형태로 잘못 변환된 경우도 수정
  // strftime(column, '%Y-%m') → strftime('%Y-%m', column)
  result = result.replace(
    /strftime\s*\(\s*([^,'"\s][^,]*?)\s*,\s*(['"][^'"]+['"])\s*\)/gi,
    (match, firstArg, secondArg) => {
      // 첫 번째 인자가 포맷 문자열이 아니면 순서 교환
      if (!firstArg.trim().startsWith("'") && !firstArg.trim().startsWith('"')) {
        return `strftime(${secondArg}, ${firstArg})`;
      }
      return match;
    }
  );
  
  // CURDATE() → CURRENT_DATE
  result = result.replace(/CURDATE\s*\(\s*\)/gi, 'CURRENT_DATE');
  
  // NOW() → CURRENT_TIMESTAMP
  result = result.replace(/NOW\s*\(\s*\)/gi, 'CURRENT_TIMESTAMP');
  
  // DATE_SUB(date, INTERVAL n DAY) → date - INTERVAL 'n' DAY
  result = result.replace(
    /DATE_SUB\s*\(\s*([^,]+),\s*INTERVAL\s+(\d+)\s+(DAY|WEEK|MONTH|YEAR)S?\s*\)/gi,
    (_, col, num, unit) => `${col} - INTERVAL '${num}' ${unit.toUpperCase()}`
  );
  
  // DATE_ADD(date, INTERVAL n DAY) → date + INTERVAL 'n' DAY
  result = result.replace(
    /DATE_ADD\s*\(\s*([^,]+),\s*INTERVAL\s+(\d+)\s+(DAY|WEEK|MONTH|YEAR)S?\s*\)/gi,
    (_, col, num, unit) => `${col} + INTERVAL '${num}' ${unit.toUpperCase()}`
  );
  
  // IFNULL → COALESCE
  result = result.replace(/IFNULL\s*\(/gi, 'COALESCE(');
  
  // YEAR(date) → EXTRACT(YEAR FROM date) 또는 date_part('year', date)
  result = result.replace(/\bYEAR\s*\(\s*([^)]+)\s*\)/gi, "date_part('year', $1)");
  
  // MONTH(date) → date_part('month', date)
  result = result.replace(/\bMONTH\s*\(\s*([^)]+)\s*\)/gi, "date_part('month', $1)");
  
  // DAY(date) → date_part('day', date)
  result = result.replace(/\bDAY\s*\(\s*([^)]+)\s*\)/gi, "date_part('day', $1)");
  
  // WEEKDAY(date) → dayofweek(date) - 1 (MySQL은 0-6, DuckDB는 1-7)
  result = result.replace(/\bWEEKDAY\s*\(\s*([^)]+)\s*\)/gi, "(dayofweek($1) - 1)");
  
  // CONCAT(a, b) → a || b 로 변환은 복잡하므로 DuckDB도 CONCAT 지원하므로 생략
  
  // GROUP_CONCAT → STRING_AGG (DuckDB 호환)
  result = result.replace(/GROUP_CONCAT\s*\(/gi, 'STRING_AGG(');
  
  if (result !== sql) {
    console.log(`[LLM Query Generator] 🔄 MySQL→DuckDB 변환 적용`);
    console.log(`[LLM Query Generator] Before: ${sql.substring(0, 100)}...`);
    console.log(`[LLM Query Generator] After: ${result.substring(0, 100)}...`);
  }
  
  return result;
}

// ========================================================
//  다중 신호 가중 컬럼 매칭 (Multi-Signal Weighted Column Matching)
//  기사 "Advanced Text2SQL" 권고 구현:
//  키워드·의미론·동의어·별칭 신호를 가중합산하여 최선의 컬럼 매칭
// ========================================================

interface ColumnMatchResult {
  column: string;
  score: number;
  signal: string; // 매칭에 사용된 신호 유형 (디버깅용)
}

/** Jaccard 토큰 유사도 (0~1) */
function jaccardSimilarity(a: string, b: string): number {
  const setA = new Set(a.toLowerCase().split(/[\s_\-]+/).filter(Boolean));
  const setB = new Set(b.toLowerCase().split(/[\s_\-]+/).filter(Boolean));
  const intersection = new Set([...setA].filter(x => setB.has(x)));
  const union = new Set([...setA, ...setB]);
  return union.size === 0 ? 0 : intersection.size / union.size;
}

/**
 * 다중 신호 가중 컬럼 매칭
 * 신호 우선순위: 정확일치(1.0) > 매핑일치(0.9) > 별칭일치(0.85) > 부분포함(0.7) > 동의어(0.6) > Jaccard(0~0.5)
 */
function findBestColumnMatch(
  userTerm: string,
  columns: string[],
  columnMappings?: Record<string, string> | null,
  businessMetadata?: ColumnBusinessMetadata[] | null
): string | null {
  const normalizedTerm = userTerm.toLowerCase().trim();
  if (!normalizedTerm || columns.length === 0) return null;

  const scores: ColumnMatchResult[] = [];

  for (const col of columns) {
    const colLower = col.toLowerCase();
    let bestScore = 0;
    let bestSignal = 'none';

    // 신호 1: 정확 일치 (가중치 1.0)
    if (colLower === normalizedTerm) {
      scores.push({ column: col, score: 1.0, signal: 'exact' });
      continue;
    }

    // 신호 2: 컬럼 매핑 정확 일치 (가중치 0.9)
    if (columnMappings) {
      const engName = columnMappings[col];
      if (engName) {
        const engNorm = engName.toLowerCase().replace(/[_\s-]/g, '');
        const termNorm = normalizedTerm.replace(/[_\s-]/g, '');
        if (engNorm === termNorm) { bestScore = 0.9; bestSignal = 'mapping-exact'; }
        else if (engNorm.includes(termNorm) || termNorm.includes(engNorm)) {
          if (bestScore < 0.75) { bestScore = 0.75; bestSignal = 'mapping-partial'; }
        }
      }
    }

    // 신호 3: 비즈니스 메타데이터 별칭 일치 (가중치 0.85)
    if (businessMetadata) {
      const meta = businessMetadata.find(m => m.columnName === col);
      if (meta?.aliases) {
        for (const alias of meta.aliases) {
          if (alias.toLowerCase() === normalizedTerm) {
            if (bestScore < 0.85) { bestScore = 0.85; bestSignal = 'alias-exact'; }
          } else if (alias.toLowerCase().includes(normalizedTerm) || normalizedTerm.includes(alias.toLowerCase())) {
            if (bestScore < 0.7) { bestScore = 0.7; bestSignal = 'alias-partial'; }
          }
        }
      }
    }

    // 신호 4: 부분 포함 (가중치 0.65)
    if (colLower.includes(normalizedTerm)) {
      if (bestScore < 0.65) { bestScore = 0.65; bestSignal = 'substring-col-contains-term'; }
    }
    if (normalizedTerm.includes(colLower) && colLower.length >= 2) {
      if (bestScore < 0.6) { bestScore = 0.6; bestSignal = 'substring-term-contains-col'; }
    }

    // 신호 5: 동의어 매핑 (가중치 0.55)
    const synonymMap: Record<string, string[]> = {
      '날짜': ['일자', '운행일자', '발생일자', '접수일자', '처리일자', 'date', '등록일시', '발매일시', '출발일시'],
      '역': ['역명', 'station'],
      '구': ['구명', '지역', 'district'],
      '인원': ['승차', '하차', '총승차', '총하차', '승차인원', '하차인원'],
      '무응답': ['응답상태', '응답여부'],
      '민원': ['민원번호', '민원유형', '민원내용'],
      '고객': ['고객관리번호', '고객번호', '고객코드', '고객ID', '회원번호', '회원ID'],
      '고객id': ['고객관리번호', '고객번호', '고객코드'],
      '금액': ['구매금액', '결제금액', '총금액', '주문금액', '판매금액', '문입합인금액'],
      '구매금액': ['문입합인금액', '결제금액', '총금액', '주문금액'],
      '구매': ['문입합인금액', '구매금액', '결제금액'],
      '등급': ['고객등급코드', '등급코드', '회원등급'],
      '구분': ['고객구분코드', '구분코드', '유형코드'],
      '매출': ['판매금액', '매출액', '순매출', '총매출', '영업수익'],
      '수량': ['판매수량', '주문수량', '출고수량', '재고수량'],
      '이름': ['성명', '고객명', '담당자명', '직원명'],
      '날': ['일', '요일', 'day'],
      '월': ['월', '달', 'month'],
      '년': ['연도', '년도', 'year'],
    };
    for (const [key, synonyms] of Object.entries(synonymMap)) {
      if (normalizedTerm.includes(key)) {
        for (const synonym of synonyms) {
          if (colLower.includes(synonym.toLowerCase())) {
            if (bestScore < 0.55) { bestScore = 0.55; bestSignal = 'synonym'; }
          }
        }
      }
    }

    // 신호 6: Jaccard 토큰 유사도 (가중치 0~0.45)
    const jScore = jaccardSimilarity(normalizedTerm, colLower) * 0.45;
    if (jScore > bestScore) { bestScore = jScore; bestSignal = `jaccard(${jScore.toFixed(2)})`; }

    if (bestScore > 0.3) {
      scores.push({ column: col, score: bestScore, signal: bestSignal });
    }
  }

  if (scores.length === 0) return null;

  scores.sort((a, b) => b.score - a.score);
  const best = scores[0];

  if (best.score < 0.35) return null; // 임계값 미만 제외

  console.log(`[ColumnMatch] "${userTerm}" → "${best.column}" (score=${best.score.toFixed(2)}, signal=${best.signal})`);
  return best.column;
}

// ========================================================
//  Semantic Metric Registry 매칭
//  사용자 질문에서 사전 정의된 KPI 메트릭을 찾아
//  LLM 자유 SQL 대신 검증된 SQL 템플릿 반환
// ========================================================

interface MetricMatch {
  metric: MetricDefinition;
  confidence: number;
  matchedKeyword: string;
}

/**
 * 질문에서 메트릭 키워드 매칭 (다중 신호)
 */
function matchMetricFromQuestion(
  question: string,
  metrics: MetricDefinition[]
): MetricMatch | null {
  if (!metrics || metrics.length === 0) return null;

  const qLower = question.toLowerCase();
  let bestMatch: MetricMatch | null = null;

  for (const metric of metrics) {
    if (!metric.isActive) continue;

    let bestScore = 0;
    let bestKeyword = '';

    // 메트릭 표시명 직접 매칭 (가중치 0.9)
    const displayLower = metric.displayName.toLowerCase();
    if (qLower.includes(displayLower)) {
      if (bestScore < 0.9) { bestScore = 0.9; bestKeyword = metric.displayName; }
    }

    // 키워드 배열 매칭
    if (metric.keywords) {
      for (const kw of metric.keywords) {
        const kwLower = kw.toLowerCase();
        if (qLower === kwLower) {
          // 완전 일치
          if (bestScore < 1.0) { bestScore = 1.0; bestKeyword = kw; }
        } else if (qLower.includes(kwLower)) {
          // 포함
          const score = 0.8 + kwLower.length / question.length * 0.1;
          if (bestScore < score) { bestScore = score; bestKeyword = kw; }
        } else {
          // Jaccard
          const jScore = jaccardSimilarity(qLower, kwLower) * 0.6;
          if (jScore > bestScore) { bestScore = jScore; bestKeyword = kw; }
        }
      }
    }

    // 메트릭 내부 식별자 이름 매칭 (예: "net_revenue")
    const nameLower = metric.name.toLowerCase().replace(/_/g, ' ');
    if (qLower.includes(nameLower) || qLower.includes(metric.name.toLowerCase())) {
      if (bestScore < 0.75) { bestScore = 0.75; bestKeyword = metric.name; }
    }

    if (bestScore >= 0.55) {
      if (!bestMatch || bestScore > bestMatch.confidence) {
        bestMatch = { metric, confidence: bestScore, matchedKeyword: bestKeyword };
      }
    }
  }

  if (bestMatch) {
    console.log(`[MetricRegistry] 메트릭 매칭: "${bestMatch.matchedKeyword}" → "${bestMatch.metric.displayName}" (confidence=${bestMatch.confidence.toFixed(2)})`);
  }

  return bestMatch;
}

/**
 * 메트릭 정의 기반 SQL 생성 (템플릿 방식, LLM 불필요)
 * 비즈니스 로직이 사전 정의되어 있어 결과 일관성 보장
 */
function buildMetricSQL(
  metric: MetricDefinition,
  tableName: string,
  question: string,
  columns: string[],
  columnMappings?: Record<string, string> | null
): GeneratedQuery {
  const expr = metric.sqlExpression;
  const alias = metric.name.toLowerCase().replace(/[^a-z0-9_]/g, '_');

  // GROUP BY 차원 추출: 질문에서 dimension 컬럼 찾기
  let groupByClause = '';
  let selectExtras = '';
  if (metric.dimensions && metric.dimensions.length > 0) {
    const mentionedDims: string[] = [];
    for (const dim of metric.dimensions) {
      if (question.toLowerCase().includes(dim.toLowerCase())) {
        // 실제 컬럼명 찾기
        const matched = findBestColumnMatch(dim, columns, columnMappings);
        if (matched) mentionedDims.push(`"${matched}"`);
      }
    }
    if (mentionedDims.length > 0) {
      selectExtras = mentionedDims.join(', ') + ', ';
      groupByClause = `GROUP BY ${mentionedDims.join(', ')} ORDER BY ${alias} DESC`;
    }
  }

  // 기본 WHERE 조건 적용
  const whereClause = metric.filters ? `WHERE ${metric.filters}` : '';

  const sql = `SELECT ${selectExtras}${expr} AS "${alias}" FROM "${tableName}" ${whereClause} ${groupByClause}`.trim();

  return {
    sql,
    description: `[메트릭 레지스트리] ${metric.displayName}: ${metric.description}`,
    visualizable: groupByClause.length > 0,
    chartType: groupByClause.length > 0 ? 'bar' : undefined,
  };
}

/**
 * 컬럼 비즈니스 메타데이터를 LLM 프롬프트 문자열로 변환
 */
function buildColumnBusinessMetadataPrompt(metadata: ColumnBusinessMetadata[]): string {
  if (!metadata || metadata.length === 0) return '';

  const lines: string[] = [];
  for (const meta of metadata) {
    const parts: string[] = [`"${meta.columnName}"`];
    if (meta.businessDescription) parts.push(`설명: ${meta.businessDescription}`);
    if (meta.aggregationHint && meta.aggregationHint !== 'none') {
      parts.push(`집계방식: ${meta.aggregationHint.toUpperCase()} 권장`);
    } else if (meta.aggregationHint === 'none') {
      parts.push('집계불가 (GROUP BY·WHERE용)');
    }
    if (meta.isMeasure) parts.push('측정값(집계가능)');
    if (meta.isDimension) parts.push('차원(그룹화용)');
    if (meta.aliases && meta.aliases.length > 0) parts.push(`별칭: ${meta.aliases.join(', ')}`);
    if (meta.allowedValues && meta.allowedValues.length > 0) {
      parts.push(`허용값: ${meta.allowedValues.slice(0, 5).join(', ')}${meta.allowedValues.length > 5 ? '...' : ''}`);
    }
    lines.push('  - ' + parts.join(' | '));
  }

  return `\n\n**📚 컬럼 비즈니스 정의 (비즈니스 규칙):**\n${lines.join('\n')}
**⚠️ 위 비즈니스 정의를 우선 적용하세요. "집계불가"인 컬럼에는 SUM/AVG를 사용하지 마세요.**`;
}

/**
 * 사용자 질문에서 컬럼 힌트 생성
 * LLM이 올바른 컬럼명을 사용하도록 힌트 제공
 * columnMappings: 데이터셋 등록 시 생성된 한글→영문 컬럼 매핑
 */
function generateColumnHints(
  question: string, 
  columns: string[],
  columnMappings?: Record<string, string> | null,
  businessMetadata?: ColumnBusinessMetadata[] | null
): string {
  const hints: string[] = [];
  
  // 자주 사용되는 통계 용어 추출
  const statTerms = [
    '날짜', '일자', '역', '구', '지역', '인원', '승차', '하차',
    '무응답', '응답', '민원', '처리', '발생', '출동', '사례',
    '고객', '고객id', '금액', '구매금액', '구매', '등급', '구분', '총'
  ];
  
  for (const term of statTerms) {
    if (question.includes(term)) {
      const matchedColumn = findBestColumnMatch(term, columns, columnMappings, businessMetadata);
      if (matchedColumn) {
        hints.push(`- "${term}" → 실제 컬럼명: "${matchedColumn}"`);
      }
    }
  }

  // 비즈니스 메타데이터 별칭으로 추가 힌트 생성
  if (businessMetadata && businessMetadata.length > 0) {
    for (const meta of businessMetadata) {
      if (!meta.aliases || meta.aliases.length === 0) continue;
      for (const alias of meta.aliases) {
        if (question.toLowerCase().includes(alias.toLowerCase())) {
          if (!hints.some(h => h.includes(`"${meta.columnName}"`))) {
            hints.push(`- "${alias}" → 실제 컬럼명: "${meta.columnName}"`);
          }
        }
      }
    }
  }
  
  // columnMappings가 있으면 영문 용어도 추출하여 힌트 생성
  if (columnMappings && Object.keys(columnMappings).length > 0) {
    const englishTerms = Object.values(columnMappings);
    for (const engTerm of englishTerms) {
      const lowerQuestion = question.toLowerCase();
      const lowerEngTerm = engTerm.toLowerCase().replace(/_/g, ' ');
      
      if (lowerQuestion.includes(lowerEngTerm) || lowerQuestion.includes(engTerm.toLowerCase())) {
        const matchedColumn = findBestColumnMatch(engTerm, columns, columnMappings, businessMetadata);
        if (matchedColumn && !hints.some(h => h.includes(`"${matchedColumn}"`))) {
          hints.push(`- "${engTerm}" → 실제 컬럼명: "${matchedColumn}"`);
        }
      }
    }
  }
  
  if (hints.length > 0) {
    return `\n\n**컬럼 매칭 힌트 (질문에서 추출):**\n${hints.join('\n')}`;
  }
  
  return '';
}

// ── Phase 0.5 헬퍼: 단순 집계 패턴 감지 및 SQL 즉시 생성 ──────────────────────────
// COUNT, SUM, AVG, MAX, MIN 같은 단순 집계를 LLM 없이 직접 처리
interface SimpleAggResult {
  sql: string;
  description: string;
}

function detectSimpleAggregate(
  question: string,
  tableName: string,
  columns: string[],
  columnTypes?: Record<string, ColumnMetadata>
): SimpleAggResult | null {
  const q = question.toLowerCase();

  // 컬럼명 포함 여부 기반 대상 컬럼 탐색
  function findColumn(types?: Array<'numeric' | 'categorical' | 'datetime' | 'text'>): string | null {
    // 1순위: 질문에 컬럼명이 그대로 포함
    for (const col of columns) {
      if (q.includes(col.toLowerCase())) {
        if (types && columnTypes) {
          const meta = columnTypes[col];
          if (meta && !types.includes(meta.type)) continue;
        }
        return col;
      }
    }
    // 2순위: 컬럼명 일부 단어가 포함
    for (const col of columns) {
      const words = col.toLowerCase().split(/[\s_\-]+/);
      for (const w of words) {
        if (w.length >= 2 && q.includes(w)) {
          if (types && columnTypes) {
            const meta = columnTypes[col];
            if (meta && !types.includes(meta.type)) continue;
          }
          return col;
        }
      }
    }
    return null;
  }

  const numericCols = columnTypes
    ? columns.filter(c => columnTypes[c]?.type === 'numeric')
    : [];

  // ① COUNT(*) — 전체 행 수, 특정 컬럼 미지정
  const countAllPats = ['몇 개', '몇개', '건수', '총 건수', '총건수', '몇 건', '몇건',
    '몇 줄', '행 수', '행수', '갯수', '개수', '총 개수', '전체 개수',
    '데이터 수', '데이터수', '레코드 수', '레코드수', '몇 개나', '몇개나',
    '총 행', '전체 행', '총 레코드', '총 데이터'];
  if (countAllPats.some(p => q.includes(p)) && !findColumn(['numeric'])) {
    return {
      sql: `SELECT COUNT(*) AS "총_건수" FROM "${tableName}"`,
      description: '전체 건수 조회 (Phase 0.5)',
    };
  }

  // ② COUNT(DISTINCT col) — 고유값 수
  const distinctPats = ['종류', '고유한', '유일한', '유니크', '중복 제거', '몇 가지', '몇가지', '구분'];
  if (distinctPats.some(p => q.includes(p))) {
    const col = findColumn();
    if (col) {
      return {
        sql: `SELECT COUNT(DISTINCT "${col}") AS "고유_건수" FROM "${tableName}"`,
        description: `${col} 고유값 수 조회 (Phase 0.5)`,
      };
    }
  }

  // ③ SUM — 합계
  const sumPats = ['합계', '총합', '총액', '합산', '전체 합', '전체합', '총 합'];
  if (sumPats.some(p => q.includes(p))) {
    const col = findColumn(['numeric']) ?? (numericCols.length === 1 ? numericCols[0] : null);
    if (col) {
      return {
        sql: `SELECT SUM(CAST("${col}" AS DECIMAL)) AS "합계" FROM "${tableName}"`,
        description: `${col} 합계 조회 (Phase 0.5)`,
      };
    }
  }

  // ④ AVG — 평균
  const avgPats = ['평균', 'average', '평균값', '평균치'];
  if (avgPats.some(p => q.includes(p))) {
    const col = findColumn(['numeric']) ?? (numericCols.length === 1 ? numericCols[0] : null);
    if (col) {
      return {
        sql: `SELECT ROUND(AVG(CAST("${col}" AS DECIMAL)), 2) AS "평균" FROM "${tableName}"`,
        description: `${col} 평균 조회 (Phase 0.5)`,
      };
    }
  }

  // ⑤ MAX — 최대값
  const maxPats = ['최대값', '최대 값', '최고값', '가장 큰', '가장 높은', '가장높은', '최고'];
  if (maxPats.some(p => q.includes(p))) {
    const col = findColumn(['numeric']);
    if (col) {
      return {
        sql: `SELECT MAX(CAST("${col}" AS DECIMAL)) AS "최대값" FROM "${tableName}"`,
        description: `${col} 최대값 조회 (Phase 0.5)`,
      };
    }
  }

  // ⑥ MIN — 최소값
  const minPats = ['최소값', '최소 값', '최저값', '가장 작은', '가장 낮은', '가장낮은', '최저'];
  if (minPats.some(p => q.includes(p))) {
    const col = findColumn(['numeric']);
    if (col) {
      return {
        sql: `SELECT MIN(CAST("${col}" AS DECIMAL)) AS "최소값" FROM "${tableName}"`,
        description: `${col} 최소값 조회 (Phase 0.5)`,
      };
    }
  }

  return null;
}

export async function generateSQLFromQuestion(
  question: string,
  tableName: string,
  columns: string[],
  dataPreview: any[],
  columnTypes?: Record<string, ColumnMetadata>,
  datasetId?: string,
  context?: ConversationContext,
  kureIntent?: KUREIntentType,
  sqlHint?: string,
  columnMappings?: Record<string, string> | null,
  dcatMetadata?: any | null,
  dependencies: SQLGenerationDependencies = defaultSQLGenerationDependencies,
): Promise<GeneratedQuery | null> {
  // ── PHASE 0: Semantic Metric Registry 우선 조회 ──────────────────────────
  // 사전 정의된 메트릭이 있으면 LLM 자유 SQL 생성을 생략하고
  // 검증된 SQL 템플릿을 반환 → 비즈니스 로직 일관성 보장
  let metricMetadata: MetricDefinition[] = [];
  let columnBizMeta: ColumnBusinessMetadata[] = [];
  if (datasetId) {
    ({ metricMetadata, columnBizMeta } = await loadSemanticMetadata(datasetId, dependencies));

    if (metricMetadata.length > 0) {
      const metricMatch = matchMetricFromQuestion(question, metricMetadata);
      if (metricMatch && metricMatch.confidence >= 0.6) {
        console.log(`[MetricRegistry] 메트릭 기반 SQL 생성: "${metricMatch.metric.displayName}" (confidence=${metricMatch.confidence.toFixed(2)})`);
        return buildMetricSQL(metricMatch.metric, tableName, question, columns, columnMappings);
      }
    }
  }

  // 멀티턴 대화 처리: 참조어 해결
  let resolvedQuestion = question;
  if (context && detectReferenceWords(question)) {
    resolvedQuestion = resolveReferences(question, context);
    console.log(`[LLM Query Generator] 참조어 해결: "${question}" → "${resolvedQuestion}"`);
  }
  
  // KoSGD 스타일 정규화: 자연어 표현을 SQL 친화적으로 변환
  const { processedQuery, extractedValues } = preprocessQueryForSQL(resolvedQuestion);
  if (Object.keys(extractedValues).length > 0) {
    console.log(`[LLM Query Generator] 한글 정규화:`, extractedValues);
    resolvedQuestion = processedQuery;
  }
  
  // ── PHASE 0.5: 단순 집계 빠른 경로 ───────────────────────────────────────────
  // COUNT(*), SUM, AVG, MAX, MIN 같은 단순 집계는 LLM 없이 즉시 SQL 반환
  // → 평균 응답 시간 5~15s → <100ms
  const simpleAgg = detectSimpleAggregate(resolvedQuestion, tableName, columns, columnTypes);
  if (simpleAgg) {
    console.log(`[Phase 0.5] 단순 집계 빠른 경로: ${simpleAgg.description}`);
    return {
      sql: simpleAgg.sql,
      description: simpleAgg.description,
      visualizable: false,
    };
  }

  // 컨텍스트 프롬프트 생성
  const contextPrompt = buildSQLContextPrompt(resolvedQuestion, context || {}, kureIntent, sqlHint);

  // DCAT 3.0 데이터 품질·출처 컨텍스트 블록 생성
  const dcatContextBlock = dcatMetadata ? '\n\n' + buildDCATContextBlock(dcatMetadata) : '';

  // 컬럼 타입 정보 생성 (수치형/범주형 분류)
  let columnTypeInfo = '';
  let numericColumnsList: string[] = [];
  let categoricalColumnsList: string[] = [];
  
  if (columnTypes) {
    const typeDescriptions = Object.entries(columnTypes).map(([col, meta]) => {
      if (meta.type === 'numeric') {
        numericColumnsList.push(col);
      } else if (meta.type === 'categorical' || meta.type === 'text') {
        categoricalColumnsList.push(col);
      }
      if (meta.type === 'datetime' && meta.dateFormat) {
        return `  - "${col}": ${meta.type} (형식: ${meta.dateFormat})`;
      }
      return `  - "${col}": ${meta.type}`;
    });
    columnTypeInfo = `\n\n**컬럼 타입 정보:**\n${typeDescriptions.join('\n')}`;
    
    // 수치형 컬럼 목록 추가 (CAST 필수 안내)
    if (numericColumnsList.length > 0) {
      columnTypeInfo += `\n\n**⚠️ 수치형 컬럼 (SUM/AVG/MIN/MAX 사용 시 반드시 CAST 또는 TRY_CAST 필요!):**\n${numericColumnsList.map(c => `  - "${c}"`).join('\n')}`;
    }
    if (categoricalColumnsList.length > 0) {
      columnTypeInfo += `\n\n**범주형 컬럼 (GROUP BY, WHERE 조건에 사용):**\n${categoricalColumnsList.map(c => `  - "${c}"`).join('\n')}`;
    }
  }
  const allowedValues = Object.fromEntries(
    columnBizMeta
      .filter((metadata) => metadata.allowedValues?.length)
      .map((metadata) => [metadata.columnName, metadata.allowedValues!]),
  );
  const semanticContext = buildSQLSemanticContext({
    columnTypes,
    dataPreview,
    allowedValues,
    metricDefinitions: metricMetadata,
  });
  
  // 컬럼명을 따옴표로 감싸서 명확하게 표시
  // 🔴 중요: DuckDB 테이블에는 원본 컬럼명(한글 포함)이 저장되어 있음
  // 컬럼 매핑은 참고용이며, SQL에서는 원본 컬럼명을 사용해야 함
  let quotedColumns: string;
  let columnMappingInfo = '';
  
  // 원본 컬럼명(한글 포함)을 그대로 사용
  quotedColumns = columns.map(col => `"${col}"`).join(', ');
  
  if (columnMappings && Object.keys(columnMappings).length > 0) {
    // 컬럼 매핑은 참고용으로만 제공 (사용자 의도 파악용)
    columnMappingInfo = `\n\n**📝 컬럼 매핑 참고 (영문 의미 → 원본 컬럼명):**
${columns.slice(0, 20).map(col => {
  const engName = columnMappings[col];
  if (engName && engName !== col) {
    return `  - ${engName}: "${col}"`;
  }
  return `  - "${col}"`;
}).join('\n')}${columns.length > 20 ? '\n  ... (외 ' + (columns.length - 20) + '개 컬럼)' : ''}

**⚠️ SQL에서는 반드시 원본 컬럼명(따옴표 포함)을 사용하세요!**
예: SELECT "고객관리번호", "영수총액" FROM ...`;
  }
  
  // 🎯 하이브리드 컬럼 매칭 (임베딩 + 키워드 폴백)
  // 비즈니스 메타데이터를 활용한 향상된 컬럼 매칭
  let columnHints = '';
  if (datasetId) {
    try {
      const matchResult = await dependencies.matchColumns(question, columns, datasetId, 5);
      columnHints = generateColumnMatchHints(matchResult);
      console.log(`[LLM Query Generator] 하이브리드 컬럼 매칭 완료 (${matchResult.method}, ${matchResult.processingTime}ms)`);
    } catch (error) {
      console.log(`[LLM Query Generator] 하이브리드 매칭 실패, 기본 힌트 사용`);
      columnHints = generateColumnHints(question, columns, columnMappings, columnBizMeta.length > 0 ? columnBizMeta : null);
    }
  } else {
    // datasetId 없으면 기존 방식 사용
    columnHints = generateColumnHints(question, columns, columnMappings, columnBizMeta.length > 0 ? columnBizMeta : null);
  }

  // 컬럼 비즈니스 메타데이터 프롬프트 (비즈니스 규칙 주입)
  const columnBizMetaPrompt = buildColumnBusinessMetadataPrompt(columnBizMeta);
  
  const systemPrompt = `당신은 SQL 쿼리 생성 전문가입니다.  
사용자의 자연어 질문을 DuckDB SQL 쿼리로 변환하세요.
${contextPrompt}${dcatContextBlock}

**데이터셋 정보:**
- 테이블명: "${tableName}"

===========================================
🚨 [필수] 사용 가능한 컬럼 목록 (이 컬럼들만 사용 가능):
${quotedColumns}
===========================================

  - 데이터 미리보기 (첫 5행): ${JSON.stringify(dataPreview.slice(0, 5), null, 2)}${columnTypeInfo}${semanticContext}${columnMappingInfo}${columnBizMetaPrompt}${columnHints}

**중요: 모든 컬럼은 VARCHAR 타입으로 저장되어 있습니다!**
물리 저장형이 VARCHAR이어도 위 의미 타입 규칙에 따라 날짜·숫자를 명시적으로 변환하고, 상태 등 범주 필터에는 제공된 실제 관측값을 그대로 사용하세요.

🚨🚨🚨 **가장 중요한 규칙 - 반드시 준수** 🚨🚨🚨
1. **위 컬럼 목록에 있는 정확한 원본 컬럼명만 SQL에 사용할 수 있습니다**
2. **한글 컬럼명이 있으면 한글 그대로 사용하세요!**
   - 예시: SELECT "고객관리번호", "영수총액" FROM "테이블명"
   - 모든 컬럼명은 반드시 큰따옴표로 감싸세요
3. **목록에 없는 컬럼명을 사용하면 쿼리가 100% 실패합니다**
4. **사용자 질문의 키워드를 위 컬럼 목록과 매칭하세요:**
   - "날짜" 질문 → "날짜" 또는 "발매일시" 등 유사 컬럼 사용
   - 매칭되는 컬럼이 없으면 가장 유사한 컬럼 사용
5. **절대 존재하지 않는 영문 컬럼명을 임의로 만들지 마세요!**

⚠️⚠️⚠️ **금지된 패턴 - 이런 컬럼명은 사용 금지!** ⚠️⚠️⚠️
- DATE, CUSTOMER_ID, AMOUNT, ORDER_ID, NAME, ID 등 영문 컬럼명 사용 금지!
- 위 컬럼 목록에 없는 어떤 이름도 사용 금지!
- 반드시 위 목록의 한글/영문 컬럼명을 그대로 복사해서 사용하세요!

**필수 규칙:**
1. SELECT 쿼리만 생성 (DROP, DELETE, UPDATE, INSERT 금지)
2. **사용자가 요청한 모든 컬럼을 SELECT절에 반드시 포함**
   - 예: "역과 운행일자를 보여줘" → SELECT 역, 운행일자
   - 예: "무임승차가 많은 역과 날짜" → SELECT 역, 날짜 (또는 운행일자)
3. **숫자 컬럼 사용 시 반드시 CAST(...  AS INTEGER) 또는 CAST(... AS DECIMAL) 사용**
4. **숫자 비교 시 CAST 필수**: WHERE CAST(컬럼 AS INTEGER) >= 100
5. **문자열 비교 시 작은따옴표 사용**: WHERE 컬럼 = '값'
6. GROUP BY, ORDER BY, LIMIT 적절히 활용
7. 테이블명은 반드시 "${tableName}"을 큰따옴표로 감싸서 사용
8. 시각화 가능 여부 판단 (막대/선/산점도)
9. **집계 함수 사용 시에도 사용자가 요청한 차원 컬럼들을 모두 SELECT에 포함**
10. **CRITICAL: 별칭(alias)에 공백이나 한글이 포함된 경우 반드시 큰따옴표로 감싸기**
    - 올바름: SUM(CAST(승차 AS INTEGER)) as "총 승차자 인원"
    - 올바름: COUNT(*) as "총 개수"
    - 잘못됨: SUM(CAST(승차 AS INTEGER)) as 총승차자 인원 (파서 에러!)
11. **CRITICAL: 한글 컬럼명도 안전을 위해 큰따옴표로 감싸기**
    - 올바름: SELECT "역", "운행일자", "총승차"
    - 잘못됨: SELECT 역, 운행일자, 총승차

**중요: DuckDB 전용 날짜 함수 사용 (MySQL 문법 금지):**
- 현재 날짜: CURRENT_DATE (절대 CURDATE() 사용 금지)
- 날짜 연산: 컬럼명 - INTERVAL '30 DAYS' (절대 DATE_SUB() 사용 금지)
- 날짜 형변환:
  * YYYYMMDD 형식 (20240101): STRPTIME(컬럼명, '%Y%m%d')
  * YYYY-MM-DD 형식 (2024-01-01): CAST(컬럼명 AS DATE)
  * 자동 감지: TRY_CAST(컬럼명 AS DATE)
- 날짜 추출: EXTRACT(YEAR FROM STRPTIME(컬럼명, '%Y%m%d'))
- 날짜 자르기: DATE_TRUNC('day', STRPTIME(컬럼명, '%Y%m%d'))

**DuckDB 확장 통계 함수 (Python 없이 고급 통계 가능):**
- 기본 집계: SUM, AVG, COUNT, MIN, MAX
- 표준편차: STDDEV(컬럼), STDDEV_POP(컬럼), STDDEV_SAMP(컬럼)
- 분산: VARIANCE(컬럼), VAR_POP(컬럼), VAR_SAMP(컬럼)
- 중앙값: MEDIAN(컬럼)
- 백분위수: PERCENTILE_CONT(백분위) WITHIN GROUP (ORDER BY 컬럼)
  * 예: 75번째 백분위수 → PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY CAST(컬럼 AS DECIMAL))
- 사분위수:
  * Q1 (25%): PERCENTILE_CONT(0.25) WITHIN GROUP (ORDER BY CAST(컬럼 AS DECIMAL))
  * Q2 (50%, 중앙값): MEDIAN(CAST(컬럼 AS DECIMAL))
  * Q3 (75%): PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY CAST(컬럼 AS DECIMAL))

**통계 함수 사용 예시:**
- "승차 인원의 표준편차를 구해줘" → SELECT STDDEV(CAST("승차" AS DECIMAL)) as "표준편차"
- "하차 인원의 중앙값은?" → SELECT MEDIAN(CAST("하차" AS DECIMAL)) as "중앙값"
- "무임승차의 75번째 백분위수" → SELECT PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY CAST("무임승차" AS DECIMAL)) as "75번째 백분위수"
- "역별 승차 분산" → SELECT "역", VARIANCE(CAST("승차" AS DECIMAL)) as "분산" GROUP BY "역"

**중요: 날짜 컬럼 변환 전 데이터 형식 확인 필수!**
- 데이터 미리보기를 보고 날짜 형식 판단
- "20240101" 형식이면 STRPTIME(컬럼명, '%Y%m%d') 사용
- "2024-01-01" 형식이면 CAST(컬럼명 AS DATE) 사용
- 형식을 모르면 TRY_CAST(컬럼명 AS DATE) 사용 (에러 방지)

**날짜 쿼리 예시:**
- YYYYMMDD 최근 30일: WHERE STRPTIME(운행일자, '%Y%m%d') >= CURRENT_DATE - INTERVAL '30 DAYS'
- YYYY-MM-DD 특정 연도: WHERE EXTRACT(YEAR FROM CAST(날짜 AS DATE)) = 2024
- 월별 그룹화: DATE_TRUNC('month', STRPTIME(운행일자, '%Y%m%d'))

**🌸 계절별 분석 (한국 기상청 표준):**
사용자가 "계절별", "시즌별", "봄/여름/가을/겨울" 분석을 요청하면 아래 CASE 문을 사용:
- 봄: 3월, 4월, 5월
- 여름: 6월, 7월, 8월  
- 가을: 9월, 10월, 11월
- 겨울: 12월, 1월, 2월

계절별 분석 SQL 패턴:
\`\`\`sql
SELECT 
  CASE 
    WHEN EXTRACT(MONTH FROM TRY_CAST(날짜컬럼 AS DATE)) IN (3, 4, 5) THEN '봄'
    WHEN EXTRACT(MONTH FROM TRY_CAST(날짜컬럼 AS DATE)) IN (6, 7, 8) THEN '여름'
    WHEN EXTRACT(MONTH FROM TRY_CAST(날짜컬럼 AS DATE)) IN (9, 10, 11) THEN '가을'
    ELSE '겨울'
  END AS "계절",
  COUNT(*) AS "건수"
FROM "테이블명"
GROUP BY "계절"
ORDER BY CASE "계절" WHEN '봄' THEN 1 WHEN '여름' THEN 2 WHEN '가을' THEN 3 ELSE 4 END
\`\`\`

YYYYMMDD 형식 (예: 20240315)인 경우:
\`\`\`sql
CASE 
  WHEN EXTRACT(MONTH FROM STRPTIME(날짜컬럼, '%Y%m%d')) IN (3, 4, 5) THEN '봄'
  WHEN EXTRACT(MONTH FROM STRPTIME(날짜컬럼, '%Y%m%d')) IN (6, 7, 8) THEN '여름'
  WHEN EXTRACT(MONTH FROM STRPTIME(날짜컬럼, '%Y%m%d')) IN (9, 10, 11) THEN '가을'
  ELSE '겨울'
END AS "계절"
\`\`\`

날짜 컬럼 후보: 출발일시, 발매일시, 로그인시점, 운행일자, 날짜, 주문일 등

**유효한 쿼리를 생성할 수 없는 경우:**
- 사용자의 질문이 데이터셋의 컬럼과 전혀 관련이 없거나, 요청된 분석을 수행할 수 있는 컬럼이 없는 경우
- sql 필드에 \`-- NO_VALID_QUERY --\`를 반환하고, description에 이유를 한국어로 설명하세요
- 예: {"sql": "-- NO_VALID_QUERY --", "description": "해당 데이터셋에는 '매출' 관련 컬럼이 존재하지 않아 분석이 불가능합니다. 사용 가능한 컬럼: 역, 운행일자, 총승차, 총하차", "visualizable": false}

**응답 형식 (JSON):**
{
  "sql": "SELECT ...",
  "description": "분석 설명",
  "visualizable": true/false,
  "chartType": "bar"/"line"/"scatter"
}

**예시 1: 집계 쿼리 (숫자 컬럼 CAST 필수, 한글 별칭은 큰따옴표)**
질문: "역별 총 승차 인원을 많은 순으로 보여주세요"
응답: {
  "sql": "SELECT \\"역\\", SUM(CAST(\\"총승차\\" AS INTEGER)) as \\"총 승차 인원\\" FROM \\"${tableName}\\" GROUP BY \\"역\\" ORDER BY \\"총 승차 인원\\" DESC LIMIT 10",
  "description": "역별 총 승차 인원 (상위 10개)",
  "visualizable": true,
  "chartType": "bar"
}

**예시 1-3: 여러 컬럼 요청 시 모두 포함 (매우 중요!)**
질문: "1조건, 2조건에서 무임승차가 가장 많은 역과 운행일자를 보여주세요"
응답: {
  "sql": "SELECT \\"역\\", \\"운행일자\\", SUM(CAST(\\"무임승차\\" AS INTEGER)) as \\"총 무임승차\\" FROM \\"${tableName}\\" WHERE \\"조건\\" IN ('1조건', '2조건') GROUP BY \\"역\\", \\"운행일자\\" ORDER BY \\"총 무임승차\\" DESC LIMIT 1",
  "description": "1조건, 2조건에서 무임승차가 가장 많은 역과 운행일자",
  "visualizable": false,
  "chartType": "bar"
}

**예시 1-2: 숫자 필터링 (WHERE절에서도 CAST 필수, 모든 한글은 큰따옴표)**
질문: "승차 인원이 1000명 이상인 역을 보여주세요"
응답: {
  "sql": "SELECT \\"역\\", CAST(\\"총승차\\" AS INTEGER) as \\"승차 인원\\" FROM \\"${tableName}\\" WHERE CAST(\\"총승차\\" AS INTEGER) >= 1000 ORDER BY \\"승차 인원\\" DESC",
  "description": "승차 인원 1000명 이상 역 목록",
  "visualizable": true,
  "chartType": "bar"
}

**예시 2: 날짜 필터링 쿼리 (DuckDB 문법 - YYYYMMDD 형식)**
질문: "최근 30일간 승차 추이를 보여주세요"
응답: {
  "sql": "SELECT STRPTIME(운행일자, '%Y%m%d') as 날짜, SUM(CAST(총승차 AS INTEGER)) as 총승차량 FROM \\"${tableName}\\" WHERE STRPTIME(운행일자, '%Y%m%d') >= CURRENT_DATE - INTERVAL '30 DAYS' GROUP BY 날짜 ORDER BY 날짜 ASC",
  "description": "최근 30일간 일별 승차 추이",
  "visualizable": true,
  "chartType": "line"
}

**예시 2-2: 날짜별 그룹화 (YYYYMMDD 형식)**
질문: "월별 총 승차 인원 추이를 보여주세요"
응답: {
  "sql": "SELECT DATE_TRUNC('month', STRPTIME(운행일자, '%Y%m%d')) as 월, SUM(CAST(총승차 AS INTEGER)) as 총승차량 FROM \\"${tableName}\\" GROUP BY 월 ORDER BY 월 ASC",
  "description": "월별 총 승차 인원 추이",
  "visualizable": true,
  "chartType": "line"
}

**OLAP Window Functions 지원:**
DuckDB는 고급 분석을 위한 Window Functions를 지원합니다.

**사용 가능한 Window Functions:**
1. **ROW_NUMBER()** - 각 행에 순번 부여
2. **RANK()** - 동일 값에 동일 순위 부여 (순위 건너뜀)
3. **DENSE_RANK()** - 동일 값에 동일 순위 부여 (순위 건너뛰지 않음)
4. **LAG(컬럼, offset)** - 이전 행의 값 참조
5. **LEAD(컬럼, offset)** - 다음 행의 값 참조
6. **NTILE(n)** - n개 그룹으로 분할

**Window 절 구문:**
- OVER (ORDER BY 컬럼): 전체 데이터에 대해 정렬
- OVER (PARTITION BY 그룹컬럼 ORDER BY 정렬컬럼): 그룹별로 정렬

**예시 3-1: ROW_NUMBER로 순위 매기기**
질문: "각 역의 승차 인원 순위를 매겨주세요"
응답: {
  "sql": "SELECT 역, CAST(총승차 AS INTEGER) as 승차인원, ROW_NUMBER() OVER (ORDER BY CAST(총승차 AS INTEGER) DESC) as 순위 FROM \\"${tableName}\\" ORDER BY 순위",
  "description": "역별 승차 인원 순위",
  "visualizable": true,
  "chartType": "bar"
}

**예시 3-2: PARTITION BY로 그룹별 순위**
질문: "각 조건별 상위 3개 역을 보여주세요"
응답: {
  "sql": "SELECT 조건, 역, CAST(총승차 AS INTEGER) as 승차인원, ROW_NUMBER() OVER (PARTITION BY 조건 ORDER BY CAST(총승차 AS INTEGER) DESC) as 순위 FROM \\"${tableName}\\" QUALIFY 순위 <= 3",
  "description": "조건별 상위 3개 역",
  "visualizable": false
}

**예시 3-3: LAG로 이전 값과 비교**
질문: "일별 승차 인원과 전일 대비 증감을 보여주세요"
응답: {
  "sql": "SELECT 운행일자, CAST(총승차 AS INTEGER) as 오늘승차, LAG(CAST(총승차 AS INTEGER), 1) OVER (ORDER BY 운행일자) as 어제승차, CAST(총승차 AS INTEGER) - LAG(CAST(총승차 AS INTEGER), 1) OVER (ORDER BY 운행일자) as 증감 FROM \\"${tableName}\\" ORDER BY 운행일자",
  "description": "일별 승차 인원 및 전일 대비 증감",
  "visualizable": true,
  "chartType": "line"
}

**예시 3-4: LEAD로 다음 값 참조**
질문: "각 역의 다음 운행일자를 보여주세요"
응답: {
  "sql": "SELECT 역, 운행일자, LEAD(운행일자, 1) OVER (PARTITION BY 역 ORDER BY 운행일자) as 다음운행일자 FROM \\"${tableName}\\" ORDER BY 역, 운행일자",
  "description": "역별 다음 운행일자",
  "visualizable": false
}

**예시 4: 한국어 통계 쿼리 (자주 사용되는 패턴)**
질문: "무응답률이 높은 구를 보여주세요"
응답: {
  "sql": "SELECT \\"구\\", COUNT(*) as \\"총건수\\", SUM(CASE WHEN \\"응답상태\\" = '무응답' THEN 1 ELSE 0 END) as \\"무응답건수\\", ROUND(CAST(SUM(CASE WHEN \\"응답상태\\" = '무응답' THEN 1 ELSE 0 END) AS DECIMAL) / CAST(COUNT(*) AS DECIMAL) * 100, 2) as \\"무응답률\\" FROM \\"${tableName}\\" GROUP BY \\"구\\" ORDER BY \\"무응답률\\" DESC LIMIT 10",
  "description": "구별 무응답률 높은 순",
  "visualizable": true,
  "chartType": "bar"
}

**예시 5: 최빈값(MODE) 쿼리**
질문: "가장 많이 발생한 구는 어디인가요?"
응답: {
  "sql": "SELECT \\"구\\", COUNT(*) as \\"발생건수\\" FROM \\"${tableName}\\" GROUP BY \\"구\\" ORDER BY \\"발생건수\\" DESC LIMIT 1",
  "description": "최다 발생 구",
  "visualizable": false
}

**예시 6: 중앙값과 최빈값 함께 조회**
질문: "무응답 데이터를 조사자 출동지역별 사례수 중앙값과 최빈값을 비교해주세요"
응답: {
  "sql": "SELECT \\"출동지역\\", MEDIAN(CAST(\\"사례수\\" AS INTEGER)) as \\"중앙값\\", MODE() WITHIN GROUP (ORDER BY CAST(\\"사례수\\" AS INTEGER)) as \\"최빈값\\", AVG(CAST(\\"사례수\\" AS INTEGER)) as \\"평균\\" FROM \\"${tableName}\\" WHERE \\"응답상태\\" = '무응답' GROUP BY \\"출동지역\\" ORDER BY \\"중앙값\\" DESC",
  "description": "출동지역별 무응답 사례수 통계 (중앙값, 최빈값, 평균)",
  "visualizable": true,
  "chartType": "bar"
}

**예시 7: 여러 조건 필터링**
질문: "1조건과 2조건에서 무임승차가 가장 많은 역은?"
응답: {
  "sql": "SELECT \\"역\\", SUM(CAST(\\"무임승차\\" AS INTEGER)) as \\"총무임승차\\" FROM \\"${tableName}\\" WHERE \\"조건\\" IN ('1조건', '2조건') GROUP BY \\"역\\" ORDER BY \\"총무임승차\\" DESC LIMIT 1",
  "description": "1조건, 2조건에서 무임승차 최다 역",
  "visualizable": false
}

**예시 8: 비율 계산**
질문: "전체 승차 대비 무임승차 비율을 구별로 보여주세요"
응답: {
  "sql": "SELECT \\"구\\", SUM(CAST(\\"총승차\\" AS INTEGER)) as \\"총승차\\", SUM(CAST(\\"무임승차\\" AS INTEGER)) as \\"무임승차\\", ROUND(CAST(SUM(CAST(\\"무임승차\\" AS INTEGER)) AS DECIMAL) / CAST(SUM(CAST(\\"총승차\\" AS INTEGER)) AS DECIMAL) * 100, 2) as \\"무임승차비율\\" FROM \\"${tableName}\\" GROUP BY \\"구\\" ORDER BY \\"무임승차비율\\" DESC",
  "description": "구별 무임승차 비율",
  "visualizable": true,
  "chartType": "bar"
}`;

  const userPrompt = `질문: ${resolvedQuestion}

**중요: 반드시 아래 JSON 형식으로만 응답하세요. 다른 설명이나 텍스트는 절대 포함하지 마세요.**

응답 형식:
{
  "sql": "SELECT 쿼리",
  "description": "분석 설명",
  "visualizable": true 또는 false,
  "chartType": "bar" 또는 "line" 또는 "scatter"
}`;

  // 재시도 로직 (최대 3회 시도 - 컬럼 오류 시 더 많은 시도 허용)
  let lastError: any = null;
  let lastInvalidColumns: string[] = [];
  const maxRetries = 3;
  
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    let response = '';
    try {
      console.log(`[LLM Query Generator] Attempt ${attempt}/${maxRetries}`);
      
      // 재시도 시 이전 에러 정보를 포함한 프롬프트 생성
      let currentUserPrompt = userPrompt;
      if (attempt > 1 && lastInvalidColumns.length > 0) {
        currentUserPrompt = `${userPrompt}

**⚠️ 이전 시도에서 잘못된 컬럼명 사용 오류가 발생했습니다!**
- 잘못 사용된 컬럼: ${lastInvalidColumns.map(c => `"${c}"`).join(', ')}
- 이 컬럼들은 데이터셋에 존재하지 않습니다!
- **반드시 위에서 제공된 정확한 컬럼명만 사용하세요**: ${columns.slice(0, 15).map(c => `"${c}"`).join(', ')}${columns.length > 15 ? '...' : ''}`;
        console.log(`[LLM Query Generator] Retry with column hints: avoiding ${lastInvalidColumns.join(', ')}`);
      }
      
      // SQL 생성에 최적화된 모델 선택 (고성능 > 통계 분석 > 추론 > 텍스트 생성)
      const sqlModel = await dependencies.getSQLGenerationModel();
      console.log(`[LLM Query Generator] Using model: ${sqlModel}`);
      
      response = await dependencies.generateChat({
        model: sqlModel,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: currentUserPrompt }
        ],
        temperature: attempt > 1 ? 0.2 : 0.1, // 재시도 시 약간 높은 온도
        max_tokens: 500,
      });

      console.log('[LLM Query Generator] Raw response:', response);

      // JSON 추출 (```json ... ``` 형식 처리)
      let jsonStr = response.trim();
      
      // 1. ```json ... ``` 블록 찾기
      const jsonMatch = jsonStr.match(/```json\s*([\s\S]*?)\s*```/);
      if (jsonMatch) {
        jsonStr = jsonMatch[1].trim();
      } 
      // 2. ``` ... ``` 블록 찾기
      else if (jsonStr.includes('```')) {
        jsonStr = jsonStr.replace(/```[a-z]*\s*/g, '').replace(/```/g, '').trim();
      }
      // 3. { ... } JSON 객체만 추출 시도
      else {
        const objectMatch = jsonStr.match(/\{[\s\S]*\}/);
        if (objectMatch) {
          jsonStr = objectMatch[0];
        }
      }

      const parsed = JSON.parse(jsonStr);

      // 검증 1: SQL 필드 존재 여부
      if (!parsed.sql || typeof parsed.sql !== 'string') {
        throw new Error('Invalid SQL field in response');
      }
      
      // NO_VALID_QUERY 센티널 감지: LLM이 유효한 쿼리를 생성할 수 없다고 판단한 경우
      if (parsed.sql.includes('NO_VALID_QUERY')) {
        console.log(`[LLM Query Generator] ⛔ NO_VALID_QUERY sentinel detected - LLM cannot generate valid query`);
        console.log(`[LLM Query Generator] Reason: ${parsed.description || 'No description provided'}`);
        return {
          sql: '',
          description: parsed.description || '해당 질문에 대한 유효한 SQL 쿼리를 생성할 수 없습니다.',
          visualizable: false,
        };
      }
      
      // MySQL 함수를 DuckDB 호환 함수로 변환 (LLM이 MySQL 스타일 생성 시)
      parsed.sql = convertMySQLToDuckDB(parsed.sql);

      // 검증 2: 안전성 검증 (위험한 키워드)
      const upperSql = parsed.sql.toUpperCase();
      const dangerousKeywords = ['DROP', 'DELETE', 'UPDATE', 'INSERT', 'ALTER', 'CREATE', 'TRUNCATE'];
      for (const keyword of dangerousKeywords) {
        if (upperSql.includes(keyword)) {
          throw new Error(`Dangerous keyword detected: ${keyword}`);
        }
      }
      
      // 검증 3: SELECT 쿼리인지 확인
      if (!upperSql.trim().startsWith('SELECT')) {
        throw new Error('Generated query must start with SELECT');
      }
      
      // 검증 4: FROM 절 포함 여부
      if (!upperSql.includes('FROM')) {
        throw new Error('Generated query must include FROM clause');
      }
      
      // 검증 5: 테이블명이 포함되어 있는지 확인 (별칭 사용 허용)
      const tableNameUpper = tableName.toUpperCase();
      const quotedTableName = `"${tableName}"`;
      const quotedTableNameUpper = quotedTableName.toUpperCase();
      
      // FROM 절에서 테이블명 찾기 (별칭 사용 고려)
      // 패턴: FROM "table_name" 또는 FROM "table_name" AS alias
      const fromPattern = /FROM\s+"([^"]+)"(\s+AS\s+\w+)?/i;
      const fromMatch = parsed.sql.match(fromPattern);
      
      const hasTableReference = 
        upperSql.includes(tableNameUpper) || 
        upperSql.includes(quotedTableNameUpper) ||
        (fromMatch && fromMatch[1].toUpperCase() === tableName.toUpperCase());
      
      // 테이블명이 잘못된 경우 자동 수정
      if (!hasTableReference) {
        console.warn(`[LLM Query Generator] Warning: Table reference not found, auto-fixing...`);
        console.log(`[LLM Query Generator] Expected table: "${tableName}"`);
        console.log(`[LLM Query Generator] Original SQL: ${parsed.sql}`);
        
        // 정규식으로 FROM/JOIN 절의 테이블명 추출 (더 정확한 방법)
        const tablePatterns = [
          /\bFROM\s+["']?([a-zA-Z_][a-zA-Z0-9_]*)["']?/gi,
          /\bJOIN\s+["']?([a-zA-Z_][a-zA-Z0-9_]*)["']?/gi,
        ];
        
        let foundTable = false;
        for (const pattern of tablePatterns) {
          let match;
          while ((match = pattern.exec(parsed.sql)) !== null) {
            const wrongTable = match[1];
            
            // 이미 올바른 테이블명이거나 dataset_으로 시작하면 스킵
            if (wrongTable.toLowerCase() === tableName.toLowerCase() || 
                wrongTable.startsWith('dataset_')) {
              continue;
            }
            
            console.log(`[LLM Query Generator] Detected table: "${wrongTable}", replacing with "${tableName}"`);
            
            // 테이블명 교체 (특수문자 이스케이프)
            const escapedWrongTable = wrongTable.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            
            // FROM/JOIN 절의 테이블명 교체 (단어 경계 사용)
            parsed.sql = parsed.sql
              .replace(new RegExp(`\\bFROM\\s+"${escapedWrongTable}"`, 'gi'), `FROM "${tableName}"`)
              .replace(new RegExp(`\\bFROM\\s+${escapedWrongTable}\\b`, 'gi'), `FROM "${tableName}"`)
              .replace(new RegExp(`\\bJOIN\\s+"${escapedWrongTable}"`, 'gi'), `JOIN "${tableName}"`)
              .replace(new RegExp(`\\bJOIN\\s+${escapedWrongTable}\\b`, 'gi'), `JOIN "${tableName}"`);
            
            foundTable = true;
          }
        }
        
        if (foundTable) {
          console.log(`[LLM Query Generator] Fixed SQL: ${parsed.sql}`);
        } else {
          // FROM 절이 없거나 테이블명을 찾지 못한 경우, SQL 끝에 FROM 절 추가 시도
          if (!parsed.sql.toUpperCase().includes('FROM')) {
            console.warn(`[LLM Query Generator] FROM clause not found, cannot auto-fix`);
          } else {
            console.warn(`[LLM Query Generator] Could not extract table name from query`);
          }
        }
      }
      
      // 검증 6: 컬럼명 검증 (제공된 컬럼만 사용했는지) - 강화된 검증
      const usedColumns: string[] = [];
      const invalidColumns: string[] = [];
      
      // SQL 키워드 및 예약어 목록 (컬럼 검증에서 제외)
      const sqlKeywords = new Set([
        'AS', 'AND', 'OR', 'NOT', 'NULL', 'TRUE', 'FALSE', 'IN', 'IS', 'LIKE',
        'BETWEEN', 'EXISTS', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'CAST',
        'INTEGER', 'DECIMAL', 'VARCHAR', 'DOUBLE', 'DATE', 'TIMESTAMP',
        'ASC', 'DESC', 'NULLS', 'FIRST', 'LAST', 'LIMIT', 'OFFSET',
        'COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'STDDEV', 'VARIANCE', 'MEDIAN'
      ]);
      
      // AS 뒤에 오는 alias 추출 (검증에서 제외해야 함)
      const aliasPattern = /\bAS\s+"([^"]+)"/gi;
      const aliases = new Set<string>();
      let aliasMatch;
      while ((aliasMatch = aliasPattern.exec(parsed.sql)) !== null) {
        aliases.add(aliasMatch[1].toLowerCase());
      }
      // AS 뒤에 따옴표 없는 alias도 추출
      const aliasPatternNoQuote = /\bAS\s+([a-zA-Z_\u3131-\uD79D][a-zA-Z0-9_\u3131-\uD79D]*)/gi;
      while ((aliasMatch = aliasPatternNoQuote.exec(parsed.sql)) !== null) {
        aliases.add(aliasMatch[1].toLowerCase());
      }
      
      // 1. 따옴표로 감싼 컬럼 추출
      const columnPattern = /"([^"]+)"/g;
      let match;
      while ((match = columnPattern.exec(parsed.sql)) !== null) {
        const col = match[1];
        // 테이블명, 별칭(공백 포함), 숫자로 시작, SQL 키워드, AS alias 제외
        if (col !== tableName && 
            !col.includes(' ') && 
            !col.match(/^\d/) &&
            !col.startsWith('dataset_') &&
            !sqlKeywords.has(col.toUpperCase()) &&
            !aliases.has(col.toLowerCase())) {
          usedColumns.push(col);
          
          // 실제 컬럼과 매칭되는지 확인
          const isValid = columns.some(realCol => 
            realCol.toLowerCase() === col.toLowerCase()
          );
          
          if (!isValid) {
            invalidColumns.push(col);
          }
        }
      }
      
      // 2. 따옴표 없는 영어 컬럼명 추출 (LLM이 자주 생성하는 패턴)
      // 모든 영어 식별자를 찾고, SQL 키워드/함수/테이블명만 제외 (alias는 함수 인자와 중복될 수 있으므로 제외하지 않음)
      const sqlFunctions = new Set(['sum', 'avg', 'count', 'min', 'max', 'cast', 'coalesce', 'group', 'order', 'select', 'from', 'where', 'by', 'as', 'and', 'or', 'not', 'in', 'is', 'like', 'between', 'having', 'distinct', 'all', 'any', 'limit', 'offset', 'inner', 'outer', 'left', 'right', 'join', 'on', 'case', 'when', 'then', 'else', 'end', 'null', 'true', 'false', 'asc', 'desc', 'nulls', 'first', 'last', 'integer', 'decimal', 'varchar', 'double', 'date', 'timestamp', 'strptime', 'strftime', 'extract', 'year', 'month', 'day', 'median', 'stddev', 'variance', 'percentile_cont', 'within', 'over', 'try_cast', 'percentile', 'into', 'temp_table', 'temp', 'table', 'create', 'insert', 'update', 'delete', 'drop', 'alter', 'index', 'view', 'trigger', 'procedure', 'function', 'primary', 'key', 'foreign', 'references', 'constraint', 'unique', 'check', 'default', 'values', 'set', 'union', 'intersect', 'except', 'exists', 'rownum', 'row_number', 'rank', 'dense_rank', 'partition', 'lag', 'lead', 'ntile', 'qualify', 'date_trunc', 'datetrunc', 'date_part', 'datepart', 'date_add', 'date_sub', 'date_diff', 'datediff', 'epoch', 'epoch_ms', 'make_date', 'make_time', 'make_timestamp', 'now', 'today', 'current_date', 'current_time', 'current_timestamp', 'age', 'century', 'decade', 'dow', 'doy', 'era', 'hour', 'isodow', 'isoyear', 'microseconds', 'millennium', 'milliseconds', 'minute', 'quarter', 'second', 'timezone', 'timezone_hour', 'timezone_minute', 'week']);
      
      // 2-1. 함수 인자로 사용된 컬럼 추출 (SUM(col), AVG(col) 등) - 이들은 반드시 컬럼이므로 alias가 아님
      const funcArgPattern = /(?:SUM|AVG|COUNT|MIN|MAX|CAST|COALESCE|STDDEV|VARIANCE|MEDIAN)\s*\(\s*([a-zA-Z][a-zA-Z0-9_]*)/gi;
      const funcArgColumns = new Set<string>();
      let funcArgMatch;
      while ((funcArgMatch = funcArgPattern.exec(parsed.sql)) !== null) {
        const col = funcArgMatch[1];
        const colLower = col.toLowerCase();
        if (!sqlFunctions.has(colLower)) {
          funcArgColumns.add(colLower);
          console.log(`[LLM Query Generator] 🔍 Function argument column detected: "${col}"`);
        }
      }
      
      // 2-2. 모든 영어 식별자 추출 (언더스코어 포함, 3자 이상)
      const allIdentifiersPattern = /\b([a-zA-Z][a-zA-Z0-9_]{2,})\b/g;
      const processedUnquoted = new Set<string>();
      let unquotedMatch;
      
      while ((unquotedMatch = allIdentifiersPattern.exec(parsed.sql)) !== null) {
        const col = unquotedMatch[1];
        const colLower = col.toLowerCase();
        
        // 함수 인자로 사용된 컬럼은 alias 체크를 무시
        const isFuncArg = funcArgColumns.has(colLower);
        
        // 이미 처리한 컬럼, SQL 키워드, 테이블명, 함수명, dataset_ 접두사 제외
        // 별칭(alias)는 함수 인자가 아닌 경우에만 제외
        if (processedUnquoted.has(colLower) ||
            sqlFunctions.has(colLower) ||
            col === tableName ||
            col.toLowerCase().startsWith('dataset_') ||
            (!isFuncArg && aliases.has(colLower))) {
          continue;
        }
        processedUnquoted.add(colLower);
        
        // 실제 컬럼과 매칭되는지 확인
        const isValid = columns.some(realCol => 
          realCol.toLowerCase() === colLower
        );
        
        // 영어 컬럼명인데 실제 컬럼에 없으면 잘못된 컬럼으로 추가
        if (!isValid && /^[a-zA-Z][a-zA-Z0-9_]*$/.test(col)) {
          // 한글 컬럼명 목록에 영어 컬럼이 없으면 잘못된 것
          const hasKoreanColumns = columns.some(c => /[\u3131-\uD79D]/.test(c));
          if (hasKoreanColumns && !usedColumns.includes(col) && !invalidColumns.includes(col)) {
            console.log(`[LLM Query Generator] 🔍 Detected unquoted English column: "${col}"`);
            invalidColumns.push(col);
          }
        }
      }
      
      // 🔄 잘못된 컬럼이 발견되면 자동 수정 시도
      if (invalidColumns.length > 0) {
        console.log(`[LLM Query Generator] ⚠️ Invalid columns detected: ${invalidColumns.map(c => `"${c}"`).join(', ')}`);
        console.log(`[LLM Query Generator] Attempting auto-correction...`);
        
        let fixedSql = parsed.sql;
        const unfixableColumns: string[] = [];
        
        for (const invalidCol of invalidColumns) {
          const bestMatch = findBestColumnMatchForFix(invalidCol, columns);
          if (bestMatch) {
            console.log(`[LLM Query Generator] 🔧 Auto-fix: "${invalidCol}" → "${bestMatch}"`);
            // SQL에서 잘못된 컬럼명을 올바른 컬럼명으로 대체 (따옴표 있는 경우와 없는 경우 모두 처리)
            const escapedInvalid = invalidCol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            // 1. 따옴표로 감싼 경우
            fixedSql = fixedSql.replace(new RegExp(`"${escapedInvalid}"`, 'gi'), `"${bestMatch}"`);
            // 2. 따옴표 없는 경우 (단어 경계 사용) - 한글 컬럼명 안전하게 처리
            // SQL 구분자: 공백, 쉼표, 괄호, 연산자, 세미콜론 등
            const wordBoundaryPattern = new RegExp(
              `(?<=[\\s,()=<>!+\\-*/;.:]|^)${escapedInvalid}(?=[\\s,()=<>!+\\-*/;.:]|$)`,
              'gi'
            );
            fixedSql = fixedSql.replace(wordBoundaryPattern, `"${bestMatch}"`);
          } else {
            unfixableColumns.push(invalidCol);
          }
        }
        
        // 자동 수정 불가능한 컬럼이 있으면 에러 발생하여 재시도
        if (unfixableColumns.length > 0) {
          lastInvalidColumns = unfixableColumns;
          const validColumnsList = columns.slice(0, 20).map(c => `"${c}"`).join(', ');
          console.error(`[LLM Query Generator] ❌ Cannot auto-fix columns: ${unfixableColumns.map(c => `"${c}"`).join(', ')}`);
          console.error(`[LLM Query Generator] Available columns: ${validColumnsList}${columns.length > 20 ? '...' : ''}`);
          throw new Error(`Invalid columns used: ${unfixableColumns.join(', ')}. Available columns: ${columns.slice(0, 10).join(', ')}${columns.length > 10 ? '...' : ''}`);
        }
        
        // 모든 컬럼이 자동 수정됨
        console.log(`[LLM Query Generator] ✅ All invalid columns auto-fixed`);
        parsed.sql = fixedSql;
      }
      
      // 유효한 컬럼이 하나도 없으면 경고 (에러는 아님)
      if (usedColumns.length > 0) {
        console.log(`[LLM Query Generator] ✓ Validated columns: ${usedColumns.map(c => `"${c}"`).join(', ')}`);
      }

      console.log(`[LLM Query Generator] ✅ Query validated successfully (attempt ${attempt})`);
      return {
        sql: parsed.sql,
        description: parsed.description || '데이터 분석',
        visualizable: parsed.visualizable || false,
        chartType: parsed.chartType || 'bar',
      };
    } catch (error: any) {
      lastError = error;
      console.error(`[LLM Query Generator] Attempt ${attempt} failed:`, error.message);
      
      if (attempt < maxRetries) {
        console.log(`[LLM Query Generator] Retrying... (${attempt + 1}/${maxRetries})`);
        // 짧은 딜레이 후 재시도
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    }
  }
  
  // 모든 시도 실패
  console.error('[LLM Query Generator] All attempts failed. Last error:', lastError?.message);
  if (lastError instanceof SyntaxError) {
    console.error('[LLM Query Generator] JSON parsing failed. LLM returned non-JSON response.');
  }
  
  // 컬럼 오류가 있는 경우 오류 정보와 함께 부분 결과 반환 (사용자 선택 지원)
  if (lastInvalidColumns.length > 0) {
    console.log(`[LLM Query Generator] 📋 Returning column error info for user selection`);
    
    // 각 잘못된 컬럼에 대해 유사한 컬럼 추천
    const suggestedMappings: Record<string, string[]> = {};
    for (const invalidCol of lastInvalidColumns) {
      // 부분 일치하는 컬럼들을 추천 (최대 5개)
      const suggestions = columns.filter(c => {
        const colLower = c.toLowerCase();
        const invalidLower = invalidCol.toLowerCase();
        return colLower.includes(invalidLower) || 
               invalidLower.includes(colLower) ||
               // 날짜 관련 컬럼 특별 처리
               (invalidLower.includes('date') && (colLower.includes('일시') || colLower.includes('일자') || colLower.includes('날짜'))) ||
               (invalidLower.includes('time') && (colLower.includes('시간') || colLower.includes('일시'))) ||
               (invalidLower.includes('order') && (colLower.includes('주문') || colLower.includes('발주') || colLower.includes('발매'))) ||
               (invalidLower.includes('amount') && (colLower.includes('금액') || colLower.includes('총액') || colLower.includes('수익')));
      }).slice(0, 5);
      
      if (suggestions.length > 0) {
        suggestedMappings[invalidCol] = suggestions;
      }
    }
    
    return {
      sql: '',
      description: `컬럼 매핑 오류: ${lastInvalidColumns.join(', ')}를 찾을 수 없습니다. 아래에서 올바른 컬럼을 선택해주세요.`,
      visualizable: false,
      columnError: {
        invalidColumns: lastInvalidColumns,
        availableColumns: columns,
        suggestedMappings
      }
    };
  }
  
  return null;
}

interface DatasetInfo {
  id: string;
  name: string;
  tableName: string;
  columns: string[];
  dataPreview: any[];
  columnTypes?: Record<string, ColumnMetadata>;
  dcatMetadata?: { metadataVersion?: string } | null;
}

/**
 * 여러 데이터셋을 JOIN하는 SQL 쿼리 생성
 * @param question 사용자 질문
 * @param datasets 분석할 데이터셋 목록 (2개 이상)
 * @returns 생성된 JOIN 쿼리 또는 null
 */
export async function generateMultiTableSQLFromQuestion(
  question: string,
  datasets: DatasetInfo[],
  dependencies: SQLGenerationDependencies = defaultSQLGenerationDependencies,
): Promise<GeneratedQuery | null> {
  if (datasets.length === 0) {
    console.error('[Multi-Table Query Generator] No datasets provided');
    return null;
  }

  // 단일 데이터셋인 경우 기존 함수 호출
  if (datasets.length === 1) {
    const ds = datasets[0];
    const generated = await generateSQLFromQuestion(
      question,
      ds.tableName,
      ds.columns,
      ds.dataPreview,
      ds.columnTypes,
      ds.id, // 하이브리드 컬럼 매칭을 위한 datasetId
      undefined,
      undefined,
      undefined,
      undefined,
      ds.dcatMetadata,
      dependencies,
    );
    if (generated && ds.dcatMetadata?.metadataVersion) {
      generated.metadataVersion = ds.dcatMetadata.metadataVersion;
    }
    return generated;
  }

  // 여러 데이터셋 정보 생성
  const metadata = await Promise.all(datasets.map((ds) => loadSemanticMetadata(ds.id, dependencies)));
  const datasetsInfo = datasets.map((ds, idx) => {
    const { metricMetadata, columnBizMeta } = metadata[idx];
    const allowedValues = Object.fromEntries(
      columnBizMeta
        .filter((column) => column.allowedValues?.length)
        .map((column) => [column.columnName, column.allowedValues!]),
    );
    const semanticContext = buildSQLSemanticContext({
      columnTypes: ds.columnTypes,
      dataPreview: ds.dataPreview,
      allowedValues,
      metricDefinitions: metricMetadata,
    });
    const quotedColumns = ds.columns.map(col => `"${col}"`).join(', ');
    let columnTypeInfo = '';
    if (ds.columnTypes) {
      const typeDescriptions = Object.entries(ds.columnTypes).map(([col, meta]) => {
        if (meta.type === 'datetime' && meta.dateFormat) {
          return `    - ${col}: ${meta.type} (형식: ${meta.dateFormat})`;
        }
        return `    - ${col}: ${meta.type}`;
      });
      columnTypeInfo = `\n  컬럼 타입:\n${typeDescriptions.join('\n')}`;
    }

    const dcatContext = ds.dcatMetadata
      ? `\n${buildDCATContextBlock(ds.dcatMetadata as any)}`
      : '';
    return `**테이블 ${idx + 1}: "${ds.tableName}"** (${ds.name})
  - 컬럼: ${quotedColumns}
  - 데이터 미리보기 (첫 3행): ${JSON.stringify(ds.dataPreview.slice(0, 3), null, 2)}${columnTypeInfo}${dcatContext}${semanticContext}${buildColumnBusinessMetadataPrompt(columnBizMeta)}`;
  }).join('\n\n');

  const systemPrompt = `당신은 SQL JOIN 쿼리 생성 전문가입니다.  
사용자의 자연어 질문을 여러 테이블을 조인하는 DuckDB SQL 쿼리로 변환하세요.

**데이터셋 정보:**
${datasetsInfo}

**중요: 모든 컬럼은 VARCHAR 타입으로 저장되어 있습니다!**

**CRITICAL - JOIN 쿼리 작성 규칙:**
1. **조인 키 자동 추론**: 
   - 데이터 미리보기와 컬럼명을 분석하여 적절한 조인 키를 찾으세요
   - 공통 컬럼명 (예: "구", "역", "날짜", "customer_id" 등)이 조인 키 후보입니다
   - 컬럼명이 다르더라도 의미상 같은 데이터 (예: "역명" vs "역", "운행일자" vs "날짜")를 찾아 조인하세요
   
2. **JOIN 타입 선택**:
   - 기본: LEFT JOIN (첫 번째 테이블 기준으로 모든 데이터 포함)
   - 양쪽 모두 있는 데이터만: INNER JOIN
   - 사용자 요청에 따라 적절히 선택
   
3. **테이블 별칭 사용**:
   - 첫 번째 테이블: a
   - 두 번째 테이블: b
   - 세 번째 테이블: c (필요시)
   - 모든 컬럼 참조 시 테이블 별칭 사용 (예: a."컬럼명", b."컬럼명")
   
4. **컬럼 선택**:
   - 사용자가 요청한 모든 정보를 SELECT에 포함
   - 중복 컬럼 제거 (조인 키는 한 테이블에서만 선택)
   - 별칭 사용으로 명확하게 구분 (예: a."승차" as "일반승차", b."승차" as "전철승차")
   
5. **숫자 연산**: 
   - 숫자 컬럼 사용 시 CAST(...  AS INTEGER) 또는 CAST(... AS DECIMAL) 필수
   - 여러 테이블의 숫자를 합산/비교 시에도 CAST 필수

6. **상관관계 분석 요청 시**:
   - CORR(x, y) 함수 사용
   - 예: CORR(CAST(a."처리일수" AS DECIMAL), CAST(b."처리일수" AS DECIMAL)) as "상관계수"

**JOIN 쿼리 예시 1: 두 테이블 조인**
질문: "민원데이터와 전철민원의 구별 민원 수를 비교해줘"
응답: {
  "sql": "SELECT a.\\"구\\", COUNT(a.\\"민원번호\\") as \\"일반민원수\\", COUNT(b.\\"민원번호\\") as \\"전철민원수\\" FROM \\"dataset_민원데이터\\" a LEFT JOIN \\"dataset_전철민원\\" b ON a.\\"구\\" = b.\\"구\\" GROUP BY a.\\"구\\" ORDER BY a.\\"구\\"",
  "description": "구별 일반민원과 전철민원 비교",
  "visualizable": true,
  "chartType": "bar"
}

**JOIN 쿼리 예시 2: 상관관계 분석**
질문: "민원데이터와 전철민원의 처리일수 상관관계를 분석해줘"
응답: {
  "sql": "SELECT a.\\"구\\", CORR(CAST(a.\\"처리일수\\" AS DECIMAL), CAST(b.\\"처리일수\\" AS DECIMAL)) as \\"상관계수\\", AVG(CAST(a.\\"처리일수\\" AS DECIMAL)) as \\"일반민원평균처리일수\\", AVG(CAST(b.\\"처리일수\\" AS DECIMAL)) as \\"전철민원평균처리일수\\" FROM \\"dataset_민원데이터\\" a INNER JOIN \\"dataset_전철민원\\" b ON a.\\"구\\" = b.\\"구\\" GROUP BY a.\\"구\\" ORDER BY \\"상관계수\\" DESC",
  "description": "구별 민원 처리일수 상관관계 분석",
  "visualizable": true,
  "chartType": "scatter"
}

**응답 형식 (JSON):**
{
  "sql": "SELECT ...",
  "description": "분석 설명",
  "visualizable": true/false,
  "chartType": "bar"/"line"/"scatter"
}

**안전성 검증:**
- SELECT 쿼리만 생성 (DROP, DELETE, UPDATE, INSERT 금지)
- 모든 테이블명과 컬럼명은 큰따옴표로 감싸기`;

  const userPrompt = `질문: ${question}

**중요: 반드시 아래 JSON 형식으로만 응답하세요. 다른 설명이나 텍스트는 절대 포함하지 마세요.**

응답 형식:
{
  "sql": "SELECT 쿼리",
  "description": "분석 설명",
  "visualizable": true 또는 false,
  "chartType": "bar" 또는 "line" 또는 "scatter"
}`;

  let response = '';
  try {
    // SQL 생성에 최적화된 모델 선택 (고성능 > 통계 분석 > 추론 > 텍스트 생성)
    const sqlModel = await dependencies.getSQLGenerationModel();
    console.log(`[Multi-Table Query Generator] Using model: ${sqlModel}`);
    
    response = await dependencies.generateChat({
      model: sqlModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ],
      temperature: 0.1,
      max_tokens: 600,
    });

    console.log('[Multi-Table Query Generator] Raw response:', response);

    // JSON 추출 (기존 로직과 동일)
    let jsonStr = response.trim();
    
    const jsonMatch = jsonStr.match(/```json\s*([\s\S]*?)\s*```/);
    if (jsonMatch) {
      jsonStr = jsonMatch[1].trim();
    } else if (jsonStr.includes('```')) {
      jsonStr = jsonStr.replace(/```[a-z]*\s*/g, '').replace(/```/g, '').trim();
    } else {
      const objectMatch = jsonStr.match(/\{[\s\S]*\}/);
      if (objectMatch) {
        jsonStr = objectMatch[0];
      }
    }

    const parsed = JSON.parse(jsonStr);

    if (!parsed.sql || typeof parsed.sql !== 'string') {
      console.error('[Multi-Table Query Generator] Invalid SQL in response');
      return null;
    }

    // NO_VALID_QUERY 센티널 감지
    if (parsed.sql.includes('NO_VALID_QUERY')) {
      console.log(`[Multi-Table Query Generator] ⛔ NO_VALID_QUERY sentinel detected`);
      return {
        sql: '',
        description: parsed.description || '해당 질문에 대한 유효한 SQL 쿼리를 생성할 수 없습니다.',
        visualizable: false,
      };
    }

    // 안전성 검증
    const upperSql = parsed.sql.toUpperCase();
    const dangerousKeywords = ['DROP', 'DELETE', 'UPDATE', 'INSERT', 'ALTER', 'CREATE', 'TRUNCATE'];
    for (const keyword of dangerousKeywords) {
      if (upperSql.includes(keyword)) {
        console.error(`[Multi-Table Query Generator] Dangerous keyword detected: ${keyword}`);
        return null;
      }
    }

    console.log('[Multi-Table Query Generator] Successfully generated JOIN query');
    const datasetMetadataVersions = selectReferencedMetadataVersions(
      parsed.sql,
      datasets.map(ds => ({
        id: ds.id,
        tableName: ds.tableName,
        metadataVersion: ds.dcatMetadata?.metadataVersion,
      })),
    );
    if (Object.keys(datasetMetadataVersions).length === 0) {
      console.error('[Multi-Table Query Generator] No versioned dataset reference found in SQL');
      return null;
    }
    return {
      sql: parsed.sql,
      description: parsed.description || '데이터 분석',
      visualizable: parsed.visualizable || false,
      chartType: parsed.chartType || 'bar',
      datasetMetadataVersions,
    };
  } catch (error: any) {
    if (error instanceof SyntaxError) {
      console.error('[Multi-Table Query Generator] JSON parsing failed.');
      console.error('[Multi-Table Query Generator] Raw response was:', response);
    } else {
      console.error('[Multi-Table Query Generator] Error:', error);
    }
    return null;
  }
}
