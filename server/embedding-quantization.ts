/**
 * Embedding Quantization Module
 * 
 * 대규모 문서 검색을 위한 임베딩 양자화 시스템
 * - Binary Quantization: 32배 메모리 절감, Hamming distance로 빠른 검색
 * - Int8 Quantization: 4배 메모리 절감, 높은 정확도 유지
 * - Two-stage Retrieval: Binary로 후보 선정 → fp32로 재순위화
 * 
 * Reference: https://medium.com/coding-nexus/search-40m-documents-in-under-200ms
 */

export interface QuantizedEmbedding {
  id: string;
  binary: Uint8Array;
  int8: Int8Array;
  norm: number;
  scale: number;
}

export interface BinarySearchResult {
  id: string;
  hammingDistance: number;
}

export interface QuantizationStats {
  totalEmbeddings: number;
  binaryIndexSize: number;
  int8IndexSize: number;
  compressionRatio: number;
  lastUpdated: Date;
}

class EmbeddingQuantizer {
  private binaryIndex: Map<string, Uint8Array> = new Map();
  private int8Index: Map<string, Int8Array> = new Map();
  private normIndex: Map<string, number> = new Map();
  private scaleIndex: Map<string, number> = new Map();
  
  /**
   * fp32 임베딩을 Binary로 양자화 (1비트)
   * - 각 차원의 값이 0보다 크면 1, 아니면 0
   * - 768차원 → 96바이트 (32배 압축)
   */
  quantizeToBinary(embedding: number[]): Uint8Array {
    const numBytes = Math.ceil(embedding.length / 8);
    const binary = new Uint8Array(numBytes);
    
    for (let i = 0; i < embedding.length; i++) {
      if (embedding[i] > 0) {
        const byteIndex = Math.floor(i / 8);
        const bitIndex = i % 8;
        binary[byteIndex] |= (1 << bitIndex);
      }
    }
    
    return binary;
  }
  
  /**
   * fp32 임베딩을 Int8로 양자화 (8비트)
   * - 값 범위를 -128 ~ 127로 매핑
   * - 768차원 → 768바이트 (4배 압축)
   * - scale factor 반환으로 정확한 역양자화 지원
   */
  quantizeToInt8(embedding: number[]): { int8: Int8Array; scale: number } {
    const int8 = new Int8Array(embedding.length);
    
    let maxAbs = 0;
    for (const val of embedding) {
      const abs = Math.abs(val);
      if (abs > maxAbs) maxAbs = abs;
    }
    
    const scale = maxAbs > 0 ? 127 / maxAbs : 1;
    
    for (let i = 0; i < embedding.length; i++) {
      int8[i] = Math.round(embedding[i] * scale);
    }
    
    return { int8, scale };
  }
  
  /**
   * 임베딩 L2 Norm 계산 (재순위화용)
   */
  calculateNorm(embedding: number[]): number {
    let sum = 0;
    for (const val of embedding) {
      sum += val * val;
    }
    return Math.sqrt(sum);
  }
  
  /**
   * Hamming Distance 계산 (Binary 검색용)
   * - 비트가 다른 개수를 세어 거리 측정
   * - 작을수록 유사함
   */
  hammingDistance(a: Uint8Array, b: Uint8Array): number {
    let distance = 0;
    const len = Math.min(a.length, b.length);
    
    for (let i = 0; i < len; i++) {
      let xor = a[i] ^ b[i];
      while (xor) {
        distance += xor & 1;
        xor >>= 1;
      }
    }
    
    return distance;
  }
  
  /**
   * Int8 내적 계산 (Int8 Rescoring용)
   */
  int8DotProduct(a: Int8Array, b: Int8Array): number {
    let sum = 0;
    const len = Math.min(a.length, b.length);
    
    for (let i = 0; i < len; i++) {
      sum += a[i] * b[i];
    }
    
    return sum;
  }
  
  /**
   * 임베딩 인덱싱 (양자화하여 저장)
   * - 원본 fp32를 저장하지 않아 메모리 절감
   */
  indexEmbedding(id: string, embedding: number[]): void {
    const binary = this.quantizeToBinary(embedding);
    const { int8, scale } = this.quantizeToInt8(embedding);
    const norm = this.calculateNorm(embedding);
    
    this.binaryIndex.set(id, binary);
    this.int8Index.set(id, int8);
    this.normIndex.set(id, norm);
    this.scaleIndex.set(id, scale);
  }
  
  /**
   * 배치 인덱싱
   */
  indexBatch(items: Array<{ id: string; embedding: number[] }>): void {
    for (const item of items) {
      this.indexEmbedding(item.id, item.embedding);
    }
  }
  
  /**
   * Binary Search (1단계: 빠른 후보 선정)
   * - Hamming distance 기반으로 top-K * oversampling 후보 반환
   * - allowedIds가 제공되면 해당 ID들만 검색
   */
  binarySearch(queryEmbedding: number[], topK: number, oversamplingFactor: number = 10, allowedIds?: Set<string>): BinarySearchResult[] {
    const queryBinary = this.quantizeToBinary(queryEmbedding);
    const candidates: BinarySearchResult[] = [];
    
    for (const [id, binary] of this.binaryIndex) {
      // allowedIds가 있으면 해당 ID만 검색
      if (allowedIds && !allowedIds.has(id)) continue;
      
      const distance = this.hammingDistance(queryBinary, binary);
      candidates.push({ id, hammingDistance: distance });
    }
    
    candidates.sort((a, b) => a.hammingDistance - b.hammingDistance);
    
    return candidates.slice(0, topK * oversamplingFactor);
  }
  
  /**
   * Int8 Rescoring (2단계: 정밀 재순위화)
   * - Binary 후보들을 Int8 내적으로 재정렬
   * - scale factor를 적용하여 정확한 cosine similarity 복원
   */
  int8Rescore(queryEmbedding: number[], candidates: BinarySearchResult[], topK: number): Array<{ id: string; score: number }> {
    const { int8: queryInt8, scale: queryScale } = this.quantizeToInt8(queryEmbedding);
    const queryNorm = this.calculateNorm(queryEmbedding);
    
    const scored: Array<{ id: string; score: number }> = [];
    
    for (const candidate of candidates) {
      const docInt8 = this.int8Index.get(candidate.id);
      const docNorm = this.normIndex.get(candidate.id);
      const docScale = this.scaleIndex.get(candidate.id);
      
      if (docInt8 && docNorm && docScale) {
        const dotProduct = this.int8DotProduct(queryInt8, docInt8);
        // scale factor 적용으로 원래 cosine similarity 복원
        // int8 = original * scale, 따라서 original = int8 / scale
        // dotProduct(int8_a, int8_b) / (scale_a * scale_b) ≈ dotProduct(original_a, original_b)
        const adjustedDotProduct = dotProduct / (queryScale * docScale);
        const cosineSimilarity = adjustedDotProduct / (queryNorm * docNorm);
        scored.push({ id: candidate.id, score: cosineSimilarity });
      }
    }
    
    scored.sort((a, b) => b.score - a.score);
    
    return scored.slice(0, topK);
  }
  
  /**
   * Two-Stage Search (Binary + Int8 Rescoring)
   * 대규모 문서에서 빠른 검색을 위한 핵심 메서드
   * - allowedIds가 제공되면 해당 ID들만 검색 (sourceType 필터링용)
   */
  twoStageSearch(
    queryEmbedding: number[],
    topK: number = 10,
    oversamplingFactor: number = 10,
    allowedIds?: Set<string>
  ): Array<{ id: string; score: number; method: 'two-stage' }> {
    const startTime = Date.now();
    
    const binaryCandidates = this.binarySearch(queryEmbedding, topK, oversamplingFactor, allowedIds);
    const binaryTime = Date.now() - startTime;
    
    const results = this.int8Rescore(queryEmbedding, binaryCandidates, topK);
    const totalTime = Date.now() - startTime;
    
    if (this.binaryIndex.size > 1000) {
      console.log(`⚡ [Two-Stage Search] Binary: ${binaryTime}ms, Total: ${totalTime}ms, Candidates: ${binaryCandidates.length} → ${results.length}`);
    }
    
    return results.map(r => ({ ...r, method: 'two-stage' as const }));
  }
  
  /**
   * 인덱스에서 임베딩 제거
   */
  removeEmbedding(id: string): boolean {
    const existed = this.binaryIndex.has(id);
    this.binaryIndex.delete(id);
    this.int8Index.delete(id);
    this.normIndex.delete(id);
    this.scaleIndex.delete(id);
    return existed;
  }
  
  /**
   * 인덱스 초기화
   */
  clear(): void {
    this.binaryIndex.clear();
    this.int8Index.clear();
    this.normIndex.clear();
    this.scaleIndex.clear();
  }
  
  /**
   * 통계 정보 반환
   */
  getStats(): QuantizationStats {
    const totalEmbeddings = this.binaryIndex.size;
    const embeddingDim = 768;
    
    const fp32Size = totalEmbeddings * embeddingDim * 4;
    const binarySize = totalEmbeddings * Math.ceil(embeddingDim / 8);
    const int8Size = totalEmbeddings * embeddingDim;
    
    return {
      totalEmbeddings,
      binaryIndexSize: binarySize,
      int8IndexSize: int8Size,
      compressionRatio: fp32Size > 0 ? fp32Size / (binarySize + int8Size) : 0,
      lastUpdated: new Date(),
    };
  }
  
  /**
   * 인덱스 크기 (바이트)
   * - fp32 대비 메모리 절감량 계산
   */
  getMemoryUsage(): {
    binaryBytes: number;
    int8Bytes: number;
    metadataBytes: number;
    totalBytes: number;
    fp32EquivalentBytes: number;
    savingsPercent: number;
  } {
    let binaryBytes = 0;
    let int8Bytes = 0;
    
    for (const binary of this.binaryIndex.values()) {
      binaryBytes += binary.byteLength;
    }
    
    for (const int8 of this.int8Index.values()) {
      int8Bytes += int8.byteLength;
    }
    
    // norm과 scale은 각각 8바이트 (float64)
    const metadataBytes = (this.normIndex.size + this.scaleIndex.size) * 8;
    const totalBytes = binaryBytes + int8Bytes + metadataBytes;
    
    // fp32로 저장했을 때의 크기 (768차원 * 4바이트)
    const embeddingDim = 768;
    const fp32EquivalentBytes = this.binaryIndex.size * embeddingDim * 4;
    
    const savingsPercent = fp32EquivalentBytes > 0 
      ? ((fp32EquivalentBytes - totalBytes) / fp32EquivalentBytes) * 100 
      : 0;
    
    return {
      binaryBytes,
      int8Bytes,
      metadataBytes,
      totalBytes,
      fp32EquivalentBytes,
      savingsPercent,
    };
  }
  
  /**
   * 인덱스에 임베딩 존재 여부 확인
   */
  has(id: string): boolean {
    return this.binaryIndex.has(id);
  }
  
  /**
   * 전체 ID 목록 반환
   */
  getIds(): string[] {
    return Array.from(this.binaryIndex.keys());
  }
  
  /**
   * 인덱스 크기 반환
   */
  get size(): number {
    return this.binaryIndex.size;
  }
}

export const embeddingQuantizer = new EmbeddingQuantizer();

export function createQuantizer(): EmbeddingQuantizer {
  return new EmbeddingQuantizer();
}
