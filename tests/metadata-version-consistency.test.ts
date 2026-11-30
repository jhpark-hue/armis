import assert from "node:assert/strict";
import test from "node:test";
import {
  computeDCATMetadata,
  createVersionedDatasetSource,
  createMetadataVersion,
  ensureMetadataVersion,
  loadVersionedDatasetSources,
  metadataVersionMatches,
  selectReferencedMetadataVersions,
  type DCATMetadata,
} from "../server/dcat-analyzer";
import { attachQueryMetadataVersion } from "../server/query-planner";

test("equivalent metadata produces the same immutable version", () => {
  const first = computeDCATMetadata(
    [{ date: "2026-01-01", value: 10 }],
    ["date", "value"],
    { date: { type: "datetime" }, value: { type: "numeric" } },
    "sample.csv",
    "sample",
  );
  const { metadataVersion: _ignored, ...snapshot } = first;

  assert.equal(first.metadataVersion, createMetadataVersion(snapshot));
  assert.match(first.metadataVersion, /^sha256:[a-f0-9]{64}$/);
});

test("metadata version validation blocks a generation-execution race", () => {
  const generatedAgainst = computeDCATMetadata(
    [{ date: "2026-01-01", value: 10 }],
    ["date", "value"],
    { date: { type: "datetime" }, value: { type: "numeric" } },
    "sample.csv",
    "sample",
  );
  const changed = {
    ...generatedAgainst,
    qualityScore: generatedAgainst.qualityScore - 1,
  };
  const { metadataVersion: _oldVersion, ...changedSnapshot } = changed;
  const current: DCATMetadata = {
    ...changed,
    metadataVersion: createMetadataVersion(changedSnapshot),
  };

  assert.equal(
    metadataVersionMatches(generatedAgainst.metadataVersion, current),
    false,
  );
  assert.equal(
    metadataVersionMatches(generatedAgainst.metadataVersion, generatedAgainst),
    true,
  );
});

test("legacy metadata receives a deterministic version", () => {
  const current = computeDCATMetadata(
    [],
    [],
    {},
    "legacy.csv",
    "legacy",
  );
  const { metadataVersion: _removed, ...legacy } = current;

  assert.equal(
    ensureMetadataVersion(legacy).metadataVersion,
    ensureMetadataVersion(legacy).metadataVersion,
  );
});

test("an existing stale version is replaced from metadata contents", () => {
  const current = computeDCATMetadata([], [], {}, "stale.csv", "stale");
  const tampered = { ...current, qualityScore: current.qualityScore - 1 };

  assert.notEqual(ensureMetadataVersion(tampered).metadataVersion, current.metadataVersion);
});

test("JOIN metadata versions include only tables referenced by generated SQL", () => {
  assert.deepEqual(
    selectReferencedMetadataVersions(
      'SELECT a.* FROM "dataset_a" a JOIN "dataset_c" c ON a.id = c.id',
      [
        { id: "a", tableName: "dataset_a", metadataVersion: "version-a" },
        { id: "b", tableName: "dataset_b", metadataVersion: "version-b" },
        { id: "c", tableName: "dataset_c", metadataVersion: "version-c" },
      ],
    ),
    { a: "version-a", c: "version-c" },
  );
});

test("JOIN relation extraction ignores dataset names in literals, comments, and aliases", () => {
  assert.deepEqual(
    selectReferencedMetadataVersions(
      `SELECT 'dataset_b' AS dataset_b
       FROM analytics."dataset_a" AS dataset_b
       JOIN "dataset_c" c ON dataset_b.id = c.id
       -- JOIN dataset_b ignored
       /* FROM "dataset_b" ignored */`,
      [
        { id: "a", tableName: "dataset_a", metadataVersion: "version-a" },
        { id: "b", tableName: "dataset_b", metadataVersion: "version-b" },
        { id: "c", tableName: "dataset_c", metadataVersion: "version-c" },
      ],
    ),
    { a: "version-a", c: "version-c" },
  );
});

test("ambiguous comma joins and scoped SQL forms are rejected", () => {
  const datasets = [
    { id: "a", tableName: "dataset_a", metadataVersion: "version-a" },
    { id: "b", tableName: "dataset_b", metadataVersion: "version-b" },
  ];
  assert.throws(
    () => selectReferencedMetadataVersions(
      'SELECT * FROM "dataset_a" a, "dataset_b" b',
      datasets,
    ),
    /comma joins/,
  );
  assert.throws(
    () => selectReferencedMetadataVersions(
      'WITH dataset_a AS (SELECT * FROM "dataset_b") SELECT * FROM dataset_a',
      datasets,
    ),
    /CTEs/,
  );
  assert.throws(
    () => selectReferencedMetadataVersions(
      'SELECT * FROM (SELECT * FROM "dataset_a") a JOIN "dataset_b" b ON a.id = b.id',
      datasets,
    ),
    /derived-table/,
  );
});

test("every physical SQL relation must map to one versioned selected dataset", () => {
  assert.throws(
    () => selectReferencedMetadataVersions(
      'SELECT * FROM "dataset_a" a JOIN "dataset_other" o ON a.id = o.id',
      [
        { id: "a", tableName: "dataset_a", metadataVersion: "version-a" },
      ],
    ),
    /not mapped/,
  );
  assert.throws(
    () => selectReferencedMetadataVersions(
      'SELECT * FROM "dataset_a"',
      [
        { id: "a1", tableName: "dataset_a", metadataVersion: "version-a1" },
        { id: "a2", tableName: "dataset_a", metadataVersion: "version-a2" },
      ],
    ),
    /not mapped/,
  );
});

for (const responsePath of ["normal response", "timeout response"]) {
  test(`${responsePath} joins every source only when all generation versions match`, async () => {
    const generatedAgainst = computeDCATMetadata(
      [{ value: 10 }],
      ["value"],
      { value: { type: "numeric" } },
      "source.csv",
      "source",
    );
    const changedSnapshot = {
      ...generatedAgainst,
      qualityScore: generatedAgainst.qualityScore - 1,
    };
    const { metadataVersion: _previousVersion, ...versionableSnapshot } = changedSnapshot;
    const changedMetadata: DCATMetadata = {
      ...changedSnapshot,
      metadataVersion: createMetadataVersion(versionableSnapshot),
    };
    const secondDataset = computeDCATMetadata(
      [{ value: 30 }],
      ["value"],
      { value: { type: "numeric" } },
      "second.csv",
      "second",
    );
    const expectedVersions = {
      first: generatedAgainst.metadataVersion,
      second: secondDataset.metadataVersion,
    };

    assert.equal(
      await loadVersionedDatasetSources(
        expectedVersions,
        async () => [
          { id: "first", name: "source", dcatMetadata: changedMetadata },
          { id: "second", name: "second", dcatMetadata: secondDataset },
        ],
      ),
      null,
    );
    assert.deepEqual(
      await loadVersionedDatasetSources(
        expectedVersions,
        async () => [
          { id: "first", name: "source", dcatMetadata: generatedAgainst },
          { id: "second", name: "second", dcatMetadata: secondDataset },
        ],
      ),
      {
        sources: [
          {
            filename: "source",
            fileType: "dataset",
            chunkIndex: 0,
            similarity: 1,
            isKnowledgeBase: false,
            metadataVersion: generatedAgainst.metadataVersion,
          },
          {
            filename: "second",
            fileType: "dataset",
            chunkIndex: 0,
            similarity: 1,
            isKnowledgeBase: false,
            metadataVersion: secondDataset.metadataVersion,
          },
        ],
        datasets: [
          { id: "first", name: "source", dcatMetadata: generatedAgainst },
          { id: "second", name: "second", dcatMetadata: secondDataset },
        ],
      },
    );
  });
}

test("query planner fallback preserves the generation metadata version", () => {
  assert.deepEqual(
    attachQueryMetadataVersion(
      { success: true, data: [{ count: 1 }], summary: "fallback" },
      { datasetId: "dataset-1", metadataVersion: "sha256:expected" },
    ),
    {
      success: true,
      data: [{ count: 1 }],
      summary: "fallback",
      metadataVersion: "sha256:expected",
      datasetMetadataVersions: {
        "dataset-1": "sha256:expected",
      },
    },
  );
});