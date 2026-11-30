import { and, eq } from "drizzle-orm";
import { knowledgeRequestFilter, knowledgeTransportAllowed, knowledgeViewer } from "../knowledge-access";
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

export async function registerKnowledgeRoutes(app: Express): Promise<void> {
  app.use("/api/knowledge", (_req, res, next) => { res.setHeader("Cache-Control", "private, no-store"); next(); });
  app.get("/api/knowledge/documents", async (req, res) => {
    try {
      const { db } = await import('../db');
      const { sasDocuments } = await import('@shared/schema');
      const { desc } = await import('drizzle-orm');
      const documents = await db.select().from(sasDocuments).where(await knowledgeRequestFilter(knowledgeViewer(req))).orderBy(desc(sasDocuments.createdAt));
      res.json(documents);
    } catch (error) {
      console.error("Error fetching knowledge documents:", error);
      res.status(500).json({ error: "Failed to fetch knowledge documents" });
    }
  });

  app.delete("/api/knowledge/documents/:id", requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      if (!id) {
        res.status(400).json({ error: "Invalid document ID" });
        return;
      }
      
      const { db } = await import('../db');
      const { sasDocuments } = await import('@shared/schema');
      
      // Remove from vector store first
      await vectorStore.removeKnowledgeBaseDocument(id);
      
      // Delete from database
      const deleted = await db.delete(sasDocuments).where(eq(sasDocuments.id, id)).returning();
      
      if (deleted.length === 0) {
        res.status(404).json({ error: "Document not found" });
        return;
      }
      
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting knowledge document:", error);
      res.status(500).json({ error: "Failed to delete knowledge document" });
    }
  });

  app.post("/api/knowledge/reindex", requireAdmin, async (req, res) => {
    try {
      const { indexKnowledgeDocuments } = await import('../seed');
      await indexKnowledgeDocuments();
      res.json({ success: true, message: "Knowledge documents reindexed" });
    } catch (error) {
      console.error("Error reindexing knowledge documents:", error);
      res.status(500).json({ error: "Failed to reindex knowledge documents" });
    }
  });

  // 지식베이스 필터 옵션 API (등록된 파일 형식/분류 목록)
  app.get("/api/knowledge/filters", async (req, res) => {
    try {
      const { db } = await import('../db');
      const { sasDocuments } = await import('@shared/schema');
      
      const documents = await db.select({
        fileType: sasDocuments.fileType,
        category: sasDocuments.category,
      }).from(sasDocuments).where(await knowledgeRequestFilter(knowledgeViewer(req)));
      
      const fileTypes = [...new Set(documents.map(d => d.fileType.toLowerCase()))];
      const categories = [...new Set(documents.map(d => d.category))];
      
      res.json({ fileTypes, categories });
    } catch (error) {
      console.error("Error fetching knowledge filters:", error);
      res.status(500).json({ error: "Failed to fetch filters" });
    }
  });

  // 지식베이스 인지검색 API (Cognitive Search)
  app.get("/api/knowledge/search", async (req, res) => {
    try {
      const query = (req.query.q as string) || '';
      const limit = parseInt(req.query.limit as string) || 20;
      const fileTypesParam = (req.query.fileTypes as string) || '';
      const categoriesParam = (req.query.categories as string) || '';
      
      // 필터 파싱
      const filterFileTypes = fileTypesParam ? fileTypesParam.split(',').map(t => t.trim().toLowerCase()) : [];
      const filterCategories = categoriesParam ? categoriesParam.split(',').map(c => c.trim()) : [];
      
      const { db } = await import('../db');
      const { sasDocuments } = await import('@shared/schema');
      const { eq, or, ilike, desc, and, inArray, sql } = await import('drizzle-orm');
      
      if (!query.trim()) {
        // 쿼리 없으면 빈 결과 반환
        res.json({
          query: '',
          expandedQueries: [],
          results: [],
          totalCount: 0,
        });
        return;
      }
      
      // 인지검색 적용
      const { cognitiveSearch } = await import('../cognitive-search');
      const searchResult = cognitiveSearch(query);
      
      // 1. 벡터 검색 시도
      let vectorResults = await vectorStore.searchKnowledgeBase(
        searchResult.corrected, 
        limit * 2,
        knowledgeViewer(req)
      );
      
      // 2. 벡터 검색 결과가 없으면 SQL 키워드 검색으로 fallback
      let usedFallback = false;
      if (vectorResults.length === 0) {
        console.log(`[Knowledge Search] Vector search returned 0 results, falling back to SQL keyword search`);
        usedFallback = true;
        
        // SQL ILIKE 검색 (제목 + 내용) + 필터
        const searchPattern = `%${searchResult.corrected}%`;
        const conditions = [
          await knowledgeRequestFilter(knowledgeViewer(req)),
          or(
            ilike(sasDocuments.title, searchPattern),
            ilike(sasDocuments.content, searchPattern)
          )
        ];
        
        // 파일 형식 필터 추가
        if (filterFileTypes.length > 0) {
          conditions.push(sql`LOWER(${sasDocuments.fileType}) IN (${sql.join(filterFileTypes.map(t => sql`${t}`), sql`, `)})`);
        }
        
        // 분류 필터 추가
        if (filterCategories.length > 0) {
          conditions.push(inArray(sasDocuments.category, filterCategories));
        }
        
        const sqlResults = await db.select().from(sasDocuments)
          .where(and(...conditions))
          .orderBy(desc(sasDocuments.createdAt))
          .limit(limit);
        
        // SQL 결과를 vectorResults 형식으로 변환
        vectorResults = sqlResults.map(doc => ({
          id: doc.id,
          content: doc.content || '',
           embedding: [],
          similarity: 0.8, // fallback 결과는 고정 유사도
          metadata: {
            filename: doc.title,
            fileType: doc.fileType,
            chunkIndex: 0,
            totalChunks: 1,
            documentId: doc.id,
            category: doc.category,
          }
        }));
        
        console.log(`[Knowledge Search] SQL fallback found ${vectorResults.length} results`);
      }
      
      // 문서 메타데이터와 병합
      const resultsWithMeta = await Promise.all(
        vectorResults.map(async (result) => {
          const docId = result.metadata?.documentId;
          if (docId) {
            const [doc] = await db.select().from(sasDocuments)
              .where(and(eq(sasDocuments.id, docId), await knowledgeRequestFilter(knowledgeViewer(req))))
              .limit(1);
            
            if (doc) {
              // 검색어 주변 snippet 생성
              let snippet = result.content?.substring(0, 200) || '';
              const queryLower = searchResult.corrected.toLowerCase();
              const contentLower = (result.content || '').toLowerCase();
              const matchIndex = contentLower.indexOf(queryLower);
              if (matchIndex >= 0) {
                const start = Math.max(0, matchIndex - 50);
                const end = Math.min(result.content?.length || 0, matchIndex + queryLower.length + 150);
                snippet = (start > 0 ? '...' : '') + result.content?.substring(start, end) + (end < (result.content?.length || 0) ? '...' : '');
              }
              
              return {
                id: doc.id,
                title: doc.title,
                content: result.content,
                snippet,
                fileType: doc.fileType,
                category: doc.category,
                similarity: result.similarity || 0,
                createdAt: doc.createdAt,
                chunkIndex: result.metadata?.chunkIndex,
                totalChunks: result.metadata?.totalChunks,
              };
            }
          }
          
          return null;
        })
      );
      
      // 중복 제거 (동일 문서의 여러 청크)
      const seenDocIds = new Set<string>();
      let uniqueResults = resultsWithMeta.filter((r): r is NonNullable<typeof r> => {
        if (!r) return false;
        if (seenDocIds.has(r.id)) return false;
        seenDocIds.add(r.id);
        return true;
      });
      
      // 필터 적용 (벡터 검색 결과에도 필터 적용)
      if (filterFileTypes.length > 0) {
        uniqueResults = uniqueResults.filter(r => 
          filterFileTypes.includes(r.fileType.toLowerCase())
        );
      }
      if (filterCategories.length > 0) {
        uniqueResults = uniqueResults.filter(r => 
          filterCategories.includes(r.category)
        );
      }
      
      // limit 적용
      uniqueResults = uniqueResults.slice(0, limit);
      
      res.json({
        query: searchResult.original,
        correctedQuery: searchResult.corrected,
        expandedQueries: searchResult.expanded.slice(0, 5),
        suggestedColumns: searchResult.suggestedColumns,
        results: uniqueResults,
        totalCount: uniqueResults.length,
        usedFallback,
      });
    } catch (error) {
      console.error("Error searching knowledge base:", error);
      res.status(500).json({ error: "Failed to search knowledge base" });
    }
  });

  /**
   * 지식베이스 기반 템플릿 보고서 생성 (문서 2 기반: Knowledge Extraction & Report Writing)
   * POST /api/knowledge/generate-report
   * body: { topic, template?, topK?, language? }
   */
  app.post("/api/knowledge/generate-report", async (req, res) => {
    try {
      const { topic, template, topK = 8, language = 'ko' } = req.body;
      if (!topic || typeof topic !== 'string') {
        return res.status(400).json({ error: "topic 필드가 필요합니다." });
      }

      // 1. 지식베이스 검색
      const chunks = await vectorStore.searchKnowledgeBase(topic.trim(), Math.min(topK, 20));
      if (chunks.length === 0) {
        return res.json({
          success: false,
          message: "관련 문서를 찾을 수 없습니다. 지식베이스에 문서를 먼저 등록해 주세요.",
          report: null,
        });
      }

      // 2. 컨텍스트 조합 (breadcrumb 포함)
      const context = chunks.map((chunk, idx) => {
        const breadcrumb = chunk.metadata?.breadcrumbPath ? ` [${chunk.metadata.breadcrumbPath}]` : '';
        return `[출처 ${idx + 1}] ${chunk.metadata.filename}${breadcrumb}\n${chunk.content}`;
      }).join('\n\n---\n\n');

      // 3. 소스 파일 목록
      const sources = [...new Set(chunks.map(c => c.metadata.filename))];

      // 4. 보고서 생성 프롬프트
      const templateInstruction = template
        ? `다음 보고서 템플릿 구조를 따라 작성하세요:\n\n${template}\n\n위 템플릿에 없는 내용은 추가하지 마세요.`
        : `다음 구조로 보고서를 작성하세요:\n# 요약\n# 주요 내용\n# 세부 분석\n# 결론 및 시사점`;

      const messages = [
        {
          role: 'system' as const,
          content: `당신은 전문 보고서 작성 AI입니다. 제공된 문서 컨텍스트를 기반으로 구조화된 보고서를 Markdown 형식으로 작성합니다. 컨텍스트에 없는 내용을 추가하거나 추측하지 마세요. 각 주요 주장에는 [출처 N] 형식으로 인용을 표시하세요.`,
        },
        {
          role: 'user' as const,
          content: `주제: "${topic}"\n\n${templateInstruction}\n\n## 참고 문서 컨텍스트\n\n${context}`,
        },
      ];

      const { getReasoningModel } = await import('../model-selector');
      const reportModel = await getReasoningModel();
      const reportText = await generateChat({
        model: reportModel,
        messages,
        temperature: 0.3,
        max_tokens: 2000,
      });

      res.json({
        success: true,
        report: reportText,
        sources,
        chunksUsed: chunks.length,
        topic,
      });
    } catch (error: any) {
      console.error('[Knowledge Report] Error:', error);
      res.status(500).json({ error: error.message || "보고서 생성에 실패했습니다." });
    }
  });

  app.patch("/api/knowledge/documents/:id/visibility", requireAdmin, async (req, res) => {
    const input = z.discriminatedUnion("visibility", [
      z.object({ visibility: z.literal("public") }),
      z.object({ visibility: z.literal("admin") }),
      z.object({ visibility: z.literal("organization"), organizationId: z.string().uuid() }),
    ]).safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: "문서 공개 범위가 올바르지 않습니다." });
    if (input.data.visibility === "organization" && !knowledgeTransportAllowed(req)) {
      return res.status(426).json({ error: "조직 공개 범위 설정에는 HTTPS 연결이 필요합니다." });
    }
    try {
      const { db } = await import("../db");
      const { sasDocuments, knowledgeOrganizations } = await import("@shared/schema");
      const organizationId = input.data.visibility === "organization" ? input.data.organizationId : null;
      if (organizationId) {
        const [organization] = await db.select({ id: knowledgeOrganizations.id }).from(knowledgeOrganizations)
          .where(eq(knowledgeOrganizations.id, organizationId));
        if (!organization) return res.status(404).json({ error: "조직을 찾을 수 없습니다." });
      }
      const [document] = await db.update(sasDocuments).set({ visibility: input.data.visibility, organizationId })
        .where(and(eq(sasDocuments.id, req.params.id), await knowledgeRequestFilter(knowledgeViewer(req)))).returning({ id: sasDocuments.id, visibility: sasDocuments.visibility, organizationId: sasDocuments.organizationId });
      if (!document) return res.status(404).json({ error: "Document not found" });
      res.json(document);
    } catch {
      res.status(500).json({ error: "문서 공개 범위를 변경하지 못했습니다." });
    }
  });

  // 지식베이스 문서 미리보기 API
  app.get("/api/knowledge/documents/:id/preview", async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    try {
      const { db } = await import('../db');
      const { sasDocuments } = await import('@shared/schema');
      
      const [doc] = await db.select().from(sasDocuments)
        .where(and(eq(sasDocuments.id, req.params.id), await knowledgeRequestFilter(knowledgeViewer(req))))
        .limit(1);
      
      if (!doc) {
        res.status(404).json({ error: "Document not found" });
        return;
      }
      
      res.json({
        id: doc.id,
        title: doc.title,
        content: doc.content,
        fileType: doc.fileType,
        category: doc.category,
        createdAt: doc.createdAt,
        isIndexed: doc.isIndexed,
      });
    } catch (error) {
      console.error("Error fetching document preview:", error);
      res.status(500).json({ error: "Failed to fetch document preview" });
    }
  });

  // 지식베이스 문서 다운로드 API
  app.get("/api/knowledge/documents/:id/download", async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    try {
      const { db } = await import('../db');
      const { sasDocuments } = await import('@shared/schema');
      
      const [doc] = await db.select().from(sasDocuments)
        .where(and(eq(sasDocuments.id, req.params.id), await knowledgeRequestFilter(knowledgeViewer(req))))
        .limit(1);
      
      if (!doc) {
        res.status(404).json({ error: "Document not found" });
        return;
      }
      
      // 파일명 생성 (한글 지원)
      const safeFilename = encodeURIComponent(doc.title.replace(/[/\\?%*:|"<>]/g, '_'));
      const extension = doc.fileType === 'pdf' ? 'txt' : doc.fileType;
      const filename = `${safeFilename}.${extension}`;
      
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${filename}`);
      res.send(doc.content);
    } catch (error) {
      console.error("Error downloading document:", error);
      res.status(500).json({ error: "Failed to download document" });
    }
  });

  // Model API routes
}
