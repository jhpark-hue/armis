import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import express from "express";
import {
  registerSqlEvaluatorRoutes,
  type SqlEvaluatorRouteDependencies,
} from "../server/routes/sql-evaluator";

const datasetId = "sql-evaluator-contract-dataset";
const columnTypes = {
  주문일: { type: "datetime", dateFormat: "YYYY-MM-DD" },
  상태: { type: "categorical" },
  매출액: { type: "numeric" },
  지역: { type: "categorical" },
};
const dataset = {
  id: datasetId,
  duckdbPath: "contract_orders",
  columns: ["주문일", "상태", "매출액", "지역"],
  columnTypes,
  columnMappings: { 매출: "매출액" },
};

async function postTestCase(
  question: string,
  generatedSql: string,
  goldSql = generatedSql,
): Promise<{ response: Response; generatorArgs: unknown[][]; requestedDatasetIds: string[] }> {
  const generatorArgs: unknown[][] = [];
  const requestedDatasetIds: string[] = [];
  const dependencies: SqlEvaluatorRouteDependencies = {
    getAnalysisDataset: async (requestedDatasetId: string) => {
      requestedDatasetIds.push(requestedDatasetId);
      return dataset as never;
    },
    generateSQLFromQuestion: async (...args: unknown[]) => {
      generatorArgs.push(args);
      return {
        sql: generatedSql,
        description: "계약 테스트 SQL",
        visualizable: false,
      } as never;
    },
    validateSQL: () => ({
      valid: true,
      warnings: [],
      metrics: {
        hasLimit: false,
        estimatedComplexity: "low",
        subqueryDepth: 0,
        joinCount: 0,
      },
    }),
    queryDuckDB: async () => [{ result: "same" }] as never,
  };

  const app = express();
  app.use(express.json());
  registerSqlEvaluatorRoutes(app, dependencies);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });

  try {
    const { port } = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${port}/api/sql-eval/test-case`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        question,
        goldSql,
        datasetId,
      }),
    });
    return { response, generatorArgs, requestedDatasetIds };
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => error ? reject(error) : resolve()),
    );
  }
}

function assertDatasetSemanticsReachedGenerator(generatorArgs: unknown[][]): void {
  assert.equal(generatorArgs.length, 1);
  const args = generatorArgs[0];
  assert.equal(args[1], dataset.duckdbPath);
  assert.deepEqual(args[2], dataset.columns);
  assert.deepEqual(args[4], columnTypes);
  assert.equal(args[5], datasetId);
  assert.deepEqual(args[9], dataset.columnMappings);
}

test("SQL evaluation HTTP endpoint forwards dataset semantics for a fast aggregate", async () => {
  const generatedSql = `SELECT COUNT(*) AS result FROM "contract_orders"`;
  const { response, generatorArgs, requestedDatasetIds } = await postTestCase(
    "전체 주문 건수는?",
    generatedSql,
  );

  assert.equal(response.status, 200);
  assert.deepEqual(requestedDatasetIds, [datasetId]);
  assertDatasetSemanticsReachedGenerator(generatorArgs);
  const body = await response.json() as Record<string, unknown>;
  assert.equal(body.generatedSql, generatedSql);
  assert.equal(body.isValidSql, true);
  assert.equal(body.isPassed, true);
});

test("SQL evaluation HTTP endpoint forwards dataset semantics for a complex question", async () => {
  const generatedSql = `SELECT "지역", SUM("매출액") AS result FROM "contract_orders" WHERE "상태" = '결제완료' GROUP BY "지역"`;
  const { response, generatorArgs, requestedDatasetIds } = await postTestCase(
    "월별 결제완료 주문의 순매출 추세와 지역별 차이를 비교해줘",
    generatedSql,
  );

  assert.equal(response.status, 200);
  assert.deepEqual(requestedDatasetIds, [datasetId]);
  assertDatasetSemanticsReachedGenerator(generatorArgs);
  const body = await response.json() as Record<string, unknown>;
  assert.equal(body.generatedSql, generatedSql);
  assert.equal(body.isValidSql, true);
  assert.equal(body.isPassed, true);
});

test("SQL evaluation rejects a different metric even when its value and alias match", async () => {
  const generatedSql = `SELECT SUM("매출액") AS result FROM "contract_orders"`;
  const goldSql = `SELECT COUNT(*) AS result FROM "contract_orders"`;
  const { response } = await postTestCase("전체 주문 건수는?", generatedSql, goldSql);
  assert.equal(response.status, 200);
  const body = await response.json() as Record<string, unknown>;
  assert.equal(body.isPassed, false);
});

test("SQL evaluation rejects a different source column even when aggregate, value, and alias match", async () => {
  const generatedSql = `SELECT SUM("지역") AS result FROM "contract_orders"`;
  const goldSql = `SELECT SUM("매출액") AS result FROM "contract_orders"`;
  const { response } = await postTestCase("전체 매출액은?", generatedSql, goldSql);
  assert.equal(response.status, 200);
  const body = await response.json() as Record<string, unknown>;
  assert.equal(body.isPassed, false);
});

test("SQL evaluation rejects different nested arithmetic when the value and alias match", async () => {
  const generatedSql = `SELECT SUM("매출액" + "지역") AS result FROM "contract_orders"`;
  const goldSql = `SELECT SUM("매출액" - "지역") AS result FROM "contract_orders"`;
  const { response } = await postTestCase("두 열을 조합한 지표는?", generatedSql, goldSql);
  assert.equal(response.status, 200);
  const body = await response.json() as Record<string, unknown>;
  assert.equal(body.isPassed, false);
});

test("SQL evaluation rejects a different filter or relation when rows match", async () => {
  const filterResponse = await postTestCase(
    "결제완료 주문 건수는?",
    `SELECT COUNT(*) AS result FROM "contract_orders" WHERE "상태" = '대기'`,
    `SELECT COUNT(*) AS result FROM "contract_orders" WHERE "상태" = '결제완료'`,
  );
  assert.equal(filterResponse.response.status, 200);
  assert.equal((await filterResponse.response.json() as Record<string, unknown>).isPassed, false);

  const relationResponse = await postTestCase(
    "전체 매출액은?",
    `SELECT SUM("매출액") AS result FROM "wrong_orders"`,
    `SELECT SUM("매출액") AS result FROM "contract_orders"`,
  );
  assert.equal(relationResponse.response.status, 200);
  assert.equal((await relationResponse.response.json() as Record<string, unknown>).isPassed, false);
});

test("SQL evaluation batch run preserves shared dataset semantics and stores aggregates", async () => {
  const generatorArgs: unknown[][] = [];
  const requestedDatasetIds: string[] = [];
  const savedRuns: Record<string, unknown>[] = [];
  const cases = [
    {
      id: "batch-case-1",
      question: "전체 주문 건수는?",
      goldSql: `SELECT 'same' AS result`,
      datasetId,
      isActive: true,
      difficulty: "easy",
      category: "aggregate",
    },
    {
      id: "batch-case-2",
      question: "결제완료 주문 건수는?",
      goldSql: `SELECT COUNT(*) AS result FROM "contract_orders" WHERE "상태" = '결제완료'`,
      datasetId,
      isActive: true,
      difficulty: "medium",
      category: "filter",
    },
  ];
  const dependencies: SqlEvaluatorRouteDependencies = {
    getSqlEvalCases: async () => cases as never,
    getAnalysisDataset: async (requestedDatasetId: string) => {
      requestedDatasetIds.push(requestedDatasetId);
      return dataset as never;
    },
    generateSQLFromQuestion: async (...args: unknown[]) => {
      generatorArgs.push(args);
      return {
        sql: String(args[0]).includes("결제완료")
          ? `SELECT COUNT(*) AS result FROM "contract_orders" WHERE "상태" = '대기'`
          : `SELECT 'same' AS result`,
        description: "일괄 계약 테스트 SQL",
        visualizable: false,
      } as never;
    },
    validateSQL: () => ({
      valid: true,
      warnings: [],
      metrics: {
        hasLimit: false,
        estimatedComplexity: "low",
        subqueryDepth: 0,
        joinCount: 0,
      },
    }),
    queryDuckDB: async () => [{ result: "same" }] as never,
    createSqlEvalRun: async (run) => {
      savedRuns.push(run as Record<string, unknown>);
      return { id: "batch-run-1", ...run } as never;
    },
  };

  const app = express();
  app.use(express.json());
  registerSqlEvaluatorRoutes(app, dependencies);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });

  try {
    const { port } = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${port}/api/sql-eval/run`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "공유 데이터셋 일괄 실행" }),
    });

    assert.equal(response.status, 200);
    assert.deepEqual(requestedDatasetIds, [datasetId]);
    assert.equal(generatorArgs.length, cases.length);
    for (const args of generatorArgs) {
      assert.deepEqual(args[4], columnTypes);
      assert.equal(args[5], datasetId);
    }
    assert.equal(savedRuns.length, 1);
    assert.deepEqual(
      {
        totalCases: savedRuns[0].totalCases,
        passedCases: savedRuns[0].passedCases,
        validSqlCases: savedRuns[0].validSqlCases,
        exScore: savedRuns[0].exScore,
        validSqlPct: savedRuns[0].validSqlPct,
      },
      {
        totalCases: 2,
        passedCases: 1,
        validSqlCases: 2,
        exScore: 50,
        validSqlPct: 100,
      },
    );
    assert.equal((savedRuns[0].caseResults as unknown[]).length, 2);
    const body = await response.json() as Record<string, unknown>;
    assert.equal(body.id, "batch-run-1");
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => error ? reject(error) : resolve()),
    );
  }
});
