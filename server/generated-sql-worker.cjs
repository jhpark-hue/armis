const { readFileSync } = require("node:fs");
const Database = require("duckdb").Database;
const quote = (value) => '"' + value.replace(/"/g, '""') + '"';
const literal = (value) => "'" + value.replace(/'/g, "''") + "'";
const errorText = (error) => error instanceof Error ? error.message : String(error);

async function main() {
  const { snapshots, sql } = JSON.parse(readFileSync(0, "utf8"));
  const db = new Database(":memory:");
  const query = (statement, ...params) => new Promise((resolve, reject) => {
    db.all(statement, ...params, (error, rows) => error ? reject(error) : resolve(rows));
  });
  try {
    await query("SET memory_limit = '256MB'");
    await query("SET threads = 2");
    await query("SET temp_directory = ''");
    for (const { name, file } of snapshots) {
      await query(`CREATE TABLE ${quote(name)} AS SELECT * FROM read_parquet(${literal(file)})`);
    }
    await query("SET enable_external_access = false");
    await query("SET lock_configuration = true");
    const [parsed] = await query("SELECT json_serialize_sql(CAST(? AS VARCHAR)) AS ast", sql);
    const tree = JSON.parse(parsed.ast);
    if (tree.error || tree.statements?.length !== 1 || !tree.statements[0].node) {
      throw new Error("One DuckDB SELECT statement is required");
    }
    const rows = await query(sql);
    const result = JSON.stringify({ rows }, function (key, value) {
      const original = this[key];
      if (original instanceof Date) {
        const date = `${original.getFullYear()}-${String(original.getMonth() + 1).padStart(2, "0")}-${String(original.getDate()).padStart(2, "0")}`;
        if (!original.getHours() && !original.getMinutes() && !original.getSeconds()) return date;
        return original.toISOString().slice(0, 19).replace("T", " ");
      }
      if (typeof value !== "bigint") return value;
      return value >= Number.MIN_SAFE_INTEGER && value <= Number.MAX_SAFE_INTEGER ? Number(value) : String(value);
    });
    if (Buffer.byteLength(result) > 8 * 1024 * 1024) throw new Error("Generated SQL output exceeds 8 MiB");
    process.stdout.write(result);
  } finally {
    await new Promise((resolve, reject) => db.close((error) => error ? reject(error) : resolve()));
  }
}

main().catch((error) => {
  process.stdout.write(JSON.stringify({ error: errorText(error) }));
  process.exitCode = 1;
});
