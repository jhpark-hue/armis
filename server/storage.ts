import { type User, type InsertUser, type Conversation, type InsertConversation, type Message, type InsertMessage, type SasIntegration, type InsertSasIntegration, type SasJob, type InsertSasJob, type SasDocument, type InsertSasDocument, type Model, type InsertModel, type AnalysisDataset, type InsertAnalysisDataset, type EtlIntegration, type InsertEtlIntegration, type Embedding, type InsertEmbedding, type SearchLog, type InsertSearchLog, type SearchFeedback, type InsertSearchFeedback, type RModule, type InsertRModule, type RModuleExecution, type InsertRModuleExecution, type Dashboard, type InsertDashboard, type AnalysisWorkflow, type InsertAnalysisWorkflow, type PredictionModel, type InsertPredictionModel, type PlatformModule, type InsertPlatformModule, type ModuleApiLog, type InsertModuleApiLog, type ModuleMetric, type InsertModuleMetric, type Visitor, type InsertVisitor, type QueryTemplate, type InsertQueryTemplate, type DocumentTemplate, type InsertDocumentTemplate, type GeneratedDocument, type InsertGeneratedDocument, type DocumentKnowledge, type InsertDocumentKnowledge, type TrackedDocumentCategory, type InsertTrackedDocumentCategory, type TrackedDocument, type InsertTrackedDocument, type DocumentGraphNode, type InsertDocumentGraphNode, type DocumentGraphEdge, type InsertDocumentGraphEdge, type DocumentChangeTracking, type InsertDocumentChangeTracking, type SqlAuditLog, type InsertSqlAuditLog, type MetricDefinition, type InsertMetricDefinition, type ColumnBusinessMetadata, type InsertColumnBusinessMetadata, type SqlEvalCase, type InsertSqlEvalCase, type SqlEvalRun, type InsertSqlEvalRun } from "@shared/schema";
import { randomUUID } from "crypto";
import { db } from "./db";
import { models, analysisDatasets, etlIntegrations, embeddings, searchLogs, searchFeedback, rModules, rModuleExecutions, sasIntegrations, sasJobs, sasDocuments, dashboards, analysisWorkflows, predictionModels, platformModules, moduleApiLogs, moduleMetrics, visitors, queryTemplates, documentTemplates, generatedDocuments, documentKnowledge, trackedDocumentCategories, trackedDocuments, documentGraphNodes, documentGraphEdges, documentChangeTracking, sqlAuditLogs, metricDefinitions, columnBusinessMetadata, sqlEvalCases, sqlEvalRuns } from "@shared/schema";
import { eq, and, sql, desc, gte, or, inArray, between, lte, count, type SQL } from "drizzle-orm";

type SasJobUpdate = Partial<InsertSasJob> & {
  executedAt?: Date | null;
};

export interface IStorage {
  getUser(id: string): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  
  getConversations(): Promise<Conversation[]>;
  getConversation(id: string): Promise<Conversation | undefined>;
  createConversation(conversation: InsertConversation, id?: string): Promise<Conversation>;
  deleteConversation(id: string): Promise<boolean>;
  updateConversation(id: string, conversation: Partial<InsertConversation>): Promise<Conversation | undefined>;
  
  getMessages(conversationId: string): Promise<Message[]>;
  createMessage(message: InsertMessage): Promise<Message>;
  
  getSasIntegrations(): Promise<SasIntegration[]>;
  getSasIntegration(id: string): Promise<SasIntegration | undefined>;
  createSasIntegration(integration: InsertSasIntegration): Promise<SasIntegration>;
  updateSasIntegration(id: string, integration: Partial<InsertSasIntegration>): Promise<SasIntegration | undefined>;
  deleteSasIntegration(id: string): Promise<boolean>;
  toggleSasIntegration(id: string): Promise<SasIntegration | undefined>;
  
  getSasJobs(integrationId?: string): Promise<SasJob[]>;
  getSasJob(id: string): Promise<SasJob | undefined>;
  createSasJob(job: InsertSasJob): Promise<SasJob>;
  updateSasJob(id: string, job: SasJobUpdate): Promise<SasJob | undefined>;
  deleteSasJob(id: string): Promise<boolean>;
  
  getSasDocuments(accessFilter?: SQL): Promise<SasDocument[]>;
  getSasDocument(id: string): Promise<SasDocument | undefined>;
  createSasDocument(document: InsertSasDocument): Promise<SasDocument>;
  deleteSasDocument(id: string): Promise<boolean>;
  updateSasDocumentIndexStatus(id: string, isIndexed: boolean, accessFilter?: SQL): Promise<SasDocument | undefined>;
  
  getModels(): Promise<Model[]>;
  getModel(id: string): Promise<Model | undefined>;
  getEnabledModels(category?: string): Promise<Model[]>;
  getFirstEnabledModel(category?: string): Promise<Model | undefined>;
  createModel(model: InsertModel): Promise<Model>;
  updateModel(id: string, model: Partial<InsertModel>): Promise<Model | undefined>;
  deleteModel(id: string): Promise<boolean>;
  toggleModel(id: string): Promise<Model | undefined>;
  
  getAnalysisDatasets(): Promise<AnalysisDataset[]>;
  getAnalysisDataset(id: string): Promise<AnalysisDataset | undefined>;
  getAnalysisDatasetsByIds(ids: string[]): Promise<AnalysisDataset[]>;
  createAnalysisDataset(dataset: InsertAnalysisDataset): Promise<AnalysisDataset>;
  updateAnalysisDataset(id: string, dataset: Partial<InsertAnalysisDataset>): Promise<AnalysisDataset | undefined>;
  deleteAnalysisDataset(id: string): Promise<boolean>;
  
  getEtlIntegrations(): Promise<EtlIntegration[]>;
  getEtlIntegration(id: string): Promise<EtlIntegration | undefined>;
  createEtlIntegration(integration: InsertEtlIntegration): Promise<EtlIntegration>;
  updateEtlIntegration(id: string, integration: Partial<InsertEtlIntegration>): Promise<EtlIntegration | undefined>;
  deleteEtlIntegration(id: string): Promise<boolean>;
  toggleEtlIntegration(id: string): Promise<EtlIntegration | undefined>;
  
  // 통합 임베딩 스토어 메서드
  createEmbedding(embedding: InsertEmbedding): Promise<Embedding>;
  createEmbeddings(embeddings: InsertEmbedding[]): Promise<Embedding[]>;
  replaceKnowledgeEmbeddings(documentId: string, chunks: InsertEmbedding[]): Promise<boolean>;
  searchEmbeddings(query: number[], sourceType?: string, sourceId?: string, topK?: number, allowedSourceIds?: string[]): Promise<Array<Embedding & { similarity: number }>>;
  searchEmbeddingsByKeyword(keywords: string[], sourceType?: string, sourceId?: string, topK?: number, allowedSourceIds?: string[], preferredPhrases?: string[], contextPhrases?: string[]): Promise<Embedding[]>;
  deleteEmbeddingsBySource(sourceType: string, sourceId: string): Promise<number>;
  getEmbeddingsCount(sourceType?: string, sourceId?: string): Promise<number>;
  getEmbeddingFilenames(sourceType: string, sourceId: string): Promise<string[]>;
  getAllEmbeddings(sourceType?: string): Promise<Embedding[]>;
  getAllEmbeddingsBatch(offset: number, limit: number, sourceType?: string): Promise<Embedding[]>;
  getNonZeroEmbeddingsCount(sourceType?: string): Promise<number>;
  getEmbeddingsByIds(ids: string[]): Promise<Embedding[]>;
  
  // 검색 모니터링 메서드
  createSearchLog(log: InsertSearchLog): Promise<SearchLog>;
  getSearchLogs(limit?: number, dateFrom?: Date): Promise<SearchLog[]>;
  getSearchLogById(id: string): Promise<SearchLog | undefined>;
  getSearchLogStats(dateFrom?: Date): Promise<{
    totalSearches: number;
    avgExecutionTime: number;
    avgResultCount: number;
    avgSimilarityScore: number;
    keywordMatchRate: number;
  }>;
  
  // 사용자 피드백 메서드
  createSearchFeedback(feedback: InsertSearchFeedback): Promise<SearchFeedback>;
  getSearchFeedback(searchLogId?: string, limit?: number): Promise<SearchFeedback[]>;
  getSearchFeedbackStats(dateFrom?: Date): Promise<{
    totalFeedback: number;
    avgRelevanceScore: number;
    avgAccuracyScore: number;
    feedbackDistribution: Record<string, number>;
  }>;
  
  // R 모듈 레지스트리 메서드
  getRModules(category?: string, status?: string): Promise<RModule[]>;
  getRModule(id: string): Promise<RModule | undefined>;
  createRModule(module: InsertRModule): Promise<RModule>;
  updateRModule(id: string, module: Partial<InsertRModule>): Promise<RModule | undefined>;
  deleteRModule(id: string): Promise<boolean>;
  approveRModule(id: string, approvedBy: string): Promise<RModule | undefined>;
  toggleRModule(id: string): Promise<RModule | undefined>;
  
  // R 모듈 실행 로그 메서드
  createRModuleExecution(execution: InsertRModuleExecution): Promise<RModuleExecution>;
  updateRModuleExecution(id: string, execution: Partial<InsertRModuleExecution>): Promise<RModuleExecution | undefined>;
  getRModuleExecutions(moduleId: string, limit?: number): Promise<RModuleExecution[]>;
  
  // 대시보드 메서드
  getDashboards(): Promise<Dashboard[]>;
  getDashboard(id: string): Promise<Dashboard | undefined>;
  createDashboard(dashboard: InsertDashboard): Promise<Dashboard>;
  updateDashboard(id: string, dashboard: Partial<InsertDashboard>): Promise<Dashboard | undefined>;
  deleteDashboard(id: string): Promise<boolean>;
  
  // 워크플로우 메서드
  getWorkflows(): Promise<AnalysisWorkflow[]>;
  getWorkflow(id: string): Promise<AnalysisWorkflow | undefined>;
  createWorkflow(workflow: InsertAnalysisWorkflow): Promise<AnalysisWorkflow>;
  updateWorkflow(id: string, workflow: Partial<InsertAnalysisWorkflow>): Promise<AnalysisWorkflow | undefined>;
  deleteWorkflow(id: string): Promise<boolean>;
  
  // 예측 모델 메서드
  getPredictionModels(): Promise<PredictionModel[]>;
  getPredictionModel(id: string): Promise<PredictionModel | undefined>;
  createPredictionModel(model: InsertPredictionModel): Promise<PredictionModel>;
  updatePredictionModel(id: string, model: Partial<InsertPredictionModel>): Promise<PredictionModel | undefined>;
  deletePredictionModel(id: string): Promise<boolean>;
  
  // 플랫폼 모듈 메서드
  getPlatformModules(): Promise<PlatformModule[]>;
  getPlatformModule(id: string): Promise<PlatformModule | undefined>;
  getPlatformModuleByName(name: string): Promise<PlatformModule | undefined>;
  createPlatformModule(module: InsertPlatformModule): Promise<PlatformModule>;
  updatePlatformModule(id: string, module: Partial<InsertPlatformModule>): Promise<PlatformModule | undefined>;
  deletePlatformModule(id: string): Promise<boolean>;
  
  // 모듈 API 로그 메서드
  createModuleApiLog(log: InsertModuleApiLog): Promise<ModuleApiLog>;
  getModuleApiLogs(moduleId?: string, limit?: number): Promise<ModuleApiLog[]>;
  
  // 모듈 메트릭 메서드
  createModuleMetric(metric: InsertModuleMetric): Promise<ModuleMetric>;
  getModuleMetrics(moduleId: string, metricType?: string, limit?: number): Promise<ModuleMetric[]>;
  getModuleMetricsSummary(moduleId: string): Promise<{
    totalApiCalls: number;
    totalErrors: number;
    avgLatency: number;
  }>;
  
  // 방문자 (브라우저 토큰 기반 간편 로그인) 메서드
  getVisitorByToken(token: string): Promise<Visitor | undefined>;
  getVisitorByIp(ipAddress: string): Promise<Visitor | undefined>;
  createVisitor(visitor: InsertVisitor): Promise<Visitor>;
  updateVisitorLastVisit(id: string): Promise<Visitor | undefined>;
  
  // 쿼리 템플릿 메서드
  getQueryTemplates(category?: string): Promise<QueryTemplate[]>;
  getQueryTemplate(id: string): Promise<QueryTemplate | undefined>;
  createQueryTemplate(template: InsertQueryTemplate): Promise<QueryTemplate>;
  updateQueryTemplate(id: string, template: Partial<InsertQueryTemplate>): Promise<QueryTemplate | undefined>;
  deleteQueryTemplate(id: string): Promise<boolean>;
  incrementQueryTemplateUsage(id: string): Promise<QueryTemplate | undefined>;
  toggleQueryTemplateFavorite(id: string): Promise<QueryTemplate | undefined>;
  searchQueryTemplates(searchText: string): Promise<QueryTemplate[]>;
  
  // 문서 템플릿 관련 메서드
  getDocumentTemplates(category?: string): Promise<DocumentTemplate[]>;
  getDocumentTemplate(id: string): Promise<DocumentTemplate | undefined>;
  createDocumentTemplate(template: InsertDocumentTemplate): Promise<DocumentTemplate>;
  updateDocumentTemplate(id: string, template: Partial<InsertDocumentTemplate>): Promise<DocumentTemplate | undefined>;
  deleteDocumentTemplate(id: string): Promise<boolean>;
  incrementDocumentTemplateUsage(id: string): Promise<DocumentTemplate | undefined>;
  
  // 생성된 문서 관련 메서드
  getGeneratedDocuments(conversationId?: string): Promise<GeneratedDocument[]>;
  getGeneratedDocument(id: string): Promise<GeneratedDocument | undefined>;
  createGeneratedDocument(doc: InsertGeneratedDocument): Promise<GeneratedDocument>;
  updateGeneratedDocument(id: string, doc: Partial<InsertGeneratedDocument>): Promise<GeneratedDocument | undefined>;
  deleteGeneratedDocument(id: string): Promise<boolean>;
  
  // 문서 지식베이스 관련 메서드
  getDocumentKnowledge(templateId: string, sectionId?: string): Promise<DocumentKnowledge[]>;
  createDocumentKnowledge(knowledge: InsertDocumentKnowledge): Promise<DocumentKnowledge>;
  createDocumentKnowledgeBatch(knowledgeList: InsertDocumentKnowledge[]): Promise<DocumentKnowledge[]>;
  deleteDocumentKnowledge(id: string): Promise<boolean>;
  deleteDocumentKnowledgeByTemplate(templateId: string): Promise<number>;
  
  // 문서 추적관리 (Document Tracking) 메서드
  getTrackedDocumentCategories(): Promise<TrackedDocumentCategory[]>;
  getTrackedDocumentCategory(id: string): Promise<TrackedDocumentCategory | undefined>;
  createTrackedDocumentCategory(category: InsertTrackedDocumentCategory): Promise<TrackedDocumentCategory>;
  updateTrackedDocumentCategory(id: string, category: Partial<InsertTrackedDocumentCategory>): Promise<TrackedDocumentCategory | undefined>;
  deleteTrackedDocumentCategory(id: string): Promise<boolean>;
  
  getTrackedDocuments(categoryId?: string): Promise<TrackedDocument[]>;
  getTrackedDocument(id: string): Promise<TrackedDocument | undefined>;
  getTrackedDocumentsByWeekRange(fromWeek: number, toWeek: number, categoryId?: string): Promise<TrackedDocument[]>;
  getTrackedDocumentsByYearMonthRange(fromYearMonth: number, toYearMonth: number, categoryId?: string): Promise<TrackedDocument[]>;
  createTrackedDocument(doc: InsertTrackedDocument): Promise<TrackedDocument>;
  updateTrackedDocument(id: string, doc: Partial<InsertTrackedDocument>): Promise<TrackedDocument | undefined>;
  deleteTrackedDocument(id: string): Promise<boolean>;
  updateTrackedDocumentIndexStatus(id: string, isIndexed: boolean, isGraphIndexed: boolean): Promise<TrackedDocument | undefined>;
  
  // Graph RAG 노드/엣지 메서드
  getDocumentGraphNodes(documentId?: string, nodeType?: string): Promise<DocumentGraphNode[]>;
  createDocumentGraphNode(node: InsertDocumentGraphNode): Promise<DocumentGraphNode>;
  createDocumentGraphNodes(nodes: InsertDocumentGraphNode[]): Promise<DocumentGraphNode[]>;
  deleteDocumentGraphNodesByDocument(documentId: string): Promise<number>;
  
  getDocumentGraphEdges(documentId?: string): Promise<DocumentGraphEdge[]>;
  createDocumentGraphEdge(edge: InsertDocumentGraphEdge): Promise<DocumentGraphEdge>;
  createDocumentGraphEdges(edges: InsertDocumentGraphEdge[]): Promise<DocumentGraphEdge[]>;
  
  // 변경 추적 메서드
  getDocumentChangeTracking(fromDocumentId?: string, toDocumentId?: string): Promise<DocumentChangeTracking[]>;
  createDocumentChangeTracking(change: InsertDocumentChangeTracking): Promise<DocumentChangeTracking>;
  createDocumentChangeTrackingBatch(changes: InsertDocumentChangeTracking[]): Promise<DocumentChangeTracking[]>;

  createSqlAuditLog(log: InsertSqlAuditLog): Promise<SqlAuditLog>;
  getSqlAuditLogs(limit?: number): Promise<SqlAuditLog[]>;

  // Semantic Metric Registry
  getMetricDefinitions(datasetId: string): Promise<MetricDefinition[]>;
  getMetricDefinition(id: string): Promise<MetricDefinition | undefined>;
  createMetricDefinition(metric: InsertMetricDefinition): Promise<MetricDefinition>;
  updateMetricDefinition(id: string, update: Partial<InsertMetricDefinition>): Promise<MetricDefinition | undefined>;
  deleteMetricDefinition(id: string): Promise<boolean>;
  countMetricsByDataset(): Promise<Record<string, number>>;

  // Column Business Metadata
  getColumnBusinessMetadata(datasetId: string): Promise<ColumnBusinessMetadata[]>;
  getColumnBusinessMetadataForColumn(datasetId: string, columnName: string): Promise<ColumnBusinessMetadata | undefined>;
  upsertColumnBusinessMetadata(meta: InsertColumnBusinessMetadata): Promise<ColumnBusinessMetadata>;
  deleteColumnBusinessMetadata(id: string): Promise<boolean>;

  // SQL 평가 케이스
  getSqlEvalCases(datasetId?: string): Promise<SqlEvalCase[]>;
  getSqlEvalCase(id: string): Promise<SqlEvalCase | undefined>;
  createSqlEvalCase(data: InsertSqlEvalCase): Promise<SqlEvalCase>;
  updateSqlEvalCase(id: string, update: Partial<InsertSqlEvalCase>): Promise<SqlEvalCase | undefined>;
  deleteSqlEvalCase(id: string): Promise<boolean>;

  // SQL 평가 실행 결과
  getSqlEvalRuns(limit?: number): Promise<SqlEvalRun[]>;
  getSqlEvalRun(id: string): Promise<SqlEvalRun | undefined>;
  createSqlEvalRun(data: InsertSqlEvalRun): Promise<SqlEvalRun>;
  deleteSqlEvalRun(id: string): Promise<boolean>;
}

export class MemStorage implements IStorage {
  private users: Map<string, User>;
  private conversations: Map<string, Conversation>;
  private messages: Map<string, Message[]>;
  private models: Map<string, Model>;

  constructor() {
    this.users = new Map();
    this.conversations = new Map();
    this.messages = new Map();
    this.models = new Map();
  }

  async getUser(id: string): Promise<User | undefined> {
    return this.users.get(id);
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    return Array.from(this.users.values()).find(
      (user) => user.username === username,
    );
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const id = randomUUID();
    const user: User = { ...insertUser, id };
    this.users.set(id, user);
    return user;
  }

  async getConversations(): Promise<Conversation[]> {
    return Array.from(this.conversations.values()).sort((a, b) => 
      new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
  }

  async getConversation(id: string): Promise<Conversation | undefined> {
    return this.conversations.get(id);
  }

  async createConversation(insertConversation: InsertConversation, id = randomUUID()): Promise<Conversation> {
    const existing = this.conversations.get(id);
    if (existing) return existing;
    const conversation: Conversation = { 
      ...insertConversation,
      analysisType: insertConversation.analysisType || null,
      selectedDatasetIds: insertConversation.selectedDatasetIds ?? null,
      lastAssistantMode: insertConversation.lastAssistantMode ?? null,
      id,
      timestamp: new Date()
    };
    this.conversations.set(id, conversation);
    if (!this.messages.has(id)) this.messages.set(id, []);
    return conversation;
  }

  async deleteConversation(id: string): Promise<boolean> {
    this.messages.delete(id);
    return this.conversations.delete(id);
  }

  async updateConversation(id: string, update: Partial<InsertConversation>): Promise<Conversation | undefined> {
    const conversation = this.conversations.get(id);
    if (!conversation) return undefined;
    
    const updated: Conversation = { 
      ...conversation, 
      ...update,
      timestamp: new Date()
    };
    this.conversations.set(id, updated);
    return updated;
  }

  async getMessages(conversationId: string): Promise<Message[]> {
    return this.messages.get(conversationId) || [];
  }

  async createMessage(insertMessage: InsertMessage): Promise<Message> {
    const id = randomUUID();
    const message: Message = { 
      ...insertMessage,
      visualization: insertMessage.visualization || null,
      intentType: insertMessage.intentType || null,
      analysisResult: insertMessage.analysisResult || null,
      modelUsed: insertMessage.modelUsed || null,
      sources: insertMessage.sources || null,
      id,
      timestamp: new Date()
    };
    
    const messages = this.messages.get(insertMessage.conversationId) || [];
    messages.push(message);
    this.messages.set(insertMessage.conversationId, messages);
    
    return message;
  }

  async getSasIntegrations(): Promise<SasIntegration[]> {
    return await db.select().from(sasIntegrations).orderBy(desc(sasIntegrations.createdAt));
  }

  async getSasIntegration(id: string): Promise<SasIntegration | undefined> {
    const [integration] = await db.select().from(sasIntegrations).where(eq(sasIntegrations.id, id));
    return integration;
  }

  async createSasIntegration(insertIntegration: InsertSasIntegration): Promise<SasIntegration> {
    const [integration] = await db.insert(sasIntegrations).values({
      ...insertIntegration,
      description: insertIntegration.description || null,
      isActive: insertIntegration.isActive ?? true,
    }).returning();
    return integration;
  }

  async updateSasIntegration(id: string, update: Partial<InsertSasIntegration>): Promise<SasIntegration | undefined> {
    const [updated] = await db.update(sasIntegrations)
      .set(update)
      .where(eq(sasIntegrations.id, id))
      .returning();
    return updated;
  }

  async deleteSasIntegration(id: string): Promise<boolean> {
    const result = await db.delete(sasIntegrations).where(eq(sasIntegrations.id, id));
    return (result.rowCount ?? 0) > 0;
  }

  async toggleSasIntegration(id: string): Promise<SasIntegration | undefined> {
    const integration = await this.getSasIntegration(id);
    if (!integration) return undefined;
    
    const [updated] = await db.update(sasIntegrations)
      .set({ isActive: !integration.isActive })
      .where(eq(sasIntegrations.id, id))
      .returning();
    return updated;
  }

  async getSasJobs(integrationId?: string): Promise<SasJob[]> {
    if (integrationId) {
      return await db.select().from(sasJobs)
        .where(eq(sasJobs.sasIntegrationId, integrationId))
        .orderBy(desc(sasJobs.createdAt));
    }
    return await db.select().from(sasJobs).orderBy(desc(sasJobs.createdAt));
  }

  async getSasJob(id: string): Promise<SasJob | undefined> {
    const [job] = await db.select().from(sasJobs).where(eq(sasJobs.id, id));
    return job;
  }

  async createSasJob(insertJob: InsertSasJob): Promise<SasJob> {
    const [job] = await db.insert(sasJobs).values({
      ...insertJob,
      sasIntegrationId: insertJob.sasIntegrationId || null,
      parameters: insertJob.parameters || null,
      result: insertJob.result || null,
      status: insertJob.status || "pending",
    }).returning();
    return job;
  }

  async updateSasJob(id: string, update: SasJobUpdate): Promise<SasJob | undefined> {
    const [updated] = await db.update(sasJobs)
      .set(update)
      .where(eq(sasJobs.id, id))
      .returning();
    return updated;
  }

  async deleteSasJob(id: string): Promise<boolean> {
    const result = await db.delete(sasJobs).where(eq(sasJobs.id, id));
    return (result.rowCount ?? 0) > 0;
  }

  async getSasDocuments(accessFilter?: SQL): Promise<SasDocument[]> {
    return await db.select().from(sasDocuments).where(accessFilter).orderBy(desc(sasDocuments.createdAt));
  }

  async getSasDocument(id: string): Promise<SasDocument | undefined> {
    const [document] = await db.select().from(sasDocuments).where(eq(sasDocuments.id, id));
    return document;
  }

  async createSasDocument(insertDocument: InsertSasDocument): Promise<SasDocument> {
    // PostgreSQL에서 NULL 바이트(0x00) 및 잘못된 UTF-8 문자 제거
    const sanitizeText = (text: string | null | undefined): string | null => {
      if (!text) return null;
      return text
        .replace(/\x00/g, '') // NULL 바이트 제거
        .replace(/[\uFFFD\uFFFE\uFFFF]/g, '') // 잘못된 유니코드 문자 제거
        .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, ''); // 제어 문자 제거
    };
    
    const [document] = await db.insert(sasDocuments).values({
      ...insertDocument,
      content: sanitizeText(insertDocument.content) || '',
      isIndexed: insertDocument.isIndexed ?? false,
    }).returning();
    return document;
  }

  async deleteSasDocument(id: string): Promise<boolean> {
    const result = await db.delete(sasDocuments).where(eq(sasDocuments.id, id));
    return (result.rowCount ?? 0) > 0;
  }

  async updateSasDocumentIndexStatus(id: string, isIndexed: boolean, accessFilter?: SQL): Promise<SasDocument | undefined> {
    const [updated] = await db.update(sasDocuments)
      .set({ isIndexed })
      .where(and(eq(sasDocuments.id, id), accessFilter))
      .returning();
    return updated;
  }

  async getModels(): Promise<Model[]> {
    const result = await db.select().from(models).orderBy(models.executionOrder);
    return result;
  }

  async getModel(id: string): Promise<Model | undefined> {
    const result = await db.select().from(models).where(eq(models.id, id));
    return result[0];
  }

  async getEnabledModels(category?: string): Promise<Model[]> {
    let query = db.select().from(models).where(eq(models.isActive, true));
    
    if (category) {
      query = db.select().from(models).where(
        and(eq(models.isActive, true), eq(models.category, category))
      );
    }
    
    const result = await query.orderBy(models.executionOrder);
    return result;
  }

  async getFirstEnabledModel(category?: string): Promise<Model | undefined> {
    const enabledModels = await this.getEnabledModels(category);
    return enabledModels[0];
  }

  async createModel(insertModel: InsertModel): Promise<Model> {
    const result = await db.insert(models).values(insertModel).returning();
    return result[0];
  }

  async updateModel(id: string, update: Partial<InsertModel>): Promise<Model | undefined> {
    const result = await db.update(models)
      .set(update)
      .where(eq(models.id, id))
      .returning();
    return result[0];
  }

  async deleteModel(id: string): Promise<boolean> {
    const result = await db.delete(models).where(eq(models.id, id));
    return result.rowCount !== null && result.rowCount > 0;
  }

  async toggleModel(id: string): Promise<Model | undefined> {
    const model = await this.getModel(id);
    if (!model) return undefined;
    
    const result = await db.update(models)
      .set({ isActive: !model.isActive })
      .where(eq(models.id, id))
      .returning();
    return result[0];
  }

  async getAnalysisDatasets(): Promise<AnalysisDataset[]> {
    const result = await db.select().from(analysisDatasets).orderBy(analysisDatasets.createdAt);
    return result;
  }

  async getAnalysisDataset(id: string): Promise<AnalysisDataset | undefined> {
    const result = await db.select().from(analysisDatasets).where(eq(analysisDatasets.id, id));
    return result[0];
  }

  async getAnalysisDatasetsByIds(ids: string[]): Promise<AnalysisDataset[]> {
    if (ids.length === 0) return [];
    return db.select().from(analysisDatasets).where(inArray(analysisDatasets.id, ids));
  }

  async createAnalysisDataset(insertDataset: InsertAnalysisDataset): Promise<AnalysisDataset> {
    const result = await db.insert(analysisDatasets).values(insertDataset).returning();
    return result[0];
  }

  async updateAnalysisDataset(id: string, update: Partial<InsertAnalysisDataset>): Promise<AnalysisDataset | undefined> {
    const result = await db.update(analysisDatasets)
      .set(update)
      .where(eq(analysisDatasets.id, id))
      .returning();
    return result[0];
  }

  async deleteAnalysisDataset(id: string): Promise<boolean> {
    const result = await db.delete(analysisDatasets).where(eq(analysisDatasets.id, id));
    return result.rowCount !== null && result.rowCount > 0;
  }

  async getEtlIntegrations(): Promise<EtlIntegration[]> {
    const result = await db.select().from(etlIntegrations).orderBy(etlIntegrations.createdAt);
    return result;
  }

  async getEtlIntegration(id: string): Promise<EtlIntegration | undefined> {
    const result = await db.select().from(etlIntegrations).where(eq(etlIntegrations.id, id));
    return result[0];
  }

  async createEtlIntegration(insertIntegration: InsertEtlIntegration): Promise<EtlIntegration> {
    const result = await db.insert(etlIntegrations).values(insertIntegration).returning();
    return result[0];
  }

  async updateEtlIntegration(id: string, update: Partial<InsertEtlIntegration>): Promise<EtlIntegration | undefined> {
    const result = await db.update(etlIntegrations)
      .set(update)
      .where(eq(etlIntegrations.id, id))
      .returning();
    return result[0];
  }

  async deleteEtlIntegration(id: string): Promise<boolean> {
    const result = await db.delete(etlIntegrations).where(eq(etlIntegrations.id, id));
    return result.rowCount !== null && result.rowCount > 0;
  }

  async toggleEtlIntegration(id: string): Promise<EtlIntegration | undefined> {
    const integration = await this.getEtlIntegration(id);
    if (!integration) return undefined;
    
    const result = await db.update(etlIntegrations)
      .set({ isActive: !integration.isActive })
      .where(eq(etlIntegrations.id, id))
      .returning();
    return result[0];
  }

  // 통합 임베딩 스토어 (pgvector 사용)
  // PostgreSQL에서 NULL 바이트(0x00) 및 잘못된 UTF-8 문자 제거
  private sanitizeTextForPg(text: string | null | undefined): string {
    if (!text) return '';
    return text
      .replace(/\x00/g, '') // NULL 바이트 제거
      .replace(/[\uFFFD\uFFFE\uFFFF]/g, '') // 잘못된 유니코드 문자 제거
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, ''); // 제어 문자 제거
  }

  async createEmbedding(embedding: InsertEmbedding): Promise<Embedding> {
    const sanitizedEmbedding = {
      ...embedding,
      content: this.sanitizeTextForPg(embedding.content),
      embedding: Array.from(embedding.embedding, value => Number(value)),
    };
    const [result] = await db.insert(embeddings).values(sanitizedEmbedding).returning();
    return result;
  }

  async createEmbeddings(embeddingsList: InsertEmbedding[]): Promise<Embedding[]> {
    if (embeddingsList.length === 0) return [];
    const sanitizedList = embeddingsList.map(e => ({
      ...e,
      content: this.sanitizeTextForPg(e.content),
      embedding: Array.from(e.embedding, value => Number(value)),
    }));
    return db.insert(embeddings).values(sanitizedList).returning();
  }

  async replaceKnowledgeEmbeddings(documentId: string, chunks: InsertEmbedding[]): Promise<boolean> {
    if (!chunks.length) return false;
    return db.transaction(async (tx) => {
      const [document] = await tx.select({ indexed: sasDocuments.isIndexed }).from(sasDocuments)
        .where(eq(sasDocuments.id, documentId)).for("update");
      if (!document?.indexed) return false;

      await tx.delete(embeddings).where(and(
        eq(embeddings.sourceType, "knowledge_base"), eq(embeddings.sourceId, documentId),
      ));
      await tx.insert(embeddings).values(chunks.map((chunk) => ({
        ...chunk,
        content: this.sanitizeTextForPg(chunk.content),
        embedding: Array.from(chunk.embedding, Number),
      })));
      return true;
    });
  }

  async searchEmbeddings(queryVector: number[], sourceType?: string, sourceId?: string, topK: number = 5, allowedSourceIds?: string[]): Promise<Array<Embedding & { similarity: number }>> {
    if (allowedSourceIds?.length === 0) return [];
    const conditions = [];
    if (sourceType) conditions.push(eq(embeddings.sourceType, sourceType));
    if (sourceId) conditions.push(eq(embeddings.sourceId, sourceId));
    if (allowedSourceIds) conditions.push(inArray(embeddings.sourceId, allowedSourceIds));

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const results = await db
      .select({
        id: embeddings.id,
        content: embeddings.content,
        embedding: embeddings.embedding,
        sourceType: embeddings.sourceType,
        sourceId: embeddings.sourceId,
        metadata: embeddings.metadata,
        createdAt: embeddings.createdAt,
        similarity: sql<number>`1 - (embedding <=> ${JSON.stringify(queryVector)}::vector)`,
      })
      .from(embeddings)
      .where(whereClause)
      .orderBy(sql`embedding <=> ${JSON.stringify(queryVector)}::vector`)
      .limit(topK);

    return results;
  }

  async deleteEmbeddingsBySource(sourceType: string, sourceId: string): Promise<number> {
    const result = await db
      .delete(embeddings)
      .where(and(
        eq(embeddings.sourceType, sourceType),
        eq(embeddings.sourceId, sourceId)
      ))
      .returning();
    
    return result.length;
  }

  async getEmbeddingsCount(sourceType?: string, sourceId?: string): Promise<number> {
    const conditions = [];
    if (sourceType) conditions.push(eq(embeddings.sourceType, sourceType));
    if (sourceId) conditions.push(eq(embeddings.sourceId, sourceId));
    
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    
    const result = await db
      .select({ count: sql<number>`count(*)` })
      .from(embeddings)
      .where(whereClause);

    return result[0]?.count || 0;
  }

  async getEmbeddingFilenames(sourceType: string, sourceId: string): Promise<string[]> {
    const results = await db
      .select({ metadata: embeddings.metadata })
      .from(embeddings)
      .where(and(
        eq(embeddings.sourceType, sourceType),
        eq(embeddings.sourceId, sourceId)
      ));
    
    const filenames = new Set<string>();
    for (const row of results) {
      const filename = (row.metadata as any)?.filename;
      if (filename && typeof filename === 'string') {
        filenames.add(filename);
      }
    }
    
    return Array.from(filenames);
  }

  async searchEmbeddingsByKeyword(keywords: string[], sourceType?: string, sourceId?: string, topK: number = 10, allowedSourceIds?: string[], preferredPhrases: string[] = [], contextPhrases: string[] = []): Promise<Embedding[]> {
    if (allowedSourceIds?.length === 0) return [];
    const conditions = [];
    if (sourceType) conditions.push(eq(embeddings.sourceType, sourceType));
    if (sourceId) conditions.push(eq(embeddings.sourceId, sourceId));
    if (allowedSourceIds) conditions.push(inArray(embeddings.sourceId, allowedSourceIds));

    const literalMatch = (keyword: string) =>
      sql`strpos(lower(${embeddings.content}), ${keyword.toLowerCase()}) > 0`;
    const literalMatches = keywords.map(literalMatch);
    const phraseMatches = preferredPhrases.map(literalMatch);
    const keywordConditions = sourceType === "knowledge_base" ? [...literalMatches, ...phraseMatches] : keywords.map((keyword) =>
      sql`${embeddings.content} ILIKE ${"%" + keyword + "%"}`
    );
    const allConditions = [
      ...(conditions.length > 0 ? [and(...conditions)] : []),
      or(...keywordConditions)
    ];

    const whereClause = allConditions.length > 0 ? and(...allConditions.filter(Boolean)) : undefined;

    const query = db.select().from(embeddings).where(whereClause);
    if (sourceType === "knowledge_base" && literalMatches.length > 0) {
      const coverage = sql.join(literalMatches.map((match) =>
        sql`case when ${match} then 1 + ln((count(*) over () + 1.0) / (count(*) filter (where ${match}) over () + 1.0)) else 0 end`
      ), sql` + `);
      const phrasePriority = or(...phraseMatches);
      const contextPriority = or(...contextPhrases.map(literalMatch));
      const ordering = [phrasePriority, contextPriority, coverage].filter((item) => item !== undefined).map(desc);
      return query.orderBy(...ordering, embeddings.id).limit(topK);
    }

    const results = await query.limit(topK);
    return results;
  }

  async getAllEmbeddings(sourceType?: string): Promise<Embedding[]> {
    if (sourceType) {
      return db
        .select()
        .from(embeddings)
        .where(eq(embeddings.sourceType, sourceType));
    }
    return db.select().from(embeddings);
  }

  async getAllEmbeddingsBatch(offset: number, limit: number, sourceType?: string): Promise<Embedding[]> {
    const conditions = sourceType ? [eq(embeddings.sourceType, sourceType)] : [];
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    return db
      .select()
      .from(embeddings)
      .where(whereClause)
      .orderBy(embeddings.id)
      .limit(limit)
      .offset(offset);
  }

  async getNonZeroEmbeddingsCount(sourceType?: string): Promise<number> {
    try {
      const conditions: ReturnType<typeof eq>[] = [];
      if (sourceType) conditions.push(eq(embeddings.sourceType, sourceType));
      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      // pgvector: vector 타입에 대해 l2_norm > 0 이면 비제로 임베딩
      const result = await db
        .select({ count: sql<number>`count(*)` })
        .from(embeddings)
        .where(
          whereClause
            ? and(whereClause, sql`embedding IS NOT NULL AND l2_norm(embedding) > 0`)
            : sql`embedding IS NOT NULL AND l2_norm(embedding) > 0`
        );
      return result[0]?.count || 0;
    } catch {
      // pgvector 버전이 l2_norm을 지원하지 않는 경우 안전하게 0 반환
      return 0;
    }
  }

  async getEmbeddingsByIds(ids: string[]): Promise<Embedding[]> {
    if (ids.length === 0) return [];
    
    return db
      .select()
      .from(embeddings)
      .where(inArray(embeddings.id, ids));
  }

  // 검색 모니터링 메서드
  async createSearchLog(log: InsertSearchLog): Promise<SearchLog> {
    const [result] = await db.insert(searchLogs).values(log).returning();
    return result;
  }

  async getSearchLogs(limit: number = 100, dateFrom?: Date): Promise<SearchLog[]> {
    const conditions = [];
    if (dateFrom) {
      conditions.push(gte(searchLogs.createdAt, dateFrom));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    return db
      .select()
      .from(searchLogs)
      .where(whereClause)
      .orderBy(desc(searchLogs.createdAt))
      .limit(limit);
  }

  async getSearchLogById(id: string): Promise<SearchLog | undefined> {
    const [result] = await db
      .select()
      .from(searchLogs)
      .where(eq(searchLogs.id, id))
      .limit(1);
    
    return result;
  }

  async getSearchLogStats(dateFrom?: Date): Promise<{
    totalSearches: number;
    avgExecutionTime: number;
    avgResultCount: number;
    avgSimilarityScore: number;
    keywordMatchRate: number;
  }> {
    const conditions = [];
    if (dateFrom) {
      conditions.push(gte(searchLogs.createdAt, dateFrom));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const results = await db
      .select({
        totalSearches: sql<number>`COUNT(*)`,
        avgExecutionTime: sql<number>`AVG(${searchLogs.executionTimeMs})`,
        avgResultCount: sql<number>`AVG(${searchLogs.resultCount})`,
        avgSimilarityScore: sql<number>`AVG(CAST(${searchLogs.avgSimilarityScore} AS DECIMAL))`,
        totalKeywordMatches: sql<number>`SUM(${searchLogs.keywordMatchCount})`,
        totalResults: sql<number>`SUM(${searchLogs.resultCount})`,
      })
      .from(searchLogs)
      .where(whereClause);

    const stats = results[0];
    const totalResults = Number(stats.totalResults) || 1;
    const totalKeywordMatches = Number(stats.totalKeywordMatches) || 0;

    return {
      totalSearches: Number(stats.totalSearches) || 0,
      avgExecutionTime: Number(stats.avgExecutionTime) || 0,
      avgResultCount: Number(stats.avgResultCount) || 0,
      avgSimilarityScore: Number(stats.avgSimilarityScore) || 0,
      keywordMatchRate: (totalKeywordMatches / totalResults) * 100,
    };
  }

  // 사용자 피드백 메서드
  async createSearchFeedback(feedback: InsertSearchFeedback): Promise<SearchFeedback> {
    const [result] = await db.insert(searchFeedback).values(feedback).returning();
    return result;
  }

  async getSearchFeedback(searchLogId?: string, limit: number = 100): Promise<SearchFeedback[]> {
    const conditions = [];
    if (searchLogId) {
      conditions.push(eq(searchFeedback.searchLogId, searchLogId));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    return db
      .select()
      .from(searchFeedback)
      .where(whereClause)
      .orderBy(desc(searchFeedback.createdAt))
      .limit(limit);
  }

  async getSearchFeedbackStats(dateFrom?: Date): Promise<{
    totalFeedback: number;
    avgRelevanceScore: number;
    avgAccuracyScore: number;
    feedbackDistribution: Record<string, number>;
  }> {
    const conditions = [];
    if (dateFrom) {
      conditions.push(gte(searchFeedback.createdAt, dateFrom));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const results = await db
      .select({
        totalFeedback: sql<number>`COUNT(*)`,
        avgRelevanceScore: sql<number>`AVG(${searchFeedback.relevanceScore})`,
        avgAccuracyScore: sql<number>`AVG(${searchFeedback.accuracyScore})`,
      })
      .from(searchFeedback)
      .where(whereClause);

    const distributionResults = await db
      .select({
        feedbackType: searchFeedback.feedbackType,
        count: sql<number>`COUNT(*)`,
      })
      .from(searchFeedback)
      .where(whereClause)
      .groupBy(searchFeedback.feedbackType);

    const distribution: Record<string, number> = {};
    for (const row of distributionResults) {
      distribution[row.feedbackType] = Number(row.count);
    }

    const stats = results[0];

    return {
      totalFeedback: Number(stats.totalFeedback) || 0,
      avgRelevanceScore: Number(stats.avgRelevanceScore) || 0,
      avgAccuracyScore: Number(stats.avgAccuracyScore) || 0,
      feedbackDistribution: distribution,
    };
  }
  
  // ============================================
  // R 모듈 레지스트리 메서드
  // ============================================
  
  async getRModules(category?: string, status?: string): Promise<RModule[]> {
    const conditions = [];
    if (category) {
      conditions.push(eq(rModules.category, category));
    }
    if (status) {
      conditions.push(eq(rModules.status, status));
    }
    
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    
    return db
      .select()
      .from(rModules)
      .where(whereClause)
      .orderBy(desc(rModules.createdAt));
  }
  
  async getRModule(id: string): Promise<RModule | undefined> {
    const results = await db
      .select()
      .from(rModules)
      .where(eq(rModules.id, id))
      .limit(1);
    return results[0];
  }
  
  async createRModule(module: InsertRModule): Promise<RModule> {
    const results = await db
      .insert(rModules)
      .values(module)
      .returning();
    return results[0];
  }
  
  async updateRModule(id: string, module: Partial<InsertRModule>): Promise<RModule | undefined> {
    const results = await db
      .update(rModules)
      .set({ ...module, updatedAt: new Date() })
      .where(eq(rModules.id, id))
      .returning();
    return results[0];
  }
  
  async deleteRModule(id: string): Promise<boolean> {
    const result = await db
      .delete(rModules)
      .where(eq(rModules.id, id));
    return (result.rowCount ?? 0) > 0;
  }
  
  async approveRModule(id: string, approvedBy: string): Promise<RModule | undefined> {
    const results = await db
      .update(rModules)
      .set({ 
        status: 'approved',
        approvedBy,
        approvedAt: new Date(),
        updatedAt: new Date()
      })
      .where(eq(rModules.id, id))
      .returning();
    return results[0];
  }
  
  async toggleRModule(id: string): Promise<RModule | undefined> {
    // 현재 상태 조회 후 반전
    const existing = await this.getRModule(id);
    if (!existing) return undefined;
    
    const results = await db
      .update(rModules)
      .set({ 
        isActive: !existing.isActive,
        updatedAt: new Date()
      })
      .where(eq(rModules.id, id))
      .returning();
    return results[0];
  }
  
  // ============================================
  // R 모듈 실행 로그 메서드
  // ============================================
  
  async createRModuleExecution(execution: InsertRModuleExecution): Promise<RModuleExecution> {
    const results = await db
      .insert(rModuleExecutions)
      .values(execution)
      .returning();
    return results[0];
  }
  
  async updateRModuleExecution(id: string, execution: Partial<InsertRModuleExecution>): Promise<RModuleExecution | undefined> {
    const results = await db
      .update(rModuleExecutions)
      .set(execution)
      .where(eq(rModuleExecutions.id, id))
      .returning();
    return results[0];
  }
  
  async getRModuleExecutions(moduleId: string, limit: number = 50): Promise<RModuleExecution[]> {
    return db
      .select()
      .from(rModuleExecutions)
      .where(eq(rModuleExecutions.moduleId, moduleId))
      .orderBy(desc(rModuleExecutions.createdAt))
      .limit(limit);
  }
  
  // ============================================
  // 대시보드 메서드
  // ============================================
  
  async getDashboards(): Promise<Dashboard[]> {
    return db.select().from(dashboards).orderBy(desc(dashboards.createdAt));
  }
  
  async getDashboard(id: string): Promise<Dashboard | undefined> {
    const results = await db.select().from(dashboards).where(eq(dashboards.id, id)).limit(1);
    return results[0];
  }
  
  async createDashboard(dashboard: InsertDashboard): Promise<Dashboard> {
    const results = await db.insert(dashboards).values(dashboard).returning();
    return results[0];
  }
  
  async updateDashboard(id: string, updates: Partial<InsertDashboard>): Promise<Dashboard | undefined> {
    const results = await db.update(dashboards).set({ ...updates, updatedAt: new Date() }).where(eq(dashboards.id, id)).returning();
    return results[0];
  }
  
  async deleteDashboard(id: string): Promise<boolean> {
    const result = await db.delete(dashboards).where(eq(dashboards.id, id));
    return (result.rowCount ?? 0) > 0;
  }
  
  // ============================================
  // 워크플로우 메서드
  // ============================================
  
  async getWorkflows(): Promise<AnalysisWorkflow[]> {
    return db.select().from(analysisWorkflows).orderBy(desc(analysisWorkflows.createdAt));
  }
  
  async getWorkflow(id: string): Promise<AnalysisWorkflow | undefined> {
    const results = await db.select().from(analysisWorkflows).where(eq(analysisWorkflows.id, id)).limit(1);
    return results[0];
  }
  
  async createWorkflow(workflow: InsertAnalysisWorkflow): Promise<AnalysisWorkflow> {
    const results = await db.insert(analysisWorkflows).values(workflow).returning();
    return results[0];
  }
  
  async updateWorkflow(id: string, updates: Partial<InsertAnalysisWorkflow>): Promise<AnalysisWorkflow | undefined> {
    const results = await db.update(analysisWorkflows).set({ ...updates, updatedAt: new Date() }).where(eq(analysisWorkflows.id, id)).returning();
    return results[0];
  }
  
  async deleteWorkflow(id: string): Promise<boolean> {
    const result = await db.delete(analysisWorkflows).where(eq(analysisWorkflows.id, id));
    return (result.rowCount ?? 0) > 0;
  }
  
  // ============================================
  // 예측 모델 메서드
  // ============================================
  
  async getPredictionModels(): Promise<PredictionModel[]> {
    return db.select().from(predictionModels).orderBy(desc(predictionModels.createdAt));
  }
  
  async getPredictionModel(id: string): Promise<PredictionModel | undefined> {
    const results = await db.select().from(predictionModels).where(eq(predictionModels.id, id)).limit(1);
    return results[0];
  }
  
  async createPredictionModel(model: InsertPredictionModel): Promise<PredictionModel> {
    const results = await db.insert(predictionModels).values(model).returning();
    return results[0];
  }
  
  async updatePredictionModel(id: string, updates: Partial<InsertPredictionModel>): Promise<PredictionModel | undefined> {
    const results = await db.update(predictionModels).set({ ...updates, updatedAt: new Date() }).where(eq(predictionModels.id, id)).returning();
    return results[0];
  }
  
  async deletePredictionModel(id: string): Promise<boolean> {
    const result = await db.delete(predictionModels).where(eq(predictionModels.id, id));
    return (result.rowCount ?? 0) > 0;
  }
  
  // ============================================
  // 플랫폼 모듈 메서드
  // ============================================
  
  async getPlatformModules(): Promise<PlatformModule[]> {
    return db.select().from(platformModules).orderBy(desc(platformModules.createdAt));
  }
  
  async getPlatformModule(id: string): Promise<PlatformModule | undefined> {
    const results = await db.select().from(platformModules).where(eq(platformModules.id, id)).limit(1);
    return results[0];
  }
  
  async getPlatformModuleByName(name: string): Promise<PlatformModule | undefined> {
    const results = await db.select().from(platformModules).where(eq(platformModules.name, name)).limit(1);
    return results[0];
  }
  
  async createPlatformModule(module: InsertPlatformModule): Promise<PlatformModule> {
    const results = await db.insert(platformModules).values(module).returning();
    return results[0];
  }
  
  async updatePlatformModule(id: string, updates: Partial<InsertPlatformModule>): Promise<PlatformModule | undefined> {
    const results = await db.update(platformModules).set({ ...updates, updatedAt: new Date() }).where(eq(platformModules.id, id)).returning();
    return results[0];
  }
  
  async deletePlatformModule(id: string): Promise<boolean> {
    const result = await db.delete(platformModules).where(eq(platformModules.id, id));
    return (result.rowCount ?? 0) > 0;
  }
  
  // ============================================
  // 모듈 API 로그 메서드
  // ============================================
  
  async createModuleApiLog(log: InsertModuleApiLog): Promise<ModuleApiLog> {
    const results = await db.insert(moduleApiLogs).values(log).returning();
    return results[0];
  }
  
  async getModuleApiLogs(moduleId?: string, limit: number = 100): Promise<ModuleApiLog[]> {
    if (moduleId) {
      return db.select().from(moduleApiLogs)
        .where(eq(moduleApiLogs.moduleId, moduleId))
        .orderBy(desc(moduleApiLogs.createdAt))
        .limit(limit);
    }
    return db.select().from(moduleApiLogs)
      .orderBy(desc(moduleApiLogs.createdAt))
      .limit(limit);
  }
  
  // ============================================
  // 모듈 메트릭 메서드
  // ============================================
  
  async createModuleMetric(metric: InsertModuleMetric): Promise<ModuleMetric> {
    const results = await db.insert(moduleMetrics).values(metric).returning();
    return results[0];
  }
  
  async getModuleMetrics(moduleId: string, metricType?: string, limit: number = 100): Promise<ModuleMetric[]> {
    const conditions = [eq(moduleMetrics.moduleId, moduleId)];
    if (metricType) conditions.push(eq(moduleMetrics.metricType, metricType));
    
    return db.select().from(moduleMetrics)
      .where(and(...conditions))
      .orderBy(desc(moduleMetrics.recordedAt))
      .limit(limit);
  }
  
  async getModuleMetricsSummary(moduleId: string): Promise<{
    totalApiCalls: number;
    totalErrors: number;
    avgLatency: number;
  }> {
    const apiCallsResult = await db
      .select({ sum: sql<number>`COALESCE(SUM(value), 0)` })
      .from(moduleMetrics)
      .where(and(eq(moduleMetrics.moduleId, moduleId), eq(moduleMetrics.metricType, "api_calls")));
    
    const errorsResult = await db
      .select({ sum: sql<number>`COALESCE(SUM(value), 0)` })
      .from(moduleMetrics)
      .where(and(eq(moduleMetrics.moduleId, moduleId), eq(moduleMetrics.metricType, "errors")));
    
    const latencyResult = await db
      .select({ avg: sql<number>`COALESCE(AVG(value), 0)` })
      .from(moduleMetrics)
      .where(and(eq(moduleMetrics.moduleId, moduleId), eq(moduleMetrics.metricType, "latency")));
    
    return {
      totalApiCalls: apiCallsResult[0]?.sum || 0,
      totalErrors: errorsResult[0]?.sum || 0,
      avgLatency: latencyResult[0]?.avg || 0,
    };
  }
  
  // 방문자 (브라우저 토큰 기반 간편 로그인) 메서드
  async getVisitorByToken(token: string): Promise<Visitor | undefined> {
    const results = await db.select().from(visitors).where(eq(visitors.token, token)).limit(1);
    return results[0];
  }

  async getVisitorByIp(ipAddress: string): Promise<Visitor | undefined> {
    const results = await db.select().from(visitors).where(eq(visitors.ipAddress, ipAddress)).limit(1);
    return results[0];
  }
  
  async createVisitor(visitor: InsertVisitor): Promise<Visitor> {
    const results = await db.insert(visitors).values(visitor).returning();
    return results[0];
  }
  
  async updateVisitorLastVisit(id: string): Promise<Visitor | undefined> {
    const results = await db.update(visitors)
      .set({ 
        lastVisit: new Date(),
        visitCount: sql`${visitors.visitCount} + 1`
      })
      .where(eq(visitors.id, id))
      .returning();
    return results[0];
  }
  
  // ============================================
  // 쿼리 템플릿 메서드
  // ============================================
  
  async getQueryTemplates(category?: string): Promise<QueryTemplate[]> {
    if (category) {
      return db.select().from(queryTemplates)
        .where(eq(queryTemplates.category, category))
        .orderBy(desc(queryTemplates.usageCount), desc(queryTemplates.createdAt));
    }
    return db.select().from(queryTemplates)
      .orderBy(desc(queryTemplates.usageCount), desc(queryTemplates.createdAt));
  }
  
  async getQueryTemplate(id: string): Promise<QueryTemplate | undefined> {
    const results = await db.select().from(queryTemplates).where(eq(queryTemplates.id, id)).limit(1);
    return results[0];
  }
  
  async createQueryTemplate(template: InsertQueryTemplate): Promise<QueryTemplate> {
    const results = await db.insert(queryTemplates).values(template).returning();
    return results[0];
  }
  
  async updateQueryTemplate(id: string, template: Partial<InsertQueryTemplate>): Promise<QueryTemplate | undefined> {
    const results = await db.update(queryTemplates)
      .set({ ...template, updatedAt: new Date() })
      .where(eq(queryTemplates.id, id))
      .returning();
    return results[0];
  }
  
  async deleteQueryTemplate(id: string): Promise<boolean> {
    const result = await db.delete(queryTemplates).where(eq(queryTemplates.id, id)).returning();
    return result.length > 0;
  }
  
  async incrementQueryTemplateUsage(id: string): Promise<QueryTemplate | undefined> {
    const results = await db.update(queryTemplates)
      .set({ usageCount: sql`${queryTemplates.usageCount} + 1` })
      .where(eq(queryTemplates.id, id))
      .returning();
    return results[0];
  }
  
  async toggleQueryTemplateFavorite(id: string): Promise<QueryTemplate | undefined> {
    const template = await this.getQueryTemplate(id);
    if (!template) return undefined;
    
    const results = await db.update(queryTemplates)
      .set({ isFavorite: !template.isFavorite })
      .where(eq(queryTemplates.id, id))
      .returning();
    return results[0];
  }
  
  async searchQueryTemplates(searchText: string): Promise<QueryTemplate[]> {
    const lowerSearch = searchText.toLowerCase();
    return db.select().from(queryTemplates)
      .where(
        or(
          sql`LOWER(${queryTemplates.name}) LIKE ${'%' + lowerSearch + '%'}`,
          sql`LOWER(${queryTemplates.description}) LIKE ${'%' + lowerSearch + '%'}`,
          sql`LOWER(${queryTemplates.queryText}) LIKE ${'%' + lowerSearch + '%'}`
        )
      )
      .orderBy(desc(queryTemplates.usageCount));
  }
  
  // ============================================
  // 문서 템플릿 관련 메서드 구현
  // ============================================
  
  async getDocumentTemplates(category?: string): Promise<DocumentTemplate[]> {
    if (category) {
      return db.select().from(documentTemplates)
        .where(eq(documentTemplates.category, category))
        .orderBy(desc(documentTemplates.createdAt));
    }
    return db.select().from(documentTemplates)
      .orderBy(desc(documentTemplates.createdAt));
  }
  
  async getDocumentTemplate(id: string): Promise<DocumentTemplate | undefined> {
    const results = await db.select().from(documentTemplates)
      .where(eq(documentTemplates.id, id));
    return results[0];
  }
  
  async createDocumentTemplate(template: InsertDocumentTemplate): Promise<DocumentTemplate> {
    const results = await db.insert(documentTemplates).values(template).returning();
    return results[0];
  }
  
  async updateDocumentTemplate(id: string, template: Partial<InsertDocumentTemplate>): Promise<DocumentTemplate | undefined> {
    const results = await db.update(documentTemplates)
      .set({ ...template, updatedAt: new Date() })
      .where(eq(documentTemplates.id, id))
      .returning();
    return results[0];
  }
  
  async deleteDocumentTemplate(id: string): Promise<boolean> {
    const results = await db.delete(documentTemplates)
      .where(eq(documentTemplates.id, id))
      .returning();
    return results.length > 0;
  }
  
  async incrementDocumentTemplateUsage(id: string): Promise<DocumentTemplate | undefined> {
    const results = await db.update(documentTemplates)
      .set({ usageCount: sql`${documentTemplates.usageCount} + 1` })
      .where(eq(documentTemplates.id, id))
      .returning();
    return results[0];
  }
  
  // ============================================
  // 생성된 문서 관련 메서드 구현
  // ============================================
  
  async getGeneratedDocuments(conversationId?: string): Promise<GeneratedDocument[]> {
    if (conversationId) {
      return db.select().from(generatedDocuments)
        .where(eq(generatedDocuments.conversationId, conversationId))
        .orderBy(desc(generatedDocuments.createdAt));
    }
    return db.select().from(generatedDocuments)
      .orderBy(desc(generatedDocuments.createdAt));
  }
  
  async getGeneratedDocument(id: string): Promise<GeneratedDocument | undefined> {
    const results = await db.select().from(generatedDocuments)
      .where(eq(generatedDocuments.id, id));
    return results[0];
  }
  
  async createGeneratedDocument(doc: InsertGeneratedDocument): Promise<GeneratedDocument> {
    const results = await db.insert(generatedDocuments).values(doc).returning();
    return results[0];
  }
  
  async updateGeneratedDocument(id: string, doc: Partial<InsertGeneratedDocument>): Promise<GeneratedDocument | undefined> {
    const results = await db.update(generatedDocuments)
      .set({ ...doc, updatedAt: new Date() })
      .where(eq(generatedDocuments.id, id))
      .returning();
    return results[0];
  }
  
  async deleteGeneratedDocument(id: string): Promise<boolean> {
    const results = await db.delete(generatedDocuments)
      .where(eq(generatedDocuments.id, id))
      .returning();
    return results.length > 0;
  }
  
  // ============================================
  // 문서 지식베이스 관련 메서드 구현
  // ============================================
  
  async getDocumentKnowledge(templateId: string, sectionId?: string): Promise<DocumentKnowledge[]> {
    if (sectionId) {
      return db.select().from(documentKnowledge)
        .where(and(
          eq(documentKnowledge.templateId, templateId),
          eq(documentKnowledge.sectionId, sectionId)
        ))
        .orderBy(documentKnowledge.chunkIndex);
    }
    return db.select().from(documentKnowledge)
      .where(eq(documentKnowledge.templateId, templateId))
      .orderBy(documentKnowledge.sectionId, documentKnowledge.chunkIndex);
  }
  
  async createDocumentKnowledge(knowledge: InsertDocumentKnowledge): Promise<DocumentKnowledge> {
    const results = await db.insert(documentKnowledge).values(knowledge).returning();
    return results[0];
  }
  
  async createDocumentKnowledgeBatch(knowledgeList: InsertDocumentKnowledge[]): Promise<DocumentKnowledge[]> {
    if (knowledgeList.length === 0) return [];
    return db.insert(documentKnowledge).values(knowledgeList).returning();
  }
  
  async deleteDocumentKnowledge(id: string): Promise<boolean> {
    const results = await db.delete(documentKnowledge)
      .where(eq(documentKnowledge.id, id))
      .returning();
    return results.length > 0;
  }
  
  async deleteDocumentKnowledgeByTemplate(templateId: string): Promise<number> {
    const results = await db.delete(documentKnowledge)
      .where(eq(documentKnowledge.templateId, templateId))
      .returning();
    return results.length;
  }
  
  // ============================================
  // 문서 추적관리 (Document Tracking) 메서드 구현
  // ============================================
  
  async getTrackedDocumentCategories(): Promise<TrackedDocumentCategory[]> {
    return db.select().from(trackedDocumentCategories)
      .orderBy(trackedDocumentCategories.isSystem, trackedDocumentCategories.name);
  }
  
  async getTrackedDocumentCategory(id: string): Promise<TrackedDocumentCategory | undefined> {
    const results = await db.select().from(trackedDocumentCategories)
      .where(eq(trackedDocumentCategories.id, id));
    return results[0];
  }
  
  async createTrackedDocumentCategory(category: InsertTrackedDocumentCategory): Promise<TrackedDocumentCategory> {
    const results = await db.insert(trackedDocumentCategories).values(category).returning();
    return results[0];
  }
  
  async updateTrackedDocumentCategory(id: string, category: Partial<InsertTrackedDocumentCategory>): Promise<TrackedDocumentCategory | undefined> {
    const results = await db.update(trackedDocumentCategories)
      .set(category)
      .where(eq(trackedDocumentCategories.id, id))
      .returning();
    return results[0];
  }
  
  async deleteTrackedDocumentCategory(id: string): Promise<boolean> {
    const results = await db.delete(trackedDocumentCategories)
      .where(eq(trackedDocumentCategories.id, id))
      .returning();
    return results.length > 0;
  }
  
  async getTrackedDocuments(categoryId?: string): Promise<TrackedDocument[]> {
    if (categoryId) {
      return db.select().from(trackedDocuments)
        .where(eq(trackedDocuments.categoryId, categoryId))
        .orderBy(desc(trackedDocuments.weekNumber), desc(trackedDocuments.createdAt));
    }
    return db.select().from(trackedDocuments)
      .orderBy(desc(trackedDocuments.weekNumber), desc(trackedDocuments.createdAt));
  }
  
  async getTrackedDocument(id: string): Promise<TrackedDocument | undefined> {
    const results = await db.select().from(trackedDocuments)
      .where(eq(trackedDocuments.id, id));
    return results[0];
  }
  
  async getTrackedDocumentsByWeekRange(fromWeek: number, toWeek: number, categoryId?: string): Promise<TrackedDocument[]> {
    const conditions = [
      gte(trackedDocuments.weekNumber, fromWeek),
      lte(trackedDocuments.weekNumber, toWeek)
    ];
    if (categoryId) {
      conditions.push(eq(trackedDocuments.categoryId, categoryId));
    }
    return db.select().from(trackedDocuments)
      .where(and(...conditions))
      .orderBy(trackedDocuments.weekNumber);
  }
  
  async getTrackedDocumentsByYearMonthRange(fromYearMonth: number, toYearMonth: number, categoryId?: string): Promise<TrackedDocument[]> {
    const conditions = [
      gte(trackedDocuments.yearMonth, fromYearMonth),
      lte(trackedDocuments.yearMonth, toYearMonth)
    ];
    if (categoryId) {
      conditions.push(eq(trackedDocuments.categoryId, categoryId));
    }
    return db.select().from(trackedDocuments)
      .where(and(...conditions))
      .orderBy(trackedDocuments.yearMonth);
  }
  
  async createTrackedDocument(doc: InsertTrackedDocument): Promise<TrackedDocument> {
    const results = await db.insert(trackedDocuments).values(doc).returning();
    return results[0];
  }
  
  async updateTrackedDocument(id: string, doc: Partial<InsertTrackedDocument>): Promise<TrackedDocument | undefined> {
    const results = await db.update(trackedDocuments)
      .set({ ...doc, updatedAt: new Date() })
      .where(eq(trackedDocuments.id, id))
      .returning();
    return results[0];
  }
  
  async deleteTrackedDocument(id: string): Promise<boolean> {
    const results = await db.delete(trackedDocuments)
      .where(eq(trackedDocuments.id, id))
      .returning();
    return results.length > 0;
  }
  
  async updateTrackedDocumentIndexStatus(id: string, isIndexed: boolean, isGraphIndexed: boolean): Promise<TrackedDocument | undefined> {
    const results = await db.update(trackedDocuments)
      .set({ isIndexed, isGraphIndexed })
      .where(eq(trackedDocuments.id, id))
      .returning();
    return results[0];
  }
  
  // Graph RAG 노드 메서드
  async getDocumentGraphNodes(documentId?: string, nodeType?: string): Promise<DocumentGraphNode[]> {
    const conditions = [];
    if (documentId) conditions.push(eq(documentGraphNodes.documentId, documentId));
    if (nodeType) conditions.push(eq(documentGraphNodes.nodeType, nodeType));
    
    if (conditions.length > 0) {
      return db.select().from(documentGraphNodes)
        .where(and(...conditions))
        .orderBy(documentGraphNodes.weekNumber, documentGraphNodes.nodeType);
    }
    return db.select().from(documentGraphNodes)
      .orderBy(documentGraphNodes.weekNumber, documentGraphNodes.nodeType);
  }
  
  async createDocumentGraphNode(node: InsertDocumentGraphNode): Promise<DocumentGraphNode> {
    const results = await db.insert(documentGraphNodes).values(node).returning();
    return results[0];
  }
  
  async createDocumentGraphNodes(nodes: InsertDocumentGraphNode[]): Promise<DocumentGraphNode[]> {
    if (nodes.length === 0) return [];
    return db.insert(documentGraphNodes).values(nodes).returning();
  }
  
  async deleteDocumentGraphNodesByDocument(documentId: string): Promise<number> {
    const results = await db.delete(documentGraphNodes)
      .where(eq(documentGraphNodes.documentId, documentId))
      .returning();
    return results.length;
  }
  
  // Graph RAG 엣지 메서드
  async getDocumentGraphEdges(documentId?: string): Promise<DocumentGraphEdge[]> {
    if (documentId) {
      // 해당 문서의 노드와 연결된 엣지 조회
      const nodes = await this.getDocumentGraphNodes(documentId);
      const nodeIds = nodes.map(n => n.id);
      if (nodeIds.length === 0) return [];
      
      return db.select().from(documentGraphEdges)
        .where(or(
          inArray(documentGraphEdges.sourceNodeId, nodeIds),
          inArray(documentGraphEdges.targetNodeId, nodeIds)
        ));
    }
    return db.select().from(documentGraphEdges);
  }
  
  async createDocumentGraphEdge(edge: InsertDocumentGraphEdge): Promise<DocumentGraphEdge> {
    const results = await db.insert(documentGraphEdges).values(edge).returning();
    return results[0];
  }
  
  async createDocumentGraphEdges(edges: InsertDocumentGraphEdge[]): Promise<DocumentGraphEdge[]> {
    if (edges.length === 0) return [];
    return db.insert(documentGraphEdges).values(edges).returning();
  }
  
  // 변경 추적 메서드
  async getDocumentChangeTracking(fromDocumentId?: string, toDocumentId?: string): Promise<DocumentChangeTracking[]> {
    const conditions = [];
    if (fromDocumentId) conditions.push(eq(documentChangeTracking.fromDocumentId, fromDocumentId));
    if (toDocumentId) conditions.push(eq(documentChangeTracking.toDocumentId, toDocumentId));
    
    if (conditions.length > 0) {
      return db.select().from(documentChangeTracking)
        .where(and(...conditions))
        .orderBy(desc(documentChangeTracking.createdAt));
    }
    return db.select().from(documentChangeTracking)
      .orderBy(desc(documentChangeTracking.createdAt));
  }
  
  async createDocumentChangeTracking(change: InsertDocumentChangeTracking): Promise<DocumentChangeTracking> {
    const results = await db.insert(documentChangeTracking).values(change).returning();
    return results[0];
  }
  
  async createDocumentChangeTrackingBatch(changes: InsertDocumentChangeTracking[]): Promise<DocumentChangeTracking[]> {
    if (changes.length === 0) return [];
    return db.insert(documentChangeTracking).values(changes).returning();
  }

  async createSqlAuditLog(log: InsertSqlAuditLog): Promise<SqlAuditLog> {
    const results = await db.insert(sqlAuditLogs).values(log).returning();
    return results[0];
  }

  async getSqlAuditLogs(limit: number = 100): Promise<SqlAuditLog[]> {
    return db.select().from(sqlAuditLogs)
      .orderBy(desc(sqlAuditLogs.createdAt))
      .limit(limit);
  }

  // ===== Semantic Metric Registry =====
  async getMetricDefinitions(datasetId: string): Promise<MetricDefinition[]> {
    return db.select().from(metricDefinitions)
      .where(eq(metricDefinitions.datasetId, datasetId))
      .orderBy(metricDefinitions.displayName);
  }

  async getMetricDefinition(id: string): Promise<MetricDefinition | undefined> {
    const results = await db.select().from(metricDefinitions).where(eq(metricDefinitions.id, id));
    return results[0];
  }

  async createMetricDefinition(metric: InsertMetricDefinition): Promise<MetricDefinition> {
    const results = await db.insert(metricDefinitions).values(metric).returning();
    return results[0];
  }

  async updateMetricDefinition(id: string, update: Partial<InsertMetricDefinition>): Promise<MetricDefinition | undefined> {
    const results = await db.update(metricDefinitions)
      .set({ ...update, updatedAt: new Date() })
      .where(eq(metricDefinitions.id, id))
      .returning();
    return results[0];
  }

  async deleteMetricDefinition(id: string): Promise<boolean> {
    const results = await db.delete(metricDefinitions).where(eq(metricDefinitions.id, id)).returning();
    return results.length > 0;
  }

  async countMetricsByDataset(): Promise<Record<string, number>> {
    const rows = await db
      .select({ datasetId: metricDefinitions.datasetId, cnt: count() })
      .from(metricDefinitions)
      .groupBy(metricDefinitions.datasetId);
    return Object.fromEntries(rows.map(r => [r.datasetId, Number(r.cnt)]));
  }

  // ===== Column Business Metadata =====
  async getColumnBusinessMetadata(datasetId: string): Promise<ColumnBusinessMetadata[]> {
    return db.select().from(columnBusinessMetadata)
      .where(eq(columnBusinessMetadata.datasetId, datasetId))
      .orderBy(columnBusinessMetadata.columnName);
  }

  async getColumnBusinessMetadataForColumn(datasetId: string, columnName: string): Promise<ColumnBusinessMetadata | undefined> {
    const results = await db.select().from(columnBusinessMetadata)
      .where(and(eq(columnBusinessMetadata.datasetId, datasetId), eq(columnBusinessMetadata.columnName, columnName)));
    return results[0];
  }

  async upsertColumnBusinessMetadata(meta: InsertColumnBusinessMetadata): Promise<ColumnBusinessMetadata> {
    const existing = await this.getColumnBusinessMetadataForColumn(meta.datasetId, meta.columnName);
    if (existing) {
      const results = await db.update(columnBusinessMetadata)
        .set({ ...meta, updatedAt: new Date() })
        .where(eq(columnBusinessMetadata.id, existing.id))
        .returning();
      return results[0];
    }
    const results = await db.insert(columnBusinessMetadata).values(meta).returning();
    return results[0];
  }

  async deleteColumnBusinessMetadata(id: string): Promise<boolean> {
    const results = await db.delete(columnBusinessMetadata).where(eq(columnBusinessMetadata.id, id)).returning();
    return results.length > 0;
  }

  // ── SQL 평가 케이스 ──────────────────────────────────────────────────────
  async getSqlEvalCases(datasetId?: string): Promise<SqlEvalCase[]> {
    if (datasetId) {
      return db.select().from(sqlEvalCases)
        .where(eq(sqlEvalCases.datasetId, datasetId))
        .orderBy(desc(sqlEvalCases.createdAt));
    }
    return db.select().from(sqlEvalCases).orderBy(desc(sqlEvalCases.createdAt));
  }

  async getSqlEvalCase(id: string): Promise<SqlEvalCase | undefined> {
    const results = await db.select().from(sqlEvalCases).where(eq(sqlEvalCases.id, id));
    return results[0];
  }

  async createSqlEvalCase(data: InsertSqlEvalCase): Promise<SqlEvalCase> {
    const results = await db.insert(sqlEvalCases).values(data).returning();
    return results[0];
  }

  async updateSqlEvalCase(id: string, update: Partial<InsertSqlEvalCase>): Promise<SqlEvalCase | undefined> {
    const results = await db.update(sqlEvalCases)
      .set({ ...update, updatedAt: new Date() })
      .where(eq(sqlEvalCases.id, id))
      .returning();
    return results[0];
  }

  async deleteSqlEvalCase(id: string): Promise<boolean> {
    const results = await db.delete(sqlEvalCases).where(eq(sqlEvalCases.id, id)).returning();
    return results.length > 0;
  }

  // ── SQL 평가 실행 결과 ───────────────────────────────────────────────────
  async getSqlEvalRuns(limit: number = 20): Promise<SqlEvalRun[]> {
    return db.select().from(sqlEvalRuns).orderBy(desc(sqlEvalRuns.createdAt)).limit(limit);
  }

  async getSqlEvalRun(id: string): Promise<SqlEvalRun | undefined> {
    const results = await db.select().from(sqlEvalRuns).where(eq(sqlEvalRuns.id, id));
    return results[0];
  }

  async createSqlEvalRun(data: InsertSqlEvalRun): Promise<SqlEvalRun> {
    const results = await db.insert(sqlEvalRuns).values(data).returning();
    return results[0];
  }

  async deleteSqlEvalRun(id: string): Promise<boolean> {
    const results = await db.delete(sqlEvalRuns).where(eq(sqlEvalRuns.id, id)).returning();
    return results.length > 0;
  }
}

export const storage = new MemStorage();
