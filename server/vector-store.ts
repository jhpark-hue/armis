import { knowledgeDownloadUrl, loadKnowledgeScope, type KnowledgeViewer } from "./knowledge-access";
import { storage } from './storage';
import type { Embedding } from '@shared/schema';
import { generateEmbedding as ollamaGenerateEmbedding } from './ollama-client';
import { generateEmbedding as openaiGenerateEmbedding } from './openai-client';
import { knowledgeBaseCache, type SearchCacheEntry } from './search-cache';
import { routeQuery, routerStats } from './retrieval-router';
import { binaryIndexCache } from './binary-index-cache';
import { generateChat } from './ai-client';
import { getReasoningModel } from './model-selector';
import {
  buildTimeSeriesWindows,
  generateWindowSummaryText,
  computeTemporalScore,
  type TimeSeriesWindow,
} from './timeseries-rag';

// OCR bounding box 타입 (file-processor.ts와 동일)
interface OcrBoundingBox {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
}

export interface DocumentChunk {
  id: string;
  content: string;
  embedding: number[];
  metadata: {
    filename: string;
    fileType: string;
    fileUrl?: string;
    chunkIndex: number;
    totalChunks: number;
    documentId?: string;
    category?: string;
    ocrBoundingBoxes?: OcrBoundingBox[];
    elementType?: 'heading' | 'paragraph' | 'table' | 'list' | 'text';
    headingLevel?: number;
    parentHeading?: string;
    breadcrumbPath?: string;
    headingDescription?: string;
    // ─── 시계열 RAG 전용 필드 ─────────────────────────────────
    isTimeSeries?: boolean;
    temporalStart?: string;
    temporalEnd?: string;
    trendDirection?: 'up' | 'down' | 'flat';
    windowIndex?: number;
    datasetId?: string;
    valueColumn?: string;
    seasonalPeriod?: number;
  };
  similarity?: number;
}

class VectorStore {
  private indexingLocks: Map<string, Promise<void>> = new Map();
  
  // 임베딩 실패 상태 추적 (반복 로그 방지)
  private embeddingFailureLogged: boolean = false;
  private embeddingSuccessLogged: boolean = false;
  private zeroVectorCount: number = 0;
  
  async addDocuments(conversationId: string, documents: Omit<DocumentChunk, 'embedding'>[]): Promise<void> {
    // 새 인덱싱 시작 시 로그 플래그 리셋
    this.resetLoggingFlags();
    const embeddingsToInsert = [];
    
    for (const doc of documents) {
      const embedding = await this.generateEmbedding(doc.content);
      embeddingsToInsert.push({
        content: doc.content,
        embedding,
        sourceType: 'conversation',
        sourceId: conversationId,
        metadata: {
          ...doc.metadata,
          id: doc.id,
        },
      });
    }
    
    if (embeddingsToInsert.length > 0) {
      await storage.createEmbeddings(embeddingsToInsert);
      console.log(`✅ Indexed ${embeddingsToInsert.length} document chunks for conversation ${conversationId}`);
    }
  }
  
  async search(conversationId: string, query: string, topK: number = 2): Promise<DocumentChunk[]> {
    if (conversationId === "knowledge-base") return [];
    const startTime = Date.now();
    
    const queryEmbedding = await this.generateEmbedding(query);
    const isZeroVectorQuery = this.isZeroVector(queryEmbedding);
    
    // 1. Full-corpus keyword search (RESERVED SLOTS - always included)
    // 한국어 형태소 분리 개선: 조사/어미 제거 + 스톱워드 필터링
    const koreanStopwords = new Set([
      '대해', '알려줘', '설명해', '뭐야', '무엇', '무엇인지', '어떻게', '왜', '언제', '어디',
      '알려', '설명', '해줘', '줘', '주세요', '해주세요', '말해', '말해줘',
      '있는', '없는', '하는', '되는', '있다', '없다', '하다', '되다',
      '것', '거', '수', '등', '및', '그', '이', '저', '또', '더',
      '좀', '한번', '다시', '이번', '지금', '먼저', '나중',
    ]);
    const keywords = query
      .toLowerCase()
      .replace(/[은는이가을를에서의로와과도만까지/.,?!]/g, ' ')
      .split(/\s+/)
      .filter(k => k.length > 1 && !koreanStopwords.has(k));
    
    // 임베딩 없이 키워드 검색만 사용할 경우 topK 증가
    const effectiveTopK = isZeroVectorQuery ? topK * 3 : topK;
    
    const keywordResults = keywords.length > 0 
      ? await storage.searchEmbeddingsByKeyword(keywords, 'conversation', conversationId, effectiveTopK)
      : [];
    
    // 임베딩 없이 키워드 검색만 사용 중임을 로깅
    if (isZeroVectorQuery && keywordResults.length > 0) {
      console.log(`🔍 [Conv Search] Keyword-only mode: found ${keywordResults.length} results for keywords: [${keywords.slice(0, 5).join(', ')}]`);
    }
    
    // 2. Vector similarity search
    const semanticResults = await storage.searchEmbeddings(
      queryEmbedding,
      'conversation',
      conversationId,
      topK * 5
    );
    
    // 3. Reserved slots: Keyword matches ALWAYS included first
    const seenIds = new Set<string>();
    const finalResults: Array<{ embedding: Embedding; similarity: number; isKeyword: boolean }> = [];
    
    // STEP 1: Add ALL keyword matches (reserved slots) with boosted score
    for (const r of keywordResults) {
      const id = (r.metadata as any)?.id;
      if (id) {
        seenIds.add(id);
        finalResults.push({ embedding: r, similarity: 0.95, isKeyword: true });
      }
    }
    
    // STEP 2: Fill remaining slots with semantic results (deduped)
    const remainingSlots = topK - finalResults.length;
    if (remainingSlots > 0) {
      for (const r of semanticResults) {
        const id = (r.metadata as any)?.id;
        if (id && !seenIds.has(id)) {
          seenIds.add(id);
          finalResults.push({ embedding: r, similarity: r.similarity, isKeyword: false });
          if (finalResults.length >= topK) break;
        }
      }
    }
    
    if (finalResults.length === 0) {
      return [];
    }
    
    // 4. Sort by similarity (highest first) while preserving keyword priority
    finalResults.sort((a, b) => b.similarity - a.similarity);
    
    // 5. Convert to DocumentChunk format (including fileUrl and ocrBoundingBoxes for image preview)
    const chunks: DocumentChunk[] = finalResults.map(({ embedding: r, similarity, isKeyword }) => ({
      id: (r.metadata as any).id || '',
      content: r.content,
      embedding: r.embedding,
      similarity,
      metadata: {
        filename: (r.metadata as any).filename || '',
        fileType: (r.metadata as any).fileType || '',
        fileUrl: (r.metadata as any).fileUrl,
        chunkIndex: (r.metadata as any).chunkIndex || 0,
        totalChunks: (r.metadata as any).totalChunks || 0,
        documentId: (r.metadata as any).documentId,
        category: (r.metadata as any).category,
        ocrBoundingBoxes: (r.metadata as any).ocrBoundingBoxes,
      },
    }));
    
    const keywordCount = chunks.filter(c => (c.similarity || 0) >= 0.95).length;
    const semanticCount = chunks.length - keywordCount;
    
    if (keywordCount > 0) {
      console.log(`🔍 Hybrid search: ${keywordCount} keyword (reserved) + ${semanticCount} semantic matches`);
    }
    
    // 📊 검색 성능 메트릭 로깅
    const executionTime = Date.now() - startTime;
    const similarities = chunks.map(c => c.similarity || 0);
    const avgSimilarity = similarities.length > 0 
      ? similarities.reduce((a, b) => a + b, 0) / similarities.length 
      : 0;
    const maxSimilarity = similarities.length > 0 ? Math.max(...similarities) : 0;
    const minSimilarity = similarities.length > 0 ? Math.min(...similarities) : 0;

    // Fire-and-forget 로그 저장 (검색 성능에 영향 없도록 - setImmediate로 이벤트 루프에서 분리)
    setImmediate(() => {
      void storage.createSearchLog({
        conversationId,
        query,
        searchType: 'conversation',
        resultCount: chunks.length,
        topK,
        executionTimeMs: executionTime,
        keywordMatchCount: keywordCount,
        semanticMatchCount: semanticCount,
        avgSimilarityScore: avgSimilarity.toFixed(4),
        maxSimilarityScore: maxSimilarity.toFixed(4),
        minSimilarityScore: minSimilarity.toFixed(4),
        resultsMetadata: {
          similarities: similarities.map(s => parseFloat(s.toFixed(4))),
          hasKeywordMatches: keywordCount > 0,
          hasSemanticMatches: semanticCount > 0,
        },
      }).catch(err => console.error('Failed to log search metrics:', err));
    });
    
    return chunks;
  }
  
  async clearConversation(conversationId: string): Promise<void> {
    const count = await storage.deleteEmbeddingsBySource('conversation', conversationId);
    if (count > 0) {
      console.log(`🗑️ Cleared ${count} embeddings from conversation ${conversationId}`);
    }
  }
  
  async hasDocuments(conversationId: string): Promise<boolean> {
    const count = await storage.getEmbeddingsCount('conversation', conversationId);
    return count > 0;
  }
  
  async getAttachmentFilenames(conversationId: string): Promise<string[]> {
    const filenames = await storage.getEmbeddingFilenames('conversation', conversationId);
    return filenames;
  }
  
  private keywordSearch(documents: DocumentChunk[], query: string): DocumentChunk[] {
    const lowerQuery = query.toLowerCase();
    const keywords = lowerQuery.split(/\s+/).filter(k => k.length > 1);
    
    const matches = documents.filter(doc => {
      const content = doc.content.toLowerCase();
      return keywords.some(keyword => content.includes(keyword));
    });
    
    return matches;
  }
  
  private async generateEmbedding(text: string): Promise<number[]> {
    // 1차: Ollama 임베딩 시도 (768차원 - nomic-embed-text)
    const ollamaEmbedding = await ollamaGenerateEmbedding(text);
    if (ollamaEmbedding) {
      // 성공 로그는 첫 번째만
      if (!this.embeddingSuccessLogged) {
        console.log('[VectorStore] ✅ Using Ollama embedding (768-dim)');
        this.embeddingSuccessLogged = true;
      }
      return ollamaEmbedding;
    }
    
    // 2차: OpenAI 임베딩 폴백 (1536차원 - text-embedding-3-small)
    // 첫 번째 실패 시에만 로그 출력
    if (!this.embeddingFailureLogged) {
      console.log('[VectorStore] Ollama embedding failed, trying OpenAI fallback...');
    }
    const openaiEmbedding = await openaiGenerateEmbedding(text);
    if (openaiEmbedding) {
      if (!this.embeddingSuccessLogged) {
        console.log('[VectorStore] ✅ Using OpenAI embedding (1536-dim)');
        this.embeddingSuccessLogged = true;
      }
      return openaiEmbedding;
    }
    
    // 3차: 제로 벡터로 폴백 (키워드 검색만 사용)
    this.zeroVectorCount++;
    // 첫 번째 실패 시에만 상세 로그 출력
    if (!this.embeddingFailureLogged) {
      console.log('[VectorStore] ⚠️ No embedding available, using zero vector (keyword-only search)');
      console.log('[VectorStore] 💡 다운로드: ./scripts/pull-ollama-models.sh 또는 ollama pull nomic-embed-text:latest');
      this.embeddingFailureLogged = true;
    }
    // 768차원 제로 벡터 반환 - 시맨틱 검색은 불가하지만 키워드 검색은 가능
    return new Array(768).fill(0);
  }
  
  // 임베딩 통계 로그 출력 (인덱싱 완료 후 호출)
  logEmbeddingStats(): void {
    if (this.zeroVectorCount > 0) {
      console.log(`[VectorStore] 📊 임베딩 통계: ${this.zeroVectorCount}개 청크가 키워드 전용 모드로 처리됨`);
    }
    // 카운터 리셋
    this.zeroVectorCount = 0;
  }
  
  // 로깅 플래그 리셋 (새 인덱싱/검색 시작 시 호출)
  resetLoggingFlags(): void {
    this.embeddingFailureLogged = false;
    this.embeddingSuccessLogged = false;
    this.zeroVectorCount = 0;
  }
  
  private isZeroVector(embedding: number[]): boolean {
    return embedding.every(v => v === 0);
  }
  
  private knowledgeBaseRevision = 0;

  async addKnowledgeBaseDocuments(documents: Omit<DocumentChunk, 'embedding'>[], documentId: string): Promise<void> {
    const lockKey = `kb-${documentId}`;
    
    if (this.indexingLocks.has(lockKey)) {
      console.log(`⏳ Indexing already in progress for document ${documentId}, waiting...`);
      await this.indexingLocks.get(lockKey);
      return;
    }
    
    const indexingPromise = this._performKnowledgeBaseIndexing(documents, documentId);
    this.indexingLocks.set(lockKey, indexingPromise);
    
    try {
      await indexingPromise;
    } finally {
      this.indexingLocks.delete(lockKey);
      this.knowledgeBaseRevision++;
      knowledgeBaseCache.clear();
    }
  }
  
  /**
   * 헤딩 청크에 대한 AI 설명 생성 (문서 1 기반)
   * 헤딩은 짧아 임베딩 품질이 낮으므로 LLM으로 섹션 요약 생성
   */
  private async generateHeadingDescription(headingText: string, breadcrumbPath?: string): Promise<string> {
    try {
      const context = breadcrumbPath ? `(문서 경로: ${breadcrumbPath})` : '';
      const model = await getReasoningModel();
      const description = await generateChat({
        model,
        messages: [
          {
            role: 'system' as const,
            content: '당신은 문서 구조 분석 전문가입니다. 헤딩 텍스트를 보고 해당 섹션이 다루는 내용을 2~3문장으로 간결하게 설명하세요. 설명만 출력하고 다른 말은 하지 마세요.',
          },
          {
            role: 'user' as const,
            content: `다음 문서 헤딩 ${context}이 다루는 내용을 2~3문장으로 설명하세요:\n\n"${headingText}"`,
          },
        ],
        temperature: 0.3,
        max_tokens: 150,
      });
      if (description && description.trim().length > 20) {
        return description.trim();
      }
    } catch (err) {
      console.debug(`[VectorStore] Heading description generation failed (ignored):`, (err as Error).message);
    }
    return headingText;
  }

  private async _performKnowledgeBaseIndexing(documents: Omit<DocumentChunk, 'embedding'>[], documentId: string): Promise<void> {
    // 새 인덱싱 시작 시 로그 플래그 리셋
    this.resetLoggingFlags();
    const embeddingsToInsert = [];
    let headingDescCount = 0;
    
    for (const doc of documents) {
      const isHeading = doc.metadata.elementType === 'heading';

      // 헤딩 청크: AI 설명을 생성하여 임베딩 소스로 사용 (헤딩 단독 임베딩은 품질 낮음)
      let textToEmbed = doc.content;
      let headingDescription: string | undefined;
      if (isHeading) {
        headingDescription = await this.generateHeadingDescription(doc.content, doc.metadata.breadcrumbPath);
        if (headingDescription !== doc.content) {
          textToEmbed = `${doc.content}\n\n${headingDescription}`;
          headingDescCount++;
        }
      }

      const embedding = await this.generateEmbedding(textToEmbed);
      const embeddingData = {
        content: doc.content,
        embedding,
        sourceType: 'knowledge_base',
        sourceId: documentId,
        metadata: {
          ...doc.metadata,
          id: doc.id,
          ...(headingDescription ? { headingDescription } : {}),
        },
      };
      embeddingsToInsert.push(embeddingData);
      
    }

    if (await storage.replaceKnowledgeEmbeddings(documentId, embeddingsToInsert)) {
      binaryIndexCache.removeBySource("knowledge_base", documentId);
      for (const chunk of embeddingsToInsert) {
        if (!this.isZeroVector(chunk.embedding)) {
          binaryIndexCache.addToCache(chunk.metadata.id, chunk.embedding, "knowledge_base", documentId);
        }
      }
      console.log(`✅ Indexed ${embeddingsToInsert.length} Knowledge Base chunks for document ${documentId}${headingDescCount > 0 ? ` (${headingDescCount} heading descriptions generated)` : ''}`);
    }
  }
  
  async searchKnowledgeBase(query: string, topK: number = 5, viewer: KnowledgeViewer = false): Promise<DocumentChunk[]> {
    const startTime = Date.now();
    
    // 검색 전략 라우팅
    const routingDecision = routeQuery(query);
    routerStats.record(routingDecision);
    const effectiveTopK = Math.min(Math.max(1, Math.trunc(topK)), routingDecision.config.topK);
    const revision = this.knowledgeBaseRevision;
    const scope = await loadKnowledgeScope(viewer);
    if (scope.ids.length === 0) return [];
    
    // 캐시 확인 (라우팅 결과 포함)
    const cacheParams = { topK: effectiveTopK, strategy: routingDecision.strategy };
    const cachedResult = knowledgeBaseCache.get(query, scope.key, cacheParams);
    if (cachedResult) {
      console.log(`⚡ Cache hit for KB search: "${query.substring(0, 40)}..." (strategy: ${routingDecision.strategy})`);
      return cachedResult.documents.map(doc => ({
        id: doc.id,
        content: doc.content,
        embedding: doc.embedding || [],
        similarity: doc.similarity,
        metadata: doc.metadata,
      }));
    }
    
    const queryEmbedding = await this.generateEmbedding(query);
    const isZeroVectorQuery = this.isZeroVector(queryEmbedding);
    
    const stopwords = new Set([
      "대해", "알려줘", "알려주세요", "답하세요", "무엇", "무엇인가요", "몇", "어떻게",
      "어디", "언제", "있는", "하는", "되는", "수", "말해줘", "기재된", "명시된", "전체", "무슨",
    ]);
    const keywords = [...new Set((query.toLowerCase().replace(/\byyyy[-./]mm[-./]dd\b/g, " ").match(/[\p{L}\p{N}]+/gu) ?? [])
      .filter((word) => !stopwords.has(word))
      .map((word) => word.replace(/^([가-힣]{2,}?)(?:되었나요|됐나요|했나요|하나요|되나요|으로부터|로부터|까지|에서|으로|에게|인가요|은|는|이|가|을|를|의|와|과|에)$/, "$1"))
      .filter((word) => word.length > 1 && !stopwords.has(word)))].slice(0, 24);

    // Prefer canonical labels used in source documents for these question forms.
    const preferredPhrases = [
      ...(/설립(?:일|\s*연도)|설립.*(?:언제|일자|날짜)|언제.*설립/.test(query) ? ["설립일자", "설립일", "설립 일자", "설립 일"] : []),
      ...(/그래프\s*(?:데이터\s*베이스|db)|\bgraph\s*(?:database|db)\b/i.test(query)
        ? ["graph db", "graph database", "그래프 데이터베이스", "그래프데이터베이스"] : []),
    ];

    const candidateLimit = Math.max(20, effectiveTopK * 5);
    const [keywordResults, semanticResults] = await Promise.all([
      keywords.length ? storage.searchEmbeddingsByKeyword(keywords, "knowledge_base", undefined, candidateLimit, scope.ids, preferredPhrases) : [],
      isZeroVectorQuery ? [] : storage.searchEmbeddings(queryEmbedding, "knowledge_base", undefined, candidateLimit, scope.ids),
    ]);

    // Fuse candidate ranks without treating a keyword hit as a fixed cosine score.
    const candidates = new Map<string, { embedding: Embedding; rankScore: number; similarity: number; isKeyword: boolean }>();
    semanticResults.forEach((embedding, index) => {
      candidates.set(embedding.id, { embedding, rankScore: 0.6 / (10 + index), similarity: embedding.similarity, isKeyword: false });
    });
    keywordResults.forEach((embedding, index) => {
      const previous = candidates.get(embedding.id);
      candidates.set(embedding.id, {
        embedding,
        rankScore: (previous?.rankScore ?? 0) + 2 / (4 + index),
        similarity: previous?.similarity ?? 0.45,
        isKeyword: true,
      });
    });

    const finalResults = [...candidates.values()].sort((a, b) => b.rankScore - a.rankScore).slice(0, effectiveTopK);
    if (!finalResults.length) return [];

    // 5. Convert to DocumentChunk format (including fileUrl and ocrBoundingBoxes for image preview)
    const chunks: DocumentChunk[] = finalResults.map(({ embedding: r, similarity }) => ({
      id: (r.metadata as any).id || '',
      content: r.content,
      embedding: r.embedding,
      similarity,
      metadata: {
        filename: (r.metadata as any).filename || '',
        fileType: (r.metadata as any).fileType || '',
        fileUrl: knowledgeDownloadUrl(r.sourceId),
        chunkIndex: (r.metadata as any).chunkIndex || 0,
        totalChunks: (r.metadata as any).totalChunks || 0,
        documentId: r.sourceId,
        category: (r.metadata as any).category,
        ocrBoundingBoxes: (r.metadata as any).ocrBoundingBoxes,
      },
    }));
    
    const keywordCount = finalResults.filter((result) => result.isKeyword).length;
    const semanticCount = chunks.length - keywordCount;
    
    if (keywordCount > 0) {
      console.log(`🔍 KB hybrid search: ${keywordCount} keyword + ${semanticCount} semantic matches`);
    }
    
    // 📊 검색 성능 메트릭 로깅
    const executionTime = Date.now() - startTime;
    const similarities = chunks.map(c => c.similarity || 0);
    const avgSimilarity = similarities.length > 0 
      ? similarities.reduce((a, b) => a + b, 0) / similarities.length 
      : 0;
    const maxSimilarity = similarities.length > 0 ? Math.max(...similarities) : 0;
    const minSimilarity = similarities.length > 0 ? Math.min(...similarities) : 0;

    // Fire-and-forget 로그 저장 (검색 성능에 영향 없도록 - setImmediate로 이벤트 루프에서 분리)
    setImmediate(() => {
      void storage.createSearchLog({
        conversationId: null,
        query,
        searchType: 'knowledge_base',
        resultCount: chunks.length,
        topK,
        executionTimeMs: executionTime,
        keywordMatchCount: keywordCount,
        semanticMatchCount: semanticCount,
        avgSimilarityScore: avgSimilarity.toFixed(4),
        maxSimilarityScore: maxSimilarity.toFixed(4),
        minSimilarityScore: minSimilarity.toFixed(4),
        resultsMetadata: {
          similarities: similarities.map(s => parseFloat(s.toFixed(4))),
          hasKeywordMatches: keywordCount > 0,
          hasSemanticMatches: semanticCount > 0,
          searchMode: isZeroVectorQuery ? "keyword_only" : "hybrid",
        },
      }).catch(err => console.error('Failed to log KB search metrics:', err));
    });
    
    // 결과 캐싱 (라우팅 파라미터 포함, 임베딩 보존)
    if ((await loadKnowledgeScope(viewer)).key !== scope.key) return [];
    if (chunks.length > 0 && revision === this.knowledgeBaseRevision) {
      const cacheParamsForSet = { topK: effectiveTopK, strategy: routingDecision.strategy };
      knowledgeBaseCache.set(query, {
        documents: chunks.map(c => ({
          id: c.id,
          content: c.content,
          similarity: c.similarity || 0,
          metadata: c.metadata,
          embedding: c.embedding,
        })),
        timestamp: Date.now(),
      }, scope.key, cacheParamsForSet);
    }
    
    return chunks;
  }
  
  async removeKnowledgeBaseDocument(documentId: string): Promise<void> {
    const count = await storage.deleteEmbeddingsBySource('knowledge_base', documentId);
    // Binary Index Cache에서도 제거
    binaryIndexCache.removeBySource('knowledge_base', documentId);
    this.knowledgeBaseRevision++;
    knowledgeBaseCache.clear();
    if (count > 0) {
      console.log(`🗑️ Removed ${count} Knowledge Base embeddings for document ${documentId}`);
    }
  }
  
  async getKnowledgeBaseStats(): Promise<{ totalDocuments: number }> {
    const count = await storage.getEmbeddingsCount('knowledge_base');
    return { totalDocuments: count };
  }
  
  /**
   * 양자화 인덱스 초기화 (서버 시작 시 호출)
   */
  async initializeQuantizedIndex(): Promise<void> {
    await binaryIndexCache.initialize();
  }
  
  /**
   * 양자화 검색 통계 조회
   */
  getQuantizationStats() {
    return binaryIndexCache.getStats();
  }
  
  /**
   * 양자화 인덱스 메모리 사용량 조회
   */
  getQuantizationMemoryUsage() {
    return binaryIndexCache.getMemoryUsage();
  }
  
  /**
   * 양자화 인덱스 갱신
   */
  async refreshQuantizedIndex(): Promise<void> {
    await binaryIndexCache.refresh();
  }
  
  // ============================================
  // 문서 템플릿 지식베이스 메서드
  // (embeddings 테이블 기반 - 기존 파이프라인 활용)
  // ============================================
  
  async addDocumentTemplateKnowledge(
    templateId: string,
    sectionId: string,
    documents: Array<{
      content: string;
      chunkIndex: number;
      metadata?: Record<string, any>;
    }>
  ): Promise<void> {
    const sourceId = `${templateId}:${sectionId}`;
    const lockKey = `doc-template-${sourceId}`;
    
    if (this.indexingLocks.has(lockKey)) {
      console.log(`⏳ Indexing already in progress for template ${templateId} section ${sectionId}, waiting...`);
      await this.indexingLocks.get(lockKey);
      return;
    }
    
    const indexingPromise = this._performDocumentTemplateIndexing(templateId, sectionId, documents);
    this.indexingLocks.set(lockKey, indexingPromise);
    
    try {
      await indexingPromise;
    } finally {
      this.indexingLocks.delete(lockKey);
    }
  }
  
  private async _performDocumentTemplateIndexing(
    templateId: string,
    sectionId: string,
    documents: Array<{
      content: string;
      chunkIndex: number;
      metadata?: Record<string, any>;
    }>
  ): Promise<void> {
    this.resetLoggingFlags();
    const sourceId = `${templateId}:${sectionId}`;
    
    // 기존 섹션 임베딩 삭제 (재인덱싱 시 중복 방지)
    await storage.deleteEmbeddingsBySource('document_template', sourceId);
    
    const embeddingsToInsert = [];
    
    for (const doc of documents) {
      const embedding = await this.generateEmbedding(doc.content);
      const embeddingData = {
        content: doc.content,
        embedding,
        sourceType: 'document_template',
        sourceId,
        metadata: {
          templateId,
          sectionId,
          chunkIndex: doc.chunkIndex,
          ...doc.metadata,
        },
      };
      embeddingsToInsert.push(embeddingData);
    }
    
    if (embeddingsToInsert.length > 0) {
      await storage.createEmbeddings(embeddingsToInsert);
      console.log(`✅ Indexed ${embeddingsToInsert.length} document template chunks for template ${templateId}, section ${sectionId}`);
    }
  }
  
  async searchDocumentTemplateKnowledge(
    templateId: string,
    sectionId: string | undefined,
    query: string,
    topK: number = 5
  ): Promise<Array<{
    content: string;
    similarity: number;
    chunkIndex: number;
    metadata?: Record<string, any>;
  }>> {
    const queryEmbedding = await this.generateEmbedding(query);
    const isZeroVectorQuery = this.isZeroVector(queryEmbedding);
    
    // 한국어 형태소 분리 개선: 조사/어미 제거 (기존 KB 검색 패턴과 동일)
    const keywords = query
      .toLowerCase()
      .replace(/[은는이가을를에서의로와과도만까지/.,?!]/g, ' ')
      .split(/\s+/)
      .filter(k => k.length > 1);
    
    // sourceId 결정 (섹션별 또는 템플릿 전체)
    const sourceId = sectionId ? `${templateId}:${sectionId}` : undefined;
    
    // 임베딩 없이 키워드 검색만 사용할 경우 키워드 조회 수 증가 (KB 검색 패턴과 동일)
    // adjustedTopK: 키워드 검색용, topK: 최종 결과 크기
    const adjustedTopK = isZeroVectorQuery ? topK * 3 : topK;
    
    // 1. 키워드 검색 (Reserved Slots - 모든 키워드 결과 포함)
    const keywordResults = keywords.length > 0
      ? await storage.searchEmbeddingsByKeyword(
          keywords,
          'document_template',
          sourceId,
          adjustedTopK  // 키워드 검색에만 스케일링 적용
        )
      : [];
    
    if (isZeroVectorQuery && keywordResults.length > 0) {
      console.log(`🔍 [Doc Template Search] Keyword-only mode: found ${keywordResults.length} results`);
    }
    
    // 2. 시맨틱 검색
    let semanticResults: Array<Embedding & { similarity: number }> = [];
    if (!isZeroVectorQuery) {
      semanticResults = await storage.searchEmbeddings(
        queryEmbedding,
        'document_template',
        sourceId,
        topK * 5  // KB 검색과 동일하게 5배
      );
    }
    
    // 3. Reserved Slots 방식 병합 (기존 KB 검색 패턴과 동일)
    // STEP 1: 모든 키워드 결과를 먼저 추가 (reserved slots) with boosted score
    const seenIds = new Set<string>();
    const finalResults: Array<{
      content: string;
      similarity: number;
      chunkIndex: number;
      metadata?: Record<string, any>;
    }> = [];
    
    for (const result of keywordResults) {
      const meta = result.metadata as Record<string, any> | null;
      // 템플릿 필터링 (sourceId 없을 때)
      if (!sectionId && meta?.templateId !== templateId) continue;
      
      seenIds.add(result.id);
      finalResults.push({
        content: result.content,
        similarity: 0.95,
        chunkIndex: meta?.chunkIndex ?? 0,
        metadata: meta || undefined,
      });
    }
    
    // STEP 2: 남은 슬롯만큼 시맨틱 결과 추가 (중복 제거)
    // topK 기준으로 남은 슬롯 계산 (KB 패턴과 동일)
    const remainingSlots = topK - finalResults.length;
    if (remainingSlots > 0) {
      for (const result of semanticResults) {
        if (seenIds.has(result.id)) continue;
        
        const meta = result.metadata as Record<string, any> | null;
        // 템플릿 필터링 (sourceId 없을 때)
        if (!sectionId && meta?.templateId !== templateId) continue;
        
        seenIds.add(result.id);
        finalResults.push({
          content: result.content,
          similarity: result.similarity,
          chunkIndex: meta?.chunkIndex ?? 0,
          metadata: meta || undefined,
        });
        
        if (finalResults.length >= topK) break;
      }
    }
    
    if (finalResults.length === 0) {
      console.log(`⚠️ No knowledge found for template ${templateId}, section ${sectionId || 'all'}`);
      return [];
    }
    
    // 4. 유사도 기준 정렬 (키워드 우선순위 유지)
    finalResults.sort((a, b) => b.similarity - a.similarity);
    
    console.log(`🔍 Found ${finalResults.length} relevant chunks for template ${templateId}, section ${sectionId || 'all'}`);
    return finalResults;
  }
  
  // ═══════════════════════════════════════════════════════════════════════════
  // T001: 시계열 슬라이딩 윈도우 인덱서
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * DuckDB 테이블의 시계열 데이터를 슬라이딩 윈도우로 분할하여 지식 기반에 인덱싱
   * 날짜 컬럼 미감지 시 자동 건너뜀
   */
  async addTimeSeriesWindows(
    tableName: string,
    datasetId: string,
    datasetName: string,
    columnTypes: Record<string, string>,
  ): Promise<number> {
    const lockKey = `ts-${datasetId}`;
    if (this.indexingLocks.has(lockKey)) {
      await this.indexingLocks.get(lockKey);
      return 0;
    }

    let resolvePromise!: () => void;
    const lockPromise = new Promise<void>(r => { resolvePromise = r; });
    this.indexingLocks.set(lockKey, lockPromise);

    let indexedCount = 0;
    try {
      const windows = await buildTimeSeriesWindows(
        tableName, datasetId, datasetName, columnTypes,
      );
      if (windows.length === 0) return 0;

      // 기존 시계열 임베딩 삭제 후 재생성 (중복 방지)
      await storage.deleteEmbeddingsBySource('time_series', datasetId);

      const toInsert: any[] = [];
      for (const w of windows) {
        const summaryText = generateWindowSummaryText(w);
        const embedding   = await this.generateEmbedding(summaryText);
        const chunkId     = `ts-${datasetId}-w${w.windowIndex}`;

        toInsert.push({
          content: summaryText,
          embedding,
          sourceType: 'time_series',
          sourceId: datasetId,
          metadata: {
            id: chunkId,
            filename: datasetName,
            fileType: 'timeseries',
            chunkIndex: w.windowIndex,
            totalChunks: windows.length,
            documentId: datasetId,
            isTimeSeries: true,
            temporalStart: w.startDate,
            temporalEnd: w.endDate,
            trendDirection: w.stats.trend,
            windowIndex: w.windowIndex,
            datasetId: w.datasetId,
            valueColumn: w.valueColumn,
            seasonalPeriod: w.seasonalPeriod,
          },
        });
      }

      if (toInsert.length > 0) {
        await storage.createEmbeddings(toInsert);
        indexedCount = toInsert.length;
        console.log(`✅ [TS-RAG] ${datasetName}: ${indexedCount}개 윈도우 임베딩 완료 (datasetId=${datasetId})`);
      }
    } catch (err) {
      console.warn(`[TS-RAG] addTimeSeriesWindows 오류:`, err);
    } finally {
      this.indexingLocks.delete(lockKey);
      resolvePromise();
    }
    return indexedCount;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // T002: 시간 인식 검색 (α·유사도 + β·최신성 + γ·계절성)
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * 시계열 패턴 검색
   * @param query       자연어 쿼리
   * @param topK        반환 개수
   * @param targetMonth 계절성 점수 기준 월 (1~12, undefined=0.5 고정)
   * @param datasetId   특정 데이터셋만 검색할 경우 지정
   */
  async searchTimeSeriesPatterns(
    query: string,
    topK = 5,
    targetMonth?: number,
    datasetId?: string,
  ): Promise<DocumentChunk[]> {
    const queryEmbedding = await this.generateEmbedding(query);

    // time_series sourceType으로 벡터 검색
    const rawResults = await storage.searchEmbeddings(
      queryEmbedding,
      'time_series',
      datasetId,   // sourceId 필터 (undefined=전체)
      topK * 10,
    );

    if (rawResults.length === 0) return [];

    // 전체 기간 범위 계산 (최신성 점수 기준)
    const allDates = rawResults
      .flatMap(r => {
        const m = r.metadata as any;
        return [m?.temporalStart, m?.temporalEnd].filter(Boolean);
      })
      .map(d => Date.parse(String(d)))
      .filter(d => !isNaN(d));

    const earliestDate = allDates.length > 0
      ? new Date(Math.min(...allDates)).toISOString().split('T')[0]
      : '1970-01-01';
    const latestDate = allDates.length > 0
      ? new Date(Math.max(...allDates)).toISOString().split('T')[0]
      : new Date().toISOString().split('T')[0];

    // 시간 인식 점수 계산 및 재정렬
    const scored = rawResults.map(r => {
      const meta = r.metadata as any;
      const temporalScore = computeTemporalScore(
        r.similarity ?? 0,
        meta?.temporalEnd   ?? '',
        earliestDate,
        latestDate,
        targetMonth,
      );
      return { r, temporalScore };
    });

    scored.sort((a, b) => b.temporalScore - a.temporalScore);

    return scored.slice(0, topK).map(({ r, temporalScore }) => {
      const meta = r.metadata as any;
      return {
        id: meta?.id || r.id,
        content: r.content,
        embedding: r.embedding,
        similarity: temporalScore,
        metadata: {
          filename: meta?.filename || '',
          fileType: meta?.fileType || 'timeseries',
          chunkIndex: meta?.chunkIndex ?? 0,
          totalChunks: meta?.totalChunks ?? 0,
          documentId: meta?.documentId,
          isTimeSeries: true,
          temporalStart: meta?.temporalStart,
          temporalEnd: meta?.temporalEnd,
          trendDirection: meta?.trendDirection,
          windowIndex: meta?.windowIndex,
          datasetId: meta?.datasetId,
          valueColumn: meta?.valueColumn,
          seasonalPeriod: meta?.seasonalPeriod,
        },
      };
    });
  }

  async deleteDocumentTemplateKnowledge(templateId: string, sectionId?: string): Promise<number> {
    if (sectionId) {
      const sourceId = `${templateId}:${sectionId}`;
      const deletedCount = await storage.deleteEmbeddingsBySource('document_template', sourceId);
      console.log(`🗑️ Deleted ${deletedCount} knowledge chunks for template ${templateId}, section ${sectionId}`);
      return deletedCount;
    }
    
    // 템플릿 전체 삭제: 해당 템플릿의 모든 섹션 sourceId 수집 후 일괄 삭제
    const allEmbeddings = await storage.getAllEmbeddings('document_template');
    const uniqueSourceIds = new Set<string>();
    
    for (const emb of allEmbeddings) {
      const meta = emb.metadata as Record<string, any> | null;
      if (meta?.templateId === templateId) {
        uniqueSourceIds.add(emb.sourceId);
      }
    }
    
    let totalDeleted = 0;
    for (const srcId of uniqueSourceIds) {
      const count = await storage.deleteEmbeddingsBySource('document_template', srcId);
      totalDeleted += count;
    }
    
    console.log(`🗑️ Deleted ${totalDeleted} knowledge entries across ${uniqueSourceIds.size} sections for template ${templateId}`);
    return totalDeleted;
  }
  
  private cosineSimilarity(a: number[], b: number[]): number {
    let dotProduct = 0;
    let normA = 0;
    let normB = 0;
    
    for (let i = 0; i < a.length; i++) {
      dotProduct += a[i] * b[i];
      normA += a[i] * a[i];
      normB += b[i] * b[i];
    }
    
    return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
  }
}

export const vectorStore = new VectorStore();
