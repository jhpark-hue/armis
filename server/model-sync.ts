import { storage } from './storage.js';

export interface OcrBoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
}

export interface SyncResult {
  success: boolean;
  added: number;
  removed: number;
  updated: number;
  error?: string;
}

export function categorizeModel(name: string): { category: string; modelType: string; friendlyName: string } {
  const lowerName = name.toLowerCase();
  let friendlyName = name;
  
  if (lowerName.includes('qwen2.5:32b')) {
    friendlyName = 'Qwen 2.5 (32B)';
  } else if (lowerName.includes('qwen2.5:7b')) {
    friendlyName = 'Qwen 2.5 (7B)';
  } else if (lowerName.includes('qwen2.5:3b')) {
    friendlyName = 'Qwen 2.5 (3B)';
  } else if (lowerName.includes('qwen2.5:1.5b')) {
    friendlyName = 'Qwen 2.5 (1.5B)';
  } else if (lowerName.includes('qwen2.5:0.5b')) {
    friendlyName = 'Qwen 2.5 (0.5B)';
  } else if (lowerName.includes('phi4:14b') || lowerName.includes('phi-4')) {
    friendlyName = 'Phi-4 (14B)';
  } else if (lowerName.includes('phi:2.7b') || lowerName.includes('phi-2')) {
    friendlyName = 'Phi-2 (2.7B)';
  } else if (lowerName.includes('nomic-embed')) {
    friendlyName = 'Nomic Embed Text';
  } else if (lowerName.includes('deepseek-r1')) {
    friendlyName = 'DeepSeek R1';
  } else if (lowerName.includes('llama3.3:70b')) {
    friendlyName = 'Llama 3.3 (70B)';
  } else if (lowerName.includes('mistral:7b')) {
    friendlyName = 'Mistral (7B)';
  }
  
  if (lowerName.includes('embed') || lowerName.includes('nomic')) {
    return { category: '임베딩', modelType: 'secondary', friendlyName };
  }
  if (lowerName.includes('phi') && (lowerName.includes('4') || lowerName.includes('14'))) {
    return { category: '통계 분석', modelType: 'recommended', friendlyName };
  }
  if (lowerName.includes('phi') || lowerName.includes('math')) {
    return { category: '수학', modelType: 'alternative', friendlyName };
  }
  if (lowerName.includes('deepseek') || lowerName.includes('r1')) {
    return { category: '추론', modelType: 'alternative', friendlyName };
  }
  if (lowerName.includes('32b') || lowerName.includes('70b')) {
    return { category: '고성능', modelType: 'recommended', friendlyName };
  }
  if (lowerName.includes('7b')) {
    return { category: '텍스트 생성', modelType: 'recommended', friendlyName };
  }
  if (lowerName.includes('3b') || lowerName.includes('1.5b') || lowerName.includes('0.5b')) {
    return { category: '텍스트 생성', modelType: 'alternative', friendlyName };
  }
  return { category: '일반', modelType: 'alternative', friendlyName };
}

export function formatModelSize(bytes: number): string {
  const gb = bytes / (1024 * 1024 * 1024);
  return gb >= 1 ? `${gb.toFixed(1)} GB` : `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
}

export function isOllamaModelPath(path: string): boolean {
  return path.includes(':') || path.match(/^[a-z0-9-]+$/i) !== null;
}

export async function syncOllamaModels(): Promise<SyncResult> {
  try {
    const { listModels, isOllamaAvailable } = await import('./ollama-client.js');
    
    const available = await isOllamaAvailable();
    if (!available) {
      return { success: false, added: 0, removed: 0, updated: 0, error: 'Ollama 서버에 연결할 수 없습니다.' };
    }
    
    const ollamaModels = await listModels();
    const existingDbModels = await storage.getModels();
    
    const ollamaModelPaths = new Set(ollamaModels.map(m => m.name));
    
    let added = 0;
    let removed = 0;
    let updated = 0;
    
    for (const ollamaModel of ollamaModels) {
      const existingModel = existingDbModels.find(m => m.path === ollamaModel.name);
      const { category, modelType, friendlyName } = categorizeModel(ollamaModel.name);
      
      if (!existingModel) {
        await storage.createModel({
          name: friendlyName,
          path: ollamaModel.name,
          modelType,
          category,
          description: `Ollama 로컬 모델 (${formatModelSize(ollamaModel.size)})`,
          executionOrder: String(100 + added),
          isActive: true,
          downloadStatus: 'ready',
          modelSize: formatModelSize(ollamaModel.size),
        });
        added++;
      } else {
        await storage.updateModel(existingModel.id, {
          modelSize: formatModelSize(ollamaModel.size),
          downloadStatus: 'ready',
          isActive: true,
        });
        updated++;
      }
    }
    
    for (const dbModel of existingDbModels) {
      if (!ollamaModelPaths.has(dbModel.path) && 
          dbModel.downloadStatus === 'ready' &&
          isOllamaModelPath(dbModel.path)) {
        await storage.updateModel(dbModel.id, {
          downloadStatus: 'not_downloaded',
        });
        removed++;
      }
    }
    
    console.log(`[Model Sync] Added: ${added}, Updated: ${updated}, Removed: ${removed}`);
    return { success: true, added, removed, updated };
  } catch (error: any) {
    console.error('[Model Sync] Error:', error);
    return { success: false, added: 0, removed: 0, updated: 0, error: error.message };
  }
}

export async function syncOllamaModelsWithRetry(maxRetries: number = 3, delayMs: number = 2000): Promise<SyncResult> {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const result = await syncOllamaModels();
    if (result.success) {
      return result;
    }
    
    if (attempt < maxRetries) {
      console.log(`[Model Sync] Attempt ${attempt}/${maxRetries} failed, retrying in ${delayMs}ms...`);
      await new Promise(resolve => setTimeout(resolve, delayMs));
      delayMs *= 1.5;
    }
  }
  
  return { success: false, added: 0, removed: 0, updated: 0, error: 'Max retries exceeded' };
}
