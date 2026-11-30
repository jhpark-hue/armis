import assert from "node:assert/strict";
import test from "node:test";
import { queryDuckDB } from "../server/duckdb-helper";
import { withGeneratedSqlExecutor } from "../server/generated-sql-executor";

test("generated SQL executes in a child with only selected datasets and a locked configuration", async () => {
  await queryDuckDB("CREATE TEMP TABLE dataset_worker_fixture AS SELECT 12.50::DECIMAL(8,2) AS amount");
  await queryDuckDB("CREATE TEMP TABLE dataset_unselected_fixture AS SELECT 5 AS amount");
  try {
    await withGeneratedSqlExecutor([{ id: "worker_fixture", duckdbPath: "dataset_worker_fixture", rowCount: 1 }], async (run) => {
      assert.deepEqual(await run("SELECT SUM(amount) AS amount FROM dataset_worker_fixture"), [{ amount: 12.5 }]);
      assert.deepEqual(await run("SELECT current_setting('enable_external_access') AS allowed"), [{ allowed: false }]);
      assert.deepEqual(await run("SELECT current_setting('lock_configuration') AS locked"), [{ locked: true }]);
      await assert.rejects(run("SELECT amount FROM dataset_unselected_fixture"), /does not exist/i);
      await assert.rejects(run("SELECT 1; SELECT 2"), /One DuckDB SELECT statement/);
      assert.equal((await queryDuckDB("SELECT amount FROM dataset_unselected_fixture"))[0].amount, 5);
    });
  } finally {
    await queryDuckDB("DROP TABLE IF EXISTS dataset_worker_fixture");
    await queryDuckDB("DROP TABLE IF EXISTS dataset_unselected_fixture");
  }
});
