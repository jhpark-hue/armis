import assert from "node:assert/strict";
import test from "node:test";
import Database from "duckdb";
import { sqlResultsMatch, sqlResultsMatchWithDuckDbAst } from "../server/sql-result-contract";

const same = [{ result: 1 }];

test("SQL result contract accepts aliases but rejects different aggregate and source semantics", () => {
  assert.equal(sqlResultsMatch(
    [{ alias_b: 1 }], [{ alias_a: 1 }],
    "SELECT COUNT(*) AS alias_b FROM transactions",
    "SELECT COUNT(*) AS alias_a FROM transactions",
  ), true);
  assert.equal(sqlResultsMatch(
    same, same,
    "SELECT SUM(cost) AS result FROM transactions",
    "SELECT SUM(revenue) AS result FROM transactions",
  ), false);
  assert.equal(sqlResultsMatch(
    same, same,
    "SELECT SUM(amount) AS result FROM transactions",
    "SELECT COUNT(amount) AS result FROM transactions",
  ), false);
  assert.equal(sqlResultsMatch(
    [{ a: 1, b: 1 }], [{ a: 1, b: 1 }],
    "SELECT SUM(amount) AS a, COUNT(*) AS b FROM transactions",
    "SELECT COUNT(*) AS a, SUM(amount) AS b FROM transactions",
  ), false);
});

test("SQL result contract distinguishes rates and nested arithmetic with identical values", () => {
  assert.equal(sqlResultsMatch(
    same, same,
    "SELECT SUM(amount) / NULLIF(SUM(amount), 0) AS result FROM transactions",
    "SELECT SUM(amount) AS result FROM transactions",
  ), false);
  assert.equal(sqlResultsMatch(
    same, same,
    "SELECT COUNT(*) / NULLIF(COUNT(*), 0) AS result FROM transactions",
    "SELECT COUNT(*) AS result FROM transactions",
  ), false);
  assert.equal(sqlResultsMatch(
    same, same,
    "SELECT SUM(a + b) AS result FROM transactions",
    "SELECT SUM(a - b) AS result FROM transactions",
  ), false);
  assert.equal(sqlResultsMatch(
    same, same,
    "SELECT 100 * (SUM(a) / SUM(b)) AS result FROM transactions",
    "SELECT 100 * (SUM(a) + SUM(b)) AS result FROM transactions",
  ), false);
  assert.equal(sqlResultsMatch(
    same, same,
    "SELECT SUM(a - b) AS result FROM transactions",
    "SELECT SUM(b - a) AS result FROM transactions",
  ), false);
  assert.equal(sqlResultsMatch(
    same, same,
    "SELECT SUM(a / b) AS result FROM transactions",
    "SELECT SUM(b / a) AS result FROM transactions",
  ), false);
});

test("SQL result contract rejects alias-based count equivalence and hidden CTE lineage", () => {
  assert.equal(sqlResultsMatch(
    [{ count_2023: 4 }], [{ count_2023: 4 }],
    "SELECT COUNT(*) FILTER (WHERE year=2023) AS count_2023 FROM transactions",
    "SELECT MAX(CASE WHEN year=2023 THEN record_count END) AS count_2023 FROM monthly",
  ), false);
  assert.equal(sqlResultsMatch(
    same, same,
    "WITH metric AS (SELECT SUM(cost) AS result FROM transactions) SELECT result FROM metric",
    "WITH metric AS (SELECT SUM(revenue) AS result FROM transactions) SELECT result FROM metric",
  ), false);
});

test("SQL result contract rejects different relations and filters despite identical rows", () => {
  assert.equal(sqlResultsMatch(
    same, same,
    "SELECT COUNT(*) AS result FROM transactions WHERE status='pending'",
    "SELECT COUNT(*) AS result FROM transactions WHERE status='complete'",
  ), false);
  assert.equal(sqlResultsMatch(
    same, same,
    "SELECT COUNT(*) AS result FROM transactions WHERE region='east'",
    "SELECT COUNT(*) AS result FROM transactions WHERE status='east'",
  ), false);
  assert.equal(sqlResultsMatch(
    same, same,
    "SELECT SUM(amount) AS result FROM source_a",
    "SELECT SUM(amount) AS result FROM source_b",
  ), false);
});
test("DuckDB AST preserves DISTINCT, set operations, and nested lineage while allowing output aliases", async () => {
  const db = new Database.Database(":memory:");
  const parse = (sql: string) => new Promise<string>((resolve, reject) => {
    db.all("SELECT json_serialize_sql(CAST(? AS VARCHAR)) AS ast", sql, (error, rows) => {
      if (error) reject(error);
      else resolve(rows[0].ast);
    });
  });
  const match = (candidate: string, gold: string) => sqlResultsMatchWithDuckDbAst(same, same, candidate, gold, parse);
  try {
    const expected = "SELECT DISTINCT x AS a FROM (SELECT x FROM t WHERE valid) src UNION SELECT x AS a FROM t";
    assert.equal(await match(
      "-- source annotation\nSELECT DISTINCT x AS b FROM (SELECT x FROM t WHERE valid) src UNION SELECT x AS c FROM t",
      expected,
    ), true);
    assert.equal(await match(expected.replace("SELECT DISTINCT", "SELECT"), expected), false);
    assert.equal(await match(expected.replace("WHERE valid", "WHERE visible"), expected), false);
    assert.equal(await match(expected.replace("UNION SELECT", "UNION ALL SELECT"), expected), false);
    assert.equal(await match(expected.replace("SELECT x AS a FROM t", "SELECT y AS a FROM t"), expected), false);
  } finally {
    await new Promise<void>((resolve, reject) => db.close((error) => error ? reject(error) : resolve()));
  }
});
