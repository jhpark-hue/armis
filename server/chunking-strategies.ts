/**
 * Chunking Strategy Optimization Infrastructure for RAG System
 * 
 * Phase 1: Multiple chunking strategies with A/B testing framework
 * Phase 2 (Future): Adaptive chunking, semantic boundary detection
 */

export interface ChunkingConfig {
  strategy: 'fixed' | 'sentence' | 'semantic' | 'paragraph' | 'sliding_window';
  chunkSize: number;
  chunkOverlap: number;
  preserveSentenceBoundaries: boolean;
  minChunkSize: number;
  maxChunkSize: number;
}

export interface ChunkingResult {
  chunks: string[];
  strategy: string;
  avgChunkSize: number;
  minChunkSize: number;
  maxChunkSize: number;
  totalChunks: number;
  executionTimeMs: number;
}

export interface ChunkingMetrics {
  timestamp: Date;
  documentId: string;
  strategy: string;
  totalChunks: number;
  avgChunkSize: number;
  executionTimeMs: number;
  searchPerformance?: {
    avgRetrievalTime: number;
    avgSimilarityScore: number;
  };
}

const DEFAULT_CONFIG: ChunkingConfig = {
  strategy: 'fixed',
  chunkSize: 500,
  chunkOverlap: 100,
  preserveSentenceBoundaries: true,
  minChunkSize: 100,
  maxChunkSize: 1000,
};

/**
 * Fixed-size chunking with overlap
 * Simple and predictable, works well for most cases
 */
export function chunkByFixedSize(
  text: string,
  config: ChunkingConfig = DEFAULT_CONFIG
): ChunkingResult {
  const startTime = Date.now();
  const chunks: string[] = [];
  const { chunkSize, chunkOverlap } = config;

  for (let i = 0; i < text.length; i += (chunkSize - chunkOverlap)) {
    const chunk = text.slice(i, i + chunkSize).trim();
    if (chunk.length >= config.minChunkSize) {
      chunks.push(chunk);
    }
  }

  const executionTimeMs = Date.now() - startTime;

  return {
    chunks,
    strategy: 'fixed',
    avgChunkSize: chunks.reduce((sum, c) => sum + c.length, 0) / Math.max(chunks.length, 1),
    minChunkSize: Math.min(...chunks.map(c => c.length)),
    maxChunkSize: Math.max(...chunks.map(c => c.length)),
    totalChunks: chunks.length,
    executionTimeMs,
  };
}

/**
 * Sentence-based chunking
 * Respects sentence boundaries for better semantic coherence
 */
export function chunkBySentence(
  text: string,
  config: ChunkingConfig = DEFAULT_CONFIG
): ChunkingResult {
  const startTime = Date.now();
  const chunks: string[] = [];
  
  // Split by sentence boundaries (Korean and English)
  const sentences = text.split(/[.!?。！？]\s+/).filter(s => s.trim().length > 0);
  
  let currentChunk = '';
  for (const sentence of sentences) {
    if (currentChunk.length + sentence.length > config.chunkSize) {
      if (currentChunk.length >= config.minChunkSize) {
        chunks.push(currentChunk.trim());
      }
      currentChunk = sentence;
    } else {
      currentChunk += (currentChunk ? '. ' : '') + sentence;
    }
  }
  
  if (currentChunk.length >= config.minChunkSize) {
    chunks.push(currentChunk.trim());
  }

  const executionTimeMs = Date.now() - startTime;

  return {
    chunks,
    strategy: 'sentence',
    avgChunkSize: chunks.reduce((sum, c) => sum + c.length, 0) / Math.max(chunks.length, 1),
    minChunkSize: Math.min(...chunks.map(c => c.length)),
    maxChunkSize: Math.max(...chunks.map(c => c.length)),
    totalChunks: chunks.length,
    executionTimeMs,
  };
}

/**
 * Paragraph-based chunking
 * Chunks by paragraph boundaries for topical coherence
 */
export function chunkByParagraph(
  text: string,
  config: ChunkingConfig = DEFAULT_CONFIG
): ChunkingResult {
  const startTime = Date.now();
  const chunks: string[] = [];
  
  // Split by paragraph boundaries
  const paragraphs = text.split(/\n\s*\n/).filter(p => p.trim().length > 0);
  
  let currentChunk = '';
  for (const paragraph of paragraphs) {
    if (currentChunk.length + paragraph.length > config.maxChunkSize) {
      if (currentChunk.length >= config.minChunkSize) {
        chunks.push(currentChunk.trim());
      }
      // If single paragraph is too large, split it further
      if (paragraph.length > config.maxChunkSize) {
        const subChunks = chunkByFixedSize(paragraph, config).chunks;
        chunks.push(...subChunks);
      } else {
        currentChunk = paragraph;
      }
    } else {
      currentChunk += (currentChunk ? '\n\n' : '') + paragraph;
    }
  }
  
  if (currentChunk.length >= config.minChunkSize) {
    chunks.push(currentChunk.trim());
  }

  const executionTimeMs = Date.now() - startTime;

  return {
    chunks,
    strategy: 'paragraph',
    avgChunkSize: chunks.reduce((sum, c) => sum + c.length, 0) / Math.max(chunks.length, 1),
    minChunkSize: Math.min(...chunks.map(c => c.length)),
    maxChunkSize: Math.max(...chunks.map(c => c.length)),
    totalChunks: chunks.length,
    executionTimeMs,
  };
}

/**
 * Sliding window chunking
 * Creates overlapping chunks for better context preservation
 */
export function chunkBySlidingWindow(
  text: string,
  config: ChunkingConfig = DEFAULT_CONFIG
): ChunkingResult {
  const startTime = Date.now();
  const chunks: string[] = [];
  const { chunkSize, chunkOverlap } = config;
  const step = chunkSize - chunkOverlap;

  for (let i = 0; i < text.length; i += step) {
    const chunk = text.slice(i, i + chunkSize).trim();
    if (chunk.length >= config.minChunkSize) {
      chunks.push(chunk);
    }
    
    // Stop if we're at the end
    if (i + chunkSize >= text.length) break;
  }

  const executionTimeMs = Date.now() - startTime;

  return {
    chunks,
    strategy: 'sliding_window',
    avgChunkSize: chunks.reduce((sum, c) => sum + c.length, 0) / Math.max(chunks.length, 1),
    minChunkSize: Math.min(...chunks.map(c => c.length)),
    maxChunkSize: Math.max(...chunks.map(c => c.length)),
    totalChunks: chunks.length,
    executionTimeMs,
  };
}

// Feature flag for Phase 2 features
const ENABLE_PHASE_2_FEATURES = process.env.ENABLE_PHASE_2_CHUNKING === 'true';

/**
 * Phase 2 (Future): Semantic chunking
 * Uses embeddings to detect topic boundaries
 */
export async function chunkBySemantic(
  text: string,
  config: ChunkingConfig
): Promise<ChunkingResult> {
  if (!ENABLE_PHASE_2_FEATURES) {
    throw new Error('Semantic chunking is a Phase 2 feature and is not yet enabled. Set ENABLE_PHASE_2_CHUNKING=true to use.');
  }
  // TODO Phase 2: Implement semantic chunking
  // - Split text into sentences
  // - Generate embeddings for each sentence
  // - Detect topic changes using cosine similarity
  // - Group sentences into coherent chunks
  throw new Error('Semantic chunking not yet implemented. Coming in Phase 2.');
}

/**
 * Main chunking function with configurable strategy
 */
export async function chunkText(
  text: string,
  config: ChunkingConfig = DEFAULT_CONFIG
): Promise<ChunkingResult> {
  switch (config.strategy) {
    case 'fixed':
      return chunkByFixedSize(text, config);
    case 'sentence':
      return chunkBySentence(text, config);
    case 'paragraph':
      return chunkByParagraph(text, config);
    case 'sliding_window':
      return chunkBySlidingWindow(text, config);
    case 'semantic':
      return await chunkBySemantic(text, config);
    default:
      throw new Error(`Unknown chunking strategy: ${config.strategy}`);
  }
}

/**
 * A/B Testing Framework for Chunking Strategies
 */
export interface ABTestConfig {
  name: string;
  strategyA: ChunkingConfig;
  strategyB: ChunkingConfig;
  trafficSplit: number; // 0.0 to 1.0 (e.g., 0.5 = 50/50 split)
}

export interface ABTestResult {
  testName: string;
  strategyA: {
    name: string;
    avgChunkSize: number;
    avgRetrievalTime: number;
    avgSimilarityScore: number;
    sampleSize: number;
  };
  strategyB: {
    name: string;
    avgChunkSize: number;
    avgRetrievalTime: number;
    avgSimilarityScore: number;
    sampleSize: number;
  };
  winner: 'A' | 'B' | 'tie';
  confidenceLevel: number;
}

const chunkingMetrics: ChunkingMetrics[] = [];

export function logChunkingMetrics(metric: ChunkingMetrics): void {
  chunkingMetrics.push(metric);
  
  // Keep only last 1000 metrics in memory
  if (chunkingMetrics.length > 1000) {
    chunkingMetrics.shift();
  }
}

export function getChunkingStats(strategy?: string, limit: number = 100): ChunkingMetrics[] {
  const filtered = strategy 
    ? chunkingMetrics.filter(m => m.strategy === strategy)
    : chunkingMetrics;
  
  return filtered.slice(-limit);
}

export function compareChunkingStrategies(
  strategyA: string,
  strategyB: string
): ABTestResult {
  const metricsA = chunkingMetrics.filter(m => m.strategy === strategyA);
  const metricsB = chunkingMetrics.filter(m => m.strategy === strategyB);

  const avgA = {
    chunkSize: metricsA.reduce((s, m) => s + m.avgChunkSize, 0) / Math.max(metricsA.length, 1),
    retrievalTime: metricsA.reduce((s, m) => s + (m.searchPerformance?.avgRetrievalTime || 0), 0) / Math.max(metricsA.length, 1),
    similarity: metricsA.reduce((s, m) => s + (m.searchPerformance?.avgSimilarityScore || 0), 0) / Math.max(metricsA.length, 1),
  };

  const avgB = {
    chunkSize: metricsB.reduce((s, m) => s + m.avgChunkSize, 0) / Math.max(metricsB.length, 1),
    retrievalTime: metricsB.reduce((s, m) => s + (m.searchPerformance?.avgRetrievalTime || 0), 0) / Math.max(metricsB.length, 1),
    similarity: metricsB.reduce((s, m) => s + (m.searchPerformance?.avgSimilarityScore || 0), 0) / Math.max(metricsB.length, 1),
  };

  // Simple winner determination based on similarity score
  const winner: 'A' | 'B' | 'tie' = 
    Math.abs(avgA.similarity - avgB.similarity) < 0.05 ? 'tie' :
    avgA.similarity > avgB.similarity ? 'A' : 'B';

  return {
    testName: `${strategyA} vs ${strategyB}`,
    strategyA: {
      name: strategyA,
      avgChunkSize: avgA.chunkSize,
      avgRetrievalTime: avgA.retrievalTime,
      avgSimilarityScore: avgA.similarity,
      sampleSize: metricsA.length,
    },
    strategyB: {
      name: strategyB,
      avgChunkSize: avgB.chunkSize,
      avgRetrievalTime: avgB.retrievalTime,
      avgSimilarityScore: avgB.similarity,
      sampleSize: metricsB.length,
    },
    winner,
    confidenceLevel: 0.95, // Placeholder for statistical significance
  };
}

export { DEFAULT_CONFIG as DEFAULT_CHUNKING_CONFIG };
