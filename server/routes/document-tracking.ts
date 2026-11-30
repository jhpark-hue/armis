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

export async function registerDocumentTrackingRoutes(app: Express): Promise<void> {
  app.get("/api/document-tracking/categories", requireAdmin, async (req, res) => {
    try {
      const categories = await storage.getTrackedDocumentCategories();
      res.json(categories);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // 카테고리 생성
  app.post("/api/document-tracking/categories", requireAdmin, async (req, res) => {
    try {
      const { name, description, period, isSystem } = req.body;
      const category = await storage.createTrackedDocumentCategory({
        name,
        description,
        period: period || "weekly",
        isSystem: isSystem || false,
      });
      res.json(category);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // 카테고리 삭제
  app.delete("/api/document-tracking/categories/:id", requireAdmin, async (req, res) => {
    try {
      const category = await storage.getTrackedDocumentCategory(req.params.id);
      if (!category) {
        res.status(404).json({ error: "카테고리를 찾을 수 없습니다." });
        return;
      }
      if (category.isSystem) {
        res.status(400).json({ error: "시스템 카테고리는 삭제할 수 없습니다." });
        return;
      }
      await storage.deleteTrackedDocumentCategory(req.params.id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // 문서 목록 조회
  app.get("/api/document-tracking/documents", requireAdmin, async (req, res) => {
    try {
      const { categoryId } = req.query;
      const documents = await storage.getTrackedDocuments(categoryId as string | undefined);
      res.json(documents);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // 문서 상세 조회
  app.get("/api/document-tracking/documents/:id", requireAdmin, async (req, res) => {
    try {
      const document = await storage.getTrackedDocument(req.params.id);
      if (!document) {
        res.status(404).json({ error: "문서를 찾을 수 없습니다." });
        return;
      }
      res.json(document);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // 문서 업로드
  app.post("/api/document-tracking/documents/upload", requireAdmin, upload.single("file"), async (req, res) => {
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: "파일이 필요합니다." });
        return;
      }
      
      // 파일 타입 검증
      const allowedExtensions = [".pdf", ".ppt", ".pptx"];
      const fileExt = path.extname(file.originalname).toLowerCase();
      if (!allowedExtensions.includes(fileExt)) {
        res.status(400).json({ error: "PDF 또는 PPT 파일만 업로드 가능합니다." });
        return;
      }
      
      // 파일 크기 검증 (50MB)
      const maxSize = 50 * 1024 * 1024;
      if (file.size > maxSize) {
        res.status(400).json({ error: "파일 크기는 50MB 이하여야 합니다." });
        return;
      }
      
      const { categoryId, weekNumber, year, projectName, author } = req.body;
      
      // PDF/PPT 텍스트 추출 (diskStorage 사용 시 file.path에서 읽음)
      let rawContent = "";
      let fileBuffer: Buffer;
      
      try {
        fileBuffer = fs.readFileSync(file.path);
      } catch (readError) {
        res.status(500).json({ error: "파일을 읽는 중 오류가 발생했습니다." });
        return;
      }
      
      if (fileExt === ".pdf") {
        const pdfParse = (await import("pdf-parse/lib/pdf-parse.js")).default;
        const pdfData = await pdfParse(fileBuffer);
        rawContent = pdfData.text;
      } else if (fileExt === ".pptx" || fileExt === ".ppt") {
        rawContent = fileBuffer.toString("utf8").replace(/[^\x20-\x7E\uAC00-\uD7A3]/g, " ");
      }
      
      // 임시 파일 삭제
      try {
        fs.unlinkSync(file.path);
      } catch (e) {
        // 삭제 실패해도 계속 진행
      }
      
      // 구조화 파싱
      const { parseWeeklyReport } = await import("../document-tracking-parser");
      const parsedData = parseWeeklyReport(rawContent);
      
      // 파일명에서 년월 파싱 (월간보고용)
      // 패턴: "24년 10월", "2024년 12월", "(24년 10월)", "[24-10]" 등
      function parseYearMonthFromFilename(filename: string): { year: number | null, month: number | null } {
        // "24년 10월" 또는 "2024년 12월" 패턴
        const ymPattern = /(\d{2,4})년\s*(\d{1,2})월/;
        const match = filename.match(ymPattern);
        if (match) {
          let yr = parseInt(match[1]);
          if (yr < 100) yr += 2000; // 24 → 2024
          return { year: yr, month: parseInt(match[2]) };
        }
        // "24-10" 또는 "2024-12" 패턴
        const dashPattern = /[\(\[（\[]?(\d{2,4})[-\/](\d{1,2})[\)\]）\]]?/;
        const dashMatch = filename.match(dashPattern);
        if (dashMatch) {
          let yr = parseInt(dashMatch[1]);
          if (yr < 100) yr += 2000;
          return { year: yr, month: parseInt(dashMatch[2]) };
        }
        return { year: null, month: null };
      }
      
      // 파일명에서 추출한 년월
      const filenameYearMonth = parseYearMonthFromFilename(file.originalname);
      
      // 사용자 입력 우선 적용
      const detectedWeek = weekNumber ? parseInt(weekNumber) : parsedData.weekNumber;
      const detectedYear = year ? parseInt(year) : filenameYearMonth.year;
      const detectedMonth = filenameYearMonth.month;
      const reportDate = parsedData.reportDate;
      const detectedProject = projectName || parsedData.projectName;
      const detectedAuthor = author || parsedData.author;
      
      // 년월 코드 계산 (YYMM 형식, 예: 2507 = 25년 7월)
      // 카테고리가 월간(monthly)인 경우에만 yearMonth 설정
      let yearMonth: number | null = null;
      let finalWeekNumber = detectedWeek;
      if (categoryId) {
        const category = await storage.getTrackedDocumentCategory(categoryId);
        if (category?.period === "monthly" && detectedYear && detectedMonth) {
          // year: 2024, month: 10 → yearMonth: 2410
          const yy = detectedYear % 100; // 2024 → 24
          yearMonth = yy * 100 + detectedMonth; // 24 * 100 + 10 = 2410
          // 월간보고의 경우 weekNumber에 월을 저장
          finalWeekNumber = detectedMonth;
        }
      }
      
      const document = await storage.createTrackedDocument({
        title: file.originalname.replace(/\.[^/.]+$/, ""),
        filename: file.originalname,
        fileType: fileExt.replace(".", ""),
        fileSize: file.size,
        categoryId: categoryId || null,
        weekNumber: finalWeekNumber,
        year: detectedYear,
        yearMonth,
        reportDate,
        projectName: detectedProject,
        author: detectedAuthor,
        rawContent,
        structuredData: parsedData,
        isIndexed: true,
        isGraphIndexed: false,
      });
      
      // 자동 그래프 인덱싱 수행
      let nodesCreated = 0;
      try {
        const { extractGraphNodes } = await import("../document-tracking-parser");
        if (parsedData) {
          const nodes = extractGraphNodes(document.id, parsedData);
          for (const node of nodes) {
            await storage.createDocumentGraphNode(node);
          }
          nodesCreated = nodes.length;
          if (nodesCreated > 0) {
            await storage.updateTrackedDocumentIndexStatus(document.id, true, true);
          }
          console.log(`[Document Tracking] Graph indexed: ${nodesCreated} nodes for ${file.originalname}`);
        }
      } catch (graphError: any) {
        console.error("[Document Tracking] Graph indexing error:", graphError.message);
      }
      
      res.json({
        ...document,
        isGraphIndexed: nodesCreated > 0,
        message: `문서가 등록되었습니다. ${detectedWeek ? `(${detectedWeek}주차 감지)` : ""} ${nodesCreated > 0 ? `(${nodesCreated}개 그래프 노드 생성)` : ""}`,
        parsedData,
      });
    } catch (error: any) {
      console.error("[Document Tracking] Upload error:", error);
      res.status(500).json({ error: error.message });
    }
  });
  
  // 중복 파일 패턴 감지 (파일명 끝에 (1), (2) 등)
  const isDuplicateFile = (filename: string): boolean => {
    // "파일명 (1).pdf", "파일명(1).pdf" 등의 패턴
    const duplicatePattern = /\s*\(\d+\)\s*\.[^.]+$/;
    return duplicatePattern.test(filename);
  };

  // 파일명에서 주차 및 보고서 유형 파싱 (서버사이드)
  const parseFilenameForWeek = (filename: string): { weekNumber: number | null; reportType: string | null; isRange: boolean; isDuplicate: boolean } => {
    // 중복 파일 감지 "(1).pdf" 형태
    if (isDuplicateFile(filename)) {
      return { weekNumber: null, reportType: null, isRange: false, isDuplicate: true };
    }
    
    // "(1주차~2주차)" 형태 감지 - 범위 파일은 제외
    const rangePattern = /\(?\d+주차\s*[~\-]\s*\d+주차\)?/;
    if (rangePattern.test(filename)) {
      return { weekNumber: null, reportType: null, isRange: true, isDuplicate: false };
    }
    
    // 주간보고/월간보고 구분
    let reportType: string | null = null;
    if (filename.includes("주간보고") || filename.includes("주간업무보고")) {
      reportType = "weekly";
    } else if (filename.includes("월간보고") || filename.includes("월간업무보고")) {
      reportType = "monthly";
    }
    
    // 주차 추출: "(1주차)", "1주차", "(1 주차)" 등
    const weekPattern = /\(?(\d+)\s*주차\)?/;
    const weekMatch = filename.match(weekPattern);
    const weekNumber = weekMatch ? parseInt(weekMatch[1]) : null;
    
    return { weekNumber, reportType, isRange: false, isDuplicate: false };
  };
  
  // 일괄 문서 업로드
  app.post("/api/document-tracking/documents/bulk-upload", requireAdmin, bulkUpload.array("files", 150), async (req, res) => {
    try {
      const files = req.files as Express.Multer.File[];
      if (!files || files.length === 0) {
        res.status(400).json({ error: "파일이 필요합니다." });
        return;
      }
      
      // 총 용량 검증 (100MB)
      const totalSize = files.reduce((acc, f) => acc + f.size, 0);
      if (totalSize > 100 * 1024 * 1024) {
        // 임시 파일 정리
        for (const f of files) { try { fs.unlinkSync(f.path); } catch {} }
        res.status(400).json({ error: "총 파일 용량은 100MB 이하여야 합니다." });
        return;
      }
      
      const { categoryId, projectName, fileInfos: fileInfosJson } = req.body;
      if (!projectName) {
        // 임시 파일 정리
        for (const f of files) { try { fs.unlinkSync(f.path); } catch {} }
        res.status(400).json({ error: "프로젝트명이 필요합니다." });
        return;
      }
      
      let fileInfos: { filename: string; weekNumber: number | null; reportType: string | null }[] = [];
      try {
        fileInfos = JSON.parse(fileInfosJson || "[]");
      } catch {
        fileInfos = [];
      }
      
      const { parseWeeklyReport, extractGraphNodes } = await import("../document-tracking-parser");
      const pdfParse = (await import("pdf-parse/lib/pdf-parse.js")).default;
      
      const results: { success: boolean; filename: string; weekNumber?: number; error?: string }[] = [];
      let uploadedCount = 0;
      let skippedRangeFiles = 0;
      
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const clientFileInfo = fileInfos.find(fi => fi.filename === file.originalname) || fileInfos[i] || {};
        
        // 서버사이드 파일명 파싱
        const serverParsed = parseFilenameForWeek(file.originalname);
        
        try {
          // 중복 파일 제외 (서버사이드 방어) - "(1).pdf" 형태
          if (serverParsed.isDuplicate) {
            try { fs.unlinkSync(file.path); } catch {}
            results.push({ success: false, filename: file.originalname, error: "중복 파일(파일명에 (1), (2) 등 포함)은 업로드할 수 없습니다." });
            skippedRangeFiles++;
            continue;
          }
          
          // 범위 파일 제외 (서버사이드 방어)
          if (serverParsed.isRange) {
            try { fs.unlinkSync(file.path); } catch {}
            results.push({ success: false, filename: file.originalname, error: "범위 파일(1주차~2주차 형태)은 업로드할 수 없습니다." });
            skippedRangeFiles++;
            continue;
          }
          
          // PDF 파일만 허용
          const fileExt = path.extname(file.originalname).toLowerCase();
          if (fileExt !== ".pdf") {
            try { fs.unlinkSync(file.path); } catch {}
            results.push({ success: false, filename: file.originalname, error: "PDF 파일만 업로드 가능합니다." });
            continue;
          }
          
          // 파일 크기 검증 (개별 50MB)
          if (file.size > 50 * 1024 * 1024) {
            try { fs.unlinkSync(file.path); } catch {}
            results.push({ success: false, filename: file.originalname, error: "파일 크기는 50MB 이하여야 합니다." });
            continue;
          }
          
          // PDF 텍스트 추출
          let rawContent = "";
          let fileBuffer: Buffer;
          
          try {
            fileBuffer = fs.readFileSync(file.path);
            const pdfData = await pdfParse(fileBuffer);
            rawContent = pdfData.text;
          } catch (readError) {
            try { fs.unlinkSync(file.path); } catch {}
            results.push({ success: false, filename: file.originalname, error: "파일 읽기 실패" });
            continue;
          }
          
          // 임시 파일 삭제
          try { fs.unlinkSync(file.path); } catch {}
          
          // 구조화 파싱
          const parsedData = parseWeeklyReport(rawContent);
          
          // 파일명에서 년월 파싱 (월간보고용)
          function parseYearMonthFromFilename(filename: string): { year: number | null, month: number | null } {
            // "24년 10월" 또는 "2024년 12월" 패턴
            const ymPattern = /(\d{2,4})년\s*(\d{1,2})월/;
            const match = filename.match(ymPattern);
            if (match) {
              let yr = parseInt(match[1]);
              if (yr < 100) yr += 2000; // 24 → 2024
              return { year: yr, month: parseInt(match[2]) };
            }
            // "24-10" 또는 "2024-12" 패턴
            const dashPattern = /[\(\[（\[]?(\d{2,4})[-\/](\d{1,2})[\)\]）\]]?/;
            const dashMatch = filename.match(dashPattern);
            if (dashMatch) {
              let yr = parseInt(dashMatch[1]);
              if (yr < 100) yr += 2000;
              return { year: yr, month: parseInt(dashMatch[2]) };
            }
            return { year: null, month: null };
          }
          
          // 파일명에서 추출한 년월
          const filenameYearMonth = parseYearMonthFromFilename(file.originalname);
          
          // 주차 정보 우선순위: 클라이언트 파싱 > 서버사이드 파일명 파싱 > 문서 내용 파싱
          const detectedWeek = (clientFileInfo as any).weekNumber || serverParsed.weekNumber || parsedData.weekNumber;
          const detectedYear = filenameYearMonth.year;
          const detectedMonth = filenameYearMonth.month;
          const reportDate = parsedData.reportDate;
          
          // 년월 코드 계산 (YYMM 형식, 예: 2507 = 25년 7월)
          let yearMonth: number | null = null;
          let finalWeekNumber = detectedWeek;
          if (categoryId) {
            const category = await storage.getTrackedDocumentCategory(categoryId);
            if (category?.period === "monthly" && detectedYear && detectedMonth) {
              // year: 2024, month: 10 → yearMonth: 2410
              const yy = detectedYear % 100; // 2024 → 24
              yearMonth = yy * 100 + detectedMonth; // 24 * 100 + 10 = 2410
              // 월간보고의 경우 weekNumber에 월을 저장
              finalWeekNumber = detectedMonth;
            }
          }
          
          const document = await storage.createTrackedDocument({
            title: file.originalname.replace(/\.[^/.]+$/, ""),
            filename: file.originalname,
            fileType: "pdf",
            fileSize: file.size,
            categoryId: categoryId || null,
            weekNumber: finalWeekNumber,
            year: detectedYear,
            yearMonth,
            reportDate,
            projectName: projectName,
            author: parsedData.author,
            rawContent,
            structuredData: parsedData,
            isIndexed: true,
            isGraphIndexed: false,
          });
          
          // 그래프 인덱싱
          try {
            if (parsedData) {
              const nodes = extractGraphNodes(document.id, parsedData);
              for (const node of nodes) {
                await storage.createDocumentGraphNode(node);
              }
              if (nodes.length > 0) {
                await storage.updateTrackedDocumentIndexStatus(document.id, true, true);
              }
            }
          } catch {}
          
          results.push({ success: true, filename: file.originalname, weekNumber: detectedWeek || undefined });
          uploadedCount++;
        } catch (fileError: any) {
          results.push({ success: false, filename: file.originalname, error: fileError.message });
        }
      }
      
      // 남은 임시 파일 정리
      for (const file of files) {
        try { fs.unlinkSync(file.path); } catch {}
      }
      
      res.json({
        uploadedCount,
        totalFiles: files.length,
        results,
        message: `${uploadedCount}/${files.length}개 문서가 등록되었습니다.`,
      });
    } catch (error: any) {
      console.error("[Document Tracking] Bulk upload error:", error);
      res.status(500).json({ error: error.message });
    }
  });
  
  // 문서 RAG 인덱싱
  app.post("/api/document-tracking/documents/:id/index", requireAdmin, async (req, res) => {
    try {
      const doc = await storage.getTrackedDocument(req.params.id);
      if (!doc) {
        res.status(404).json({ error: "문서를 찾을 수 없습니다." });
        return;
      }
      
      // RAG 인덱싱 (벡터 저장소 사용)
      // TODO: 벡터 저장소 연동
      await storage.updateTrackedDocumentIndexStatus(doc.id, true, false);
      
      res.json({ success: true, message: "RAG 인덱싱 완료" });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // 문서 그래프 인덱싱 (Graph RAG)
  app.post("/api/document-tracking/documents/:id/graph-index", requireAdmin, async (req, res) => {
    try {
      const doc = await storage.getTrackedDocument(req.params.id);
      if (!doc) {
        res.status(404).json({ error: "문서를 찾을 수 없습니다." });
        return;
      }
      
      // 구조화 데이터에서 그래프 노드 추출
      const { extractGraphNodes } = await import("../document-tracking-parser");
      const parsedData = doc.structuredData as any;
      if (!parsedData) {
        res.status(400).json({ error: "구조화 데이터가 없습니다." });
        return;
      }
      
      const nodes = extractGraphNodes(doc.id, parsedData);
      
      // 그래프 노드 저장
      for (const node of nodes) {
        await storage.createDocumentGraphNode(node);
      }
      
      await storage.updateTrackedDocumentIndexStatus(doc.id, doc.isIndexed, true);
      
      res.json({ 
        success: true, 
        message: `${nodes.length}개 그래프 노드 생성`,
        nodesCreated: nodes.length,
      });
    } catch (error: any) {
      console.error("[Document Tracking] Graph index error:", error);
      res.status(500).json({ error: error.message });
    }
  });
  
  // 전체 문서 그래프 재인덱싱
  app.post("/api/document-tracking/reindex-all", requireAdmin, async (req, res) => {
    try {
      const documents = await storage.getTrackedDocuments();
      const { extractGraphNodes } = await import("../document-tracking-parser");
      
      let totalNodes = 0;
      let processedDocs = 0;
      
      for (const doc of documents) {
        try {
          // 기존 노드 삭제
          await storage.deleteDocumentGraphNodesByDocument(doc.id);
          
          // 새로 인덱싱
          const parsedData = doc.structuredData as any;
          if (parsedData) {
            const nodes = extractGraphNodes(doc.id, parsedData);
            for (const node of nodes) {
              await storage.createDocumentGraphNode(node);
            }
            totalNodes += nodes.length;
            if (nodes.length > 0) {
              await storage.updateTrackedDocumentIndexStatus(doc.id, true, true);
            }
          }
          processedDocs++;
        } catch (docError: any) {
          console.error(`[Document Tracking] Reindex error for ${doc.id}:`, docError.message);
        }
      }
      
      console.log(`[Document Tracking] Reindexed ${processedDocs} documents, ${totalNodes} total nodes`);
      res.json({
        success: true,
        message: `${processedDocs}개 문서에서 ${totalNodes}개 그래프 노드 생성`,
        processedDocuments: processedDocs,
        totalNodes,
      });
    } catch (error: any) {
      console.error("[Document Tracking] Reindex all error:", error);
      res.status(500).json({ error: error.message });
    }
  });
  
  // 문서 삭제
  app.delete("/api/document-tracking/documents/:id", requireAdmin, async (req, res) => {
    try {
      // 관련 그래프 노드 삭제
      await storage.deleteDocumentGraphNodesByDocument(req.params.id);
      await storage.deleteTrackedDocument(req.params.id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // 그래프 노드 조회
  app.get("/api/document-tracking/graph/nodes", requireAdmin, async (req, res) => {
    try {
      const { documentId, nodeType } = req.query;
      const nodes = await storage.getDocumentGraphNodes(
        documentId as string | undefined,
        nodeType as string | undefined
      );
      res.json(nodes);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // 그래프 엣지 조회
  app.get("/api/document-tracking/graph/edges", requireAdmin, async (req, res) => {
    try {
      const { documentId } = req.query;
      const edges = await storage.getDocumentGraphEdges(documentId as string | undefined);
      res.json(edges);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // 변경 추적 조회
  app.get("/api/document-tracking/changes", requireAdmin, async (req, res) => {
    try {
      const { fromDocumentId, toDocumentId } = req.query;
      const changes = await storage.getDocumentChangeTracking(
        fromDocumentId as string | undefined,
        toDocumentId as string | undefined
      );
      res.json(changes);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // 주차 범위 문서 조회
  app.get("/api/document-tracking/documents/week-range", requireAdmin, async (req, res) => {
    try {
      const { fromWeek, toWeek, categoryId } = req.query;
      if (!fromWeek || !toWeek) {
        res.status(400).json({ error: "fromWeek과 toWeek이 필요합니다." });
        return;
      }
      const documents = await storage.getTrackedDocumentsByWeekRange(
        parseInt(fromWeek as string),
        parseInt(toWeek as string),
        categoryId as string | undefined
      );
      res.json(documents);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // 두 문서 간 변경사항 비교
  app.get("/api/document-tracking/compare", requireAdmin, async (req, res) => {
    try {
      const { fromDocId, toDocId } = req.query;
      if (!fromDocId || !toDocId) {
        res.status(400).json({ error: "fromDocId와 toDocId가 필요합니다." });
        return;
      }
      
      const fromDoc = await storage.getTrackedDocument(fromDocId as string);
      const toDoc = await storage.getTrackedDocument(toDocId as string);
      
      if (!fromDoc || !toDoc) {
        res.status(404).json({ error: "문서를 찾을 수 없습니다." });
        return;
      }
      
      const { compareWeeklyReports } = await import("../document-tracking-parser");
      const changes = compareWeeklyReports(
        fromDoc.structuredData as any,
        toDoc.structuredData as any
      );
      
      // 변경사항 저장
      for (const change of changes) {
        await storage.createDocumentChangeTracking({
          fromDocumentId: fromDoc.id,
          toDocumentId: toDoc.id,
          changeType: change.changeType,
          entityName: change.entityName,
          previousValue: change.previousValue,
          currentValue: change.currentValue,
          significance: change.significance,
        });
      }
      
      res.json({
        fromDocument: { id: fromDoc.id, title: fromDoc.title, weekNumber: fromDoc.weekNumber },
        toDocument: { id: toDoc.id, title: toDoc.title, weekNumber: toDoc.weekNumber },
        changes,
        changeCount: changes.length,
      });
    } catch (error: any) {
      console.error("[Document Tracking] Compare error:", error);
      res.status(500).json({ error: error.message });
    }
  });
  
  // 주차 범위 변경사항 요약
  app.get("/api/document-tracking/changes/summary", requireAdmin, async (req, res) => {
    try {
      const { fromWeek, toWeek, fromYearMonth, toYearMonth, categoryId } = req.query;
      
      let documents: any[];
      let isMonthlyMode = false;
      
      let rangeFrom: number = 0;
      let rangeTo: number = 0;
      
      if (fromYearMonth && toYearMonth) {
        // 월간 범위 모드 (YYMM 형식)
        isMonthlyMode = true;
        rangeFrom = parseInt(fromYearMonth as string);
        rangeTo = parseInt(toYearMonth as string);
        documents = await storage.getTrackedDocumentsByYearMonthRange(rangeFrom, rangeTo, categoryId as string);
        documents.sort((a, b) => ((a as any).yearMonth || 0) - ((b as any).yearMonth || 0));
        console.log(`[Document Tracking] Changes summary: ${documents.length} documents found for yearMonth ${rangeFrom}-${rangeTo}`);
      } else if (fromWeek && toWeek) {
        // 주차 범위 모드
        rangeFrom = parseInt(fromWeek as string);
        rangeTo = parseInt(toWeek as string);
        documents = await storage.getTrackedDocumentsByWeekRange(rangeFrom, rangeTo, categoryId as string);
        documents.sort((a, b) => (a.weekNumber || 0) - (b.weekNumber || 0));
        console.log(`[Document Tracking] Changes summary: ${documents.length} documents found for weeks ${rangeFrom}-${rangeTo}`);
      } else {
        res.status(400).json({ error: "fromWeek/toWeek 또는 fromYearMonth/toYearMonth가 필요합니다." });
        return;
      }
      
      documents.forEach(doc => {
        const sd = doc.structuredData as any;
        console.log(`  - Week ${doc.weekNumber}: overallProgress=${JSON.stringify(sd?.overallProgress)}`);
      });
      
      const allChanges: Array<{
        weekNumber: number;
        changes: any[];
      }> = [];
      
      const { compareWeeklyReports } = await import("../document-tracking-parser");
      
      for (let i = 1; i < documents.length; i++) {
        const prevDoc = documents[i - 1];
        const currDoc = documents[i];
        
        if (prevDoc.structuredData && currDoc.structuredData) {
          const changes = compareWeeklyReports(
            prevDoc.structuredData as any,
            currDoc.structuredData as any
          );
          
          // 월간 모드에서는 yearMonth 사용, 주간 모드에서는 weekNumber 사용
          const periodValue = isMonthlyMode 
            ? ((currDoc as any).yearMonth || 0)
            : (currDoc.weekNumber || 0);
          
          allChanges.push({
            weekNumber: periodValue,
            changes,
          });
        }
      }
      
      // 전체 진척률 변화 추이 (null 필터링 + 중복 제거)
      const progressMap = new Map<number, { weekNumber: number; planned: number; actual: number }>();
      documents
        .filter(doc => {
          // 월간 모드: yearMonth 확인, 주간 모드: weekNumber 확인
          const hasPeriod = isMonthlyMode 
            ? (doc as any).yearMonth != null 
            : doc.weekNumber != null;
          return hasPeriod && doc.structuredData != null;
        })
        .forEach(doc => {
          const data = doc.structuredData as any;
          // 월간 모드에서는 yearMonth, 주간 모드에서는 weekNumber 사용
          const periodNum = isMonthlyMode 
            ? ((doc as any).yearMonth as number) 
            : (doc.weekNumber as number);
          // 같은 기간이 여러 번 있으면 마지막 값 사용
          progressMap.set(periodNum, {
            weekNumber: periodNum,
            planned: Number(data?.overallProgress?.planned) || 0,
            actual: Number(data?.overallProgress?.actual) || 0,
          });
        });
      const progressTrend = Array.from(progressMap.values()).sort((a, b) => a.weekNumber - b.weekNumber);
      
      // 팀별 주간 보고 데이터 (금주실적 + 차주계획 + 하위파트)
      const teamReportsData = documents.map(doc => {
        const data = doc.structuredData as any;
        // 월간 모드에서는 yearMonth, 주간 모드에서는 weekNumber 사용
        const periodValue = isMonthlyMode 
          ? ((doc as any).yearMonth || 0)
          : (doc.weekNumber || 0);
        return {
          weekNumber: periodValue,
          teamReports: (data?.teamReports || []).map((team: any) => ({
            teamName: team.teamName || '',
            tasks: team.tasks || [],
            nextWeekPlan: team.nextWeekPlan || [],
            issues: team.issues || [],
            subParts: (team.subParts || []).map((part: any) => ({
              partName: part.partName || '',
              tasks: part.tasks || [],
              nextWeekPlan: part.nextWeekPlan || [],
              issues: part.issues || [],
            })),
          })),
          systemProgress: data?.systemProgress || [],
        };
      });
      
      // 업무 연속성 분석 (팀별로 이전 주차 대비 연속/신규/완료 업무 분석)
      const taskContinuityAnalysis: Array<{
        teamName: string;
        continuedTasks: string[];
        newTasks: string[];
        completedTasks: string[];
      }> = [];
      
      if (documents.length >= 2) {
        const lastDoc = documents[documents.length - 1];
        const prevDoc = documents[documents.length - 2];
        const lastData = lastDoc.structuredData as any;
        const prevData = prevDoc.structuredData as any;
        
        for (const currTeam of (lastData?.teamReports || [])) {
          const prevTeam = (prevData?.teamReports || []).find((t: any) => t.teamName === currTeam.teamName);
          
          if (prevTeam) {
            const prevTasks = prevTeam.tasks || [];
            const currTasks = currTeam.tasks || [];
            const nextPlan = currTeam.nextWeekPlan || [];
            
            // 연속 업무: 이전 차주계획에 있고 현재 금주실적에도 있는 업무
            const prevNextPlan = prevTeam.nextWeekPlan || [];
            const continuedTasks = currTasks.filter((t: string) => 
              prevNextPlan.some((p: string) => 
                t.includes(p.substring(0, 15)) || p.includes(t.substring(0, 15))
              )
            );
            
            // 신규 업무: 이전 주차에 없던 업무
            const newTasks = currTasks.filter((t: string) =>
              !prevTasks.some((p: string) => 
                t.includes(p.substring(0, 15)) || p.includes(t.substring(0, 15))
              ) && !prevNextPlan.some((p: string) =>
                t.includes(p.substring(0, 15)) || p.includes(t.substring(0, 15))
              )
            );
            
            // 완료 업무: 이전 금주실적에 있었으나 현재 금주실적에 없는 업무
            const completedTasks = prevTasks.filter((t: string) =>
              !currTasks.some((c: string) =>
                t.includes(c.substring(0, 15)) || c.includes(t.substring(0, 15))
              ) && !nextPlan.some((n: string) =>
                t.includes(n.substring(0, 15)) || n.includes(t.substring(0, 15))
              )
            );
            
            taskContinuityAnalysis.push({
              teamName: currTeam.teamName,
              continuedTasks,
              newTasks,
              completedTasks,
            });
          }
        }
      }
      
      res.json({
        fromWeek: rangeFrom,
        toWeek: rangeTo,
        isMonthlyMode,
        documentCount: documents.length,
        changesByWeek: allChanges,
        progressTrend,
        teamReportsData,
        taskContinuityAnalysis,
        totalChanges: allChanges.reduce((sum, w) => sum + w.changes.length, 0),
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // 파일명 기반 비교 분석 API
  app.get("/api/document-tracking/changes/compare-files", requireAdmin, async (req, res) => {
    try {
      const { fileIds, categoryId } = req.query;
      if (!fileIds) {
        res.status(400).json({ error: "fileIds가 필요합니다." });
        return;
      }
      
      const ids = (fileIds as string).split(",").filter(id => id.trim());
      if (ids.length < 2) {
        res.status(400).json({ error: "비교할 파일을 2개 이상 선택해 주세요." });
        return;
      }
      
      // 선택된 문서들 조회
      const documents: any[] = [];
      for (const id of ids) {
        const doc = await storage.getTrackedDocument(id);
        if (doc) {
          documents.push(doc);
        }
      }
      
      if (documents.length < 2) {
        res.status(400).json({ error: "비교할 문서가 충분하지 않습니다." });
        return;
      }
      
      // 등록일 또는 주차 번호로 정렬
      documents.sort((a, b) => {
        if (a.weekNumber && b.weekNumber) {
          return (a.weekNumber || 0) - (b.weekNumber || 0);
        }
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      });
      
      console.log(`[Document Tracking] File comparison: ${documents.length} documents`);
      
      const allChanges: Array<{
        weekNumber: number;
        fromFile: string;
        toFile: string;
        changes: any[];
      }> = [];
      
      const { compareWeeklyReports } = await import("../document-tracking-parser");
      
      // 연속된 문서 쌍 비교
      for (let i = 1; i < documents.length; i++) {
        const prevDoc = documents[i - 1];
        const currDoc = documents[i];
        
        if (prevDoc.structuredData && currDoc.structuredData) {
          const changes = compareWeeklyReports(
            prevDoc.structuredData as any,
            currDoc.structuredData as any
          );
          
          allChanges.push({
            weekNumber: currDoc.weekNumber || i,
            fromFile: prevDoc.filename,
            toFile: currDoc.filename,
            changes,
          });
        }
      }
      
      // 진척률 변화 추이
      const progressTrend = documents
        .filter(doc => doc.structuredData != null)
        .map((doc, idx) => {
          const data = doc.structuredData as any;
          return {
            weekNumber: doc.weekNumber || idx + 1,
            filename: doc.filename,
            planned: Number(data?.overallProgress?.planned) || 0,
            actual: Number(data?.overallProgress?.actual) || 0,
          };
        });
      
      // 팀별 보고 데이터
      const teamReportsData = documents.map((doc, idx) => {
        const data = doc.structuredData as any;
        return {
          weekNumber: doc.weekNumber || idx + 1,
          filename: doc.filename,
          teamReports: (data?.teamReports || []).map((team: any) => ({
            teamName: team.teamName || '',
            tasks: team.tasks || [],
            nextWeekPlan: team.nextWeekPlan || [],
            issues: team.issues || [],
            subParts: (team.subParts || []).map((part: any) => ({
              partName: part.partName || '',
              tasks: part.tasks || [],
              nextWeekPlan: part.nextWeekPlan || [],
              issues: part.issues || [],
            })),
          })),
          systemProgress: data?.systemProgress || [],
        };
      });
      
      res.json({
        analysisMode: "filename",
        documentCount: documents.length,
        fileNames: documents.map(d => d.filename),
        changesByWeek: allChanges,
        progressTrend,
        teamReportsData,
        taskContinuityAnalysis: [],
        totalChanges: allChanges.reduce((sum, w) => sum + w.changes.length, 0),
      });
    } catch (error: any) {
      console.error("[Document Tracking] File comparison error:", error);
      res.status(500).json({ error: error.message });
    }
  });
  
  // 그래프 엣지 생성 (노드 간 관계)
  app.post("/api/document-tracking/graph/edges", requireAdmin, async (req, res) => {
    try {
      const { sourceNodeId, targetNodeId, relationshipType, weight, properties } = req.body;
      
      const edge = await storage.createDocumentGraphEdge({
        sourceNodeId,
        targetNodeId,
        relationType: relationshipType,
        properties: properties || {},
      });
      
      res.json(edge);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // 특정 노드의 연결된 노드 조회 (그래프 탐색)
  app.get("/api/document-tracking/graph/connected/:nodeId", requireAdmin, async (req, res) => {
    try {
      const { nodeId } = req.params;
      const { depth = "1" } = req.query;
      
      const edges = await storage.getDocumentGraphEdges();
      const nodes = await storage.getDocumentGraphNodes();
      
      const nodeMap = new Map(nodes.map(n => [n.id, n]));
      const connected = new Set<string>();
      const resultEdges: any[] = [];
      
      // BFS로 연결된 노드 탐색
      const queue = [{ id: nodeId, level: 0 }];
      const visited = new Set<string>();
      const maxDepth = parseInt(depth as string);
      
      while (queue.length > 0) {
        const current = queue.shift()!;
        if (visited.has(current.id) || current.level > maxDepth) continue;
        visited.add(current.id);
        connected.add(current.id);
        
        for (const edge of edges) {
          if (edge.sourceNodeId === current.id) {
            resultEdges.push(edge);
            if (edge.targetNodeId && !visited.has(edge.targetNodeId)) {
              queue.push({ id: edge.targetNodeId, level: current.level + 1 });
            }
          } else if (edge.targetNodeId === current.id) {
            resultEdges.push(edge);
            if (edge.sourceNodeId && !visited.has(edge.sourceNodeId)) {
              queue.push({ id: edge.sourceNodeId, level: current.level + 1 });
            }
          }
        }
      }
      
      const connectedNodes = Array.from(connected).map(id => nodeMap.get(id)).filter(Boolean);
      
      res.json({
        centerNode: nodeMap.get(nodeId),
        connectedNodes,
        edges: resultEdges,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // 채팅 연동: 문서 추적 의도 감지 및 처리
  app.post("/api/document-tracking/chat/query", async (req, res) => {
    try {
      const { message } = req.body;
      if (!message) {
        res.status(400).json({ error: "message가 필요합니다." });
        return;
      }
      
      const { detectDocumentTrackingIntent, getWeekRangeChanges, getProgressTrend, getIssueSummary } = 
        await import("../document-tracking-chat");
      
      const intent = detectDocumentTrackingIntent(message);
      
      if (!intent) {
        res.json({ detected: false, message: "문서 추적 관련 의도가 감지되지 않았습니다." });
        return;
      }
      
      let result: any = { detected: true, intent };
      
      switch (intent.type) {
        case "week_range_changes":
          if (intent.fromWeek && intent.toWeek) {
            const changes = await getWeekRangeChanges(intent.fromWeek, intent.toWeek, intent.categoryId);
            result = { ...result, ...changes };
          }
          break;
          
        case "progress_trend":
          const trend = await getProgressTrend(intent.fromWeek, intent.toWeek);
          result = { ...result, ...trend };
          break;
          
        case "issue_summary":
          const issues = await getIssueSummary(intent.fromWeek, intent.toWeek);
          result = { ...result, ...issues };
          break;
          
        case "prediction":
          const { predictFutureIssues } = await import("../document-tracking-chat");
          const prediction = await predictFutureIssues(3);
          result = { ...result, ...prediction };
          break;
      }
      
      res.json(result);
    } catch (error: any) {
      console.error("[Document Tracking] Chat query error:", error);
      res.status(500).json({ error: error.message });
    }
  });
  
  // 기본 카테고리 초기화 (앱 시작 시 호출)
  (async () => {
    try {
      const existingCategories = await storage.getTrackedDocumentCategories();
      const systemCategories = [
        { name: "주간보고", description: "주간 업무 보고서", period: "weekly", isSystem: true },
        { name: "월간보고", description: "월간 업무 보고서", period: "monthly", isSystem: true },
      ];
      
      for (const cat of systemCategories) {
        const existing = existingCategories.find(c => c.name === cat.name);
        if (!existing) {
          await storage.createTrackedDocumentCategory(cat);
          console.log(`[Document Tracking] Created system category: ${cat.name}`);
        } else if (existing.period !== cat.period) {
          // 기존 카테고리의 period가 다르면 업데이트
          await storage.updateTrackedDocumentCategory(existing.id, { period: cat.period });
          console.log(`[Document Tracking] Updated system category period: ${cat.name} -> ${cat.period}`);
        }
      }
    } catch (error) {
      console.error("[Document Tracking] Failed to initialize categories:", error);
    }
  })();

}
