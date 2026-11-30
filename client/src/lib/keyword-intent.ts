import { 
  ATTACHMENT_KEYWORDS, 
  ATTACHMENT_SUMMARY_PAYLOAD,
  STATISTICS_KEYWORDS_WEIGHTED,
  INFERENCE_KEYWORDS_WEIGHTED,
  DATASET_ANALYSIS_HINTS,
  LIST_DOCUMENTS_KEYWORDS,
  LIST_DATASETS_KEYWORDS,
  type KeywordWeight
} from '@shared/intent-keywords';
import type { IntentType, IntentResult, KUREIntentType } from '@shared/intent-types';
import { KURE_INTENT_PATTERNS } from '@shared/intent-types';

export type { IntentType, IntentResult, KUREIntentType };

/**
 * 첨부 파일 관련 intent 감지
 * Guard: 첨부 파일이 실제로 있을 때만 감지 (특수 페이로드 포함)
 */
export function detectAttachmentIntent(text: string, attachedFilenames: string[] = []): IntentResult | null {
  // Guard: 첨부 파일이 없으면 항상 null 반환 (기존 파이프라인으로 폴백)
  if (attachedFilenames.length === 0) {
    return null;
  }
  
  // 1. 특수 페이로드 감지
  if (text === ATTACHMENT_SUMMARY_PAYLOAD) {
    return {
      intent: 'attachment_summary',
      confidence: 1.0,
    };
  }
  
  const normalizedText = text.toLowerCase().replace(/\s+/g, ' ');
  
  // 2. 첨부 파일 키워드 감지 (첨부 파일이 있을 때만)
  let attachmentScore = 0;
  ATTACHMENT_KEYWORDS.forEach(keyword => {
    if (normalizedText.includes(keyword)) {
      attachmentScore += 1;
    }
  });
  
  if (attachmentScore > 0) {
    return {
      intent: 'attachment_summary',
      confidence: Math.min(0.95, 0.7 + attachmentScore * 0.1),
    };
  }
  
  // 3. 파일명 직접 언급 감지
  for (const filename of attachedFilenames) {
    const normalizedFilename = filename.toLowerCase();
    if (normalizedText.includes(normalizedFilename)) {
      return {
        intent: 'attachment_summary',
        confidence: 0.9,
        matchedFilename: filename,
      };
    }
  }
  
  return null;
}

/**
 * 가중치 기반 키워드 스코어 계산
 */
function calculateWeightedScore(text: string, keywords: KeywordWeight[]): number {
  let score = 0;
  keywords.forEach(({ keyword, weight }) => {
    if (text.includes(keyword)) {
      score += weight;
    }
  });
  return score;
}

/**
 * KURE-v1 의도 분류 (가중치 기반 키워드 매칭)
 * 6가지 세부 SQL 쿼리 의도를 분류합니다.
 */
function classifyKUREIntent(text: string): { intent: KUREIntentType; confidence: number; sqlHint: string } | null {
  const normalizedText = text.toLowerCase().replace(/\s+/g, ' ');
  
  const scores: Array<{ intent: KUREIntentType; score: number; weight: number; sqlHint: string }> = [];
  
  for (const pattern of KURE_INTENT_PATTERNS) {
    let matchCount = 0;
    let totalWeight = 0;
    
    for (const keyword of pattern.keywords) {
      if (normalizedText.includes(keyword.toLowerCase())) {
        matchCount++;
        totalWeight += pattern.weight;
      }
    }
    
    if (matchCount > 0) {
      scores.push({
        intent: pattern.intent,
        score: totalWeight * matchCount,
        weight: pattern.weight,
        sqlHint: pattern.sqlHint
      });
    }
  }
  
  if (scores.length === 0) {
    return null;
  }
  
  // 가중치와 매칭 수를 고려한 정렬
  scores.sort((a, b) => b.score - a.score);
  const best = scores[0];
  
  // 신뢰도 계산 (0.5 ~ 0.95)
  const maxPossibleScore = 15; // 대략적인 최대 스코어
  const confidence = Math.min(0.95, 0.5 + (best.score / maxPossibleScore) * 0.45);
  
  return {
    intent: best.intent,
    confidence,
    sqlHint: best.sqlHint
  };
}

/**
 * 한국어 조사/어미 정규화
 */
function normalizeKorean(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/(을|를|이|가|은|는|에|의|로|으로|와|과|도|만|에서|까지|부터|보다)(\s|$)/g, ' ')
    .replace(/(해줘|해주세요|보여줘|보여주세요|알려줘|알려주세요|뭐야|뭐예요|뭔가요|있어|있나요|있어요|좀|주세요)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 목록 요청 intent 감지 (조사/어미 제거 및 핵심 키워드 기반)
 */
function detectListIntent(text: string): IntentResult | null {
  const normalizedText = normalizeKorean(text);
  
  const DOCUMENT_CORE_KEYWORDS = ['지식 문서', '문서 목록', '등록된 문서', '지식베이스', '등록된 지식', '문서 리스트', '어떤 문서', '등록된 자료', '지식 자료'];
  const DATASET_CORE_KEYWORDS = ['분석 데이터', '데이터셋', '등록된 데이터', '분석 자료', '데이터 목록', '어떤 데이터', '등록된 분석', '데이터 리스트'];
  
  for (const keyword of DOCUMENT_CORE_KEYWORDS) {
    if (normalizedText.includes(keyword)) {
      return {
        intent: 'list_documents',
        confidence: 0.95,
      };
    }
  }
  
  for (const keyword of DATASET_CORE_KEYWORDS) {
    if (normalizedText.includes(keyword)) {
      return {
        intent: 'list_datasets',
        confidence: 0.95,
      };
    }
  }
  
  return null;
}

export function classifyIntent(text: string, attachedFilenames: string[] = []): IntentResult {
  // 1. 목록 요청 intent 우선 검사
  const listIntent = detectListIntent(text);
  if (listIntent) {
    return listIntent;
  }
  
  // 2. 첨부 파일 intent 검사
  const attachmentIntent = detectAttachmentIntent(text, attachedFilenames);
  if (attachmentIntent) {
    return attachmentIntent;
  }
  
  // 3. 변수 중요도 분석 intent 검사
  const featureImportanceKeywords = [
    '변수 중요도', '중요한 변수', '중요 변수', '영향 요인', '핵심 변수',
    '영향을 미치는', '가장 중요한', '주요 요인', '결정 요인', '핵심 요인',
    '의사결정트리', 'feature importance', '특성 중요도', '변수 영향'
  ];
  const normalizedForFeature = text.toLowerCase();
  if (featureImportanceKeywords.some(kw => normalizedForFeature.includes(kw.toLowerCase()))) {
    return {
      intent: 'feature_importance',
      confidence: 0.9,
    };
  }
  
  // 4. 데이터 품질 분석 intent 검사
  const dataQualityKeywords = [
    '데이터 품질', '결측값', '결측치', 'missing value', '누락 데이터',
    '이상값', '이상치', 'outlier', '데이터 정제', '데이터 클리닝',
    '품질 점수', '품질 검사', '품질 분석', '데이터 상태', 'data quality',
    '결측 비율', '데이터 문제', '데이터 진단', 'EDA', '탐색적 분석'
  ];
  if (dataQualityKeywords.some(kw => normalizedForFeature.includes(kw.toLowerCase()))) {
    return {
      intent: 'data_quality',
      confidence: 0.9,
    };
  }
  
  // 5. 스키마 브라우저 intent 검사
  const schemaKeywords = [
    '스키마', '컬럼 정보', '컬럼 타입', '데이터 구조', '테이블 구조',
    '필드 정보', '변수 목록', '컬럼 목록', 'schema', '데이터 타입',
    '미리보기', '데이터 형식', '컬럼별 통계', '변수 타입'
  ];
  if (schemaKeywords.some(kw => normalizedForFeature.includes(kw.toLowerCase()))) {
    return {
      intent: 'schema_browser',
      confidence: 0.9,
    };
  }
  
  // 6. KURE-v1 세부 의도 분류 (SQL 쿼리 생성용)
  const kureResult = classifyKUREIntent(text);
  
  // 4. 가중치 기반 키워드 분류 (상위 의도)
  const normalizedText = text.toLowerCase().replace(/\s+/g, ' ');
  
  // 각 intent별 가중치 스코어 계산
  let statisticsScore = calculateWeightedScore(normalizedText, STATISTICS_KEYWORDS_WEIGHTED);
  let inferenceScore = calculateWeightedScore(normalizedText, INFERENCE_KEYWORDS_WEIGHTED);
  
  // 데이터셋 분석 힌트가 있으면 statistics 스코어 강화
  const datasetHintScore = calculateWeightedScore(normalizedText, DATASET_ANALYSIS_HINTS);
  if (datasetHintScore > 0) {
    statisticsScore += datasetHintScore;
  }
  
  // KURE 의도가 있으면 상위 의도 스코어 조정
  if (kureResult) {
    // count_query, distribution_query, search_query, comparison_query, temporal_query → statistics
    // specific_topic → 도메인에 따라 분기
    const sqlIntents: KUREIntentType[] = ['count_query', 'distribution_query', 'search_query', 'comparison_query', 'temporal_query'];
    if (sqlIntents.includes(kureResult.intent)) {
      statisticsScore += kureResult.confidence * 3;
    }
  }
  
  // 최소 임계값 설정 (너무 낮은 스코어는 general로)
  const MIN_THRESHOLD = 1.0;
  
  let result: IntentResult;
  
  if (statisticsScore > inferenceScore && statisticsScore >= MIN_THRESHOLD) {
    result = {
      intent: 'statistics',
      confidence: Math.min(0.95, 0.6 + (statisticsScore / 10)),
    };
  } else if (inferenceScore > statisticsScore && inferenceScore >= MIN_THRESHOLD) {
    result = {
      intent: 'inference',
      confidence: Math.min(0.95, 0.6 + (inferenceScore / 10)),
    };
  } else {
    result = {
      intent: 'general',
      confidence: 0.5,
    };
  }
  
  // KURE 세부 의도 정보 추가
  if (kureResult) {
    result.kureIntent = kureResult.intent;
    result.kureConfidence = kureResult.confidence;
    result.sqlHint = kureResult.sqlHint;
  }
  
  return result;
}

export function getSystemPromptForIntent(intent: IntentType): string {
  switch (intent) {
    case 'attachment_summary':
      return 'You are a document summarization assistant. Summarize and analyze attached documents accurately in Korean.';
    case 'statistics':
      return 'You are a helpful data analyst. Provide statistical analysis and data insights in Korean.';
    case 'inference':
      return 'You are an AI that helps with predictive analysis and inference. Explain patterns and make informed predictions in Korean.';
    case 'list_documents':
      return 'You are listing registered knowledge documents.';
    case 'list_datasets':
      return 'You are listing registered analysis datasets.';
    case 'sas_viya':
      return 'You are a SAS Viya integration assistant. Help with SAS analytics in Korean.';
    case 'feature_importance':
      return 'You are a feature importance analyst. Analyze variable importance using Decision Tree EDA in Korean.';
    case 'keyword_analysis':
      return 'You are a text analysis assistant. Extract keywords and analyze text patterns in Korean.';
    case 'general':
    default:
      return 'You are a helpful SR business assistant. Respond naturally and helpfully in Korean.';
  }
}
