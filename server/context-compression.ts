/**
 * Context Compression Infrastructure for RAG System
 * 
 * Phase 1: Basic deduplication and token tracking
 * Phase 2 (Future): Advanced extractive summarization, semantic compression
 */

import type { DocumentChunk } from "./vector-store";

export interface CompressionConfig {
  enabled: boolean;
  method: 'dedup' | 'extractive' | 'semantic' | 'hybrid';
  targetCompressionRatio: number; // 0.0 to 1.0
  maxTokens: number;
  preserveKeyPhrases: boolean;
}

export interface CompressionResult {
  originalChunks: DocumentChunk[];
  compressedChunks: DocumentChunk[];
  originalTokenCount: number;
  compressedTokenCount: number;
  compressionRatio: number;
  method: string;
  executionTimeMs: number;
  metrics: {
    duplicatesRemoved: number;
    sentencesExtracted: number;
    semanticSimilarity: number;
  };
}

const DEFAULT_CONFIG: CompressionConfig = {
  enabled: false, // Phase 1: Disabled by default
  method: 'dedup',
  targetCompressionRatio: 0.5, // Aim for 50% compression
  maxTokens: 2000,
  preserveKeyPhrases: true,
};

/**
 * Estimate token count (rough approximation)
 * 1 token ≈ 4 characters for English, ~2-3 for Korean
 */
function estimateTokenCount(text: string): number {
  const isKorean = /[\uAC00-\uD7AF]/.test(text);
  const avgCharsPerToken = isKorean ? 2.5 : 4;
  return Math.ceil(text.length / avgCharsPerToken);
}

/**
 * Phase 1: Basic deduplication compression
 * Removes duplicate or highly similar content chunks
 */
export function compressByDeduplication(
  chunks: DocumentChunk[],
  config: CompressionConfig = DEFAULT_CONFIG
): CompressionResult {
  const startTime = Date.now();
  const seenContent = new Set<string>();
  const compressedChunks: DocumentChunk[] = [];
  let duplicatesRemoved = 0;

  for (const chunk of chunks) {
    const normalized = chunk.content.toLowerCase().trim();
    
    // Exact duplicate check
    if (seenContent.has(normalized)) {
      duplicatesRemoved++;
      continue;
    }
    
    // Check for high overlap with existing chunks (substring match)
    let isDuplicate = false;
    for (const existing of seenContent) {
      if (normalized.includes(existing) || existing.includes(normalized)) {
        // Keep the longer version
        if (normalized.length <= existing.length) {
          isDuplicate = true;
          duplicatesRemoved++;
          break;
        } else {
          // Replace shorter version with longer one
          seenContent.delete(existing);
          duplicatesRemoved++;
        }
      }
    }
    
    if (!isDuplicate) {
      seenContent.add(normalized);
      compressedChunks.push(chunk);
    }
  }

  const originalTokenCount = chunks.reduce((sum, c) => sum + estimateTokenCount(c.content), 0);
  const compressedTokenCount = compressedChunks.reduce((sum, c) => sum + estimateTokenCount(c.content), 0);

  const executionTimeMs = Date.now() - startTime;

  return {
    originalChunks: chunks,
    compressedChunks,
    originalTokenCount,
    compressedTokenCount,
    compressionRatio: compressedTokenCount / Math.max(originalTokenCount, 1),
    method: 'dedup',
    executionTimeMs,
    metrics: {
      duplicatesRemoved,
      sentencesExtracted: 0,
      semanticSimilarity: 1.0,
    },
  };
}

// Feature flag for Phase 2 features
const ENABLE_PHASE_2_FEATURES = process.env.ENABLE_PHASE_2_COMPRESSION === 'true';

/**
 * Phase 2 (Future): Extractive summarization compression
 * Extracts the most relevant sentences from chunks
 * 
 * Uses techniques like:
 * - TextRank for sentence importance
 * - Query-relevant sentence extraction
 * - Key phrase preservation
 */
export function compressByExtractiveSummarization(
  chunks: DocumentChunk[],
  query: string,
  config: CompressionConfig
): CompressionResult {
  if (!ENABLE_PHASE_2_FEATURES) {
    throw new Error('Extractive summarization is a Phase 2 feature and is not yet enabled. Set ENABLE_PHASE_2_COMPRESSION=true to use.');
  }
  // TODO Phase 2: Implement extractive summarization
  // - Split chunks into sentences
  // - Score sentences by relevance to query
  // - Extract top N sentences up to maxTokens
  throw new Error('Extractive summarization not yet implemented. Coming in Phase 2.');
}

/**
 * Phase 2 (Future): Semantic compression
 * Uses LLM to generate compressed versions while preserving meaning
 */
export async function compressBySemantic(
  chunks: DocumentChunk[],
  query: string,
  config: CompressionConfig
): Promise<CompressionResult> {
  if (!ENABLE_PHASE_2_FEATURES) {
    throw new Error('Semantic compression is a Phase 2 feature and is not yet enabled. Set ENABLE_PHASE_2_COMPRESSION=true to use.');
  }
  // TODO Phase 2: Implement semantic compression
  // - Use LLM to summarize chunks while preserving query-relevant info
  // - Maintain semantic similarity to original
  throw new Error('Semantic compression not yet implemented. Coming in Phase 2.');
}

/**
 * Main compression function with configurable strategy
 */
export async function compressContext(
  chunks: DocumentChunk[],
  query: string,
  config: CompressionConfig = DEFAULT_CONFIG
): Promise<CompressionResult> {
  if (!config.enabled || chunks.length === 0) {
    const tokenCount = chunks.reduce((sum, c) => sum + estimateTokenCount(c.content), 0);
    return {
      originalChunks: chunks,
      compressedChunks: chunks,
      originalTokenCount: tokenCount,
      compressedTokenCount: tokenCount,
      compressionRatio: 1.0,
      method: 'none',
      executionTimeMs: 0,
      metrics: {
        duplicatesRemoved: 0,
        sentencesExtracted: 0,
        semanticSimilarity: 1.0,
      },
    };
  }

  switch (config.method) {
    case 'dedup':
      return compressByDeduplication(chunks, config);
    case 'extractive':
      return compressByExtractiveSummarization(chunks, query, config);
    case 'semantic':
      return await compressBySemantic(chunks, query, config);
    case 'hybrid':
      // Combine deduplication + extractive
      const dedupResult = compressByDeduplication(chunks, config);
      // TODO Phase 2: Apply extractive summarization on deduplicated chunks
      return dedupResult;
    default:
      throw new Error(`Unknown compression method: ${config.method}`);
  }
}

/**
 * Track compression metrics for monitoring
 */
export interface CompressionMetrics {
  timestamp: Date;
  conversationId: string;
  compressionMethod: string;
  originalTokens: number;
  compressedTokens: number;
  compressionRatio: number;
  executionTimeMs: number;
}

const compressionMetrics: CompressionMetrics[] = [];

export function logCompressionMetrics(metric: CompressionMetrics): void {
  compressionMetrics.push(metric);
  
  // Keep only last 1000 metrics in memory
  if (compressionMetrics.length > 1000) {
    compressionMetrics.shift();
  }
}

export function getCompressionStats(limit: number = 100): CompressionMetrics[] {
  return compressionMetrics.slice(-limit);
}

export function getAverageCompressionRatio(): number {
  if (compressionMetrics.length === 0) return 1.0;
  
  const sum = compressionMetrics.reduce((s, m) => s + m.compressionRatio, 0);
  return sum / compressionMetrics.length;
}

export { DEFAULT_CONFIG as DEFAULT_COMPRESSION_CONFIG };
