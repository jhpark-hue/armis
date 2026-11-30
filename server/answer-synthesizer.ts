/**
 * 답변 합성기
 *
 * 여러 전문가 LLM의 답변을 하나의 통합된 최종 답변으로 합성합니다.
 *
 * 합성 전략:
 *  - weighted_merge: 신뢰도 기반 가중 병합 (LLM 활용)
 *  - chain_of_thought: 순서대로 추론 체인 구성
 *  - voting: 다수결 방식 답변 선택
 *  - best_only: 가장 높은 신뢰도 답변만 사용
 */

import { generateChat } from './ai-client';
import { getFirstEnabledModelPath } from './model-selector';
import type { ExpertResponse } from './expert-router';

export type SynthesisStrategy = 'weighted_merge' | 'chain_of_thought' | 'voting' | 'best_only';

export interface SynthesisResult {
  finalResponse: string;
  strategy: SynthesisStrategy;
  expertCount: number;
  synthesisTimeMs: number;
}

async function weightedMerge(
  responses: ExpertResponse[],
  query: string,
  synthModel: string
): Promise<string> {
  const successful = responses.filter(r => r.success && r.response.trim());
  if (successful.length === 0) return '답변을 생성할 수 없습니다.';
  if (successful.length === 1) return successful[0].response;

  const expertSummary = successful.map((r, i) =>
    `[전문가 ${i + 1}: ${r.expertName} (${r.domain})]\n${r.response}`
  ).join('\n\n---\n\n');

  const synthesisPrompt = `다음은 여러 전문가가 질문에 대해 각각 답변한 내용입니다.
각 전문가의 관점을 통합하여 가장 정확하고 완전한 하나의 답변으로 합성해 주세요.

원래 질문: ${query}

${expertSummary}

위 전문가들의 답변을 종합하여 한국어로 통합된 최종 답변을 작성해 주세요.
중복 내용은 제거하고 각 전문가의 핵심 인사이트를 결합하세요.`;

  try {
    const result = await generateChat({
      model: synthModel,
      messages: [{ role: 'user', content: synthesisPrompt }],
      temperature: 0.3,
      max_tokens: 3000,
    });
    return result || successful[0].response;
  } catch {
    return successful[0].response;
  }
}

function chainOfThought(responses: ExpertResponse[], query: string): string {
  const successful = responses.filter(r => r.success && r.response.trim());
  if (successful.length === 0) return '답변을 생성할 수 없습니다.';

  const parts = successful.map((r, i) =>
    `**[${r.domain} 관점 - ${r.expertName}]**\n${r.response}`
  );

  return `${query}에 대한 다각도 분석입니다:\n\n${parts.join('\n\n')}`;
}

function voting(responses: ExpertResponse[]): string {
  const successful = responses.filter(r => r.success && r.response.trim());
  if (successful.length === 0) return '답변을 생성할 수 없습니다.';

  // 가장 높은 신뢰도 + 가장 긴 응답 선택 (휴리스틱)
  const best = successful.reduce((prev, curr) => {
    const prevScore = prev.confidence * 0.7 + (prev.response.length / 2000) * 0.3;
    const currScore = curr.confidence * 0.7 + (curr.response.length / 2000) * 0.3;
    return currScore > prevScore ? curr : prev;
  });

  return best.response;
}

function bestOnly(responses: ExpertResponse[]): string {
  const successful = responses.filter(r => r.success && r.response.trim());
  if (successful.length === 0) return '답변을 생성할 수 없습니다.';
  const best = [...successful].sort((a, b) => b.confidence - a.confidence)[0];
  return best.response;
}

export async function synthesizeAnswers(
  expertResponses: ExpertResponse[],
  query: string,
  strategy: SynthesisStrategy = 'weighted_merge'
): Promise<SynthesisResult> {
  const startTime = Date.now();
  const successCount = expertResponses.filter(r => r.success).length;

  let finalResponse: string;

  if (successCount === 0) {
    return {
      finalResponse: '전문가 답변을 생성할 수 없습니다. 잠시 후 다시 시도해 주세요.',
      strategy,
      expertCount: 0,
      synthesisTimeMs: Date.now() - startTime,
    };
  }

  if (successCount === 1) {
    const only = expertResponses.find(r => r.success)!;
    return {
      finalResponse: only.response,
      strategy: 'best_only',
      expertCount: 1,
      synthesisTimeMs: Date.now() - startTime,
    };
  }

  try {
    if (strategy === 'weighted_merge') {
      const synthModel = await getFirstEnabledModelPath({ category: '텍스트 생성' });
      finalResponse = await weightedMerge(expertResponses, query, synthModel);
    } else if (strategy === 'chain_of_thought') {
      finalResponse = chainOfThought(expertResponses, query);
    } else if (strategy === 'voting') {
      finalResponse = voting(expertResponses);
    } else {
      finalResponse = bestOnly(expertResponses);
    }
  } catch (error) {
    console.error('[AnswerSynthesizer] 합성 실패, best_only 폴백:', error);
    finalResponse = bestOnly(expertResponses);
    strategy = 'best_only';
  }

  return {
    finalResponse,
    strategy,
    expertCount: successCount,
    synthesisTimeMs: Date.now() - startTime,
  };
}
