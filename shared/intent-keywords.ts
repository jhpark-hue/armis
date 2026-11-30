// 공유 Intent 키워드 정의
// 클라이언트와 서버 모두에서 일관되게 사용

export const ATTACHMENT_KEYWORDS = [
  '첨부 파일',
  '첨부파일',
  '첨부한 파일',
  '첨부된 파일',
  '업로드한 파일',
  '업로드',
  '올린 파일',
  '올린 자료',
  '파일 내용',
  '파일 요약',
  '문서 내용',
  '업로드 자료',
  '파일 분석',
];

// 키워드별 가중치 시스템
export interface KeywordWeight {
  keyword: string;
  weight: number; // 1.0 = 일반, 2.0 = 강력, 0.5 = 약함
}

// 통계 분석 키워드 (가중치 포함)
export const STATISTICS_KEYWORDS_WEIGHTED: KeywordWeight[] = [
  // 강력한 통계 키워드 (데이터 집계 및 계산)
  { keyword: '평균', weight: 2.0 },
  { keyword: '합계', weight: 2.0 },
  { keyword: '집계', weight: 2.0 },
  { keyword: '통계', weight: 2.0 },
  { keyword: '중앙값', weight: 2.0 },
  { keyword: '분산', weight: 2.0 },
  { keyword: '표준편차', weight: 2.0 },
  { keyword: '상관관계', weight: 2.0 },
  { keyword: '회귀', weight: 2.0 },
  { keyword: '최대', weight: 1.5 },
  { keyword: '최소', weight: 1.5 },
  { keyword: '중위수', weight: 1.5 },
  { keyword: '사분위', weight: 1.5 },
  { keyword: '비율', weight: 1.5 },
  { keyword: '빈도', weight: 1.5 },
  { keyword: '분포', weight: 1.5 },
  { keyword: '몇', weight: 1.5 },
  { keyword: '얼마', weight: 1.5 },
  { keyword: '수치', weight: 1.3 },
  { keyword: '지표', weight: 1.3 },
  
  // 일반 키워드 (맥락에 따라 다를 수 있음)
  { keyword: '데이터', weight: 0.8 },
  { keyword: '차트', weight: 1.0 },
  { keyword: '그래프', weight: 1.0 },
  { keyword: '추이', weight: 1.0 },
  { keyword: '현황', weight: 0.8 },
  { keyword: '분석', weight: 0.5 }, // 매우 일반적인 단어, 가중치 낮춤
];

// 데이터셋 관련 강력한 힌트 (이것이 있으면 statistics 의도 강화)
export const DATASET_ANALYSIS_HINTS: KeywordWeight[] = [
  { keyword: '조건', weight: 2.0 },
  { keyword: '역', weight: 1.8 },
  { keyword: '날짜', weight: 1.5 },
  { keyword: '일자', weight: 1.5 },
  { keyword: '가장 많은', weight: 2.0 },
  { keyword: '가장 적은', weight: 2.0 },
  { keyword: '상위', weight: 1.8 },
  { keyword: '하위', weight: 1.8 },
  { keyword: '순위', weight: 1.8 },
  { keyword: '많은 순', weight: 2.0 },
  { keyword: '적은 순', weight: 2.0 },
  { keyword: '내림차순', weight: 1.5 },
  { keyword: '오름차순', weight: 1.5 },
];

// 추론 분석 키워드 (가중치 포함)
export const INFERENCE_KEYWORDS_WEIGHTED: KeywordWeight[] = [
  { keyword: '예측', weight: 2.0 },
  { keyword: '전망', weight: 2.0 },
  { keyword: '추론', weight: 2.0 },
  { keyword: '예상', weight: 1.8 },
  { keyword: '추정', weight: 1.8 },
  { keyword: '가능성', weight: 1.5 },
  { keyword: '경향', weight: 1.5 },
  { keyword: '트렌드', weight: 1.5 },
  { keyword: '패턴', weight: 1.5 },
  { keyword: '인사이트', weight: 1.8 },
  { keyword: '시사점', weight: 1.8 },
  { keyword: '의미', weight: 1.0 },
  { keyword: '판단', weight: 1.5 },
  { keyword: '결론', weight: 1.5 },
  { keyword: '해석', weight: 1.3 },
  { keyword: '왜', weight: 1.5 },
  { keyword: '이유', weight: 1.5 },
  { keyword: '설명', weight: 0.8 }, // 일반적인 단어
  { keyword: '원인', weight: 1.5 },
  { keyword: '결과', weight: 1.3 },
  { keyword: '영향', weight: 1.5 },
  { keyword: '평가', weight: 1.3 },
  { keyword: '의견', weight: 1.3 },
];

// 하위 호환성을 위한 배열 유지
export const STATISTICS_KEYWORDS = STATISTICS_KEYWORDS_WEIGHTED.map(k => k.keyword);
export const INFERENCE_KEYWORDS = INFERENCE_KEYWORDS_WEIGHTED.map(k => k.keyword);

// 지식 문서 목록 요청 키워드
export const LIST_DOCUMENTS_KEYWORDS = [
  '지식 문서 목록',
  '등록된 문서',
  '문서 목록',
  '지식베이스 목록',
  '등록된 지식',
  '지식 문서 보여',
  '문서 리스트',
  '어떤 문서',
  '등록된 자료',
  '지식 자료 목록',
];

// 분석 데이터셋 목록 요청 키워드
export const LIST_DATASETS_KEYWORDS = [
  '분석 데이터 목록',
  '데이터셋 목록',
  '등록된 데이터',
  '분석 자료 목록',
  '데이터 목록',
  '분석 데이터 보여',
  '어떤 데이터',
  '등록된 분석',
  '데이터셋 리스트',
  '분석 자료 보여',
];

// 특수 페이로드
export const ATTACHMENT_SUMMARY_PAYLOAD = '__ATTACHMENT_SUMMARY__';
