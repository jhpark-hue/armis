/**
 * Time-Series RAG Module
 * PDF "How to Build a Time-Series RAG for Forecasting Data" 기반 구현
 *
 * 주요 기능:
 *  1. 시계열 데이터셋을 슬라이딩 윈도우로 분할
 *  2. 윈도우별 통계 요약 텍스트 생성 → 임베딩
 *  3. 시간 인식 검색 점수: finalScore = α·유사도 + β·최신성 + γ·계절성
 */

import { queryDuckDB } from './duckdb-helper';

// 환경변수 기반 가중치 (기본값: PDF 권장 α=0.5 β=0.3 γ=0.2)
export const TS_RAG_ALPHA = parseFloat(process.env.TS_RAG_ALPHA || '0.5');
export const TS_RAG_BETA  = parseFloat(process.env.TS_RAG_BETA  || '0.3');
export const TS_RAG_GAMMA = parseFloat(process.env.TS_RAG_GAMMA || '0.2');

// 윈도우 크기 및 스텝 (행 기준)
const DEFAULT_WINDOW_SIZE = parseInt(process.env.TS_WINDOW_SIZE || '30');
const DEFAULT_STEP_SIZE   = parseInt(process.env.TS_STEP_SIZE   || '15');

export interface TimeSeriesWindow {
  windowIndex: number;
  datasetId: string;
  datasetName: string;
  dateColumn: string;
  valueColumn: string;
  startDate: string;
  endDate: string;
  values: number[];
  stats: WindowStats;
  seasonalPeriod: number;  // 추정 주기 (7=주간, 30=월간, 365=연간)
}

export interface WindowStats {
  mean: number;
  std: number;
  min: number;
  max: number;
  trend: 'up' | 'down' | 'flat';
  trendSlope: number;       // 선형 회귀 기울기
  changeRate: number;       // (last - first) / first * 100
}

/**
 * DuckDB 테이블에서 날짜·숫자 컬럼을 감지한 뒤
 * 슬라이딩 윈도우를 생성하여 배열로 반환합니다.
 */
export async function buildTimeSeriesWindows(
  tableName: string,
  datasetId: string,
  datasetName: string,
  columnTypes: Record<string, string>,  // columnType detector 결과
  windowSize = DEFAULT_WINDOW_SIZE,
  stepSize   = DEFAULT_STEP_SIZE,
): Promise<TimeSeriesWindow[]> {
  // 1. 날짜 컬럼 감지
  const dateCol = detectDateColumn(columnTypes);
  if (!dateCol) {
    console.log(`[TS-RAG] ${datasetName}: 날짜 컬럼 없음 — 시계열 인덱싱 건너뜀`);
    return [];
  }

  // 2. 숫자 컬럼 목록
  const valueColumns = detectValueColumns(columnTypes, dateCol);
  if (valueColumns.length === 0) {
    console.log(`[TS-RAG] ${datasetName}: 숫자 컬럼 없음 — 시계열 인덱싱 건너뜀`);
    return [];
  }

  console.log(`[TS-RAG] ${datasetName}: 날짜=${dateCol}, 수치컬럼=${valueColumns.join(',')}`);

  // 3. DuckDB에서 정렬된 시계열 데이터 조회
  const selectCols = [dateCol, ...valueColumns].map(c => `"${c}"`).join(', ');
  let rows: any[] = [];
  try {
    rows = await queryDuckDB(
      `SELECT ${selectCols} FROM "${tableName}" ORDER BY TRY_CAST("${dateCol}" AS DATE) ASC NULLS LAST`
    );
  } catch {
    try {
      rows = await queryDuckDB(
        `SELECT ${selectCols} FROM "${tableName}" ORDER BY "${dateCol}" ASC NULLS LAST`
      );
    } catch (err) {
      console.warn(`[TS-RAG] ${datasetName} 데이터 조회 실패:`, err);
      return [];
    }
  }

  // 적응형 윈도우 크기: 데이터가 부족하면 크기를 줄여 재시도 (최소 10행)
  if (rows.length < 10) {
    console.log(`[TS-RAG] ${datasetName}: 행 수(${rows.length}) < 10 — 시계열 분석 불가`);
    return [];
  }
  if (rows.length < windowSize) {
    const adaptedWindow = Math.floor(rows.length * 0.6);
    const adaptedStep   = Math.max(1, Math.floor(adaptedWindow / 2));
    console.log(`[TS-RAG] ${datasetName}: 행 수(${rows.length}) < 기본 윈도우(${windowSize}) → 적응형 크기(${adaptedWindow})로 조정`);
    windowSize = adaptedWindow;
    stepSize   = adaptedStep;
  }

  // 4. 계절성 주기 추정 (전체 기간 기반)
  const seasonalPeriod = estimateSeasonalPeriod(rows, dateCol);

  // 5. 슬라이딩 윈도우 생성 (주 수치 컬럼만 사용)
  const primaryValueCol = valueColumns[0];
  const windows: TimeSeriesWindow[] = [];

  for (let start = 0; start + windowSize <= rows.length; start += stepSize) {
    const slice = rows.slice(start, start + windowSize);
    const values = slice
      .map(r => parseFloat(r[primaryValueCol]))
      .filter(v => !isNaN(v));

    if (values.length < 3) continue;

    const stats = computeWindowStats(values);
    const startDate = String(slice[0][dateCol] || '');
    const endDate   = String(slice[slice.length - 1][dateCol] || '');

    windows.push({
      windowIndex: windows.length,
      datasetId,
      datasetName,
      dateColumn: dateCol,
      valueColumn: primaryValueCol,
      startDate,
      endDate,
      values,
      stats,
      seasonalPeriod,
    });
  }

  console.log(`[TS-RAG] ${datasetName}: ${windows.length}개 윈도우 생성 완료 (크기=${windowSize}, 스텝=${stepSize})`);
  return windows;
}

/**
 * 윈도우를 한국어 자연어 텍스트로 변환 (임베딩 소스)
 */
export function generateWindowSummaryText(w: TimeSeriesWindow): string {
  const trendKo = w.stats.trend === 'up' ? '상승' : w.stats.trend === 'down' ? '하락' : '보합';
  const seasonLabel = w.seasonalPeriod === 7 ? '주간' : w.seasonalPeriod === 30 ? '월간' : w.seasonalPeriod === 365 ? '연간' : `${w.seasonalPeriod}일 주기`;
  return (
    `[데이터셋: ${w.datasetName}] ` +
    `[기간: ${w.startDate} ~ ${w.endDate}] ` +
    `${w.valueColumn} 시계열 패턴 요약: ` +
    `평균 ${w.stats.mean.toFixed(2)}, ` +
    `표준편차 ${w.stats.std.toFixed(2)}, ` +
    `최솟값 ${w.stats.min.toFixed(2)}, ` +
    `최댓값 ${w.stats.max.toFixed(2)}, ` +
    `추세 ${trendKo} (변화율 ${w.stats.changeRate.toFixed(1)}%), ` +
    `계절성 ${seasonLabel}.`
  );
}

// ─── 시간 인식 검색 점수 ────────────────────────────────────────────────────

/**
 * 최신성 점수 계산 (0~1, 최신일수록 1에 가까움)
 * recencyScore = 1 - (windowEndDaysAgo / totalSpanDays)
 */
export function recencyScore(
  windowEndDate: string,
  earliestDate: string,
  latestDate: string,
): number {
  try {
    const endMs     = Date.parse(windowEndDate);
    const earliestMs = Date.parse(earliestDate);
    const latestMs   = Date.parse(latestDate);
    if (isNaN(endMs) || isNaN(earliestMs) || isNaN(latestMs)) return 0.5;
    const totalSpan = latestMs - earliestMs;
    if (totalSpan <= 0) return 1;
    return Math.max(0, Math.min(1, (endMs - earliestMs) / totalSpan));
  } catch {
    return 0.5;
  }
}

/**
 * 계절성 점수 계산 — 쿼리 대상 월과 윈도우 월의 일치 여부 (0~1)
 * targetMonth: 1~12, undefined이면 0.5 반환
 */
export function seasonalScore(
  windowStartDate: string,
  windowEndDate: string,
  targetMonth?: number,
): number {
  if (targetMonth === undefined) return 0.5;
  try {
    const startM = new Date(windowStartDate).getMonth() + 1;
    const endM   = new Date(windowEndDate).getMonth() + 1;
    const windowMonths = new Set<number>();
    for (let m = startM; m !== (endM % 12) + 1; m = (m % 12) + 1) {
      windowMonths.add(m);
      if (windowMonths.size > 12) break;
    }
    windowMonths.add(endM);
    // 같은 계절(±1개월 이내) 부여 점수
    const sameMonth = windowMonths.has(targetMonth) ? 1.0 : 0.0;
    const nearMonth = (windowMonths.has(((targetMonth - 2 + 12) % 12) + 1) ||
                       windowMonths.has((targetMonth % 12) + 1)) ? 0.5 : 0.0;
    return Math.max(sameMonth, nearMonth);
  } catch {
    return 0.5;
  }
}

/**
 * 최종 시계열 점수
 * finalScore = α·similarity + β·recency + γ·seasonal
 */
export function computeTemporalScore(
  similarity: number,
  windowEndDate: string,
  earliestDate: string,
  latestDate: string,
  targetMonth?: number,
  alpha = TS_RAG_ALPHA,
  beta  = TS_RAG_BETA,
  gamma = TS_RAG_GAMMA,
): number {
  const rScore = recencyScore(windowEndDate, earliestDate, latestDate);
  const sScore = seasonalScore(windowEndDate, windowEndDate, targetMonth);
  return alpha * similarity + beta * rScore + gamma * sScore;
}

// ─── 내부 헬퍼 ──────────────────────────────────────────────────────────────

function detectDateColumn(columnTypes: Record<string, string>): string | null {
  for (const [col, type] of Object.entries(columnTypes)) {
    if (type === 'datetime') return col;
  }
  // 컬럼명 휴리스틱
  const dateHints = ['date', 'dt', 'time', 'year', 'month', '날짜', '연도', '기간', '시간'];
  for (const [col] of Object.entries(columnTypes)) {
    const lc = col.toLowerCase();
    if (dateHints.some(h => lc.includes(h))) return col;
  }
  return null;
}

function detectValueColumns(
  columnTypes: Record<string, string>,
  dateCol: string,
): string[] {
  return Object.entries(columnTypes)
    .filter(([col, type]) => col !== dateCol && type === 'numeric')
    .map(([col]) => col);
}

function computeWindowStats(values: number[]): WindowStats {
  const n    = values.length;
  const mean = values.reduce((s, v) => s + v, 0) / n;
  const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / n;
  const std  = Math.sqrt(variance);
  const min  = Math.min(...values);
  const max  = Math.max(...values);

  // 선형 회귀 기울기 (최소자승법)
  const xMean = (n - 1) / 2;
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) {
    num += (i - xMean) * (values[i] - mean);
    den += (i - xMean) ** 2;
  }
  const trendSlope = den > 0 ? num / den : 0;
  const trend: 'up' | 'down' | 'flat' =
    Math.abs(trendSlope) < 0.01 * (max - min + 1e-9) ? 'flat' :
    trendSlope > 0 ? 'up' : 'down';

  const first = values[0];
  const last  = values[n - 1];
  const changeRate = first !== 0 ? ((last - first) / Math.abs(first)) * 100 : 0;

  return { mean, std, min, max, trend, trendSlope, changeRate };
}

function estimateSeasonalPeriod(rows: any[], dateCol: string): number {
  if (rows.length < 2) return 30;
  try {
    const first = Date.parse(String(rows[0][dateCol]));
    const last  = Date.parse(String(rows[rows.length - 1][dateCol]));
    if (isNaN(first) || isNaN(last)) return 30;
    const totalDays = (last - first) / 86400000;
    if (totalDays <= 14)  return 7;
    if (totalDays <= 90)  return 7;
    if (totalDays <= 400) return 30;
    return 365;
  } catch {
    return 30;
  }
}
