/**
 * 언어 파이프라인 오케스트레이터
 *
 * 전체 파이프라인 흐름:
 * 1. 인지검색 (쿼리 확장/교정)
 * 2. 하이브리드 임베딩 (도메인 + 기본 모델 융합)
 * 3. 인텐트 분류 (강화된 임베딩 기반)
 * 4. 전문가 라우팅 (도메인별 LLM 선택)
 * 5. 병렬 전문가 호출
 * 6. 답변 합성
 */

import { expandQuery, type ExpandedQuery } from './cognitive-search';
import { computeHybridEmbedding, type EmbeddingModelConfig, type HybridEmbeddingResult } from './hybrid-embedding';
import { classifyIntentByEmbedding } from './intent-classifier';
import { selectExperts, callExpertsParallel, type ExpertProfile, type ExpertResponse } from './expert-router';
import { synthesizeAnswers, type SynthesisStrategy, type SynthesisResult } from './answer-synthesizer';
import { db } from './db';
import { domainEmbeddingModels, expertLlmProfiles, pipelineConfigs, pipelineRuns } from '@shared/schema';
import { eq, and } from 'drizzle-orm';

export interface PipelineRunOptions {
  strategy?: 'single_best' | 'top_k' | 'all_experts';
  synthesisStrategy?: SynthesisStrategy;
  topK?: number;
  skipCognitiveSearch?: boolean;
  context?: string;
}

export interface PipelineResult {
  runId: string;
  query: string;
  expandedQueries: string[];
  detectedIntent: string;
  intentConfidence: number;
  hybridEmbedding: HybridEmbeddingResult;
  selectedExperts: Array<{ id: string; name: string; domain: string; model: string }>;
  expertResponses: ExpertResponse[];
  synthesis: SynthesisResult;
  totalTimeMs: number;
  status: 'success' | 'partial' | 'error';
}

async function getActivePipelineConfig() {
  try {
    const configs = await db.select().from(pipelineConfigs).where(eq(pipelineConfigs.isActive, true)).limit(1);
    return configs[0] || null;
  } catch {
    return null;
  }
}

async function getActiveDomainEmbeddingModels(): Promise<EmbeddingModelConfig[]> {
  try {
    const models = await db.select().from(domainEmbeddingModels)
      .where(and(eq(domainEmbeddingModels.isActive, true), eq(domainEmbeddingModels.status, 'active')));
    return models.map(m => ({
      id: m.id,
      name: m.name,
      modelPath: m.modelPath,
      domain: m.domain,
      weight: parseFloat(m.weight),
      isBaseModel: m.isBaseModel,
      dimension: m.dimension,
    }));
  } catch {
    return [];
  }
}

async function getActiveExpertProfiles(): Promise<ExpertProfile[]> {
  try {
    const profiles = await db.select().from(expertLlmProfiles)
      .where(eq(expertLlmProfiles.isActive, true));
    return profiles.map(p => ({
      id: p.id,
      name: p.name,
      domain: p.domain,
      modelPath: p.modelPath,
      intentTypes: p.intentTypes || [],
      systemPrompt: p.systemPrompt,
      priority: p.priority,
      temperature: p.temperature,
      maxTokens: p.maxTokens,
      confidenceThreshold: p.confidenceThreshold,
      isActive: p.isActive,
    } as ExpertProfile & { isActive: boolean }));
  } catch {
    return [];
  }
}

export async function runLanguagePipeline(
  query: string,
  options: PipelineRunOptions = {}
): Promise<PipelineResult> {
  const startTime = Date.now();
  const config = await getActivePipelineConfig();

  // 설정값 결합 (옵션 > DB 설정 > 기본값)
  const routingStrategy = options.strategy
    || (config?.routingStrategy as PipelineRunOptions['strategy'])
    || 'top_k';
  const synthesisStrategy: SynthesisStrategy = options.synthesisStrategy
    || (config?.synthesisStrategy as SynthesisStrategy)
    || 'weighted_merge';
  const topK = options.topK ?? config?.topKExperts ?? 2;
  const embeddingFusionStrategy = (config?.embeddingFusionStrategy as 'weighted' | 'max_pool' | 'concat') || 'weighted';
  const baseEmbeddingWeight = parseFloat(config?.baseEmbeddingWeight || '0.4');
  const enableCognitiveSearch = options.skipCognitiveSearch ? false : (config?.enableCognitiveSearch ?? true);

  // ─── Step 1: 인지검색 ─────────────────────────────────────────────────────
  let expandedQueries: string[] = [query];
  if (enableCognitiveSearch) {
    try {
      const expanded = expandQuery(query);
      if (expanded.length > 0) {
        expandedQueries = [query, ...expanded.filter(q => q !== query)];
      }
    } catch (e) {
      console.warn('[LanguagePipeline] 인지검색 실패, 원본 쿼리 사용:', e);
    }
  }

  // ─── Step 2: 하이브리드 임베딩 ───────────────────────────────────────────
  const embeddingModels = await getActiveDomainEmbeddingModels();
  let hybridEmbedding: HybridEmbeddingResult;
  try {
    hybridEmbedding = await computeHybridEmbedding(
      expandedQueries[0],
      embeddingModels,
      embeddingFusionStrategy,
      baseEmbeddingWeight
    );
  } catch (e) {
    console.warn('[LanguagePipeline] 하이브리드 임베딩 실패:', e);
    hybridEmbedding = {
      embedding: [],
      dimension: 0,
      modelsUsed: [],
      strategy: 'fallback',
      individualResults: [],
    };
  }

  // ─── Step 3: 인텐트 분류 ─────────────────────────────────────────────────
  let detectedIntent = 'general';
  let intentConfidence = 0.5;
  try {
    const intentResult = await classifyIntentByEmbedding(query);
    if (intentResult) {
      detectedIntent = intentResult.intent;
      intentConfidence = intentResult.confidence;
    }
  } catch (e) {
    console.warn('[LanguagePipeline] 인텐트 분류 실패:', e);
  }

  // ─── Step 4: 전문가 라우팅 ───────────────────────────────────────────────
  const expertProfiles = await getActiveExpertProfiles();
  const selected = selectExperts(expertProfiles, detectedIntent, intentConfidence, query, routingStrategy, topK);

  // ─── Step 5: 병렬 전문가 호출 ────────────────────────────────────────────
  let expertResponses: ExpertResponse[] = [];
  if (selected.length > 0) {
    expertResponses = await callExpertsParallel(selected, query, options.context || '');
  }

  // ─── Step 6: 답변 합성 ───────────────────────────────────────────────────
  const synthesis = await synthesizeAnswers(expertResponses, query, synthesisStrategy);

  const totalTimeMs = Date.now() - startTime;
  const status: PipelineResult['status'] =
    expertResponses.every(r => !r.success) ? 'error'
    : expertResponses.some(r => !r.success) ? 'partial'
    : 'success';

  // ─── 실행 기록 저장 ──────────────────────────────────────────────────────
  let runId = `run-${Date.now()}`;
  try {
    const [run] = await db.insert(pipelineRuns).values({
      query,
      expandedQueries,
      detectedIntent,
      intentConfidence: String(intentConfidence),
      hybridEmbeddingDim: hybridEmbedding.dimension,
      modelsUsed: hybridEmbedding.modelsUsed,
      selectedExperts: selected.map(e => e.name),
      expertResponses: expertResponses.map(r => ({
        expertId: r.expertId,
        expertName: r.expertName,
        domain: r.domain,
        model: r.modelPath,
        response: r.response.slice(0, 500),
        confidence: r.confidence,
        timeMs: r.executionTimeMs,
        success: r.success,
        error: r.error,
      })),
      synthesisStrategy: synthesis.strategy,
      finalResponse: synthesis.finalResponse.slice(0, 2000),
      executionTimeMs: totalTimeMs,
      status,
    }).returning({ id: pipelineRuns.id });
    runId = run.id;
  } catch (e) {
    console.warn('[LanguagePipeline] 실행 기록 저장 실패:', e);
  }

  return {
    runId,
    query,
    expandedQueries,
    detectedIntent,
    intentConfidence,
    hybridEmbedding,
    selectedExperts: selected.map(e => ({
      id: e.id,
      name: e.name,
      domain: e.domain,
      model: e.modelPath,
    })),
    expertResponses,
    synthesis,
    totalTimeMs,
    status,
  };
}
