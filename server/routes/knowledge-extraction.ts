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

export async function registerKnowledgeExtractionRoutes(app: Express): Promise<void> {
  app.get("/api/knowledge-extraction/schemas", (req, res) => {
    try {
      const schemas = Object.entries(PREDEFINED_SCHEMAS).map(([key, schema]) => ({
        id: key,
        name: schema.name,
        description: schema.description,
        fieldCount: schema.fields.length
      }));
      res.json({ success: true, schemas });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // 사전 정의된 스키마 상세 조회
  app.get("/api/knowledge-extraction/schemas/:id", (req, res) => {
    try {
      const schema = PREDEFINED_SCHEMAS[req.params.id];
      if (!schema) {
        return res.status(404).json({ success: false, error: "스키마를 찾을 수 없습니다" });
      }
      res.json({ success: true, schema });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // 자연어로부터 스키마 생성 (인증 필요)
  app.post("/api/knowledge-extraction/generate-schema", requireAdmin, async (req, res) => {
    try {
      const { requirement, documentSample } = req.body;
      
      if (!requirement || typeof requirement !== 'string') {
        return res.status(400).json({ 
          success: false, 
          error: "요구사항(requirement)이 필요합니다" 
        });
      }

      // 크기 제한 검사
      if (requirement.length > MAX_REQUIREMENT_LENGTH) {
        return res.status(400).json({ 
          success: false, 
          error: `요구사항이 너무 깁니다. 최대 ${MAX_REQUIREMENT_LENGTH}자까지 허용됩니다.` 
        });
      }
      
      const sampleContent = documentSample ? documentSample.substring(0, MAX_DOCUMENT_LENGTH) : undefined;

      const result = await generateSchemaFromNaturalLanguage(requirement, sampleContent);
      
      if (!result.success) {
        return res.status(400).json({ 
          success: false, 
          error: result.error || "스키마 생성 실패" 
        });
      }

      res.json({ 
        success: true, 
        schema: result.schema 
      });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // 문서 타입 자동 감지 (인증 필요)
  app.post("/api/knowledge-extraction/detect-type", requireAdmin, async (req, res) => {
    try {
      const { content } = req.body;
      
      if (!content || typeof content !== 'string') {
        return res.status(400).json({ 
          success: false, 
          error: "문서 내용(content)이 필요합니다" 
        });
      }

      // 크기 제한
      const truncatedContent = content.substring(0, MAX_DOCUMENT_LENGTH);
      const result = await detectDocumentTypeAndSchema(truncatedContent);
      res.json({ success: true, ...result });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // 문서에서 구조화된 데이터 추출 (인증 필요)
  app.post("/api/knowledge-extraction/extract", requireAdmin, async (req, res) => {
    try {
      const { content, schemaId, customSchema } = req.body;
      
      if (!content || typeof content !== 'string') {
        return res.status(400).json({ 
          success: false, 
          error: "문서 내용(content)이 필요합니다" 
        });
      }

      // 크기 제한
      if (content.length > MAX_DOCUMENT_LENGTH) {
        return res.status(400).json({ 
          success: false, 
          error: `문서가 너무 깁니다. 최대 ${MAX_DOCUMENT_LENGTH}자까지 허용됩니다.` 
        });
      }

      // 스키마 결정
      let schema: DynamicSchema;
      if (customSchema) {
        // customSchema 검증
        const validation = validateCustomSchema(customSchema);
        if (!validation.valid || !validation.schema) {
          return res.status(400).json({ 
            success: false, 
            error: `스키마 검증 실패: ${validation.error}` 
          });
        }
        schema = validation.schema;
      } else if (schemaId && PREDEFINED_SCHEMAS[schemaId]) {
        schema = PREDEFINED_SCHEMAS[schemaId];
      } else {
        // 자동 감지
        const detection = await detectDocumentTypeAndSchema(content.substring(0, 2000));
        if (!detection.recommendedSchema) {
          return res.status(400).json({ 
            success: false, 
            error: "문서 유형을 감지할 수 없습니다. schemaId 또는 customSchema를 제공해주세요." 
          });
        }
        schema = detection.recommendedSchema;
      }

      const result = await extractStructuredData(content, schema);
      res.json({ schemaUsed: schema.name, ...result });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // 스키마 생성 + 데이터 추출 원스텝 API (인증 필요)
  app.post("/api/knowledge-extraction/extract-with-requirement", requireAdmin, async (req, res) => {
    try {
      const { content, requirement } = req.body;
      
      if (!content || typeof content !== 'string') {
        return res.status(400).json({ 
          success: false, 
          error: "문서 내용(content)이 필요합니다" 
        });
      }
      
      if (!requirement || typeof requirement !== 'string') {
        return res.status(400).json({ 
          success: false, 
          error: "추출 요구사항(requirement)이 필요합니다" 
        });
      }

      // 크기 제한 검사
      if (content.length > MAX_DOCUMENT_LENGTH) {
        return res.status(400).json({ 
          success: false, 
          error: `문서가 너무 깁니다. 최대 ${MAX_DOCUMENT_LENGTH}자까지 허용됩니다.` 
        });
      }
      
      if (requirement.length > MAX_REQUIREMENT_LENGTH) {
        return res.status(400).json({ 
          success: false, 
          error: `요구사항이 너무 깁니다. 최대 ${MAX_REQUIREMENT_LENGTH}자까지 허용됩니다.` 
        });
      }

      // 1. 스키마 생성
      const schemaResult = await generateSchemaFromNaturalLanguage(requirement, content);
      if (!schemaResult.success || !schemaResult.schema) {
        return res.status(400).json({ 
          success: false, 
          error: schemaResult.error || "스키마 생성 실패" 
        });
      }

      // 2. 데이터 추출
      const extractResult = await extractStructuredData(
        content, 
        schemaResult.schema, 
        schemaResult.zodSchema
      );

      res.json({ 
        success: extractResult.success,
        schema: schemaResult.schema,
        extraction: extractResult
      });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post("/api/knowledge-extraction/extract-multipass", requireAdmin, async (req, res) => {
    try {
      const { content, schemaId, previousResult } = req.body;

      if (!content || typeof content !== 'string') {
        return res.status(400).json({
          success: false,
          error: "문서 내용(content)이 필요합니다"
        });
      }

      if (content.length > MAX_DOCUMENT_LENGTH * 2) {
        return res.status(400).json({
          success: false,
          error: `문서가 너무 깁니다. 최대 ${MAX_DOCUMENT_LENGTH * 2}자까지 허용됩니다.`
        });
      }

      const schema = schemaId ? PREDEFINED_SCHEMAS[schemaId] : undefined;
      const result = await extractMultiPass(content, schema, previousResult);
      res.json(result);
    } catch (error: any) {
      console.error('[Multi-pass Extraction] Error:', error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // ============================================
  // 문서 템플릿 관리 API (관리자 전용)
  // ============================================
  
}
