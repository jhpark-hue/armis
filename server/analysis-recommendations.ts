import { createHash } from "node:crypto";
import type { AnalysisDataset } from "@shared/schema";

type Operation = "count" | "group-count" | "average" | "sum" | "period-count" | "period-group-count" | "period-sum" | "period-activity";

function quoteIdentifier(value: string) {
  return '"' + value.replace(/"/g, '""') + '"';
}

function periodColumn(columns: string[], typeOf: (column: string) => string) {
  const date = columns.find((column) => /^(date|datetime|timestamp)$/.test(typeOf(column)) ||
    /(?:일자|날짜|일시|접수일|검진일|운행일)$|(?:^|_)(?:date|dt|datetime|timestamp)$/i.test(column));
  if (date) {
    const raw = `trim(CAST(${quoteIdentifier(date)} AS VARCHAR))`;
    return {
      expression: `CASE
        WHEN regexp_full_match(${raw}, '[0-9]{8}') THEN CAST(try_strptime(${raw}, '%Y%m%d') AS DATE)
        WHEN regexp_full_match(${raw}, '[0-9]{4}-[0-9]{2}-[0-9]{2}([ T].*)?') THEN TRY_CAST(left(${raw}, 10) AS DATE)
        END`,
      yearOnly: false,
    };
  }
  const year = columns.find((column) => /(?:연도|년도)$|(?:^|_)year$/i.test(column));
  if (!year) return undefined;
  const raw = `trim(CAST(${quoteIdentifier(year)} AS VARCHAR))`;
  return {
    expression: `CASE WHEN regexp_full_match(${raw}, '[0-9]{4}') THEN CAST(try_strptime(${raw}, '%Y') AS DATE) END`,
    yearOnly: true,
  };
}

export function recommendationPlans(dataset: AnalysisDataset) {
  const metadata = dataset.dcatMetadata as { metadataVersion?: string } | null;
  const table = dataset.duckdbPath;
  if (!table || !dataset.helpEnabled || !dataset.columns.length ||
      ![`dataset_${dataset.id}`, `dataset_${dataset.id.replace(/-/g, "_")}`].includes(table)) return [];
  const from = quoteIdentifier(table);
  const types = (dataset.columnTypes ?? {}) as Record<string, string | { type?: string }>;
  const typeOf = (column: string) => {
    const type = types[column];
    return (typeof type === "string" ? type : type?.type)?.toLowerCase() ?? "";
  };
  const numeric = dataset.columns.find((column) => ["numeric", "number", "integer", "float", "double", "decimal"].includes(typeOf(column)));
  const group = dataset.columns.find((column) => ["categorical", "category", "string"].includes(typeOf(column)));
  const period = periodColumn(dataset.columns, typeOf);
  const periodGroup = dataset.columns.find((column) => /(?:건강구분|재판매구분|상태|분류|유형)$/u.test(column));
  const metrics = dataset.columns.filter((column) => /^(?:sales|refund)$|(?:건수|수량|금액)$/i.test(column)).slice(0, 2);
  const version = JSON.stringify([dataset.id, dataset.name, table, dataset.columns, types, dataset.rowCount, metadata?.metadataVersion]);
  const build = (operation: Operation, category: string, question: string, sql: string, column?: string) => ({
    operation, category, question, sql,
    id: createHash("sha256").update(JSON.stringify([1, version, operation, column])).digest("hex"),
  });
  const plans = [
    build("count", "기본 통계", `${dataset.name}의 전체 행 수는 몇 건인가요?`, `SELECT COUNT(*) AS count FROM ${from}`),
  ];
  if (group) {
    const column = quoteIdentifier(group);
    plans.push(build("group-count", "그룹별 집계", `${dataset.name}에서 ${group}별 행 수 상위 20개를 보여 주세요.`,
      `SELECT ${column} AS category, COUNT(*) AS count FROM ${from} GROUP BY 1 ORDER BY 2 DESC, 1 ASC NULLS LAST LIMIT 20`, group));
  }
  if (numeric) {
    const value = `TRY_CAST(${quoteIdentifier(numeric)} AS DOUBLE)`;
    plans.push(build("average", "기본 통계", `${dataset.name}에서 유효한 ${numeric} 값의 평균을 구해 주세요.`,
      `SELECT AVG(${value}) AS average, COUNT(*) AS valid_count FROM ${from} WHERE isfinite(${value})`, numeric));
  }
  const countWindow = (expression: string, format: string) => `strftime(${expression}, '${format}')`;
  if (period) {
    const intervals = period.yearOnly
      ? [{ label: "연도별", format: "%Y", max: 100 }]
      : [{ label: "월별", format: "%Y-%m", max: 120 }, { label: "일별", format: "%Y-%m-%d", max: 366 }];
    for (const { label, format, max } of intervals) {
      const key = countWindow(period.expression, format);
      plans.push(build("period-count", "기간별 집계", `${dataset.name}의 ${label} 건수는 얼마인가요? (최근 최대 ${max}개 기간)`,
        `SELECT ${key} AS period, COUNT(*) AS count FROM ${from} WHERE ${period.expression} IS NOT NULL
         GROUP BY 1 ORDER BY 1 DESC LIMIT ${max}`, format));
    }
    if (!period.yearOnly) {
      plans.push(build("period-activity", "주요 지표",
        `${dataset.name}의 월별 일평균·최대 건수는 얼마인가요? (기록이 있는 날짜 기준, 최근 최대 120개월)`,
        `WITH daily AS (
          SELECT ${period.expression} AS day, COUNT(*) AS count FROM ${from}
          WHERE ${period.expression} IS NOT NULL GROUP BY 1
        )
        SELECT strftime(day, '%Y-%m') AS period, COUNT(*) AS active_days, AVG(count) AS daily_average,
               MAX(count) AS daily_max FROM daily GROUP BY 1 ORDER BY 1 DESC LIMIT 120`));
    }
    if (periodGroup && period.yearOnly) {
      const category = `NULLIF(NULLIF(trim(CAST(${quoteIdentifier(periodGroup)} AS VARCHAR)), ''), '-')`;
      const key = countWindow(period.expression, "%Y");
      plans.push(build("period-group-count", "기간별 집계", `${dataset.name}의 연도별 ${periodGroup} 분포를 보여 주세요. (미기재 제외, 최대 500개 조합)`,
        `SELECT ${key} AS period, ${category} AS category, COUNT(*) AS count FROM ${from}
         WHERE ${period.expression} IS NOT NULL AND ${category} IS NOT NULL
         GROUP BY 1, 2 ORDER BY 1 DESC, 3 DESC, 2 ASC LIMIT 500`, periodGroup));
    }
  }
  for (const metric of metrics) {
    const value = `TRY_CAST(${quoteIdentifier(metric)} AS DOUBLE)`;
    plans.push(build("sum", "주요 지표", `${dataset.name}의 유효한 ${metric} 합계는 얼마인가요?`,
      `SELECT SUM(${value}) AS total, COUNT(*) AS valid_count FROM ${from} WHERE isfinite(${value}) HAVING COUNT(*) > 0`, metric));
    if (period && !period.yearOnly) {
      const key = countWindow(period.expression, "%Y-%m-%d");
      plans.push(build("period-sum", "주요 지표", `${dataset.name}의 일별 ${metric} 합계를 보여 주세요. (최근 최대 366일)`,
        `SELECT ${key} AS period, SUM(${value}) AS total, COUNT(*) AS valid_count FROM ${from}
         WHERE ${period.expression} IS NOT NULL AND isfinite(${value})
         GROUP BY 1 ORDER BY 1 DESC LIMIT 366`, metric));
    }
  }
  return plans;
}
