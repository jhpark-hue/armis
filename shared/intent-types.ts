// 공유 Intent 타입 정의
// 클라이언트와 서버 모두에서 사용

// KURE-v1 세부 의도 카테고리 (SQL 쿼리 생성용)
export type KUREIntentType = 
  | 'count_query'        // 수량/개수 질문 (몇 개, 몇 명, 총계)
  | 'distribution_query' // 분포/그룹별 질문 (그룹별, 분포, 구성)
  | 'search_query'       // 검색/조회 질문 (찾아줘, 조회, 보여줘)
  | 'comparison_query'   // 비교/순위 질문 (비교, 순위, 차이)
  | 'specific_topic'     // 특정 주제 질문 (건강, 구매, 혈압 등 도메인)
  | 'temporal_query';    // 시간 기반 질문 (월별, 연도별, 기간)

// 상위 의도 분류 (처리 파이프라인 라우팅용)
export type IntentType = 'statistics' | 'inference' | 'general' | 'attachment_summary' | 'sas_viya' | 'list_documents' | 'list_datasets' | 'keyword_analysis' | 'feature_importance' | 'data_quality' | 'schema_browser';

export interface IntentResult {
  intent: IntentType;
  confidence: number;
  matchedFilename?: string;
  // KURE-v1 세부 분류 결과
  kureIntent?: KUREIntentType;
  kureConfidence?: number;
  sqlHint?: string;
}

// KURE-v1 의도별 SQL 힌트 및 가중치
export interface KUREIntentPattern {
  intent: KUREIntentType;
  keywords: string[];
  weight: number;
  sqlHint: string;
  uiMessage: string;
}

// KURE-v1 의도 패턴 정의
export const KURE_INTENT_PATTERNS: KUREIntentPattern[] = [
  {
    intent: 'count_query',
    keywords: ['몇', '개수', '수', '총', '전체', '합계', 'count', '몇 명', '몇 개', '얼마나', '인원'],
    weight: 3.5,
    sqlHint: 'SELECT COUNT(*) FROM ... GROUP BY ...',
    uiMessage: '데이터 개수를 집계하고 있습니다...'
  },
  {
    intent: 'distribution_query',
    keywords: ['분포', '그룹별', '구성', '비율', '퍼센트', '%', '분류', '유형별', '종류별', '범주별', '카테고리'],
    weight: 3.2,
    sqlHint: 'SELECT category, COUNT(*), ROUND(COUNT(*)*100.0/SUM(COUNT(*)) OVER(), 1) as 비율 FROM ... GROUP BY ...',
    uiMessage: '분포를 분석하고 있습니다...'
  },
  {
    intent: 'search_query',
    keywords: ['찾아', '검색', '조회', '보여', '알려', '어디', '누가', '무엇', '리스트', '목록'],
    weight: 2.8,
    sqlHint: 'SELECT * FROM ... WHERE ... LIMIT ...',
    uiMessage: '데이터를 검색하고 있습니다...'
  },
  {
    intent: 'comparison_query',
    keywords: ['비교', '차이', '순위', '높은', '낮은', '많은', '적은', '최대', '최소', 'vs', '대비', '보다'],
    weight: 3.0,
    sqlHint: 'SELECT ... ORDER BY ... DESC/ASC LIMIT ...',
    uiMessage: '비교 분석을 수행하고 있습니다...'
  },
  {
    intent: 'specific_topic',
    keywords: ['건강', '혈압', '당뇨', 'BMI', '흡연', '구매', '고객', '매출', '상품', '결제', '금액'],
    weight: 2.5,
    sqlHint: 'SELECT specific_columns FROM domain_table WHERE ...',
    uiMessage: '도메인 데이터를 분석하고 있습니다...'
  },
  {
    intent: 'temporal_query',
    keywords: ['월별', '연도별', '기간', '날짜', '시간', '언제', '최근', '올해', '작년', '분기', '일별', '주별'],
    weight: 2.7,
    sqlHint: 'SELECT DATE_TRUNC(...), ... FROM ... GROUP BY DATE_TRUNC(...)',
    uiMessage: '시간 기반 분석을 수행하고 있습니다...'
  }
];
