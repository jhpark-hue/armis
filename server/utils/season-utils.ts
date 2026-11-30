/**
 * 계절 분류 유틸리티 (한국 기상청 표준)
 * 
 * 봄: 3월, 4월, 5월
 * 여름: 6월, 7월, 8월
 * 가을: 9월, 10월, 11월
 * 겨울: 12월, 1월, 2월
 */

export type Season = '봄' | '여름' | '가을' | '겨울';

export interface SeasonDefinition {
  name: Season;
  months: number[];
  englishName: string;
  description: string;
}

export const SEASON_DEFINITIONS: SeasonDefinition[] = [
  { name: '봄', months: [3, 4, 5], englishName: 'spring', description: '3월~5월' },
  { name: '여름', months: [6, 7, 8], englishName: 'summer', description: '6월~8월' },
  { name: '가을', months: [9, 10, 11], englishName: 'fall', description: '9월~11월' },
  { name: '겨울', months: [12, 1, 2], englishName: 'winter', description: '12월~2월' },
];

export function getSeasonFromMonth(month: number): Season {
  if (month >= 3 && month <= 5) return '봄';
  if (month >= 6 && month <= 8) return '여름';
  if (month >= 9 && month <= 11) return '가을';
  return '겨울';
}

export function getSeasonFromDate(date: Date | string): Season {
  const d = typeof date === 'string' ? new Date(date) : date;
  const month = d.getMonth() + 1;
  return getSeasonFromMonth(month);
}

export function generateSeasonCaseSQL(
  dateColumn: string, 
  alias: string = '계절',
  dateFormat: 'auto' | 'YYYYMMDD' | 'ISO' = 'auto'
): string {
  let dateExpr: string;
  
  if (dateFormat === 'YYYYMMDD') {
    dateExpr = `STRPTIME("${dateColumn}", '%Y%m%d')`;
  } else if (dateFormat === 'ISO') {
    dateExpr = `CAST("${dateColumn}" AS DATE)`;
  } else {
    dateExpr = `TRY_CAST("${dateColumn}" AS DATE)`;
  }
  
  return `CASE 
    WHEN EXTRACT(MONTH FROM ${dateExpr}) IN (3, 4, 5) THEN '봄'
    WHEN EXTRACT(MONTH FROM ${dateExpr}) IN (6, 7, 8) THEN '여름'
    WHEN EXTRACT(MONTH FROM ${dateExpr}) IN (9, 10, 11) THEN '가을'
    ELSE '겨울'
  END AS "${alias}"`;
}

export function generateSeasonGroupBySQL(
  tableName: string,
  dateColumn: string,
  aggregations: { column: string; func: 'COUNT' | 'SUM' | 'AVG' | 'MIN' | 'MAX'; alias: string }[] = [],
  dateFormat: 'auto' | 'YYYYMMDD' | 'ISO' = 'auto'
): string {
  const seasonCase = generateSeasonCaseSQL(dateColumn, '계절', dateFormat);
  
  const defaultAgg = aggregations.length === 0 
    ? 'COUNT(*) AS "건수"' 
    : aggregations.map(a => `${a.func}(CAST("${a.column}" AS DECIMAL)) AS "${a.alias}"`).join(', ');
  
  return `SELECT 
  ${seasonCase},
  ${defaultAgg}
FROM "${tableName}"
GROUP BY "계절"
ORDER BY CASE "계절"
  WHEN '봄' THEN 1
  WHEN '여름' THEN 2
  WHEN '가을' THEN 3
  WHEN '겨울' THEN 4
END`;
}

export function isDateColumn(columnName: string): boolean {
  const datePatterns = [
    /일시$/,
    /일자$/,
    /날짜$/,
    /시점$/,
    /시각$/,
    /date/i,
    /time/i,
    /datetime/i,
    /timestamp/i,
    /created/i,
    /updated/i,
    /at$/i,
    /출발/,
    /도착/,
    /발매/,
    /예약/,
    /결제/,
    /로그인/,
    /접속/,
    /가입/,
  ];
  
  return datePatterns.some(pattern => pattern.test(columnName));
}

export function detectDateColumns(columns: string[]): string[] {
  return columns.filter(isDateColumn);
}

export function detectDateFormat(sampleValue: string | number | null): 'YYYYMMDD' | 'ISO' | 'auto' {
  if (!sampleValue) return 'auto';
  
  const str = String(sampleValue).trim();
  
  if (/^\d{8}$/.test(str)) {
    return 'YYYYMMDD';
  }
  
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return 'ISO';
  }
  
  return 'auto';
}

export function detectDateColumnsWithFormat(
  columns: string[], 
  sampleData: any[]
): { column: string; format: 'YYYYMMDD' | 'ISO' | 'auto' }[] {
  const dateColumns = detectDateColumns(columns);
  
  return dateColumns.map(col => {
    const colIndex = columns.indexOf(col);
    let format: 'YYYYMMDD' | 'ISO' | 'auto' = 'auto';
    
    for (const row of sampleData) {
      const value = Array.isArray(row) ? row[colIndex] : row[col];
      if (value) {
        format = detectDateFormat(value);
        if (format !== 'auto') break;
      }
    }
    
    return { column: col, format };
  });
}

export function addSeasonColumn(data: any[][], columns: string[], dateColumnIndex: number): {
  data: any[][];
  columns: string[];
  seasonColumnIndex: number;
} {
  const dateColumn = columns[dateColumnIndex];
  const seasonColumnName = `${dateColumn}_계절`;
  
  const newColumns = [...columns, seasonColumnName];
  const newData = data.map(row => {
    const dateValue = row[dateColumnIndex];
    let season: Season = '봄';
    
    if (dateValue) {
      try {
        const date = new Date(dateValue);
        if (!isNaN(date.getTime())) {
          season = getSeasonFromDate(date);
        }
      } catch {
        season = '봄';
      }
    }
    
    return [...row, season];
  });
  
  return {
    data: newData,
    columns: newColumns,
    seasonColumnIndex: newColumns.length - 1,
  };
}

export function analyzeSeasonalDistribution(data: any[][], dateColumnIndex: number): {
  distribution: Record<Season, number>;
  percentages: Record<Season, number>;
  dominantSeason: Season;
  summary: string;
} {
  const distribution: Record<Season, number> = {
    '봄': 0,
    '여름': 0,
    '가을': 0,
    '겨울': 0,
  };
  
  let validCount = 0;
  
  for (const row of data) {
    const dateValue = row[dateColumnIndex];
    if (dateValue) {
      try {
        const date = new Date(dateValue);
        if (!isNaN(date.getTime())) {
          const season = getSeasonFromDate(date);
          distribution[season]++;
          validCount++;
        }
      } catch {
        // skip invalid dates
      }
    }
  }
  
  const percentages: Record<Season, number> = {
    '봄': validCount > 0 ? Math.round((distribution['봄'] / validCount) * 100 * 10) / 10 : 0,
    '여름': validCount > 0 ? Math.round((distribution['여름'] / validCount) * 100 * 10) / 10 : 0,
    '가을': validCount > 0 ? Math.round((distribution['가을'] / validCount) * 100 * 10) / 10 : 0,
    '겨울': validCount > 0 ? Math.round((distribution['겨울'] / validCount) * 100 * 10) / 10 : 0,
  };
  
  const seasons: Season[] = ['봄', '여름', '가을', '겨울'];
  const dominantSeason = seasons.reduce((a, b) => distribution[a] > distribution[b] ? a : b);
  
  const summary = `총 ${validCount.toLocaleString()}건 분석 결과: ` +
    seasons.map(s => `${s} ${distribution[s].toLocaleString()}건(${percentages[s]}%)`).join(', ') +
    `. 가장 많은 계절은 ${dominantSeason}입니다.`;
  
  return {
    distribution,
    percentages,
    dominantSeason,
    summary,
  };
}
