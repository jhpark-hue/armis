/**
 * 컬럼 타입 자동 감지 유틸리티
 * 데이터셋 업로드 시 각 컬럼의 타입과 날짜 형식을 자동으로 감지
 */

export interface ColumnMetadata {
  name: string;
  type: 'numeric' | 'categorical' | 'datetime' | 'text';
  dateFormat?: 'YYYYMMDD' | 'YYYY-MM-DD' | 'MM/DD/YYYY' | 'DD/MM/YYYY' | 'unknown';
  uniqueCount?: number;
  sampleValues?: any[];
  nullCount?: number;
}

/**
 * 날짜 형식 감지
 */
function detectDateFormat(value: string): 'YYYYMMDD' | 'YYYY-MM-DD' | 'MM/DD/YYYY' | 'DD/MM/YYYY' | 'unknown' {
  if (!value || typeof value !== 'string') return 'unknown';
  
  const trimmed = value.trim();
  
  // YYYYMMDD (20240101)
  if (/^\d{8}$/.test(trimmed)) {
    return 'YYYYMMDD';
  }
  
  // YYYY-MM-DD (2024-01-01)
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return 'YYYY-MM-DD';
  }
  
  // MM/DD/YYYY (01/15/2024)
  if (/^\d{1,2}\/\d{1,2}\/\d{4}/.test(trimmed)) {
    return 'MM/DD/YYYY';
  }
  
  // DD/MM/YYYY (15/01/2024)
  if (/^\d{1,2}\/\d{1,2}\/\d{4}/.test(trimmed)) {
    // MM/DD/YYYY와 구분 어려움, 값으로 판단 필요
    const parts = trimmed.split('/');
    const first = parseInt(parts[0]);
    if (first > 12) {
      return 'DD/MM/YYYY';
    }
    return 'MM/DD/YYYY'; // 기본값
  }
  
  return 'unknown';
}

/**
 * 값이 날짜인지 확인
 */
function isDateValue(value: any): boolean {
  if (!value || typeof value !== 'string') return false;
  
  const trimmed = value.trim();
  
  // 날짜 패턴 매칭
  const datePatterns = [
    /^\d{8}$/, // YYYYMMDD
    /^\d{4}-\d{2}-\d{2}/, // YYYY-MM-DD
    /^\d{1,2}\/\d{1,2}\/\d{4}/, // MM/DD/YYYY or DD/MM/YYYY
  ];
  
  if (!datePatterns.some(pattern => pattern.test(trimmed))) {
    return false;
  }
  
  // Date.parse로 확인 (YYYY-MM-DD 형식만 정확)
  const format = detectDateFormat(trimmed);
  if (format === 'YYYY-MM-DD') {
    return !isNaN(Date.parse(trimmed));
  }
  
  // YYYYMMDD 형식 검증
  if (format === 'YYYYMMDD') {
    const year = parseInt(trimmed.substring(0, 4));
    const month = parseInt(trimmed.substring(4, 6));
    const day = parseInt(trimmed.substring(6, 8));
    
    return year >= 1900 && year <= 2100 &&
           month >= 1 && month <= 12 &&
           day >= 1 && day <= 31;
  }
  
  return true; // 다른 형식은 일단 날짜로 간주
}

/**
 * 값이 숫자인지 확인
 */
function isNumericValue(value: any): boolean {
  if (value === null || value === undefined || value === '') return false;
  return !isNaN(Number(value));
}

/**
 * 데이터 샘플에서 컬럼 타입 감지
 */
export function detectColumnType(
  columnName: string,
  values: any[]
): ColumnMetadata {
  const nonNullValues = values.filter(v => v !== null && v !== undefined && v !== '');
  const nullCount = values.length - nonNullValues.length;
  
  if (nonNullValues.length === 0) {
    return {
      name: columnName,
      type: 'text',
      uniqueCount: 0,
      sampleValues: [],
      nullCount,
    };
  }
  
  // 날짜 타입 감지
  const dateCount = nonNullValues.filter(isDateValue).length;
  const dateRatio = dateCount / nonNullValues.length;
  
  if (dateRatio > 0.8) { // 80% 이상이 날짜
    const dateFormats = nonNullValues
      .filter(isDateValue)
      .map(v => detectDateFormat(String(v)))
      .filter(f => f !== 'unknown');
    
    // 가장 많이 나타나는 날짜 형식 선택
    const formatCounts = dateFormats.reduce((acc, format) => {
      acc[format] = (acc[format] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);
    
    const mostCommonFormat = Object.entries(formatCounts)
      .sort(([, a], [, b]) => b - a)[0]?.[0] as any || 'unknown';
    
    return {
      name: columnName,
      type: 'datetime',
      dateFormat: mostCommonFormat,
      uniqueCount: new Set(nonNullValues).size,
      sampleValues: nonNullValues.slice(0, 5),
      nullCount,
    };
  }
  
  // 숫자 타입 감지
  const numericCount = nonNullValues.filter(isNumericValue).length;
  const numericRatio = numericCount / nonNullValues.length;
  
  if (numericRatio > 0.8) { // 80% 이상이 숫자
    return {
      name: columnName,
      type: 'numeric',
      uniqueCount: new Set(nonNullValues).size,
      sampleValues: nonNullValues.slice(0, 5),
      nullCount,
    };
  }
  
  // 범주형 타입 감지
  const uniqueValues = new Set(nonNullValues);
  const uniqueRatio = uniqueValues.size / nonNullValues.length;
  
  if (uniqueRatio < 0.5) { // 50% 미만의 unique 값
    return {
      name: columnName,
      type: 'categorical',
      uniqueCount: uniqueValues.size,
      sampleValues: Array.from(uniqueValues).slice(0, 10),
      nullCount,
    };
  }
  
  // 기본값: 텍스트
  return {
    name: columnName,
    type: 'text',
    uniqueCount: uniqueValues.size,
    sampleValues: nonNullValues.slice(0, 5),
    nullCount,
  };
}

/**
 * 데이터셋의 모든 컬럼 타입 감지
 */
export function detectAllColumnTypes(
  columns: string[],
  data: any[][]
): Record<string, ColumnMetadata> {
  const result: Record<string, ColumnMetadata> = {};
  
  for (let colIndex = 0; colIndex < columns.length; colIndex++) {
    const columnName = columns[colIndex];
    const columnValues = data.map(row => row[colIndex]);
    
    result[columnName] = detectColumnType(columnName, columnValues);
  }
  
  console.log('[Column Type Detector] Detected types:', 
    Object.values(result).map(m => `${m.name}: ${m.type}${m.dateFormat ? ` (${m.dateFormat})` : ''}`).join(', ')
  );
  
  return result;
}
