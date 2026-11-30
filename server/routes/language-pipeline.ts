/**
 * 언어 파이프라인 API 라우트
 *
 * 도메인 임베딩 모델 CRUD, 전문가 LLM 프로파일 CRUD,
 * 파이프라인 설정 CRUD, 파이프라인 실행/히스토리 조회
 */

import type { Express } from 'express';
import { db } from '../db';
import {
  domainEmbeddingModels,
  expertLlmProfiles,
  pipelineConfigs,
  pipelineRuns,
  insertDomainEmbeddingModelSchema,
  insertExpertLlmProfileSchema,
  insertPipelineConfigSchema,
} from '@shared/schema';
import { eq, desc, and } from 'drizzle-orm';
import { z } from 'zod';
import { runLanguagePipeline } from '../language-pipeline';
import { requireAdmin } from './shared';

// ── 기본 전문가 프로파일 시드 ────────────────────────────────────────────
const DEFAULT_EXPERT_PROFILES = [
  {
    name: '수학/통계 전문가',
    domain: '수학',
    modelPath: 'phi4:14b',
    intentTypes: ['statistics', 'inference', 'analysis'],
    systemPrompt: '당신은 수학 및 통계 분야의 전문가입니다. 수식, 통계 검정, 확률 분포 등을 정확하게 설명하고 계산합니다. 한국어로 답변하세요.',
    priority: 10,
    temperature: '0.2',
    maxTokens: 3000,
    confidenceThreshold: '0.5',
    description: 'phi4:14b 기반 수학/통계 특화 모델',
  },
  {
    name: '언어/문서 전문가',
    domain: '언어',
    modelPath: 'qwen2.5:32b-instruct',
    intentTypes: ['general', 'document', 'summary'],
    systemPrompt: '당신은 한국어 언어 및 문서 작성 전문가입니다. 명확하고 자연스러운 한국어로 답변을 작성하세요.',
    priority: 8,
    temperature: '0.5',
    maxTokens: 4096,
    confidenceThreshold: '0.4',
    description: 'qwen2.5:32b 기반 한국어 언어 특화 모델',
  },
  {
    name: '추론/코드 전문가',
    domain: '추론',
    modelPath: 'qwen2.5:7b-instruct',
    intentTypes: ['inference', 'code', 'query', 'sql'],
    systemPrompt: '당신은 논리적 추론과 코드 분석 전문가입니다. 단계별로 논리를 전개하며 한국어로 답변하세요.',
    priority: 7,
    temperature: '0.2',
    maxTokens: 2048,
    confidenceThreshold: '0.5',
    description: 'qwen2.5:7b 기반 추론/코드 특화 모델',
  },
];

// ── 기본 임베딩 모델 시드 ────────────────────────────────────────────────
const DEFAULT_EMBEDDING_MODELS = [
  {
    name: 'nomic-embed-text (기본)',
    modelPath: 'nomic-embed-text:latest',
    domain: '일반',
    dimension: 768,
    weight: '0.6',
    isBaseModel: true,
    isActive: true,
    status: 'active',
    description: 'Ollama 기본 임베딩 모델 (범용)',
  },
];

export async function registerLanguagePipelineRoutes(app: Express): Promise<void> {
  // ══════════════════════════════════════════════════════════════════════
  // 도메인 임베딩 모델 CRUD
  // ══════════════════════════════════════════════════════════════════════
  app.get('/api/language-pipeline/embedding-models', async (_req, res) => {
    try {
      const models = await db.select().from(domainEmbeddingModels)
        .orderBy(desc(domainEmbeddingModels.createdAt));
      res.json(models);
    } catch (e) {
      res.status(500).json({ error: '임베딩 모델 목록 조회 실패' });
    }
  });

  app.post('/api/language-pipeline/embedding-models', requireAdmin, async (req, res) => {
    try {
      const data = insertDomainEmbeddingModelSchema.parse(req.body);
      const [model] = await db.insert(domainEmbeddingModels).values(data).returning();
      res.json(model);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: e.errors });
      res.status(500).json({ error: '임베딩 모델 등록 실패' });
    }
  });

  app.patch('/api/language-pipeline/embedding-models/:id', requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const updates = { ...req.body, updatedAt: new Date() };
      const [updated] = await db.update(domainEmbeddingModels)
        .set(updates)
        .where(eq(domainEmbeddingModels.id, id))
        .returning();
      if (!updated) return res.status(404).json({ error: '모델을 찾을 수 없습니다' });
      res.json(updated);
    } catch (e) {
      res.status(500).json({ error: '임베딩 모델 수정 실패' });
    }
  });

  app.delete('/api/language-pipeline/embedding-models/:id', requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      await db.delete(domainEmbeddingModels).where(eq(domainEmbeddingModels.id, id));
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: '임베딩 모델 삭제 실패' });
    }
  });

  // ══════════════════════════════════════════════════════════════════════
  // 전문가 LLM 프로파일 CRUD
  // ══════════════════════════════════════════════════════════════════════
  app.get('/api/language-pipeline/expert-profiles', async (_req, res) => {
    try {
      const profiles = await db.select().from(expertLlmProfiles)
        .orderBy(desc(expertLlmProfiles.priority));
      res.json(profiles);
    } catch (e) {
      res.status(500).json({ error: '전문가 프로파일 조회 실패' });
    }
  });

  app.post('/api/language-pipeline/expert-profiles', requireAdmin, async (req, res) => {
    try {
      const data = insertExpertLlmProfileSchema.parse(req.body);
      const [profile] = await db.insert(expertLlmProfiles).values(data).returning();
      res.json(profile);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: e.errors });
      res.status(500).json({ error: '전문가 프로파일 등록 실패' });
    }
  });

  app.patch('/api/language-pipeline/expert-profiles/:id', requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const updates = { ...req.body, updatedAt: new Date() };
      const [updated] = await db.update(expertLlmProfiles)
        .set(updates)
        .where(eq(expertLlmProfiles.id, id))
        .returning();
      if (!updated) return res.status(404).json({ error: '프로파일을 찾을 수 없습니다' });
      res.json(updated);
    } catch (e) {
      res.status(500).json({ error: '전문가 프로파일 수정 실패' });
    }
  });

  app.delete('/api/language-pipeline/expert-profiles/:id', requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      await db.delete(expertLlmProfiles).where(eq(expertLlmProfiles.id, id));
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: '전문가 프로파일 삭제 실패' });
    }
  });

  // ══════════════════════════════════════════════════════════════════════
  // 파이프라인 설정 CRUD
  // ══════════════════════════════════════════════════════════════════════
  app.get('/api/language-pipeline/config', async (_req, res) => {
    try {
      const configs = await db.select().from(pipelineConfigs)
        .orderBy(desc(pipelineConfigs.createdAt));
      res.json(configs);
    } catch (e) {
      res.status(500).json({ error: '파이프라인 설정 조회 실패' });
    }
  });

  app.post('/api/language-pipeline/config', requireAdmin, async (req, res) => {
    try {
      const data = insertPipelineConfigSchema.parse(req.body);
      // isActive=true면 기존 활성 설정 비활성화
      if (data.isActive) {
        await db.update(pipelineConfigs).set({ isActive: false });
      }
      const [config] = await db.insert(pipelineConfigs).values(data).returning();
      res.json(config);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: e.errors });
      res.status(500).json({ error: '파이프라인 설정 등록 실패' });
    }
  });

  app.patch('/api/language-pipeline/config/:id', requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const updates = { ...req.body, updatedAt: new Date() };
      if (updates.isActive) {
        await db.update(pipelineConfigs).set({ isActive: false });
      }
      const [updated] = await db.update(pipelineConfigs)
        .set(updates)
        .where(eq(pipelineConfigs.id, id))
        .returning();
      if (!updated) return res.status(404).json({ error: '설정을 찾을 수 없습니다' });
      res.json(updated);
    } catch (e) {
      res.status(500).json({ error: '파이프라인 설정 수정 실패' });
    }
  });

  app.delete('/api/language-pipeline/config/:id', requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      await db.delete(pipelineConfigs).where(eq(pipelineConfigs.id, id));
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: '파이프라인 설정 삭제 실패' });
    }
  });

  // ══════════════════════════════════════════════════════════════════════
  // 파이프라인 실행
  // ══════════════════════════════════════════════════════════════════════
  app.post('/api/language-pipeline/run', requireAdmin, async (req, res) => {
    try {
      const { query, strategy, synthesisStrategy, topK, skipCognitiveSearch, context } =
        z.object({
          query: z.string().min(1),
          strategy: z.enum(['single_best', 'top_k', 'all_experts']).optional(),
          synthesisStrategy: z.enum(['weighted_merge', 'chain_of_thought', 'voting', 'best_only']).optional(),
          topK: z.number().int().min(1).max(10).optional(),
          skipCognitiveSearch: z.boolean().optional(),
          context: z.string().optional(),
        }).parse(req.body);

      const result = await runLanguagePipeline(query, {
        strategy, synthesisStrategy, topK, skipCognitiveSearch, context,
      });

      res.json(result);
    } catch (e) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: e.errors });
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ error: `파이프라인 실행 실패: ${msg}` });
    }
  });

  // ══════════════════════════════════════════════════════════════════════
  // 실행 히스토리
  // ══════════════════════════════════════════════════════════════════════
  app.get('/api/language-pipeline/runs', requireAdmin, async (req, res) => {
    try {
      const limit = parseInt(String(req.query.limit || '50'), 10);
      const runs = await db.select().from(pipelineRuns)
        .orderBy(desc(pipelineRuns.createdAt))
        .limit(limit);
      res.json(runs);
    } catch (e) {
      res.status(500).json({ error: '실행 히스토리 조회 실패' });
    }
  });

  app.get('/api/language-pipeline/runs/:id', requireAdmin, async (req, res) => {
    try {
      const [run] = await db.select().from(pipelineRuns)
        .where(eq(pipelineRuns.id, req.params.id));
      if (!run) return res.status(404).json({ error: '실행 기록을 찾을 수 없습니다' });
      res.json(run);
    } catch (e) {
      res.status(500).json({ error: '실행 기록 조회 실패' });
    }
  });

  // ══════════════════════════════════════════════════════════════════════
  // 시드 데이터 (초기화)
  // ══════════════════════════════════════════════════════════════════════
  app.post('/api/language-pipeline/seed', requireAdmin, async (_req, res) => {
    try {
      const existingExperts = await db.select().from(expertLlmProfiles).limit(1);
      const existingEmbed = await db.select().from(domainEmbeddingModels).limit(1);

      let seededExperts = 0;
      let seededModels = 0;

      if (existingExperts.length === 0) {
        await db.insert(expertLlmProfiles).values(DEFAULT_EXPERT_PROFILES);
        seededExperts = DEFAULT_EXPERT_PROFILES.length;
      }

      if (existingEmbed.length === 0) {
        await db.insert(domainEmbeddingModels).values(DEFAULT_EMBEDDING_MODELS);
        seededModels = DEFAULT_EMBEDDING_MODELS.length;
      }

      // 기본 파이프라인 설정
      const existingConfig = await db.select().from(pipelineConfigs).limit(1);
      if (existingConfig.length === 0) {
        await db.insert(pipelineConfigs).values({
          name: '기본 파이프라인',
          isActive: true,
          embeddingFusionStrategy: 'weighted',
          baseEmbeddingWeight: '0.4',
          routingStrategy: 'top_k',
          topKExperts: 2,
          synthesisStrategy: 'weighted_merge',
          enableCognitiveSearch: true,
          enableQueryExpansion: true,
          description: '기본 설정으로 자동 생성된 파이프라인',
        });
      }

      res.json({
        success: true,
        seededExperts,
        seededModels,
        message: `전문가 ${seededExperts}개, 임베딩 모델 ${seededModels}개 초기화 완료`,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(500).json({ error: `시드 데이터 초기화 실패: ${msg}` });
    }
  });
}
