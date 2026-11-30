/**
 * 전문가 LLM 라우터
 *
 * 사용자 질의의 인텐트 및 도메인 분석 결과를 기반으로
 * 적합한 전문가 LLM을 선택하고 병렬 호출합니다.
 *
 * 라우팅 전략:
 *  - single_best: 가장 적합한 전문가 1명
 *  - top_k: 상위 K명의 전문가 병렬 호출
 *  - all_experts: 모든 활성화된 전문가 병렬 호출
 */

import { generateChat } from './ai-client';

export interface ExpertProfile {
  id: string;
  name: string;
  domain: string;
  modelPath: string;
  intentTypes: string[];
  systemPrompt: string | null;
  priority: number;
  temperature: string;
  maxTokens: number;
  confidenceThreshold: string;
  isActive?: boolean;
}

export interface ExpertResponse {
  expertId: string;
  expertName: string;
  domain: string;
  modelPath: string;
  response: string;
  confidence: number;
  executionTimeMs: number;
  success: boolean;
  error?: string;
}

// 도메인 ↔ 인텐트 친화도 매핑
const DOMAIN_INTENT_AFFINITY: Record<string, string[]> = {
  '수학': ['statistics', 'inference', 'analysis'],
  '통계': ['statistics', 'analysis', 'inference'],
  '언어': ['general', 'document', 'summary'],
  '코드': ['code', 'query', 'sql'],
  '추론': ['inference', 'reasoning', 'general'],
  '의료': ['medical', 'general', 'inference'],
  '법률': ['legal', 'document', 'general'],
  '금융': ['statistics', 'analysis', 'general'],
  '일반': ['general'],
};

function computeExpertScore(
  expert: ExpertProfile,
  intent: string,
  intentConfidence: number,
  queryKeywords: string[]
): number {
  let score = expert.priority * 0.1;

  // 인텐트 매칭
  if (expert.intentTypes && expert.intentTypes.includes(intent)) {
    score += intentConfidence * 2.0;
  }

  // 도메인-인텐트 친화도
  const affinities = DOMAIN_INTENT_AFFINITY[expert.domain] || [];
  if (affinities.includes(intent)) {
    score += 0.5;
  }

  // 키워드 도메인 매칭
  const domainKeywords: Record<string, string[]> = {
    '수학': ['계산', '수식', '방정식', '미분', '적분', '확률', '통계', '분포'],
    '통계': ['평균', '분산', '표준편차', '회귀', '상관', 'ANOVA', '검정', '유의'],
    '언어': ['요약', '번역', '작성', '문서', '텍스트', '문장', '문단'],
    '코드': ['코드', '프로그램', 'SQL', '쿼리', '함수', '알고리즘', 'python', 'r'],
    '추론': ['이유', '원인', '결과', '논리', '판단', '분석', '왜'],
    '일반': [],
  };

  const dkw = domainKeywords[expert.domain] || [];
  const queryLower = queryKeywords.join(' ').toLowerCase();
  const matchCount = dkw.filter(kw => queryLower.includes(kw)).length;
  score += matchCount * 0.3;

  const threshold = parseFloat(expert.confidenceThreshold || '0.6');
  if (intentConfidence < threshold) score *= 0.5;

  return score;
}

export async function callExpert(
  expert: ExpertProfile,
  query: string,
  context: string = ''
): Promise<ExpertResponse> {
  const startTime = Date.now();

  const systemPrompt = expert.systemPrompt ||
    `당신은 ${expert.domain} 분야의 전문가입니다. 한국어로 정확하고 전문적인 답변을 제공하세요.`;

  const messages = [
    { role: 'system' as const, content: systemPrompt },
    ...(context ? [{ role: 'user' as const, content: `참고 컨텍스트:\n${context}` }] : []),
    { role: 'user' as const, content: query },
  ];

  try {
    const response = await generateChat({
      model: expert.modelPath,
      messages,
      temperature: parseFloat(expert.temperature || '0.3'),
      max_tokens: expert.maxTokens || 2048,
    });

    return {
      expertId: expert.id,
      expertName: expert.name,
      domain: expert.domain,
      modelPath: expert.modelPath,
      response: response || '',
      confidence: 0.9,
      executionTimeMs: Date.now() - startTime,
      success: true,
    };
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    console.error(`[ExpertRouter] 전문가 ${expert.name} 호출 실패:`, errMsg);
    return {
      expertId: expert.id,
      expertName: expert.name,
      domain: expert.domain,
      modelPath: expert.modelPath,
      response: '',
      confidence: 0,
      executionTimeMs: Date.now() - startTime,
      success: false,
      error: errMsg,
    };
  }
}

export function selectExperts(
  experts: ExpertProfile[],
  intent: string,
  intentConfidence: number,
  query: string,
  strategy: 'single_best' | 'top_k' | 'all_experts' = 'single_best',
  topK: number = 2
): ExpertProfile[] {
  const activeExperts = experts.filter(e => e.isActive !== false);
  if (activeExperts.length === 0) return [];

  const queryKeywords = query.toLowerCase().split(/\s+/);

  const scored = activeExperts.map(e => ({
    expert: e,
    score: computeExpertScore(e, intent, intentConfidence, queryKeywords),
  })).sort((a, b) => b.score - a.score);

  if (strategy === 'all_experts') return activeExperts;
  if (strategy === 'top_k') return scored.slice(0, topK).map(s => s.expert);
  return scored.slice(0, 1).map(s => s.expert);
}

export async function callExpertsParallel(
  experts: ExpertProfile[],
  query: string,
  context: string = ''
): Promise<ExpertResponse[]> {
  if (experts.length === 0) return [];

  const results = await Promise.allSettled(
    experts.map(e => callExpert(e, query, context))
  );

  return results.map((r, i) => {
    if (r.status === 'fulfilled') return r.value;
    return {
      expertId: experts[i].id,
      expertName: experts[i].name,
      domain: experts[i].domain,
      modelPath: experts[i].modelPath,
      response: '',
      confidence: 0,
      executionTimeMs: 0,
      success: false,
      error: r.reason instanceof Error ? r.reason.message : String(r.reason),
    };
  });
}
