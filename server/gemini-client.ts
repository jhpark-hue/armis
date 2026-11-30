/**
 * Gemini Client - 비활성화됨 (폐쇄망 모드)
 * 
 * 이 파일은 폐쇄망 운영을 위해 비활성화되었습니다.
 * 모든 AI 처리는 로컬 Ollama 서버를 통해 수행됩니다.
 * 
 * 외부 API 호출이 제거되어 인터넷 연결 없이 운영 가능합니다.
 */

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
}

// 폐쇄망 모드: Gemini 사용 불가
export async function* generateChatStream(_options: GenerateOptions): AsyncGenerator<string> {
  throw new Error('폐쇄망 모드: Google Gemini API는 사용할 수 없습니다. Ollama를 사용하세요.');
}

export async function generateChat(_options: GenerateOptions): Promise<string> {
  throw new Error('폐쇄망 모드: Google Gemini API는 사용할 수 없습니다. Ollama를 사용하세요.');
}

export async function checkAvailable(): Promise<boolean> {
  // 폐쇄망 모드: 항상 false 반환
  return false;
}

export const GEMINI_MODEL_MAPPING: Record<string, string> = {};

export function getGeminiModel(_dbModelName: string): string {
  return '';
}
