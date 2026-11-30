import { QueryIntent } from './analysis';
import {
  runPythonStatisticalAnalysis as runPythonStatsAPI,
  PythonAnalysisResult,
} from './python-stats-api-client';
import { parseSlotParams, getSlotSchema } from '../shared/analysis-slots';

/**
 * Python 통계 분석 실행 헬퍼
 * FastAPI 서버를 통해 통계 분석 수행 (기존 subprocess 방식을 API로 대체)
 */

/**
 * Python 통계 분석 실행
 * @deprecated - 기존 함수는 하위 호환성을 위해 유지하며, 내부적으로 API 클라이언트 사용
 */
export async function runPythonStatisticalAnalysis(
  analysisType: string,
  data: any[],
  params: Record<string, any> = {}
): Promise<PythonAnalysisResult> {
  // FastAPI 클라이언트로 위임
  return runPythonStatsAPI(analysisType, data, params);
}

/**
 * 데이터 샘플에서 타입 추론
 */
function inferColumnType(columnName: string, sampleData: any[]): 'numeric' | 'categorical' | 'datetime' | 'text' {
  if (sampleData.length === 0) return 'text';
  
  // 데이터가 객체 형식인지 배열 형식인지 확인
  const isObjectData = sampleData.length > 0 && typeof sampleData[0] === 'object' && !Array.isArray(sampleData[0]);
  
  const values = sampleData
    .map(row => {
      if (isObjectData) {
        // 객체 형식: { columnName: value, ... }
        return row[columnName];
      } else {
        // 배열 형식은 지원하지 않음 (컬럼 인덱스가 필요)
        console.warn('[Python] Sample data is not in object format, type inference may fail');
        return undefined;
      }
    })
    .filter(v => v != null && v !== '');
  
  if (values.length === 0) {
    console.warn(`[Python] No valid values found for column "${columnName}"`);
    return 'text';
  }
  
  // 날짜 패턴 감지
  const datePatterns = [
    /^\d{4}-\d{2}-\d{2}/, // YYYY-MM-DD
    /^\d{2}\/\d{2}\/\d{4}/, // MM/DD/YYYY
    /^\d{4}\/\d{2}\/\d{2}/, // YYYY/MM/DD
  ];
  
  const isDateLike = values.every(v => {
    const str = String(v);
    return datePatterns.some(pattern => pattern.test(str)) || !isNaN(Date.parse(str));
  });
  
  if (isDateLike) return 'datetime';
  
  // 숫자 감지
  const numericValues = values.filter(v => !isNaN(Number(v)));
  if (numericValues.length / values.length > 0.8) { // 80% 이상이 숫자
    return 'numeric';
  }
  
  // 범주형 감지 (unique 값이 적을 때)
  const uniqueValues = new Set(values);
  if (uniqueValues.size < values.length * 0.5) { // 50% 미만의 unique 값
    return 'categorical';
  }
  
  return 'text';
}

/**
 * 질문에서 분석 대상 컬럼 추출
 */
function extractColumnsFromQuery(query: string, availableColumns: string[]): { col1: string | null, col2: string | null } {
  const normalizedQuery = query.toLowerCase();
  const foundColumns: string[] = [];
  
  for (const col of availableColumns) {
    if (normalizedQuery.includes(col.toLowerCase())) {
      foundColumns.push(col);
    }
  }
  
  return {
    col1: foundColumns[0] || null,
    col2: foundColumns[1] || null
  };
}

/**
 * LLM을 사용하여 Python 분석 파라미터 결정
 */
export async function determinePythonAnalysisParams(
  analysisType: string,
  query: string,
  columnInfo: { name: string; type: string }[],
  sampleData: any[]
): Promise<Record<string, any> | null> {
  // 🔧 v2.1: 슬롯 파라미터 파싱 (사용자가 슬롯 UI에서 선택한 경우)
  const slotParams = parseSlotParams(query, analysisType);
  if (slotParams && Object.keys(slotParams).length > 0) {
    console.log(`[Python] Slot params extracted from query: ${JSON.stringify(slotParams)}`);
    
    const schema = getSlotSchema(analysisType);
    const requiredSlots = schema?.required || [];
    const allRequiredFilled = requiredSlots.every(slot => {
      const paramKey = schema?.pythonParams[slot.key] || slot.key;
      const value = slotParams[paramKey];
      if (slot.multiple) {
        return Array.isArray(value) && value.length > 0;
      }
      return value !== undefined && value !== '';
    });
    
    if (allRequiredFilled) {
      return slotParams;
    }
    console.log(`[Python] Slot params incomplete, will merge with heuristics`);
  }
  
  // 간단한 휴리스틱 기반 파라미터 결정
  // TODO: LLM을 사용하여 더 정교하게 결정 가능
  
  // 🔧 먼저 sampleData에서 실제 사용 가능한 컬럼 추출
  let actualColumns: string[] = [];
  if (sampleData.length > 0 && typeof sampleData[0] === 'object') {
    actualColumns = Object.keys(sampleData[0]);
    console.log(`[Python] Actual columns from sampleData: [${actualColumns.join(', ')}]`);
  }
  
  // 질문에서 분석 대상 컬럼 추출 (카이제곱/ANOVA 등에 우선 사용)
  const allColumnNames = columnInfo.map(c => c.name);
  const queryColumns = extractColumnsFromQuery(query, allColumnNames);
  
  if (queryColumns.col1 || queryColumns.col2) {
    console.log(`[Python] Extracted columns from query: col1=${queryColumns.col1}, col2=${queryColumns.col2}`);
  }
  
  // 컬럼 타입 분류 (DuckDB 타입 + 데이터 샘플 기반 추론)
  const numericColumns: string[] = [];
  const categoricalColumns: string[] = [];
  const dateColumns: string[] = [];
  
  // 🔧 actualColumns가 있으면 우선 사용, 없으면 columnInfo 사용
  const columnsToAnalyze = actualColumns.length > 0 
    ? columnInfo.filter(c => actualColumns.includes(c.name))
    : columnInfo;
  
  for (const col of columnsToAnalyze) {
    // DuckDB 타입 우선 확인
    if (col.type.includes('INT') || col.type.includes('DOUBLE') || col.type.includes('DECIMAL') || col.type.includes('NUMERIC')) {
      numericColumns.push(col.name);
    } else if (col.type.includes('DATE') || col.type.includes('TIMESTAMP')) {
      dateColumns.push(col.name);
    } else if (col.type === 'VARCHAR' || col.type === 'TEXT') {
      // VARCHAR인 경우 데이터 샘플로 타입 추론
      const inferredType = inferColumnType(col.name, sampleData);
      if (inferredType === 'numeric') {
        numericColumns.push(col.name);
      } else if (inferredType === 'datetime') {
        dateColumns.push(col.name);
      } else if (inferredType === 'categorical') {
        categoricalColumns.push(col.name);
      }
    } else {
      categoricalColumns.push(col.name);
    }
  }
  
  console.log(`[Python] Inferred types - Numeric: ${numericColumns.length}, Categorical: ${categoricalColumns.length}, Date: ${dateColumns.length}`);

  switch (analysisType) {
    case 'anova':
      // ANOVA: 범주형 1개 + 수치형 1개
      if (categoricalColumns.length >= 1 && numericColumns.length >= 1) {
        return {
          categorical_col: categoricalColumns[0],
          numeric_col: numericColumns[0],
        };
      }
      return null;

    case 'chi_square':
      // 카이제곱: 범주형 2개
      // 🔧 질문에서 추출한 컬럼 우선 사용 - customer/chi_square API 형식으로 변환
      if (queryColumns.col1 && queryColumns.col2) {
        console.log(`[Python] Using query-extracted columns for chi_square: ${queryColumns.col1}, ${queryColumns.col2}`);
        // 연령대 관련 컬럼 찾기
        const ageKeywords = ['연령', 'age', '나이'];
        const isAgeColumn = (col: string) => ageKeywords.some(kw => col.toLowerCase().includes(kw));
        
        if (isAgeColumn(queryColumns.col1)) {
          return {
            age_col: queryColumns.col1,
            target_cols: [queryColumns.col2],
            use_customer_api: true,  // customer/chi_square API 사용 표시
          };
        } else if (isAgeColumn(queryColumns.col2)) {
          return {
            age_col: queryColumns.col2,
            target_cols: [queryColumns.col1],
            use_customer_api: true,
          };
        }
        // 연령대 컬럼이 아니면 일반 카이제곱
        return {
          column1: queryColumns.col1,
          column2: queryColumns.col2,
        };
      }
      if (categoricalColumns.length >= 2) {
        return {
          column1: categoricalColumns[0],
          column2: categoricalColumns[1],
        };
      }
      // 🔧 sampleData에서 추출한 컬럼도 시도 (숫자가 아닌 컬럼)
      if (actualColumns.length >= 2) {
        const nonNumericCols = actualColumns.filter(col => {
          const firstValue = sampleData[0]?.[col];
          return firstValue !== undefined && isNaN(Number(firstValue));
        });
        if (nonNumericCols.length >= 2) {
          console.log(`[Python] Using sampleData columns for chi_square: ${nonNumericCols[0]}, ${nonNumericCols[1]}`);
          // 연령대 관련 컬럼 찾기
          const ageKeywords = ['연령', 'age', '나이'];
          const ageCol = nonNumericCols.find(col => ageKeywords.some(kw => col.toLowerCase().includes(kw)));
          if (ageCol) {
            const targetCols = nonNumericCols.filter(col => col !== ageCol);
            return {
              age_col: ageCol,
              target_cols: targetCols,
              use_customer_api: true,
            };
          }
          return {
            column1: nonNumericCols[0],
            column2: nonNumericCols[1],
          };
        }
      }
      return null;

    case 'clustering':
      // 군집분석: 수치형 2개 이상
      if (numericColumns.length >= 2) {
        return {
          feature_columns: numericColumns.slice(0, 5), // 최대 5개 특성
          method: 'kmeans',
          n_clusters: 3,
        };
      }
      return null;

    case 'timeseries':
      // 시계열: 날짜형 1개 + 수치형 1개
      if (dateColumns.length >= 1 && numericColumns.length >= 1) {
        return {
          date_column: dateColumns[0],
          value_column: numericColumns[0],
          window: 7,
        };
      }
      return null;

    case 'differencing':
      // 차분: 날짜형 1개 + 수치형 1개 이상
      if (dateColumns.length >= 1 && numericColumns.length >= 1) {
        return {
          date_column: dateColumns[0],
          value_columns: numericColumns.slice(0, 3), // 최대 3개 컬럼
          order: 1,
        };
      }
      return null;

    default:
      return null;
  }
}

/**
 * Python 분석 결과를 자연어 요약으로 변환
 */
export function generateNaturalLanguageSummary(
  analysisType: string,
  result: any
): string {
  try {
    switch (analysisType) {
      case 'anova':
        if (result.statistics) {
          const { f_statistic, p_value, is_significant, interpretation } = result.statistics;
          let summary = `**ANOVA 분산분석 결과**\n\n`;
          summary += `- F-통계량: ${f_statistic.toFixed(4)}\n`;
          summary += `- p-value: ${p_value.toFixed(4)}\n`;
          summary += `- 결과: ${interpretation}\n\n`;
          
          if (result.group_statistics && result.group_statistics.length > 0) {
            summary += `**그룹별 통계**:\n`;
            result.group_statistics.forEach((group: any) => {
              summary += `- ${group.group}: 평균 ${group.mean.toFixed(2)} (표준편차: ${group.std.toFixed(2)}, n=${group.count})\n`;
            });
          }
          return summary;
        }
        break;

      case 'chi_square':
        if (result.statistics) {
          const { chi2_statistic, p_value, is_significant, interpretation } = result.statistics;
          let summary = `**카이제곱 독립성 검정 결과**\n\n`;
          summary += `- 카이제곱 통계량: ${chi2_statistic.toFixed(4)}\n`;
          summary += `- p-value: ${p_value.toFixed(4)}\n`;
          summary += `- 결과: ${interpretation}\n`;
          return summary;
        }
        break;

      case 'clustering':
        if (result.cluster_statistics) {
          let summary = `**${result.method.toUpperCase()} 군집분석 결과**\n\n`;
          summary += `- 발견된 군집 수: ${result.n_clusters}개\n`;
          summary += `- 사용된 특성: ${result.features.join(', ')}\n\n`;
          
          summary += `**군집별 통계**:\n`;
          result.cluster_statistics.forEach((cluster: any) => {
            summary += `\n**군집 ${cluster.cluster_id}** (${cluster.count}개)\n`;
            result.features.forEach((feature: string) => {
              const meanKey = `${feature}_mean`;
              if (cluster[meanKey] !== undefined) {
                summary += `- ${feature} 평균: ${cluster[meanKey].toFixed(2)}\n`;
              }
            });
          });
          return summary;
        }
        break;

      case 'timeseries':
        if (result.statistics) {
          const { mean, std, trend_slope, trend_r_squared } = result.statistics;
          let summary = `**시계열 분석 결과**\n\n`;
          summary += `- 평균: ${mean.toFixed(2)}\n`;
          summary += `- 표준편차: ${std.toFixed(2)}\n`;
          summary += `- 추세 기울기: ${trend_slope.toFixed(4)}\n`;
          summary += `- 추세 설명력 (R²): ${(trend_r_squared * 100).toFixed(2)}%\n`;
          summary += `- 추세: ${trend_slope > 0 ? '상승' : trend_slope < 0 ? '하락' : '평평'}\n`;
          return summary;
        }
        break;

      case 'differencing':
        if (result.columns) {
          let summary = `**차분법 분석 결과 (${result.order}차 차분)**\n\n`;
          Object.keys(result.columns).forEach(col => {
            const stats = result.columns[col];
            summary += `**${col}**:\n`;
            summary += `- 평균 변화량: ${stats.mean_diff.toFixed(2)}\n`;
            summary += `- 표준편차: ${stats.std_diff.toFixed(2)}\n`;
            summary += `- 최소/최대 변화: ${stats.min_diff.toFixed(2)} ~ ${stats.max_diff.toFixed(2)}\n\n`;
          });
          return summary;
        }
        break;
    }

    // 기본 요약
    return `**Python 통계 분석 완료**\n\n분석 타입: ${analysisType}\n\n결과가 성공적으로 생성되었습니다.`;
  } catch (error) {
    console.error('[PythonStats] Summary generation error:', error);
    return `분석이 완료되었지만 요약 생성 중 오류가 발생했습니다.`;
  }
}
