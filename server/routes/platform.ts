import type { Express } from "express";
import { storage } from "../storage";
import { insertMessageSchema, insertConversationSchema, insertSasIntegrationSchema, insertSasJobSchema, insertSasDocumentSchema, insertModelSchema, insertAnalysisDatasetSchema, insertEtlIntegrationSchema, insertPlatformModuleSchema, insertModuleApiLogSchema, insertModuleMetricSchema } from "@shared/schema";
import { analyzeQueryIntent, selectModelForIntent, extractDataEntities, generateStatisticalQuery } from "../analysis";
import * as fs from "fs";
import * as path from "path";
import { z } from "zod";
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

export async function registerPlatformRoutes(app: Express): Promise<void> {
  app.get("/api/realtime/system", async (req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    
    const sendStatus = () => {
      const status = {
        timestamp: new Date().toISOString(),
        memory: {
          used: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
          total: Math.round(process.memoryUsage().heapTotal / 1024 / 1024),
        },
        uptime: Math.round(process.uptime()),
        cpuUsage: Math.random() * 30 + 10, // 시뮬레이션
      };
      res.write(`data: ${JSON.stringify(status)}\n\n`);
    };

    sendStatus();
    const interval = setInterval(sendStatus, 3000);

    req.on("close", () => {
      clearInterval(interval);
    });
  });

  // ============================================
  // 플랫폼 모듈 관리 API
  // ============================================
  
  // 모든 모듈 조회
  app.get("/api/modules", async (req, res) => {
    try {
      const modules = await storage.getPlatformModules();
      res.json(modules);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 모듈 상세 조회
  app.get("/api/modules/:id", async (req, res) => {
    try {
      const module = await storage.getPlatformModule(req.params.id);
      if (!module) {
        return res.status(404).json({ error: "모듈을 찾을 수 없습니다" });
      }
      
      // 메트릭 요약 함께 반환
      const metrics = await storage.getModuleMetricsSummary(module.id);
      res.json({ ...module, metrics });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 모듈 생성 (초기 설정용)
  app.post("/api/modules", async (req, res) => {
    try {
      const parsed = insertPlatformModuleSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.message });
      }
      const module = await storage.createPlatformModule(parsed.data);
      res.status(201).json(module);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 모듈 업데이트 (활성화/비활성화 포함)
  app.patch("/api/modules/:id", async (req, res) => {
    try {
      const module = await storage.updatePlatformModule(req.params.id, req.body);
      if (!module) {
        return res.status(404).json({ error: "모듈을 찾을 수 없습니다" });
      }
      res.json(module);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 모듈 활성화/비활성화 토글
  app.post("/api/modules/:id/toggle", async (req, res) => {
    try {
      const module = await storage.getPlatformModule(req.params.id);
      if (!module) {
        return res.status(404).json({ error: "모듈을 찾을 수 없습니다" });
      }
      
      const updated = await storage.updatePlatformModule(req.params.id, {
        isEnabled: !module.isEnabled,
        status: module.isEnabled ? "inactive" : "active"
      });
      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 모듈 삭제
  app.delete("/api/modules/:id", async (req, res) => {
    try {
      const deleted = await storage.deletePlatformModule(req.params.id);
      if (!deleted) {
        return res.status(404).json({ error: "모듈을 찾을 수 없습니다" });
      }
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 모듈 API 로그 조회
  app.get("/api/modules/:id/logs", async (req, res) => {
    try {
      const limit = parseInt(req.query.limit as string) || 100;
      const logs = await storage.getModuleApiLogs(req.params.id, limit);
      res.json(logs);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 모듈 API 로그 기록
  app.post("/api/modules/:id/logs", async (req, res) => {
    try {
      const parsed = insertModuleApiLogSchema.safeParse({
        moduleId: req.params.id,
        ...req.body
      });
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.message });
      }
      const log = await storage.createModuleApiLog(parsed.data);
      res.status(201).json(log);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 모듈 메트릭 조회
  app.get("/api/modules/:id/metrics", async (req, res) => {
    try {
      const metricType = req.query.type as string | undefined;
      const limit = parseInt(req.query.limit as string) || 100;
      const metrics = await storage.getModuleMetrics(req.params.id, metricType, limit);
      res.json(metrics);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 모듈 메트릭 요약
  app.get("/api/modules/:id/metrics/summary", async (req, res) => {
    try {
      const summary = await storage.getModuleMetricsSummary(req.params.id);
      res.json(summary);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 모듈 메트릭 기록
  app.post("/api/modules/:id/metrics", async (req, res) => {
    try {
      const parsed = insertModuleMetricSchema.safeParse({
        moduleId: req.params.id,
        ...req.body
      });
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.message });
      }
      const metric = await storage.createModuleMetric(parsed.data);
      res.status(201).json(metric);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 기본 모듈 초기화 (시스템 시작 시 호출)
  app.post("/api/modules/init", async (req, res) => {
    try {
      const defaultModules = [
        { name: "dashboard", displayName: "대시보드", description: "드래그 앤 드롭 대시보드 빌더", version: "1.0.0" },
        { name: "workflow", displayName: "워크플로우", description: "자동화된 분석 워크플로우 관리", version: "1.0.0" },
        { name: "prediction", displayName: "예측 분석", description: "ARIMA/AutoML 기반 예측 모델링", version: "1.0.0" },
      ];
      
      const results = [];
      for (const mod of defaultModules) {
        const existing = await storage.getPlatformModuleByName(mod.name);
        if (!existing) {
          const created = await storage.createPlatformModule(mod);
          results.push({ ...created, action: "created" });
        } else {
          results.push({ ...existing, action: "exists" });
        }
      }
      
      res.json({ modules: results, message: "모듈 초기화 완료" });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // ==================== 쿼리 성능 로그 API ====================
  const queryLogs: Array<{
    id: string;
    query: string;
    executionTime: number;
    status: "success" | "error" | "slow";
    timestamp: string;
    rowsAffected?: number;
    datasetName?: string;
  }> = [];

  app.get("/api/query-logs", async (req, res) => {
    try {
      const timeRange = req.query.timeRange as string || "1h";
      const now = Date.now();
      let cutoff = now - 3600000; // 1h
      if (timeRange === "24h") cutoff = now - 86400000;
      if (timeRange === "7d") cutoff = now - 604800000;

      const filtered = queryLogs.filter(log => new Date(log.timestamp).getTime() > cutoff);
      res.json(filtered.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()));
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/query-stats", async (req, res) => {
    try {
      const logs = queryLogs;
      const total = logs.length;
      const avgTime = total > 0 ? logs.reduce((sum, l) => sum + l.executionTime, 0) / total : 0;
      const slow = logs.filter(l => l.status === "slow").length;
      const errors = logs.filter(l => l.status === "error").length;

      res.json({
        totalQueries: total,
        avgExecutionTime: avgTime,
        slowQueries: slow,
        errorRate: total > 0 ? (errors / total) * 100 : 0,
        queriesPerMinute: 0,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete("/api/query-logs", async (req, res) => {
    try {
      queryLogs.length = 0;
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // ==================== 작업 큐 API ====================
  const jobQueue: Array<{
    id: string;
    name: string;
    type: "analysis" | "etl" | "sync" | "export" | "import";
    status: "pending" | "running" | "completed" | "failed" | "cancelled";
    progress: number;
    createdAt: string;
    startedAt?: string;
    completedAt?: string;
    userId?: string;
    error?: string;
  }> = [];

  app.get("/api/job-queue", async (req, res) => {
    try {
      res.json(jobQueue.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/job-queue/stats", async (req, res) => {
    try {
      res.json({
        totalJobs: jobQueue.length,
        pendingJobs: jobQueue.filter(j => j.status === "pending").length,
        runningJobs: jobQueue.filter(j => j.status === "running").length,
        completedJobs: jobQueue.filter(j => j.status === "completed").length,
        failedJobs: jobQueue.filter(j => j.status === "failed").length,
        activeSessions: 1,
        maxConcurrentJobs: 5,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/job-queue/:id/cancel", async (req, res) => {
    try {
      const job = jobQueue.find(j => j.id === req.params.id);
      if (!job) return res.status(404).json({ error: "작업을 찾을 수 없습니다" });
      if (job.status !== "pending" && job.status !== "running") {
        return res.status(400).json({ error: "취소할 수 없는 상태입니다" });
      }
      job.status = "cancelled";
      res.json(job);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/job-queue/:id/retry", async (req, res) => {
    try {
      const job = jobQueue.find(j => j.id === req.params.id);
      if (!job) return res.status(404).json({ error: "작업을 찾을 수 없습니다" });
      if (job.status !== "failed" && job.status !== "cancelled") {
        return res.status(400).json({ error: "재시도할 수 없는 상태입니다" });
      }
      job.status = "pending";
      job.progress = 0;
      job.error = undefined;
      res.json(job);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // ========== Korean NLP API 엔드포인트 ==========
  const {
    checkKoreanNLPStatus,
    analyzeKoreanText,
    extractKoreanEntities,
    extractKoreanKeywords,
    getKoreanPosStats,
    analyzeKoreanSentences,
    getKoreanDependencyTree,
    batchAnalyzeKoreanTexts,
  } = await import("../python-stats-api-client");

  app.get("/api/nlp/status", async (_req, res) => {
    try {
      const status = await checkKoreanNLPStatus();
      res.json(status);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/nlp/analyze", async (req, res) => {
    try {
      const { text, include_detailed = false } = req.body;
      if (!text || typeof text !== "string") {
        return res.status(400).json({ success: false, error: "텍스트가 필요합니다" });
      }
      const result = await analyzeKoreanText(text, include_detailed);
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post("/api/nlp/entities", async (req, res) => {
    try {
      const { text } = req.body;
      if (!text || typeof text !== "string") {
        return res.status(400).json({ success: false, error: "텍스트가 필요합니다" });
      }
      const result = await extractKoreanEntities(text);
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post("/api/nlp/keywords", async (req, res) => {
    try {
      const { text, top_n = 10 } = req.body;
      if (!text || typeof text !== "string") {
        return res.status(400).json({ success: false, error: "텍스트가 필요합니다" });
      }
      const result = await extractKoreanKeywords(text, top_n);
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post("/api/nlp/pos-stats", async (req, res) => {
    try {
      const { text } = req.body;
      if (!text || typeof text !== "string") {
        return res.status(400).json({ success: false, error: "텍스트가 필요합니다" });
      }
      const result = await getKoreanPosStats(text);
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post("/api/nlp/sentences", async (req, res) => {
    try {
      const { text } = req.body;
      if (!text || typeof text !== "string") {
        return res.status(400).json({ success: false, error: "텍스트가 필요합니다" });
      }
      const result = await analyzeKoreanSentences(text);
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post("/api/nlp/dependency", async (req, res) => {
    try {
      const { text } = req.body;
      if (!text || typeof text !== "string") {
        return res.status(400).json({ success: false, error: "텍스트가 필요합니다" });
      }
      const result = await getKoreanDependencyTree(text);
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post("/api/nlp/batch", async (req, res) => {
    try {
      const { texts, batch_size = 100 } = req.body;
      if (!texts || !Array.isArray(texts)) {
        return res.status(400).json({ success: false, error: "텍스트 배열이 필요합니다" });
      }
      const result = await batchAnalyzeKoreanTexts(texts, batch_size);
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // ========================================
  // 쿼리 템플릿 API 엔드포인트
  // ========================================
  
  app.get("/api/query-templates", async (req, res) => {
    try {
      const { category, search } = req.query;
      
      let templates;
      if (search && typeof search === 'string') {
        templates = await storage.searchQueryTemplates(search);
      } else if (category && typeof category === 'string') {
        templates = await storage.getQueryTemplates(category);
      } else {
        templates = await storage.getQueryTemplates();
      }
      
      res.json({ success: true, templates, count: templates.length });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });
  
  app.get("/api/query-templates/:id", async (req, res) => {
    try {
      const template = await storage.getQueryTemplate(req.params.id);
      if (!template) {
        return res.status(404).json({ success: false, error: "템플릿을 찾을 수 없습니다" });
      }
      res.json({ success: true, template });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });
  
  app.post("/api/query-templates", async (req, res) => {
    try {
      const { name, description, category, queryText, parameters, datasetType, tags } = req.body;
      
      if (!name || !category || !queryText) {
        return res.status(400).json({ 
          success: false, 
          error: "이름, 카테고리, 쿼리 텍스트는 필수입니다" 
        });
      }
      
      const template = await storage.createQueryTemplate({
        name,
        description,
        category,
        queryText,
        parameters,
        datasetType,
        tags,
      });
      
      res.json({ success: true, template });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });
  
  app.patch("/api/query-templates/:id", async (req, res) => {
    try {
      const template = await storage.updateQueryTemplate(req.params.id, req.body);
      if (!template) {
        return res.status(404).json({ success: false, error: "템플릿을 찾을 수 없습니다" });
      }
      res.json({ success: true, template });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });
  
  app.delete("/api/query-templates/:id", async (req, res) => {
    try {
      const deleted = await storage.deleteQueryTemplate(req.params.id);
      if (!deleted) {
        return res.status(404).json({ success: false, error: "템플릿을 찾을 수 없습니다" });
      }
      res.json({ success: true, message: "템플릿이 삭제되었습니다" });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });
  
  app.post("/api/query-templates/:id/use", async (req, res) => {
    try {
      const template = await storage.incrementQueryTemplateUsage(req.params.id);
      if (!template) {
        return res.status(404).json({ success: false, error: "템플릿을 찾을 수 없습니다" });
      }
      res.json({ success: true, template });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });
  
  app.post("/api/query-templates/:id/favorite", async (req, res) => {
    try {
      const template = await storage.toggleQueryTemplateFavorite(req.params.id);
      if (!template) {
        return res.status(404).json({ success: false, error: "템플릿을 찾을 수 없습니다" });
      }
      res.json({ success: true, template });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // ========== Knowledge Extraction API ==========
  
  // 사전 정의된 스키마 목록 조회
}
