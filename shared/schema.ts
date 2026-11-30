import type { ChatGraph } from "./chat-pipeline";
import type { ChatHistoryConversation } from "./chat-history";
import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, jsonb, boolean, integer, customType, primaryKey } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// pgvector용 커스텀 타입 정의 (Ollama nomic-embed-text: 768차원)
const vector = customType<{ data: number[]; driverData: string }>({
  dataType() {
    return 'vector(768)'; // nomic-embed-text는 768차원
  },
  toDriver(value: number[]): string {
    return JSON.stringify(value);
  },
  fromDriver(value: string): number[] {
    return JSON.parse(value);
  },
});

export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  username: text("username").notNull().unique(),
  password: text("password").notNull(),
});

// 방문자 (브라우저 토큰 기반 간편 로그인)
export const visitors = pgTable("visitors", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  ipAddress: text("ip_address").notNull(),
  token: varchar("token").unique(), // 브라우저 localStorage UUID 토큰 (IP 대신 사용)
  lastVisit: timestamp("last_visit").notNull().defaultNow(),
  visitCount: integer("visit_count").notNull().default(1),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const conversations = pgTable("conversations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: text("title").notNull(),
  timestamp: timestamp("timestamp").notNull().defaultNow(),
  analysisType: text("analysis_type"),
  selectedDatasetIds: text("selected_dataset_ids").array(), // 여러 데이터셋 ID 배열 (조인/그룹핑 지원)
  lastAssistantMode: text("last_assistant_mode"), // 마지막 비서 모드 (비서 변경 시 멀티턴 초기화용)
});

export const messages = pgTable("messages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  conversationId: varchar("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
  role: text("role").notNull(),
  content: text("content").notNull(),
  visualization: jsonb("visualization"),
  intentType: text("intent_type"),
  analysisResult: jsonb("analysis_result"),
  modelUsed: text("model_used"),
  sources: jsonb("sources"),
  timestamp: timestamp("timestamp").notNull().defaultNow(),
});

export const accountChatHistory = pgTable("account_chat_history", {
  owner: text("owner").notNull(),
  conversationId: varchar("conversation_id").notNull(),
  conversation: jsonb("conversation").$type<ChatHistoryConversation>(),
  revision: integer("revision").notNull().default(1),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
}, (table) => [primaryKey({ columns: [table.owner, table.conversationId] })]);

export const sasIntegrations = pgTable("sas_integrations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  serverUrl: text("server_url").notNull(),
  authType: text("auth_type").notNull(),
  token: text("token").notNull(),
  description: text("description"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const sasJobs = pgTable("sas_jobs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sasIntegrationId: varchar("sas_integration_id").references(() => sasIntegrations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  jobType: text("job_type").notNull(),
  endpoint: text("endpoint").notNull(),
  parameters: jsonb("parameters"),
  status: text("status").notNull().default("pending"),
  result: jsonb("result"),
  executedAt: timestamp("executed_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const knowledgeOrganizations = pgTable("knowledge_organizations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const knowledgeOrganizationMembers = pgTable("knowledge_organization_members", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").notNull().references(() => knowledgeOrganizations.id),
  label: text("label").notNull(),
  tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  expiresAt: timestamp("expires_at").notNull(),
  revokedAt: timestamp("revoked_at"),
});

export const sasDocuments = pgTable("sas_documents", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: text("title").notNull(),
  category: text("category").notNull(),
  content: text("content").notNull(),
  fileType: text("file_type").notNull(),
  size: text("size").notNull(),
  visibility: text("visibility", { enum: ["public", "admin", "organization"] }).notNull().default("public"),
  organizationId: varchar("organization_id").references(() => knowledgeOrganizations.id),
  isIndexed: boolean("is_indexed").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const models = pgTable("models", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  modelType: text("model_type").notNull(), // "recommended" | "secondary" | "alternative"
  category: text("category").notNull(), // "임베딩" | "텍스트 생성" | "일반" | "추론" | "수학" | "통계 분석" 등
  path: text("path").notNull(),
  description: text("description").notNull(),
  executionOrder: text("execution_order").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  downloadStatus: text("download_status").notNull().default("ready"), // "ready" | "downloading" | "error" | "pending"
  modelSize: text("model_size"), // 모델 파일 크기 (예: "1.2 GB")
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const analysisDatasets = pgTable("analysis_datasets", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  filename: text("filename").notNull(),
  dataType: text("data_type").notNull(), // "structured" | "unstructured" | "hybrid"
  storageType: text("storage_type").notNull(), // "duckdb" | "pgvector" | "polyglot"
  columns: text("columns").array().notNull(), // 원본 컬럼명 배열 (한글 포함)
  columnMappings: jsonb("column_mappings"), // 한글→영문 컬럼명 매핑 { "날짜": "date", "금액": "amount" }
  columnTypes: jsonb("column_types"), // 각 컬럼의 데이터 타입 정보 { columnName: { type: 'numeric' | 'categorical' | 'datetime' | 'text', uniqueCount: number, ... } }
  generatedColumns: jsonb("generated_columns"), // 생성된 컬럼 메타데이터 { columnName: { transformType, config, createdAt } }
  data: jsonb("data").notNull(), // 실제 데이터 (행 배열)
  duckdbPath: text("duckdb_path"), // DuckDB 파일 경로
  rowCount: integer("row_count").notNull(),
  recommendedModels: text("recommended_models").array(), // 추천 통계 모델 목록 ['chi_square', 'anova', 'clustering', 'rfm', etc.]
  analysisMetadata: jsonb("analysis_metadata"), // 자동 분석 결과 메타데이터
  lastAnalyzedAt: timestamp("last_analyzed_at"), // 마지막 자동 분석 시간
  dcatMetadata: jsonb("dcat_metadata"), // DCAT 3.0 메타데이터 { metadataVersion, temporalStart, temporalEnd, qualityScore, qualityDetails, accessPolicy, provenance, collectedAt, refreshInterval }
  helpEnabled: boolean("help_enabled").notNull().default(true), // 분석 도움말 활성 여부 (false 시 메트릭 정의 있는 경우에만 제공)
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const savedReports = pgTable("saved_reports", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  sqlQuery: text("sql_query").notNull(),
  chartConfig: jsonb("chart_config").notNull(), // { chartType: string, datasetId?: string, columns?: string[], ...chartSettings }
  datasetId: varchar("dataset_id").references(() => analysisDatasets.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const etlIntegrations = pgTable("etl_integrations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  serviceType: text("service_type").notNull(), // "prometheus" | "clickhouse" | "grafana" | "kafka"
  url: text("url").notNull(),
  username: text("username"),
  password: text("password"),
  description: text("description"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// 통합 임베딩 테이블 (Knowledge Base + Dataset + Conversation)
export const embeddings = pgTable("embeddings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  content: text("content").notNull(),
  embedding: vector("embedding").notNull(),
  sourceType: text("source_type").notNull(), // "knowledge_base" | "dataset" | "conversation"
  sourceId: varchar("source_id").notNull(), // 원본 문서/데이터셋/대화 ID
  metadata: jsonb("metadata").notNull(), // { filename, fileType, chunkIndex, category, conversationId, datasetId, etc. }
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// 검색 로그 테이블 (프로덕션 모니터링)
export const searchLogs = pgTable("search_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  conversationId: varchar("conversation_id").references(() => conversations.id, { onDelete: "cascade" }),
  query: text("query").notNull(), // 사용자 검색 쿼리
  searchType: text("search_type").notNull(), // "knowledge_base" | "conversation" | "hybrid"
  resultCount: integer("result_count").notNull(), // 반환된 결과 수
  topK: integer("top_k").notNull(), // 요청한 결과 수
  executionTimeMs: integer("execution_time_ms").notNull(), // 검색 실행 시간 (밀리초)
  keywordMatchCount: integer("keyword_match_count").notNull().default(0), // 키워드 매칭 결과 수
  semanticMatchCount: integer("semantic_match_count").notNull().default(0), // 시맨틱 매칭 결과 수
  avgSimilarityScore: text("avg_similarity_score"), // 평균 유사도 점수 (문자열로 저장)
  maxSimilarityScore: text("max_similarity_score"), // 최고 유사도 점수
  minSimilarityScore: text("min_similarity_score"), // 최저 유사도 점수
  resultsMetadata: jsonb("results_metadata"), // 결과 상세 메타데이터 (similarity scores, source types)
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// 사용자 피드백 테이블
export const searchFeedback = pgTable("search_feedback", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  searchLogId: varchar("search_log_id").references(() => searchLogs.id, { onDelete: "cascade" }),
  conversationId: varchar("conversation_id").references(() => conversations.id, { onDelete: "cascade" }),
  messageId: varchar("message_id").references(() => messages.id, { onDelete: "cascade" }),
  feedbackType: text("feedback_type").notNull(), // "helpful" | "not_helpful" | "partially_helpful"
  relevanceScore: integer("relevance_score"), // 1-5 점수
  accuracyScore: integer("accuracy_score"), // 1-5 점수
  comment: text("comment"), // 사용자 자유 코멘트
  tags: text("tags").array(), // ["outdated", "incorrect", "missing_context", "perfect", etc.]
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertUserSchema = createInsertSchema(users).pick({
  username: true,
  password: true,
});

export const insertConversationSchema = createInsertSchema(conversations).omit({
  id: true,
  timestamp: true,
});

export const insertMessageSchema = createInsertSchema(messages).omit({
  id: true,
  timestamp: true,
});

export const insertSasIntegrationSchema = createInsertSchema(sasIntegrations).omit({
  id: true,
  createdAt: true,
});

export const insertSasJobSchema = createInsertSchema(sasJobs).omit({
  id: true,
  createdAt: true,
  executedAt: true,
});

export const insertSasDocumentSchema = createInsertSchema(sasDocuments).omit({
  id: true,
  createdAt: true,
});

export const insertModelSchema = createInsertSchema(models).omit({
  id: true,
  createdAt: true,
});

export const insertAnalysisDatasetSchema = createInsertSchema(analysisDatasets).omit({
  id: true,
  createdAt: true,
});

export const insertSavedReportSchema = createInsertSchema(savedReports).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertEtlIntegrationSchema = createInsertSchema(etlIntegrations).omit({
  id: true,
  createdAt: true,
});

export const insertSearchLogSchema = createInsertSchema(searchLogs).omit({
  id: true,
  createdAt: true,
});

export const insertSearchFeedbackSchema = createInsertSchema(searchFeedback).omit({
  id: true,
  createdAt: true,
});

// R 모듈 레지스트리 - 사용자 정의 R 코드 등록 및 관리
export const rModules = pgTable("r_modules", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  category: text("category").notNull(), // "timeseries" | "bayesian" | "ml" | "visualization" | "statistics" | "custom"
  version: text("version").notNull().default("1.0.0"),
  
  // R 코드 관련
  originalCode: text("original_code").notNull(), // 사용자가 업로드한 원본 R 코드
  refactoredCode: text("refactored_code"), // 시스템 규칙에 맞게 리팩토링된 코드
  entryFunction: text("entry_function").notNull(), // 메인 실행 함수명
  
  // 의존성 및 요구사항
  requiredPackages: text("required_packages").array(), // ["forecast", "ggplot2", "dplyr"]
  rVersion: text("r_version").default("4.0.0"), // 최소 R 버전
  
  // 파라미터 스키마 (입력 검증용)
  parameterSchema: jsonb("parameter_schema"), // { "data": { "type": "dataframe", "required": true }, "target": { "type": "string", "required": true } }
  
  // 데이터 매핑 정보
  columnMappings: jsonb("column_mappings"), // { "originalName": "systemName", "날짜": "date_column", ... }
  compatibleDatasets: text("compatible_datasets").array(), // 호환 가능한 데이터셋 ID 목록
  requiredColumnTypes: jsonb("required_column_types"), // { "date_column": "datetime", "value_column": "numeric" }
  
  // 출력 스키마
  outputSchema: jsonb("output_schema"), // { "predictions": "array", "metrics": "object", "plot": "base64" }
  
  // 상태 및 메타데이터
  status: text("status").notNull().default("pending"), // "pending" | "validated" | "approved" | "rejected" | "deprecated"
  isActive: boolean("is_active").notNull().default(true), // 활성화/비활성화 토글
  validationErrors: jsonb("validation_errors"), // 검증 실패 시 오류 목록
  runtimeConstraints: jsonb("runtime_constraints"), // { "maxMemoryMB": 2048, "maxExecutionSec": 300, "allowedOperations": [...] }
  
  // 보안
  securityScanResult: jsonb("security_scan_result"), // 보안 스캔 결과 (system() 호출 등 위험 함수 탐지)
  isSandboxed: boolean("is_sandboxed").notNull().default(true),
  
  // 감사 정보
  createdBy: varchar("created_by").references(() => users.id, { onDelete: "set null" }),
  approvedBy: varchar("approved_by").references(() => users.id, { onDelete: "set null" }),
  approvedAt: timestamp("approved_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// R 모듈 실행 로그
export const rModuleExecutions = pgTable("r_module_executions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  moduleId: varchar("module_id").notNull().references(() => rModules.id, { onDelete: "cascade" }),
  datasetId: varchar("dataset_id").references(() => analysisDatasets.id, { onDelete: "set null" }),
  
  // 실행 정보
  inputParameters: jsonb("input_parameters"), // 실행 시 전달된 파라미터
  appliedMappings: jsonb("applied_mappings"), // 실제 적용된 컬럼 매핑
  
  // 결과
  status: text("status").notNull().default("running"), // "running" | "completed" | "failed" | "timeout"
  result: jsonb("result"), // 실행 결과
  errorMessage: text("error_message"),
  
  // 성능 메트릭
  executionTimeMs: integer("execution_time_ms"),
  memoryUsedMB: integer("memory_used_mb"),
  cpuUsagePercent: integer("cpu_usage_percent"),
  
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertRModuleSchema = createInsertSchema(rModules).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

// 대시보드 테이블
export const dashboards = pgTable("dashboards", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  layout: jsonb("layout").notNull(), // 차트 위젯 배치 정보 [{ widgetId, x, y, w, h, chartConfig }]
  isPublic: boolean("is_public").notNull().default(false),
  createdBy: varchar("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertDashboardSchema = createInsertSchema(dashboards).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

// 분석 워크플로우 테이블
export const analysisWorkflows = pgTable("analysis_workflows", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  datasetId: varchar("dataset_id").references(() => analysisDatasets.id, { onDelete: "set null" }),
  steps: jsonb("steps").notNull(), // 워크플로우 단계들 [{ type, config, order }]
  schedule: text("schedule"), // cron 표현식 (예: "0 9 * * *")
  isActive: boolean("is_active").notNull().default(true),
  lastRunAt: timestamp("last_run_at"),
  lastRunStatus: text("last_run_status"), // "success" | "failed" | "running"
  lastRunResult: jsonb("last_run_result"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertAnalysisWorkflowSchema = createInsertSchema(analysisWorkflows).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

// 예측 모델 테이블
export const predictionModels = pgTable("prediction_models", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  datasetId: varchar("dataset_id").references(() => analysisDatasets.id, { onDelete: "cascade" }),
  modelType: text("model_type").notNull(), // "arima" | "prophet" | "xgboost" | "linear" | "auto" | "ensemble"
  targetColumn: text("target_column").notNull(),
  featureColumns: text("feature_columns").array(),
  hyperparameters: jsonb("hyperparameters"),
  metrics: jsonb("metrics"), // { mape, rmse, mae, r2 }
  trainedAt: timestamp("trained_at"),
  status: text("status").notNull().default("pending"), // "pending" | "training" | "ready" | "failed"
  predictions: jsonb("predictions"), // 예측 결과 데이터
  errorMessage: text("error_message"), // 학습 실패 시 오류 메시지
  // 앙상블 모델 관련 필드
  isEnsemble: boolean("is_ensemble").default(false), // 앙상블 모델 여부
  ensembleModels: text("ensemble_models").array(), // 조합할 모델 유형들 ["arima", "lstm", "xgboost"]
  ensembleWeights: jsonb("ensemble_weights"), // 모델별 가중치 {"arima": 0.4, "lstm": 0.6}
  ensembleStrategy: text("ensemble_strategy"), // "average" | "weighted" | "stacking" | "blending"
  ensembleResults: jsonb("ensemble_results"), // 개별 모델 결과 비교 데이터
  mlflowRunId: text("mlflow_run_id"), // MLflow experiment run ID (T003)
  bestParams: jsonb("best_params"), // Optuna best hyperparameters (T004)
  trainingJobId: text("training_job_id"), // BullMQ job ID (T002)
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertPredictionModelSchema = createInsertSchema(predictionModels).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

// 플랫폼 모듈 테이블 (대시보드, 워크플로우, 예측 분석 등)
export const platformModules = pgTable("platform_modules", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull().unique(), // "dashboard" | "workflow" | "prediction"
  displayName: text("display_name").notNull(), // "대시보드" | "워크플로우" | "예측 분석"
  description: text("description"),
  status: text("status").notNull().default("active"), // "active" | "inactive" | "maintenance"
  version: text("version").notNull().default("1.0.0"),
  isEnabled: boolean("is_enabled").notNull().default(true),
  config: jsonb("config"), // 모듈별 설정
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// 모듈 API 호출 로그 테이블
export const moduleApiLogs = pgTable("module_api_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  moduleId: varchar("module_id").references(() => platformModules.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull(),
  method: text("method").notNull(), // "GET" | "POST" | "PUT" | "DELETE"
  statusCode: integer("status_code"),
  responseTime: integer("response_time"), // ms
  requestBody: jsonb("request_body"),
  responseBody: jsonb("response_body"),
  errorMessage: text("error_message"),
  userId: varchar("user_id"),
  ipAddress: text("ip_address"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// 모듈 메트릭 테이블
export const moduleMetrics = pgTable("module_metrics", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  moduleId: varchar("module_id").references(() => platformModules.id, { onDelete: "cascade" }),
  metricType: text("metric_type").notNull(), // "api_calls" | "errors" | "latency" | "usage"
  value: integer("value").notNull(),
  metadata: jsonb("metadata"),
  recordedAt: timestamp("recorded_at").notNull().defaultNow(),
});

export const insertPlatformModuleSchema = createInsertSchema(platformModules).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertModuleApiLogSchema = createInsertSchema(moduleApiLogs).omit({
  id: true,
  createdAt: true,
});

export const insertModuleMetricSchema = createInsertSchema(moduleMetrics).omit({
  id: true,
  recordedAt: true,
});

// 쿼리 템플릿 - 분석 쿼리 저장/재사용
export const queryTemplates = pgTable("query_templates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  category: text("category").notNull(), // "통계분석" | "집계" | "필터링" | "시각화" | "기타"
  queryText: text("query_text").notNull(), // DuckDB SQL 쿼리
  parameters: jsonb("parameters"), // 파라미터 정의 (이름, 타입, 기본값)
  datasetType: text("dataset_type"), // 적용 가능한 데이터셋 타입
  tags: text("tags").array(), // 검색용 태그
  usageCount: integer("usage_count").notNull().default(0),
  isFavorite: boolean("is_favorite").notNull().default(false),
  createdBy: text("created_by"), // 생성자 (선택적)
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertQueryTemplateSchema = createInsertSchema(queryTemplates).omit({
  id: true,
  usageCount: true,
  createdAt: true,
  updatedAt: true,
});

// ============================================
// 문서 작성 지원 시스템 (Document Generation)
// ============================================

// 문서 템플릿 - 관리자가 등록하는 문서 양식
export const documentTemplates = pgTable("document_templates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(), // 템플릿 이름 (예: "사업계획서", "제안서")
  description: text("description"), // 템플릿 설명
  category: text("category").notNull(), // "business" | "proposal" | "report" | "contract" | "other"
  sections: jsonb("sections").notNull(), // 목차 구조 배열 [{ id, title, order, description, slotType, required, referenceKnowledge, referenceDocumentTracking }]
  templateFilePath: text("template_file_path"), // 양식 템플릿 파일 경로 (doc, docx, ppt, pptx, pdf)
  templateFileName: text("template_file_name"), // 원본 파일명
  isActive: boolean("is_active").notNull().default(true),
  usageCount: integer("usage_count").notNull().default(0),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// 사용자가 생성한 문서
export const generatedDocuments = pgTable("generated_documents", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  templateId: varchar("template_id").references(() => documentTemplates.id, { onDelete: "set null" }),
  conversationId: varchar("conversation_id").references(() => conversations.id, { onDelete: "cascade" }),
  title: text("title").notNull(), // 생성된 문서 제목
  status: text("status").notNull().default("draft"), // "draft" | "in_progress" | "completed" | "downloaded"
  sectionContents: jsonb("section_contents").notNull(), // { sectionId: { userInput, generatedContent, ragSources } }
  finalContent: text("final_content"), // 최종 통합된 문서 내용
  filePath: text("file_path"), // 생성된 DOC 파일 경로
  metadata: jsonb("metadata"), // 추가 메타데이터 (생성 시간, 모델 사용 등)
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// 문서 작성용 지식베이스 (목차별 임베딩)
export const documentKnowledge = pgTable("document_knowledge", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  templateId: varchar("template_id").references(() => documentTemplates.id, { onDelete: "cascade" }),
  sectionId: text("section_id").notNull(), // 목차 ID
  title: text("title").notNull(), // 참조 문서 제목
  content: text("content").notNull(), // 참조 내용
  sourceFile: text("source_file"), // 원본 파일명
  chunkIndex: integer("chunk_index").notNull().default(0),
  totalChunks: integer("total_chunks").notNull().default(1),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertDocumentTemplateSchema = createInsertSchema(documentTemplates).omit({
  id: true,
  usageCount: true,
  createdAt: true,
  updatedAt: true,
});

export const insertGeneratedDocumentSchema = createInsertSchema(generatedDocuments).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertDocumentKnowledgeSchema = createInsertSchema(documentKnowledge).omit({
  id: true,
  createdAt: true,
});

export const insertRModuleExecutionSchema = createInsertSchema(rModuleExecutions).omit({
  id: true,
  createdAt: true,
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;
export type Conversation = typeof conversations.$inferSelect;
export type InsertConversation = z.infer<typeof insertConversationSchema>;
export type Message = typeof messages.$inferSelect;
export type InsertMessage = z.infer<typeof insertMessageSchema>;
export type SasIntegration = typeof sasIntegrations.$inferSelect;
export type InsertSasIntegration = z.infer<typeof insertSasIntegrationSchema>;
export type SasJob = typeof sasJobs.$inferSelect;
export type InsertSasJob = z.infer<typeof insertSasJobSchema>;
export type SasDocument = typeof sasDocuments.$inferSelect;
export type InsertSasDocument = z.infer<typeof insertSasDocumentSchema>;
export type Model = typeof models.$inferSelect;
export type InsertModel = z.infer<typeof insertModelSchema>;
export type AnalysisDataset = typeof analysisDatasets.$inferSelect;
export type InsertAnalysisDataset = z.infer<typeof insertAnalysisDatasetSchema>;
export type SavedReport = typeof savedReports.$inferSelect;
export type InsertSavedReport = z.infer<typeof insertSavedReportSchema>;
export type EtlIntegration = typeof etlIntegrations.$inferSelect;
export type InsertEtlIntegration = z.infer<typeof insertEtlIntegrationSchema>;
export type Embedding = typeof embeddings.$inferSelect;
export type InsertEmbedding = z.infer<typeof insertEmbeddingSchema>;
export type SearchLog = typeof searchLogs.$inferSelect;
export type InsertSearchLog = z.infer<typeof insertSearchLogSchema>;
export type SearchFeedback = typeof searchFeedback.$inferSelect;
export type InsertSearchFeedback = z.infer<typeof insertSearchFeedbackSchema>;
export type RModule = typeof rModules.$inferSelect;
export type InsertRModule = z.infer<typeof insertRModuleSchema>;
export type RModuleExecution = typeof rModuleExecutions.$inferSelect;
export type InsertRModuleExecution = z.infer<typeof insertRModuleExecutionSchema>;
export type Dashboard = typeof dashboards.$inferSelect;
export type InsertDashboard = z.infer<typeof insertDashboardSchema>;
export type AnalysisWorkflow = typeof analysisWorkflows.$inferSelect;
export type InsertAnalysisWorkflow = z.infer<typeof insertAnalysisWorkflowSchema>;
export type PredictionModel = typeof predictionModels.$inferSelect;
export type InsertPredictionModel = z.infer<typeof insertPredictionModelSchema>;
export type PlatformModule = typeof platformModules.$inferSelect;
export type InsertPlatformModule = z.infer<typeof insertPlatformModuleSchema>;
export type ModuleApiLog = typeof moduleApiLogs.$inferSelect;
export type InsertModuleApiLog = z.infer<typeof insertModuleApiLogSchema>;
export type ModuleMetric = typeof moduleMetrics.$inferSelect;
export type InsertModuleMetric = z.infer<typeof insertModuleMetricSchema>;
export type QueryTemplate = typeof queryTemplates.$inferSelect;
export type InsertQueryTemplate = z.infer<typeof insertQueryTemplateSchema>;

// Embedding insert schema
export const insertEmbeddingSchema = createInsertSchema(embeddings).omit({
  id: true,
  createdAt: true,
});

// Visitor schema and types
export const insertVisitorSchema = createInsertSchema(visitors).omit({
  id: true,
  createdAt: true,
  lastVisit: true,
  visitCount: true,
});
export type InsertVisitor = z.infer<typeof insertVisitorSchema>;
export type Visitor = typeof visitors.$inferSelect;

// Document Template types
export type DocumentTemplate = typeof documentTemplates.$inferSelect;
export type InsertDocumentTemplate = z.infer<typeof insertDocumentTemplateSchema>;
export type GeneratedDocument = typeof generatedDocuments.$inferSelect;
export type InsertGeneratedDocument = z.infer<typeof insertGeneratedDocumentSchema>;
export type DocumentKnowledge = typeof documentKnowledge.$inferSelect;
export type InsertDocumentKnowledge = z.infer<typeof insertDocumentKnowledgeSchema>;

// 문서 템플릿 섹션 타입 정의
export interface DocumentSection {
  id: string;
  title: string;
  order: number;
  description: string;
  slotType: 'text' | 'textarea' | 'select' | 'multiselect';
  required: boolean;
  placeholder?: string;
  options?: string[]; // select/multiselect용
  referenceKnowledge?: boolean; // 지식베이스 참조 여부
  referenceDocumentTracking?: boolean; // 문서 추적관리 참조 여부
}

// 섹션별 콘텐츠 상태
export interface SectionContent {
  userInput: string;
  generatedContent?: string;
  ragSources?: Array<{
    id: string;
    content: string;
    similarity: number;
  }>;
  status: 'pending' | 'filled' | 'generated';
}

// ===== 문서 추적관리 시스템 (Weekly Report Tracking) =====

// 문서 추적 카테고리
export const trackedDocumentCategories = pgTable("tracked_document_categories", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull().unique(),
  description: text("description"),
  period: text("period").notNull().default("weekly"), // 주기: weekly(주간), monthly(월간), quarterly(분기), yearly(연간), custom(기타)
  isSystem: boolean("is_system").notNull().default(false), // 시스템 기본 카테고리 여부
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// 추적 대상 문서 (주간보고, 월간보고 등)
export const trackedDocuments = pgTable("tracked_documents", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: text("title").notNull(),
  filename: text("filename").notNull(),
  fileType: text("file_type").notNull(), // "pdf" | "ppt" | "pptx"
  fileSize: integer("file_size").notNull(),
  categoryId: varchar("category_id").references(() => trackedDocumentCategories.id, { onDelete: "set null" }),
  weekNumber: integer("week_number"), // 주차 번호 (주간보고용, 예: 40)
  year: integer("year"), // 년도 (예: 2025)
  yearMonth: integer("year_month"), // 년월 코드 (월간보고용, YYMM 형식, 예: 2507 = 25년 7월)
  reportDate: timestamp("report_date"), // 보고일
  projectName: text("project_name"), // 프로젝트명
  author: text("author"), // 작성자
  rawContent: text("raw_content"), // 원문 텍스트
  structuredData: jsonb("structured_data"), // 구조화된 데이터 (공정률, 팀별 업무 등)
  isIndexed: boolean("is_indexed").notNull().default(false),
  isGraphIndexed: boolean("is_graph_indexed").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Graph RAG 노드 (엔티티)
export const documentGraphNodes = pgTable("document_graph_nodes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  documentId: varchar("document_id").references(() => trackedDocuments.id, { onDelete: "cascade" }),
  nodeType: text("node_type").notNull(), // "project" | "team" | "system" | "task" | "issue" | "metric" | "milestone"
  name: text("name").notNull(),
  properties: jsonb("properties"), // 노드별 속성 (예: { progress: 43.5, status: "진행중" })
  weekNumber: integer("week_number"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Graph RAG 엣지 (관계)
export const documentGraphEdges = pgTable("document_graph_edges", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sourceNodeId: varchar("source_node_id").references(() => documentGraphNodes.id, { onDelete: "cascade" }),
  targetNodeId: varchar("target_node_id").references(() => documentGraphNodes.id, { onDelete: "cascade" }),
  relationType: text("relation_type").notNull(), // "belongs_to" | "responsible_for" | "blocks" | "depends_on" | "changed_in"
  properties: jsonb("properties"), // 관계 속성 (예: { changeType: "increase", delta: 2.5 })
  weekNumber: integer("week_number"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// 주차별 변경 추적 (Change Tracking)
export const documentChangeTracking = pgTable("document_change_tracking", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  fromDocumentId: varchar("from_document_id").references(() => trackedDocuments.id, { onDelete: "cascade" }),
  toDocumentId: varchar("to_document_id").references(() => trackedDocuments.id, { onDelete: "cascade" }),
  changeType: text("change_type").notNull(), // "progress" | "issue" | "task" | "team" | "schedule"
  entityName: text("entity_name").notNull(), // 변경된 엔티티명
  previousValue: text("previous_value"),
  currentValue: text("current_value"),
  changeSummary: text("change_summary"), // LLM 생성 변경 요약
  significance: text("significance").notNull().default("medium"), // "low" | "medium" | "high" | "critical"
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Insert Schemas
export const insertTrackedDocumentCategorySchema = createInsertSchema(trackedDocumentCategories).omit({
  id: true,
  createdAt: true,
});

export const insertTrackedDocumentSchema = createInsertSchema(trackedDocuments).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertDocumentGraphNodeSchema = createInsertSchema(documentGraphNodes).omit({
  id: true,
  createdAt: true,
});

export const insertDocumentGraphEdgeSchema = createInsertSchema(documentGraphEdges).omit({
  id: true,
  createdAt: true,
});

export const insertDocumentChangeTrackingSchema = createInsertSchema(documentChangeTracking).omit({
  id: true,
  createdAt: true,
});

// Types
export type TrackedDocumentCategory = typeof trackedDocumentCategories.$inferSelect;
export type InsertTrackedDocumentCategory = z.infer<typeof insertTrackedDocumentCategorySchema>;

export type TrackedDocument = typeof trackedDocuments.$inferSelect;
export type InsertTrackedDocument = z.infer<typeof insertTrackedDocumentSchema>;

export type DocumentGraphNode = typeof documentGraphNodes.$inferSelect;
export type InsertDocumentGraphNode = z.infer<typeof insertDocumentGraphNodeSchema>;

export type DocumentGraphEdge = typeof documentGraphEdges.$inferSelect;
export type InsertDocumentGraphEdge = z.infer<typeof insertDocumentGraphEdgeSchema>;

export type DocumentChangeTracking = typeof documentChangeTracking.$inferSelect;
export type InsertDocumentChangeTracking = z.infer<typeof insertDocumentChangeTrackingSchema>;

export const sqlAuditLogs = pgTable("sql_audit_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  conversationId: varchar("conversation_id"),
  userQuestion: text("user_question"),
  datasetId: varchar("dataset_id"),
  originalSql: text("original_sql").notNull(),
  sanitizedSql: text("sanitized_sql"),
  valid: boolean("valid").notNull(),
  error: text("error"),
  warnings: jsonb("warnings"),
  metrics: jsonb("metrics"),
  executionTimeMs: integer("execution_time_ms"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertSqlAuditLogSchema = createInsertSchema(sqlAuditLogs).omit({ id: true, createdAt: true });
export type SqlAuditLog = typeof sqlAuditLogs.$inferSelect;
export type InsertSqlAuditLog = z.infer<typeof insertSqlAuditLogSchema>;

// ===== Semantic Metric Registry =====
// 데이터셋별로 사전 정의된 KPI 메트릭. LLM이 자유 SQL을 추측하는 대신
// 이 카탈로그에서 메트릭을 선택 → SQL 템플릿 자동 완성으로 신뢰성 향상
export const metricDefinitions = pgTable("metric_definitions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  datasetId: varchar("dataset_id").references(() => analysisDatasets.id, { onDelete: "cascade" }).notNull(),
  name: text("name").notNull(),                      // 내부 식별자 (예: net_revenue)
  displayName: text("display_name").notNull(),       // 화면 표시명 (예: 순매출액)
  description: text("description").notNull(),        // 비즈니스 정의 (예: 반품·취소 제외한 실매출)
  sqlExpression: text("sql_expression").notNull(),   // SQL 집계식 (예: SUM("판매금액"))
  filters: text("filters"),                          // 기본 WHERE 조건 (예: "상태" != '취소')
  dimensions: text("dimensions").array(),            // 허용된 GROUP BY 컬럼 목록
  keywords: text("keywords").array(),                // 매칭용 한국어 키워드 (예: ['매출', '판매액', '매출액'])
  aggregationType: text("aggregation_type").notNull().default("sum"), // sum | count | avg | custom
  constraints: jsonb("constraints"),                 // { maxDateRangeDays, requiredDimensions, allowedAggregations }
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertMetricDefinitionSchema = createInsertSchema(metricDefinitions).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type MetricDefinition = typeof metricDefinitions.$inferSelect;
export type InsertMetricDefinition = z.infer<typeof insertMetricDefinitionSchema>;

// ===== Column Business Metadata =====
// 컬럼별 비즈니스 맥락 정보. SQL 생성 프롬프트에 주입하여
// "이 컬럼이 무엇을 의미하는가"를 LLM에게 명확히 전달
export const columnBusinessMetadata = pgTable("column_business_metadata", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  datasetId: varchar("dataset_id").references(() => analysisDatasets.id, { onDelete: "cascade" }).notNull(),
  columnName: text("column_name").notNull(),         // 원본 컬럼명 (한글 가능)
  businessDescription: text("business_description"), // 비즈니스 설명 (예: "부가세 포함 결제 총액")
  aggregationHint: text("aggregation_hint"),         // sum | avg | count | none (집계 방식 힌트)
  allowedValues: text("allowed_values").array(),     // 허용 값 목록 (범주형 컬럼)
  exampleValues: text("example_values").array(),     // 실제 예시 값
  aliases: text("aliases").array(),                  // 동의어/별칭 (예: ['매출', '판매금액', 'revenue'])
  isPrimaryKey: boolean("is_primary_key").default(false),
  isMeasure: boolean("is_measure").default(false),   // 측정값(집계 가능) 여부
  isDimension: boolean("is_dimension").default(false), // 차원(GROUP BY) 여부
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertColumnBusinessMetadataSchema = createInsertSchema(columnBusinessMetadata).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type ColumnBusinessMetadata = typeof columnBusinessMetadata.$inferSelect;
export type InsertColumnBusinessMetadata = z.infer<typeof insertColumnBusinessMetadataSchema>;

// ===== Text-to-SQL 자체 평가 시스템 =====
// 골드 SQL 테스트 케이스: 질문 + 정답 SQL + 데이터셋
export const sqlEvalCases = pgTable("sql_eval_cases", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  question: text("question").notNull(),            // 평가용 한국어 자연어 질문
  goldSql: text("gold_sql").notNull(),             // 정답(Gold) SQL
  datasetId: varchar("dataset_id").references(() => analysisDatasets.id, { onDelete: "cascade" }).notNull(),
  description: text("description"),               // 케이스 설명 (선택)
  difficulty: text("difficulty").default("medium"), // easy | medium | hard
  category: text("category").default("general"),   // 분류 태그 (aggregation, join, filter 등)
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertSqlEvalCaseSchema = createInsertSchema(sqlEvalCases).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type SqlEvalCase = typeof sqlEvalCases.$inferSelect;
export type InsertSqlEvalCase = z.infer<typeof insertSqlEvalCaseSchema>;

// 평가 실행 결과: 1회 전체 평가 결과 집계
export const sqlEvalRuns = pgTable("sql_eval_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),                    // 실행 이름 (예: "2025-03 릴리즈 v2.3")
  totalCases: integer("total_cases").notNull().default(0),
  passedCases: integer("passed_cases").notNull().default(0),  // EX 통과 케이스
  validSqlCases: integer("valid_sql_cases").notNull().default(0), // 유효 SQL 생성 케이스
  exScore: integer("ex_score").notNull().default(0),          // Execution Accuracy (%)
  validSqlPct: integer("valid_sql_pct").notNull().default(0),  // Valid SQL %
  avgResponseMs: integer("avg_response_ms").notNull().default(0), // 평균 응답시간 (ms)
  caseResults: jsonb("case_results"),              // 각 케이스별 상세 결과 배열
  modelName: text("model_name"),                   // 사용된 LLM 모델명
  notes: text("notes"),                            // 메모
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertSqlEvalRunSchema = createInsertSchema(sqlEvalRuns).omit({
  id: true, createdAt: true,
});
export type SqlEvalRun = typeof sqlEvalRuns.$inferSelect;
export type InsertSqlEvalRun = z.infer<typeof insertSqlEvalRunSchema>;

// ===== 언어 파이프라인 시스템 =====

// 도메인 임베딩 모델 레지스트리: 사용자가 개발/등록한 도메인 특화 임베딩 모델
export const domainEmbeddingModels = pgTable("domain_embedding_models", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),                         // 모델 표시명 (예: "의료 도메인 임베딩")
  modelPath: text("model_path").notNull(),               // Ollama 경로 또는 파일 경로
  domain: text("domain").notNull(),                     // 도메인 (수학, 의료, 법률, 금융, 일반)
  dimension: integer("dimension").notNull().default(768), // 임베딩 차원
  weight: text("weight").notNull().default("0.5"),       // 하이브리드 융합 가중치 (0.0~1.0)
  isActive: boolean("is_active").notNull().default(true),
  isBaseModel: boolean("is_base_model").notNull().default(false), // 기본 임베딩 모델 여부 (nomic-embed-text 등)
  description: text("description"),
  status: text("status").notNull().default("active"),    // active | training | error | pending
  performanceMetrics: jsonb("performance_metrics"),      // { precision, recall, f1, speed_ms }
  trainingConfig: jsonb("training_config"),              // 파인튜닝 설정
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertDomainEmbeddingModelSchema = createInsertSchema(domainEmbeddingModels).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type DomainEmbeddingModel = typeof domainEmbeddingModels.$inferSelect;
export type InsertDomainEmbeddingModel = z.infer<typeof insertDomainEmbeddingModelSchema>;

// 전문가 LLM 프로파일: 도메인별 특화 언어 모델 설정
export const expertLlmProfiles = pgTable("expert_llm_profiles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),                          // 전문가명 (예: "수학/통계 전문가")
  domain: text("domain").notNull(),                     // 도메인 (수학, 언어, 통계, 코드, 추론, 일반)
  modelPath: text("model_path").notNull(),               // Ollama 모델 경로
  intentTypes: text("intent_types").array(),             // 처리할 인텐트 유형 배열
  systemPrompt: text("system_prompt"),                   // 도메인 특화 시스템 프롬프트
  priority: integer("priority").notNull().default(0),    // 우선순위 (높을수록 먼저)
  isActive: boolean("is_active").notNull().default(true),
  temperature: text("temperature").notNull().default("0.3"),
  maxTokens: integer("max_tokens").notNull().default(2048),
  confidenceThreshold: text("confidence_threshold").notNull().default("0.6"), // 라우팅 최소 신뢰도
  description: text("description"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertExpertLlmProfileSchema = createInsertSchema(expertLlmProfiles).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type ExpertLlmProfile = typeof expertLlmProfiles.$inferSelect;
export type InsertExpertLlmProfile = z.infer<typeof insertExpertLlmProfileSchema>;

// 언어 파이프라인 설정
export const pipelineConfigs = pgTable("pipeline_configs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  isActive: boolean("is_active").notNull().default(false), // 활성 설정은 1개만 허용
  // 임베딩 전략
  embeddingFusionStrategy: text("embedding_fusion_strategy").notNull().default("weighted"), // weighted | max_pool | concat
  baseEmbeddingWeight: text("base_embedding_weight").notNull().default("0.4"), // 기본 모델 가중치
  // 라우팅 전략
  routingStrategy: text("routing_strategy").notNull().default("single_best"),  // single_best | top_k | all_experts
  topKExperts: integer("top_k_experts").notNull().default(2),
  // 답변 합성 전략
  synthesisStrategy: text("synthesis_strategy").notNull().default("weighted_merge"), // weighted_merge | chain_of_thought | voting
  // 인지검색 설정
  enableCognitiveSearch: boolean("enable_cognitive_search").notNull().default(true),
  enableQueryExpansion: boolean("enable_query_expansion").notNull().default(true),
  description: text("description"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertPipelineConfigSchema = createInsertSchema(pipelineConfigs).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type PipelineConfig = typeof pipelineConfigs.$inferSelect;
export type InsertPipelineConfig = z.infer<typeof insertPipelineConfigSchema>;

// 파이프라인 실행 히스토리
export const pipelineRuns = pgTable("pipeline_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  query: text("query").notNull(),
  expandedQueries: text("expanded_queries").array(),     // 인지검색으로 확장된 쿼리 목록
  detectedIntent: text("detected_intent"),
  intentConfidence: text("intent_confidence"),
  hybridEmbeddingDim: integer("hybrid_embedding_dim"),   // 융합 후 임베딩 차원
  modelsUsed: text("models_used").array(),               // 임베딩 모델 목록
  selectedExperts: text("selected_experts").array(),     // 선택된 전문가 LLM 목록
  expertResponses: jsonb("expert_responses"),            // [{ expert, model, response, score }]
  synthesisStrategy: text("synthesis_strategy"),
  finalResponse: text("final_response"),
  executionTimeMs: integer("execution_time_ms"),
  status: text("status").notNull().default("success"),   // success | partial | error
  errorDetail: text("error_detail"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertPipelineRunSchema = createInsertSchema(pipelineRuns).omit({
  id: true, createdAt: true,
});
export type PipelineRun = typeof pipelineRuns.$inferSelect;
export type InsertPipelineRun = z.infer<typeof insertPipelineRunSchema>;

export const languageChatPipelines = pgTable("language_chat_pipelines", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  steps: jsonb("steps").$type<ChatGraph["steps"]>().notNull(),
  isDefault: boolean("is_default").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});
