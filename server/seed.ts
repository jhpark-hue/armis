import { db } from "./db";
import { models, sasDocuments, platformModules } from "@shared/schema";
import type { InsertModel, InsertPlatformModule } from "@shared/schema";
import { log } from "./vite";
import { vectorStore } from "./vector-store";
import { storage } from "./storage";
import { eq } from "drizzle-orm";

const defaultModels: InsertModel[] = [
  // === 64GB RAM 환경 최적화 모델 (2024-2025) ===
  
  // 메인 모델: 한국어 특화
  {
    name: "Qwen2.5:32B-Instruct (한국어 최강)",
    modelType: "recommended",
    category: "고성능",
    path: "qwen2.5:32b-instruct",
    description: "32B 파라미터 - 한국어 이해력 최고, 복잡한 분석/대화에 최적. 64GB RAM 환경 권장 (Ollama 필요)",
    executionOrder: "1",
    isActive: true,
    downloadStatus: "ready",
    modelSize: "20 GB",
  },
  {
    name: "Phi-4:14B (추론/수학 특화)",
    modelType: "recommended",
    category: "통계",
    path: "phi4:14b",
    description: "14B 파라미터 - 2024.12 출시 최신 모델. 수학/논리 추론 특화, 70B급 성능 (Ollama 필요)",
    executionOrder: "2",
    isActive: true,
    downloadStatus: "ready",
    modelSize: "9 GB",
  },
  {
    name: "Qwen2.5:7B-Instruct (범용)",
    modelType: "recommended",
    category: "범용",
    path: "qwen2.5:7b-instruct",
    description: "7B 파라미터 - 빠른 응답, 한국어 우수. 일반 대화 및 간단한 분석용 (Ollama 필요)",
    executionOrder: "3",
    isActive: true,
    downloadStatus: "ready",
    modelSize: "5 GB",
  },
  {
    name: "Qwen2.5:3B-Instruct (경량)",
    modelType: "alternative",
    category: "경량",
    path: "qwen2.5:3b-instruct",
    description: "3B 파라미터 - 초고속 응답, 의도 분류/간단한 질의에 적합 (Ollama 필요)",
    executionOrder: "4",
    isActive: true,
    downloadStatus: "ready",
    modelSize: "2 GB",
  },
  {
    name: "Llama 3.3:70B-Q4 (최고 성능)",
    modelType: "alternative",
    category: "프리미엄",
    path: "llama3.3:70b-q4_0",
    description: "70B 파라미터 양자화 - Meta 최신 모델(2024.12), 128K 컨텍스트. 64GB RAM 필요 (Ollama 필요)",
    executionOrder: "5",
    isActive: false,
    downloadStatus: "ready",
    modelSize: "40 GB",
  },
  {
    name: "DeepSeek-R1:8B (추론 특화)",
    modelType: "alternative",
    category: "추론",
    path: "deepseek-r1:8b",
    description: "8B 파라미터 - 초고속 추론 모델, 복잡한 논리 문제 해결 특화 (Ollama 필요)",
    executionOrder: "6",
    isActive: false,
    downloadStatus: "ready",
    modelSize: "5 GB",
  },
  {
    name: "Mistral:7B (범용 경량)",
    modelType: "alternative",
    category: "범용",
    path: "mistral:7b",
    description: "7B 파라미터 - 업계 표준 경량 모델, 빠르고 안정적 (Ollama 필요)",
    executionOrder: "7",
    isActive: false,
    downloadStatus: "ready",
    modelSize: "4 GB",
  },
  {
    name: "Nomic Embed Text (임베딩)",
    modelType: "secondary",
    category: "임베딩",
    path: "nomic-embed-text:latest",
    description: "768차원 임베딩 - RAG 및 문서 검색용, 다국어 지원 (Ollama 필요)",
    executionOrder: "8",
    isActive: true,
    downloadStatus: "ready",
    modelSize: "0.3 GB",
  },
];

export async function seedDefaultModels() {
  try {
    const existingModels = await db.select().from(models);
    
    // Ollama 모델과 동기화 시도 (공유 유틸리티 사용, 재시도 로직 포함)
    try {
      const { syncOllamaModelsWithRetry } = await import('./model-sync.js');
      
      log("Attempting Ollama model sync with retry...");
      const result = await syncOllamaModelsWithRetry(3, 2000);
      
      if (result.success) {
        log(`Ollama sync successful: added=${result.added}, updated=${result.updated}, removed=${result.removed}`);
        if (existingModels.length > 0 || result.added > 0) {
          return;
        }
      } else {
        log(`Ollama sync failed: ${result.error}`);
      }
    } catch (ollamaError) {
      log(`Ollama not available, using default models: ${ollamaError}`);
    }
    
    // Ollama 사용 불가 시 기본 모델 시드
    if (existingModels.length === 0) {
      log("Seeding default models...");
      await db.insert(models).values(defaultModels);
      log("Default models seeded successfully");
    } else {
      log(`Found ${existingModels.length} existing models, skipping seed`);
    }
  } catch (error) {
    log(`Error seeding models: ${error}`);
  }
}

// 텍스트를 청크로 분할 (약 1000자 단위, 문장 경계 존중)
function chunkText(text: string, maxChunkSize: number = 1000): string[] {
  if (!text || text.length <= maxChunkSize) {
    return [text];
  }
  
  const chunks: string[] = [];
  const sentences = text.split(/(?<=[.!?。\n])\s*/);
  let currentChunk = '';
  
  for (const sentence of sentences) {
    if ((currentChunk + sentence).length <= maxChunkSize) {
      currentChunk += sentence + ' ';
    } else {
      if (currentChunk.trim()) {
        chunks.push(currentChunk.trim());
      }
      currentChunk = sentence + ' ';
    }
  }
  
  if (currentChunk.trim()) {
    chunks.push(currentChunk.trim());
  }
  
  return chunks.length > 0 ? chunks : [text];
}

export async function indexKnowledgeDocuments({ onlyMissing = false } = {}) {
  try {
    const indexedDocuments = await db
      .select()
      .from(sasDocuments)
      .where(eq(sasDocuments.isIndexed, true));
    
    if (indexedDocuments.length === 0) {
      log("No knowledge documents to index");
      return;
    }
    
    let indexedCount = 0;
    
    for (const doc of indexedDocuments) {
      if (onlyMissing && await storage.getEmbeddingsCount("knowledge_base", doc.id) > 0) continue;
      // 긴 문서를 청크로 분할
      const chunks = chunkText(doc.content || '', 1000);
      
      const kbDocuments = chunks.map((chunk, index) => ({
        id: `${doc.id}-chunk-${index}`,
        content: chunk,
        metadata: {
          filename: doc.title,
          fileType: doc.fileType,
          chunkIndex: index,
          totalChunks: chunks.length,
          documentId: doc.id,
          category: doc.category,
        }
      }));
      
      await vectorStore.addKnowledgeBaseDocuments(kbDocuments, doc.id);
      indexedCount++;
    }
    
    log(`✅ Indexed ${indexedCount} knowledge documents successfully`);
    
    // 양자화 인덱스 초기화 (대규모 검색 최적화)
    await vectorStore.initializeQuantizedIndex();
  } catch (error) {
    log(`Error indexing knowledge documents: ${error}`);
  }
}

const defaultPlatformModules: InsertPlatformModule[] = [
  {
    name: "dashboard",
    displayName: "대시보드",
    description: "데이터 시각화 및 KPI 모니터링 대시보드",
    status: "active",
    version: "1.0.0",
    isEnabled: true,
    config: { url: "/dashboard" },
  },
  {
    name: "workflow",
    displayName: "워크플로우",
    description: "분석 파이프라인 및 자동화 워크플로우 관리",
    status: "active",
    version: "1.0.0",
    isEnabled: true,
    config: { url: "/workflow" },
  },
  {
    name: "prediction",
    displayName: "예측 분석",
    description: "머신러닝 기반 예측 모델 관리 및 실행",
    status: "active",
    version: "1.0.0",
    isEnabled: true,
    config: { url: "/prediction" },
  },
  {
    name: "knowledge-base",
    displayName: "지식베이스",
    description: "RAG 시스템을 위한 문서 및 데이터셋 관리",
    status: "active",
    version: "1.0.0",
    isEnabled: true,
    config: { url: "/knowledge-base" },
  },
  {
    name: "document-writer",
    displayName: "문서 작성",
    description: "AI 기반 문서 생성 및 편집 시스템",
    status: "active",
    version: "1.0.0",
    isEnabled: true,
    config: { url: "/document-writer" },
  },
];

export async function seedPlatformModules() {
  try {
    const existingModules = await db.select().from(platformModules);
    
    if (existingModules.length === 0) {
      log("Seeding platform modules...");
      await db.insert(platformModules).values(defaultPlatformModules);
      log(`✅ Seeded ${defaultPlatformModules.length} platform modules successfully`);
    } else {
      // 지식베이스 모듈이 없으면 추가
      const hasKnowledgeBase = existingModules.some(m => m.name === "knowledge-base");
      if (!hasKnowledgeBase) {
        log("Adding knowledge-base module...");
        const kbModule = defaultPlatformModules.find(m => m.name === "knowledge-base");
        if (kbModule) {
          await db.insert(platformModules).values(kbModule);
          log("✅ Added knowledge-base module");
        }
      }
      
      // 문서 작성 모듈이 없으면 추가
      const hasDocumentWriter = existingModules.some(m => m.name === "document-writer");
      if (!hasDocumentWriter) {
        log("Adding document-writer module...");
        const dwModule = defaultPlatformModules.find(m => m.name === "document-writer");
        if (dwModule) {
          await db.insert(platformModules).values(dwModule);
          log("✅ Added document-writer module");
        }
      }
      log(`Found ${existingModules.length} existing platform modules`);
    }
  } catch (error) {
    log(`Error seeding platform modules: ${error}`);
  }
}
