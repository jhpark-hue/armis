import { ATTACHMENT_KEYWORDS, ATTACHMENT_SUMMARY_PAYLOAD } from '@shared/intent-keywords';

// 한국어 질의 의도 분류 (로컬 키워드 기반 - 폐쇄망 환경)
export interface QueryIntent {
  type: 'statistics' | 'inference' | 'general' | 'attachment_summary' | 'sas_viya' | 'eda_report';
  keywords: string[];
  confidence: number;
  requiresData: boolean;
  matchedFilename?: string;
  statisticsType?: 'basic' | 'advanced'; // 기초 통계 vs 고급 통계
  suggestedPythonAnalysis?: string; // 제안된 Python 분석 타입
  targetDatasetName?: string; // EDA 보고서 대상 데이터셋명
}

// SAS Viya 분석 키워드
const SAS_ANALYSIS_KEYWORDS = [
  '분석', '회귀', '로지스틱', '선형', '상관', '예측', '모델',
  'regression', 'logistic', 'linear', 'correlation', 'analysis'
];

// 기초 통계 키워드 (DuckDB SQL로 처리 가능)
const BASIC_STATISTICAL_KEYWORDS = [
  '평균', '합계', '최대', '최소', '개수', '건수',
  '빈도', '백분율', '중앙값', '중위수'
];

// 고급 통계 키워드 (Python scipy/statsmodels 필요)
const ADVANCED_STATISTICAL_KEYWORDS = [
  '분산', '표준편차', '상관관계', '회귀', '분포', '사분위',
  '검정', '유의미', 'p-value', 'p값', '신뢰구간',
  'anova', '카이제곱', 'chi-square', 't-test', 't검정',
  '군집', '클러스터링', 'clustering', 'kmeans', 'dbscan',
  '시계열', '추세', 'trend', '이동평균', '차분',
  'did', '이중차분', 'rfm', '고객세분화'
];

// 통계 분석 키워드 (전체)
const STATISTICAL_KEYWORDS = [
  ...BASIC_STATISTICAL_KEYWORDS,
  ...ADVANCED_STATISTICAL_KEYWORDS,
  '통계', '집계', '요약', '분석', '그룹', '비교', '변화율'
];

// 추론 키워드
const INFERENCE_KEYWORDS = [
  '예측', '추천', '제안', '왜', '이유', '설명', '해석', '원인',
  '결과', '영향', '판단', '평가', '의견', '전망', '가능성',
  '트렌드', '패턴', '인사이트', '시사점'
];

// 지식베이스/RAG 관련 키워드 (통계가 아닌 문서 검색/요약 의도)
const KNOWLEDGE_BASE_KEYWORDS = [
  '지식베이스', '지식 베이스', '문서', '자료', '정보',
  '수요예측', '수요 예측', '예측 방법', '방법론', '프로세스',
  '정의', '개념', '설명해', '알려줘', '무엇', '어떻게',
  '가이드', '매뉴얼', '절차', '단계', '요약', '내용'
];

// EDA 보고서 관련 키워드
const EDA_REPORT_KEYWORDS = [
  'eda 보고서', 'eda보고서', 'eda 리포트', 'eda리포트',
  'eda 분석', 'eda분석', '탐색적 분석', '탐색적 데이터 분석',
  '데이터 탐색', '데이터탐색', '자동 분석', '자동분석',
  '데이터 품질', '데이터품질', '데이터 현황', '데이터현황',
  '컬럼 분석', '컬럼분석', '변수 분석', '변수분석'
];

// 일상 대화 키워드 (지식검색 불필요)
const CASUAL_CONVERSATION_KEYWORDS = [
  // 인사/감사
  '안녕', '하이', '헬로', 'hello', 'hi', '반가', '고마워', '감사',
  '수고', '잘 있어', '좋은 하루', '굿모닝', '굿나잇',
  
  // 감정/상태 표현
  '심심', '지루', '피곤', '졸려', '배고파', '힘들어', '귀찮',
  '짜증', '화나', '슬퍼', '기뻐', '행복', '좋아', '싫어',
  '무서워', '걱정', '불안', '외로', '그리워',
  
  // 일상 질문
  '날씨', '몇 시', '오늘', '내일', '어제', '주말', '휴일',
  '뭐 해', '뭐해', '잘 지내', '어떻게 지내', '밥 먹었',
  
  // 간단한 반응
  '오케이', 'ok', 'ㅋㅋ', 'ㅎㅎ', 'ㅠㅠ', '네', '응', '아니',
  '그래', '알겠', '이해', '몰라', '글쎄', '아하', '오호',
  '대박', '헐', '와', '우와', '짱', '최고', '멋져', '예쁘',
  
  // 시스템 사용 관련
  '어떻게 사용', '뭘 할 수', '도와줘', '도움', '처음',
  '초보', '기능', '설명해', '알려줘', '가르쳐',
  
  // 잡담
  '재미', '놀자', '심심풀이', '이야기', '대화',
];

// 일상 대화 정규식 패턴 (짧은 메시지)
const CASUAL_PATTERNS = [
  /^안녕(하세요|하셨어요|하십니까)?[!?\.]*$/,
  /^(네|응|아니|아니요|예|아뇨)[!?\.]*$/,
  /^(고마워|감사합니다|감사해요|고맙습니다)[!?\.]*$/,
  /^(좋아|싫어|몰라|그래|알겠어)[!?\.]*$/,
  /^ㅋ+$/, /^ㅎ+$/, /^ㅠ+$/,
  /^(ok|okay|yes|no|hi|hello|bye|thanks)[!?\.]*$/i,
];

/**
 * 일상 대화 여부 감지
 * 지식검색이 필요 없는 간단한 대화인지 판단
 */
export function isCasualConversation(query: string): boolean {
  const queryLower = query.toLowerCase().trim();
  
  // 1. 매우 짧은 메시지 (10자 이하)는 일상 대화 가능성 높음
  if (queryLower.length <= 10) {
    // 단, 숫자나 특수 명령어가 포함되면 제외
    if (/\d{2,}/.test(queryLower)) return false;
    if (/호선|역|통계|분석|검색|조회/.test(queryLower)) return false;
    
    // 짧은 패턴 매칭
    for (const pattern of CASUAL_PATTERNS) {
      if (pattern.test(queryLower)) return true;
    }
  }
  
  // 2. 일상 대화 키워드 우선 매칭
  const casualScore = CASUAL_CONVERSATION_KEYWORDS.filter(kw => 
    queryLower.includes(kw.toLowerCase())
  ).length;
  
  // 3. 분석/통계 키워드가 있으면 일상 대화 아님
  const NLP_TEXT_ANALYSIS_KEYWORDS = [
    '연관어', '공기어', '텍스트 분석', '텍스트분석', '자연어', '키워드 분석', '키워드분석',
    '빈도 분석', '빈도분석', '감성 분석', '감성분석', '토픽 분석', '토픽분석', '트렌드 분석',
    '단어', 'nlp', 'tfidf', 'tf-idf', '형태소', '엔티티', '개체명',
    '분석해줘', '분석해', '분석하다', '분석을', '분석이',
    '데이터의', '데이터에서', '컬럼', '칼럼', '열에서',
  ];
  const hasAnalysisKeyword = [
    ...BASIC_STATISTICAL_KEYWORDS,
    ...ADVANCED_STATISTICAL_KEYWORDS,
    ...INFERENCE_KEYWORDS,
    ...KNOWLEDGE_BASE_KEYWORDS,
    ...NLP_TEXT_ANALYSIS_KEYWORDS,
  ].some(kw => queryLower.includes(kw.toLowerCase()));
  
  if (hasAnalysisKeyword) return false;
  
  // 4. 일상 대화 점수가 높으면 true
  if (casualScore >= 2) return true;
  
  // 5. 특정 패턴 매칭
  for (const pattern of CASUAL_PATTERNS) {
    if (pattern.test(queryLower)) return true;
  }
  
  return false;
}

/**
 * 첨부 파일 관련 intent 감지
 * Guard: 첨부 파일이 실제로 있을 때만 감지 (특수 페이로드 포함)
 */
export function detectAttachmentIntent(query: string, attachedFilenames: string[] = []): QueryIntent | null {
  // Guard: 첨부 파일이 없으면 항상 null 반환 (기존 파이프라인으로 폴백)
  if (attachedFilenames.length === 0) {
    return null;
  }
  
  // 1. 특수 페이로드 감지
  if (query === ATTACHMENT_SUMMARY_PAYLOAD) {
    return {
      type: 'attachment_summary',
      keywords: [ATTACHMENT_SUMMARY_PAYLOAD],
      confidence: 1.0,
      requiresData: false,
    };
  }
  
  const queryLower = query.toLowerCase();
  
  // 2. 첨부 파일 키워드 감지 (첨부 파일이 있을 때만)
  const attachmentScore = ATTACHMENT_KEYWORDS.filter(kw => queryLower.includes(kw.toLowerCase())).length;
  
  if (attachmentScore > 0) {
    return {
      type: 'attachment_summary',
      keywords: ATTACHMENT_KEYWORDS.filter(kw => queryLower.includes(kw.toLowerCase())),
      confidence: Math.min(0.95, 0.7 + attachmentScore * 0.1),
      requiresData: false,
    };
  }
  
  // 3. 파일명 직접 언급 감지
  for (const filename of attachedFilenames) {
    const normalizedFilename = filename.toLowerCase();
    if (queryLower.includes(normalizedFilename)) {
      return {
        type: 'attachment_summary',
        keywords: [filename],
        confidence: 0.9,
        requiresData: false,
        matchedFilename: filename,
      };
    }
  }
  
  return null;
}

/**
 * Python 분석 타입 제안
 */
function suggestPythonAnalysisType(query: string): string | undefined {
  const queryLower = query.toLowerCase();
  
  // 명시적인 분석 타입 매칭
  if (/상관관계|상관계수|correlation|피어슨|스피어만/.test(queryLower)) {
    return 'correlation';
  }
  // 🕐 시계열을 회귀 앞에 검사: "예측"은 시계열 문맥에서 먼저 처리
  // "시계열", "추세", "계절", "미래", "예측" 조합 → timeseries
  if (/시계열|추세|계절성?|이동평균|stl|arima|sarima/.test(queryLower)) {
    return 'timeseries';
  }
  if (/미래\s*(값?|예측|전망)|향후|forecast|예측.*기간|기간.*예측/.test(queryLower)) {
    return 'timeseries';
  }
  // 회귀: "회귀" 혹은 "regression" 혹은 "선형 모델" 키워드가 있을 때만
  if (/회귀분석?|regression|선형.*모델/.test(queryLower)) {
    return 'regression';
  }
  // "예측"만 단독으로 나오면 회귀 (시계열 키워드 없을 때)
  if (/예측/.test(queryLower)) {
    return 'regression';
  }
  if (/anova|분산분석|그룹.*평균.*차이/.test(queryLower)) {
    return 'anova';
  }
  if (/t검정|ttest|t-test|평균.*비교/.test(queryLower)) {
    return 'ttest';
  }
  if (/카이제곱|chi.*square|범주.*독립/.test(queryLower)) {
    return 'chi_square';
  }
  if (/군집|클러스터|clustering|kmeans|dbscan/.test(queryLower)) {
    return 'clustering';
  }
  if (/trend|이동평균/.test(queryLower)) {
    return 'timeseries';
  }
  if (/차분|differencing/.test(queryLower)) {
    return 'differencing';
  }
  if (/did|이중차분|difference.*in.*differences/.test(queryLower)) {
    return 'difference_in_differences';
  }
  if (/rfm|고객세분화|고객.*분석/.test(queryLower)) {
    return 'rfm';
  }
  
  // DuckDB로 처리 가능한 통계 (Python 불필요)
  // 표준편차, 분산, 중앙값, 백분위수 → DuckDB SQL로 직접 처리
  // 이 경우 undefined 반환 (Python 분석 건너뛰기)
  
  return undefined;
}

/**
 * EDA 보고서 관련 intent 감지
 * 데이터셋명 추출 포함
 */
export function detectEdaReportIntent(query: string): QueryIntent | null {
  const queryLower = query.toLowerCase();
  
  // EDA 키워드 점수 계산
  const edaScore = EDA_REPORT_KEYWORDS.filter(kw => queryLower.includes(kw.toLowerCase())).length;
  
  // EDA 키워드가 있고, 보고서/분석/작성 관련 키워드가 함께 있는 경우
  const hasReportRequest = /보고서|리포트|분석|작성|생성|만들어|해줘|해 줘|보여줘|보여 줘/.test(query);
  
  if (edaScore > 0 && hasReportRequest) {
    // 데이터셋명 추출 시도 (예: "고객구매패턴 샘플 데이터 eda 보고서 작성해줘")
    // 패턴: [데이터셋명] + EDA 키워드 또는 EDA 키워드 + [데이터셋명]
    let targetDatasetName: string | undefined;
    
    // EDA 키워드 앞에 오는 텍스트를 데이터셋명으로 추출
    for (const kw of EDA_REPORT_KEYWORDS) {
      const kwLower = kw.toLowerCase();
      const idx = queryLower.indexOf(kwLower);
      if (idx > 0) {
        // EDA 키워드 앞의 텍스트 추출
        const beforeKeyword = query.substring(0, idx).trim();
        if (beforeKeyword.length > 2) {
          // 불필요한 접두사 제거
          targetDatasetName = beforeKeyword
            .replace(/^(의|에서|에|을|를|이|가|은|는)\s*/g, '')
            .replace(/\s*(의|에서|에|을|를|이|가|은|는)$/g, '')
            .trim();
          break;
        }
      }
    }
    
    console.log(`[Intent] EDA report detected: score=${edaScore}, target="${targetDatasetName || 'auto'}"`);
    
    return {
      type: 'eda_report',
      keywords: EDA_REPORT_KEYWORDS.filter(kw => queryLower.includes(kw.toLowerCase())),
      confidence: Math.min(0.95, 0.7 + edaScore * 0.1),
      requiresData: true,
      targetDatasetName,
    };
  }
  
  return null;
}

/**
 * 한국어 질의 의도를 분석하여 통계 분석인지 추론인지 판단
 * 하이브리드 방식: 키워드 + 임베딩 기반 분류
 */
export async function analyzeQueryIntent(query: string, attachedFilenames: string[] = []): Promise<QueryIntent> {
  // 1. 첨부 파일 intent 우선 검사
  const attachmentIntent = detectAttachmentIntent(query, attachedFilenames);
  if (attachmentIntent) {
    return attachmentIntent;
  }
  
  // 1.5. EDA 보고서 intent 검사
  const edaIntent = detectEdaReportIntent(query);
  if (edaIntent) {
    return edaIntent;
  }
  
  // 2. 키워드 기반 점수 계산
  const queryLower = query.toLowerCase();
  const basicStatScore = BASIC_STATISTICAL_KEYWORDS.filter(kw => queryLower.includes(kw)).length;
  const advancedStatScore = ADVANCED_STATISTICAL_KEYWORDS.filter(kw => queryLower.includes(kw)).length;
  const statScore = basicStatScore + advancedStatScore;
  const inferScore = INFERENCE_KEYWORDS.filter(kw => queryLower.includes(kw)).length;
  
  // 지식베이스/RAG 키워드 점수 계산
  const knowledgeBaseScore = KNOWLEDGE_BASE_KEYWORDS.filter(kw => queryLower.includes(kw)).length;
  
  // SAS Viya 점수 계산: "SAS" 단어 + 분석 관련 키워드
  const hasSasWord = /\bsas\b/i.test(query);
  const sasAnalysisCount = SAS_ANALYSIS_KEYWORDS.filter(kw => queryLower.includes(kw.toLowerCase())).length;
  const sasScore = hasSasWord ? (sasAnalysisCount > 0 ? 3 : 1) : 0; // SAS + 분석키워드 = 높은 점수
  
  // 데이터 요청 키워드 감지
  const requiresData = /데이터|파일|csv|엑셀|테이블/.test(queryLower);
  
  // 2.3. 지식베이스/RAG 우선 처리 (문서 검색/요약 의도)
  // 지식베이스 키워드가 통계 키워드보다 강하면 inference로 분류
  if (knowledgeBaseScore >= 2 || (knowledgeBaseScore > 0 && statScore === 0)) {
    console.log(`[Intent] Knowledge base/RAG detected: kbScore=${knowledgeBaseScore}, statScore=${statScore}, returning inference intent`);
    return {
      type: 'inference',
      keywords: KNOWLEDGE_BASE_KEYWORDS.filter(kw => queryLower.includes(kw)),
      confidence: 0.9,
      requiresData: false,
    };
  }
  
  // 2.5. SAS Viya 우선 처리 (SAS 키워드가 명확할 때)
  if (sasScore >= 3) {
    console.log(`[Intent] SAS Viya detected: score=${sasScore}, returning sas_viya intent`);
    return {
      type: 'sas_viya',
      keywords: ['sas', ...SAS_ANALYSIS_KEYWORDS.filter(kw => queryLower.includes(kw.toLowerCase()))],
      confidence: 0.95,
      requiresData: true,
    };
  }
  
  // 3. 임베딩 기반 하이브리드 분류 (키워드 점수가 애매할 때)
  let finalIntent: 'statistics' | 'inference' | 'general' | 'sas_viya';
  let finalConfidence: number;
  let classificationMethod: 'keyword' | 'embedding' | 'hybrid' = 'keyword';
  
  // 키워드 점수가 충분히 명확하면 키워드 우선
  if (statScore >= 3 || inferScore >= 3) {
    // 키워드가 강한 경우
    finalIntent = statScore > inferScore ? 'statistics' : 'inference';
    finalConfidence = Math.min((Math.max(statScore, inferScore)) / 3, 0.95);
    classificationMethod = 'keyword';
  } else if (statScore > 0 || inferScore > 0 || sasScore > 0) {
    // 키워드가 있지만 약한 경우 → 하이브리드
    try {
      const { classifyIntentHybrid } = await import('./intent-classifier');
      const hybridResult = await classifyIntentHybrid(query, {
        statistics: statScore,
        inference: inferScore,
        sas_viya: sasScore,
      });
      
      finalIntent = hybridResult.intent as 'statistics' | 'inference' | 'general' | 'sas_viya';
      finalConfidence = hybridResult.confidence;
      classificationMethod = hybridResult.method;
      
      console.log(`[Intent] Hybrid classification: ${finalIntent} (${(finalConfidence * 100).toFixed(1)}%) via ${classificationMethod}`);
    } catch (error) {
      console.warn('[Intent] Hybrid classification failed, falling back to keyword:', error);
      finalIntent = statScore > inferScore ? 'statistics' : (inferScore > 0 ? 'inference' : 'general');
      finalConfidence = Math.min((Math.max(statScore, inferScore)) / 3, 0.8);
    }
  } else {
    // 키워드가 전혀 없는 경우 → 임베딩 사용 시도
    try {
      const { classifyIntentByEmbedding } = await import('./intent-classifier');
      const embeddingResult = await classifyIntentByEmbedding(query);
      
      if (embeddingResult) {
        finalIntent = embeddingResult.intent as 'statistics' | 'inference' | 'general';
        finalConfidence = embeddingResult.confidence;
        classificationMethod = 'embedding';
        
        console.log(`[Intent] Embedding-only classification: ${finalIntent} (${(finalConfidence * 100).toFixed(1)}%)`);
      } else {
        // 임베딩 모델 불가 시 general로 fallback (조용히)
        finalIntent = 'general';
        finalConfidence = 0.5;
        classificationMethod = 'keyword';
      }
    } catch (error) {
      console.warn('[Intent] Embedding classification failed, falling back to general:', error);
      finalIntent = 'general';
      finalConfidence = 0.5;
    }
  }
  
  // 4. Intent별 추가 정보 생성
  if (finalIntent === 'statistics') {
    // 통계 분석 타입 결정 (기초 vs 고급)
    const statisticsType = advancedStatScore > 0 ? 'advanced' : 'basic';
    const suggestedAnalysis = statisticsType === 'advanced' 
      ? suggestPythonAnalysisType(query) 
      : undefined;
    
    return {
      type: 'statistics',
      keywords: STATISTICAL_KEYWORDS.filter(kw => queryLower.includes(kw)),
      confidence: finalConfidence,
      requiresData,
      statisticsType,
      suggestedPythonAnalysis: suggestedAnalysis,
    };
  }
  
  if (finalIntent === 'inference') {
    return {
      type: 'inference',
      keywords: INFERENCE_KEYWORDS.filter(kw => queryLower.includes(kw)),
      confidence: finalConfidence,
      requiresData,
    };
  }
  
  if (finalIntent === 'sas_viya') {
    return {
      type: 'sas_viya',
      keywords: ['sas', ...SAS_ANALYSIS_KEYWORDS.filter(kw => queryLower.includes(kw.toLowerCase()))],
      confidence: finalConfidence,
      requiresData: true,
    };
  }

  // keyword_analysis: 임베딩 분류기에서 반환하는 텍스트/NLP 분석 의도 → statistics로 처리
  if ((finalIntent as string) === 'keyword_analysis') {
    return {
      type: 'statistics',
      keywords: STATISTICAL_KEYWORDS.filter(kw => queryLower.includes(kw)),
      confidence: finalConfidence,
      requiresData,
      statisticsType: 'basic',
    };
  }
  
  // 일반 질의
  return {
    type: 'general',
    keywords: [],
    confidence: finalConfidence,
    requiresData,
  };
}

/**
 * 질의 유형에 따라 적절한 모델 자동 선택
 * 
 * 모델 선택 전략:
 * - Admin에서 활성화된 모델을 executionOrder 순으로 우선 사용
 * - 카테고리별 적합 모델 선택 (통계 분석, 추론, 일반 등)
 * 
 * 모델 경로는 seed.ts 및 ollama-client.ts의 OLLAMA_MODEL_MAPPING과 일치해야 함
 */
export async function selectModelForIntent(intent: QueryIntent): Promise<string> {
  const { getStatisticsModel, getReasoningModel, getGeneralModel, getTextGenerationModel } = await import('./model-selector');
  
  switch (intent.type) {
    case 'statistics':
      // 통계 분석용 모델 - Admin에서 활성화된 통계/수학 모델 우선
      return await getStatisticsModel();
      
    case 'inference':
      // RAG/추론용 모델 - Admin에서 활성화된 추론 모델 우선
      return await getReasoningModel();
      
    case 'sas_viya':
      // SAS 분석 결과 해석용 모델 - Admin에서 활성화된 텍스트 생성 모델
      return await getTextGenerationModel();
      
    default:
      // 일반 대화용 모델 - Admin에서 활성화된 일반 모델 우선
      return await getGeneralModel();
  }
}

/**
 * 한국어 질의를 형태소 수준으로 분석 (간단한 토큰화)
 */
export function tokenizeKorean(text: string): string[] {
  // 간단한 공백 기반 토큰화
  // 실제 운영 시 KoNLPy 등의 Python 라이브러리 사용 권장
  return text
    .replace(/[^\w\sㄱ-ㅎㅏ-ㅣ가-힣]/g, ' ')
    .split(/\s+/)
    .filter(token => token.length > 0);
}

/**
 * 질의에서 데이터 관련 엔티티 추출
 */
export function extractDataEntities(query: string): {
  datasets: string[];
  metrics: string[];
  timeframes: string[];
} {
  const datasets: string[] = [];
  const metrics: string[] = [];
  const timeframes: string[] = [];
  
  // 데이터셋 패턴
  const datasetPatterns = [
    /고객\s*데이터/g,
    /민원\s*데이터/g,
    /건강검진/g,
    /열차\s*운행/g,
  ];
  
  // 메트릭 패턴
  const metricPatterns = [
    /평균|중앙값|합계|최대|최소/g,
    /빈도|개수|건수/g,
  ];
  
  // 시간대 패턴
  const timeframePatterns = [
    /오늘|어제|최근|이번\s*(주|월|년)/g,
    /\d+일|주|개월|년/g,
  ];
  
  datasetPatterns.forEach(pattern => {
    const matches = query.match(pattern);
    if (matches) datasets.push(...matches);
  });
  
  metricPatterns.forEach(pattern => {
    const matches = query.match(pattern);
    if (matches) metrics.push(...matches);
  });
  
  timeframePatterns.forEach(pattern => {
    const matches = query.match(pattern);
    if (matches) timeframes.push(...matches);
  });
  
  return { datasets, metrics, timeframes };
}

/**
 * DuckDB SQL 쿼리 생성 (간단한 통계 분석용)
 */
export async function generateStatisticalQuery(
  query: string,
  intent: QueryIntent
): Promise<string | null> {
  if (intent.type !== 'statistics') {
    return null;
  }
  
  const entities = extractDataEntities(query);
  
  // 간단한 SQL 생성 (실제로는 더 정교한 로직 필요)
  if (entities.metrics.some(m => /평균/.test(m))) {
    return `SELECT AVG(value) as average FROM dataset`;
  }
  
  if (entities.metrics.some(m => /합계/.test(m))) {
    return `SELECT SUM(value) as total FROM dataset`;
  }
  
  if (entities.metrics.some(m => /빈도|개수/.test(m))) {
    return `SELECT COUNT(*) as count FROM dataset`;
  }
  
  // 기본 통계 요약
  return `SELECT 
    COUNT(*) as count,
    AVG(value) as average,
    MIN(value) as minimum,
    MAX(value) as maximum
  FROM dataset`;
}
