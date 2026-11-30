import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  utimesSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

test("Node 지원 종료 버전을 제외하고 범위 밖 최신 LTS를 알린다", () => {
  const directory = mkdtempSync(join(tmpdir(), "node-support-"));
  const schedulePath = join(directory, "schedule.json");
  const reportPath = join(directory, "report.md");
  const outputPath = join(directory, "github-output.txt");
  writeFileSync(
    schedulePath,
    JSON.stringify({
      v20: { lts: "2023-10-24", end: "2026-04-30" },
      v22: { lts: "2024-10-29", end: "2027-04-30" },
      v24: { lts: "2025-10-28", end: "2028-04-30" },
      v25: { lts: false, end: "2026-06-01" },
    }),
  );

  execFileSync(
    process.execPath,
    ["scripts/check-node-support-lifecycle.mjs", schedulePath],
    {
      env: {
        ...process.env,
        NODE_SUPPORT_CHECK_DATE: "2026-09-16",
        NODE_SUPPORT_REPORT: reportPath,
        GITHUB_OUTPUT: outputPath,
      },
    },
  );

  const report = readFileSync(reportPath, "utf8");
  const output = readFileSync(outputPath, "utf8");
  assert.doesNotMatch(report, /Node\.js 20 reaches end of life/);
  assert.match(report, /Node\.js 24 is an active LTS outside engines\.node/);
  assert.match(output, /supported=\[22\]/);
  assert.match(output, /candidates=\[24\]/);
  assert.match(output, /action_required=true/);
});

test("정기 실행 사이에 캐시를 복원해 연속 일정 조회 실패를 알린다", () => {
  const workflow = readFileSync(
    ".github/workflows/native-module-compatibility.yml",
    "utf8",
  );

  assert.match(workflow, /schedule:\s*\n\s*- cron: "23 4 \* \* 1"/);
  assert.match(
    workflow,
    /next-lts:[\s\S]*node-version: \$\{\{ fromJSON\(needs\.lifecycle\.outputs\.candidates\) \}\}/,
  );
  assert.match(
    workflow,
    /next-lts:[\s\S]*- run: npm ci[\s\S]*NODE_COMPATIBILITY_PROBE: "1"[\s\S]*- run: npm run verify:native/,
  );
  assert.match(workflow, /Notify maintainers[\s\S]*actions\/github-script@v7/);
  assert.match(workflow, /actions\/cache@v4[\s\S]*NODE_SUPPORT_SCHEDULE_CACHE/);
  assert.match(
    workflow,
    /FETCH_ALERT_REQUIRED: \$\{\{ needs\.lifecycle\.outputs\.fetch_alert_required \}\}[\s\S]*process\.env\.FETCH_ALERT_REQUIRED === "true"/,
  );
});

test("일정 조회 실패 때 캐시 시점과 연속 실패를 기록하고 임계점에서 알린다", () => {
  const directory = mkdtempSync(join(tmpdir(), "node-support-failure-"));
  const cachePath = join(directory, "schedule-cache.json");
  const reportPath = join(directory, "report.md");
  const outputPath = join(directory, "github-output.txt");
  writeFileSync(
    cachePath,
    JSON.stringify({
      schedule: {
        v20: { lts: "2023-10-24", end: "2026-04-30" },
        v22: { lts: "2024-10-29", end: "2027-04-30" },
      },
      fetchedAt: "2026-09-14T04:23:00.000Z",
      failureCount: 1,
      firstFailureAt: "2026-09-15T04:23:00.000Z",
    }),
  );

  execFileSync(process.execPath, ["scripts/check-node-support-lifecycle.mjs"], {
    env: {
      ...process.env,
      NODE_SUPPORT_CHECK_DATE: "2026-09-16T04:23:00.000Z",
      NODE_RELEASE_SCHEDULE_URL: "http://127.0.0.1:1/schedule.json",
      NODE_SUPPORT_SCHEDULE_CACHE: cachePath,
      NODE_SUPPORT_REPORT: reportPath,
      GITHUB_OUTPUT: outputPath,
    },
  });

  const report = readFileSync(reportPath, "utf8");
  const output = readFileSync(outputPath, "utf8");
  assert.match(report, /cached data fetched at 2026-09-14T04:23:00.000Z/);
  assert.match(report, /failed \(2 consecutive failures/);
  assert.match(output, /schedule_fetch_failed=true/);
  assert.match(output, /fetch_alert_required=true/);
});

test("손상된 캐시 메타데이터가 일정 조회 장애 알림을 억제하지 않는다", () => {
  const invalidMetadataCases = [
    { fetchedAt: "not-a-date" },
    { firstFailureAt: "not-a-date", failureCount: 1 },
    {
      firstFailureAt: "2026-09-15T04:23:00.000Z",
      failureCount: "many",
    },
    {
      firstFailureAt: "2026-09-17T04:23:00.000Z",
      failureCount: 1,
    },
  ];

  for (const [index, metadata] of invalidMetadataCases.entries()) {
  const directory = mkdtempSync(join(tmpdir(), "node-support-atomic-cache-"));
  const cachePath = join(directory, "schedule-cache.json");
    const reportPath = join(directory, "report.md");
    const outputPath = join(directory, "github-output.txt");
    writeFileSync(
      cachePath,
      JSON.stringify({
        schedule: {
          v20: { lts: "2023-10-24", end: "2026-04-30" },
          v22: { lts: "2024-10-29", end: "2027-04-30" },
        },
        fetchedAt: "2026-09-14T04:23:00.000Z",
        ...metadata,
      }),
    );

    execFileSync(process.execPath, ["scripts/check-node-support-lifecycle.mjs"], {
      env: {
        ...process.env,
        NODE_SUPPORT_CHECK_DATE: "2026-09-16T04:23:00.000Z",
        NODE_RELEASE_SCHEDULE_URL: "http://127.0.0.1:1/schedule.json",
        NODE_SUPPORT_SCHEDULE_CACHE: cachePath,
        NODE_SUPPORT_REPORT: reportPath,
        GITHUB_OUTPUT: outputPath,
        NODE_SUPPORT_FETCH_FAILURE_THRESHOLD: "2",
        NODE_SUPPORT_FETCH_FAILURE_AGE_HOURS: "24",
      },
    });

    const cache = JSON.parse(readFileSync(cachePath, "utf8"));
    const report = readFileSync(reportPath, "utf8");
    const output = readFileSync(outputPath, "utf8");
    assert.equal(cache.failureCount, 1, `case ${index}`);
    assert.equal(cache.firstFailureAt, "2026-09-16T04:23:00.000Z", `case ${index}`);
    assert.match(report, /Schedule cache metadata status: invalid/, `case ${index}`);
    assert.match(output, /fetch_alert_required=true/, `case ${index}`);
  }
});

test("잘못된 일정 조회 장애 임계값은 알림 판단 전에 명확히 거부한다", () => {
  const invalidThresholds = [
    ["NODE_SUPPORT_FETCH_FAILURE_THRESHOLD", "not-a-number"],
    ["NODE_SUPPORT_FETCH_FAILURE_THRESHOLD", "-1"],
    ["NODE_SUPPORT_FETCH_FAILURE_THRESHOLD", "1.5"],
    ["NODE_SUPPORT_FETCH_FAILURE_AGE_HOURS", "not-a-number"],
    ["NODE_SUPPORT_FETCH_FAILURE_AGE_HOURS", "-1"],
    ["NODE_SUPPORT_FETCH_FAILURE_AGE_HOURS", "Infinity"],
  ] as const;

  for (const [name, value] of invalidThresholds) {
    assert.throws(
      () =>
        execFileSync(process.execPath, ["scripts/check-node-support-lifecycle.mjs"], {
          env: {
            ...process.env,
            [name]: value,
          },
          stdio: "pipe",
        }),
      (error: unknown) => {
        const stderr =
          error && typeof error === "object" && "stderr" in error
            ? String(error.stderr)
            : "";
        assert.match(stderr, new RegExp(`${name} must be`));
        assert.match(stderr, new RegExp(JSON.stringify(value)));
        return true;
      },
      `${name}=${value}`,
    );
  }
});

test("정기 실행 사이에 캐시를 복원해 연속 일정 조회 실패를 알린다", () => {
  const workflow = readFileSync(
    ".github/workflows/native-module-compatibility.yml",
    "utf8",
  );
  const cachePath = workflow.match(
    /actions\/cache@v4[\s\S]*?\n\s+path:\s+([^\n]+)/,
  )?.[1];
  const cacheKey = workflow.match(
    /actions\/cache@v4[\s\S]*?\n\s+key:\s+([^\n]+)/,
  )?.[1];
  const restoreKey = workflow.match(
    /actions\/cache@v4[\s\S]*?restore-keys:\s*\|\s*\n\s+([^\n]+)/,
  )?.[1];
  const scriptCachePath = workflow.match(
    /NODE_SUPPORT_SCHEDULE_CACHE:\s+([^\n]+)/,
  )?.[1];

  assert.equal(cachePath, ".cache/node-release-schedule.json");
  assert.equal(scriptCachePath, cachePath);
  assert.equal(
    cacheKey,
    "node-release-schedule-${{ github.run_id }}-${{ github.run_attempt }}",
  );
  assert.equal(restoreKey, "node-release-schedule-");

  const directory = mkdtempSync(join(tmpdir(), "node-support-atomic-cache-"));
  const cacheStore = join(directory, "cache-store");
  mkdirSync(cacheStore);

  const runWorkflow = (runId: string, checkDate: string) => {
    const workspace = join(directory, `run-${runId}`);
    const persistedCache = join(
      cacheStore,
      cacheKey
        .replace("${{ github.run_id }}", runId)
        .replace("${{ github.run_attempt }}", "1"),
    );
    const restoredCache = join(workspace, cachePath);
    const priorKey = readdirSync(cacheStore)
      .filter((key) => key.startsWith(restoreKey))
      .sort()
      .at(-1);

    mkdirSync(dirname(restoredCache), { recursive: true });
    if (priorKey) {
      copyFileSync(join(cacheStore, priorKey), restoredCache);
    }

    const outputPath = join(workspace, "github-output.txt");
    const reportPath = join(workspace, "report.md");
    execFileSync(process.execPath, ["scripts/check-node-support-lifecycle.mjs"], {
      env: {
        ...process.env,
        NODE_SUPPORT_CHECK_DATE: checkDate,
        NODE_RELEASE_SCHEDULE_URL: "http://127.0.0.1:1/schedule.json",
        NODE_SUPPORT_SCHEDULE_CACHE: restoredCache,
        NODE_SUPPORT_REPORT: reportPath,
        GITHUB_OUTPUT: outputPath,
      },
    });
    copyFileSync(restoredCache, persistedCache);
    return {
      output: readFileSync(outputPath, "utf8"),
      report: readFileSync(reportPath, "utf8"),
      cache: JSON.parse(readFileSync(restoredCache, "utf8")) as {
        failureCount: number;
      },
    };
  };

  const firstRun = runWorkflow("1001", "2026-09-15T04:23:00.000Z");
  assert.equal(firstRun.cache.failureCount, 1);
  assert.match(firstRun.report, /failed \(1 consecutive failure/);
  assert.match(firstRun.output, /fetch_alert_required=false/);

  const secondRun = runWorkflow("1002", "2026-09-16T04:23:00.000Z");
  assert.equal(secondRun.cache.failureCount, 2);
  assert.match(secondRun.report, /failed \(2 consecutive failures/);
  assert.match(secondRun.output, /fetch_alert_required=true/);
});

test("첫 일정 조회 실패는 지원 범위 이상과 구분하고 워크플로를 계속한다", () => {
  const directory = mkdtempSync(join(tmpdir(), "node-support-atomic-cache-"));
    const reportPath = join(directory, "report.md");
    const outputPath = join(directory, "github-output.txt");

  execFileSync(process.execPath, ["scripts/check-node-support-lifecycle.mjs"], {
    env: {
      ...process.env,
      NODE_SUPPORT_CHECK_DATE: "2026-09-16T04:23:00.000Z",
      NODE_RELEASE_SCHEDULE_URL: "http://127.0.0.1:1/schedule.json",
      NODE_SUPPORT_SCHEDULE_CACHE: join(directory, "cache", "schedule.json"),
      NODE_SUPPORT_REPORT: reportPath,
      GITHUB_OUTPUT: outputPath,
    },
  });

    const report = readFileSync(reportPath, "utf8");
    const output = readFileSync(outputPath, "utf8");
  assert.match(report, /Schedule source: unavailable \(no cached data\)/);
  assert.match(report, /Schedule fetch status: failed \(1 consecutive failure/);
  assert.match(output, /action_required=false/);
  assert.match(output, /schedule_fetch_failed=true/);
  assert.match(output, /fetch_alert_required=false/);
});

test("손상된 일정 응답은 조회 실패로 기록하고 마지막 정상 캐시를 보존한다", () => {
  const invalidSchedules = [
    {},
    { "20": { lts: "2023-10-24", end: "2026-04-30" } },
    { v20: { lts: "2023/10/24", end: "2026-04-30" } },
    { v20: { lts: "2023-10-24", end: "2026-02-30" } },
  ];

  for (const [index, invalidSchedule] of invalidSchedules.entries()) {
  const directory = mkdtempSync(join(tmpdir(), "node-support-atomic-cache-"));
  const cachePath = join(directory, "schedule-cache.json");
    const reportPath = join(directory, "report.md");
    const outputPath = join(directory, "github-output.txt");
    const cachedSchedule = {
      v20: { lts: "2023-10-24", end: "2026-04-30" },
      v22: { lts: "2024-10-29", end: "2027-04-30" },
    };
    writeFileSync(
      cachePath,
      JSON.stringify({
        schedule: cachedSchedule,
        fetchedAt: "2026-09-14T04:23:00.000Z",
      }),
    );

    execFileSync(process.execPath, ["scripts/check-node-support-lifecycle.mjs"], {
      env: {
        ...process.env,
        NODE_SUPPORT_CHECK_DATE: "2026-09-16T04:23:00.000Z",
        NODE_RELEASE_SCHEDULE_URL: `data:application/json,${encodeURIComponent(
          JSON.stringify(invalidSchedule),
        )}`,
        NODE_SUPPORT_SCHEDULE_CACHE: cachePath,
        NODE_SUPPORT_REPORT: reportPath,
        GITHUB_OUTPUT: outputPath,
      },
    });

    const cache = JSON.parse(readFileSync(cachePath, "utf8"));
    const report = readFileSync(reportPath, "utf8");
    const output = readFileSync(outputPath, "utf8");
    assert.deepEqual(cache.schedule, cachedSchedule, `case ${index}`);
    assert.equal(cache.fetchedAt, "2026-09-14T04:23:00.000Z", `case ${index}`);
    assert.equal(cache.failureCount, 1, `case ${index}`);
    assert.match(report, /Schedule fetch error: Node release schedule validation failed/);
    assert.match(output, /schedule_fetch_failed=true/);
  }
});

test("캐시 교체 직전 기록이 중단돼도 마지막 정상 캐시를 보존한다", () => {
  const directory = mkdtempSync(join(tmpdir(), "node-support-atomic-cache-"));
  const cachePath = join(directory, "schedule-cache.json");
  const originalCache = JSON.stringify({
    schedule: {
      v20: { lts: "2023-10-24", end: "2026-04-30" },
      v22: { lts: "2024-10-29", end: "2027-04-30" },
    },
    fetchedAt: "2026-09-14T04:23:00.000Z",
  });
  writeFileSync(cachePath, originalCache);

  assert.throws(() =>
    execFileSync(process.execPath, ["scripts/check-node-support-lifecycle.mjs"], {
      env: {
        ...process.env,
        NODE_SUPPORT_CHECK_DATE: "2026-09-16T04:23:00.000Z",
        NODE_RELEASE_SCHEDULE_URL: "http://127.0.0.1:1/schedule.json",
        NODE_SUPPORT_SCHEDULE_CACHE: cachePath,
        NODE_SUPPORT_CACHE_WRITE_FAILURE: "before-rename",
      },
      stdio: "pipe",
    }),
  );

  assert.equal(readFileSync(cachePath, "utf8"), originalCache);
  assert.equal(existsSync(cachePath), true);
  assert.deepEqual(readdirSync(directory), ["schedule-cache.json"]);
});

test("신뢰할 수 있는 실행에서 조치가 끝나고 모든 검증이 통과한 경우에만 이슈를 닫는다", () => {
  const workflow = readFileSync(
    ".github/workflows/native-module-compatibility.yml",
    "utf8",
  );

  assert.match(
    workflow,
    /if: >-[\s\S]*needs\.lifecycle\.result == 'success' &&[\s\S]*github\.event_name != 'pull_request' &&[\s\S]*github\.ref == format\('refs\/heads\/\{0\}', github\.event\.repository\.default_branch\)/,
  );
  assert.match(
    workflow,
    /Supported range clean-install result:[\s\S]*Candidate clean-install result:/,
  );
  assert.match(
    workflow,
    /const canClose =[\s\S]*!actionRequired[\s\S]*SCHEDULE_FETCH_FAILED !== "true"[\s\S]*validationsPassed/,
  );
  assert.match(
    workflow,
    /if \(canClose\)[\s\S]*state: "closed"[\s\S]*state_reason: "completed"/,
  );
  assert.match(
    workflow,
    /SUPPORTED_RESULT[\s\S]*=== "success"[\s\S]*\["success", "skipped"\]\.includes\(process\.env\.CANDIDATE_RESULT\)/,
  );
  assert.match(
    workflow,
    /FETCH_ALERT_REQUIRED === "true"[\s\S]*CANDIDATE_RESULT === "failure"[\s\S]*const validationsPassed/,
  );
});

test("cache cleanup removes only old files from dead writers", () => {
  const directory = mkdtempSync(join(tmpdir(), "node-cache-orphans-"));
  const cache = join(directory, "schedule.json");
  const fixture = join(directory, "fixture.json");
  writeFileSync(fixture, JSON.stringify({ v22: { lts: "2024-10-29", end: "2027-04-30" } }));
  const uuid = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
  const orphan = `${cache}.2147483647.${uuid}.tmp`;
  const active = `${cache}.${process.pid}.${uuid}.tmp`;
  const fresh = `${cache}.2147483646.${uuid}.tmp`;
  const unrelated = `${cache}.other.tmp`;
  const old = new Date(Date.now() - 48 * 60 * 60 * 1000);
  for (const file of [orphan, active, fresh, unrelated]) writeFileSync(file, "partial");
  for (const file of [orphan, active, unrelated]) utimesSync(file, old, old);

  execFileSync(process.execPath, ["scripts/check-node-support-lifecycle.mjs", fixture], {
    env: { ...process.env, NODE_SUPPORT_SCHEDULE_CACHE: cache },
  });

  assert.equal(existsSync(orphan), false);
  assert.equal(existsSync(active), true);
  assert.equal(existsSync(fresh), true);
  assert.equal(existsSync(unrelated), true);
});

test("support issue closes only when the installed range and applicable candidates passed", async () => {
  const workflow = readFileSync(".github/workflows/native-module-compatibility.yml", "utf8");
  const source = workflow.split("          script: |\n").at(-1)!;
  const run = new Function("github", "context", "require", "process", `return (async () => {${source}})();`);
  for (const [supported, candidate, mustClose] of [
    ["failure", "success", false],
    ["success", "failure", false],
    ["success", "cancelled", false],
    ["success", "skipped", true],
    ["success", "success", true],
  ] as const) {
    const actions: string[] = [];
    const github = {
      paginate: async () => [{ title: "Review supported Node.js versions", number: 1 }],
      rest: { issues: {
        listForRepo() {},
        createComment: async () => { actions.push("comment"); },
        create: async () => { actions.push("create"); },
        update: async ({ state }: { state: string }) => { actions.push(state); },
      } },
    };
    await run(github, { repo: { owner: "fixture", repo: "fixture" } }, () => ({
      readFileSync: () => "lifecycle fixture",
    }), { env: { SUPPORTED_RESULT: supported, CANDIDATE_RESULT: candidate } });
    assert.equal(actions.includes("closed"), mustClose, `${supported}/${candidate}`);
  }
});

test("a failure after cache rename reports that the replacement is already visible", () => {
  const directory = mkdtempSync(join(tmpdir(), "node-cache-sync-"));
  const cache = join(directory, "schedule.json");
  const original = JSON.stringify({
    schedule: { v22: { lts: "2024-10-29", end: "2027-04-30" } },
    fetchedAt: "2026-09-14T04:23:00.000Z",
  });
  writeFileSync(cache, original);
  assert.throws(() => execFileSync(process.execPath, ["scripts/check-node-support-lifecycle.mjs"], {
    env: {
      ...process.env,
      NODE_SUPPORT_CHECK_DATE: "2026-09-16T04:23:00.000Z",
      NODE_RELEASE_SCHEDULE_URL: "http://127.0.0.1:1/schedule.json",
      NODE_SUPPORT_SCHEDULE_CACHE: cache,
      NODE_SUPPORT_CACHE_WRITE_FAILURE: "after-rename",
    },
    stdio: "pipe",
  }), /Cache replaced; directory synchronization failed/);
  const replaced = JSON.parse(readFileSync(cache, "utf8"));
  assert.deepEqual(replaced.schedule, JSON.parse(original).schedule);
  assert.equal(replaced.failureCount, 1);
  assert.deepEqual(readdirSync(directory), ["schedule.json"]);
});
