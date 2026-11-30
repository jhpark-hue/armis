/**
 * 임베딩 모델 다운로드 스크립트 (Ollama 기반)
 * 
 * 📦 Ollama nomic-embed-text 모델 사용 (768차원)
 * 
 * 📥 다운로드 방법:
 *   ollama pull nomic-embed-text:latest
 * 
 * 📥 Docker 환경:
 *   docker exec <ollama-container> ollama pull nomic-embed-text:latest
 * 
 * 📥 모든 모델 한번에 다운로드:
 *   ./scripts/pull-ollama-models.sh
 * 
 * 🔧 환경 설정:
 *   OLLAMA_HOST=http://localhost:11434  (기본값)
 *   OLLAMA_EMBED_MODEL=nomic-embed-text:latest  (기본값)
 * 
 * ℹ️ 이 파일은 레거시 Transformers.js 호환성을 위해 유지됩니다.
 *    새 프로젝트에서는 Ollama를 직접 사용하세요.
 */

import { generateEmbedding, isEmbeddingModelAvailable, getEmbeddingModelName } from './ollama-client';

export interface DownloadProgress {
  status: 'downloading' | 'completed' | 'error';
  message: string;
  progress?: number;
}

/**
 * 임베딩 모델 상태 확인
 */
export async function getModelStatus(): Promise<{
  available: boolean;
  model: string;
  dimensions: number;
  provider: 'ollama';
}> {
  const available = await isEmbeddingModelAvailable();
  
  return {
    available,
    model: getEmbeddingModelName(),
    dimensions: 768, // nomic-embed-text 출력 차원
    provider: 'ollama'
  };
}

/**
 * 임베딩 모델 다운로드 (Ollama 기반)
 * 
 * Ollama 모델은 `ollama pull` 명령어로 다운로드합니다.
 * 이 함수는 모델 상태 확인만 수행합니다.
 */
export async function downloadEmbeddingModel(
  onProgress?: (progress: DownloadProgress) => void
): Promise<{ success: boolean; message: string; modelPath: string }> {
  const modelName = getEmbeddingModelName();
  
  onProgress?.({ status: 'downloading', message: `임베딩 모델 확인 중: ${modelName}` });
  
  try {
    const testEmbedding = await generateEmbedding('테스트 문장입니다.');
    
    if (testEmbedding && testEmbedding.length === 768) {
      onProgress?.({ status: 'completed', message: `모델 사용 가능: ${modelName} (768차원)`, progress: 100 });
      return {
        success: true,
        message: `임베딩 모델 사용 가능: ${modelName}`,
        modelPath: 'ollama://' + modelName
      };
    }
    
    onProgress?.({ status: 'error', message: `모델 다운로드 필요: ${modelName}` });
    return {
      success: false,
      message: `임베딩 모델이 없습니다. 다운로드 방법:\n  ollama pull ${modelName}\n  또는: docker exec <ollama-container> ollama pull ${modelName}`,
      modelPath: ''
    };
    
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    onProgress?.({ status: 'error', message: `모델 확인 실패: ${errorMsg}` });
    
    return {
      success: false,
      message: `Ollama 서버 연결 실패. Ollama가 실행 중인지 확인하세요.\n  다운로드 방법: ollama pull ${modelName}`,
      modelPath: ''
    };
  }
}

/**
 * 모델 존재 여부 확인 (레거시 호환)
 */
export function checkModelExists(): { exists: boolean; path: string; type: 'ollama' | 'none' } {
  // Ollama 모델은 서버에 저장되므로 동기적으로 확인 불가
  // 비동기 버전인 getModelStatus()를 사용하세요
  return {
    exists: false,
    path: '',
    type: 'none'
  };
}

// CLI 실행
const isMainModule = process.argv[1] && process.argv[1].includes('download-embedding-model');

if (isMainModule) {
  const args = process.argv.slice(2);
  const showHelp = args.includes('--help') || args.includes('-h');
  const statusOnly = args.includes('--status') || args.includes('-s');
  
  if (showHelp) {
    console.log(`
📦 임베딩 모델 관리 (Ollama 기반)

사용법:
  npx tsx server/download-embedding-model.ts [옵션]

옵션:
  -h, --help    도움말 표시
  -s, --status  모델 상태 확인

📥 모델 다운로드:
  ollama pull nomic-embed-text:latest

📥 Docker 환경:
  docker exec <ollama-container> ollama pull nomic-embed-text:latest

📥 모든 모델 한번에:
  ./scripts/pull-ollama-models.sh
`);
    process.exit(0);
  }
  
  if (statusOnly) {
    getModelStatus().then((status) => {
      console.log('📊 임베딩 모델 상태:');
      console.log('   사용 가능:', status.available ? '✅ 예' : '❌ 아니오');
      console.log('   모델:', status.model);
      console.log('   차원:', status.dimensions);
      console.log('   제공자:', status.provider);
      process.exit(status.available ? 0 : 1);
    });
  } else {
    downloadEmbeddingModel((progress) => {
      console.log(`[${progress.status}] ${progress.message}`);
    }).then((result) => {
      if (result.success) {
        console.log('\n✅ 성공:', result.message);
        process.exit(0);
      } else {
        console.error('\n❌ 실패:', result.message);
        process.exit(1);
      }
    });
  }
}
