import assert from "node:assert/strict";
import test from "node:test";
import Database from "duckdb";
import type { AnalysisDataset } from "../shared/schema";
import { recommendationPlans } from "../server/analysis-recommendations";

const dataset = {
  id: "fixture",
  name: "거래표",
  columns: ["지역", '결제"금액'],
  columnTypes: { 지역: "categorical", '결제"금액': { type: "numeric" } },
  rowCount: 3,
  duckdbPath: "dataset_fixture",
  helpEnabled: true,
  dcatMetadata: { metadataVersion: "v1" },
} as AnalysisDataset;

test("each recommendation binds to an executable query and preserves dataset revision", async () => {
  const db = new Database.Database(":memory:");
  const query = (sql: string) => new Promise<Record<string, unknown>[]>((resolve, reject) =>
    db.all(sql, (error, rows) => error ? reject(error) : resolve(rows)));
  try {
    await query('CREATE TABLE dataset_fixture ("지역" VARCHAR, "결제""금액" VARCHAR)');
    await query(`INSERT INTO dataset_fixture VALUES ('북', '12.5'), ('북', 'bad'), ('남', 'Infinity')`);
    const plans = recommendationPlans(dataset);
    assert.equal(plans.length, 4);
    const answers = await Promise.all(plans.map(({ sql }) => query(sql)));
    assert.deepEqual(answers, [
      [{ count: BigInt(3) }],
      [{ category: "북", count: BigInt(2) }, { category: "남", count: BigInt(1) }],
      [{ average: 12.5, valid_count: BigInt(1) }],
      [{ total: 12.5, valid_count: BigInt(1) }],
    ]);
    assert.ok(recommendationPlans({ ...dataset, dcatMetadata: { metadataVersion: "v2" } })
      .every((nextPlan) => !plans.some(({ id }) => id === nextPlan.id)));
    assert.deepEqual(recommendationPlans({ ...dataset, duckdbPath: "other_relation" }), []);
  } finally {
    await new Promise<void>((resolve, reject) => db.close((error) => error ? reject(error) : resolve()));
  }
});

test("period recommendations parse real dates and exclude missing dates and invalid metrics", async () => {
  const db = new Database.Database(":memory:");
  const query = (sql: string) => new Promise<Record<string, unknown>[]>((resolve, reject) =>
    db.all(sql, (error, rows) => error ? reject(error) : resolve(rows)));
  try {
    await query("CREATE TABLE dataset_fixture (ZRUN_DT VARCHAR, SALES VARCHAR)");
    await query("INSERT INTO dataset_fixture VALUES ('20250201','2'), ('2025-02-01 08:00:00','3'), ('20250203','Infinity'), ('20250230','7')");
    const plans = recommendationPlans({ ...dataset, columns: ["ZRUN_DT", "SALES"], columnTypes: {} });
    const plan = (operation: string, fragment = "") => plans.find((p) => p.operation === operation && p.question.includes(fragment))!;
    assert.deepEqual(await query(plan("period-count", "월별").sql), [{ period: "2025-02", count: BigInt(3) }]);
    assert.deepEqual(await query(plan("period-activity").sql), [{ period: "2025-02", active_days: BigInt(2), daily_average: 1.5, daily_max: BigInt(2) }]);
    assert.deepEqual(await query(plan("period-sum").sql), [{ period: "2025-02-01", total: 5, valid_count: BigInt(2) }]);
  } finally {
    await new Promise<void>((resolve, reject) => db.close((error) => error ? reject(error) : resolve()));
  }
});
