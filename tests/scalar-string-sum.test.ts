import assert from "node:assert/strict";
import test from "node:test";
import Database from "duckdb";
import { executeQueryWithRetry } from "../server/query-retry-helper";

test("scalar VARCHAR SUM selects arbitrary precision integers or an exact fixed scale", async () => {
  const db = new Database.Database(":memory:");
  const query = (sql: string) => new Promise<any[]>((resolve, reject) =>
    db.all(sql, (error, rows) => error ? reject(error) : resolve(rows)));
  try {
    await query("CREATE TABLE amounts (value VARCHAR)");
    await query("INSERT INTO amounts VALUES ('9007199254740993'), ('2.000'), ('-.0'), ('bad')");
    const integer = await executeQueryWithRetry("SELECT SUM(value) AS total FROM amounts", query);
    assert.deepEqual(integer.data, [{ total: "9007199254740995" }]);
    assert.match(integer.retriedSql ?? "", /AS BIGNUM/);

    await query("INSERT INTO amounts VALUES ('0.1234'), ('-.0001')");
    const decimal = await executeQueryWithRetry("SELECT SUM(value) AS total FROM amounts", query);
    assert.deepEqual(decimal.data, [{ total: "9007199254740995.1233" }]);
    assert.match(decimal.retriedSql ?? "", /AS DECIMAL\(38,4\)/);

    await query("INSERT INTO amounts VALUES ('1e-6')");
    const unsupported = await executeQueryWithRetry("SELECT SUM(value) AS total FROM amounts", query);
    assert.equal(unsupported.success, false);
    assert.match(unsupported.error ?? "", /지수 표기/);
  } finally {
    await new Promise<void>((resolve, reject) => db.close((error) => error ? reject(error) : resolve()));
  }
});
