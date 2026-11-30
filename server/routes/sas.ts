import { knowledgeRequestFilter, knowledgeViewer, loadKnowledgeScope } from "../knowledge-access";
import { tmpdir } from "node:os";
import type { Express } from "express";
import multer from "multer";
import { storage } from "../storage";
import { insertMessageSchema, insertConversationSchema, insertSasIntegrationSchema, insertSasJobSchema, insertSasDocumentSchema, insertModelSchema, insertAnalysisDatasetSchema, insertEtlIntegrationSchema, insertPlatformModuleSchema, insertModuleApiLogSchema, insertModuleMetricSchema } from "@shared/schema";
import { analyzeQueryIntent, selectModelForIntent, extractDataEntities, generateStatisticalQuery } from "../analysis";
import * as fs from "fs";
import * as path from "path";
import { z } from "zod";
import { sasExecutionFailureContract, sasExecutionSuccessContract } from "@shared/analysis-contracts";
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
  type UploadProgress,
  safeEvaluate, extractColumnsFromFormula,
  transformColumnCategorizeSchema, transformColumnCalculateSchema,
  transformColumnExtractDateSchema, transformColumnCombineSchema,
  transformColumnConditionalSchema, transformColumnRequestSchema,
  uploadsDir, sanitizeFilename, execAsync,
} from "./shared";

export async function registerSasRoutes(app: Express): Promise<void> {
  app.get("/api/sas/status", async (req, res) => {
    try {
      const { getSasStatus, checkSasAvailability, isSasIntegrationEnabled } = await import('../sas-client');
      
      const enabled = isSasIntegrationEnabled();
      
      // 비활성화된 경우 체크 없이 바로 반환
      if (!enabled) {
        res.json({
          available: false,
          serverUrl: '',
          lastChecked: new Date(),
          errorMessage: 'SAS 연계가 비활성화되어 있습니다.',
          autoDetected: true,
          enabled: false,
        });
        return;
      }
      
      // 캐시된 상태가 없으면 새로 확인
      let status = getSasStatus();
      if (!status) {
        status = await checkSasAvailability();
      }
      
      res.json({
        available: status.available,
        serverUrl: status.serverUrl,
        lastChecked: status.lastChecked,
        errorMessage: status.errorMessage,
        autoDetected: true,
        enabled: true,
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to check SAS status" });
    }
  });
  
  // SAS 연계 활성화/비활성화 토글 API
  app.post("/api/sas/toggle", async (req, res) => {
    try {
      const { setSasIntegrationEnabled, isSasIntegrationEnabled } = await import('../sas-client');
      const { enabled } = req.body as { enabled?: boolean };
      
      // enabled가 명시적으로 전달되면 그 값 사용, 아니면 토글
      const newState = enabled !== undefined ? enabled : !isSasIntegrationEnabled();
      setSasIntegrationEnabled(newState);
      
      res.json({
        enabled: newState,
        message: newState ? 'SAS 연계가 활성화되었습니다.' : 'SAS 연계가 비활성화되었습니다.',
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to toggle SAS integration" });
    }
  });

  // SAS 상태 새로고침 (강제 재확인)
  app.post("/api/sas/status/refresh", async (req, res) => {
    try {
      const { resetSasCache, checkSasAvailability, isSasIntegrationEnabled } = await import('../sas-client');
      
      // 비활성화된 경우 체크 스킵
      if (!isSasIntegrationEnabled()) {
        res.json({
          available: false,
          serverUrl: '',
          lastChecked: new Date(),
          errorMessage: 'SAS 연계가 비활성화되어 있습니다.',
          autoDetected: true,
          enabled: false,
        });
        return;
      }
      
      resetSasCache();
      const status = await checkSasAvailability();
      
      res.json({
        available: status.available,
        serverUrl: status.serverUrl,
        lastChecked: status.lastChecked,
        errorMessage: status.errorMessage,
        autoDetected: true,
        enabled: true,
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to refresh SAS status" });
    }
  });

  app.get("/api/sas/integrations", async (req, res) => {
    try {
      const integrations = await storage.getSasIntegrations();
      const sanitized = integrations.map(({ token, ...rest }) => ({
        ...rest,
        token: "••••••••", // Mask token in responses
      }));
      res.json(sanitized);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch SAS integrations" });
    }
  });

  app.post("/api/sas/integrations", async (req, res) => {
    try {
      const data = insertSasIntegrationSchema.parse(req.body);
      const integration = await storage.createSasIntegration(data);
      const { token, ...sanitized } = integration;
      res.json({ ...sanitized, token: "••••••••" });
    } catch (error) {
      res.status(400).json({ error: "Invalid integration data" });
    }
  });

  app.put("/api/sas/integrations/:id", async (req, res) => {
    try {
      const data = insertSasIntegrationSchema.partial().parse(req.body);
      const updated = await storage.updateSasIntegration(req.params.id, data);
      if (!updated) {
        res.status(404).json({ error: "Integration not found" });
        return;
      }
      const { token, ...sanitized } = updated;
      res.json({ ...sanitized, token: "••••••••" });
    } catch (error) {
      res.status(400).json({ error: "Failed to update integration" });
    }
  });

  app.delete("/api/sas/integrations/:id", async (req, res) => {
    try {
      const deleted = await storage.deleteSasIntegration(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: "Integration not found" });
        return;
      }
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to delete integration" });
    }
  });

  app.post("/api/sas/integrations/:id/toggle", async (req, res) => {
    try {
      const updated = await storage.toggleSasIntegration(req.params.id);
      if (!updated) {
        res.status(404).json({ error: "Integration not found" });
        return;
      }
      const { token, ...sanitized } = updated;
      res.json({ ...sanitized, token: "••••••••" });
    } catch (error) {
      res.status(500).json({ error: "Failed to toggle integration" });
    }
  });

  app.get("/api/admin/etl-integrations", async (req, res) => {
    try {
      const integrations = await storage.getEtlIntegrations();
      const sanitized = integrations.map(({ password, ...rest }) => rest);
      res.json(sanitized);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch ETL integrations" });
    }
  });

  app.post("/api/admin/etl-integrations", async (req, res) => {
    try {
      const data = insertEtlIntegrationSchema.parse(req.body);
      const integration = await storage.createEtlIntegration(data);
      const { password, ...sanitized } = integration;
      res.json(sanitized);
    } catch (error) {
      res.status(400).json({ error: "Invalid integration data" });
    }
  });

  app.put("/api/admin/etl-integrations/:id", async (req, res) => {
    try {
      const data = insertEtlIntegrationSchema.partial().parse(req.body);
      const updated = await storage.updateEtlIntegration(req.params.id, data);
      if (!updated) {
        res.status(404).json({ error: "Integration not found" });
        return;
      }
      const { password, ...sanitized } = updated;
      res.json(sanitized);
    } catch (error) {
      res.status(400).json({ error: "Failed to update integration" });
    }
  });

  app.delete("/api/admin/etl-integrations/:id", async (req, res) => {
    try {
      const deleted = await storage.deleteEtlIntegration(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: "Integration not found" });
        return;
      }
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to delete integration" });
    }
  });

  app.post("/api/admin/etl-integrations/:id/toggle", async (req, res) => {
    try {
      const updated = await storage.toggleEtlIntegration(req.params.id);
      if (!updated) {
        res.status(404).json({ error: "Integration not found" });
        return;
      }
      const { password, ...sanitized } = updated;
      res.json(sanitized);
    } catch (error) {
      res.status(500).json({ error: "Failed to toggle integration" });
    }
  });

  app.get("/api/sas/jobs", async (req, res) => {
    try {
      const integrationId = req.query.integrationId as string | undefined;
      const jobs = await storage.getSasJobs(integrationId);
      res.json(jobs);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch SAS jobs" });
    }
  });

  app.post("/api/sas/jobs", async (req, res) => {
    try {
      const data = insertSasJobSchema.parse(req.body);
      const job = await storage.createSasJob(data);
      res.json(job);
    } catch (error) {
      res.status(400).json({ error: "Invalid job data" });
    }
  });

  app.put("/api/sas/jobs/:id", async (req, res) => {
    try {
      const updated = await storage.updateSasJob(req.params.id, req.body);
      if (!updated) {
        res.status(404).json({ error: "Job not found" });
        return;
      }
      res.json(updated);
    } catch (error) {
      res.status(400).json({ error: "Failed to update job" });
    }
  });

  app.delete("/api/sas/jobs/:id", async (req, res) => {
    try {
      const deleted = await storage.deleteSasJob(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: "Job not found" });
        return;
      }
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to delete job" });
    }
  });

  app.post("/api/sas/jobs/:id/execute", async (req, res) => {
    let execution: { executedAt: Date; started: number } | undefined;
    try {
      const job = await storage.getSasJob(req.params.id);
      if (!job) {
        res.status(404).json({ error: "Job not found" });
        return;
      }

      const integration = job.sasIntegrationId 
        ? await storage.getSasIntegration(job.sasIntegrationId)
        : null;

      if (!integration) {
        res.status(400).json({ error: "SAS 연계 설정이 필요합니다." });
        return;
      }

      const { executeSasStoredProcess } = await import('../sas-client');

      const executedAt = new Date();
      execution = { executedAt, started: performance.now() };
      await storage.updateSasJob(req.params.id, { 
        status: 'running',
        executedAt,
      });

      const sasParams = job.parameters as Record<string, string> || {};
      
      const result = await executeSasStoredProcess({
        serverUrl: integration.serverUrl,
        username: process.env.SAS_USERNAME ?? "",
        password: process.env.SAS_PASSWORD ?? "",
        program: job.endpoint,
        parameters: sasParams,
      });

      if (result.success) {
        const contract = sasExecutionSuccessContract(result.html, {
          executedAt,
          duration: result.duration,
        });
        await storage.updateSasJob(req.params.id, contract.storedUpdate);
        res.json(contract.response);
      } else {
        const contract = sasExecutionFailureContract(result.error ?? "SAS execution failed", {
          executedAt,
          duration: result.duration,
        });
        await storage.updateSasJob(req.params.id, contract.storedUpdate);
        res.status(500).json(contract.response);
      }
    } catch (error) {
      console.error('[SAS] Job execution error:', error);
      const message = "Failed to execute SAS job";
      if (!execution) {
        res.status(500).json({ success: false, error: message });
        return;
      }
      const contract = sasExecutionFailureContract(message, {
        executedAt: execution.executedAt,
        duration: Math.round(performance.now() - execution.started),
      });
      try {
        await storage.updateSasJob(req.params.id, contract.storedUpdate);
      } catch (storageError) {
        console.error('[SAS] Failed to persist execution error:', storageError);
      }
      res.status(500).json(contract.response);
    }
  });

  app.post("/api/sas/test-connection", async (req, res) => {
    try {
      const { serverUrl, username, password } = req.body;
      const { testSasConnection } = await import('../sas-client');
      
      const connected = await testSasConnection(serverUrl, username || 'sasdemo', password || 'sask@123');
      res.json({ connected });
    } catch (error) {
      res.status(500).json({ connected: false, error: "Connection test failed" });
    }
  });

  app.get("/api/sas/models", async (_req, res) => {
    try {
      const { SAS_PREDEFINED_MODELS } = await import('../sas-client');
      res.json(SAS_PREDEFINED_MODELS);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch SAS models" });
    }
  });

  // SAS 데이터셋 변수 목록 조회
  app.get("/api/sas/datasets", async (_req, res) => {
    try {
      const { getAvailableSasDatasets } = await import('../sas-client');
      const datasets = getAvailableSasDatasets();
      res.json({ datasets });
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch SAS datasets" });
    }
  });

  app.get("/api/sas/datasets/:dataName/variables", async (req, res) => {
    try {
      const { getSasDatasetVariables } = await import('../sas-client');
      const dataName = decodeURIComponent(req.params.dataName);
      const result = await getSasDatasetVariables(dataName);
      
      if (result.success) {
        res.json(result);
      } else {
        res.status(404).json(result);
      }
    } catch (error) {
      res.status(500).json({ 
        success: false, 
        error: "Failed to fetch dataset variables" 
      });
    }
  });

  // SAS 모델별 기본 매개변수 조회
  app.get("/api/sas/models/:modelId/defaults", async (req, res) => {
    try {
      const { getSasModelDefaultParams } = await import('../sas-client');
      const params = getSasModelDefaultParams(req.params.modelId);
      
      if (params) {
        res.json(params);
      } else {
        res.status(404).json({ error: `모델 '${req.params.modelId}'의 기본 매개변수를 찾을 수 없습니다.` });
      }
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch model defaults" });
    }
  });

  // 모든 SAS 모델의 기본 매개변수 목록
  app.get("/api/sas/models/defaults", async (_req, res) => {
    try {
      const { getAllSasModelDefaultParams } = await import('../sas-client');
      res.json(getAllSasModelDefaultParams());
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch all model defaults" });
    }
  });

  app.post("/api/sas/quick-test", async (req, res) => {
    try {
      const { modelId, program, parameters, credentials } = req.body;
      const { executeSasStoredProcess, SAS_DEFAULT_CONFIG } = await import('../sas-client');
      
      // 사용자가 입력한 credentials 사용, 없으면 기본값 사용
      const username = credentials?.userId || SAS_DEFAULT_CONFIG.username;
      const password = credentials?.password || SAS_DEFAULT_CONFIG.password;
      
      console.log(`[SAS Quick Test] Running model: ${modelId}, program: ${program}, user: ${username}`);
      
      const result = await executeSasStoredProcess({
        serverUrl: SAS_DEFAULT_CONFIG.serverUrl,
        username: username,
        password: password,
        program: program,
        parameters: parameters,
      });
      
      if (result.success) {
        res.json({
          success: true,
          html: result.html,
          duration: result.duration,
          modelId: modelId,
        });
      } else {
        res.status(500).json({
          success: false,
          error: result.error,
          modelId: modelId,
        });
      }
    } catch (error) {
      console.error('[SAS Quick Test] Error:', error);
      res.status(500).json({ 
        success: false, 
        error: error instanceof Error ? error.message : "SAS quick test failed" 
      });
    }
  });

  // SAS 작업 실행 로그 설명 API
  app.get("/api/sas/jobs/:id/explain", async (req, res) => {
    try {
      const { explainSasLog } = await import('../sas-interpreter');
      const job = await storage.getSasJob(req.params.id);
      
      if (!job) {
        return res.status(404).json({ error: "SAS 작업을 찾을 수 없습니다." });
      }
      
      // SAS 연동 정보 조회
      let integrationName = 'SAS 서버';
      if (job.sasIntegrationId) {
        const integration = await storage.getSasIntegration(job.sasIntegrationId);
        if (integration) {
          integrationName = integration.name;
        }
      }
      
      // 사전정의 모델에서 모델명 조회
      const predefinedModel = SAS_PREDEFINED_MODELS.find(m => m.program === job.endpoint);
      const modelName = predefinedModel?.name || job.jobType || '커스텀 분석';
      
      const explanation = await explainSasLog({
        jobId: job.id,
        jobName: job.name,
        modelName: modelName,
        parameters: job.parameters as Record<string, any>,
        status: job.status,
        result: job.result,
        executedAt: job.executedAt || undefined,
        createdAt: job.createdAt,
        duration: job.result && typeof job.result === 'object' && 'duration' in job.result 
          ? (job.result as { duration?: number }).duration 
          : undefined,
      });
      
      res.json({
        ...explanation,
        job: {
          id: job.id,
          name: job.name,
          status: job.status,
          integration: integrationName,
        },
      });
    } catch (error) {
      console.error('[SAS Log Explain] Error:', error);
      res.status(500).json({ 
        success: false, 
        error: error instanceof Error ? error.message : "Failed to explain SAS job log" 
      });
    }
  });

  // SAS 결과 LLM 해석 API
  app.post("/api/sas/interpret", async (req, res) => {
    try {
      const { interpretSasResult } = await import('../sas-interpreter');
      const { html, modelName, parameters, userQuery } = req.body;
      
      if (!html) {
        return res.status(400).json({ error: "html 필드가 필요합니다." });
      }
      
      const result = await interpretSasResult({
        html,
        modelName: modelName || 'SAS 분석',
        parameters,
        userQuery,
        executedAt: new Date(),
      });
      
      res.json(result);
    } catch (error) {
      console.error('[SAS Interpret] Error:', error);
      res.status(500).json({ 
        success: false, 
        error: error instanceof Error ? error.message : "Failed to interpret SAS result" 
      });
    }
  });

  app.use("/api/sas/documents", (_req, res, next) => { res.setHeader("Cache-Control", "private, no-store"); next(); });
  app.get("/api/sas/documents", async (req, res) => {
    try {
      const documents = await storage.getSasDocuments(await knowledgeRequestFilter(knowledgeViewer(req)));
      res.json(documents);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch SAS documents" });
    }
  });

  // 전체 내용 검색 API (문서 제목 + 내용 + RAG 청크 검색)
  app.get("/api/sas/documents/search", async (req, res) => {
    try {
      const query = (req.query.q as string) || "";
      if (!query.trim()) {
        return res.json({ results: [], query: "" });
      }

      const viewer = knowledgeViewer(req);
      const scope = await loadKnowledgeScope(viewer);
      const allDocuments = await storage.getSasDocuments(await knowledgeRequestFilter(viewer));
      const lowerQuery = query.toLowerCase();
      const keywords = lowerQuery.split(/\s+/).filter(k => k.length > 1);

      // 1. 문서 제목/내용 검색
      const titleContentMatches = allDocuments.filter(doc => {
        const titleMatch = doc.title.toLowerCase().includes(lowerQuery);
        const contentMatch = doc.content?.toLowerCase().includes(lowerQuery);
        const keywordMatch = keywords.some(kw => 
          doc.title.toLowerCase().includes(kw) || 
          doc.content?.toLowerCase().includes(kw)
        );
        return titleMatch || contentMatch || keywordMatch;
      });

      // 2. RAG 청크 검색 (인덱싱된 문서의 청크에서 검색)
      const chunkResults = await storage.searchEmbeddingsByKeyword(keywords, 'knowledge_base', undefined, 50, scope.ids);
      
      // 청크에서 찾은 문서 ID 추출
      const chunkDocumentIds = new Set<string>();
      const chunkSnippets: Record<string, string[]> = {};
      
      for (const chunk of chunkResults) {
        const metadata = chunk.metadata as Record<string, unknown>;
        const docId = metadata?.documentId as string;
        if (docId) {
          chunkDocumentIds.add(docId);
          if (!chunkSnippets[docId]) {
            chunkSnippets[docId] = [];
          }
          // 검색 키워드 주변 스니펫 추출
          const content = chunk.content;
          const idx = content.toLowerCase().indexOf(lowerQuery);
          if (idx !== -1) {
            const start = Math.max(0, idx - 50);
            const end = Math.min(content.length, idx + lowerQuery.length + 100);
            const snippet = (start > 0 ? "..." : "") + content.slice(start, end) + (end < content.length ? "..." : "");
            if (chunkSnippets[docId].length < 3) {
              chunkSnippets[docId].push(snippet);
            }
          } else if (chunkSnippets[docId].length < 2) {
            chunkSnippets[docId].push(content.slice(0, 150) + (content.length > 150 ? "..." : ""));
          }
        }
      }

      // 3. 결과 병합 (중복 제거)
      const resultMap = new Map<string, typeof allDocuments[0] & { matchedSnippets?: string[] }>();
      
      for (const doc of titleContentMatches) {
        resultMap.set(doc.id, { ...doc, matchedSnippets: chunkSnippets[doc.id] || [] });
      }
      
      for (const docId of chunkDocumentIds) {
        if (!resultMap.has(docId)) {
          const doc = allDocuments.find(d => d.id === docId);
          if (doc) {
            resultMap.set(docId, { ...doc, matchedSnippets: chunkSnippets[docId] || [] });
          }
        }
      }

      const current = new Set((await loadKnowledgeScope(viewer)).ids);
      const results = Array.from(resultMap.values()).filter((doc) => current.has(doc.id));

      res.json({
        results,
        query,
        totalCount: results.length,
        titleMatches: titleContentMatches.length,
        chunkMatches: chunkDocumentIds.size,
      });
    } catch (error) {
      console.error('[Document Search] Error:', error);
      res.status(500).json({ error: "문서 검색 중 오류가 발생했습니다." });
    }
  });

  const knowledgeUpload = multer({
    dest: fs.mkdtempSync(path.join(tmpdir(), "armis-knowledge-")),
    limits: { fileSize: 500 * 1024 * 1024, files: 10 },
  });
  app.post("/api/sas/documents/upload", requireAdmin, (req, res, next) => {
    knowledgeUpload.array('files', 10)(req, res, (err) => {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ 
            error: "파일 크기 초과", 
            details: "파일 크기는 500MB 이하여야 합니다." 
          });
        }
        if (err.code === 'LIMIT_FILE_COUNT') {
          return res.status(400).json({ 
            error: "파일 개수 초과", 
            details: "한 번에 최대 10개 파일까지 업로드 가능합니다." 
          });
        }
        return res.status(400).json({ 
          error: "파일 업로드 실패", 
          details: err.message 
        });
      } else if (err) {
        return res.status(500).json({ 
          error: "파일 업로드 오류", 
          details: err.message 
        });
      }
      next();
    });
  }, async (req, res) => {
    try {
      // 단일 파일 호환성 (기존 'file' 필드명)
      const files = (req.files as Express.Multer.File[]) || (req.file ? [req.file] : []);
      
      if (files.length === 0) {
        return res.status(400).json({ error: "파일이 업로드되지 않았습니다." });
      }
      
      if (files.length > 10) {
        return res.status(400).json({ error: "한 번에 최대 10개 파일까지 업로드 가능합니다." });
      }

      const { title, category = "매뉴얼", isIndexed = "true" } = req.body;
      const visibility = z.enum(["public", "admin"]).optional().parse(req.body.visibility);
      
      const uploadedDocuments: any[] = [];
      let totalOcrCorrections = 0;
      let hasOcrCorrected = false;
      
      // 1단계: 텍스트 추출 + DB 저장 (동기) — 클라이언트에 빠르게 응답
      // 2단계: 임베딩 + Graph RAG 인덱싱 (비동기 백그라운드)
      const pendingIndexJobs: Array<{
        document: any;
        documents: import('../file-processor').ProcessedDocument[];
      }> = [];

      for (const file of files) {
        const docTitle = files.length === 1 && title ? title : file.originalname.replace(/\.[^/.]+$/, '');
        
        console.log('📎 Processing knowledge document:', file.originalname);

        let extractedText = '';
        let processedFileType = 'TXT';
        let isImageFile = false;
        let ocrCorrected = false;
        let ocrCorrections = 0;
        let documents: import('../file-processor').ProcessedDocument[] = [];
        
        try {
          const fileBuffer = fs.readFileSync(file.path);
          const fileWithBuffer = {
            ...file,
            buffer: fileBuffer
          };
          
          const result = await fileProcessor.processFile(fileWithBuffer);
          documents = result.documents;
          ocrCorrected = result.ocrCorrected;
          ocrCorrections = result.ocrCorrections;
          
          extractedText = documents.map(doc => doc.content).join('\n\n');
          const rawFileType = documents[0]?.metadata.fileType || 'text';
          processedFileType = rawFileType.toUpperCase();
          isImageFile = rawFileType === 'image';
          
          console.log(`📄 File type detected: raw=${rawFileType}, processed=${processedFileType}, isImage=${isImageFile}`);
          
          if (isImageFile) {
            console.log(`🖼️ OCR processing image: ${file.originalname}`);
            if (ocrCorrected) {
              console.log(`✏️ OCR auto-correction applied: ${ocrCorrections} corrections made`);
              hasOcrCorrected = true;
              totalOcrCorrections += ocrCorrections;
            }
          }
          console.log(`✅ Extracted ${documents.length} chunks (${extractedText.length} chars) from ${file.originalname} (type: ${processedFileType})`);
        } catch (error: any) {
          console.error('[File Processing Error]', error);
          continue;
        }

        if (!extractedText || extractedText.trim().length === 0) {
          console.log(`⚠️ No text extracted from ${file.originalname}, skipping`);
          continue;
        }

        const fileSizeKB = (file.size / 1024).toFixed(2);
        
        const document = await storage.createSasDocument({
          title: docTitle,
          category,
          content: extractedText,
          fileType: processedFileType,
          size: `${fileSizeKB} KB`,
          isIndexed: isIndexed === "true",
          visibility,
        });
        
        console.log(`✅ Knowledge document saved to DB: ${document.title} (id: ${document.id})`);
        uploadedDocuments.push(document);

        if (document.isIndexed) {
          pendingIndexJobs.push({ document, documents });
        }
      }
      
      if (uploadedDocuments.length === 0) {
        return res.status(400).json({ error: "모든 파일에서 텍스트를 추출할 수 없습니다." });
      }

      const jobId = `upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      
      let message = `${uploadedDocuments.length}개 파일이 성공적으로 등록되었습니다.`;
      if (hasOcrCorrected) {
        message += ` OCR 자동 교정: ${totalOcrCorrections}개 수정.`;
      }
      if (pendingIndexJobs.length > 0) {
        message += ` ${pendingIndexJobs.length}개 파일 인덱싱이 백그라운드에서 진행 중입니다.`;
      }
      
      res.json({ 
        success: true, 
        documents: uploadedDocuments,
        document: uploadedDocuments[0],
        count: uploadedDocuments.length,
        ocrCorrected: hasOcrCorrected,
        ocrCorrections: totalOcrCorrections,
        message,
        jobId: pendingIndexJobs.length > 0 ? jobId : undefined,
      });

      if (pendingIndexJobs.length > 0) {
        emitUploadProgress(jobId, 'indexing_start', 5, `${pendingIndexJobs.length}개 파일 인덱싱 준비 중...`);

        (async () => {
          const totalJobs = pendingIndexJobs.length;
          for (let i = 0; i < totalJobs; i++) {
            const job = pendingIndexJobs[i];
            const jobBasePercent = 5 + (i / totalJobs) * 90;
            const jobSlice = 90 / totalJobs;
            try {
              console.log(`🔍 [Background] Indexing knowledge document: ${job.document.title} (${job.documents.length} chunks)`);

              emitUploadProgress(jobId, 'embedding', Math.round(jobBasePercent), `[${i + 1}/${totalJobs}] "${job.document.title}" 벡터 임베딩 생성 중...`);
              
              const kbDocuments = job.documents.map((doc, index) => ({
                id: `${job.document.id}-chunk-${index}`,
                content: doc.content,
                metadata: {
                  filename: job.document.title,
                  fileType: job.document.fileType,
                  chunkIndex: index,
                  totalChunks: job.documents.length,
                  documentId: job.document.id,
                  category: job.document.category,
                }
              }));
              
              await vectorStore.addKnowledgeBaseDocuments(kbDocuments, job.document.id);
              
              emitUploadProgress(jobId, 'graph_rag', Math.round(jobBasePercent + jobSlice * 0.6), `[${i + 1}/${totalJobs}] "${job.document.title}" 그래프 RAG 인덱싱 중...`);

              await addDocumentToGraph(
                job.document.id,
                job.document.content,
                {
                  filename: job.document.title,
                  category: job.document.category,
                }
              );

              emitUploadProgress(jobId, 'file_done', Math.round(jobBasePercent + jobSlice), `[${i + 1}/${totalJobs}] "${job.document.title}" 인덱싱 완료`);
              
              console.log(`✅ [Background] Knowledge document indexed (RAG + Graph RAG): ${job.document.title} - ${job.documents.length} chunks`);
            } catch (indexError: any) {
              console.error(`❌ [Background] Indexing failed for ${job.document.title}:`, indexError.message);
              emitUploadProgress(jobId, 'file_error', Math.round(jobBasePercent + jobSlice), `[${i + 1}/${totalJobs}] "${job.document.title}" 인덱싱 실패: ${indexError.message}`);
            }
          }
          emitUploadProgress(jobId, 'completed', 100, `${totalJobs}개 파일 인덱싱이 모두 완료되었습니다.`, true);
          console.log(`✅ [Background] All ${pendingIndexJobs.length} indexing jobs completed`);
        })();
      }
    } catch (error: any) {
      console.error('Knowledge document upload error:', error);
      res.status(500).json({ 
        error: "문서 추가 중 오류가 발생했습니다.",
        details: error.message 
      });
    } finally {
      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      await Promise.allSettled(files.map((file) => fs.promises.unlink(file.path)));
    }
  });

  app.get("/api/sas/documents/upload-progress/:jobId", requireAdmin, (req, res) => {
    const { jobId } = req.params;
    
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const existing = activeUploadJobs.get(jobId);
    if (existing) {
      res.write(`data: ${JSON.stringify(existing)}\n\n`);
      if (existing.completed) {
        res.end();
        return;
      }
    }

    const onProgress = (progress: UploadProgress) => {
      try {
        res.write(`data: ${JSON.stringify(progress)}\n\n`);
        if (progress.completed) {
          res.end();
        }
      } catch {}
    };

    uploadProgressEmitter.on(`progress:${jobId}`, onProgress);

    req.on('close', () => {
      uploadProgressEmitter.off(`progress:${jobId}`, onProgress);
    });
  });

  app.post("/api/sas/documents", requireAdmin, async (req, res) => {
    try {
      const data = insertSasDocumentSchema.omit({ organizationId: true }).extend({ visibility: z.enum(["public", "admin"]).optional() }).parse(req.body);
      const document = await storage.createSasDocument(data);
      
      // 인덱싱이 활성화된 경우 벡터 임베딩 생성
      if (document.isIndexed) {
        console.log(`🔍 Indexing knowledge document: ${document.title}`);
        
        const kbDocument = [{
          id: document.id,
          content: document.content,
          metadata: {
            filename: document.title,
            fileType: document.fileType,
            chunkIndex: 0,
            totalChunks: 1,
            documentId: document.id,
            category: document.category,
          }
        }];
        
        await vectorStore.addKnowledgeBaseDocuments(kbDocument, document.id);
        
        // Graph RAG에도 추가
        await addDocumentToGraph(
          document.id,
          document.content,
          {
            filename: document.title,
            category: document.category,
          }
        );
        
        console.log(`✅ Knowledge document indexed (RAG + Graph RAG): ${document.title}`);
      }
      
      res.json(document);
    } catch (error) {
      console.error("Error creating document:", error);
      res.status(400).json({ error: "Invalid document data" });
    }
  });

  app.delete("/api/sas/documents/:id", requireAdmin, async (req, res) => {
    try {
      const deleted = await storage.deleteSasDocument(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: "Document not found" });
        return;
      }
      
      // 벡터 임베딩도 함께 삭제
      await vectorStore.removeKnowledgeBaseDocument(req.params.id);
      
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to delete document" });
    }
  });

  app.put("/api/sas/documents/:id/index", requireAdmin, async (req, res) => {
    try {
      const { isIndexed } = req.body;
      const updated = await storage.updateSasDocumentIndexStatus(req.params.id, isIndexed, await knowledgeRequestFilter(knowledgeViewer(req)));
      if (!updated) {
        res.status(404).json({ error: "Document not found" });
        return;
      }
      
      // 인덱싱 상태에 따라 벡터 임베딩 생성/삭제
      if (isIndexed) {
        console.log(`🔍 Indexing knowledge document: ${updated.title}`);
        
        const kbDocument = [{
          id: updated.id,
          content: updated.content,
          metadata: {
            filename: updated.title,
            fileType: updated.fileType,
            chunkIndex: 0,
            totalChunks: 1,
            documentId: updated.id,
            category: updated.category,
          }
        }];
        
        await vectorStore.addKnowledgeBaseDocuments(kbDocument, updated.id);
      } else {
        console.log(`🗑️ Removing index for document: ${updated.title}`);
        await vectorStore.removeKnowledgeBaseDocument(updated.id);
      }
      
      res.json(updated);
    } catch (error) {
      console.error("Error updating document index status:", error);
      res.status(400).json({ error: "Failed to update document index status" });
    }
  });

  // Knowledge Base API routes
}
