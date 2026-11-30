import { spawn } from "node:child_process";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { queryDuckDB } from "./duckdb-helper";

type Source = { id: string; duckdbPath: string | null; rowCount: number };
type Snapshot = { name: string; file: string };
const maxRows = 1_000_000;
const maxBytes = 128 * 1024 * 1024;
const maxOutputBytes = 8 * 1024 * 1024;
const quote = (value: string) => '"' + value.replace(/"/g, '""') + '"';
const literal = (value: string) => "'" + value.replace(/'/g, "''") + "'";
let active = 0;

function runWorker(directory: string, snapshots: Snapshot[], sql: string): Promise<Record<string, unknown>[]> {
  return new Promise((resolveResult, reject) => {
    const child = spawn(process.execPath, ["--max-old-space-size=128", resolve("server/generated-sql-worker.cjs")], {
      cwd: directory,
      env: process.platform === "win32" ? { SystemRoot: process.env.SystemRoot } : {},
      stdio: ["pipe", "pipe", "ignore"],
      windowsHide: true,
    });
    const chunks: Buffer[] = [];
    let bytes = 0;
    let failure: Error | undefined;
    const terminate = (error: Error) => {
      failure ??= error;
      child.kill("SIGKILL");
    };
    const deadline = setTimeout(() => terminate(new Error("Generated SQL exceeded its 15-second execution limit")), 15_000);
    child.stdout.on("data", (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > maxOutputBytes) terminate(new Error("Generated SQL output exceeds 8 MiB"));
      else chunks.push(chunk);
    });
    child.once("error", (error) => { failure ??= error; });
    child.stdin.on("error", (error) => { failure ??= error; });
    child.once("close", (code) => {
      clearTimeout(deadline);
      if (failure) return reject(failure);
      try {
        const response = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (code !== 0 || !Array.isArray(response.rows)) {
          throw new Error(typeof response.error === "string" ? response.error : "Generated SQL worker failed");
        }
        resolveResult(response.rows);
      } catch (error) {
        reject(error);
      }
    });
    child.stdin.end(JSON.stringify({ snapshots, sql }));
  });
}

export async function withGeneratedSqlExecutor<T>(
  sources: Source[],
  execute: (query: (sql: string) => Promise<Record<string, unknown>[]>) => Promise<T>,
): Promise<T> {
  if (!sources.length) throw new Error("No selected datasets for generated SQL");
  if (sources.reduce((count, source) => count + source.rowCount, 0) > maxRows) {
    throw new Error("선택된 데이터셋이 생성 SQL 실행 한도인 100만 행을 초과합니다.");
  }
  if (active >= 2) throw new Error("동시에 실행 중인 분석이 많습니다. 잠시 후 다시 시도해 주세요.");
  active += 1;
  let directory: string | undefined;
  try {
    directory = await mkdtemp(join(tmpdir(), "armis-sql-"));
    const snapshots: Snapshot[] = [];
    let size = 0;
    let rows = 0;
    for (const source of sources) {
      const defaultName = `dataset_${source.id}`;
      const name = source.duckdbPath || defaultName;
      if (![defaultName, defaultName.replace(/-/g, "_")].includes(name)) {
        throw new Error("선택된 데이터셋의 테이블을 확인할 수 없습니다.");
      }
      const [info] = await queryDuckDB(`SELECT COUNT(*) AS count FROM ${quote(name)}`);
      rows += Number(info.count);
      if (rows > maxRows) throw new Error("선택된 데이터셋이 생성 SQL 실행 한도인 100만 행을 초과합니다.");
      const file = join(directory, `${snapshots.length}.parquet`);
      await queryDuckDB(`COPY (SELECT * FROM ${quote(name)} LIMIT ${maxRows + 1}) TO ${literal(file)} (FORMAT PARQUET)`);
      size += (await stat(file)).size;
      if (size > maxBytes) throw new Error("선택된 데이터셋의 실행 사본이 128 MiB를 초과합니다.");
      snapshots.push({ name, file });
    }
    const sandboxDirectory = directory;
    return await execute((sql) => runWorker(sandboxDirectory, snapshots, sql));
  } finally {
    active -= 1;
    if (directory) await rm(directory, { recursive: true, force: true });
  }
}
