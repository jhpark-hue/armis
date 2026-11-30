/**
 * Python 통계 분석 API 클라이언트
 * FastAPI 서버와 HTTP 통신으로 통계 분석 수행
 */

const PYTHON_STATS_URL = process.env.PYTHON_STATS_URL || 'http://localhost:8000';
const DEFAULT_PYTHON_STATS_TIMEOUT = parseInt(process.env.PYTHON_STATS_TIMEOUT || '30000', 10);

/**
 * Adaptive timeout 계산: 데이터 크기와 분석 타입에 따라 동적 조정
 */
function calculateAdaptiveTimeout(dataSize: number, analysisType: string): number {
  let baseTimeout = DEFAULT_PYTHON_STATS_TIMEOUT;
  
  // 데이터 크기에 따른 timeout 조정
  if (dataSize < 1000) {
    baseTimeout = 15000; // 15초 (작은 데이터)
  } else if (dataSize < 10000) {
    baseTimeout = 30000; // 30초 (중간 데이터)
  } else if (dataSize < 100000) {
    baseTimeout = 60000; // 60초 (큰 데이터)
  } else {
    baseTimeout = 120000; // 120초 (매우 큰 데이터)
  }
  
  // 분석 타입에 따른 추가 시간 (case-insensitive)
  const complexAnalyses = ['clustering', 'timeseries', 'regression'];
  const normalizedType = analysisType.toLowerCase();
  if (complexAnalyses.some(type => normalizedType.includes(type))) {
    baseTimeout = Math.floor(baseTimeout * 1.5); // 복잡한 분석은 50% 추가
  }
  
  console.log(`[Adaptive Timeout] ${dataSize} rows, ${analysisType}: ${baseTimeout}ms`);
  return baseTimeout;
}

export interface PythonAnalysisRequest {
  type: string;
  data: any[];
  params: Record<string, any>;
}

export interface PythonAnalysisResult {
  success: boolean;
  result?: any;
  error?: string;
}

/**
 * Python 통계 API 서버 상태 확인
 */
export async function checkPythonStatsHealth(): Promise<{ available: boolean; version?: string; error?: string }> {
  try {
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), 5000);

    const response = await fetch(`${PYTHON_STATS_URL}/health`, {
      method: 'GET',
      signal: controller.signal,
    });

    clearTimeout(timeoutHandle);

    if (!response.ok) {
      return {
        available: false,
        error: `HTTP ${response.status}: ${response.statusText}`,
      };
    }

    const data = await response.json();
    return {
      available: data.status === 'healthy',
      version: data.version,
    };
  } catch (error: any) {
    if (error.name === 'AbortError') {
      return {
        available: false,
        error: 'Connection timeout (5s)',
      };
    }
    return {
      available: false,
      error: error.message || 'Unknown error',
    };
  }
}

/**
 * Dataset ID 기반 Python 통계 분석 실행 (성능 최적화)
 * 데이터 전체를 전송하지 않고 dataset_id만 전송하여 네트워크 오버헤드 최소화
 */
export async function runPythonStatisticalAnalysisByDatasetId(
  analysisType: string,
  datasetId: string,
  dataSize: number,
  params: Record<string, any> = {}
): Promise<PythonAnalysisResult> {
  let adaptiveTimeout = DEFAULT_PYTHON_STATS_TIMEOUT;
  
  try {
    console.log(`[PythonStatsAPI] Running ${analysisType} analysis on dataset ${datasetId} (${dataSize} rows)`);

    // Adaptive timeout 적용
    adaptiveTimeout = calculateAdaptiveTimeout(dataSize, analysisType);
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), adaptiveTimeout);

    const request = {
      type: analysisType,
      dataset_id: datasetId,
      params: params,
    };

    const response = await fetch(`${PYTHON_STATS_URL}/analyze_dataset`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(request),
      signal: controller.signal,
    });

    clearTimeout(timeoutHandle);

    if (!response.ok) {
      const errorText = await response.text();
      console.error('[PythonStatsAPI] HTTP error:', response.status, errorText);
      return {
        success: false,
        error: `HTTP ${response.status}: ${errorText}`,
      };
    }

    const result = await response.json();

    if (!result.success) {
      console.error('[PythonStatsAPI] Analysis error:', result.error);
      return {
        success: false,
        error: result.error,
      };
    }

    console.log('[PythonStatsAPI] Dataset analysis completed successfully');
    return {
      success: true,
      result: result.result,
    };

  } catch (error: any) {
    if (error.name === 'AbortError') {
      console.error('[PythonStatsAPI] Request timeout');
      return {
        success: false,
        error: `분석 시간 초과 (${adaptiveTimeout / 1000}초). 데이터 크기: ${dataSize}행`,
      };
    }

    console.error('[PythonStatsAPI] Request error:', error);
    return {
      success: false,
      error: `Python 통계 API 연결 실패: ${error.message}`,
    };
  }
}

/**
 * Python 통계 분석 실행 (API 방식) - 기존 방식 (하위 호환성 유지)
 */
export async function runPythonStatisticalAnalysis(
  analysisType: string,
  data: any[],
  params: Record<string, any> = {}
): Promise<PythonAnalysisResult> {
  // Adaptive timeout 계산 (catch 블록에서도 접근 가능하도록 외부에 선언)
  let adaptiveTimeout = DEFAULT_PYTHON_STATS_TIMEOUT;
  
  try {
    console.log(`[PythonStatsAPI] Running ${analysisType} analysis on ${data.length} rows`);

    // Adaptive timeout 적용 (한 번만 계산하여 재사용)
    adaptiveTimeout = calculateAdaptiveTimeout(data.length, analysisType);
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), adaptiveTimeout);

    const request: PythonAnalysisRequest = {
      type: analysisType,
      data: data,
      params: params,
    };

    const response = await fetch(`${PYTHON_STATS_URL}/analyze`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(request),
      signal: controller.signal,
    });

    clearTimeout(timeoutHandle);

    if (!response.ok) {
      const errorText = await response.text();
      console.error('[PythonStatsAPI] HTTP error:', response.status, errorText);
      return {
        success: false,
        error: `HTTP ${response.status}: ${errorText}`,
      };
    }

    const result = await response.json();

    if (!result.success) {
      console.error('[PythonStatsAPI] Analysis error:', result.error);
      return {
        success: false,
        error: result.error,
      };
    }

    console.log('[PythonStatsAPI] Analysis completed successfully');
    return {
      success: true,
      result: result.result,
    };

  } catch (error: any) {
    if (error.name === 'AbortError') {
      console.error('[PythonStatsAPI] Request timeout');
      // 이미 계산된 adaptiveTimeout 재사용 (scope에서 접근 가능)
      return {
        success: false,
        error: `분석 시간 초과 (${adaptiveTimeout / 1000}초). 데이터 크기: ${data.length}행`,
      };
    }

    console.error('[PythonStatsAPI] Request error:', error);
    return {
      success: false,
      error: `Python 통계 API 연결 실패: ${error.message}`,
    };
  }
}

/**
 * STL 시계열 분해 (추세 + 계절성 + 잔차)
 * POST /advanced/ts-decompose
 */
export async function runSTLDecompose(
  data: Record<string, any>[],
  dateCol: string,
  valueCol: string,
  period?: number
): Promise<PythonAnalysisResult> {
  try {
    const timeout = calculateAdaptiveTimeout(data.length, 'timeseries');
    const controller = new AbortController();
    const handle = setTimeout(() => controller.abort(), timeout);

    const response = await fetch(`${PYTHON_STATS_URL}/advanced/ts-decompose`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data, date_col: dateCol, value_col: valueCol, ...(period ? { period } : {}), robust: true }),
      signal: controller.signal,
    });
    clearTimeout(handle);

    if (!response.ok) {
      const err = await response.text();
      return { success: false, error: `STL 분해 HTTP ${response.status}: ${err}` };
    }
    const result = await response.json();
    return result.success !== false ? { success: true, result } : { success: false, error: result.detail || 'STL 분해 실패' };
  } catch (e: any) {
    return { success: false, error: `STL 분해 실패: ${e.message}` };
  }
}

/**
 * ARIMA/SARIMA 미래값 예측
 * POST /advanced/arima-forecast
 */
export async function runArimaForecast(
  data: Record<string, any>[],
  dateCol: string,
  valueCol: string,
  forecastPeriods: number = 12,
  seasonal: boolean = false
): Promise<PythonAnalysisResult> {
  try {
    const timeout = Math.max(60000, calculateAdaptiveTimeout(data.length, 'timeseries'));
    const controller = new AbortController();
    const handle = setTimeout(() => controller.abort(), timeout);

    const response = await fetch(`${PYTHON_STATS_URL}/advanced/arima-forecast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        data,
        params: { date_col: dateCol, value_col: valueCol, forecast_periods: forecastPeriods, seasonal },
      }),
      signal: controller.signal,
    });
    clearTimeout(handle);

    if (!response.ok) {
      const err = await response.text();
      return { success: false, error: `ARIMA 예측 HTTP ${response.status}: ${err}` };
    }
    const result = await response.json();
    return result.success !== false ? { success: true, result } : { success: false, error: result.detail || 'ARIMA 예측 실패' };
  } catch (e: any) {
    return { success: false, error: `ARIMA 예측 실패: ${e.message}` };
  }
}

/**
 * 기초 통계 분석
 */
export async function analyzeBasicStatistics(
  data: any[],
  columns: string[]
): Promise<PythonAnalysisResult> {
  return runPythonStatisticalAnalysis('basic_statistics', data, { columns });
}

/**
 * 상관관계 분석
 */
export async function analyzeCorrelation(
  data: any[],
  columns: string[]
): Promise<PythonAnalysisResult> {
  return runPythonStatisticalAnalysis('correlation', data, { columns });
}

/**
 * T-검정
 */
export async function analyzeTTest(
  data: any[],
  groupColumn: string,
  valueColumn: string
): Promise<PythonAnalysisResult> {
  return runPythonStatisticalAnalysis('ttest', data, {
    group_column: groupColumn,
    value_column: valueColumn,
  });
}

/**
 * ANOVA 분석
 */
export async function analyzeANOVA(
  data: any[],
  groupColumn: string,
  valueColumn: string
): Promise<PythonAnalysisResult> {
  return runPythonStatisticalAnalysis('anova', data, {
    group_column: groupColumn,
    value_column: valueColumn,
  });
}

/**
 * 카이제곱 검정
 */
export async function analyzeChiSquare(
  data: any[],
  column1: string,
  column2: string
): Promise<PythonAnalysisResult> {
  return runPythonStatisticalAnalysis('chi_square', data, {
    column1,
    column2,
  });
}

/**
 * 회귀 분석
 */
export async function analyzeRegression(
  data: any[],
  xColumn: string,
  yColumn: string
): Promise<PythonAnalysisResult> {
  return runPythonStatisticalAnalysis('regression', data, {
    x_column: xColumn,
    y_column: yColumn,
  });
}

/**
 * 클러스터링 분석
 */
export async function analyzeClustering(
  data: any[],
  featureColumns: string[],
  method: 'kmeans' | 'dbscan' = 'kmeans',
  nClusters: number = 3
): Promise<PythonAnalysisResult> {
  return runPythonStatisticalAnalysis('clustering', data, {
    feature_columns: featureColumns,
    method,
    n_clusters: nClusters,
  });
}

/**
 * 고객 패턴 카이제곱 분석 (/customer/chi_square 엔드포인트)
 * 연령대와 다양한 이용 패턴 간의 연관성 분석
 */
export async function analyzeCustomerChiSquare(
  datasetId: string,
  ageCol: string,
  targetCols: string[]
): Promise<PythonAnalysisResult> {
  let adaptiveTimeout = DEFAULT_PYTHON_STATS_TIMEOUT;
  
  try {
    console.log(`[PythonStatsAPI] Running customer chi_square analysis - age_col: ${ageCol}, target_cols: ${targetCols.join(', ')}`);

    adaptiveTimeout = calculateAdaptiveTimeout(10000, 'chi_square');
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), adaptiveTimeout);

    const request = {
      dataset_id: datasetId,
      age_col: ageCol,
      target_cols: targetCols,
    };

    const response = await fetch(`${PYTHON_STATS_URL}/customer/chi_square`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(request),
      signal: controller.signal,
    });

    clearTimeout(timeoutHandle);

    if (!response.ok) {
      const errorText = await response.text();
      console.error('[PythonStatsAPI] Customer chi_square HTTP error:', response.status, errorText);
      return {
        success: false,
        error: `HTTP ${response.status}: ${errorText}`,
      };
    }

    const result = await response.json();

    if (!result.success) {
      console.error('[PythonStatsAPI] Customer chi_square error:', result.error);
      return {
        success: false,
        error: result.error,
      };
    }

    console.log('[PythonStatsAPI] Customer chi_square analysis completed successfully');
    return {
      success: true,
      result: result,
    };

  } catch (error: any) {
    if (error.name === 'AbortError') {
      console.error('[PythonStatsAPI] Customer chi_square timeout');
      return {
        success: false,
        error: `분석 시간 초과 (${adaptiveTimeout / 1000}초)`,
      };
    }

    console.error('[PythonStatsAPI] Customer chi_square error:', error);
    return {
      success: false,
      error: `Python 통계 API 연결 실패: ${error.message}`,
    };
  }
}


// ========== Korean NLP API 함수 ==========

export interface NLPAnalysisResult {
  success: boolean;
  text_length?: number;
  sentence_count?: number;
  token_count?: number;
  word_count?: number;
  pos_distribution?: Record<string, number>;
  top_morphemes?: Array<{ morpheme: string; count: number }>;
  top_nouns?: Array<{ noun: string; count: number }>;
  top_verbs?: Array<{ verb: string; count: number }>;
  entities?: Array<{ text: string; label: string; start: number; end: number; description?: string }>;
  entity_count?: number;
  detailed_tokens?: Array<{
    text: string;
    pos: string;
    tag: string;
    dep: string;
    lemma: string;
    is_stop: boolean;
  }>;
  error?: string;
}

export interface NLPKeywordsResult {
  success: boolean;
  keyword_count?: number;
  keywords?: Array<{ keyword: string; count: number; score: number }>;
  error?: string;
}

export interface NLPEntitiesResult {
  success: boolean;
  entity_count?: number;
  entities?: Array<{ text: string; label: string; start: number; end: number; description: string }>;
  error?: string;
}

export interface NLPPosStatsResult {
  success: boolean;
  total_tokens?: number;
  unique_pos?: number;
  pos_distribution?: Array<{ pos: string; count: number; percentage: number; description: string }>;
  noun_ratio?: number;
  verb_ratio?: number;
  adj_ratio?: number;
  error?: string;
}

export interface NLPSentencesResult {
  success: boolean;
  sentence_count?: number;
  sentences?: Array<{
    index: number;
    text: string;
    length: number;
    token_count: number;
    word_count: number;
    has_verb: boolean;
    has_noun: boolean;
  }>;
  error?: string;
}

export interface NLPDependencyResult {
  success: boolean;
  token_count?: number;
  dependencies?: Array<{
    token: string;
    pos: string;
    dep: string;
    head: string;
    head_pos: string;
    children: string[];
  }>;
  error?: string;
}

export interface NLPStatusResult {
  available: boolean;
  model?: string;
  endpoints?: string[];
  features?: string[];
}

/**
 * Korean NLP 서비스 상태 확인
 */
export async function checkKoreanNLPStatus(): Promise<NLPStatusResult> {
  try {
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), 5000);

    const response = await fetch(`${PYTHON_STATS_URL}/nlp/status`, {
      method: 'GET',
      signal: controller.signal,
    });

    clearTimeout(timeoutHandle);

    if (!response.ok) {
      return { available: false };
    }

    return await response.json();
  } catch (error: any) {
    console.error('[KoreanNLP] Status check failed:', error.message);
    return { available: false };
  }
}

/**
 * 한국어 텍스트 종합 분석
 * - 형태소 분석, 품사 태깅, 개체명 인식, 키워드 추출
 */
export async function analyzeKoreanText(
  text: string,
  includeDetailed: boolean = false
): Promise<NLPAnalysisResult> {
  try {
    console.log(`[KoreanNLP] Analyzing text (${text.length} chars)`);

    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), 30000);

    const response = await fetch(`${PYTHON_STATS_URL}/nlp/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, include_detailed: includeDetailed }),
      signal: controller.signal,
    });

    clearTimeout(timeoutHandle);

    if (!response.ok) {
      const errorText = await response.text();
      return { success: false, error: `HTTP ${response.status}: ${errorText}` };
    }

    const result = await response.json();
    console.log('[KoreanNLP] Text analysis completed');
    return result;
  } catch (error: any) {
    if (error.name === 'AbortError') {
      return { success: false, error: '분석 시간 초과 (30초)' };
    }
    return { success: false, error: error.message };
  }
}

/**
 * 개체명 추출 (NER)
 */
export async function extractKoreanEntities(text: string): Promise<NLPEntitiesResult> {
  try {
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), 15000);

    const response = await fetch(`${PYTHON_STATS_URL}/nlp/entities`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: controller.signal,
    });

    clearTimeout(timeoutHandle);

    if (!response.ok) {
      return { success: false, error: `HTTP ${response.status}` };
    }

    return await response.json();
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

/**
 * 키워드 추출
 */
export async function extractKoreanKeywords(
  text: string,
  topN: number = 10
): Promise<NLPKeywordsResult> {
  try {
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), 15000);

    const response = await fetch(`${PYTHON_STATS_URL}/nlp/keywords`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, include_detailed: topN > 10 }),
      signal: controller.signal,
    });

    clearTimeout(timeoutHandle);

    if (!response.ok) {
      return { success: false, error: `HTTP ${response.status}` };
    }

    return await response.json();
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

/**
 * 품사 통계 분석
 */
export async function getKoreanPosStats(text: string): Promise<NLPPosStatsResult> {
  try {
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), 15000);

    const response = await fetch(`${PYTHON_STATS_URL}/nlp/pos-stats`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: controller.signal,
    });

    clearTimeout(timeoutHandle);

    if (!response.ok) {
      return { success: false, error: `HTTP ${response.status}` };
    }

    return await response.json();
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

/**
 * 문장별 분석
 */
export async function analyzeKoreanSentences(text: string): Promise<NLPSentencesResult> {
  try {
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), 15000);

    const response = await fetch(`${PYTHON_STATS_URL}/nlp/sentences`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: controller.signal,
    });

    clearTimeout(timeoutHandle);

    if (!response.ok) {
      return { success: false, error: `HTTP ${response.status}` };
    }

    return await response.json();
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

/**
 * 의존 구문 분석
 */
export async function getKoreanDependencyTree(text: string): Promise<NLPDependencyResult> {
  try {
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), 15000);

    const response = await fetch(`${PYTHON_STATS_URL}/nlp/dependency`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: controller.signal,
    });

    clearTimeout(timeoutHandle);

    if (!response.ok) {
      return { success: false, error: `HTTP ${response.status}` };
    }

    return await response.json();
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

/**
 * 대량 텍스트 배치 분석
 */
export async function batchAnalyzeKoreanTexts(
  texts: string[],
  batchSize: number = 100
): Promise<{ success: boolean; processed_count?: number; results?: any[]; error?: string }> {
  try {
    if (texts.length > 1000) {
      return { success: false, error: '배치 크기가 너무 큽니다 (최대 1,000개)' };
    }

    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), 120000); // 2분

    const response = await fetch(`${PYTHON_STATS_URL}/nlp/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texts, batch_size: batchSize }),
      signal: controller.signal,
    });

    clearTimeout(timeoutHandle);

    if (!response.ok) {
      return { success: false, error: `HTTP ${response.status}` };
    }

    return await response.json();
  } catch (error: any) {
    if (error.name === 'AbortError') {
      return { success: false, error: '배치 분석 시간 초과 (2분)' };
    }
    return { success: false, error: error.message };
  }
}

// ========== Decision Tree 기반 변수 중요도 분석 ==========

export interface FeatureImportanceResult {
  success: boolean;
  analysis_type?: string;
  task?: string;
  task_korean?: string;
  target_column?: string;
  n_features?: number;
  n_samples?: number;
  performance?: {
    metric_name: string;
    score: number;
    interpretation: string;
  };
  feature_importance?: Array<{
    feature: string;
    importance: number;
    importance_pct: number;
    rank: number;
  }>;
  decision_rules?: Array<{
    conditions: string[];
    prediction: string | number;
    n_samples: number;
    confidence: number;
  }>;
  key_insights?: string[];
  error?: string;
}

/**
 * Decision Tree 기반 변수 중요도 분석
 * EDA(탐색적 데이터 분석)용으로 데이터셋에서 타겟 변수에 가장 큰 영향을 미치는 변수를 파악
 */
export async function analyzeFeatureImportance(
  datasetId: string,
  targetCol: string,
  featureCols?: string[],
  maxDepth: number = 5
): Promise<FeatureImportanceResult> {
  try {
    console.log(`[PythonStatsAPI] Running feature importance analysis on dataset ${datasetId}, target: ${targetCol}`);

    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), 60000); // 1분

    const request = {
      dataset_id: datasetId,
      params: {
        target_col: targetCol,
        feature_cols: featureCols || null,
        max_depth: maxDepth,
      },
    };

    const response = await fetch(`${PYTHON_STATS_URL}/advanced/feature-importance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal: controller.signal,
    });

    clearTimeout(timeoutHandle);

    if (!response.ok) {
      return { success: false, error: `HTTP ${response.status}: ${response.statusText}` };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    if (error.name === 'AbortError') {
      return { success: false, error: '변수 중요도 분석 시간 초과 (1분)' };
    }
    return { success: false, error: error.message };
  }
}

// 데이터 품질 분석 결과 타입
export interface DataQualityResult {
  success: boolean;
  analysis_type?: string;
  dataset_shape?: {
    rows: number;
    columns: number;
    total_cells: number;
  };
  quality_score?: {
    overall_score: number;
    grade: string;
    grade_korean: string;
    component_scores: {
      missing_data_score: number;
      completeness_score: number;
      consistency_score: number;
    };
  };
  missing_values?: {
    total_missing: number;
    total_cells: number;
    missing_ratio_pct: number;
    columns_with_missing: number;
    column_details: Array<{
      column: string;
      missing_count: number;
      missing_pct: number;
      severity: string;
    }>;
    complete_rows: number;
    rows_with_missing: number;
    complete_rows_pct: number;
  };
  data_types?: {
    column_details: Array<{
      column: string;
      dtype: string;
      inferred_type: string;
      unique_count: number;
      unique_ratio_pct: number;
    }>;
    type_counts: Record<string, number>;
  };
  outliers?: {
    total_outliers: number;
    columns_with_outliers: number;
    numeric_columns_analyzed: number;
    column_details: Array<{
      column: string;
      outlier_count: number;
      outlier_pct: number;
      lower_bound: number;
      upper_bound: number;
      severity: string;
    }>;
  };
  summary_statistics?: {
    numeric_columns: number;
    column_stats: Array<{
      column: string;
      count: number;
      mean: number;
      std: number;
      min: number;
      median: number;
      max: number;
      skewness: number;
      kurtosis: number;
    }>;
  };
  cleaning_recommendations?: Array<{
    column: string;
    issue_type: string;
    issue_type_korean: string;
    strategy: string;
    strategy_korean: string;
    reason: string;
    priority: string;
  }>;
  error?: string;
}

/**
 * 데이터 품질 종합 분석
 * 결측값, 이상값, 데이터 타입 검사 및 정제 전략 추천
 */
export async function analyzeDataQuality(
  datasetId: string,
  maxRows: number = 50000
): Promise<DataQualityResult> {
  try {
    console.log(`[PythonStatsAPI] Running data quality analysis on dataset ${datasetId}`);

    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), 90000); // 1.5분

    const request = {
      dataset_id: datasetId,
      params: {
        max_rows: maxRows,
      },
    };

    const response = await fetch(`${PYTHON_STATS_URL}/advanced/data-quality`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal: controller.signal,
    });

    clearTimeout(timeoutHandle);

    if (!response.ok) {
      return { success: false, error: `HTTP ${response.status}: ${response.statusText}` };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    if (error.name === 'AbortError') {
      return { success: false, error: '데이터 품질 분석 시간 초과 (90초)' };
    }
    return { success: false, error: error.message };
  }
}

/**
 * 스키마 브라우저 결과 타입
 */
export interface SchemaBrowserResult {
  success: boolean;
  type?: string;
  dataset_shape?: {
    rows: number;
    columns: number;
    memory_usage_mb: number;
  };
  columns_info?: Array<{
    name: string;
    dtype_raw: string;
    semantic_type: string;
    semantic_type_korean: string;
    non_null_count: number;
    null_count: number;
    null_pct: number;
    unique_count: number;
    unique_pct: number;
    sample_values: string[];
    statistics: Record<string, any>;
  }>;
  data_preview?: {
    columns: string[];
    rows: string[][];
    total_rows: number;
  };
  quick_stats?: {
    numeric_columns: number;
    categorical_columns: number;
    total_missing_values: number;
    missing_pct: number;
    complete_rows: number;
    complete_rows_pct: number;
    duplicate_rows: number;
  };
  error?: string;
}

/**
 * 스키마 브라우저 - 컬럼별 상세 정보 및 통계
 * Enterprise급 데이터셋 미리보기 기능
 */
export async function analyzeSchema(
  datasetId: string,
  sampleSize: number = 5
): Promise<SchemaBrowserResult> {
  try {
    console.log(`[PythonStatsAPI] Running schema browser on dataset ${datasetId}`);

    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), 60000); // 1분

    const request = {
      dataset_id: datasetId,
      params: {
        sample_size: sampleSize,
      },
    };

    const response = await fetch(`${PYTHON_STATS_URL}/advanced/schema-browser`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal: controller.signal,
    });

    clearTimeout(timeoutHandle);

    if (!response.ok) {
      return { success: false, error: `HTTP ${response.status}: ${response.statusText}` };
    }

    const result = await response.json();
    return result;
  } catch (error: any) {
    if (error.name === 'AbortError') {
      return { success: false, error: '스키마 분석 시간 초과 (60초)' };
    }
    return { success: false, error: error.message };
  }
}

// ========================================
// PostgreSQL 외부 테이블 연결 API
// ========================================

export interface PostgresConnectionConfig {
  connection_id: string;
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
  name?: string;
}

export interface PostgresConnectionResult {
  success: boolean;
  connection?: {
    id: string;
    name: string;
    host: string;
    port: number;
    database: string;
    status: string;
  };
  error?: string;
}

export interface PostgresTableResult {
  success: boolean;
  tables?: Array<{
    name: string;
    size: string;
    column_count: number;
  }>;
  table_count?: number;
  error?: string;
}

export interface PostgresQueryResult {
  success: boolean;
  columns?: string[];
  data?: Record<string, any>[];
  row_count?: number;
  error?: string;
}

/**
 * PostgreSQL 연결 기능 상태 확인
 */
export async function checkPostgresConnectorStatus(): Promise<{
  success: boolean;
  available: boolean;
  error?: string;
}> {
  try {
    const response = await fetch(`${PYTHON_STATS_URL}/external/postgres/status`);
    
    if (!response.ok) {
      return { success: false, available: false, error: `HTTP ${response.status}` };
    }
    
    return await response.json();
  } catch (error: any) {
    return { success: false, available: false, error: error.message };
  }
}

/**
 * PostgreSQL 외부 연결 등록
 */
export async function addPostgresConnection(
  config: PostgresConnectionConfig
): Promise<PostgresConnectionResult> {
  try {
    console.log(`[PythonStatsAPI] Adding PostgreSQL connection: ${config.connection_id}`);

    const response = await fetch(`${PYTHON_STATS_URL}/external/postgres/connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    });

    if (!response.ok) {
      return { success: false, error: `HTTP ${response.status}` };
    }

    return await response.json();
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

/**
 * 등록된 PostgreSQL 연결 목록 조회
 */
export async function listPostgresConnections(): Promise<{
  success: boolean;
  connections?: any[];
  count?: number;
  error?: string;
}> {
  try {
    const response = await fetch(`${PYTHON_STATS_URL}/external/postgres/connections`);
    
    if (!response.ok) {
      return { success: false, error: `HTTP ${response.status}` };
    }
    
    return await response.json();
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

/**
 * PostgreSQL 테이블 목록 조회
 */
export async function listPostgresTables(
  connectionId: string,
  schema: string = 'public'
): Promise<PostgresTableResult> {
  try {
    const response = await fetch(
      `${PYTHON_STATS_URL}/external/postgres/${connectionId}/tables?schema=${schema}`
    );
    
    if (!response.ok) {
      return { success: false, error: `HTTP ${response.status}` };
    }
    
    return await response.json();
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

/**
 * PostgreSQL 테이블 데이터 쿼리
 */
export async function queryPostgresTable(
  connectionId: string,
  tableName: string,
  options: {
    schema?: string;
    columns?: string[];
    limit?: number;
    whereClause?: string;
  } = {}
): Promise<PostgresQueryResult> {
  try {
    const response = await fetch(`${PYTHON_STATS_URL}/external/postgres/query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        connection_id: connectionId,
        table_name: tableName,
        schema_name: options.schema || 'public',
        columns: options.columns,
        limit: options.limit || 100,
        where_clause: options.whereClause,
      }),
    });
    
    if (!response.ok) {
      return { success: false, error: `HTTP ${response.status}` };
    }
    
    return await response.json();
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

/**
 * PostgreSQL 테이블을 분석 데이터셋으로 임포트
 */
export async function importPostgresTable(
  connectionId: string,
  tableName: string,
  options: { schema?: string; sampleSize?: number } = {}
): Promise<{
  success: boolean;
  name?: string;
  data?: any[];
  row_count?: number;
  error?: string;
}> {
  try {
    const response = await fetch(`${PYTHON_STATS_URL}/external/postgres/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        connection_id: connectionId,
        table_name: tableName,
        schema_name: options.schema || 'public',
        sample_size: options.sampleSize || 10000,
      }),
    });
    
    if (!response.ok) {
      return { success: false, error: `HTTP ${response.status}` };
    }
    
    return await response.json();
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}
