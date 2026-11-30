import assert from "node:assert/strict";
import test from "node:test";
import {
  analysisSuggestionsUrl,
  analysisHelpDatasetsResponseSchema,
  availableRModulesResponseSchema,
  createAnalysisHelpDatasetResponse,
  datasetsVisibleInAnalysisHelp,
  modulesVisibleInAnalysisHelp,
  sasExecutionFailureContract,
  sasExecutionSuccessContract,
  type AnalysisHelpDataset,
  type AvailableRModule,
} from "../shared/analysis-contracts";

test("dataset UUID is preserved in help state and suggestions URL", () => {
  const uuid = "4ca1e77d-12ab-4e24-9e48-bf22c4f8578d";
  const dataset: AnalysisHelpDataset = {
    id: uuid,
    name: "계약 테스트 데이터",
    columns: ["value"],
    rowCount: 1,
    helpEnabled: true,
    metricCount: 0,
  };

  const producedResponse = createAnalysisHelpDatasetResponse({
    ...dataset,
    filename: "contract.csv",
    dataType: "structured",
    storageType: "duckdb",
    helpEnabled: true,
  }, 0);
  const apiResponse = analysisHelpDatasetsResponseSchema.parse([
    producedResponse,
  ]);
  const visible = datasetsVisibleInAnalysisHelp(apiResponse);

  assert.equal(visible[0]?.id, uuid);
  assert.equal(
    analysisSuggestionsUrl(visible[0].id),
    `/api/analysis-datasets/${uuid}/suggestions`,
  );
});

test("dataset API contract rejects a renamed UUID field", () => {
  assert.throws(() =>
    analysisHelpDatasetsResponseSchema.parse([{
      uuid: "4ca1e77d-12ab-4e24-9e48-bf22c4f8578d",
      name: "잘못된 API 응답",
      columns: [],
      rowCount: 0,
      helpEnabled: true,
      metricCount: 0,
    }]),
  );
});

test("dataset API producer preserves CSV object column metadata", () => {
  const response = createAnalysisHelpDatasetResponse({
    id: "1ef5852b-cfc8-44ee-aaf9-935bca9d884f",
    name: "CSV 데이터",
    columns: ["amount"],
    rowCount: 2,
    helpEnabled: true,
    columnTypes: {
      amount: { type: "numeric", null_count: 0 },
    },
  }, 0);

  assert.deepEqual(response.columnTypes?.amount, {
    type: "numeric",
    null_count: 0,
  });
});

test("dataset API producer normalizes Parquet string column metadata", () => {
  const response = createAnalysisHelpDatasetResponse({
    id: "df589730-d3e4-4808-8597-f1ee12f1c767",
    name: "Parquet 데이터",
    columns: ["quantity"],
    rowCount: 2,
    helpEnabled: true,
    columnTypes: {
      quantity: "integer",
    },
  }, 0);

  assert.deepEqual(response.columnTypes?.quantity, { type: "integer" });
});

test("only approved and active R modules are exposed to analysis help", () => {
  const base = {
    name: "회귀 분석",
    description: "승인된 분석 모듈",
    category: "statistics",
    entryFunction: "run_analysis",
  };
  const modules: AvailableRModule[] = [
    { ...base, id: "approved-active", status: "approved", isActive: true },
    { ...base, id: "approved-inactive", status: "approved", isActive: false },
    { ...base, id: "pending-active", status: "pending", isActive: true },
  ];

  const apiResponse = availableRModulesResponseSchema.parse(
    modulesVisibleInAnalysisHelp(modules),
  );

  assert.deepEqual(
    apiResponse.map((module) => module.id),
    ["approved-active"],
  );
});

test("R module API contract rejects a renamed active-state field", () => {
  assert.throws(() =>
    availableRModulesResponseSchema.parse([{
      id: "module-id",
      name: "회귀 분석",
      description: null,
      category: "statistics",
      entryFunction: "run_analysis",
      status: "approved",
      enabled: true,
    }]),
  );
});

test("SAS execution preserves executedAt and duration in response and storage", () => {
  const executedAt = new Date("2026-09-09T05:30:00.000Z");
  const contract = sasExecutionSuccessContract("<p>complete</p>", {
    executedAt,
    duration: 842,
  });

  assert.equal(contract.response.executedAt, executedAt.toISOString());
  assert.equal(contract.response.duration, 842);
  assert.equal(contract.storedUpdate.executedAt, executedAt);
  assert.deepEqual(contract.storedUpdate.result, {
    html: "<p>complete</p>",
    duration: 842,
    executedAt,
  });
});
test("SAS failure preserves the same execution timing in response and storage", () => {
  const executedAt = new Date("2026-01-01T00:00:00Z");
  const contract = sasExecutionFailureContract("SAS unavailable", { executedAt, duration: 42 });
  assert.equal(contract.storedUpdate.status, "failed");
  assert.equal(contract.storedUpdate.executedAt, executedAt);
  assert.deepEqual(contract.storedUpdate.result, { error: "SAS unavailable", executedAt, duration: 42 });
  assert.deepEqual(contract.response, { success: false, ...contract.storedUpdate.result, executedAt: executedAt.toISOString() });
});
