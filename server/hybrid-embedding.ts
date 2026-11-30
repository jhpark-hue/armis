/**
 * 하이브리드 임베딩 엔진
 *
 * 여러 임베딩 모델(기본 + 도메인 특화)의 결과를 가중 융합하여
 * 더 정확한 쿼리 표현 벡터를 생성합니다.
 *
 * 전략:
 *  - weighted: 각 모델 가중치 기반 가중 평균
 *  - max_pool: 각 차원의 최대값 선택
 *  - concat: 임베딩 벡터 연결 (차원 증가)
 */

import { generateEmbedding, getEmbeddingModelName } from './ollama-client';

export interface EmbeddingModelConfig {
  id: string;
  name: string;
  modelPath: string;
  domain: string;
  weight: number;
  isBaseModel: boolean;
  dimension: number;
}

export interface HybridEmbeddingResult {
  embedding: number[];
  dimension: number;
  modelsUsed: string[];
  strategy: string;
  individualResults: Array<{
    model: string;
    domain: string;
    weight: number;
    dimension: number;
    success: boolean;
  }>;
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0;
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

function normalizeVector(v: number[]): number[] {
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
  if (norm === 0) return v;
  return v.map(x => x / norm);
}

function weightedAverage(embeddings: Array<{ vec: number[]; weight: number }>): number[] {
  if (embeddings.length === 0) return [];
  const dim = embeddings[0].vec.length;
  const totalWeight = embeddings.reduce((s, e) => s + e.weight, 0);
  const result = new Array(dim).fill(0);
  for (const { vec, weight } of embeddings) {
    const w = weight / totalWeight;
    for (let i = 0; i < dim; i++) {
      result[i] += vec[i] * w;
    }
  }
  return normalizeVector(result);
}

function maxPool(embeddings: number[][]): number[] {
  if (embeddings.length === 0) return [];
  const dim = embeddings[0].length;
  const result = new Array(dim).fill(-Infinity);
  for (const vec of embeddings) {
    for (let i = 0; i < dim; i++) {
      if (vec[i] > result[i]) result[i] = vec[i];
    }
  }
  return normalizeVector(result);
}

function concatenate(embeddings: number[][]): number[] {
  if (embeddings.length === 0) return [];
  const result: number[] = [];
  for (const vec of embeddings) result.push(...vec);
  return normalizeVector(result);
}

async function generateEmbeddingForModel(
  text: string,
  modelPath: string
): Promise<number[] | null> {
  const baseModel = getEmbeddingModelName();

  if (modelPath === baseModel || modelPath === 'base') {
    return generateEmbedding(text);
  }

  // 다른 Ollama 모델로 임베딩 시도
  try {
    const { Ollama } = await import('ollama');
    const ollamaHost = process.env.OLLAMA_HOST || 'http://localhost:11440';
    const client = new Ollama({ host: ollamaHost });

    const timeoutMs = parseInt(process.env.OLLAMA_EMBEDDING_TIMEOUT || '15000', 10);
    const response = await Promise.race([
      client.embeddings({ model: modelPath, prompt: text }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`임베딩 타임아웃 (${timeoutMs}ms): ${modelPath}`)), timeoutMs)
      ),
    ]);
    return (response as any).embedding ?? null;
  } catch (error) {
    console.warn(`[HybridEmbedding] 모델 ${modelPath} 임베딩 실패:`, error instanceof Error ? error.message : error);
    return null;
  }
}

export async function computeHybridEmbedding(
  text: string,
  models: EmbeddingModelConfig[],
  strategy: 'weighted' | 'max_pool' | 'concat' = 'weighted',
  baseWeight: number = 0.4
): Promise<HybridEmbeddingResult> {
  const baseModelPath = getEmbeddingModelName();

  // 기본 모델이 목록에 없으면 추가
  const allModels: EmbeddingModelConfig[] = [...models];
  if (!allModels.some(m => m.isBaseModel)) {
    allModels.unshift({
      id: 'base',
      name: '기본 임베딩 모델',
      modelPath: baseModelPath,
      domain: '일반',
      weight: baseWeight,
      isBaseModel: true,
      dimension: 768,
    });
  }

  const activeModels = allModels.filter(m => m.weight > 0);

  // 병렬로 임베딩 생성
  const results = await Promise.allSettled(
    activeModels.map(async (model) => {
      const vec = await generateEmbeddingForModel(text, model.modelPath);
      return { model, vec };
    })
  );

  const successful: Array<{ vec: number[]; weight: number; model: EmbeddingModelConfig }> = [];
  const individualResults: HybridEmbeddingResult['individualResults'] = [];

  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    const model = activeModels[i];
    if (result.status === 'fulfilled' && result.value.vec) {
      successful.push({ vec: result.value.vec, weight: model.weight, model });
      individualResults.push({
        model: model.modelPath,
        domain: model.domain,
        weight: model.weight,
        dimension: result.value.vec.length,
        success: true,
      });
    } else {
      individualResults.push({
        model: model.modelPath,
        domain: model.domain,
        weight: model.weight,
        dimension: 0,
        success: false,
      });
    }
  }

  if (successful.length === 0) {
    console.warn('[HybridEmbedding] 모든 임베딩 모델 실패, 기본 모델로 폴백');
    const fallback = await generateEmbedding(text);
    return {
      embedding: fallback || [],
      dimension: fallback?.length || 0,
      modelsUsed: [baseModelPath],
      strategy: 'fallback',
      individualResults,
    };
  }

  // 단일 모델이면 바로 반환
  if (successful.length === 1) {
    return {
      embedding: successful[0].vec,
      dimension: successful[0].vec.length,
      modelsUsed: [successful[0].model.modelPath],
      strategy: 'single',
      individualResults,
    };
  }

  // 차원이 다른 경우 max_pool/concat 불가 → weighted로 폴백 (같은 차원 모델끼리만 융합)
  const refDim = successful[0].vec.length;
  const sameDim = successful.filter(s => s.vec.length === refDim);
  const usedForFusion = sameDim.length >= 2 ? sameDim : successful.slice(0, 1);

  let fused: number[];
  let usedStrategyLabel: string = strategy;

  if (usedForFusion.length === 1) {
    fused = usedForFusion[0].vec;
    usedStrategyLabel = 'single';
  } else if (strategy === 'weighted') {
    fused = weightedAverage(usedForFusion);
  } else if (strategy === 'max_pool') {
    fused = maxPool(usedForFusion.map(s => s.vec));
  } else {
    fused = concatenate(usedForFusion.map(s => s.vec));
  }

  return {
    embedding: fused,
    dimension: fused.length,
    modelsUsed: usedForFusion.map(s => s.model.modelPath),
    strategy: usedStrategyLabel,
    individualResults,
  };
}

export function embeddingCosineSimilarity(a: number[], b: number[]): number {
  return cosineSimilarity(a, b);
}
