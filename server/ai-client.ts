/**
 * AI Client - 하이브리드 모드 (OpenAI + Ollama)
 * 
 * 환경 변수 ALLOW_CLOUD_PROVIDERS에 따라 AI 제공자 선택:
 * - true: OpenAI 우선, Ollama 폴백
 * - false: Ollama 전용 (폐쇄망 모드)
 */
import * as OllamaClient from './ollama-client';
import * as OpenAIClient from './openai-client';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export type GenerationUsage = {
  provider: "openai" | "ollama";
  returnedModel: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
};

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

export type AIProvider = 'openai' | 'ollama';

let currentProvider: AIProvider = 'ollama';

const ALLOW_CLOUD_PROVIDERS = process.env.ALLOW_CLOUD_PROVIDERS === 'true';

export async function detectProvider(): Promise<AIProvider> {
  if (ALLOW_CLOUD_PROVIDERS) {
    try {
      const openaiAvailable = await OpenAIClient.checkAvailable();
      if (openaiAvailable) {
        console.log('✅ Using OpenAI (Replit AI Integrations)');
        currentProvider = 'openai';
        return 'openai';
      }
    } catch (error) {
      console.log('⚠️ OpenAI 사용 불가, Ollama로 폴백:', error instanceof Error ? error.message : 'Unknown error');
    }
  }
  
  try {
    const models = await OllamaClient.listModels();
    const hasAnyModel = models.some(m => 
      m.name.includes('qwen2.5') || 
      m.name.includes('phi3.5') ||
      m.name.includes('phi:2.7b') ||
      m.name.includes('polyglot-ko')
    );
    
    if (hasAnyModel) {
      console.log('✅ Using Ollama (로컬 AI 모델)');
      currentProvider = 'ollama';
      return 'ollama';
    }
    
    const available = await OllamaClient.isOllamaAvailable();
    if (available) {
      console.log('⚠️ Ollama 사용 가능하나 모델 없음. 관리자 페이지에서 모델을 다운로드하세요.');
      currentProvider = 'ollama';
      return 'ollama';
    }
  } catch (error) {
    console.error('⚠️ Ollama 서버 연결 실패:', error instanceof Error ? error.message : 'Unknown error');
  }

  if (ALLOW_CLOUD_PROVIDERS) {
    throw new Error(
      'AI 서비스를 사용할 수 없습니다. ' +
      'OpenAI API 또는 Ollama 서버를 확인하세요.'
    );
  } else {
    throw new Error(
      '폐쇄망 모드: Ollama 서버를 사용할 수 없습니다. ' +
      'Docker Compose로 Ollama 컨테이너를 시작하거나, ' +
      '로컬에서 Ollama를 설치 후 실행하세요. (ollama serve)'
    );
  }
}

export function getCurrentProvider(): AIProvider {
  return currentProvider;
}

export async function* generateChatStream(options: GenerateOptions) {
  if (ALLOW_CLOUD_PROVIDERS && currentProvider === 'openai') {
    try {
      yield* OpenAIClient.generateChatStream(options);
      return;
    } catch (error) {
      console.error('[AI] OpenAI 스트리밍 실패, Ollama 폴백 시도:', error);
    }
  }
  
  const available = await OllamaClient.isOllamaAvailable();
  if (!available) {
    throw new Error(
      `AI 서버를 사용할 수 없습니다. ` +
      `관리자 페이지에서 AI 설정을 확인하세요.`
    );
  }
  
  const ollamaModel = OllamaClient.getOllamaModelName(options.model);
  yield* OllamaClient.generateChatStream({
    ...options,
    model: ollamaModel,
  });
}

export async function generateChat(options: GenerateOptions): Promise<string> {
  if (ALLOW_CLOUD_PROVIDERS && currentProvider === 'openai') {
    try {
      return await OpenAIClient.generateChat(options);
    } catch (error) {
      console.error('[AI] OpenAI 생성 실패, Ollama 폴백 시도:', error);
    }
  }
  
  const available = await OllamaClient.isOllamaAvailable();
  if (!available) {
    throw new Error(
      `AI 서버를 사용할 수 없습니다. ` +
      `관리자 페이지에서 AI 설정을 확인하세요.`
    );
  }
  
  const ollamaModel = OllamaClient.getOllamaModelName(options.model);
  return await OllamaClient.generateChat({
    ...options,
    model: ollamaModel,
  });
}

export async function getProviderStatus(): Promise<{
  provider: AIProvider;
  available: boolean;
  message: string;
}> {
  try {
    const provider = await detectProvider();
    return {
      provider,
      available: true,
      message: provider === 'openai' 
        ? 'OpenAI (Replit AI Integrations)' 
        : 'Ollama (로컬 AI)',
    };
  } catch (error) {
    return {
      provider: currentProvider,
      available: false,
      message: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}
