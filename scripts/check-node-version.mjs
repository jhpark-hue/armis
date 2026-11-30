import { readFile } from "node:fs/promises";

const packageJson = JSON.parse(
  await readFile(new URL("../package.json", import.meta.url), "utf8"),
);
const nodeRange = packageJson.engines?.node ?? "";
const minimum = Number(nodeRange.match(/>=\s*(\d+)/)?.[1]);
const exclusiveMaximum = Number(nodeRange.match(/<\s*(\d+)/)?.[1]);
if (!Number.isInteger(minimum) || !Number.isInteger(exclusiveMaximum)) {
  throw new Error(`Unsupported engines.node range format: ${nodeRange}`);
}
const supportedMajorVersions = new Set(
  Array.from(
    { length: exclusiveMaximum - minimum },
    (_, index) => minimum + index,
  ).filter((major) => major % 2 === 0),
);
const currentMajorVersion = Number.parseInt(process.versions.node.split(".", 1)[0], 10);
const compatibilityProbe =
  process.env.NODE_COMPATIBILITY_PROBE === "1";

if (!supportedMajorVersions.has(currentMajorVersion) && !compatibilityProbe) {
  console.error(
    [
      `Unsupported Node.js version: ${process.version}.`,
      `This project supports ${nodeRange} because DuckDB uses a Node-version-specific native binary.`,
      `Switch to one of these Node.js major versions before running npm install or npm ci: ${[...supportedMajorVersions].join(", ")}.`,
    ].join("\n"),
  );
  process.exit(1);
}

if (compatibilityProbe && !supportedMajorVersions.has(currentMajorVersion)) {
  console.warn(
    `Testing unsupported Node.js ${currentMajorVersion} as a compatibility candidate.`,
  );
} else {
  console.log(`Supported Node.js version detected: ${process.version}.`);
}