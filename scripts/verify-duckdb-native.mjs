import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

function installationError(error) {
  const detail = error instanceof Error ? error.message : String(error);
  return new Error(
    [
      "DuckDB native module verification failed before tests started.",
      "The dependency installation is incomplete or its install scripts were disabled.",
      "Run `npm ci` (or `npm install`) without `--ignore-scripts`, then run `npm run verify:native`.",
      `Platform: ${process.platform}/${process.arch}, Node: ${process.version}`,
      `Cause: ${detail}`,
    ].join("\n"),
    { cause: error },
  );
}

let Database;
try {
  ({ Database } = require("duckdb"));
} catch (error) {
  throw installationError(error);
}

await new Promise((resolve, reject) => {
  let database;
  try {
    database = new Database(":memory:");
  } catch (error) {
    reject(installationError(error));
    return;
  }

  database.all("SELECT 1 AS native_module_ready", (queryError, rows) => {
    database.close((closeError) => {
      if (queryError) {
        reject(installationError(queryError));
        return;
      }
      if (closeError) {
        reject(installationError(closeError));
        return;
      }
      if (rows?.[0]?.native_module_ready !== 1) {
        reject(installationError(new Error("DuckDB smoke query returned an unexpected result.")));
        return;
      }
      resolve();
    });
  });
});

console.log(`DuckDB native module verified (${process.platform}/${process.arch}, ${process.version}).`);