/**
 * 분석 기법별 슬롯 스키마 정의 (v2.1)
 * Slot-Filling 기반 대화형 컬럼 선택 시스템
 */

export type ColumnDataType = 'numeric' | 'categorical' | 'datetime' | 'any';

export interface SlotDefinition {
  key: string;
  label: string;
  labelKo: string;
  dataType: ColumnDataType;
  description: string;
  descriptionKo: string;
  multiple?: boolean;
}

export interface AnalysisSlotSchema {
  analysisType: string;
  analysisTypeKo: string;
  description: string;
  descriptionKo: string;
  required: SlotDefinition[];
  optional: SlotDefinition[];
  pythonParams: Record<string, string>;
  minDataPoints?: number;
  requiresDateRange?: boolean;
}

export const ANALYSIS_SLOTS: Record<string, AnalysisSlotSchema> = {
  ttest: {
    analysisType: 'ttest',
    analysisTypeKo: 't-검정',
    description: 'Independent samples t-test comparing means between two groups',
    descriptionKo: '두 그룹 간 평균 비교를 위한 독립표본 t-검정',
    required: [
      {
        key: 'group_column',
        label: 'Group Column',
        labelKo: '그룹 컬럼',
        dataType: 'categorical',
        description: 'Column defining the two groups to compare',
        descriptionKo: '비교할 두 그룹을 정의하는 컬럼 (예: 성별, 지역)',
      },
      {
        key: 'value_column',
        label: 'Value Column',
        labelKo: '값 컬럼',
        dataType: 'numeric',
        description: 'Numeric column to compare between groups',
        descriptionKo: '그룹 간 비교할 수치 컬럼 (예: 점수, 금액)',
      },
    ],
    optional: [
      {
        key: 'paired',
        label: 'Paired Test',
        labelKo: '대응표본 여부',
        dataType: 'any',
        description: 'Whether to perform paired t-test',
        descriptionKo: '대응표본 t-검정 수행 여부',
      },
    ],
    pythonParams: {
      group_column: 'group_column',
      value_column: 'value_column',
    },
    minDataPoints: 10,
  },

  anova: {
    analysisType: 'anova',
    analysisTypeKo: '분산분석 (ANOVA)',
    description: 'One-way ANOVA comparing means across multiple groups',
    descriptionKo: '3개 이상 그룹 간 평균 비교를 위한 일원분산분석',
    required: [
      {
        key: 'group_column',
        label: 'Group Column',
        labelKo: '그룹 컬럼',
        dataType: 'categorical',
        description: 'Column defining the groups to compare',
        descriptionKo: '비교할 그룹을 정의하는 컬럼 (예: 연령대, 부서)',
      },
      {
        key: 'value_column',
        label: 'Dependent Variable',
        labelKo: '종속변수 컬럼',
        dataType: 'numeric',
        description: 'Numeric column to compare across groups',
        descriptionKo: '그룹 간 비교할 수치 컬럼 (예: 매출, 점수)',
      },
    ],
    optional: [
      {
        key: 'post_hoc',
        label: 'Post-hoc Test',
        labelKo: '사후검정',
        dataType: 'any',
        description: 'Include Tukey post-hoc test',
        descriptionKo: 'Tukey 사후검정 포함 여부',
      },
    ],
    pythonParams: {
      group_column: 'group_column',
      value_column: 'value_column',
    },
    minDataPoints: 20,
  },

  chi_square: {
    analysisType: 'chi_square',
    analysisTypeKo: '카이제곱 검정',
    description: 'Chi-square test of independence between two categorical variables',
    descriptionKo: '두 범주형 변수 간 독립성 검정',
    required: [
      {
        key: 'column1',
        label: 'First Categorical Column',
        labelKo: '첫 번째 범주형 컬럼',
        dataType: 'categorical',
        description: 'First categorical variable for cross-tabulation',
        descriptionKo: '교차표의 첫 번째 범주형 변수 (예: 연령대)',
      },
      {
        key: 'column2',
        label: 'Second Categorical Column',
        labelKo: '두 번째 범주형 컬럼',
        dataType: 'categorical',
        description: 'Second categorical variable for cross-tabulation',
        descriptionKo: '교차표의 두 번째 범주형 변수 (예: 질환 유무)',
      },
    ],
    optional: [],
    pythonParams: {
      column1: 'column1',
      column2: 'column2',
    },
    minDataPoints: 20,
  },

  regression: {
    analysisType: 'regression',
    analysisTypeKo: '회귀분석',
    description: 'Simple linear regression analysis',
    descriptionKo: '단순 선형 회귀분석',
    required: [
      {
        key: 'x_column',
        label: 'Independent Variable (X)',
        labelKo: '독립변수 (X)',
        dataType: 'numeric',
        description: 'Predictor/independent variable',
        descriptionKo: '예측 변수 (원인 변수)',
      },
      {
        key: 'y_column',
        label: 'Dependent Variable (Y)',
        labelKo: '종속변수 (Y)',
        dataType: 'numeric',
        description: 'Response/dependent variable',
        descriptionKo: '결과 변수 (영향을 받는 변수)',
      },
    ],
    optional: [],
    pythonParams: {
      x_column: 'x_column',
      y_column: 'y_column',
    },
    minDataPoints: 10,
  },

  correlation: {
    analysisType: 'correlation',
    analysisTypeKo: '상관분석',
    description: 'Correlation analysis between numeric variables',
    descriptionKo: '수치형 변수 간 상관관계 분석',
    required: [
      {
        key: 'columns',
        label: 'Numeric Columns',
        labelKo: '수치형 컬럼들',
        dataType: 'numeric',
        description: 'Numeric columns to analyze correlation',
        descriptionKo: '상관관계를 분석할 수치형 컬럼들 (2개 이상)',
        multiple: true,
      },
    ],
    optional: [],
    pythonParams: {
      columns: 'columns',
    },
    minDataPoints: 10,
  },

  clustering: {
    analysisType: 'clustering',
    analysisTypeKo: '클러스터링',
    description: 'K-means or DBSCAN clustering analysis',
    descriptionKo: 'K-means 또는 DBSCAN 클러스터링 분석',
    required: [
      {
        key: 'feature_columns',
        label: 'Feature Columns',
        labelKo: '특성 컬럼들',
        dataType: 'numeric',
        description: 'Numeric columns to use as clustering features',
        descriptionKo: '클러스터링에 사용할 수치형 컬럼들',
        multiple: true,
      },
    ],
    optional: [
      {
        key: 'n_clusters',
        label: 'Number of Clusters',
        labelKo: '클러스터 수',
        dataType: 'any',
        description: 'Number of clusters for K-means (default: 3)',
        descriptionKo: 'K-means 클러스터 수 (기본값: 3)',
      },
      {
        key: 'method',
        label: 'Clustering Method',
        labelKo: '클러스터링 방법',
        dataType: 'any',
        description: 'kmeans or dbscan (default: kmeans)',
        descriptionKo: 'kmeans 또는 dbscan (기본값: kmeans)',
      },
    ],
    pythonParams: {
      feature_columns: 'feature_columns',
      n_clusters: 'n_clusters',
      method: 'method',
    },
    minDataPoints: 30,
  },

  basic_statistics: {
    analysisType: 'basic_statistics',
    analysisTypeKo: '기초통계',
    description: 'Basic descriptive statistics (mean, std, min, max, etc.)',
    descriptionKo: '기술통계 분석 (평균, 표준편차, 최소값, 최대값 등)',
    required: [
      {
        key: 'columns',
        label: 'Columns to Analyze',
        labelKo: '분석 컬럼들',
        dataType: 'numeric',
        description: 'Numeric columns for descriptive statistics',
        descriptionKo: '기술통계를 계산할 수치형 컬럼들',
        multiple: true,
      },
    ],
    optional: [],
    pythonParams: {
      columns: 'columns',
    },
    minDataPoints: 5,
  },

  gap_filling: {
    analysisType: 'gap_filling',
    analysisTypeKo: '시계열 갭 채우기',
    description: 'Fill missing values in time series data using interpolation',
    descriptionKo: '시계열 데이터의 누락된 값을 보간법으로 채우기',
    required: [
      {
        key: 'date_column',
        label: 'Date Column',
        labelKo: '날짜 컬럼',
        dataType: 'datetime',
        description: 'Column containing date/time values',
        descriptionKo: '날짜/시간 값이 포함된 컬럼',
      },
      {
        key: 'value_column',
        label: 'Value Column',
        labelKo: '값 컬럼',
        dataType: 'numeric',
        description: 'Numeric column with values to interpolate',
        descriptionKo: '보간할 수치 값이 포함된 컬럼',
      },
    ],
    optional: [
      {
        key: 'method',
        label: 'Interpolation Method',
        labelKo: '보간 방법',
        dataType: 'any',
        description: 'linear, ffill, bfill, or nearest (default: linear)',
        descriptionKo: '선형, 전방, 후방, 또는 최근접 보간 (기본값: 선형)',
      },
      {
        key: 'freq',
        label: 'Frequency',
        labelKo: '시간 간격',
        dataType: 'any',
        description: 'Time frequency: D (daily), H (hourly), W (weekly)',
        descriptionKo: '시간 간격: D (일별), H (시간별), W (주별)',
      },
    ],
    pythonParams: {
      date_column: 'date_column',
      value_column: 'value_column',
      method: 'method',
      freq: 'freq',
    },
    minDataPoints: 3,
  },

  temporal_aggregation: {
    analysisType: 'temporal_aggregation',
    analysisTypeKo: '시간별 집계 분석',
    description: 'Aggregate data by time period (monthly, weekly, daily, hourly)',
    descriptionKo: '시간 단위별 집계 분석 (월별, 요일별, 시간대별 평균/합계 등)',
    required: [
      {
        key: 'date_column',
        label: 'Date Column',
        labelKo: '날짜 컬럼',
        dataType: 'datetime',
        description: 'Column containing date/time values',
        descriptionKo: '날짜/시간 값이 포함된 컬럼',
      },
      {
        key: 'value_column',
        label: 'Value Column',
        labelKo: '값 컬럼',
        dataType: 'numeric',
        description: 'Numeric column to aggregate',
        descriptionKo: '집계할 수치 컬럼 (예: 매출, 방문자수)',
      },
      {
        key: 'aggregation_type',
        label: 'Aggregation Period',
        labelKo: '집계 단위',
        dataType: 'any',
        description: 'Time period: monthly, weekly, daily, hourly, weekday',
        descriptionKo: '집계 단위: 월별, 주별, 일별, 시간대별, 요일별',
      },
    ],
    optional: [
      {
        key: 'date_range',
        label: 'Date Range',
        labelKo: '분석 기간',
        dataType: 'any',
        description: 'Start and end date for analysis (format: YYYY-MM-DD ~ YYYY-MM-DD)',
        descriptionKo: '분석 시작일과 종료일 (형식: YYYY-MM-DD ~ YYYY-MM-DD)',
      },
      {
        key: 'aggregation_function',
        label: 'Aggregation Function',
        labelKo: '집계 함수',
        dataType: 'any',
        description: 'mean, sum, count, min, max (default: mean)',
        descriptionKo: '평균, 합계, 개수, 최소값, 최대값 (기본값: 평균)',
      },
    ],
    pythonParams: {
      date_column: 'date_column',
      value_column: 'value_column',
      aggregation_type: 'aggregation_type',
      date_range: 'date_range',
      aggregation_function: 'aggregation_function',
    },
    minDataPoints: 10,
    requiresDateRange: true,
  },
};

export interface SlotRequest {
  analysisType: string;
  analysisTypeKo: string;
  missingSlots: SlotDefinition[];
  candidateColumns: Record<string, ColumnCandidate[]>;
  prompt: string;
  datasetId?: string;
  originalQuery: string;
}

export interface ColumnCandidate {
  name: string;
  dataType: ColumnDataType;
  sampleValues?: string[];
  nullCount?: number;
  uniqueCount?: number;
  recommended?: boolean;
  recommendReason?: string;
}

export interface SlotSelection {
  slotKey: string;
  selectedColumns: string[];
}

export interface CompletedSlots {
  analysisType: string;
  datasetId: string;
  selections: Record<string, string | string[]>;
}

export function getSlotSchema(analysisType: string): AnalysisSlotSchema | undefined {
  const normalizedType = analysisType.toLowerCase().replace(/[-_\s]/g, '');
  
  const typeMapping: Record<string, string> = {
    'ttest': 'ttest',
    't검정': 'ttest',
    'anova': 'anova',
    '분산분석': 'anova',
    'chi_square': 'chi_square',
    'chisquare': 'chi_square',
    '카이제곱': 'chi_square',
    'regression': 'regression',
    '회귀분석': 'regression',
    '선형회귀': 'regression',
    'correlation': 'correlation',
    '상관분석': 'correlation',
    'clustering': 'clustering',
    '클러스터링': 'clustering',
    '군집분석': 'clustering',
    'basic_statistics': 'basic_statistics',
    'basicstatistics': 'basic_statistics',
    '기초통계': 'basic_statistics',
    '기술통계': 'basic_statistics',
    'gap_filling': 'gap_filling',
    'gapfilling': 'gap_filling',
    '갭채우기': 'gap_filling',
    '보간': 'gap_filling',
    '결측값채우기': 'gap_filling',
    'temporal_aggregation': 'temporal_aggregation',
    'temporalaggregation': 'temporal_aggregation',
    '시간별집계': 'temporal_aggregation',
    '월별분석': 'temporal_aggregation',
    '요일별분석': 'temporal_aggregation',
    '시간대별분석': 'temporal_aggregation',
  };

  const mappedType = typeMapping[normalizedType] || normalizedType;
  return ANALYSIS_SLOTS[mappedType];
}

export function validateSlots(
  analysisType: string,
  providedParams: Record<string, any>
): { valid: boolean; missingSlots: SlotDefinition[] } {
  const schema = getSlotSchema(analysisType);
  
  if (!schema) {
    return { valid: true, missingSlots: [] };
  }

  const missingSlots: SlotDefinition[] = [];

  for (const slot of schema.required) {
    const paramValue = providedParams[slot.key];
    
    if (paramValue === undefined || paramValue === null) {
      missingSlots.push(slot);
    } else if (slot.multiple && Array.isArray(paramValue) && paramValue.length === 0) {
      missingSlots.push(slot);
    } else if (typeof paramValue === 'string' && paramValue.trim() === '') {
      missingSlots.push(slot);
    }
  }

  return {
    valid: missingSlots.length === 0,
    missingSlots,
  };
}

export function generateSlotPrompt(
  analysisType: string,
  missingSlots: SlotDefinition[],
  datasetName?: string
): string {
  const schema = getSlotSchema(analysisType);
  if (!schema) {
    return '분석에 필요한 컬럼을 선택해 주세요.';
  }

  const datasetInfo = datasetName ? `"${datasetName}" 데이터셋에서 ` : '';
  const analysisName = schema.analysisTypeKo;

  if (missingSlots.length === 1) {
    const slot = missingSlots[0];
    return `${datasetInfo}${analysisName}을 수행하려면 **${slot.labelKo}**을(를) 선택해 주세요.\n\n${slot.descriptionKo}`;
  }

  const slotList = missingSlots
    .map((slot, idx) => `${idx + 1}. **${slot.labelKo}**: ${slot.descriptionKo}`)
    .join('\n');

  return `${datasetInfo}${analysisName}을 수행하려면 다음 컬럼들을 선택해 주세요:\n\n${slotList}`;
}

export type AnalysisType = keyof typeof ANALYSIS_SLOTS;

export function getSlotByLabel(analysisType: string, labelKo: string): SlotDefinition | undefined {
  const schema = getSlotSchema(analysisType);
  if (!schema) return undefined;
  
  const allSlots = [...schema.required, ...schema.optional];
  return allSlots.find(slot => slot.labelKo === labelKo);
}

export function parseSlotParams(
  query: string,
  analysisType: string
): Record<string, string | string[]> | null {
  const schema = getSlotSchema(analysisType);
  if (!schema) return null;
  
  const slotPattern = /\(([^:]+):\s*([^)]+)\)/g;
  const matches = [...query.matchAll(slotPattern)];
  
  if (matches.length === 0) return null;
  
  const params: Record<string, string | string[]> = {};
  
  for (const match of matches) {
    const labelKo = match[1].trim();
    const columnName = match[2].trim();
    
    const slot = getSlotByLabel(analysisType, labelKo);
    if (slot) {
      const pythonParamKey = schema.pythonParams[slot.key] || slot.key;
      
      if (slot.multiple) {
        const existingValue = params[pythonParamKey];
        if (Array.isArray(existingValue)) {
          existingValue.push(columnName);
        } else if (typeof existingValue === 'string') {
          params[pythonParamKey] = [existingValue, columnName];
        } else {
          params[pythonParamKey] = [columnName];
        }
      } else {
        params[pythonParamKey] = columnName;
      }
    }
  }
  
  return Object.keys(params).length > 0 ? params : null;
}

export function extractOriginalQuery(query: string): string {
  return query.replace(/\s*\([^:]+:\s*[^)]+\)/g, '').trim();
}
