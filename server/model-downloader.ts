import { ollama } from './ollama-client';

export interface ModelDownloadProgress {
  model: string;
  status: 'pending' | 'downloading' | 'completed' | 'error';
  progress?: number;
  error?: string;
}

export interface ModelInfo {
  name: string;
  displayName: string;
  size: string;
  purpose: string;
  recommended: 'cpu' | 'gpu' | 'both';
}

// 추천 모델 목록
export const RECOMMENDED_MODELS: ModelInfo[] = [
  {
    name: 'qwen2.5:1.5b-instruct',
    displayName: 'Qwen2.5 1.5B',
    size: '~1.5GB',
    purpose: '경량 범용 대화 및 한국어 지원 (CPU 권장)',
    recommended: 'cpu',
  },
  {
    name: 'qwen2.5:3b-instruct',
    displayName: 'Qwen2.5 3B',
    size: '~2.5GB',
    purpose: '범용 대화, 의도 분석, 한국어 우수',
    recommended: 'both',
  },
  {
    name: 'phi:2.7b',
    displayName: 'Phi-2',
    size: '~2.4GB',
    purpose: '통계 분석 및 수학적 추론 (GSM8k 61.1%)',
    recommended: 'both',
  },
  {
    name: 'qwen2.5:7b-instruct',
    displayName: 'Qwen2.5 7B',
    size: '~5GB',
    purpose: '고성능 대화 및 한국어 지원 (GPU 권장)',
    recommended: 'gpu',
  },
  {
    name: 'nomic-embed-text:latest',
    displayName: 'Nomic Embed',
    size: '~500MB',
    purpose: '텍스트 임베딩 (RAG)',
    recommended: 'both',
  },
];

/**
 * 설치된 모델 목록 조회
 */
export async function listInstalledModels(): Promise<string[]> {
  try {
    const response = await ollama.list();
    return response.models.map(m => m.name);
  } catch (error) {
    console.error('[Model Downloader] Failed to list models:', error);
    return [];
  }
}

/**
 * 특정 모델이 설치되어 있는지 확인
 */
export async function isModelInstalled(modelName: string): Promise<boolean> {
  const installed = await listInstalledModels();
  return installed.some(m => m === modelName || m === `${modelName}:latest`);
}

/**
 * 단일 모델 다운로드
 */
export async function downloadModel(
  modelName: string,
  onProgress?: (progress: ModelDownloadProgress) => void
): Promise<boolean> {
  console.log(`[Model Downloader] Starting download: ${modelName}`);
  
  try {
    // 이미 설치되어 있는지 확인
    if (await isModelInstalled(modelName)) {
      console.log(`[Model Downloader] Model already installed: ${modelName}`);
      onProgress?.({
        model: modelName,
        status: 'completed',
        progress: 100,
      });
      return true;
    }

    onProgress?.({
      model: modelName,
      status: 'downloading',
      progress: 0,
    });

    // Ollama pull 실행
    const stream = await ollama.pull({
      model: modelName,
      stream: true,
    });

    let lastProgress = 0;
    for await (const chunk of stream) {
      if (chunk.status) {
        // 진행률 계산 (완료/전체)
        const progress = chunk.completed && chunk.total
          ? Math.round((chunk.completed / chunk.total) * 100)
          : lastProgress;
        
        lastProgress = progress;
        
        onProgress?.({
          model: modelName,
          status: 'downloading',
          progress,
        });
      }
    }

    console.log(`[Model Downloader] Download completed: ${modelName}`);
    onProgress?.({
      model: modelName,
      status: 'completed',
      progress: 100,
    });
    
    return true;
  } catch (error) {
    console.error(`[Model Downloader] Failed to download ${modelName}:`, error);
    onProgress?.({
      model: modelName,
      status: 'error',
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return false;
  }
}

/**
 * 여러 모델 일괄 다운로드
 */
export async function downloadModels(
  modelNames: string[],
  onProgress?: (progress: ModelDownloadProgress) => void
): Promise<{ success: string[]; failed: string[] }> {
  const success: string[] = [];
  const failed: string[] = [];

  for (const modelName of modelNames) {
    const result = await downloadModel(modelName, onProgress);
    if (result) {
      success.push(modelName);
    } else {
      failed.push(modelName);
    }
  }

  return { success, failed };
}

/**
 * CPU 환경 추천 모델 다운로드
 */
export async function downloadCPUModels(
  onProgress?: (progress: ModelDownloadProgress) => void
): Promise<{ success: string[]; failed: string[] }> {
  const cpuModels = RECOMMENDED_MODELS
    .filter(m => m.recommended === 'cpu' || m.recommended === 'both')
    .map(m => m.name);

  console.log('[Model Downloader] Downloading CPU-optimized models:', cpuModels);
  return downloadModels(cpuModels, onProgress);
}

/**
 * GPU 환경 추천 모델 다운로드
 */
export async function downloadGPUModels(
  onProgress?: (progress: ModelDownloadProgress) => void
): Promise<{ success: string[]; failed: string[] }> {
  const gpuModels = RECOMMENDED_MODELS
    .filter(m => m.recommended === 'gpu' || m.recommended === 'both')
    .map(m => m.name);

  console.log('[Model Downloader] Downloading GPU-optimized models:', gpuModels);
  return downloadModels(gpuModels, onProgress);
}

/**
 * 모델 다운로드 상태 요약
 */
export async function getModelStatus(): Promise<{
  installed: string[];
  missing: string[];
  recommended: ModelInfo[];
}> {
  const installed = await listInstalledModels();
  const recommendedNames = RECOMMENDED_MODELS.map(m => m.name);
  const missing = recommendedNames.filter(
    name => !installed.some(i => i === name || i === `${name}:latest`)
  );

  return {
    installed,
    missing,
    recommended: RECOMMENDED_MODELS,
  };
}
