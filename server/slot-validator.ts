/**
 * 슬롯 검증 서비스 (v2.1)
 * 통계 분석 요청에서 필수 컬럼이 누락된 경우 감지
 */

import {
  ANALYSIS_SLOTS,
  getSlotSchema,
  validateSlots,
  generateSlotPrompt,
  type SlotDefinition,
  type SlotRequest,
  type ColumnCandidate,
  type ColumnDataType,
} from '@shared/analysis-slots';

export interface DatasetMetadata {
  id: string;
  name: string;
  columns: string[];
  columnTypes: Record<string, ColumnDataType>;
  sampleData?: Record<string, any[]>;
}

export interface SlotValidationResult {
  valid: boolean;
  analysisType: string;
  missingSlots: SlotDefinition[];
  slotRequest?: SlotRequest;
}

function inferColumnDataType(values: any[]): ColumnDataType {
  if (!values || values.length === 0) return 'any';

  const nonNullValues = values.filter(v => v !== null && v !== undefined && v !== '');
  if (nonNullValues.length === 0) return 'any';

  const numericCount = nonNullValues.filter(v => {
    const num = Number(v);
    return !isNaN(num) && isFinite(num);
  }).length;

  const dateCount = nonNullValues.filter(v => {
    if (typeof v !== 'string') return false;
    const datePatterns = [
      /^\d{4}-\d{2}-\d{2}$/,
      /^\d{4}\/\d{2}\/\d{2}$/,
      /^\d{2}-\d{2}-\d{4}$/,
      /^\d{4}-\d{2}-\d{2}T/,
    ];
    return datePatterns.some(p => p.test(v));
  }).length;

  const threshold = nonNullValues.length * 0.8;

  if (dateCount > threshold) return 'datetime';
  if (numericCount > threshold) return 'numeric';
  return 'categorical';
}

export function buildColumnCandidates(
  metadata: DatasetMetadata,
  slot: SlotDefinition
): ColumnCandidate[] {
  const candidates: ColumnCandidate[] = [];

  for (const colName of metadata.columns) {
    const colType = metadata.columnTypes[colName] || 'any';
    const sampleValues = metadata.sampleData?.[colName]?.slice(0, 5) || [];

    const isTypeMatch =
      slot.dataType === 'any' ||
      colType === slot.dataType ||
      (slot.dataType === 'numeric' && colType === 'any');

    const candidate: ColumnCandidate = {
      name: colName,
      dataType: colType,
      sampleValues: sampleValues.map(v => String(v)),
      recommended: isTypeMatch,
      recommendReason: isTypeMatch
        ? `${slot.labelKo}에 적합한 ${colType === 'numeric' ? '수치형' : colType === 'categorical' ? '범주형' : '날짜형'} 컬럼`
        : undefined,
    };

    candidates.push(candidate);
  }

  return candidates.sort((a, b) => {
    if (a.recommended && !b.recommended) return -1;
    if (!a.recommended && b.recommended) return 1;
    return 0;
  });
}

export function validateAnalysisSlots(
  analysisType: string,
  providedParams: Record<string, any>,
  metadata?: DatasetMetadata,
  originalQuery?: string
): SlotValidationResult {
  const schema = getSlotSchema(analysisType);

  if (!schema) {
    return {
      valid: true,
      analysisType,
      missingSlots: [],
    };
  }

  const { valid, missingSlots } = validateSlots(analysisType, providedParams);

  if (valid) {
    return {
      valid: true,
      analysisType,
      missingSlots: [],
    };
  }

  const candidateColumns: Record<string, ColumnCandidate[]> = {};

  if (metadata) {
    for (const slot of missingSlots) {
      candidateColumns[slot.key] = buildColumnCandidates(metadata, slot);
    }
  }

  const prompt = generateSlotPrompt(
    analysisType,
    missingSlots,
    metadata?.name
  );

  const slotRequest: SlotRequest = {
    analysisType: schema.analysisType,
    analysisTypeKo: schema.analysisTypeKo,
    missingSlots,
    candidateColumns,
    prompt,
    datasetId: metadata?.id,
    originalQuery: originalQuery || '',
  };

  return {
    valid: false,
    analysisType,
    missingSlots,
    slotRequest,
  };
}

export async function getDatasetMetadata(
  datasetId: string,
  storage: any
): Promise<DatasetMetadata | null> {
  try {
    const dataset = await storage.getAnalysisDataset(datasetId);
    if (!dataset) return null;

    const columns = dataset.columns || [];
    const data = dataset.data || [];

    const columnTypes: Record<string, ColumnDataType> = {};
    const sampleData: Record<string, any[]> = {};

    for (const col of columns) {
      const values = data.slice(0, 100).map((row: any) => {
        if (Array.isArray(row)) {
          const colIndex = columns.indexOf(col);
          return colIndex >= 0 ? row[colIndex] : null;
        }
        return row[col];
      });

      columnTypes[col] = inferColumnDataType(values);
      sampleData[col] = values.slice(0, 5);
    }

    return {
      id: datasetId,
      name: dataset.name || datasetId,
      columns,
      columnTypes,
      sampleData,
    };
  } catch (error) {
    console.error(`[SlotValidator] Failed to get dataset metadata: ${error}`);
    return null;
  }
}

export function detectAnalysisTypeFromQuery(query: string): string | null {
  const patterns: [RegExp, string][] = [
    [/t[\-\s]?검정|t[\-\s]?test|두\s*그룹.*비교/i, 'ttest'],
    [/분산분석|anova|여러\s*그룹.*비교|그룹\s*간\s*차이/i, 'anova'],
    [/카이제곱|chi[\-\s]?square|교차분석|범주.*관계/i, 'chi_square'],
    [/회귀|regression|예측.*영향|변수.*관계/i, 'regression'],
    [/상관|correlation|관련성|연관/i, 'correlation'],
    [/클러스터|clustering|군집|그룹화|유사/i, 'clustering'],
    [/기초통계|기술통계|평균.*표준편차|요약통계/i, 'basic_statistics'],
    [/월별\s*(평균|합계|통계|분석|추이)|요일별\s*(평균|합계|통계|분석)|시간대별\s*(평균|합계|통계|분석)|시간별\s*집계/i, 'temporal_aggregation'],
  ];

  for (const [pattern, analysisType] of patterns) {
    if (pattern.test(query)) {
      return analysisType;
    }
  }

  return null;
}

export interface TemporalAnalysisInfo {
  requiresDateRange: boolean;
  aggregationType: 'monthly' | 'weekly' | 'daily' | 'hourly' | 'weekday' | null;
  dateRange?: { start: string; end: string };
  dateColumn?: string;
}

export function detectTemporalAggregation(query: string): TemporalAnalysisInfo {
  const temporalPatterns: [RegExp, 'monthly' | 'weekly' | 'daily' | 'hourly' | 'weekday'][] = [
    [/월별|월간|월단위|매월/i, 'monthly'],
    [/주별|주간|주단위|매주/i, 'weekly'],
    [/일별|일간|일단위|매일/i, 'daily'],
    [/시간별|시간대별|시간단위/i, 'hourly'],
    [/요일별|요일/i, 'weekday'],
  ];

  for (const [pattern, aggregationType] of temporalPatterns) {
    if (pattern.test(query)) {
      return {
        requiresDateRange: true,
        aggregationType,
      };
    }
  }

  return {
    requiresDateRange: false,
    aggregationType: null,
  };
}

export interface DateRangeInfo {
  minDate: string;
  maxDate: string;
  dateColumn: string;
  totalDays: number;
  hasDateColumn: boolean;
}

export async function extractDateRangeFromDataset(
  datasetId: string,
  storage: any
): Promise<DateRangeInfo | null> {
  try {
    const dataset = await storage.getAnalysisDataset(datasetId);
    if (!dataset) return null;

    const columns = dataset.columns || [];
    const data = dataset.data || [];

    if (data.length === 0) return null;

    let dateColumn: string | null = null;
    let dates: Date[] = [];

    const datePatterns = [
      /^\d{4}-\d{2}-\d{2}$/,
      /^\d{4}\/\d{2}\/\d{2}$/,
      /^\d{2}-\d{2}-\d{4}$/,
      /^\d{4}-\d{2}-\d{2}T/,
      /^\d{4}\.\d{2}\.\d{2}$/,
    ];

    for (const col of columns) {
      const sampleValues = data.slice(0, 100).map((row: any) => {
        if (Array.isArray(row)) {
          const colIndex = columns.indexOf(col);
          return colIndex >= 0 ? row[colIndex] : null;
        }
        return row[col];
      }).filter((v: any) => v !== null && v !== undefined && v !== '');

      const dateCount = sampleValues.filter((v: any) => {
        if (typeof v !== 'string') return false;
        return datePatterns.some(p => p.test(v));
      }).length;

      if (dateCount >= sampleValues.length * 0.8 && sampleValues.length > 0) {
        dateColumn = col;

        dates = data.map((row: any) => {
          let value: any;
          if (Array.isArray(row)) {
            const colIndex = columns.indexOf(col);
            value = colIndex >= 0 ? row[colIndex] : null;
          } else {
            value = row[col];
          }
          return value ? new Date(value) : null;
        }).filter((d: Date | null): d is Date => d !== null && !isNaN(d.getTime()));

        break;
      }
    }

    if (!dateColumn || dates.length === 0) {
      return {
        minDate: '',
        maxDate: '',
        dateColumn: '',
        totalDays: 0,
        hasDateColumn: false,
      };
    }

    dates.sort((a, b) => a.getTime() - b.getTime());
    const minDate = dates[0];
    const maxDate = dates[dates.length - 1];
    const totalDays = Math.ceil((maxDate.getTime() - minDate.getTime()) / (1000 * 60 * 60 * 24));

    return {
      minDate: minDate.toISOString().split('T')[0],
      maxDate: maxDate.toISOString().split('T')[0],
      dateColumn,
      totalDays,
      hasDateColumn: true,
    };
  } catch (error) {
    console.error(`[SlotValidator] Failed to extract date range: ${error}`);
    return null;
  }
}

export function parseDateRangeFromQuery(query: string): { start: string; end: string } | null {
  const rangePatterns = [
    /(\d{4}-\d{2}-\d{2})\s*[~부터\-]\s*(\d{4}-\d{2}-\d{2})/,
    /(\d{4}년\s*\d{1,2}월\s*\d{1,2}일)\s*[~부터\-]\s*(\d{4}년\s*\d{1,2}월\s*\d{1,2}일)/,
    /(\d{4}\.\d{2}\.\d{2})\s*[~부터\-]\s*(\d{4}\.\d{2}\.\d{2})/,
  ];

  for (const pattern of rangePatterns) {
    const match = query.match(pattern);
    if (match) {
      let start = match[1].replace(/[년월일\.]/g, '-').replace(/--/g, '-').replace(/-$/, '');
      let end = match[2].replace(/[년월일\.]/g, '-').replace(/--/g, '-').replace(/-$/, '');

      const normalizeDate = (dateStr: string) => {
        const parts = dateStr.split('-').filter(p => p);
        if (parts.length === 3) {
          const year = parts[0].padStart(4, '0');
          const month = parts[1].padStart(2, '0');
          const day = parts[2].padStart(2, '0');
          return `${year}-${month}-${day}`;
        }
        return dateStr;
      };

      return {
        start: normalizeDate(start),
        end: normalizeDate(end),
      };
    }
  }

  return null;
}

export function generateDateRangePrompt(
  datasetName: string,
  dateRange: DateRangeInfo,
  aggregationType: string
): string {
  const aggregationLabels: Record<string, string> = {
    monthly: '월별',
    weekly: '주별',
    daily: '일별',
    hourly: '시간대별',
    weekday: '요일별',
  };

  const label = aggregationLabels[aggregationType] || '시간별';

  return `📅 **${label} 분석을 위해 기간을 설정해주세요.**

📊 **"${datasetName}"** 데이터셋 정보:
- 날짜 컬럼: **${dateRange.dateColumn}**
- 데이터 기간: **${dateRange.minDate}** ~ **${dateRange.maxDate}** (총 ${dateRange.totalDays}일)

✍️ 분석할 기간을 입력해주세요.
예시: \`2024-01-01 ~ 2024-06-30\` 또는 \`전체 기간\``;
}

export { ANALYSIS_SLOTS, getSlotSchema, validateSlots };
