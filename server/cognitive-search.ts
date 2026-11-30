/**
 * 인지검색 (Cognitive Search) 엔진
 * 
 * 사용자 쿼리를 이해하고 확장하여 더 정확한 검색 결과를 제공합니다.
 * - Query Expansion: 동의어/유사어 확장
 * - Query Rewriting: 쿼리 재작성  
 * - Spell Correction: 오타 수정 (간단한 버전)
 */

// 한국어 동의어 사전
const KOREAN_SYNONYMS: Record<string, string[]> = {
  // 수량/정도
  '많은': ['다수', '상위', '최대', '최고', '최상위', '높은'],
  '적은': ['소수', '하위', '최소', '최저', '최하위', '낮은'],
  '전체': ['모든', '모두', '총', '합계', '전부'],
  
  // 위치/장소
  '역': ['역명', '정거장', '승강장', '플랫폼'],
  '지역': ['구역', '지구', '구', '동'],
  
  // 시간
  '날짜': ['일자', '연월일', '기준일', '운행일자', '일'],
  '시간': ['시각', '시점', '시분', '타임'],
  '최근': ['최신', '근래', '요즘', '작금'],
  '과거': ['이전', '예전', '옛날', '전에'],
  
  // 통계 용어
  '평균': ['산술평균', '중간값', '평균치', '평균값'],
  '합계': ['총합', '합', '누적', '총계', '총액'],
  '개수': ['건수', '수량', '갯수', '총개수', '총건수'],
  '비율': ['퍼센트', '백분율', '점유율', '비중'],
  
  // 동작
  '분석': ['조회', '확인', '검토', '살펴보기', '파악'],
  '비교': ['대비', '대조', '비교분석', '차이 분석'],
  '정렬': ['순서', '나열', '배열', '순위'],
  
  // 상태
  '증가': ['상승', '증대', '향상', '늘어남', '늘어나다'],
  '감소': ['하락', '축소', '감축', '줄어듬', '줄어들다'],
  '변화': ['추이', '흐름', '동향', '변동', '트렌드'],
};

// 컬럼명 매핑 (일반 용어 → 실제 컬럼명 후보)
const COLUMN_MAPPING: Record<string, string[]> = {
  '역': ['역명', '역ID', '정거장명', '정류소'],
  '날짜': ['운행일자', '날짜', '일자', '기준일', '등록일'],
  '노선': ['노선명', '노선번호', '호선', '라인'],
  '승차': ['승차인원', '승차수', '승차총수', '총승차'],
  '하차': ['하차인원', '하차수', '하차총수', '총하차'],
  '무임승차': ['무임승차인원', '무임승차수', '무임승차총수'],
  '인원': ['인원수', '사람수', '총인원', '합계인원'],
};

// 오타 교정 사전 (일반적인 오타만 - 단어 경계 체크 포함)
// 너무 공격적인 치환을 방지하기 위해 전체 단어만 매칭
const SPELL_CORRECTIONS: Record<string, string> = {
  '평귬': '평균',
  '함계': '합계',
  '노선선': '노선',
  '일잦': '일자',
  // 주의: 한 글자 교정은 잘못된 치환 위험이 높아 제거
};

export interface ExpandedQuery {
  original: string;
  expanded: string[];
  corrected: string;
  suggestedColumns: string[];
}

/**
 * 쿼리 확장 (Query Expansion)
 * 
 * @param query 원본 쿼리
 * @returns 확장된 쿼리 목록
 */
export function expandQuery(query: string): string[] {
  const queryLower = query.toLowerCase();
  const expanded: Set<string> = new Set([query]); // 원본도 포함
  
  // 동의어 치환
  Object.entries(KOREAN_SYNONYMS).forEach(([term, synonyms]) => {
    if (queryLower.includes(term)) {
      synonyms.forEach(synonym => {
        const expandedQuery = query.replace(new RegExp(term, 'gi'), synonym);
        expanded.add(expandedQuery);
      });
    }
  });
  
  return Array.from(expanded);
}

/**
 * 오타 교정 (Spell Correction)
 * 
 * 단어 경계를 체크하여 안전하게 교정합니다.
 * 예: "총승차"에서 "총"을 "총"으로 치환하지 않음
 * 
 * @param query 원본 쿼리
 * @returns 교정된 쿼리
 */
export function correctSpelling(query: string): string {
  let corrected = query;
  
  Object.entries(SPELL_CORRECTIONS).forEach(([typo, correct]) => {
    // 단어 경계 체크: 앞뒤에 공백이나 문장 시작/끝이 있을 때만 치환
    // \b는 한글에서 작동하지 않으므로 명시적으로 공백과 경계 체크
    const pattern = new RegExp(`(^|\\s)${typo}($|\\s)`, 'gi');
    corrected = corrected.replace(pattern, `$1${correct}$2`);
  });
  
  return corrected;
}

/**
 * 컬럼명 추천 (Column Suggestion)
 * 
 * @param query 사용자 쿼리
 * @returns 추천 컬럼명 목록
 */
export function suggestColumns(query: string): string[] {
  const queryLower = query.toLowerCase();
  const suggestions: Set<string> = new Set();
  
  Object.entries(COLUMN_MAPPING).forEach(([term, columns]) => {
    if (queryLower.includes(term)) {
      columns.forEach(col => suggestions.add(col));
    }
  });
  
  return Array.from(suggestions);
}

/**
 * 쿼리 재작성 (Query Rewriting)
 * 
 * 자연어 쿼리를 더 구조화된 형태로 재작성합니다.
 * 
 * @param query 원본 자연어 쿼리
 * @returns 재작성된 쿼리 정보
 */
export function rewriteQuery(query: string): {
  rewritten: string;
  filters: string[];
  aggregations: string[];
  sortings: string[];
} {
  const queryLower = query.toLowerCase();
  const filters: string[] = [];
  const aggregations: string[] = [];
  const sortings: string[] = [];
  let rewritten = query;
  
  // 필터 조건 추출
  const filterPatterns = [
    { pattern: /(\d+)호선/, extract: (m: RegExpMatchArray) => `노선 = ${m[1]}호선` },
    { pattern: /(\d+)년/, extract: (m: RegExpMatchArray) => `연도 = ${m[1]}` },
    { pattern: /(\d+)월/, extract: (m: RegExpMatchArray) => `월 = ${m[1]}` },
    { pattern: /(\d+)일/, extract: (m: RegExpMatchArray) => `일 = ${m[1]}` },
  ];
  
  filterPatterns.forEach(({ pattern, extract }) => {
    const matches = queryLower.match(pattern);
    if (matches) {
      filters.push(extract(matches));
    }
  });
  
  // 집계 함수 추출
  if (/평균|평균치/.test(queryLower)) {
    aggregations.push('AVG');
  }
  if (/합계|총합|총/.test(queryLower)) {
    aggregations.push('SUM');
  }
  if (/개수|건수|몇 개/.test(queryLower)) {
    aggregations.push('COUNT');
  }
  if (/최대|최고|가장 많은/.test(queryLower)) {
    aggregations.push('MAX');
  }
  if (/최소|최저|가장 적은/.test(queryLower)) {
    aggregations.push('MIN');
  }
  
  // 정렬 조건 추출
  if (/많은 순|내림차순|상위/.test(queryLower)) {
    sortings.push('DESC');
  }
  if (/적은 순|오름차순|하위/.test(queryLower)) {
    sortings.push('ASC');
  }
  
  // 쿼리 정규화
  rewritten = rewritten
    .replace(/\s+/g, ' ') // 공백 정규화
    .trim();
  
  return {
    rewritten,
    filters,
    aggregations,
    sortings,
  };
}

/**
 * 통합 인지검색 엔진
 * 
 * @param query 원본 사용자 쿼리
 * @returns 인지검색 결과
 */
export function cognitiveSearch(query: string): ExpandedQuery {
  // 1. 오타 교정
  const corrected = correctSpelling(query);
  
  // 2. 쿼리 확장 (동의어)
  const expanded = expandQuery(corrected);
  
  // 3. 컬럼명 추천
  const suggestedColumns = suggestColumns(corrected);
  
  console.log(`[CognitiveSearch] Original: "${query}"`);
  if (corrected !== query) {
    console.log(`[CognitiveSearch] Corrected: "${corrected}"`);
  }
  console.log(`[CognitiveSearch] Expanded: ${expanded.length} variants`);
  if (suggestedColumns.length > 0) {
    console.log(`[CognitiveSearch] Suggested columns: ${suggestedColumns.join(', ')}`);
  }
  
  return {
    original: query,
    expanded,
    corrected,
    suggestedColumns,
  };
}

/**
 * 쿼리 의도 파악 (Query Understanding)
 * 
 * 쿼리의 구조를 분석하여 의도를 파악합니다.
 * 
 * @param query 사용자 쿼리
 * @returns 쿼리 의도 정보
 */
export function understandQuery(query: string): {
  needsAggregation: boolean;
  needsFiltering: boolean;
  needsSorting: boolean;
  needsGrouping: boolean;
  detectedEntities: {
    metrics: string[];
    dimensions: string[];
    timeframes: string[];
  };
} {
  const queryLower = query.toLowerCase();
  
  // 집계 필요 여부
  const needsAggregation = /평균|합계|개수|최대|최소|총|전체/.test(queryLower);
  
  // 필터링 필요 여부
  const needsFiltering = /호선|년|월|일|조건|에서|만/.test(queryLower);
  
  // 정렬 필요 여부
  const needsSorting = /순|정렬|상위|하위|많은|적은/.test(queryLower);
  
  // 그룹핑 필요 여부
  const needsGrouping = /별로|별|그룹|분류|구분/.test(queryLower);
  
  // 엔티티 추출
  const metrics: string[] = [];
  const dimensions: string[] = [];
  const timeframes: string[] = [];
  
  // 메트릭 (측정값)
  if (/승차|인원|수|건수/.test(queryLower)) metrics.push('승차인원');
  if (/하차/.test(queryLower)) metrics.push('하차인원');
  if (/무임승차/.test(queryLower)) metrics.push('무임승차');
  
  // 차원 (분류 기준)
  if (/역|정거장/.test(queryLower)) dimensions.push('역명');
  if (/노선|호선/.test(queryLower)) dimensions.push('노선');
  if (/지역|구|동/.test(queryLower)) dimensions.push('지역');
  
  // 시간대
  if (/년|연도/.test(queryLower)) timeframes.push('년');
  if (/월/.test(queryLower)) timeframes.push('월');
  if (/일|날짜/.test(queryLower)) timeframes.push('일');
  if (/최근|요즘/.test(queryLower)) timeframes.push('최근');
  
  return {
    needsAggregation,
    needsFiltering,
    needsSorting,
    needsGrouping,
    detectedEntities: {
      metrics,
      dimensions,
      timeframes,
    },
  };
}
