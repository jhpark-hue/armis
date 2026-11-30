/**
 * Binary Index Cache System
 * 
 * 대규모 임베딩 검색을 위한 메모리 내 Binary/Int8 인덱스 캐시
 * - 서버 시작 시 DB에서 임베딩 로드하여 양자화
 * - 새 임베딩 추가 시 자동으로 캐시 업데이트
 * - Two-stage 검색 지원: Binary → Int8 Rescoring
 */

import { embeddingQuantizer, type QuantizationStats } from './embedding-quantization';
import { storage } from './storage';

interface CacheStats extends QuantizationStats {
  knowledgeBaseCount: number;
  conversationCount: number;
  datasetCount: number;
  cacheHitRate: number;
  lastSyncTime: Date | null;
  isInitialized: boolean;
}

interface SearchOptions {
  sourceType?: 'knowledge_base' | 'conversation' | 'dataset' | 'all';
  sourceId?: string;
  topK?: number;
  useQuantized?: boolean;
  oversamplingFactor?: number;
}

class BinaryIndexCache {
  private isInitialized: boolean = false;
  private initPromise: Promise<void> | null = null;
  private lastSyncTime: Date | null = null;
  
  private sourceTypeIndex: Map<string, Set<string>> = new Map();
  private sourceIdIndex: Map<string, Set<string>> = new Map();
  private embeddingMetadata: Map<string, { sourceType: string; sourceId: string }> = new Map();
  
  private cacheHits: number = 0;
  private cacheMisses: number = 0;
  
  // 양자화 캐시는 실제 임베딩(비제로)이 충분할 때만 활성화
  // Ollama/임베딩 모델 없이는 모든 벡터가 0이므로 캐시 불필요
  private quantizationThreshold: number = 100000;
  private batchSize: number = 50;
  
  /**
   * 캐시 초기화 (서버 시작 시 호출)
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) return;
    if (this.initPromise) return this.initPromise;
    
    this.initPromise = this._doInitialize();
    await this.initPromise;
  }
  
  private async _doInitialize(): Promise<void> {
    try {
      console.log('🔧 [BinaryIndexCache] Initializing quantized index cache...');
      const startTime = Date.now();
      
      // 전체 임베딩 수 확인 (threshold 미만이면 스킵)
      const totalCount = await storage.getEmbeddingsCount();
      if (totalCount < this.quantizationThreshold) {
        console.log(`ℹ️ [BinaryIndexCache] Skipping (${totalCount} embeddings < ${this.quantizationThreshold} threshold)`);
        this.isInitialized = true;
        this.lastSyncTime = new Date();
        return;
      }

      // 실제 유효 임베딩(비제로) 수 확인 - DB 레벨에서 처리
      const nonZeroCount = await storage.getNonZeroEmbeddingsCount();
      if (nonZeroCount < this.quantizationThreshold) {
        console.log(`ℹ️ [BinaryIndexCache] Skipping (${nonZeroCount} non-zero embeddings < ${this.quantizationThreshold} threshold)`);
        this.isInitialized = true;
        this.lastSyncTime = new Date();
        return;
      }
      
      await this.syncFromDatabase(totalCount);
      
      const elapsed = Date.now() - startTime;
      const stats = embeddingQuantizer.getStats();
      const memory = embeddingQuantizer.getMemoryUsage();
      
      console.log(`✅ [BinaryIndexCache] Initialized in ${elapsed}ms`);
      console.log(`   📊 Indexed: ${stats.totalEmbeddings} embeddings`);
      console.log(`   💾 Memory: Binary ${this.formatBytes(memory.binaryBytes)} + Int8 ${this.formatBytes(memory.int8Bytes)}`);
      console.log(`   📉 Savings: ${memory.savingsPercent.toFixed(1)}% vs fp32`);
      
      this.isInitialized = true;
      this.lastSyncTime = new Date();
    } catch (error) {
      console.error('❌ [BinaryIndexCache] Initialization failed:', error);
      this.isInitialized = true;
    }
  }
  
  /**
   * DB에서 임베딩을 배치 단위로 로드하여 캐시에 저장 (OOM 방지)
   */
  private async syncFromDatabase(totalCount?: number): Promise<void> {
    embeddingQuantizer.clear();
    this.sourceTypeIndex.clear();
    this.sourceIdIndex.clear();
    this.embeddingMetadata.clear();

    const count = totalCount ?? await storage.getEmbeddingsCount();
    let offset = 0;
    let indexed = 0;
    let processed = 0;

    while (offset < count) {
      const batch = await storage.getAllEmbeddingsBatch(offset, this.batchSize);
      if (batch.length === 0) break;

      for (const emb of batch) {
        processed++;
        if (emb.embedding && Array.isArray(emb.embedding) && emb.embedding.length > 0) {
          const isZeroVector = emb.embedding.every((v: number) => v === 0);
          if (!isZeroVector) {
            this.addToCache(emb.id, emb.embedding as number[], emb.sourceType, emb.sourceId);
            indexed++;
          }
        }
      }

      offset += this.batchSize;

      // GC 기회 확보를 위해 짧은 비동기 중단
      await new Promise(resolve => setImmediate(resolve));
    }

    console.log(`   📚 Synced ${indexed}/${processed} valid embeddings from DB (batches of ${this.batchSize})`);
  }
  
  /**
   * 캐시에 임베딩 추가
   */
  addToCache(id: string, embedding: number[], sourceType: string, sourceId: string): void {
    embeddingQuantizer.indexEmbedding(id, embedding);
    
    if (!this.sourceTypeIndex.has(sourceType)) {
      this.sourceTypeIndex.set(sourceType, new Set());
    }
    this.sourceTypeIndex.get(sourceType)!.add(id);
    
    if (!this.sourceIdIndex.has(sourceId)) {
      this.sourceIdIndex.set(sourceId, new Set());
    }
    this.sourceIdIndex.get(sourceId)!.add(id);
    
    this.embeddingMetadata.set(id, { sourceType, sourceId });
  }
  
  /**
   * 캐시에서 임베딩 제거
   */
  removeFromCache(id: string): boolean {
    const metadata = this.embeddingMetadata.get(id);
    if (!metadata) return false;
    
    embeddingQuantizer.removeEmbedding(id);
    
    this.sourceTypeIndex.get(metadata.sourceType)?.delete(id);
    this.sourceIdIndex.get(metadata.sourceId)?.delete(id);
    this.embeddingMetadata.delete(id);
    
    return true;
  }
  
  /**
   * 소스별 임베딩 제거
   */
  removeBySource(sourceType: string, sourceId: string): number {
    const ids = this.sourceIdIndex.get(sourceId);
    if (!ids) return 0;
    
    let removed = 0;
    for (const id of ids) {
      const metadata = this.embeddingMetadata.get(id);
      if (metadata?.sourceType === sourceType) {
        if (this.removeFromCache(id)) {
          removed++;
        }
      }
    }
    
    return removed;
  }
  
  /**
   * Two-Stage 검색 (Binary + Int8)
   */
  search(
    queryEmbedding: number[],
    options: SearchOptions = {}
  ): Array<{ id: string; score: number; sourceType: string; sourceId: string }> {
    const {
      sourceType = 'all',
      sourceId,
      topK = 10,
      useQuantized = true,
      oversamplingFactor = 10,
    } = options;
    
    if (!this.shouldUseQuantized(useQuantized)) {
      this.cacheMisses++;
      return [];
    }
    
    this.cacheHits++;
    
    let candidateIds: Set<string> | null = null;
    
    if (sourceType !== 'all') {
      candidateIds = this.sourceTypeIndex.get(sourceType) || new Set();
    }
    
    if (sourceId) {
      const sourceIds = this.sourceIdIndex.get(sourceId) || new Set();
      if (candidateIds) {
        candidateIds = new Set([...candidateIds].filter(id => sourceIds.has(id)));
      } else {
        candidateIds = sourceIds;
      }
    }
    
    if (candidateIds && candidateIds.size === 0) {
      return [];
    }
    
    // candidateIds를 twoStageSearch에 전달하여 사전 필터링
    const rawResults = embeddingQuantizer.twoStageSearch(
      queryEmbedding,
      topK,
      oversamplingFactor,
      candidateIds || undefined
    );
    
    const results = rawResults
      .slice(0, topK)
      .map(r => {
        const metadata = this.embeddingMetadata.get(r.id);
        return {
          id: r.id,
          score: r.score,
          sourceType: metadata?.sourceType || 'unknown',
          sourceId: metadata?.sourceId || 'unknown',
        };
      });
    
    return results;
  }
  
  /**
   * 양자화 검색 사용 여부 결정
   */
  private shouldUseQuantized(requestUseQuantized: boolean): boolean {
    if (!requestUseQuantized) return false;
    if (!this.isInitialized) return false;
    if (embeddingQuantizer.size < this.quantizationThreshold) return false;
    return true;
  }
  
  /**
   * 캐시 갱신
   */
  async refresh(): Promise<void> {
    console.log('🔄 [BinaryIndexCache] Refreshing cache...');
    await this.syncFromDatabase();
    this.lastSyncTime = new Date();
  }
  
  /**
   * 캐시 통계
   */
  getStats(): CacheStats {
    const quantStats = embeddingQuantizer.getStats();
    
    let knowledgeBaseCount = 0;
    let conversationCount = 0;
    let datasetCount = 0;
    
    for (const [type, ids] of this.sourceTypeIndex) {
      switch (type) {
        case 'knowledge_base':
          knowledgeBaseCount = ids.size;
          break;
        case 'conversation':
          conversationCount = ids.size;
          break;
        case 'dataset':
          datasetCount = ids.size;
          break;
      }
    }
    
    const totalRequests = this.cacheHits + this.cacheMisses;
    const cacheHitRate = totalRequests > 0 ? this.cacheHits / totalRequests : 0;
    
    return {
      ...quantStats,
      knowledgeBaseCount,
      conversationCount,
      datasetCount,
      cacheHitRate,
      lastSyncTime: this.lastSyncTime,
      isInitialized: this.isInitialized,
    };
  }
  
  /**
   * 메모리 사용량 정보
   */
  getMemoryUsage() {
    return embeddingQuantizer.getMemoryUsage();
  }
  
  /**
   * 바이트 포맷팅
   */
  private formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes}B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)}MB`;
  }
  
  /**
   * 초기화 상태 확인
   */
  get initialized(): boolean {
    return this.isInitialized;
  }
  
  /**
   * 양자화 검색 활성화 여부 확인
   * - 초기화 완료 && 캐시에 임베딩이 있을 때 활성화
   */
  isQuantizedSearchEnabled(): boolean {
    return this.isInitialized && embeddingQuantizer.size > 0;
  }
  
  /**
   * 캐시 크기
   */
  get size(): number {
    return embeddingQuantizer.size;
  }
}

export const binaryIndexCache = new BinaryIndexCache();
