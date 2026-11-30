import assert from "node:assert/strict";
import test from "node:test";
import {
  generateSQLFromQuestion,
  generateMultiTableSQLFromQuestion,
  SemanticMetadataUnavailableError,
  type SQLGenerationDependencies,
} from "../server/llm-query-generator";
import { computeDCATMetadata } from '../server/dcat-analyzer';
import type { ColumnBusinessMetadata, MetricDefinition } from "../shared/schema";

const datasetId = "semantic-context-dataset";
const columns = ["주문일", "상태", "매출액", "지역"];
const columnTypes = {
  주문일: { type: "datetime" as const, dateFormat: "YYYY-MM-DD" as const },
  상태: { type: "categorical" as const },
  매출액: { type: "numeric" as const },
  지역: { type: "categorical" as const },
};

const metricDefinitions = [{
  id: "metric-net-sales",
  datasetId,
  name: "net_sales",
  displayName: "공헌이익",
  description: "취소되지 않은 주문의 순매출",
  sqlExpression: `SUM(TRY_CAST("매출액" AS DOUBLE))`,
  aggregationType: "sum",
  filters: `"상태" <> '취소완료'`,
  dimensions: ["지역"],
  keywords: ["마진"],
  constraints: null,
  isActive: true,
  createdAt: new Date("2026-01-01"),
  updatedAt: new Date("2026-01-01"),
}] satisfies MetricDefinition[];

const columnBusinessMetadata = [{
  id: "column-status",
  datasetId,
  columnName: "상태",
  businessDescription: "주문의 실제 처리 상태",
  aggregationHint: "none",
  isPrimaryKey: false,
  isMeasure: false,
  isDimension: true,
  aliases: ["주문 상태"],
  allowedValues: ["결제완료", "취소완료"],
  exampleValues: ["결제완료"],
  createdAt: new Date("2026-01-01"),
  updatedAt: new Date("2026-01-01"),
}] satisfies ColumnBusinessMetadata[];

function dependencies(generateChat: SQLGenerationDependencies["generateChat"]): SQLGenerationDependencies {
  return {
    getMetricDefinitions: async (requestedDatasetId) => {
      assert.equal(requestedDatasetId, datasetId);
      return metricDefinitions;
    },
    getColumnBusinessMetadata: async (requestedDatasetId) => {
      assert.equal(requestedDatasetId, datasetId);
      return columnBusinessMetadata;
    },
    matchColumns: async () => ({
      candidates: columns.map((column) => ({
        column,
        similarity: 1,
        matchedTerm: column,
      })),
      method: "keyword",
      processingTime: 0,
    }),
    getSQLGenerationModel: async () => "semantic-context-test-model",
    generateChat,
  };
}

test("simple aggregate fast path reads dataset semantics without calling the model", async () => {
  let modelCalls = 0;
  const result = await generateSQLFromQuestion(
    "전체 주문 건수는?",
    "orders",
    columns,
    [],
    columnTypes,
    datasetId,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    dependencies(async () => {
      modelCalls += 1;
      throw new Error("simple aggregate must not call the model");
    }),
  );

  assert.equal(modelCalls, 0);
  assert.match(result?.sql ?? "", /COUNT\(\*\)/);
  assert.match(result?.sql ?? "", /"orders"/);
});

test("complex model path carries stored date, allowed values, and metric expression into final messages", async () => {
  let capturedMessages: Array<{ role: string; content: string }> | undefined;
  const result = await generateSQLFromQuestion(
    "월별로 결제완료 주문의 순매출 추세와 지역별 차이를 비교해줘",
    "orders",
    columns,
    [{ 주문일: "2026-09-01", 상태: "결제완료", 매출액: "12500", 지역: "서울" }],
    columnTypes,
    datasetId,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    dependencies(async (options) => {
      capturedMessages = options.messages;
      return JSON.stringify({
        sql: `SELECT DATE_TRUNC('month', TRY_CAST("주문일" AS DATE)) AS "월", "지역", SUM(TRY_CAST("매출액" AS DOUBLE)) AS "순매출" FROM "orders" WHERE "상태" = '결제완료' GROUP BY 1, 2`,
        description: "월별 지역별 순매출",
        visualizable: true,
        chartType: "line",
      });
    }),
  );

  assert.ok(result);
  assert.ok(capturedMessages);
  const finalMessageText = capturedMessages.map((message) => message.content).join("\n");
  assert.match(finalMessageText, /TRY_CAST\("주문일" AS DATE\)/);
  assert.match(finalMessageText, /허용·관측값="결제완료", "취소완료"/);
  assert.match(finalMessageText, /SQL 식=SUM\(TRY_CAST\("매출액" AS DOUBLE\)\)/);
});

test("semantic metadata repository failure stops generation and emits a structured error", async () => {
  let modelCalls = 0;
  const logLines: string[] = [];
  const originalConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    logLines.push(args.map(String).join(" "));
  };

  try {
    await assert.rejects(
      generateSQLFromQuestion(
        "전체 주문 건수는?",
        "orders",
        columns,
        [],
        columnTypes,
        datasetId,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        {
          ...dependencies(async () => {
            modelCalls += 1;
            throw new Error("model must not run");
          }),
          getMetricDefinitions: async () => {
            throw new Error("repository unavailable");
          },
        },
      ),
      (error: unknown) => {
        assert.ok(error instanceof SemanticMetadataUnavailableError);
        assert.equal(error.code, "SEMANTIC_METADATA_UNAVAILABLE");
        assert.equal(error.datasetId, datasetId);
        assert.deepEqual(error.failedSources, ["metric_definitions"]);
        return true;
      },
    );
  } finally {
    console.error = originalConsoleError;
  }

  assert.equal(modelCalls, 0);
  assert.equal(logLines.length, 1);
  assert.deepEqual(JSON.parse(logLines[0]), {
    event: "semantic_metadata_load_failed",
    code: "SEMANTIC_METADATA_UNAVAILABLE",
    datasetId,
    failedSources: ["metric_definitions"],
  });
});

test("successful empty semantic metadata lookup still allows generation", async () => {
  let modelCalls = 0;
  const result = await generateSQLFromQuestion(
    "지역별 주문 상태를 자세히 비교해줘",
    "orders",
    columns,
    [],
    columnTypes,
    datasetId,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    {
      ...dependencies(async () => {
        modelCalls += 1;
        return JSON.stringify({
          sql: `SELECT "지역", "상태", COUNT(*) AS "주문수" FROM "orders" GROUP BY 1, 2`,
          description: "지역별 주문 상태",
          visualizable: true,
          chartType: "bar",
        });
      }),
      getMetricDefinitions: async () => [],
      getColumnBusinessMetadata: async () => [],
    },
  );

  assert.equal(modelCalls, 1);
  assert.ok(result);
});
const joinDatasets = [
  { id: datasetId, name: "orders", tableName: "orders", columns, columnTypes, dataPreview: [] },
  { id: "regions", name: "regions", tableName: "regions", columns: ["지역"], dataPreview: [] },
].map((dataset) => ({
  ...dataset,
  dcatMetadata: computeDCATMetadata(dataset.dataPreview, dataset.columns, dataset.columnTypes ?? {}, "fixture.csv", dataset.name),
}));

test("JOIN generation incorporates each dataset's semantics and permits empty metadata", async () => {
  const deps = dependencies(async ({ messages }) => {
    const prompt = messages[0].content;
    assert.equal(typeof prompt, "string");
    assert.match(String(prompt), /취소되지 않은 주문의 순매출/);
    assert.match(String(prompt), /행정 구역 코드/);
    return JSON.stringify({ sql: 'SELECT a."지역" FROM "orders" a JOIN "regions" b USING ("지역")' });
  });
  deps.getMetricDefinitions = async (id) => id === datasetId ? metricDefinitions : [];
  deps.getColumnBusinessMetadata = async (id) => id === datasetId
    ? columnBusinessMetadata
    : [{ ...columnBusinessMetadata[0], datasetId: id, columnName: "지역", businessDescription: "행정 구역 코드" }];
  assert.match((await generateMultiTableSQLFromQuestion("지역별 주문", joinDatasets, deps))?.sql ?? "", /JOIN/);
});

test("JOIN generation stops before any model call when a secondary dataset fails to load", async () => {
  let modelCalls = 0;
  const deps = dependencies(async () => {
    modelCalls++;
    return "";
  });
  deps.getMetricDefinitions = async () => [];
  deps.getColumnBusinessMetadata = async (id) => {
    if (id === "regions") throw new Error("metadata store unavailable");
    return [];
  };
  await assert.rejects(
    generateMultiTableSQLFromQuestion("지역별 주문", joinDatasets, deps),
    (error: unknown) => error instanceof SemanticMetadataUnavailableError
      && error.datasetId === "regions"
      && error.failedSources.includes("column_business_metadata"),
  );
  assert.equal(modelCalls, 0);
});
