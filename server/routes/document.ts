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

export async function registerDocumentRoutes(app: Express): Promise<void> {
  app.get("/api/admin/document-templates", requireAdmin, async (req, res) => {
    try {
      const { category } = req.query;
      const templates = await storage.getDocumentTemplates(category as string | undefined);
      res.json(templates);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // 문서 템플릿 상세 조회
  app.get("/api/admin/document-templates/:id", requireAdmin, async (req, res) => {
    try {
      const template = await storage.getDocumentTemplate(req.params.id);
      if (!template) {
        return res.status(404).json({ error: "템플릿을 찾을 수 없습니다" });
      }
      res.json(template);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // 문서 템플릿 생성
  app.post("/api/admin/document-templates", requireAdmin, async (req, res) => {
    try {
      const { name, description, category, sections } = req.body;
      
      if (!name || typeof name !== 'string') {
        return res.status(400).json({ error: "템플릿 이름이 필요합니다" });
      }
      
      if (!sections || !Array.isArray(sections)) {
        return res.status(400).json({ error: "목차 구조(sections)가 필요합니다" });
      }
      
      const template = await storage.createDocumentTemplate({
        name,
        description: description || '',
        category: category || 'general',
        sections,
      });
      
      res.status(201).json(template);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // 문서 템플릿 수정
  app.patch("/api/admin/document-templates/:id", requireAdmin, async (req, res) => {
    try {
      const { name, description, category, sections, isActive } = req.body;
      
      const updateData: any = {};
      if (name !== undefined) updateData.name = name;
      if (description !== undefined) updateData.description = description;
      if (category !== undefined) updateData.category = category;
      if (sections !== undefined) updateData.sections = sections;
      if (isActive !== undefined) updateData.isActive = isActive;
      
      const template = await storage.updateDocumentTemplate(req.params.id, updateData);
      if (!template) {
        return res.status(404).json({ error: "템플릿을 찾을 수 없습니다" });
      }
      
      res.json(template);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // 문서 템플릿 삭제
  app.delete("/api/admin/document-templates/:id", requireAdmin, async (req, res) => {
    try {
      // 관련 지식베이스도 함께 삭제
      const { vectorStore } = await import('../vector-store');
      await vectorStore.deleteDocumentTemplateKnowledge(req.params.id);
      
      const deleted = await storage.deleteDocumentTemplate(req.params.id);
      if (!deleted) {
        return res.status(404).json({ error: "템플릿을 찾을 수 없습니다" });
      }
      
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // 문서 구조 분석 API (새 템플릿 생성 시 양식 파일 업로드용)
  app.post("/api/admin/document-templates/analyze-structure", requireAdmin, upload.single('file'), async (req, res) => {
    try {
      const file = req.file;
      
      if (!file) {
        return res.status(400).json({ error: "파일이 업로드되지 않았습니다" });
      }
      
      const allowedExtensions = ['.doc', '.docx', '.ppt', '.pptx', '.pdf'];
      const ext = path.extname(file.originalname).toLowerCase();
      if (!allowedExtensions.includes(ext)) {
        fs.unlinkSync(file.path);
        return res.status(400).json({ error: "허용되지 않는 파일 형식입니다. doc, docx, ppt, pptx, pdf 파일만 업로드 가능합니다." });
      }
      
      const { analyzeDocumentStructure } = await import('../document-structure-analyzer');
      const analysisResult = await analyzeDocumentStructure(file.path);
      
      const templateDir = path.join(process.cwd(), 'uploads', 'templates');
      if (!fs.existsSync(templateDir)) {
        fs.mkdirSync(templateDir, { recursive: true });
      }
      
      const tempId = `temp_${Date.now()}`;
      const newFileName = `${tempId}${ext}`;
      const newFilePath = path.join(templateDir, newFileName);
      fs.renameSync(file.path, newFilePath);
      
      res.json({
        success: true,
        analysis: analysisResult,
        tempFile: {
          path: `/uploads/templates/${newFileName}`,
          name: file.originalname,
          tempId,
        },
      });
    } catch (error: any) {
      if (req.file && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
      console.error('[Document Analysis] Error:', error);
      res.status(500).json({ error: error.message || '문서 분석 중 오류가 발생했습니다' });
    }
  });
  
  // 문서 템플릿 양식 파일 업로드
  app.post("/api/admin/document-templates/:id/upload-file", requireAdmin, upload.single('file'), async (req, res) => {
    try {
      const templateId = req.params.id;
      const file = req.file;
      
      if (!file) {
        return res.status(400).json({ error: "파일이 업로드되지 않았습니다" });
      }
      
      // 허용 확장자 체크
      const allowedExtensions = ['.doc', '.docx', '.ppt', '.pptx', '.pdf'];
      const ext = path.extname(file.originalname).toLowerCase();
      if (!allowedExtensions.includes(ext)) {
        // 업로드된 파일 삭제
        fs.unlinkSync(file.path);
        return res.status(400).json({ error: "허용되지 않는 파일 형식입니다. doc, docx, ppt, pptx, pdf 파일만 업로드 가능합니다." });
      }
      
      // 기존 템플릿 확인
      const existingTemplate = await storage.getDocumentTemplate(templateId);
      if (!existingTemplate) {
        fs.unlinkSync(file.path);
        return res.status(404).json({ error: "템플릿을 찾을 수 없습니다" });
      }
      
      // 기존 파일이 있으면 삭제
      if (existingTemplate.templateFilePath) {
        const oldFilePath = path.join(process.cwd(), existingTemplate.templateFilePath.replace(/^\//, ''));
        if (fs.existsSync(oldFilePath)) {
          fs.unlinkSync(oldFilePath);
        }
      }
      
      const fileUrl = `/uploads/${file.filename}`;
      
      // 템플릿 업데이트
      const updatedTemplate = await storage.updateDocumentTemplate(templateId, {
        templateFilePath: fileUrl,
        templateFileName: file.originalname,
      });
      
      res.json({ 
        success: true, 
        template: updatedTemplate,
        file: {
          path: fileUrl,
          originalName: file.originalname,
        }
      });
    } catch (error: any) {
      console.error('Template file upload error:', error);
      res.status(500).json({ error: error.message });
    }
  });
  
  // 문서 템플릿 양식 파일 삭제
  app.delete("/api/admin/document-templates/:id/delete-file", requireAdmin, async (req, res) => {
    try {
      const templateId = req.params.id;
      
      const template = await storage.getDocumentTemplate(templateId);
      if (!template) {
        return res.status(404).json({ error: "템플릿을 찾을 수 없습니다" });
      }
      
      if (template.templateFilePath) {
        const filePath = path.join(process.cwd(), template.templateFilePath.replace(/^\//, ''));
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }
      }
      
      const updatedTemplate = await storage.updateDocumentTemplate(templateId, {
        templateFilePath: null,
        templateFileName: null,
      });
      
      res.json({ success: true, template: updatedTemplate });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // 문서 템플릿 사용 횟수 증가
  app.post("/api/admin/document-templates/:id/increment-usage", requireAdmin, async (req, res) => {
    try {
      const template = await storage.incrementDocumentTemplateUsage(req.params.id);
      if (!template) {
        return res.status(404).json({ error: "템플릿을 찾을 수 없습니다" });
      }
      res.json(template);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // 문서 템플릿 섹션별 지식베이스 인덱싱
  app.post("/api/admin/document-templates/:id/index-knowledge", requireAdmin, async (req, res) => {
    try {
      const { sectionId, documents } = req.body;
      
      if (!sectionId || typeof sectionId !== 'string') {
        return res.status(400).json({ error: "섹션 ID가 필요합니다" });
      }
      
      if (!documents || !Array.isArray(documents)) {
        return res.status(400).json({ error: "인덱싱할 문서 목록이 필요합니다" });
      }
      
      const { vectorStore } = await import('../vector-store');
      await vectorStore.addDocumentTemplateKnowledge(
        req.params.id,
        sectionId,
        documents.map((doc: any, index: number) => ({
          content: doc.content,
          chunkIndex: doc.chunkIndex ?? index,
          metadata: doc.metadata,
        }))
      );
      
      res.json({ success: true, indexedCount: documents.length });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // 문서 템플릿 지식베이스 검색
  app.post("/api/admin/document-templates/:id/search-knowledge", requireAdmin, async (req, res) => {
    try {
      const { sectionId, query, topK } = req.body;
      
      if (!query || typeof query !== 'string') {
        return res.status(400).json({ error: "검색 쿼리가 필요합니다" });
      }
      
      const { vectorStore } = await import('../vector-store');
      const results = await vectorStore.searchDocumentTemplateKnowledge(
        req.params.id,
        sectionId,
        query,
        topK || 5
      );
      
      res.json(results);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // ============ 문서 작성 세션 API ============
  
  // 문서 작성 세션 시작
  app.post("/api/document-generation/start", async (req, res) => {
    try {
      const { templateId } = req.body;
      
      if (!templateId || typeof templateId !== 'string') {
        return res.status(400).json({ error: "템플릿 ID가 필요합니다" });
      }
      
      const template = await storage.getDocumentTemplate(templateId);
      if (!template) {
        return res.status(404).json({ error: "템플릿을 찾을 수 없습니다" });
      }
      
      const { 
        createInitialSlotFillingState, 
        generateSectionPrompt,
        getCurrentSection 
      } = await import('@shared/document-slots');
      
      const sections = template.sections as any[];
      const state = createInitialSlotFillingState(
        templateId,
        template.name,
        sections
      );
      
      const currentSection = getCurrentSection(state);
      const prompt = currentSection 
        ? generateSectionPrompt(
            currentSection,
            state.currentSectionIndex,
            state.sections.length,
            template.name
          )
        : null;
      
      res.json({
        success: true,
        sessionId: `doc_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        state,
        currentPrompt: prompt,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // 문서 작성 슬롯 응답 처리
  app.post("/api/document-generation/respond", async (req, res) => {
    try {
      const { state, input } = req.body;
      
      if (!state || !state.templateId) {
        return res.status(400).json({ error: "유효한 세션 상태가 필요합니다" });
      }
      
      if (typeof input !== 'string') {
        return res.status(400).json({ error: "입력이 필요합니다" });
      }
      
      const {
        getCurrentSection,
        validateSlotInput,
        isSkipInput,
        parseSlotInput,
        advanceToNextSection,
        generateSectionPrompt,
        getCompletedSummary,
      } = await import('@shared/document-slots');
      
      const currentSection = getCurrentSection(state);
      if (!currentSection) {
        return res.status(400).json({ error: "모든 섹션이 완료되었습니다" });
      }
      
      // 건너뛰기 처리
      if (isSkipInput(input)) {
        if (currentSection.required) {
          return res.json({
            success: false,
            error: `"${currentSection.title}"은(는) 필수 항목입니다. 내용을 입력해 주세요.`,
            state,
            currentPrompt: generateSectionPrompt(
              currentSection,
              state.currentSectionIndex,
              state.sections.length,
              state.templateName
            ),
          });
        }
        
        const newState = advanceToNextSection(state, {
          sectionId: currentSection.id,
          value: '',
          skipSection: true,
        });
        
        const nextSection = getCurrentSection(newState);
        const nextPrompt = nextSection
          ? generateSectionPrompt(
              nextSection,
              newState.currentSectionIndex,
              newState.sections.length,
              newState.templateName
            )
          : null;
        
        return res.json({
          success: true,
          state: newState,
          currentPrompt: nextPrompt,
          summary: newState.status === 'generating' ? getCompletedSummary(newState) : undefined,
        });
      }
      
      // 입력 검증
      const validation = validateSlotInput(input, currentSection);
      if (!validation.valid) {
        return res.json({
          success: false,
          error: validation.error,
          state,
          currentPrompt: generateSectionPrompt(
            currentSection,
            state.currentSectionIndex,
            state.sections.length,
            state.templateName
          ),
        });
      }
      
      // 입력 파싱 및 저장
      const parsedValue = parseSlotInput(input, currentSection.slotType);
      const newState = advanceToNextSection(state, {
        sectionId: currentSection.id,
        value: parsedValue,
      });
      
      const nextSection = getCurrentSection(newState);
      const nextPrompt = nextSection
        ? generateSectionPrompt(
            nextSection,
            newState.currentSectionIndex,
            newState.sections.length,
            newState.templateName
          )
        : null;
      
      res.json({
        success: true,
        state: newState,
        currentPrompt: nextPrompt,
        summary: newState.status === 'generating' ? getCompletedSummary(newState) : undefined,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // 사용 가능한 문서 템플릿 목록 조회 (일반 사용자용)
  app.get("/api/document-templates", async (req, res) => {
    try {
      const templates = await storage.getDocumentTemplates();
      
      // 일반 사용자에게는 활성화된 템플릿만 표시
      const activeTemplates = templates
        .filter(t => t.isActive === true)
        .map(t => ({
          id: t.id,
          name: t.name,
          description: t.description,
          category: t.category,
          sectionCount: Array.isArray(t.sections) ? t.sections.length : 0,
        }));
      
      res.json(activeTemplates);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // RAG 기반 문서 섹션 콘텐츠 생성
  app.post("/api/document-generation/generate-section", async (req, res) => {
    try {
      const { templateId, sectionId, userInput, useKnowledgeBase } = req.body;
      
      if (!templateId || !sectionId) {
        return res.status(400).json({ error: "템플릿 ID와 섹션 ID가 필요합니다" });
      }
      
      const template = await storage.getDocumentTemplate(templateId);
      if (!template) {
        return res.status(404).json({ error: "템플릿을 찾을 수 없습니다" });
      }
      
      const sections = template.sections as any[];
      const section = sections.find(s => s.id === sectionId);
      if (!section) {
        return res.status(404).json({ error: "섹션을 찾을 수 없습니다" });
      }
      
      let knowledgeContext = '';
      
      // 지식베이스 참조가 활성화되어 있으면 RAG 검색
      if (useKnowledgeBase && section.referenceKnowledge) {
        const { vectorStore } = await import('../vector-store');
        const searchQuery = userInput || section.title;
        const results = await vectorStore.searchDocumentTemplateKnowledge(
          templateId,
          sectionId,
          searchQuery,
          3
        );
        
        if (results.length > 0) {
          knowledgeContext = results.map(r => r.content).join('\n\n');
        }
      }
      
      // 문서 추적관리 참조가 활성화되어 있으면 관련 문서 검색
      let documentTrackingContext = '';
      if (section.referenceDocumentTracking) {
        try {
          // 문서 추적관리 시스템에서 관련 문서 검색
          const { storage } = await import('../storage');
          const trackedDocuments = await storage.getTrackedDocuments();
          
          if (trackedDocuments && trackedDocuments.length > 0) {
            // 섹션 제목과 관련된 문서 필터링 (간단한 키워드 매칭)
            const searchTerms = section.title.toLowerCase().split(/\s+/);
            const relevantDocs = trackedDocuments.filter((doc: any) => {
              const docText = `${doc.title || ''} ${doc.summary || ''} ${doc.content || ''}`.toLowerCase();
              return searchTerms.some((term: string) => term.length > 1 && docText.includes(term));
            }).slice(0, 5);
            
            if (relevantDocs.length > 0) {
              documentTrackingContext = relevantDocs.map((doc: any) => 
                `### ${doc.title || '문서'}\n${doc.summary || doc.content || ''}`
              ).join('\n\n');
            }
          }
        } catch (error) {
          console.error('문서 추적관리 참조 오류:', error);
        }
      }
      
      // LLM을 사용하여 콘텐츠 생성 (Ollama 기반 ai-client 사용)
      const { generateChat: aiGenerateChat } = await import('../ai-client');
      const { getReasoningModel } = await import('../model-selector');
      const docModel = await getReasoningModel();
      
      const systemPrompt = `당신은 전문적인 문서 작성 도우미입니다. 
사용자의 입력을 바탕으로 문서 섹션의 내용을 작성합니다.
- 한국어로 자연스럽고 전문적인 문장을 작성하세요.
- 문서의 목적과 맥락에 맞는 어조를 사용하세요.
- 사용자가 제공한 정보를 충실히 반영하세요.`;

      let userPrompt = `## 문서 정보
- 문서 종류: ${template.name}
- 현재 섹션: ${section.title}
${section.description ? `- 섹션 설명: ${section.description}` : ''}

## 사용자 입력
${userInput || '(입력 없음)'}`;

      if (knowledgeContext) {
        userPrompt += `\n\n## 참고 자료 (지식베이스)
${knowledgeContext}`;
      }
      
      if (documentTrackingContext) {
        userPrompt += `\n\n## 참고 자료 (문서 추적관리)
${documentTrackingContext}`;
      }
      
      userPrompt += `\n\n위 정보를 바탕으로 "${section.title}" 섹션의 내용을 작성해 주세요.`;
      
      const generatedContent = await aiGenerateChat({
        model: docModel,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.7,
        max_tokens: 1000,
      });
      
      res.json({
        success: true,
        sectionId,
        sectionTitle: section.title,
        generatedContent,
        hasKnowledgeContext: !!knowledgeContext,
      });
    } catch (error: any) {
      console.error('[Document Generation] Section generation error:', error);
      res.status(500).json({ error: error.message });
    }
  });
  
  // 전체 문서 생성 (모든 섹션 일괄 처리)
  app.post("/api/document-generation/generate-full", async (req, res) => {
    try {
      const { state } = req.body;
      
      if (!state || !state.templateId || !state.filledSlots) {
        return res.status(400).json({ error: "유효한 문서 작성 상태가 필요합니다" });
      }
      
      const template = await storage.getDocumentTemplate(state.templateId);
      if (!template) {
        return res.status(404).json({ error: "템플릿을 찾을 수 없습니다" });
      }
      
      const sections = state.sections as any[];
      const filledSlots = state.filledSlots as any[];
      
      const { vectorStore } = await import('../vector-store');
      const { generateChat: aiGenerateChat } = await import('../ai-client');
      const { getReasoningModel } = await import('../model-selector');
      const { formatFilledSlot } = await import('@shared/document-slots');
      const docModel = await getReasoningModel();
      
      const generatedSections: { sectionId: string; title: string; content: string }[] = [];
      
      for (const section of sections) {
        const filledSlot = filledSlots.find((s: any) => s.sectionId === section.id);
        
        if (!filledSlot) {
          generatedSections.push({
            sectionId: section.id,
            title: section.title,
            content: '',
          });
          continue;
        }
        
        const userInput = formatFilledSlot(section, filledSlot.value);
        
        let knowledgeContext = '';
        if (section.referenceKnowledge) {
          const results = await vectorStore.searchDocumentTemplateKnowledge(
            state.templateId,
            section.id,
            userInput,
            3
          );
          if (results.length > 0) {
            knowledgeContext = results.map((r: any) => r.content).join('\n\n');
          }
        }
        
        const systemPrompt = `당신은 전문적인 문서 작성 도우미입니다.
사용자의 입력을 바탕으로 문서 섹션의 내용을 작성합니다.
- 한국어로 자연스럽고 전문적인 문장을 작성하세요.
- 간결하고 명확하게 작성하세요.`;

        let userPrompt = `## 문서: ${template.name}
## 섹션: ${section.title}
${section.description ? `## 설명: ${section.description}\n` : ''}
## 사용자 입력: ${userInput}`;

        if (knowledgeContext) {
          userPrompt += `\n## 참고 자료:\n${knowledgeContext}`;
        }
        
        userPrompt += `\n\n"${section.title}" 섹션 내용을 작성해 주세요. 제목은 포함하지 마세요.`;
        
        try {
          const content = await aiGenerateChat({
            model: docModel,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
            temperature: 0.7,
            max_tokens: 800,
          });
          
          generatedSections.push({
            sectionId: section.id,
            title: section.title,
            content,
          });
        } catch (llmError: any) {
          console.error(`[Document Generation] LLM error for section ${section.id}:`, llmError);
          generatedSections.push({
            sectionId: section.id,
            title: section.title,
            content: userInput, // LLM 실패 시 사용자 입력 그대로 사용
          });
        }
      }
      
      // 사용 횟수 증가
      await storage.incrementDocumentTemplateUsage(state.templateId);
      
      res.json({
        success: true,
        templateId: state.templateId,
        templateName: template.name,
        sections: generatedSections,
      });
    } catch (error: any) {
      console.error('[Document Generation] Full generation error:', error);
      res.status(500).json({ error: error.message });
    }
  });
  
  // DOCX 파일 생성 및 다운로드
  app.post("/api/document-generation/export-docx", async (req, res) => {
    try {
      const { templateName, sections } = req.body;
      
      if (!templateName || !sections || !Array.isArray(sections)) {
        return res.status(400).json({ error: "템플릿 이름과 섹션 목록이 필요합니다" });
      }
      
      const { Document, Paragraph, TextRun, HeadingLevel, Packer } = await import('docx');
      
      const docChildren: any[] = [];
      
      // 문서 제목
      docChildren.push(
        new Paragraph({
          children: [
            new TextRun({
              text: templateName,
              bold: true,
              size: 32,
            }),
          ],
          heading: HeadingLevel.TITLE,
          spacing: { after: 400 },
        })
      );
      
      // 각 섹션 추가
      for (const section of sections) {
        if (!section.content && section.content !== '') continue;
        
        // 섹션 제목
        docChildren.push(
          new Paragraph({
            children: [
              new TextRun({
                text: section.title,
                bold: true,
                size: 26,
              }),
            ],
            heading: HeadingLevel.HEADING_1,
            spacing: { before: 300, after: 200 },
          })
        );
        
        // 섹션 내용 (줄바꿈 처리)
        const contentLines = (section.content || '').split('\n');
        for (const line of contentLines) {
          if (line.trim()) {
            docChildren.push(
              new Paragraph({
                children: [
                  new TextRun({
                    text: line,
                    size: 22,
                  }),
                ],
                spacing: { after: 120 },
              })
            );
          } else {
            docChildren.push(new Paragraph({ text: '' }));
          }
        }
      }
      
      const doc = new Document({
        sections: [
          {
            properties: {},
            children: docChildren,
          },
        ],
      });
      
      const buffer = await Packer.toBuffer(doc);
      
      // 파일명 생성 (한글 인코딩)
      const fileName = `${templateName}_${new Date().toISOString().slice(0, 10)}.docx`;
      const encodedFileName = encodeURIComponent(fileName);
      
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodedFileName}`);
      res.send(buffer);
    } catch (error: any) {
      console.error('[Document Generation] DOCX export error:', error);
      res.status(500).json({ error: error.message });
    }
  });

  // ============================================
  // 채팅 분석 결과 보고서 생성
  // ============================================

  app.post("/api/chat/generate-report", async (req, res) => {
    try {
      const { items, reportTitle, useAI = true } = req.body;

      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: "items 배열이 필요합니다." });
      }

      const title = (reportTitle as string) || "분석 결과 보고서";
      const now = new Date();
      const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

      const intentLabelMap: Record<string, string> = {
        statistics: '통계 분석',
        inference: '추론 분석',
        keyword_analysis: '키워드 분석',
        feature_importance: '특성 중요도 분석',
        data_quality: '데이터 품질 분석',
        sas_viya: 'SAS Viya 분석',
        general: '일반 답변',
        attachment_summary: '첨부 파일 요약',
        list_documents: '문서 목록',
        list_datasets: '데이터셋 목록',
      };

      if (!useAI) {
        // 단순 Markdown 조합 (LLM 없이)
        let md = `# ${title}\n\n`;
        md += `**생성일시**: ${dateStr} ${timeStr}\n`;
        md += `**항목 수**: ${items.length}개\n\n---\n\n`;

        items.forEach((item: any, idx: number) => {
          const label = intentLabelMap[item.intentType] || '분석';
          md += `## ${idx + 1}. ${label}\n\n`;
          if (item.question) {
            md += `**질문**: ${item.question}\n\n`;
          }
          md += `**결과**:\n\n${item.answer}\n\n---\n\n`;
        });

        return res.json({ success: true, report: md, usedAI: false });
      }

      // LLM으로 구조화된 보고서 생성
      const qaContext = items.map((item: any, idx: number) => {
        const label = intentLabelMap[item.intentType] || '분석';
        return `[항목 ${idx + 1} - ${label}]\n질문: ${item.question || '(없음)'}\n답변:\n${item.answer}`;
      }).join('\n\n---\n\n');

      const systemPrompt = `당신은 전문 데이터 분석 보고서 작성 AI입니다.
주어진 분석 결과들을 종합하여 구조화된 보고서를 Markdown 형식으로 작성합니다.
다음 지침을 따르세요:
- 보고서 제목은 주어진 제목을 사용하세요
- 각 분석 항목을 명확한 섹션으로 구분하세요
- 핵심 인사이트와 시사점을 요약하세요
- 실무자가 이해하기 쉬운 언어를 사용하세요
- 마지막에 전체 종합 결론을 작성하세요
- 분석 내용에 없는 내용을 추가하거나 추측하지 마세요`;

      const userPrompt = `보고서 제목: "${title}"
생성일시: ${dateStr} ${timeStr}
총 분석 항목: ${items.length}개

다음 분석 결과들을 바탕으로 구조화된 보고서를 작성해 주세요:

${qaContext}`;

      try {
        const { getReasoningModel } = await import('../model-selector');
        const model = await getReasoningModel();
        const reportText = await generateChat({
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.3,
          max_tokens: 3000,
        });

        res.json({ success: true, report: reportText, usedAI: true });
      } catch (llmError) {
        // LLM 실패 시 단순 Markdown 폴백
        let md = `# ${title}\n\n`;
        md += `**생성일시**: ${dateStr} ${timeStr}\n`;
        md += `**항목 수**: ${items.length}개\n\n---\n\n`;

        items.forEach((item: any, idx: number) => {
          const label = intentLabelMap[item.intentType] || '분석';
          md += `## ${idx + 1}. ${label}\n\n`;
          if (item.question) {
            md += `**질문**: ${item.question}\n\n`;
          }
          md += `**결과**:\n\n${item.answer}\n\n---\n\n`;
        });

        res.json({ success: true, report: md, usedAI: false });
      }
    } catch (error: any) {
      console.error('[Chat Report] Error:', error);
      res.status(500).json({ error: error.message || "보고서 생성에 실패했습니다." });
    }
  });

  // ============================================
  // 채팅 보고서 DOCX 다운로드
  // ============================================

  app.post("/api/chat/download-report/docx", async (req, res) => {
    try {
      const { markdown, reportTitle } = req.body;
      if (!markdown || typeof markdown !== 'string') {
        return res.status(400).json({ error: "markdown 본문이 필요합니다." });
      }

      const title = (reportTitle as string) || "분석 결과 보고서";
      const {
        Document, Paragraph, TextRun, HeadingLevel, Packer,
        AlignmentType, BorderStyle, Table, TableRow, TableCell,
        WidthType, ShadingType,
      } = await import('docx');

      const children: any[] = [];

      // Markdown 라인별 파싱 → DOCX 요소 변환
      const lines = markdown.split('\n');

      const parseBoldText = (text: string): any[] => {
        // **bold** 패턴 분리
        const parts = text.split(/(\*\*[^*]+\*\*)/g);
        return parts.map(part => {
          if (/^\*\*(.+)\*\*$/.test(part)) {
            return new TextRun({ text: part.slice(2, -2), bold: true, size: 22 });
          }
          return new TextRun({ text: part, size: 22 });
        });
      };

      let i = 0;
      while (i < lines.length) {
        const line = lines[i];

        if (/^# (.+)$/.test(line)) {
          // H1 → TITLE
          children.push(new Paragraph({
            children: [new TextRun({ text: line.slice(2).trim(), bold: true, size: 36, color: '1a3a5c' })],
            heading: HeadingLevel.TITLE,
            spacing: { before: 0, after: 300 },
          }));
        } else if (/^## (.+)$/.test(line)) {
          // H2 → HEADING_1
          children.push(new Paragraph({
            children: [new TextRun({ text: line.slice(3).trim(), bold: true, size: 28, color: '1d4ed8' })],
            heading: HeadingLevel.HEADING_1,
            spacing: { before: 400, after: 200 },
          }));
        } else if (/^### (.+)$/.test(line)) {
          // H3 → HEADING_2
          children.push(new Paragraph({
            children: [new TextRun({ text: line.slice(4).trim(), bold: true, size: 24, color: '374151' })],
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 240, after: 120 },
          }));
        } else if (/^---$/.test(line.trim())) {
          // 구분선
          children.push(new Paragraph({
            children: [new TextRun({ text: '' })],
            border: { bottom: { color: 'e5e7eb', space: 1, style: BorderStyle.SINGLE, size: 6 } },
            spacing: { before: 200, after: 200 },
          }));
        } else if (/^- (.+)$/.test(line)) {
          // 목록 항목
          children.push(new Paragraph({
            children: parseBoldText(line.slice(2).trim()),
            bullet: { level: 0 },
            spacing: { after: 80 },
          }));
        } else if (line.trim() === '') {
          // 빈 줄
          children.push(new Paragraph({ children: [new TextRun({ text: '' })], spacing: { after: 100 } }));
        } else {
          // 일반 텍스트
          children.push(new Paragraph({
            children: parseBoldText(line),
            spacing: { after: 100 },
          }));
        }
        i++;
      }

      const doc = new Document({
        creator: 'AI 빅데이터 분석 플랫폼',
        title,
        description: '채팅 분석 결과 보고서',
        styles: {
          default: {
            document: {
              run: { font: 'Malgun Gothic', size: 22 },
            },
          },
        },
        sections: [{ properties: {}, children }],
      });

      const buffer = await Packer.toBuffer(doc);

      const now = new Date();
      const ts = `${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}`;
      const fileName = `${title}_${ts}.docx`;
      const encodedFileName = encodeURIComponent(fileName);

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodedFileName}`);
      res.send(buffer);
    } catch (error: any) {
      console.error('[Chat Report DOCX] Error:', error);
      res.status(500).json({ error: error.message || "DOCX 생성에 실패했습니다." });
    }
  });

  // ============================================
  // 문서 추적관리 (Document Tracking) API
  // ============================================
  
  // 카테고리 목록 조회
}
