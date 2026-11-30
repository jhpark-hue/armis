import { queryDuckDB } from './duckdb-helper';
import { generateSeasonGroupBySQL, detectDateColumns, detectDateColumnsWithFormat, detectDateFormat } from './utils/season-utils';

export interface QueryPlan {
  sql: string;
  description: string;
  aggregationType: 'sum' | 'max' | 'min' | 'avg' | 'count' | 'groupby';
}

export interface QueryResult {
  success: boolean;
  data?: any[];
  summary?: string;
  error?: string;
  metadataVersion?: string;
  datasetMetadataVersions?: Record<string, string>;
}

export function attachQueryMetadataVersion(
  result: QueryResult,
  metadataContext?: { datasetId: string; metadataVersion: string },
): QueryResult {
  if (!result.success || !metadataContext) {
    return result;
  }
  return {
    ...result,
    metadataVersion: metadataContext.metadataVersion,
    datasetMetadataVersions: {
      [metadataContext.datasetId]: metadataContext.metadataVersion,
    },
  };
}

function convertBigIntToString(obj: any): any {
  if (obj === null || obj === undefined) {
    return obj;
  }
  
  // BigInt와 Number 모두 문자열로 변환 (정밀도 100% 유지)
  if (typeof obj === 'bigint' || typeof obj === 'number') {
    return obj.toString();
  }
  
  if (Array.isArray(obj)) {
    return obj.map(item => convertBigIntToString(item));
  }
  
  if (typeof obj === 'object') {
    const converted: any = {};
    for (const key in obj) {
      converted[key] = convertBigIntToString(obj[key]);
    }
    return converted;
  }
  
  return obj;
}

function formatNumberString(value: string): string {
  if (typeof value !== 'string') {
    throw new Error('formatNumberString requires string input to maintain precision');
  }
  return value.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

const COLUMN_MAPPING: Record<string, string> = {
  '운행일자': '운행일자',
  '호선': '호선',
  '역': '역',
  '총승차': '총승차',
  '총하차': '총하차',
  '승차': '총승차',
  '하차': '총하차',
  '날짜': '운행일자',
  '일자': '운행일자',
  '라인': '호선',
};

export function analyzeUserQuestion(
  question: string, 
  columns: string[], 
  tableName: string = 'dataset',
  sampleData?: any[]
): QueryPlan | null {
  const q = question.toLowerCase();
  
  // 계절 분석 패턴: "계절별", "시즌별", "봄/여름/가을/겨울 분석"
  const seasonPattern = /계절|시즌|봄.*여름.*가을.*겨울|spring.*summer.*fall.*winter/i;
  if (seasonPattern.test(question)) {
    let dateColumn: string | null = null;
    let dateFormat: 'YYYYMMDD' | 'ISO' | 'auto' = 'auto';
    
    if (sampleData && sampleData.length > 0) {
      const dateColumnsWithFormat = detectDateColumnsWithFormat(columns, sampleData);
      if (dateColumnsWithFormat.length > 0) {
        dateColumn = dateColumnsWithFormat[0].column;
        dateFormat = dateColumnsWithFormat[0].format;
      }
    } else {
      const dateColumns = detectDateColumns(columns);
      if (dateColumns.length > 0) {
        dateColumn = dateColumns[0];
      }
    }
    
    if (dateColumn) {
      const sql = generateSeasonGroupBySQL(tableName, dateColumn, [], dateFormat);
      return {
        sql,
        description: `${dateColumn} 기준 계절별 분석 (봄: 3-5월, 여름: 6-8월, 가을: 9-11월, 겨울: 12,1,2월)`,
        aggregationType: 'groupby'
      };
    }
  }
  
  // 패턴 1: "X호선 총 하차 인원이 가장 많은 역 N개" 또는 "X호선 총 하차 인원 상위 N개" (N개 지정)
  const lineMaxNPattern = /(\d+)호선.*?(승차|하차|승하차).*?(가장\s*많은\s*역|상위)\s*(\d+)\s*개/;
  const lineMaxNMatch = q.match(lineMaxNPattern);
  
  if (lineMaxNMatch) {
    const lineNumber = lineMaxNMatch[1];
    const metric = lineMaxNMatch[2];
    const n = lineMaxNMatch[4];  // 그룹 4가 숫자
    const column = metric === '승차' ? '총승차' : metric === '하차' ? '총하차' : '총승차,총하차';
    
    if (column.includes(',')) {
      // 승하차 합계
      return {
        sql: `SELECT 역, SUM(CAST(총승차 AS INTEGER)) + SUM(CAST(총하차 AS INTEGER)) as total FROM dataset WHERE 호선 = '${lineNumber}호선' GROUP BY 역 ORDER BY total DESC LIMIT ${n}`,
        description: `${lineNumber}호선에서 총 승하차 인원이 가장 많은 역 ${n}개`,
        aggregationType: 'groupby'
      };
    } else {
      return {
        sql: `SELECT 역, SUM(CAST(${column} AS INTEGER)) as total FROM dataset WHERE 호선 = '${lineNumber}호선' GROUP BY 역 ORDER BY total DESC LIMIT ${n}`,
        description: `${lineNumber}호선에서 총 ${metric} 인원이 가장 많은 역 ${n}개`,
        aggregationType: 'groupby'
      };
    }
  }
  
  // 패턴 2: "X호선 총 하차 인원이 가장 많은 역" (1개만)
  const lineMaxPattern = /(\d+)호선.*?(승차|하차|승하차).*?가장\s*많은\s*역/;
  const lineMaxMatch = q.match(lineMaxPattern);
  
  if (lineMaxMatch) {
    const lineNumber = lineMaxMatch[1];
    const metric = lineMaxMatch[2];
    const column = metric === '승차' ? '총승차' : metric === '하차' ? '총하차' : '총승차,총하차';
    
    if (column.includes(',')) {
      // 승하차 합계
      return {
        sql: `SELECT 역, SUM(CAST(총승차 AS INTEGER)) + SUM(CAST(총하차 AS INTEGER)) as total FROM dataset WHERE 호선 = '${lineNumber}호선' GROUP BY 역 ORDER BY total DESC LIMIT 1`,
        description: `${lineNumber}호선에서 총 승하차 인원이 가장 많은 역`,
        aggregationType: 'groupby'
      };
    } else {
      return {
        sql: `SELECT 역, SUM(CAST(${column} AS INTEGER)) as total FROM dataset WHERE 호선 = '${lineNumber}호선' GROUP BY 역 ORDER BY total DESC LIMIT 1`,
        description: `${lineNumber}호선에서 총 ${metric} 인원이 가장 많은 역`,
        aggregationType: 'groupby'
      };
    }
  }
  
  // 패턴 3: "X호선 총 승차/하차 인원은 몇명"
  const lineTotalPattern = /(\d+)호선.*?총\s*(승차|하차|승하차).*?인원/;
  const lineTotalMatch = q.match(lineTotalPattern);
  
  if (lineTotalMatch) {
    const lineNumber = lineTotalMatch[1];
    const metric = lineTotalMatch[2];
    const column = metric === '승차' ? '총승차' : metric === '하차' ? '총하차' : '총승차,총하차';
    
    if (column.includes(',')) {
      return {
        sql: `SELECT SUM(CAST(총승차 AS INTEGER)) + SUM(CAST(총하차 AS INTEGER)) as total FROM dataset WHERE 호선 = '${lineNumber}호선'`,
        description: `${lineNumber}호선 전체 승하차 인원`,
        aggregationType: 'sum'
      };
    } else {
      return {
        sql: `SELECT SUM(CAST(${column} AS INTEGER)) as total FROM dataset WHERE 호선 = '${lineNumber}호선'`,
        description: `${lineNumber}호선 전체 ${metric} 인원`,
        aggregationType: 'sum'
      };
    }
  }
  
  // 패턴 4: "총 승하차가 가장 많은 역 N개" 또는 "총 승하차 상위 N개"
  const topNPattern = /(가장\s*많은\s*역|상위)\s*(\d+)\s*개/;
  const topNMatch = q.match(topNPattern);
  
  if (topNMatch && (q.includes('승차') || q.includes('하차'))) {
    const n = topNMatch[2];  // 그룹 2가 숫자
    const isBoarding = q.includes('승차') && !q.includes('하차');
    const isAlighting = q.includes('하차') && !q.includes('승차');
    
    if (isBoarding) {
      return {
        sql: `SELECT 역, SUM(CAST(총승차 AS INTEGER)) as total FROM dataset GROUP BY 역 ORDER BY total DESC LIMIT ${n}`,
        description: `총 승차 인원이 가장 많은 역 ${n}개`,
        aggregationType: 'groupby'
      };
    } else if (isAlighting) {
      return {
        sql: `SELECT 역, SUM(CAST(총하차 AS INTEGER)) as total FROM dataset GROUP BY 역 ORDER BY total DESC LIMIT ${n}`,
        description: `총 하차 인원이 가장 많은 역 ${n}개`,
        aggregationType: 'groupby'
      };
    } else {
      return {
        sql: `SELECT 역, SUM(CAST(총승차 AS INTEGER)) + SUM(CAST(총하차 AS INTEGER)) as total FROM dataset GROUP BY 역 ORDER BY total DESC LIMIT ${n}`,
        description: `총 승하차 인원이 가장 많은 역 ${n}개`,
        aggregationType: 'groupby'
      };
    }
  }
  
  // 패턴 5: "총 승하차가 가장 많은 호선"
  if (q.includes('호선') && q.includes('가장') && (q.includes('승차') || q.includes('하차'))) {
    const isBoarding = q.includes('승차') && !q.includes('하차');
    const isAlighting = q.includes('하차') && !q.includes('승차');
    
    if (isBoarding) {
      return {
        sql: `SELECT 호선, SUM(CAST(총승차 AS INTEGER)) as total FROM dataset GROUP BY 호선 ORDER BY total DESC LIMIT 1`,
        description: `총 승차 인원이 가장 많은 호선`,
        aggregationType: 'groupby'
      };
    } else if (isAlighting) {
      return {
        sql: `SELECT 호선, SUM(CAST(총하차 AS INTEGER)) as total FROM dataset GROUP BY 호선 ORDER BY total DESC LIMIT 1`,
        description: `총 하차 인원이 가장 많은 호선`,
        aggregationType: 'groupby'
      };
    } else {
      return {
        sql: `SELECT 호선, SUM(CAST(총승차 AS INTEGER)) + SUM(CAST(총하차 AS INTEGER)) as total FROM dataset GROUP BY 호선 ORDER BY total DESC LIMIT 1`,
        description: `총 승하차 인원이 가장 많은 호선`,
        aggregationType: 'groupby'
      };
    }
  }
  
  // 패턴 5: "X역의 총 승차/하차 인원"
  const stationPattern = /([가-힣()0-9]+)역.*?총\s*(승차|하차|승하차)/;
  const stationMatch = q.match(stationPattern);
  
  if (stationMatch) {
    const station = stationMatch[1];
    const metric = stationMatch[2];
    const column = metric === '승차' ? '총승차' : metric === '하차' ? '총하차' : '총승차,총하차';
    
    if (column.includes(',')) {
      return {
        sql: `SELECT 역, SUM(CAST(총승차 AS INTEGER)) + SUM(CAST(총하차 AS INTEGER)) as total FROM dataset WHERE 역 LIKE '%${station}%' GROUP BY 역`,
        description: `${station}역의 총 승하차 인원`,
        aggregationType: 'groupby'
      };
    } else {
      return {
        sql: `SELECT 역, SUM(CAST(${column} AS INTEGER)) as total FROM dataset WHERE 역 LIKE '%${station}%' GROUP BY 역`,
        description: `${station}역의 총 ${metric} 인원`,
        aggregationType: 'groupby'
      };
    }
  }
  
  return null;
}

export async function executeQueryPlan(tableName: string, plan: QueryPlan): Promise<QueryResult> {
  try {
    // SQL 안전성 검증
    const safeSql = plan.sql.replace(/dataset/g, `"${tableName}"`);
    
    // 위험한 키워드 차단
    const dangerousKeywords = ['DROP', 'DELETE', 'UPDATE', 'INSERT', 'ALTER', 'CREATE', 'TRUNCATE'];
    const upperSql = safeSql.toUpperCase();
    for (const keyword of dangerousKeywords) {
      if (upperSql.includes(keyword)) {
        return {
          success: false,
          error: `보안상 ${keyword} 명령어는 사용할 수 없습니다.`
        };
      }
    }
    
    const result = await queryDuckDB(safeSql);
    
    // BigInt를 String으로 변환 (JSON 직렬화 오류 방지 + 정밀도 100% 유지)
    const convertedResult = convertBigIntToString(result);
    
    // 결과 요약 생성 (convertedResult는 모든 숫자가 이미 문자열)
    let summary = '';
    if (Array.isArray(convertedResult) && convertedResult.length > 0) {
      if (plan.aggregationType === 'sum' || plan.aggregationType === 'avg' || plan.aggregationType === 'count') {
        const value = convertedResult[0].total;
        summary = `${plan.description}: ${formatNumberString(value)}명`;
      } else if (plan.aggregationType === 'groupby') {
        if (convertedResult.length === 1) {
          const row = convertedResult[0];
          const key = row['역'] || row['호선'] || Object.keys(row)[0];
          const value = row.total;
          summary = `${plan.description}: **${key}** (${formatNumberString(value)}명)`;
        } else {
          summary = `${plan.description}:\n` + convertedResult.map((row, idx) => {
            const key = row['역'] || row['호선'] || Object.keys(row)[0];
            const value = row.total;
            return `${idx + 1}. **${key}**: ${formatNumberString(value)}명`;
          }).join('\n');
        }
      }
    }
    
    return {
      success: true,
      data: convertedResult,
      summary
    };
  } catch (error: any) {
    console.error('[QueryPlanner] Execution error:', error);
    return {
      success: false,
      error: error.message || '쿼리 실행 중 오류가 발생했습니다.'
    };
  }
}

export async function planAndExecuteQuery(
  tableName: string, 
  question: string, 
  columns: string[],
  sampleData?: any[],
  metadataContext?: { datasetId: string; metadataVersion: string },
): Promise<QueryResult> {
  const plan = analyzeUserQuestion(question, columns, tableName, sampleData);
  
  if (!plan) {
    return {
      success: false,
      error: '질문 패턴을 인식할 수 없습니다. 통계 쿼리를 지원하지 않습니다.'
    };
  }
  
  console.log(`[QueryPlanner] Generated SQL: ${plan.sql}`);
  console.log(`[QueryPlanner] Description: ${plan.description}`);
  
  return attachQueryMetadataVersion(
    await executeQueryPlan(tableName, plan),
    metadataContext,
  );
}
