import { storage } from './storage';
import type { Model } from '@shared/schema';

const HARDCODED_FALLBACK = 'qwen2.5:3b-instruct';

// VLM(Vision Language Model) 패턴 - 텍스트 분석에서 제외해야 함
const VLM_MODEL_PATTERNS = [
  'llava', 'moondream', 'vision', 'minicpm-v', 'granite3.2-vision', 
  'bakllava', 'cogvlm', 'llava-llama3'
];

/**
 * VLM 모델인지 확인 (텍스트 분석에 부적합)
 */
function isVLMModel(modelPath: string): boolean {
  const lowerPath = modelPath.toLowerCase();
  return VLM_MODEL_PATTERNS.some(pattern => lowerPath.includes(pattern));
}

/**
 * VLM 모델을 제외한 모델 필터링
 */
function filterOutVLM(models: Model[]): Model[] {
  return models.filter(m => !isVLMModel(m.path));
}

/**
 * Phi 모델인지 확인 (한국어 미지원)
 */
function isPhiModel(modelPath: string): boolean {
  return modelPath.toLowerCase().includes('phi');
}

/**
 * VLM 및 Phi 모델을 제외한 모델 필터링 (한국어 환경용)
 */
function filterOutVLMAndPhi(models: Model[]): Model[] {
  return models.filter(m => !isVLMModel(m.path) && !isPhiModel(m.path));
}

async function getAnyEnabledModel(): Promise<string> {
  try {
    const allEnabled = await storage.getEnabledModels();
    // VLM 및 Phi 모델 제외 (텍스트 분석용이 아니거나 한국어 미지원)
    const textModels = filterOutVLMAndPhi(allEnabled);
    
    if (textModels.length > 0) {
      console.log(`[ModelSelector] Fallback to first enabled text model: ${textModels[0].name} (${textModels[0].path})`);
      return textModels[0].path;
    }
    
    // VLM/Phi만 있는 경우에도 폴백
    console.warn(`[ModelSelector] No text models enabled, using hardcoded fallback: ${HARDCODED_FALLBACK}`);
    return HARDCODED_FALLBACK;
  } catch (error) {
    console.error('[ModelSelector] Error getting any enabled model:', error);
    return HARDCODED_FALLBACK;
  }
}

export interface ModelSelectionOptions {
  category?: string;
  preferredModel?: string;
}

export async function getFirstEnabledModelPath(options: ModelSelectionOptions = {}): Promise<string> {
  try {
    const models = await storage.getEnabledModels(options.category);
    // VLM 및 Phi 모델 제외 (텍스트 분석용이 아니거나 한국어 미지원)
    const textModels = filterOutVLMAndPhi(models);
    
    if (textModels.length > 0) {
      const model = textModels[0];
      console.log(`[ModelSelector] Using enabled model: ${model.name} (${model.path}), order: ${model.executionOrder}`);
      return model.path;
    }
    
    console.log(`[ModelSelector] No text model found for category: ${options.category || 'any'}`);
    return await getAnyEnabledModel();
  } catch (error) {
    console.error('[ModelSelector] Error getting enabled model:', error);
    return await getAnyEnabledModel();
  }
}

export async function getEnabledModelsForCategory(category?: string): Promise<Model[]> {
  try {
    return await storage.getEnabledModels(category);
  } catch (error) {
    console.error('[ModelSelector] Error getting enabled models:', error);
    return [];
  }
}

export async function isModelEnabled(modelPath: string): Promise<boolean> {
  try {
    const enabledModels = await storage.getEnabledModels();
    return enabledModels.some(m => m.path === modelPath);
  } catch (error) {
    console.error('[ModelSelector] Error checking model status:', error);
    return false;
  }
}

export async function getTextGenerationModel(): Promise<string> {
  return getFirstEnabledModelPath({ category: '텍스트 생성' });
}

export async function getReasoningModel(): Promise<string> {
  const models = await storage.getEnabledModels('추론');
  const textModels = filterOutVLMAndPhi(models);
  if (textModels.length > 0) return textModels[0].path;
  
  return getFirstEnabledModelPath({ category: '텍스트 생성' });
}

export async function getStatisticsModel(): Promise<string> {
  // 통계 분석 모델 (VLM 및 Phi 제외)
  const statsModels = await storage.getEnabledModels('통계 분석');
  const statsTextModels = filterOutVLMAndPhi(statsModels);
  if (statsTextModels.length > 0) return statsTextModels[0].path;
  
  // 수학 모델 (VLM 및 Phi 제외)
  const mathModels = await storage.getEnabledModels('수학');
  const mathTextModels = filterOutVLMAndPhi(mathModels);
  if (mathTextModels.length > 0) return mathTextModels[0].path;
  
  return getFirstEnabledModelPath({ category: '텍스트 생성' });
}

export async function getGeneralModel(): Promise<string> {
  // 일반 질의는 고성능 모델 우선 사용 (VLM 및 Phi 제외)
  const highPerfModels = await storage.getEnabledModels('고성능');
  const highPerfTextModels = filterOutVLMAndPhi(highPerfModels);
  if (highPerfTextModels.length > 0) {
    console.log(`[ModelSelector] General: Using high-performance model: ${highPerfTextModels[0].name}`);
    return highPerfTextModels[0].path;
  }
  
  // 고성능 없으면 범용 모델 (VLM 및 Phi 제외)
  const generalModels = await storage.getEnabledModels('범용');
  const generalTextModels = filterOutVLMAndPhi(generalModels);
  if (generalTextModels.length > 0) return generalTextModels[0].path;
  
  return getFirstEnabledModelPath({ category: '텍스트 생성' });
}

export async function getRAGModel(): Promise<string> {
  const models = await storage.getEnabledModels('추론');
  const textModels = filterOutVLMAndPhi(models);
  if (textModels.length > 0) return textModels[0].path;
  
  return getFirstEnabledModelPath({ category: '텍스트 생성' });
}

/**
 * SQL 쿼리 생성용 모델 선택
 * 
 * 🎯 설계 의도: Dual-Model Pipeline (이중 모델 파이프라인)
 * 
 * SQL 생성은 의도적으로 고성능 모델을 우선 사용합니다.
 * 컬럼 매핑(column-translator.ts)과 다른 모델을 사용하는 이유:
 * 
 * 1. **복잡한 추론 필요**
 *    - 사용자 자연어 → SQL 변환은 고난도 작업
 *    - 테이블 구조, 컬럼 타입, 조인 조건 등 다양한 요소 고려 필요
 * 
 * 2. **정확도 우선**
 *    - 잘못된 SQL은 오류 또는 부정확한 분석 결과 초래
 *    - 32B+ 모델이 7B 모델 대비 SQL 생성 정확도 현저히 높음
 * 
 * 3. **컬럼 매핑과의 일관성**
 *    - 저장된 columnMappings를 프롬프트에 포함하여 참조
 *    - 모델이 달라도 동일한 원본 컬럼명 사용 보장
 * 
 * 우선순위: 고성능 > 추론 > 텍스트 생성
 * VLM 및 Phi 모델 제외 (텍스트 분석 부적합 또는 한국어 미지원)
 * 
 * @see server/column-translator.ts - 컬럼 매핑용 경량 모델 사용
 */
export async function getSQLGenerationModel(): Promise<string> {
  // 1. 고성능 모델 (32B 이상, VLM/Phi 제외)
  const highPerfModels = await storage.getEnabledModels('고성능');
  const highPerfTextModels = filterOutVLMAndPhi(highPerfModels);
  if (highPerfTextModels.length > 0) {
    console.log(`[ModelSelector] SQL Generation: Using high-performance model: ${highPerfTextModels[0].name}`);
    return highPerfTextModels[0].path;
  }
  
  // 2. 추론 모델 (VLM/Phi 제외)
  const reasoningModels = await storage.getEnabledModels('추론');
  const reasoningTextModels = filterOutVLMAndPhi(reasoningModels);
  if (reasoningTextModels.length > 0) {
    console.log(`[ModelSelector] SQL Generation: Using reasoning model: ${reasoningTextModels[0].name}`);
    return reasoningTextModels[0].path;
  }
  
  // 3. 텍스트 생성 중 7B 이상 우선 (VLM/Phi 제외)
  const textModels = await storage.getEnabledModels('텍스트 생성');
  const textOnlyModels = filterOutVLMAndPhi(textModels);
  const preferredModel = textOnlyModels.find(m => 
    m.path.includes('7b') || m.path.includes('14b') || m.path.includes('32b')
  );
  if (preferredModel) {
    console.log(`[ModelSelector] SQL Generation: Using text generation model: ${preferredModel.name}`);
    return preferredModel.path;
  }
  
  // 4. 폴백
  console.log(`[ModelSelector] SQL Generation: Using fallback model`);
  return getFirstEnabledModelPath({ category: '텍스트 생성' });
}

/**
 * 결과 제시용 경량 모델 선택 (환각 최소화 + 한국어 지원)
 * 데이터 기반 답변만 생성하도록 작은 모델 우선
 * 우선순위: Qwen 계열 우선 (한국어 지원) > 기타 모델
 * 크기 우선순위: 1.5B > 3B > 7B (작을수록 환각이 적음)
 * VLM 및 Phi 모델 제외 (한국어 미지원)
 */
export async function getPresentationModel(): Promise<string> {
  const allModels = await storage.getEnabledModels();
  // VLM 및 Phi 모델 제외 (한국어 미지원)
  const koreanSafeModels = filterOutVLMAndPhi(allModels);
  
  // 1. Qwen 1.5B/3B 모델 우선 (한국어 + 환각 최소)
  const qwenSmall = koreanSafeModels.filter(m => 
    m.path.toLowerCase().includes('qwen') && 
    (m.path.includes('1.5b') || m.path.includes('3b'))
  );
  if (qwenSmall.length > 0) {
    console.log(`[ModelSelector] Presentation: Using Qwen small model (Korean-safe): ${qwenSmall[0].name}`);
    return qwenSmall[0].path;
  }
  
  // 2. 기타 1.5B 모델 (phi 제외됨)
  const tinyModels = koreanSafeModels.filter(m => 
    m.path.includes('1.5b') || m.path.includes('0.5b') || m.path.includes('1b')
  );
  if (tinyModels.length > 0) {
    console.log(`[ModelSelector] Presentation: Using tiny model (hallucination-safe): ${tinyModels[0].name}`);
    return tinyModels[0].path;
  }
  
  // 3. 3B 모델 (경량)
  const smallModels = koreanSafeModels.filter(m => m.path.includes('3b'));
  if (smallModels.length > 0) {
    console.log(`[ModelSelector] Presentation: Using small model: ${smallModels[0].name}`);
    return smallModels[0].path;
  }
  
  // 4. Qwen 7B 모델
  const qwenMedium = koreanSafeModels.filter(m => 
    m.path.toLowerCase().includes('qwen') && m.path.includes('7b')
  );
  if (qwenMedium.length > 0) {
    console.log(`[ModelSelector] Presentation: Using Qwen medium model: ${qwenMedium[0].name}`);
    return qwenMedium[0].path;
  }
  
  // 5. 7B 이하 모델
  const mediumModels = koreanSafeModels.filter(m => 
    m.path.includes('7b') && !m.path.includes('70b')
  );
  if (mediumModels.length > 0) {
    console.log(`[ModelSelector] Presentation: Using medium model: ${mediumModels[0].name}`);
    return mediumModels[0].path;
  }
  
  // 6. 폴백 - Qwen 아무 모델
  const anyQwen = koreanSafeModels.filter(m => m.path.toLowerCase().includes('qwen'));
  if (anyQwen.length > 0) {
    console.log(`[ModelSelector] Presentation: Using Qwen fallback: ${anyQwen[0].name}`);
    return anyQwen[0].path;
  }
  
  // 7. 최종 폴백 (어떤 모델이든)
  console.log(`[ModelSelector] Presentation: Using fallback model`);
  return getFirstEnabledModelPath({ category: '텍스트 생성' });
}

/**
 * 결과 제시용 시스템 프롬프트 생성
 * 환각 방지를 위한 엄격한 지침 포함 (Chain-of-Verification 적용)
 */
export function getPresentationSystemPrompt(dataContext: string): string {
  return `당신은 데이터 분석 결과를 사용자에게 전달하는 전문가입니다.

**최우선 규칙 (반드시 준수 - 위반 시 답변 거부):**
1. 아래 [분석 결과 데이터]에 있는 수치와 사실만 사용하세요
2. 데이터에 없는 내용을 절대 생성하지 마세요 (추측, 가정, 보충 금지)
3. 모든 수치는 데이터에서 그대로 복사하세요 (계산, 반올림, 변환 금지)
4. 데이터에 없는 질문에는 "해당 정보는 분석 결과에 포함되어 있지 않습니다"라고 답하세요
5. 일반 지식이나 학습 내용으로 답변하지 마세요 - 오직 아래 데이터만 사용

**금지 표현:** 아마도, 추정컨대, 일반적으로, 보통, 대략, 약, 추측하건대

**[분석 결과 데이터]:**
${dataContext}

**응답 형식:**
- 핵심 결과를 1-3문장으로 간결하게 요약
- 수치 인용 시 "분석 결과에 따르면 [정확한 수치]입니다" 형식 사용
- 데이터에 없는 내용은 언급하지 않음

반드시 한국어로 답변하세요.`;
}

/**
 * 응답에서 환각 징후 검증
 * 환각이 의심되는 패턴 탐지
 */
export function detectHallucinationPatterns(response: string): { 
  hasHallucination: boolean; 
  patterns: string[];
  confidence: number;
} {
  const hallucinationPatterns = [
    { pattern: /아마도|아마/g, name: '추측 표현' },
    { pattern: /일반적으로|보통|대체로/g, name: '일반화 표현' },
    { pattern: /추정하건대|추측하건대|예상하건대/g, name: '추정 표현' },
    { pattern: /약\s*\d|대략\s*\d|대충\s*\d/g, name: '근사치 표현' },
    { pattern: /제 경험으로|제가 알기로|알려진 바로는/g, name: '외부 지식 참조' },
    { pattern: /통계에 따르면|연구에 따르면|조사에 따르면/g, name: '외부 출처 인용' },
    { pattern: /\d{1,3}(,\d{3})*\.\d{3,}/g, name: '과도한 정밀도' }, // 소수점 3자리 이상
  ];
  
  const detectedPatterns: string[] = [];
  let matchCount = 0;
  
  for (const { pattern, name } of hallucinationPatterns) {
    const matches = response.match(pattern);
    if (matches) {
      detectedPatterns.push(`${name}: "${matches.slice(0, 2).join(', ')}"`);
      matchCount += matches.length;
    }
  }
  
  // 환각 확신도 계산 (0-1)
  const confidence = Math.min(1, matchCount * 0.2);
  
  return {
    hasHallucination: detectedPatterns.length > 0,
    patterns: detectedPatterns,
    confidence
  };
}

/**
 * 응답에서 수치가 제공된 데이터와 일치하는지 검증
 */
export function validateNumbersInResponse(response: string, dataContext: string): {
  valid: boolean;
  mismatchedNumbers: string[];
} {
  // 응답에서 숫자 추출 (소수점, 쉼표 포함)
  const responseNumbers = response.match(/\d{1,3}(,\d{3})*(\.\d+)?/g) || [];
  // 데이터 컨텍스트에서 숫자 추출
  const dataNumbers = dataContext.match(/\d{1,3}(,\d{3})*(\.\d+)?/g) || [];
  
  const dataNumberSet = new Set(dataNumbers.map(n => n.replace(/,/g, '')));
  const mismatched: string[] = [];
  
  for (const num of responseNumbers) {
    const normalized = num.replace(/,/g, '');
    // 1-3자리 숫자는 일반적인 표현일 수 있으므로 건너뜀
    if (normalized.length <= 3) continue;
    
    // 데이터에 없는 4자리 이상 숫자는 환각 가능성
    if (!dataNumberSet.has(normalized)) {
      mismatched.push(num);
    }
  }
  
  return {
    valid: mismatched.length === 0,
    mismatchedNumbers: mismatched.slice(0, 5) // 최대 5개만 보고
  };
}
