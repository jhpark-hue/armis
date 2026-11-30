import type { GenerationUsage } from "./ai-client";
/**
 * OpenAI Client - Replit AI 통합 사용 (선택적)
 * 
 * Replit AI Integrations를 통해 OpenAI API에 접근합니다.
 * 폐쇄망 환경에서는 Ollama만 사용하므로 OpenAI 초기화를 건너뜁니다.
 * 
 * 지원 모델: gpt-5, gpt-5-mini, gpt-4o, gpt-4o-mini 등
 */
import OpenAI from 'openai';
import pLimit from 'p-limit';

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
  onUsage?: (usage: GenerationUsage) => void;
}

// Lazy initialization - OpenAI 클라이언트를 필요할 때만 생성
let openaiClient: OpenAI | null = null;
let openaiInitialized = false;  // 초기화 시도 여부 플래그

function getOpenAIClient(): OpenAI | null {
  // 이미 초기화 시도했으면 캐시된 결과 반환 (로그 중복 방지)
  if (openaiInitialized) {
    return openaiClient;
  }
  
  openaiInitialized = true;
  
  // Replit AI Integration 환경 변수 확인
  const baseURL = process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
  const apiKey = process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
  
  // 일반 OPENAI_API_KEY도 확인 (폴백)
  const fallbackApiKey = process.env.OPENAI_API_KEY;
  
  // ALLOW_CLOUD_PROVIDERS가 true이면 OpenAI 사용
  const allowCloud = process.env.ALLOW_CLOUD_PROVIDERS === 'true';
  
  if (allowCloud && baseURL && apiKey) {
    // Replit AI Integration 사용
    openaiClient = new OpenAI({ baseURL, apiKey });
    console.log('[OpenAI] Replit AI Integration으로 초기화됨');
    return openaiClient;
  } else if (allowCloud && fallbackApiKey) {
    // 일반 OpenAI API 사용
    openaiClient = new OpenAI({ apiKey: fallbackApiKey });
    console.log('[OpenAI] 일반 API 키로 초기화됨');
    return openaiClient;
  }
  
  // 폐쇄망 모드: OpenAI 비활성화
  console.log('[OpenAI] 폐쇄망 모드 - Ollama 전용 운영');
  return null;
}

const limit = pLimit(2);

export const OPENAI_MODEL_MAPPING: Record<string, string> = {
  'GPT-5': 'gpt-5',
  'GPT-5 Mini': 'gpt-5-mini',
  'GPT-4o': 'gpt-4o',
  'GPT-4o Mini': 'gpt-4o-mini',
  'gpt-5': 'gpt-5',
  'gpt-5-mini': 'gpt-5-mini',
  'gpt-4o': 'gpt-4o',
  'gpt-4o-mini': 'gpt-4o-mini',
};

export function getOpenAIModel(dbModelName: string): string {
  return OPENAI_MODEL_MAPPING[dbModelName] || 'gpt-4o-mini';
}

function isRateLimitError(error: any): boolean {
  const errorMsg = error?.message || String(error);
  return (
    errorMsg.includes("429") ||
    errorMsg.includes("RATELIMIT_EXCEEDED") ||
    errorMsg.toLowerCase().includes("quota") ||
    errorMsg.toLowerCase().includes("rate limit")
  );
}

export async function checkAvailable(): Promise<boolean> {
  const client = getOpenAIClient();
  if (!client) {
    return false;
  }
  
  try {
    const response = await client.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [{ role: 'user', content: 'test' }],
      max_completion_tokens: 5,
    });
    return !!response.choices[0]?.message?.content;
  } catch (error) {
    console.error('[OpenAI] Availability check failed:', error);
    return false;
  }
}

export async function* generateChatStream(options: GenerateOptions): AsyncGenerator<string> {
  const client = getOpenAIClient();
  if (!client) {
    throw new Error('OpenAI client not available - API key not configured');
  }
  
  const { messages, temperature = 0.7, max_tokens } = options;
  const model = getOpenAIModel(options.model);
  
  console.log(`[OpenAI] Starting streaming chat with model: ${model} (requested: ${options.model})`);
  
  let returnedModel: string | null = null;
  let inputTokens: number | null = null;
  let outputTokens: number | null = null;
  try {
    const response = await client.chat.completions.create({
      model,
      messages,
      stream: true,
      ...(options.onUsage && new URL(client.baseURL).hostname === "api.openai.com" && {
        stream_options: { include_usage: true },
      }),
      ...(max_tokens && { max_completion_tokens: max_tokens }),
    });
    
    let chunkCount = 0;
    for await (const chunk of response) {
      returnedModel = chunk.model || returnedModel;
      inputTokens = chunk.usage?.prompt_tokens ?? inputTokens;
      outputTokens = chunk.usage?.completion_tokens ?? outputTokens;
      const content = chunk.choices[0]?.delta?.content;
      if (content) {
        chunkCount++;
        yield content;
      }
    }
    console.log(`[OpenAI] Streaming completed: ${chunkCount} chunks`);
  } catch (error: any) {
    console.error(`[OpenAI] Streaming error:`, error?.message || error);
    throw error;
  } finally {
    options.onUsage?.({ provider: "openai", returnedModel, inputTokens, outputTokens });
  }
}

/**
 * OpenAI Embedding 생성 (Ollama 폴백용)
 * text-embedding-3-small 모델 사용 (1536차원)
 */
// 임베딩 상태 추적 (반복 로그 방지)
let openaiEmbeddingErrorLogged = false;
let openaiEmbeddingSuccessLogged = false;

export async function generateEmbedding(text: string): Promise<number[] | null> {
  const client = getOpenAIClient();
  if (!client) {
    if (!openaiEmbeddingErrorLogged) {
      console.log('[OpenAI Embedding] Client not available');
      openaiEmbeddingErrorLogged = true;
    }
    return null;
  }
  
  try {
    const response = await client.embeddings.create({
      model: 'text-embedding-3-small',
      input: text.substring(0, 8000), // Max 8K tokens
    });
    
    const embedding = response.data[0]?.embedding;
    if (!embedding) {
      if (!openaiEmbeddingErrorLogged) {
        console.log('[OpenAI Embedding] Empty embedding returned');
        openaiEmbeddingErrorLogged = true;
      }
      return null;
    }
    
    // 성공 로그는 첫 번째만
    if (!openaiEmbeddingSuccessLogged) {
      console.log(`[OpenAI Embedding] Generated ${embedding.length}-dim embedding`);
      openaiEmbeddingSuccessLogged = true;
    }
    return embedding;
  } catch (error) {
    // 첫 번째 실패 시에만 로그 출력
    if (!openaiEmbeddingErrorLogged) {
      console.error('[OpenAI Embedding] Failed:', error instanceof Error ? error.message : 'Unknown error');
      openaiEmbeddingErrorLogged = true;
    }
    return null;
  }
}

export async function generateChat(options: GenerateOptions): Promise<string> {
  const client = getOpenAIClient();
  if (!client) {
    throw new Error('OpenAI client not available - API key not configured');
  }
  
  const { messages, temperature = 0.7, max_tokens } = options;
  const model = getOpenAIModel(options.model);
  
  return limit(async () => {
    let retries = 0;
    const maxRetries = 3;
    
    while (retries < maxRetries) {
      try {
        const response = await client.chat.completions.create({
          model,
          messages,
          ...(max_tokens && { max_completion_tokens: max_tokens }),
        });
        
        return response.choices[0]?.message?.content || '';
      } catch (error: any) {
        if (isRateLimitError(error) && retries < maxRetries - 1) {
          retries++;
          const delay = Math.pow(2, retries) * 1000;
          console.log(`[OpenAI] Rate limited, retrying in ${delay}ms...`);
          await new Promise(resolve => setTimeout(resolve, delay));
          continue;
        }
        throw error;
      }
    }
    
    throw new Error('Max retries exceeded');
  });
}
