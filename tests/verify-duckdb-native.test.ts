import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

function runVerificationWithDuckdbModule(moduleSource: string) {
  const temporaryDirectory = mkdtempSync(join(tmpdir(), "verify-duckdb-native-"));

  try {
    const verificationScript = join(temporaryDirectory, "verify-duckdb-native.mjs");
    const duckdbPackage = join(temporaryDirectory, "node_modules", "duckdb");

    mkdirSync(duckdbPackage, { recursive: true });
    copyFileSync(resolve("scripts/verify-duckdb-native.mjs"), verificationScript);
    writeFileSync(
      join(duckdbPackage, "package.json"),
      JSON.stringify({ name: "duckdb", version: "0.0.0-test", main: "index.cjs" }),
    );
    writeFileSync(join(duckdbPackage, "index.cjs"), moduleSource);

    return spawnSync(process.execPath, [verificationScript], {
      cwd: temporaryDirectory,
      encoding: "utf8",
    });
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
}

function assertInstallationGuidance(
  result: ReturnType<typeof runVerificationWithDuckdbModule>,
  failureDescription: string,
) {
  const output = `${result.stdout}\n${result.stderr}`;

  assert.notEqual(result.status, 0, failureDescription);
  assert.match(output, /Run `npm ci` \(or `npm install`\)/);
  assert.match(output, /without `--ignore-scripts`/);
}

test("native verification fails with reinstall guidance when the DuckDB binary is missing", () => {
  const result = runVerificationWithDuckdbModule('require("./lib/binding/duckdb.node");\n');

  assertInstallationGuidance(result, "verification should fail for a missing native binary");
});

test("native verification keeps reinstall guidance when database creation fails", () => {
  const result = runVerificationWithDuckdbModule(`
    class Database {
      constructor() {
        throw new Error("database creation failed");
      }
    }
    module.exports = { Database };
  `);

  assertInstallationGuidance(result, "verification should fail when database creation fails");
});

test("native verification keeps reinstall guidance when the smoke query fails", () => {
  const result = runVerificationWithDuckdbModule(`
    class Database {
      all(_sql, callback) {
        callback(new Error("smoke query failed"));
      }
      close(callback) {
        callback(null);
      }
    }
    module.exports = { Database };
  `);

  assertInstallationGuidance(result, "verification should fail when the smoke query fails");
});

test("native verification keeps reinstall guidance when the smoke query returns an unexpected result", () => {
  const result = runVerificationWithDuckdbModule(`
    class Database {
      all(_sql, callback) {
        callback(null, [{ native_module_ready: 0 }]);
      }
      close(callback) {
        callback(null);
      }
    }
    module.exports = { Database };
  `);

  assertInstallationGuidance(
    result,
    "verification should fail when the smoke query returns an unexpected result",
  );
});

test("native verification keeps reinstall guidance when database close fails", () => {
  const result = runVerificationWithDuckdbModule(`
    class Database {
      all(_sql, callback) {
        callback(null, [{ native_module_ready: 1 }]);
      }
      close(callback) {
        callback(new Error("database close failed"));
      }
    }
    module.exports = { Database };
  `);

  assertInstallationGuidance(result, "verification should fail when database close fails");
});
test("native verification accepts the expected smoke result and closes the database", () => {
  const result = runVerificationWithDuckdbModule(`
    class Database {
      all(sql, callback) {
        if (!/SELECT 1 AS native_module_ready/i.test(sql)) {
          callback(new Error("unexpected smoke query"));
          return;
        }
        callback(null, [{ native_module_ready: 1 }]);
      }
      close(callback) {
        console.log("fixture database closed");
        callback(null);
      }
    }
    module.exports = { Database };
  `);

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /fixture database closed/);
  assert.ok(result.stdout.includes(
    `DuckDB native module verified (${process.platform}/${process.arch}, ${process.version}).`,
  ));
});
