import { z } from "zod";

const columnTypeInfoSchema = z.object({
  type: z.string(),
  null_count: z.number().optional(),
  unique_count: z.number().optional(),
  sample_values: z.array(z.string()).optional(),
}).passthrough();

export const analysisColumnTypesSourceSchema = z.record(
  z.union([z.string(), columnTypeInfoSchema]),
);

export type AnalysisColumnTypesSource = z.infer<
  typeof analysisColumnTypesSourceSchema
>;

const normalizedColumnTypesSchema = analysisColumnTypesSourceSchema.transform(
  (columnTypes) =>
    Object.fromEntries(
      Object.entries(columnTypes).map(([column, info]) => [
        column,
        typeof info === "string" ? { type: info } : info,
      ]),
    ),
);

export const analysisHelpDatasetSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  columns: z.array(z.string()),
  rowCount: z.number().int().nonnegative(),
  columnTypes: z.record(columnTypeInfoSchema).nullish(),
  helpEnabled: z.boolean(),
  metricCount: z.number().int().nonnegative(),
}).passthrough();

export const analysisHelpDatasetsResponseSchema = z.array(
  analysisHelpDatasetSchema,
);

export type AnalysisHelpDataset = z.infer<typeof analysisHelpDatasetSchema>;

type AnalysisHelpDatasetSource = {
  id: string;
  name: string;
  columns: string[];
  rowCount: number;
  columnTypes?: AnalysisColumnTypesSource | null;
  helpEnabled: boolean;
};

export function createAnalysisHelpDatasetResponse<
  T extends AnalysisHelpDatasetSource,
>(dataset: T, metricCount: number): T & AnalysisHelpDataset {
  const response = {
    ...dataset,
    id: dataset.id,
    name: dataset.name,
    columns: dataset.columns,
    rowCount: dataset.rowCount,
    columnTypes: dataset.columnTypes == null
      ? dataset.columnTypes
      : normalizedColumnTypesSchema.parse(dataset.columnTypes),
    helpEnabled: dataset.helpEnabled,
    metricCount,
  } satisfies AnalysisHelpDataset;

  return analysisHelpDatasetSchema.parse(response) as T & AnalysisHelpDataset;
}

export const availableRModuleSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  category: z.string(),
  entryFunction: z.string(),
  status: z.string(),
  isActive: z.boolean(),
}).passthrough();

export const availableRModulesResponseSchema = z.array(availableRModuleSchema);

export type AvailableRModule = z.infer<typeof availableRModuleSchema>;

export function datasetsVisibleInAnalysisHelp(
  datasets: AnalysisHelpDataset[],
): AnalysisHelpDataset[] {
  return datasets.filter(
    (dataset) =>
      dataset.helpEnabled !== false ||
      (dataset.metricCount !== undefined && dataset.metricCount > 0),
  );
}

export function analysisSuggestionsUrl(datasetId: string): string {
  return `/api/analysis-datasets/${encodeURIComponent(datasetId)}/suggestions`;
}

export function modulesVisibleInAnalysisHelp<T extends AvailableRModule>(
  modules: T[],
): T[] {
  return modules.filter(
    (module) =>
      module.status.toLowerCase() === "approved" && module.isActive === true,
  );
}

export interface SasExecutionMetadata {
  executedAt: Date;
  duration: number;
}

export const sasExecutionSuccessResponseSchema = z.object({
  success: z.literal(true),
  html: z.string().optional(),
  executedAt: z.string().datetime(),
  duration: z.number().nonnegative(),
});

export const sasExecutionFailureResponseSchema = z.object({
  success: z.literal(false),
  error: z.string().min(1),
  executedAt: z.string().datetime(),
  duration: z.number().nonnegative(),
});

export function sasExecutionSuccessContract(
  html: string | undefined,
  metadata: SasExecutionMetadata,
) {
  const result = {
    html,
    duration: metadata.duration,
    executedAt: metadata.executedAt,
  };

  return {
    storedUpdate: {
      status: "completed" as const,
      executedAt: metadata.executedAt,
      result,
    },
    response: sasExecutionSuccessResponseSchema.parse({ success: true, ...result, executedAt: result.executedAt.toISOString() }),
  };
}
export function sasExecutionFailureContract(error: string, metadata: SasExecutionMetadata) {
  const result = { error, executedAt: metadata.executedAt, duration: metadata.duration };
  return {
    storedUpdate: { status: "failed" as const, executedAt: metadata.executedAt, result },
    response: sasExecutionFailureResponseSchema.parse({ success: false, ...result, executedAt: result.executedAt.toISOString() }),
  };
}

export const analysisExecutionUnavailableEventSchema = z.object({
  error: z.literal(true),
  code: z.enum(["SEMANTIC_METADATA_UNAVAILABLE", "GENERATED_SQL_UNAVAILABLE"]),
  retryable: z.literal(true),
  content: z.string().min(1),
});
