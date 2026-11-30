import { mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { basename, dirname, join } from "node:path";

function parseThreshold(name, fallback, { integer = false, minimum }) {
  const rawValue = process.env[name];
  const value = rawValue === undefined ? fallback : Number(rawValue);
  if (
    !Number.isFinite(value) ||
    (integer && !Number.isSafeInteger(value)) ||
    value < minimum
  ) {
    const requirement = integer
      ? `a safe integer greater than or equal to ${minimum}`
      : `a finite number greater than or equal to ${minimum}`;
    throw new Error(`${name} must be ${requirement}; received ${JSON.stringify(rawValue)}`);
  }
  return value;
}

const scheduleUrl =
  process.env.NODE_RELEASE_SCHEDULE_URL ??
  "https://raw.githubusercontent.com/nodejs/Release/main/schedule.json";
const warningDays = 180;
const fetchFailureThreshold = parseThreshold(
  "NODE_SUPPORT_FETCH_FAILURE_THRESHOLD",
  2,
  { integer: true, minimum: 1 },
);
const fetchFailureAgeHours = parseThreshold(
  "NODE_SUPPORT_FETCH_FAILURE_AGE_HOURS",
  24,
  { minimum: 0 },
);

function parseSupportedMajors(range) {
  const minimum = Number(range.match(/>=\s*(\d+)/)?.[1]);
  const exclusiveMaximum = Number(range.match(/<\s*(\d+)/)?.[1]);
  if (!Number.isInteger(minimum) || !Number.isInteger(exclusiveMaximum)) {
    throw new Error(`Unsupported engines.node range format: ${range}`);
  }
  return Array.from(
    { length: exclusiveMaximum - minimum },
    (_, index) => minimum + index,
  ).filter((major) => major % 2 === 0);
}

function isIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isIsoTimestamp(value) {
  if (typeof value !== "string") {
    return false;
  }
  const timestamp = new Date(value);
  return !Number.isNaN(timestamp.getTime()) && timestamp.toISOString() === value;
}

function validateCacheMetadata(cache, now) {
  const errors = [];
  if (
    cache.schedule !== undefined &&
    (!isIsoTimestamp(cache.fetchedAt) ||
      new Date(cache.fetchedAt).getTime() > now.getTime())
  ) {
    errors.push("fetchedAt must be a valid ISO timestamp that is not in the future");
  }

  const hasFailureCount = cache.failureCount !== undefined;
  const hasFirstFailureAt = cache.firstFailureAt !== undefined;
  if (
    hasFailureCount &&
    (!Number.isSafeInteger(cache.failureCount) || cache.failureCount < 0)
  ) {
    errors.push("failureCount must be a non-negative safe integer");
  }
  if (
    hasFirstFailureAt &&
    (!isIsoTimestamp(cache.firstFailureAt) ||
      new Date(cache.firstFailureAt).getTime() > now.getTime())
  ) {
    errors.push(
      "firstFailureAt must be a valid ISO timestamp that is not in the future",
    );
  }
  if (hasFailureCount !== hasFirstFailureAt) {
    errors.push("failureCount and firstFailureAt must be present together");
  }
  if (cache.failureCount === 0 && hasFirstFailureAt) {
    errors.push("firstFailureAt must be absent when failureCount is zero");
  }

  return errors;
}

function validateSchedule(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Node release schedule validation failed: expected an object");
  }
  const releases = Object.entries(value);
  if (releases.length === 0) {
    throw new Error("Node release schedule validation failed: expected releases");
  }
  for (const [key, release] of releases) {
    if (!/^v(?:0|[1-9]\d*)$/.test(key)) {
      throw new Error(`Node release schedule validation failed: invalid release key ${key}`);
    }
    if (!release || typeof release !== "object" || Array.isArray(release)) {
      throw new Error(`Node release schedule validation failed: ${key} must be an object`);
    }
    if (release.lts !== false && !isIsoDate(release.lts)) {
      throw new Error(`Node release schedule validation failed: invalid lts date for ${key}`);
    }
    if (!isIsoDate(release.end)) {
      throw new Error(`Node release schedule validation failed: invalid end date for ${key}`);
    }
  }
  return value;
}

const cacheTempGraceMs = 24 * 60 * 60 * 1000;

async function cleanupCacheTemporaryFiles(path) {
  const directory = dirname(path);
  const prefix = basename(path) + ".";
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.startsWith(prefix)) continue;
    const match = /^(\d+)\.[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.tmp$/i.exec(entry.name.slice(prefix.length));
    if (!match) continue;
    const pid = Number(match[1]);
    if (!Number.isSafeInteger(pid) || pid < 1 || pid > 2147483647) continue;
    const temporaryPath = join(directory, entry.name);
    try {
      const info = await stat(temporaryPath);
      if (Date.now() - info.mtimeMs < cacheTempGraceMs) continue;
      try {
        process.kill(pid, 0);
      } catch (error) {
        if (error.code === "ESRCH") await rm(temporaryPath, { force: true });
      }
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
}

async function writeCacheAtomically(path, value) {
  const temporaryPath = `${path}.${process.pid}.${randomUUID()}.tmp`;
  let replaced = false;
  try {
    const file = await open(temporaryPath, "wx", 0o600);
    try {
      await file.writeFile(value);
      await file.sync();
    } finally {
      await file.close();
    }
    if (process.env.NODE_SUPPORT_CACHE_WRITE_FAILURE === "before-rename") {
      throw new Error("Simulated cache replacement failure");
    }
    await rename(temporaryPath, path);
    replaced = true;
    if (process.env.NODE_SUPPORT_CACHE_WRITE_FAILURE === "after-rename") {
      throw new Error("Simulated directory synchronization failure");
    }
    // Windows does not support opening a directory for fsync through Node.
    if (process.platform !== "win32") {
      const directory = await open(dirname(path), "r");
      try {
        await directory.sync();
      } finally {
        await directory.close();
      }
    }
  } catch (error) {
    if (!replaced) await rm(temporaryPath, { force: true }).catch(() => {});
    throw new Error(
      replaced ? "Cache replaced; directory synchronization failed" : "Cache replacement failed before rename",
      { cause: error },
    );
  }
}

const packageJson = JSON.parse(await readFile("package.json", "utf8"));
const supportedMajors = parseSupportedMajors(packageJson.engines?.node ?? "");
const today = new Date(process.env.NODE_SUPPORT_CHECK_DATE ?? Date.now());
const cachePath = process.env.NODE_SUPPORT_SCHEDULE_CACHE;
if (cachePath) {
  await mkdir(dirname(cachePath), { recursive: true });
  await cleanupCacheTemporaryFiles(cachePath);
}
let schedule;
let scheduleFetchedAt;
let fetchFailure;
let failureCount = 0;
let firstFailureAt;
let cacheMetadataErrors = [];

if (process.argv[2]) {
  schedule = validateSchedule(
    JSON.parse(await readFile(process.argv[2], "utf8")),
  );
  scheduleFetchedAt = today.toISOString();
} else {
  let cache;
  if (cachePath) {
    try {
      cache = JSON.parse(await readFile(cachePath, "utf8"));
      if (cache.schedule !== undefined) {
        validateSchedule(cache.schedule);
      }
      cacheMetadataErrors = validateCacheMetadata(cache, today);
      if (cacheMetadataErrors.length > 0) {
        console.warn(
          `Node release schedule cache metadata is invalid: ${cacheMetadataErrors.join(
            "; ",
          )}`,
        );
      }
    } catch (error) {
      cache = undefined;
      if (error?.code !== "ENOENT") {
        console.warn(`Node release schedule cache could not be read: ${error.message}`);
      }
    }
  }
  try {
    schedule = await fetch(scheduleUrl).then(async (response) => {
      if (!response.ok) {
        throw new Error(`Node release schedule request failed: ${response.status}`);
      }
      return validateSchedule(await response.json());
    });
    scheduleFetchedAt = today.toISOString();
  } catch (error) {
    fetchFailure = error;
    const validCacheMetadata = cacheMetadataErrors.length === 0;
    failureCount = validCacheMetadata ? (cache?.failureCount ?? 0) + 1 : 1;
    firstFailureAt =
      validCacheMetadata && cache?.firstFailureAt
        ? cache.firstFailureAt
        : today.toISOString();
    schedule = cache?.schedule;
    scheduleFetchedAt =
      validCacheMetadata && cache?.schedule ? cache.fetchedAt : undefined;
    if (cachePath) {
      await writeCacheAtomically(
        cachePath,
        JSON.stringify(
          {
            schedule,
            fetchedAt: scheduleFetchedAt,
            failureCount,
            firstFailureAt,
          },
          null,
          2,
        ),
      );
    }
  }
  if (!fetchFailure) {
    if (cachePath) {
      await writeCacheAtomically(
        cachePath,
        JSON.stringify({ schedule, fetchedAt: scheduleFetchedAt }, null, 2),
      );
    }
  }
}

const warningDeadline = new Date(today);
warningDeadline.setUTCDate(warningDeadline.getUTCDate() + warningDays);

const releases = Object.entries(schedule ?? {})
  .map(([key, value]) => ({ major: Number(key.slice(1)), ...value }))
  .filter(({ major }) => Number.isInteger(major));
const supportedWarnings = releases
  .filter(({ major }) => supportedMajors.includes(major))
  .filter(({ end }) => new Date(end) <= warningDeadline)
  .map(({ major, end }) => `Node.js ${major} reaches end of life on ${end}.`);
const activeLtsMajors = releases
  .filter(({ lts, end }) => lts && new Date(lts) <= today && new Date(end) > today)
  .map(({ major }) => major)
  .sort((a, b) => a - b);
const candidateMajors = activeLtsMajors.filter(
  (major) => !supportedMajors.includes(major),
);
const notices = [
  ...supportedWarnings,
  ...candidateMajors.map(
    (major) =>
      `Node.js ${major} is an active LTS outside engines.node (${packageJson.engines.node}).`,
  ),
];
const failureAgeHours = firstFailureAt
  ? (today.getTime() - new Date(firstFailureAt).getTime()) / 3_600_000
  : 0;
const fetchAlertRequired =
  Boolean(fetchFailure) &&
  (cacheMetadataErrors.length > 0 ||
    failureCount >= fetchFailureThreshold ||
    failureAgeHours >= fetchFailureAgeHours);

const report = [
  "# Node.js support lifecycle check",
  "",
  `Checked: ${today.toISOString().slice(0, 10)}`,
  `Configured range: \`${packageJson.engines.node}\``,
  `Supported majors: ${supportedMajors.join(", ")}`,
  `Compatibility candidates: ${candidateMajors.join(", ") || "none"}`,
  `Schedule source: ${
    fetchFailure
      ? schedule
        ? scheduleFetchedAt
          ? `cached data fetched at ${scheduleFetchedAt}`
          : "cached data (fetch time unavailable due to invalid metadata)"
        : "unavailable (no cached data)"
      : `official data fetched at ${scheduleFetchedAt}`
  }`,
  ...(fetchFailure
    ? [
        `Schedule fetch status: failed (${failureCount} consecutive failure${
          failureCount === 1 ? "" : "s"
        }, first failure at ${firstFailureAt})`,
        `Schedule fetch error: ${fetchFailure.message}`,
        ...(cacheMetadataErrors.length > 0
          ? [
              `Schedule cache metadata status: invalid (${cacheMetadataErrors.join(
                "; ",
              )})`,
            ]
          : []),
      ]
    : ["Schedule fetch status: success"]),
  "",
  notices.length ? notices.map((notice) => `- ${notice}`).join("\n") : "No action needed.",
  "",
].join("\n");
if (process.env.NODE_SUPPORT_REPORT) {
  await writeFile(process.env.NODE_SUPPORT_REPORT, report);
}

if (process.env.GITHUB_OUTPUT) {
  await writeFile(
    process.env.GITHUB_OUTPUT,
    [
      `supported=${JSON.stringify(supportedMajors)}`,
      `candidates=${JSON.stringify(candidateMajors)}`,
      `action_required=${notices.length > 0}`,
      `schedule_fetch_failed=${Boolean(fetchFailure)}`,
      `fetch_alert_required=${fetchAlertRequired}`,
      "",
    ].join("\n"),
    { flag: "a" },
  );
}

console.log(report);