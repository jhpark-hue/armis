import { pipeline, TextGenerationPipeline, env } from '@xenova/transformers';

// 데이터베이스 모델 path를 LocalModel 타입으로 사용
export type LocalModel = 
  | 'Qwen/Qwen2.5-3B-Instruct'
  | 'microsoft/Phi-3.5-mini-instruct'
  | 'Qwen/Qwen2.5-Math-1.5B-Instruct'
  | 'Xenova/multilingual-e5-small';

interface ModelConfig {
  modelId: string;
  quantized: boolean;
}

// 실제 존재하는 ONNX 모델로 매핑
// 브라우저에서 실행 가능한 경량 모델만 지원
const MODEL_CONFIGS: Record<LocalModel, ModelConfig> = {
  'Qwen/Qwen2.5-3B-Instruct': {
    // 3B 모델은 너무 커서 0.5B 버전 사용
    modelId: 'onnx-community/Qwen2.5-0.5B-Instruct',
    quantized: true,
  },
  'microsoft/Phi-3.5-mini-instruct': {
    // Phi-3.5는 Phi-3-mini 사용
    modelId: 'onnx-community/Phi-3-mini-4k-instruct',
    quantized: true,
  },
  'Qwen/Qwen2.5-Math-1.5B-Instruct': {
    // Math 모델은 0.5B 일반 모델 사용
    modelId: 'onnx-community/Qwen2.5-0.5B-Instruct',
    quantized: true,
  },
  'Xenova/multilingual-e5-small': {
    modelId: 'Xenova/multilingual-e5-small',
    quantized: true,
  },
};

// 폐쇄망 모드 설정 (환경 변수는 Vite에서 VITE_ 접두사 필요)
const OFFLINE_MODE = import.meta.env.VITE_TRANSFORMERS_OFFLINE === '1' || 
                     import.meta.env.VITE_HF_HUB_OFFLINE === '1';

class TransformersModelManager {
  private pipelines: Map<LocalModel, any> = new Map();
  private loadingPromises: Map<LocalModel, Promise<any>> = new Map();
  private loadErrors: Map<LocalModel, string> = new Map();

  async loadModel(modelName: LocalModel, onProgress?: (progress: number) => void): Promise<any> {
    if (this.loadErrors.has(modelName)) {
      throw new Error(this.loadErrors.get(modelName));
    }
    
    if (this.pipelines.has(modelName)) {
      return this.pipelines.get(modelName)!;
    }

    if (this.loadingPromises.has(modelName)) {
      return this.loadingPromises.get(modelName)!;
    }

    const config = MODEL_CONFIGS[modelName];
    
    const loadPromise = (async () => {
      try {
        // 폐쇄망 모드에서는 원격 다운로드 비활성화
        if (OFFLINE_MODE) {
          env.allowRemoteModels = false;
          console.log(`[TransformersJS] 오프라인 모드: 캐시에서 로딩 - ${config.modelId}`);
        }
        
        const generator = await pipeline(
          'text-generation',
          config.modelId,
          {
            progress_callback: (progress: any) => {
              if (progress.status === 'progress' && onProgress) {
                const percent = progress.progress || 0;
                onProgress(percent);
              } else if (progress.status === 'ready' && onProgress) {
                onProgress(100);
              }
            },
          }
        );

        this.pipelines.set(modelName, generator);
        this.loadingPromises.delete(modelName);
        
        return generator;
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        const errorStack = error instanceof Error ? error.stack : '';
        console.error(`[TransformersJS] Failed to load model ${config.modelId}:`, {
          message: errorMessage,
          stack: errorStack,
          error: error
        });
        this.loadingPromises.delete(modelName);
        
        // 폐쇄망 모드에서 더 명확한 오류 메시지
        if (OFFLINE_MODE) {
          const offlineError = 
            `[폐쇄망 모드] 브라우저 캐시에 모델이 없습니다: ${config.modelId}\n` +
            `인터넷 환경에서 먼저 앱을 실행하여 모델을 다운로드하세요.`;
          this.loadErrors.set(modelName, offlineError);
          throw new Error(offlineError);
        }
        
        throw new Error(`모델 로딩 실패: ${errorMessage || 'Hugging Face에서 모델을 다운로드할 수 없습니다.'}`);
      }
    })();

    this.loadingPromises.set(modelName, loadPromise);
    return loadPromise;
  }

  async generate(
    modelName: LocalModel,
    messages: Array<{ role: string; content: string }>,
    options?: {
      maxTokens?: number;
      temperature?: number;
    }
  ): Promise<string> {
    const generator = await this.loadModel(modelName);
    
    const prompt = this.formatMessages(messages);
    
    const result: any = await generator(prompt, {
      max_new_tokens: options?.maxTokens || 512,
      temperature: options?.temperature || 0.7,
      do_sample: true,
      top_p: 0.9,
      return_full_text: false,
    });

    if (Array.isArray(result)) {
      return result[0]?.generated_text || '';
    }
    
    return result?.generated_text || '';
  }

  async *generateStream(
    modelName: LocalModel,
    messages: Array<{ role: string; content: string }>,
    options?: {
      maxTokens?: number;
      temperature?: number;
    }
  ): AsyncGenerator<string, void, unknown> {
    const fullText = await this.generate(modelName, messages, options);
    
    const words = fullText.split(' ');
    for (let i = 0; i < words.length; i++) {
      yield (i > 0 ? ' ' : '') + words[i];
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }

  private formatMessages(messages: Array<{ role: string; content: string }>): string {
    let formatted = '';
    
    for (const msg of messages) {
      if (msg.role === 'system') {
        formatted += `<|im_start|>system\n${msg.content}<|im_end|>\n`;
      } else if (msg.role === 'user') {
        formatted += `<|im_start|>user\n${msg.content}<|im_end|>\n`;
      } else if (msg.role === 'assistant') {
        formatted += `<|im_start|>assistant\n${msg.content}<|im_end|>\n`;
      }
    }
    
    formatted += '<|im_start|>assistant\n';
    
    return formatted;
  }

  isModelLoaded(modelName: LocalModel): boolean {
    return this.pipelines.has(modelName);
  }

  isModelLoading(modelName: LocalModel): boolean {
    return this.loadingPromises.has(modelName);
  }

  unloadModel(modelName: LocalModel): void {
    this.pipelines.delete(modelName);
  }

  unloadAllModels(): void {
    this.pipelines.clear();
    this.loadingPromises.clear();
  }
}

export const modelManager = new TransformersModelManager();
