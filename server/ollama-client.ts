import type { GenerationUsage } from "./ai-client";
import { Ollama } from 'ollama';
import os from 'os';

const OLLAMA_HOST = process.env.OLLAMA_HOST || 'http://localhost:11440';
// 타임아웃: 첫 추론 시 모델 로딩 시간 고려 (환경 변수로 설정 가능)
const OLLAMA_TIMEOUT_MS = parseInt(process.env.OLLAMA_TIMEOUT || '180000', 10); // 기본 3분
// 임베딩 전용 타임아웃: 임베딩은 LLM보다 훨씬 빠르므로 짧게 설정 (기본 15초)
const EMBEDDING_TIMEOUT_MS = parseInt(process.env.OLLAMA_EMBEDDING_TIMEOUT || '15000', 10);
// VLM OCR 전용 타임아웃: 이미지 처리는 더 오래 걸림 (기본 10분)
const VLM_OCR_TIMEOUT_MS = parseInt(process.env.OLLAMA_VLM_TIMEOUT || '600000', 10);

// CPU 병렬 처리 설정
// num_thread: 모델 추론에 사용할 CPU 스레드 수 (기본값: CPU 코어 수 - 2, 최소 1)
const CPU_CORES = os.cpus().length;
const TOTAL_MEMORY_GB = Math.round(os.totalmem() / (1024 ** 3));

// 환경 변수 파싱 (NaN 검증 포함)
const parseEnvInt = (envVar: string | undefined, defaultValue: number): number => {
  if (!envVar) return defaultValue;
  const parsed = parseInt(envVar, 10);
  if (isNaN(parsed) || parsed < 1) {
    console.warn(`[Ollama] Invalid value for ${envVar}, using default: ${defaultValue}`);
    return defaultValue;
  }
  return parsed;
};

// Intel Iris Xe Graphics 최적화: 환경 변수로 명시적 활성화 필요
// 32GB RAM만으로는 GPU 존재를 가정하지 않음 (CPU-only 시스템 호환성)
const isIntelIGPUOptimized = process.env.INTEL_IGPU_OPTIMIZED === 'true';
const isHighMemorySystem = TOTAL_MEMORY_GB >= 32;
const isUltraMemorySystem = TOTAL_MEMORY_GB >= 56; // 64GB 환경

// 스레드 수: 64GB 환경에서는 더 많은 CPU 코어 활용 (10코어 기준)
const OLLAMA_NUM_THREADS = parseEnvInt(
  process.env.OLLAMA_NUM_THREADS, 
  isUltraMemorySystem 
    ? Math.max(6, CPU_CORES - 2)   // 64GB: 코어-2 (최소 6)
    : (isHighMemorySystem 
      ? Math.max(4, CPU_CORES - 4) // 32GB: 코어-4 (최소 4)
      : Math.max(1, CPU_CORES - 2)) // 8GB: 코어-2 (최소 1)
);

// 동시 요청 수: 64GB 환경에서는 더 많은 동시 요청 허용
const OLLAMA_NUM_PARALLEL = parseEnvInt(
  process.env.OLLAMA_NUM_PARALLEL,
  isUltraMemorySystem ? 6 : (isHighMemorySystem ? 4 : 2) // 64GB: 6, 32GB: 4, 8GB: 2
);

// num_ctx (컨텍스트 윈도우): 32GB에서 32b 모델 사용 시 메모리 최적화 필요
const OLLAMA_NUM_CTX = parseEnvInt(
  process.env.OLLAMA_NUM_CTX,
  isUltraMemorySystem ? 8192 : (isHighMemorySystem ? 2048 : 1024) // 32GB: 2048 (메모리 절약)
);

// num_batch (배치 크기): 32GB에서는 작은 배치로 메모리 절약
const OLLAMA_NUM_BATCH = parseEnvInt(
  process.env.OLLAMA_NUM_BATCH,
  isUltraMemorySystem ? 1024 : (isHighMemorySystem ? 256 : 128) // 32GB: 256 (메모리 절약)
);

// keep_alive (모델 메모리 유지 시간): 대형 모델은 빨리 언로드
// 32GB RAM에서 32b(~20GB) 모델 상주 시 다른 모델 로드 불가
const OLLAMA_KEEP_ALIVE_LARGE = process.env.OLLAMA_KEEP_ALIVE_LARGE || '2m';  // 32b+ 모델: 2분
const OLLAMA_KEEP_ALIVE_MEDIUM = process.env.OLLAMA_KEEP_ALIVE_MEDIUM || '5m'; // 7b-14b 모델: 5분
const OLLAMA_KEEP_ALIVE_SMALL = process.env.OLLAMA_KEEP_ALIVE_SMALL || '10m';  // 3b 이하: 10분

// num_gpu (GPU 레이어 수): Intel iGPU 활성화 시에만 GPU 사용
// -1은 전체 모델을 GPU에 로드, 0은 CPU-only
// 주의: INTEL_IGPU_OPTIMIZED=true 설정 시에만 GPU 사용 (32GB RAM만으로는 활성화 안 함)
const OLLAMA_NUM_GPU = parseEnvInt(
  process.env.OLLAMA_NUM_GPU,
  isIntelIGPUOptimized ? -1 : 0 // 명시적 활성화 시에만 GPU 사용
);

console.log(`[Ollama] 시스템 감지: ${TOTAL_MEMORY_GB}GB RAM, ${CPU_CORES} cores`);
console.log(`[Ollama] 최적화 모드: ultra=${isUltraMemorySystem}, high=${isHighMemorySystem}, Intel iGPU=${isIntelIGPUOptimized}`);
console.log(`[Ollama] 설정: ${OLLAMA_NUM_THREADS} threads, ${OLLAMA_NUM_PARALLEL} concurrent, ctx: ${OLLAMA_NUM_CTX}, batch: ${OLLAMA_NUM_BATCH}, gpu_layers: ${OLLAMA_NUM_GPU}`);

export const ollama = new Ollama({
  host: OLLAMA_HOST,
  fetch: async (url, options) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), OLLAMA_TIMEOUT_MS);
    
    try {
      const response = await fetch(url, {
        ...options,
        signal: controller.signal,
      });
      clearTimeout(timeout);
      return response;
    } catch (error) {
      clearTimeout(timeout);
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error(`Ollama connection timeout (${OLLAMA_TIMEOUT_MS}ms). Ollama 서버가 실행 중인지 확인하세요.`);
      }
      throw error;
    }
  },
});

// 임베딩 전용 클라이언트: 짧은 타임아웃(기본 15초)으로 LLM 추론과 독립 동작
// LLM 추론 중에 임베딩이 함께 블로킹되는 문제를 방지
const ollamaEmbeddingClient = new Ollama({
  host: OLLAMA_HOST,
  fetch: async (url, options) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), EMBEDDING_TIMEOUT_MS);
    
    try {
      const response = await fetch(url, {
        ...options,
        signal: controller.signal,
      });
      clearTimeout(timeout);
      return response;
    } catch (error) {
      clearTimeout(timeout);
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error(`Embedding timeout (${EMBEDDING_TIMEOUT_MS}ms). nomic-embed-text 모델이 로드 중이거나 Ollama가 과부하 상태입니다.`);
      }
      throw error;
    }
  },
});

// Ollama 연결 상태 체크
let ollamaAvailable: boolean | null = null;
let lastCheckTime = 0;
const CHECK_INTERVAL = 10000; // 10초마다 재체크 (성능 개선)

export async function isOllamaAvailable(): Promise<boolean> {
  const now = Date.now();
  
  // 캐시된 결과 사용 (30초 이내)
  if (ollamaAvailable !== null && now - lastCheckTime < CHECK_INTERVAL) {
    return ollamaAvailable;
  }
  
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000); // 5초 체크 (Docker용)
    
    const response = await fetch(`${OLLAMA_HOST}/api/tags`, {
      signal: controller.signal,
    });
    
    clearTimeout(timeout);
    ollamaAvailable = response.ok;
    lastCheckTime = now;
    
    if (!ollamaAvailable) {
      console.warn(`[Ollama] Server responded with status ${response.status}`);
    }
    
    return ollamaAvailable;
  } catch (error) {
    ollamaAvailable = false;
    lastCheckTime = now;
    console.warn('[Ollama] Server not available:', error instanceof Error ? error.message : 'Unknown error');
    return false;
  }
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface GenerateOptions {
  model: string;
  messages: ChatMessage[];
  stream?: boolean;
  temperature?: number;
  max_tokens?: number;
  contextTokens?: number;
  responseFormat?: "json";
  onUsage?: (usage: GenerationUsage) => void;
}

// 간단한 세마포어 구현
class Semaphore {
  private permits: number;
  private queue: Array<() => void> = [];

  constructor(permits: number) {
    this.permits = permits;
  }

  async acquire(): Promise<() => void> {
    if (this.permits > 0) {
      this.permits--;
      return () => this.release();
    }

    return new Promise<() => void>((resolve) => {
      this.queue.push(() => {
        this.permits--;
        resolve(() => this.release());
      });
    });
  }

  private release(): void {
    this.permits++;
    const next = this.queue.shift();
    if (next) {
      next();
    }
  }
}

const streamingSemaphore = new Semaphore(OLLAMA_NUM_PARALLEL);

/**
 * 모델 크기에 따른 keep_alive 설정
 * 32GB RAM에서 대형 모델은 빨리 언로드하여 다른 모델 사용 가능하게 함
 */
function getKeepAliveForModel(modelName: string): string {
  const lowerName = modelName.toLowerCase();
  
  // 대형 모델 (32b, 70b, 72b 등)
  if (lowerName.includes('32b') || lowerName.includes('70b') || lowerName.includes('72b') || 
      lowerName.includes('65b') || lowerName.includes('34b')) {
    console.log(`[Ollama] Large model detected (${modelName}), keep_alive: ${OLLAMA_KEEP_ALIVE_LARGE}`);
    return OLLAMA_KEEP_ALIVE_LARGE;
  }
  
  // 중형 모델 (7b, 8b, 14b)
  if (lowerName.includes('7b') || lowerName.includes('8b') || lowerName.includes('14b') || 
      lowerName.includes('13b')) {
    console.log(`[Ollama] Medium model detected (${modelName}), keep_alive: ${OLLAMA_KEEP_ALIVE_MEDIUM}`);
    return OLLAMA_KEEP_ALIVE_MEDIUM;
  }
  
  // 소형 모델 (3b, 1.5b, 0.5b 등)
  console.log(`[Ollama] Small model detected (${modelName}), keep_alive: ${OLLAMA_KEEP_ALIVE_SMALL}`);
  return OLLAMA_KEEP_ALIVE_SMALL;
}

export async function* generateChatStream(options: GenerateOptions) {
  const { model, messages, temperature = 0.3, max_tokens } = options;

  // 동시 요청 제한: 스트리밍 전체 수명 주기 동안 슬롯 유지
  const release = await streamingSemaphore.acquire();
  const keepAlive = getKeepAliveForModel(model);
  
  let returnedModel: string | null = null;
  let inputTokens: number | null = null;
  let outputTokens: number | null = null;
  try {
    const response = await ollama.chat({
      model,
      messages,
      stream: true,
      keep_alive: keepAlive,
      options: {
        temperature,
        num_thread: OLLAMA_NUM_THREADS,
        num_ctx: OLLAMA_NUM_CTX,
        num_batch: OLLAMA_NUM_BATCH,
        num_gpu: OLLAMA_NUM_GPU,
        ...(max_tokens && { num_predict: max_tokens }),
      },
    });

    for await (const part of response) {
      returnedModel = part.model || returnedModel;
      if (part.done) {
        inputTokens = part.prompt_eval_count ?? null;
        outputTokens = part.eval_count ?? null;
      }
      if (part.message?.content) {
        yield part.message.content;
      }
    }
  } catch (error) {
    console.error('[Ollama] Generation error:', error);
    throw new Error(`Ollama generation failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
  } finally {
    // 스트리밍 완료 또는 에러 발생 시 슬롯 해제
    release();
    options.onUsage?.({ provider: "ollama", returnedModel, inputTokens, outputTokens });
  }
}

export async function generateChat(options: GenerateOptions): Promise<string> {
  const { model, messages, temperature = 0.3, max_tokens } = options;

  // 동시 요청 제한: 스트리밍과 동일한 세마포어 사용
  const release = await streamingSemaphore.acquire();
  const keepAlive = getKeepAliveForModel(model);
  
  try {
    const response = await ollama.chat({
      model,
      messages,
      stream: false,
      ...(options.responseFormat && { format: options.responseFormat }),
      keep_alive: keepAlive,
      options: {
        temperature,
        num_thread: OLLAMA_NUM_THREADS,
        num_ctx: options.contextTokens ?? OLLAMA_NUM_CTX,
        num_batch: OLLAMA_NUM_BATCH,
        num_gpu: OLLAMA_NUM_GPU,
        ...(max_tokens && { num_predict: max_tokens }),
      },
    });

    return response.message.content;
  } catch (error) {
    console.error('[Ollama] Generation error:', error);
    throw new Error(`Ollama generation failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
  } finally {
    // 완료 또는 에러 발생 시 슬롯 해제
    release();
  }
}

export async function listModels() {
  try {
    const response = await ollama.list();
    return response.models;
  } catch (error) {
    console.error('[Ollama] List models error:', error);
    return [];
  }
}

export async function pullModel(modelName: string) {
  try {
    console.log(`[Ollama] Pulling model: ${modelName}...`);
    await ollama.pull({ model: modelName, stream: false });
    console.log(`[Ollama] Model ${modelName} pulled successfully`);
    return true;
  } catch (error) {
    console.error(`[Ollama] Failed to pull model ${modelName}:`, error);
    return false;
  }
}

export async function checkModelExists(modelName: string): Promise<boolean> {
  try {
    const models = await listModels();
    return models.some((m) => m.name === modelName || m.name === `${modelName}:latest`);
  } catch (error) {
    console.error('[Ollama] Check model error:', error);
    return false;
  }
}

// 임베딩 모델 설정
const EMBEDDING_MODEL = process.env.OLLAMA_EMBED_MODEL || 'nomic-embed-text:latest';
let embeddingModelAvailable: boolean | null = null;
let embeddingModelCheckedAt = 0;
const EMBEDDING_CHECK_INTERVAL = 60000; // 1분마다 재체크

/**
 * Ollama 임베딩 생성
 * Intent 분류 및 RAG에 사용
 * @param text 임베딩할 텍스트
 * @returns 768 차원 임베딩 벡터 또는 null (모델 불가 시)
 */
export async function generateEmbedding(text: string): Promise<number[] | null> {
  const now = Date.now();
  
  // 캐시된 불가 상태 사용
  if (embeddingModelAvailable === false && now - embeddingModelCheckedAt < EMBEDDING_CHECK_INTERVAL) {
    return null;
  }
  
  try {
    // 임베딩 전용 클라이언트 사용: 15초 타임아웃으로 LLM 추론과 독립 동작
    const response = await ollamaEmbeddingClient.embeddings({
      model: EMBEDDING_MODEL,
      prompt: text,
    });
    
    embeddingModelAvailable = true;
    embeddingModelCheckedAt = now;
    
    return response.embedding;
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    
    // 모델 다운로드 안내 (처음 실패 시에만)
    if (embeddingModelAvailable !== false) {
      console.log(`ℹ️ [Ollama Embedding] 임베딩 모델 사용 불가: ${errorMsg}`);
      console.log(`   다운로드 방법: ./scripts/pull-ollama-models.sh`);
      console.log(`   또는: docker exec <ollama-container> ollama pull ${EMBEDDING_MODEL}`);
    }
    
    embeddingModelAvailable = false;
    embeddingModelCheckedAt = now;
    return null;
  }
}

/**
 * 여러 텍스트의 임베딩 일괄 생성
 * @param texts 임베딩할 텍스트 배열
 * @returns 임베딩 벡터 배열 또는 null (모델 불가 시)
 */
export async function generateEmbeddings(texts: string[]): Promise<number[][] | null> {
  const embeddings: number[][] = [];
  
  for (const text of texts) {
    const embedding = await generateEmbedding(text);
    if (!embedding) {
      return null; // 하나라도 실패하면 전체 실패
    }
    embeddings.push(embedding);
  }
  
  return embeddings;
}

/**
 * 임베딩 모델 사용 가능 여부 확인
 */
export async function isEmbeddingModelAvailable(): Promise<boolean> {
  if (embeddingModelAvailable !== null) {
    return embeddingModelAvailable;
  }
  
  // 테스트 임베딩 생성
  const testEmbedding = await generateEmbedding('테스트');
  return testEmbedding !== null;
}

/**
 * 임베딩 모델 정보 반환
 */
export function getEmbeddingModelName(): string {
  return EMBEDDING_MODEL;
}

export const OLLAMA_MODEL_MAPPING: Record<string, string> = {
  // Ollama 모델 path (현재 seed.ts에서 사용)
  'qwen2.5:3b-instruct': 'qwen2.5:3b-instruct',
  'qwen2.5:1.5b-instruct': 'qwen2.5:1.5b-instruct',
  'qwen2.5:7b-instruct': 'qwen2.5:7b-instruct',
  'qwen2.5:0.5b-instruct': 'qwen2.5:0.5b-instruct', // 경량 모델 (Intel iGPU 권장)
  'phi:2.7b': 'phi:2.7b', // 통계 분석 전용 (수학/STEM 최적화)
  'phi3.5:3.8b-mini-instruct-q4_K_M': 'phi3.5:3.8b-mini-instruct-q4_K_M', // INT4 양자화
  'nomic-embed-text:latest': 'nomic-embed-text:latest', // 임베딩
  
  // DB display name (프론트엔드에서 선택 시 사용)
  'Qwen2.5:3B-Instruct (로컬)': 'qwen2.5:3b-instruct',
  'Qwen2.5:1.5B-Instruct (로컬)': 'qwen2.5:1.5b-instruct',
  'Qwen2.5:7B-Instruct (로컬)': 'qwen2.5:7b-instruct',
  'Qwen2.5:0.5B-Instruct (경량)': 'qwen2.5:0.5b-instruct', // 경량 모델
  'Phi-2 2.7B (통계 분석)': 'phi:2.7b',
  'Phi-3.5 Mini Q4 (Intel iGPU)': 'phi3.5:3.8b-mini-instruct-q4_K_M', // INT4 양자화
  'Nomic Embed (임베딩)': 'nomic-embed-text:latest',
  
  // 레거시 HuggingFace path (하위 호환성)
  'Qwen/Qwen2.5-3B-Instruct': 'qwen2.5:3b-instruct',
  'Qwen/Qwen2.5-Math-1.5B-Instruct': 'qwen2.5:1.5b-instruct',
  'Qwen/Qwen2.5-7B-Instruct': 'qwen2.5:7b-instruct',
  'microsoft/phi-2': 'phi:2.7b',
};

// Intel Iris Xe Graphics 권장 모델 (INT4 양자화, 메모리 효율적)
export const INTEL_IGPU_RECOMMENDED_MODELS = [
  'qwen2.5:0.5b-instruct',      // ~500MB, 초경량
  'qwen2.5:1.5b-instruct',      // ~1.5GB, 균형
  'phi3.5:3.8b-mini-instruct-q4_K_M', // ~2.5GB INT4, 고품질
  'phi:2.7b',                   // ~2.7GB, 통계/수학 특화
];

// 시스템 환경별 권장 모델
export function getRecommendedModelsForSystem(): string[] {
  // Intel iGPU 활성화 또는 고메모리 시스템에서는 더 큰 모델도 권장
  if (isIntelIGPUOptimized || isHighMemorySystem) {
    return INTEL_IGPU_RECOMMENDED_MODELS;
  }
  // 저메모리 시스템에서는 경량 모델만 권장
  return ['qwen2.5:0.5b-instruct', 'qwen2.5:1.5b-instruct'];
}

export function getOllamaModelName(dbModelName: string): string {
  return process.env.OLLAMA_TEXT_MODEL?.trim() || OLLAMA_MODEL_MAPPING[dbModelName] || 'qwen2.5:3b-instruct';
}

// ============================================================================
// VLM (Vision Language Model) 기반 OCR 기능
// 폐쇄망 환경에서 Tesseract.js 대신 사용
// ============================================================================

// VLM OCR 모델 설정 (환경 변수로 오버라이드 가능)
// 권장: moondream (1.8B, 경량), llava (7B, 범용), llama3.2-vision (11B, 고정확도)
const VLM_OCR_MODEL = process.env.OLLAMA_VLM_MODEL || 'moondream';

// VLM OCR 모델 사용 가능 여부 캐시
let vlmOcrModelAvailable: boolean | null = null;
let vlmOcrModelCheckedAt = 0;
const VLM_CHECK_INTERVAL = 60000; // 1분마다 재체크

/**
 * VLM OCR 모델 사용 가능 여부 확인
 */
export async function isVlmOcrModelAvailable(): Promise<boolean> {
  const now = Date.now();
  
  // 캐시된 결과 사용
  if (vlmOcrModelAvailable !== null && now - vlmOcrModelCheckedAt < VLM_CHECK_INTERVAL) {
    return vlmOcrModelAvailable;
  }
  
  try {
    const models = await listModels();
    // moondream, llava, llama3.2-vision 등 VLM 모델 검색
    const vlmModels = ['moondream', 'llava', 'llama3.2-vision', 'minicpm-v', 'granite3.2-vision'];
    vlmOcrModelAvailable = models.some(m => 
      vlmModels.some(vlm => m.name.toLowerCase().includes(vlm))
    );
    vlmOcrModelCheckedAt = now;
    
    if (!vlmOcrModelAvailable) {
      console.log(`ℹ️ [Ollama VLM] VLM OCR 모델 없음. 이미지 OCR을 위해 다음 중 하나를 설치하세요:`);
      console.log(`   ollama pull moondream      # 1.8B, 경량, CPU 가능`);
      console.log(`   ollama pull llava          # 7B, 범용`);
      console.log(`   ollama pull llama3.2-vision # 11B, 고정확도`);
    }
    
    return vlmOcrModelAvailable;
  } catch (error) {
    vlmOcrModelAvailable = false;
    vlmOcrModelCheckedAt = now;
    return false;
  }
}

/**
 * 사용 가능한 VLM OCR 모델 이름 반환
 */
export async function getAvailableVlmModel(): Promise<string | null> {
  try {
    const models = await listModels();
    
    // 우선순위: 환경 변수 지정 모델 > moondream > llava > llama3.2-vision
    const envModel = VLM_OCR_MODEL;
    const preferredModels = [envModel, 'moondream', 'llava', 'llama3.2-vision', 'minicpm-v'];
    
    for (const preferred of preferredModels) {
      const found = models.find(m => m.name.toLowerCase().includes(preferred.toLowerCase()));
      if (found) {
        return found.name;
      }
    }
    
    return null;
  } catch (error) {
    return null;
  }
}

/**
 * VLM 모델별 최적 설정
 */
interface VlmModelConfig {
  contextWindow: number;
  temperature: number;
  numPredict: number;
  prompt: (language: string, isKorean: boolean) => string;
}

const VLM_MODEL_CONFIGS: Record<string, VlmModelConfig> = {
  'llava': {
    contextWindow: 4096,  // llava: 속도-정확도 균형 (8192은 너무 느림)
    temperature: 0.05,    // 매우 낮은 온도로 정확한 추출
    numPredict: 4096,     // 출력 제한으로 속도 개선
    prompt: (language, isKorean) => isKorean 
      ? `You are an expert OCR system. Extract ALL text from this image accurately.

CRITICAL INSTRUCTIONS:
- Extract text EXACTLY as shown (do not translate or modify)
- Preserve original language (Korean/English/mixed)
- Maintain line breaks, spacing, and paragraph structure
- For tables: use markdown table format with | separators
- For forms: preserve field labels and values
- For math: use LaTeX notation
- Output ONLY the extracted text, no explanations or commentary

Focus on Korean text accuracy: 한글, numbers, and special characters.`
      : `You are an expert OCR system. Extract ALL text from this image accurately.

INSTRUCTIONS:
- Extract text exactly as shown (no translation)
- Preserve line breaks and paragraph structure
- Tables: use markdown format
- Math: use LaTeX notation
- Output only extracted text, no explanations

Language hint: ${language}`,
  },
  'llama3.2-vision': {
    contextWindow: 8192,
    temperature: 0.05,
    numPredict: 8192,
    prompt: (language, isKorean) => isKorean
      ? `OCR Task: Extract all text from this image.

Rules:
1. Extract Korean (한글) and English text exactly as shown
2. Do NOT translate - preserve original text
3. Keep line breaks and formatting
4. Tables → markdown format
5. Output text only, no commentary

Begin extraction:`
      : `OCR Task: Extract all text from this image exactly as shown.
Preserve formatting. Tables use markdown. No explanations.
Language: ${language}`,
  },
  'minicpm-v': {
    contextWindow: 4096,
    temperature: 0.1,
    numPredict: 4096,
    prompt: (language, isKorean) => isKorean
      ? `이미지의 모든 텍스트를 정확히 발췌해 주세요. 한글과 영어 모두 포함. 번역하지 말고 원본 그대로 발췌해 주세요. 표는 마크다운 형식으로 발췌해 주세요.`
      : `Extract all text from this image exactly. No translation. Tables in markdown format.`,
  },
  'moondream': {
    contextWindow: 2048,
    temperature: 0.1,
    numPredict: 2048,
    prompt: (language, isKorean) => `Extract all visible text from this image. Output only the text, preserve formatting.`,
  },
  'default': {
    contextWindow: 4096,
    temperature: 0.1,
    numPredict: 4096,
    prompt: (language, isKorean) => isKorean
      ? `이미지에서 모든 텍스트를 발췌해 주세요. 원본 그대로 출력하고 번역하지 말아 주세요. 표는 마크다운 형식으로 발췌해 주세요.`
      : `Extract all text from this image exactly as shown. Preserve formatting. Tables in markdown.`,
  },
};

/**
 * 모델명으로 설정 가져오기
 */
function getVlmConfig(modelName: string): VlmModelConfig {
  const lowerName = modelName.toLowerCase();
  
  if (lowerName.includes('llava')) return VLM_MODEL_CONFIGS['llava'];
  if (lowerName.includes('llama3.2-vision') || lowerName.includes('llama3.2:vision')) return VLM_MODEL_CONFIGS['llama3.2-vision'];
  if (lowerName.includes('minicpm')) return VLM_MODEL_CONFIGS['minicpm-v'];
  if (lowerName.includes('moondream')) return VLM_MODEL_CONFIGS['moondream'];
  
  return VLM_MODEL_CONFIGS['default'];
}

/**
 * VLM 기반 이미지 OCR (폐쇄망 지원)
 * @param imageBuffer 이미지 버퍼 (PNG, JPG 등)
 * @param language 언어 힌트 (기본: 한국어+영어)
 * @returns 추출된 텍스트
 */
export async function extractTextFromImage(
  imageBuffer: Buffer,
  language: string = 'Korean and English'
): Promise<{ text: string; model: string }> {
  const model = await getAvailableVlmModel();
  
  if (!model) {
    throw new Error(
      'VLM OCR 모델이 설치되지 않았습니다. 폐쇄망 환경에서 이미지 OCR을 사용하려면 다음 중 하나를 설치하세요:\n' +
      '  ollama pull moondream      # 1.8B, 경량, CPU에서도 동작\n' +
      '  ollama pull llava          # 7B, 범용 OCR\n' +
      '  ollama pull llama3.2-vision # 11B, 고정확도 OCR'
    );
  }
  
  // 모델별 최적 설정 가져오기
  const config = getVlmConfig(model);
  
  // 한국어 문서 감지 (language 힌트 기반)
  const isKorean = language.toLowerCase().includes('korean') || 
                   language.includes('한국어') || 
                   language.includes('ko');
  
  // 이미지를 Base64로 인코딩
  const imageBase64 = imageBuffer.toString('base64');
  
  // 모델별 최적화된 프롬프트 생성
  const prompt = config.prompt(language, isKorean);
  
  // 컨텍스트 윈도우: 모델별 설정과 시스템 설정 중 큰 값 사용
  const numCtx = Math.max(config.contextWindow, OLLAMA_NUM_CTX);

  console.log(`[VLM OCR] 모델: ${model}, 이미지 크기: ${(imageBuffer.length / 1024).toFixed(1)}KB, 한국어: ${isKorean}, ctx: ${numCtx}, timeout: ${VLM_OCR_TIMEOUT_MS/1000}s`);
  
  const release = await streamingSemaphore.acquire();
  
  try {
    // VLM OCR 전용 타임아웃 (기본 10분) - 직접 fetch 사용
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), VLM_OCR_TIMEOUT_MS);
    
    const requestBody = {
      model,
      messages: [
        {
          role: 'user',
          content: prompt,
          images: [imageBase64],
        }
      ],
      stream: false,

      options: {
        temperature: config.temperature,
        num_thread: OLLAMA_NUM_THREADS,
        num_ctx: numCtx,
        num_batch: OLLAMA_NUM_BATCH,
        num_gpu: OLLAMA_NUM_GPU,
        num_predict: config.numPredict,
        top_p: 0.9,
        repeat_penalty: 1.1,
      },
    };
    
    const fetchResponse = await fetch(`${OLLAMA_HOST}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
      signal: controller.signal,
    });
    
    clearTimeout(timeoutId);
    
    if (!fetchResponse.ok) {
      throw new Error(`Ollama API 오류: ${fetchResponse.status} ${fetchResponse.statusText}`);
    }
    
    const response = await fetchResponse.json();
    let extractedText = (response.message?.content || '').trim();
    
    // 후처리: 불필요한 프리픽스 제거
    extractedText = extractedText
      .replace(/^(Here is the extracted text:|The text in the image is:|Text extracted:|OCR result:)/i, '')
      .replace(/^(이미지에서 추출한 텍스트:|추출된 텍스트:|텍스트:)/i, '')
      .trim();
    
    console.log(`[VLM OCR] 추출 완료: ${extractedText.length}자`);
    
    return {
      text: extractedText,
      model,
    };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      const timeoutSec = VLM_OCR_TIMEOUT_MS / 1000;
      console.error(`[VLM OCR] 타임아웃 (${timeoutSec}초). 환경변수 OLLAMA_VLM_TIMEOUT으로 조정 가능`);
      throw new Error(`VLM OCR 타임아웃 (${timeoutSec}초 초과). 더 작은 이미지를 사용하거나 OLLAMA_VLM_TIMEOUT 환경변수를 늘려주세요.`);
    }
    const errorMsg = error instanceof Error ? error.message : String(error);
    console.error(`[VLM OCR] 오류: ${errorMsg}`);
    throw new Error(`VLM OCR 실패: ${errorMsg}`);
  } finally {
    release();
  }
}

/**
 * VLM OCR 모델 정보 반환
 */
export function getVlmOcrModelName(): string {
  return VLM_OCR_MODEL;
}
