import type { Express } from "express";
import { storage } from "../storage";
import { insertMessageSchema, insertConversationSchema, insertSasIntegrationSchema, insertSasJobSchema, insertSasDocumentSchema, insertModelSchema, insertAnalysisDatasetSchema, insertEtlIntegrationSchema, insertPlatformModuleSchema, insertModuleApiLogSchema, insertModuleMetricSchema, insertMetricDefinitionSchema, insertColumnBusinessMetadataSchema } from "@shared/schema";
import { analyzeQueryIntent, selectModelForIntent, extractDataEntities, generateStatisticalQuery } from "../analysis";
import * as fs from "fs";
import * as path from "path";
import { z } from "zod";
import {
  availableRModulesResponseSchema,
  modulesVisibleInAnalysisHelp,
} from "@shared/analysis-contracts";
import { fileProcessor } from "../file-processor";
import { vectorStore } from "../vector-store";
import { generateChatStream, generateChat, getProviderStatus } from "../ai-client";
import { selfRAG } from "../self-rag";
import { extractCitations, injectCitationPrompt, type Citation } from "../citation-system";
import { graphRAGSearch, addDocumentToGraph, getGraphStats, getGraphData } from "../graph-rag";
import { analyzeDataStructure, recommendChartByRules, recommendChartWithAI, type ChartRecommendation } from "../chart-recommender";
import { executeSasStoredProcess, SAS_PREDEFINED_MODELS } from "../sas-client";
import { isPythonStatsApiAvailable } from "../python-stats-state";
import { validateAnalysisSlots, getDatasetMetadata, detectAnalysisTypeFromQuery, detectTemporalAggregation, extractDateRangeFromDataset, parseDateRangeFromQuery, generateDateRangePrompt } from "../slot-validator";
import {
  generateSchemaFromNaturalLanguage,
  extractStructuredData,
  detectDocumentTypeAndSchema,
  validateCustomSchema,
  extractMultiPass,
  PREDEFINED_SCHEMAS,
  MAX_DOCUMENT_LENGTH,
  MAX_REQUIREMENT_LENGTH,
  type DynamicSchema,
  type ExtractionResult,
} from "../knowledge-extraction";
import {
  upload, bulkUpload, requireAdmin, requireAdminAuth,
  uploadProgressEmitter, activeUploadJobs, emitUploadProgress,
  safeJsonStringify, cleanLLMResponse, activityLogs, addActivityLog,
  formatElapsedTime, calculateCpuUsage,
  safeEvaluate, extractColumnsFromFormula,
  transformColumnCategorizeSchema, transformColumnCalculateSchema,
  transformColumnExtractDateSchema, transformColumnCombineSchema,
  transformColumnConditionalSchema, transformColumnRequestSchema,
  uploadsDir, sanitizeFilename, execAsync,
} from "./shared";

export async function registerAdminRoutes(app: Express): Promise<void> {
  app.get("/api/admin/health", async (req, res) => {
    try {
      const { checkSystemHealth } = await import("../api-health-monitor");
      const health = await checkSystemHealth();
      res.json(health);
    } catch (error: any) {
      console.error('[System Health] Error:', error);
      res.status(500).json({ error: error.message || "Failed to check system health" });
    }
  });

  // Embedding Model Management APIs
  app.get("/api/admin/embedding-model/status", async (req, res) => {
    try {
      const { getModelStatus } = await import("../download-embedding-model");
      const status = getModelStatus();
      res.json(status);
    } catch (error: any) {
      console.error('[Embedding Model Status] Error:', error);
      res.status(500).json({ error: error.message || "Failed to get embedding model status" });
    }
  });

  app.post("/api/admin/embedding-model/download", async (req, res) => {
    try {
      const { downloadEmbeddingModel } = await import("../download-embedding-model");
      
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      
      const result = await downloadEmbeddingModel((progress) => {
        res.write(`data: ${JSON.stringify(progress)}\n\n`);
      });
      
      res.write(`data: ${JSON.stringify({ status: 'done', ...result })}\n\n`);
      res.end();
    } catch (error: any) {
      console.error('[Embedding Model Download] Error:', error);
      res.write(`data: ${JSON.stringify({ status: 'error', message: error.message })}\n\n`);
      res.end();
    }
  });

  // Search Monitoring APIs
  app.get("/api/admin/search-logs", async (req, res) => {
    try {
      const { limit = 100, dateFrom } = req.query;
      const logs = await storage.getSearchLogs(
        parseInt(limit as string),
        dateFrom ? new Date(dateFrom as string) : undefined
      );
      res.json(logs);
    } catch (error: any) {
      console.error('[Search Logs] Error:', error);
      res.status(500).json({ error: error.message || "Failed to get search logs" });
    }
  });

  app.get("/api/admin/search-logs/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const log = await storage.getSearchLogById(id);
      if (!log) {
        return res.status(404).json({ error: "Search log not found" });
      }
      res.json(log);
    } catch (error: any) {
      console.error('[Search Log by ID] Error:', error);
      res.status(500).json({ error: error.message || "Failed to get search log" });
    }
  });

  app.get("/api/admin/search-stats", async (req, res) => {
    try {
      const { dateFrom } = req.query;
      const stats = await storage.getSearchLogStats(
        dateFrom ? new Date(dateFrom as string) : undefined
      );
      res.json(stats);
    } catch (error: any) {
      console.error('[Search Stats] Error:', error);
      res.status(500).json({ error: error.message || "Failed to get search stats" });
    }
  });

  app.post("/api/admin/search-feedback", async (req, res) => {
    try {
      const { searchLogId, relevanceScore, accuracyScore, feedbackType, comment } = req.body;
      
      if (!searchLogId || !feedbackType) {
        return res.status(400).json({ error: "searchLogId and feedbackType are required" });
      }

      const feedback = await storage.createSearchFeedback({
        searchLogId,
        relevanceScore: relevanceScore || null,
        accuracyScore: accuracyScore || null,
        feedbackType,
        comment: comment || null,
      });

      res.json(feedback);
    } catch (error: any) {
      console.error('[Create Search Feedback] Error:', error);
      res.status(500).json({ error: error.message || "Failed to create search feedback" });
    }
  });

  app.get("/api/admin/search-feedback", async (req, res) => {
    try {
      const { searchLogId, limit = 100 } = req.query;
      const feedback = await storage.getSearchFeedback(
        searchLogId as string | undefined,
        parseInt(limit as string)
      );
      res.json(feedback);
    } catch (error: any) {
      console.error('[Search Feedback] Error:', error);
      res.status(500).json({ error: error.message || "Failed to get search feedback" });
    }
  });

  app.get("/api/admin/sql-audit-logs", requireAdmin, async (req, res) => {
    try {
      const { limit = 100 } = req.query;
      const logs = await storage.getSqlAuditLogs(Math.min(parseInt(limit as string) || 100, 500));
      res.json(logs);
    } catch (error: any) {
      console.error('[SQL Audit Logs] Error:', error);
      res.status(500).json({ error: error.message || "Failed to get SQL audit logs" });
    }
  });

  app.get("/api/admin/feedback-stats", async (req, res) => {
    try {
      const { dateFrom } = req.query;
      const stats = await storage.getSearchFeedbackStats(
        dateFrom ? new Date(dateFrom as string) : undefined
      );
      res.json(stats);
    } catch (error: any) {
      console.error('[Feedback Stats] Error:', error);
      res.status(500).json({ error: error.message || "Failed to get feedback stats" });
    }
  });

  // ============================================
  // R 모듈 공개 API (승인되고 활성화된 모듈만)
  // ============================================
  
  // 사용 가능한 R 모듈 목록 조회 (인증 불필요)
  app.get("/api/r-modules/available", async (req, res) => {
    try {
      // 모든 모듈 조회 후 승인되고 활성화된 모듈만 필터링
      const allModules = await storage.getRModules();
      // 대소문자 정규화하여 approved 상태이고 isEnabled인 모듈만 필터링
      const enabledModules = modulesVisibleInAnalysisHelp(allModules);
      res.json(availableRModulesResponseSchema.parse(enabledModules));
    } catch (error: any) {
      console.error('[R Modules Available] Error:', error);
      res.status(500).json({ error: error.message || "Failed to get available R modules" });
    }
  });

  // ============================================
  // R 모듈 레지스트리 API (관리자 전용)
  // ============================================
  
  // R 모듈 Zod 스키마 (생성용)
  const rModuleCreateSchema = z.object({
    name: z.string().min(1).max(100),
    description: z.string().max(500).optional(),
    category: z.enum(['statistics', 'visualization', 'ml', 'preprocessing', 'custom']),
    originalCode: z.string().min(10).max(50000),
    entryFunction: z.string().min(1).max(100),
    requiredPackages: z.array(z.string()).optional(),
    targetDatasetId: z.string().optional()
  });
  
  // R 모듈 Zod 스키마 (업데이트용 - 모든 필드 선택적)
  const rModuleUpdateSchema = z.object({
    name: z.string().min(1).max(100).optional(),
    description: z.string().max(500).nullable().optional(),
    category: z.enum(['statistics', 'visualization', 'ml', 'preprocessing', 'custom']).optional(),
    originalCode: z.string().min(10).max(50000).optional(),
    entryFunction: z.string().min(1).max(100).optional(),
    requiredPackages: z.array(z.string()).nullable().optional()
  });
  
  // R 모듈 목록 조회 (인증 필요)
  app.get("/api/admin/r-modules", requireAdminAuth, async (req, res) => {
    try {
      const { category, status } = req.query;
      const modules = await storage.getRModules(
        category as string | undefined,
        status as string | undefined
      );
      res.json(modules);
    } catch (error: any) {
      console.error('[R Modules] Error:', error);
      res.status(500).json({ error: error.message || "Failed to get R modules" });
    }
  });
  
  // R 모듈 상세 조회 (인증 필요)
  app.get("/api/admin/r-modules/:id", requireAdminAuth, async (req, res) => {
    try {
      const { id } = req.params;
      const module = await storage.getRModule(id);
      if (!module) {
        return res.status(404).json({ error: "R module not found" });
      }
      res.json(module);
    } catch (error: any) {
      console.error('[R Module by ID] Error:', error);
      res.status(500).json({ error: error.message || "Failed to get R module" });
    }
  });
  
  // R 모듈 등록 (코드 검증 및 리팩토링 포함, 인증 필요)
  app.post("/api/admin/r-modules", requireAdminAuth, async (req, res) => {
    try {
      // Zod 스키마로 요청 검증
      const parseResult = rModuleCreateSchema.safeParse(req.body);
      if (!parseResult.success) {
        return res.status(400).json({
          error: "요청 데이터 형식이 올바르지 않습니다.",
          details: parseResult.error.errors
        });
      }
      
      const { name, description, category, originalCode, entryFunction, requiredPackages, targetDatasetId } = parseResult.data;
      
      // 대상 데이터셋 정보 가져오기
      let datasetColumns: string[] = [];
      let datasetColumnTypes: Record<string, { type: string }> = {};
      
      if (targetDatasetId) {
        const dataset = await storage.getAnalysisDataset(targetDatasetId);
        if (dataset) {
          datasetColumns = (dataset.columns as string[]) || [];
          datasetColumnTypes = (dataset.columnTypes as Record<string, { type: string }>) || {};
        }
      }
      
      // 코드 검증 및 리팩토링 처리
      const { processModuleRegistration } = await import('../r-module-registry');
      const registrationResult = await processModuleRegistration(
        { name, description, category, originalCode, entryFunction, requiredPackages },
        datasetColumns,
        datasetColumnTypes
      );
      
      if (!registrationResult.success && registrationResult.validation.securityIssues.some(i => i.severity === 'critical')) {
        return res.status(400).json({
          error: "코드 보안 검사 실패",
          validation: registrationResult.validation,
          securityIssues: registrationResult.validation.securityIssues
        });
      }
      
      // DB에 모듈 저장
      const module = await storage.createRModule({
        name,
        description: description || null,
        category,
        originalCode,
        refactoredCode: registrationResult.refactoringResult?.refactoredCode || null,
        entryFunction,
        requiredPackages: requiredPackages || null,
        parameterSchema: { data: { type: 'dataframe', required: true } },
        columnMappings: registrationResult.mappingResult?.mappings.reduce((acc, m) => {
          acc[m.originalName] = m.systemName;
          return acc;
        }, {} as Record<string, string>) || null,
        compatibleDatasets: targetDatasetId ? [targetDatasetId] : null,
        requiredColumnTypes: null,
        outputSchema: null,
        status: registrationResult.validation.isValid ? 'validated' : 'pending',
        validationErrors: registrationResult.validation.errors.length > 0 
          ? registrationResult.validation.errors 
          : null,
        securityScanResult: registrationResult.validation.securityIssues.length > 0 
          ? registrationResult.validation.securityIssues 
          : null,
        runtimeConstraints: { maxMemoryMB: 2048, maxExecutionSec: 300 },
        isSandboxed: true,
      });
      
      res.json({
        module,
        validation: registrationResult.validation,
        mappingResult: registrationResult.mappingResult,
        refactoringChanges: registrationResult.refactoringResult?.changes,
        plumberEndpoint: registrationResult.plumberEndpoint
      });
    } catch (error: any) {
      console.error('[Create R Module] Error:', error);
      res.status(500).json({ error: error.message || "Failed to create R module" });
    }
  });
  
  // R 모듈 업데이트 (인증 필요, Zod 검증)
  app.patch("/api/admin/r-modules/:id", requireAdminAuth, async (req, res) => {
    try {
      const { id } = req.params;
      
      // Zod 스키마로 요청 검증
      const parseResult = rModuleUpdateSchema.safeParse(req.body);
      if (!parseResult.success) {
        return res.status(400).json({
          error: "요청 데이터 형식이 올바르지 않습니다.",
          details: parseResult.error.errors
        });
      }
      
      const updates: any = parseResult.data;
      
      // 코드가 변경된 경우 재검증 (보안 스캔 재실행)
      if (updates.originalCode) {
        const { validateRCode, scanSecurityIssues } = await import('../r-module-registry');
        
        // 현재 모듈 조회하여 entryFunction 가져오기
        const existingModule = await storage.getRModule(id);
        if (!existingModule) {
          return res.status(404).json({ error: "R module not found" });
        }
        
        const entryFunction = updates.entryFunction || existingModule.entryFunction;
        const validation = validateRCode(updates.originalCode, { entryFunction });
        
        // 보안 스캔 재실행
        const securityIssues = scanSecurityIssues(updates.originalCode);
        
        if (!validation.isValid) {
          return res.status(400).json({
            error: "코드 검증 실패",
            validation,
            securityIssues
          });
        }
        
        // 업데이트에 검증 결과 포함
        updates.validationErrors = validation.errors.length > 0 ? validation.errors : null;
        updates.securityScanResult = securityIssues.length > 0 ? securityIssues : null;
        updates.status = 'pending'; // 재승인 필요
        updates.approvedBy = null;
        updates.approvedAt = null;
      }
      
      const module = await storage.updateRModule(id, updates);
      if (!module) {
        return res.status(404).json({ error: "R module not found" });
      }
      res.json(module);
    } catch (error: any) {
      console.error('[Update R Module] Error:', error);
      res.status(500).json({ error: error.message || "Failed to update R module" });
    }
  });
  
  // R 모듈 삭제 (인증 필요)
  app.delete("/api/admin/r-modules/:id", requireAdminAuth, async (req, res) => {
    try {
      const { id } = req.params;
      const deleted = await storage.deleteRModule(id);
      if (!deleted) {
        return res.status(404).json({ error: "R module not found" });
      }
      res.json({ success: true });
    } catch (error: any) {
      console.error('[Delete R Module] Error:', error);
      res.status(500).json({ error: error.message || "Failed to delete R module" });
    }
  });
  
  // R 모듈 승인 (인증 필요)
  app.post("/api/admin/r-modules/:id/approve", requireAdminAuth, async (req, res) => {
    try {
      const { id } = req.params;
      const { approvedBy } = req.body;
      
      if (!approvedBy) {
        return res.status(400).json({ error: "approvedBy is required" });
      }
      
      // 승인 전 보안 이슈 확인
      const existingModule = await storage.getRModule(id);
      if (!existingModule) {
        return res.status(404).json({ error: "R module not found" });
      }
      
      // critical/high 보안 이슈가 있으면 승인 불가
      const securityIssues = existingModule.securityScanResult as any[] || [];
      const criticalIssues = securityIssues.filter((i: any) => 
        i.severity === 'critical' || i.severity === 'high'
      );
      
      if (criticalIssues.length > 0) {
        return res.status(400).json({
          error: "보안 위험이 있어 승인할 수 없습니다. 먼저 코드를 수정해주세요.",
          securityIssues: criticalIssues
        });
      }
      
      const module = await storage.approveRModule(id, approvedBy);
      if (!module) {
        return res.status(404).json({ error: "R module not found" });
      }
      res.json(module);
    } catch (error: any) {
      console.error('[Approve R Module] Error:', error);
      res.status(500).json({ error: error.message || "Failed to approve R module" });
    }
  });
  
  // R 모듈 활성화/비활성화 토글 (인증 필요)
  app.post("/api/admin/r-modules/:id/toggle", requireAdminAuth, async (req, res) => {
    try {
      const { id } = req.params;
      
      const module = await storage.toggleRModule(id);
      if (!module) {
        return res.status(404).json({ error: "R module not found" });
      }
      
      res.json({
        ...module,
        message: module.isActive ? "모듈이 활성화되었습니다." : "모듈이 비활성화되었습니다."
      });
    } catch (error: any) {
      console.error('[Toggle R Module] Error:', error);
      res.status(500).json({ error: error.message || "Failed to toggle R module" });
    }
  });
  
  // R 모듈 코드 분석 (검증 + 매핑 제안, 인증 필요)
  app.post("/api/admin/r-modules/analyze", requireAdminAuth, async (req, res) => {
    try {
      const { code, entryFunction, datasetId } = req.body;
      
      if (!code) {
        return res.status(400).json({ error: "code is required" });
      }
      
      const { validateRCode, extractColumnReferences, findColumnMappings, scanSecurityIssues } = await import('../r-module-registry');
      
      // 코드에서 사용하는 컬럼 추출
      const codeColumns = extractColumnReferences(code);
      
      // 보안 스캔
      const securityIssues = scanSecurityIssues(code);
      
      // 기본 검증
      const validation = validateRCode(code, { entryFunction });
      
      // 데이터셋 매핑 (선택적)
      let mappingResult = null;
      if (datasetId) {
        const dataset = await storage.getAnalysisDataset(datasetId);
        if (dataset) {
          const datasetColumns = (dataset.columns as string[]) || [];
          const datasetColumnTypes = (dataset.columnTypes as Record<string, { type: string }>) || {};
          mappingResult = findColumnMappings(codeColumns, datasetColumns, datasetColumnTypes);
        }
      }
      
      res.json({
        validation,
        extractedColumns: codeColumns,
        securityIssues,
        mappingResult
      });
    } catch (error: any) {
      console.error('[Analyze R Code] Error:', error);
      res.status(500).json({ error: error.message || "Failed to analyze R code" });
    }
  });
  
  // R 모듈 실행 (인증 필요, 보안 검증 강화)
  app.post("/api/admin/r-modules/:id/execute", requireAdminAuth, async (req, res) => {
    try {
      const { id } = req.params;
      const { datasetId, parameters } = req.body;
      
      if (!datasetId) {
        return res.status(400).json({ error: "datasetId is required" });
      }
      
      // 모듈 조회
      const module = await storage.getRModule(id);
      if (!module) {
        return res.status(404).json({ error: "R module not found" });
      }
      
      // 승인 상태 확인 (approved만 허용)
      if (module.status !== 'approved') {
        return res.status(400).json({ 
          error: "모듈이 관리자에 의해 승인되지 않았습니다. 승인 후 실행 가능합니다.",
          currentStatus: module.status
        });
      }
      
      // 보안 이슈 최종 확인 (critical/high 있으면 실행 불가)
      const securityIssues = module.securityScanResult as any[] || [];
      const criticalIssues = securityIssues.filter((i: any) => 
        i.severity === 'critical' || i.severity === 'high'
      );
      
      if (criticalIssues.length > 0) {
        return res.status(400).json({
          error: "보안 위험이 있어 실행할 수 없습니다.",
          securityIssues: criticalIssues
        });
      }
      
      // 데이터셋 조회
      const dataset = await storage.getAnalysisDataset(datasetId);
      if (!dataset) {
        return res.status(404).json({ error: "Dataset not found" });
      }
      
      // 실행 로그 생성
      const execution = await storage.createRModuleExecution({
        moduleId: id,
        datasetId,
        inputParameters: parameters || {},
        appliedMappings: module.columnMappings || {},
        status: 'running',
      });
      
      const startTime = Date.now();
      
      try {
        // R API로 실행 요청
        const { rStatsApi } = await import('../r-stats-api-client');
        
        // 데이터 변환
        const columns = (dataset.columns as string[]) || [];
        const dataArray = (dataset.data as any[][]) || [];
        const data = dataArray.map(row => {
          const obj: any = {};
          columns.forEach((col, idx) => {
            obj[col] = row[idx];
          });
          return obj;
        });
        
        // 커스텀 분석 실행 (리팩토링된 코드 사용)
        const codeToExecute = module.refactoredCode || module.originalCode;
        
        // TODO: 실제 R 서버에서 동적 코드 실행 지원 필요
        // 현재는 기본 분석으로 대체
        const result = await rStatsApi.customAnalysis({
          code: codeToExecute,
          data,
          parameters: parameters || {}
        });
        
        const executionTime = Date.now() - startTime;
        
        // 실행 로그 업데이트
        await storage.updateRModuleExecution(execution.id, {
          status: result.success ? 'completed' : 'failed',
          result: result,
          executionTimeMs: executionTime,
          errorMessage: result.error || null,
        });
        
        res.json({
          executionId: execution.id,
          status: result.success ? 'completed' : 'failed',
          result,
          executionTimeMs: executionTime
        });
      } catch (execError: any) {
        const executionTime = Date.now() - startTime;
        
        await storage.updateRModuleExecution(execution.id, {
          status: 'failed',
          errorMessage: execError.message,
          executionTimeMs: executionTime,
        });
        
        throw execError;
      }
    } catch (error: any) {
      console.error('[Execute R Module] Error:', error);
      res.status(500).json({ error: error.message || "Failed to execute R module" });
    }
  });
  
  // R 모듈 실행 기록 조회 (인증 필요)
  app.get("/api/admin/r-modules/:id/executions", requireAdminAuth, async (req, res) => {
    try {
      const { id } = req.params;
      const { limit = 50 } = req.query;
      
      const executions = await storage.getRModuleExecutions(id, parseInt(limit as string));
      res.json(executions);
    } catch (error: any) {
      console.error('[R Module Executions] Error:', error);
      res.status(500).json({ error: error.message || "Failed to get R module executions" });
    }
  });

  // R 템플릿 매니페스트 조회 (인증 불필요)
  app.get("/api/r-templates/manifest", async (req, res) => {
    try {
      const manifestPath = path.join(process.cwd(), "r_templates/demand-forecasting/r_template_manifest.json");
      
      // 파일 존재 여부 확인
      try {
        await fs.promises.access(manifestPath, fs.constants.R_OK);
      } catch {
        // 파일이 없으면 빈 템플릿 목록 반환 (로컬 환경 지원)
        console.log('[R Templates] Manifest file not found, returning empty templates');
        return res.json({
          version: "1.0.0",
          name: "R Template Library",
          description: "R 템플릿 라이브러리 (템플릿 없음)",
          templates: []
        });
      }
      
      const manifestContent = await fs.promises.readFile(manifestPath, "utf-8");
      res.json(JSON.parse(manifestContent));
    } catch (error: any) {
      console.error('[R Templates] Error loading manifest:', error);
      res.status(500).json({ error: "Failed to load R template manifest" });
    }
  });

  // R 템플릿 코드 조회 (인증 불필요)
  app.get("/api/r-templates/code/:templatePath(*)", async (req, res) => {
    try {
      const templatePath = req.params.templatePath;
      
      // 보안: 경로 탐색 공격 방지 - ".." 패턴 명시적 차단
      if (templatePath.includes('..') || templatePath.includes('\0')) {
        console.warn('[R Templates] Path traversal attempt blocked:', templatePath);
        return res.status(403).json({ error: "Access denied - invalid path" });
      }

      // .R 파일만 허용 (대소문자 구분 없이)
      if (!templatePath.toLowerCase().endsWith('.r')) {
        return res.status(400).json({ error: "Only .R files are allowed" });
      }

      const basePath = path.resolve(process.cwd(), "r_templates/demand-forecasting");
      const fullPath = path.resolve(basePath, templatePath);
      
      // 보안: 정규화된 경로가 베이스 경로 내부인지 확인
      if (!fullPath.startsWith(basePath + path.sep)) {
        console.warn('[R Templates] Path escape attempt blocked:', fullPath);
        return res.status(403).json({ error: "Access denied - path outside template directory" });
      }

      // 매니페스트에 등록된 템플릿인지 확인 (추가 보안)
      const manifestPath = path.join(basePath, "r_template_manifest.json");
      const manifestContent = await fs.promises.readFile(manifestPath, "utf-8");
      const manifest = JSON.parse(manifestContent);
      const isValidTemplate = manifest.templates.some((t: any) => t.path === templatePath);
      
      if (!isValidTemplate) {
        console.warn('[R Templates] Unlisted template requested:', templatePath);
        return res.status(404).json({ error: "Template not found in manifest" });
      }

      const code = await fs.promises.readFile(fullPath, "utf-8");
      res.type("text/plain").send(code);
    } catch (error: any) {
      console.error('[R Templates] Error loading template code:', error);
      res.status(404).json({ error: "Template not found" });
    }
  });

  // ==================== 대시보드 API ====================
  
  // 대시보드 목록 조회

  // ==================== Semantic Metric Registry API ====================

  // 데이터셋별 메트릭 목록 조회
  app.get("/api/datasets/:datasetId/metrics", requireAdmin, async (req, res) => {
    try {
      const metrics = await storage.getMetricDefinitions(req.params.datasetId);
      res.json(metrics);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 메트릭 생성
  app.post("/api/datasets/:datasetId/metrics", requireAdmin, async (req, res) => {
    try {
      const parsed = insertMetricDefinitionSchema.safeParse({ ...req.body, datasetId: req.params.datasetId });
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const metric = await storage.createMetricDefinition(parsed.data);
      res.status(201).json(metric);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 메트릭 수정
  app.patch("/api/datasets/:datasetId/metrics/:id", requireAdmin, async (req, res) => {
    try {
      const metric = await storage.updateMetricDefinition(req.params.id, req.body);
      if (!metric) return res.status(404).json({ error: "Metric not found" });
      res.json(metric);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 메트릭 삭제
  app.delete("/api/datasets/:datasetId/metrics/:id", requireAdmin, async (req, res) => {
    try {
      const ok = await storage.deleteMetricDefinition(req.params.id);
      if (!ok) return res.status(404).json({ error: "Metric not found" });
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // ==================== Column Business Metadata API ====================

  // 데이터셋별 컬럼 비즈니스 메타데이터 조회
  app.get("/api/datasets/:datasetId/column-metadata", requireAdmin, async (req, res) => {
    try {
      const meta = await storage.getColumnBusinessMetadata(req.params.datasetId);
      res.json(meta);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 컬럼 비즈니스 메타데이터 저장 (upsert)
  app.put("/api/datasets/:datasetId/column-metadata", requireAdmin, async (req, res) => {
    try {
      const parsed = insertColumnBusinessMetadataSchema.safeParse({ ...req.body, datasetId: req.params.datasetId });
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const meta = await storage.upsertColumnBusinessMetadata(parsed.data);
      res.json(meta);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 컬럼 비즈니스 메타데이터 일괄 저장
  app.put("/api/datasets/:datasetId/column-metadata/batch", requireAdmin, async (req, res) => {
    try {
      const { items } = req.body;
      if (!Array.isArray(items)) return res.status(400).json({ error: "items must be an array" });
      const results = await Promise.all(
        items.map(item => storage.upsertColumnBusinessMetadata({ ...item, datasetId: req.params.datasetId }))
      );
      res.json(results);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 컬럼 비즈니스 메타데이터 삭제
  app.delete("/api/datasets/:datasetId/column-metadata/:id", requireAdmin, async (req, res) => {
    try {
      const ok = await storage.deleteColumnBusinessMetadata(req.params.id);
      if (!ok) return res.status(404).json({ error: "Column metadata not found" });
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
}
