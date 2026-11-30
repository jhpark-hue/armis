/**
 * SAS 결과 LLM 해석기 (SAS Result Interpreter)
 * 
 * SAS Stored Process 실행 결과를 LLM을 통해 해석하고,
 * 실행 로그를 기반으로 분석 과정을 설명합니다.
 */

import { generateChat, type ChatMessage } from './ai-client';

export interface SasInterpretationRequest {
  html: string;
  modelName: string;
  parameters?: Record<string, string>;
  executedAt?: Date;
  duration?: number;
  userQuery?: string;
}

export interface SasInterpretationResult {
  success: boolean;
  interpretation: string;
  insights: string[];
  methodology?: string;
  limitations?: string;
  recommendations?: string[];
}

export interface SasLogExplanationRequest {
  jobId: string;
  jobName: string;
  modelName: string;
  parameters?: Record<string, any>;
  status: string;
  result?: any;
  executedAt?: Date;
  createdAt?: Date;
  duration?: number;
}

export interface SasLogExplanationResult {
  success: boolean;
  explanation: string;
  timeline: TimelineStep[];
  parameterSummary: string;
  resultSummary?: string;
}

export interface TimelineStep {
  step: number;
  action: string;
  description: string;
  timestamp?: string;
}

function extractTextFromHtml(html: string): string {
  if (!html) return '';
  
  let text = html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  
  if (text.length > 8000) {
    text = text.substring(0, 8000) + '... [truncated]';
  }
  
  return text;
}

function extractTablesFromHtml(html: string): string[] {
  const tables: string[] = [];
  const tableRegex = /<table[^>]*>([\s\S]*?)<\/table>/gi;
  let match;
  
  while ((match = tableRegex.exec(html)) !== null) {
    const tableContent = extractTextFromHtml(match[0]);
    if (tableContent.length > 50) {
      tables.push(tableContent);
    }
  }
  
  return tables.slice(0, 5);
}

function extractStatisticsKeywords(text: string): string[] {
  const keywords: string[] = [];
  const patterns = [
    /R-?Square[d]?\s*[:=]?\s*([\d.]+)/gi,
    /p-?value\s*[:=<>]?\s*([\d.]+)/gi,
    /coefficient[s]?\s*[:=]?\s*([-\d.]+)/gi,
    /mean\s*[:=]?\s*([-\d.]+)/gi,
    /std\.?\s*dev\.?\s*[:=]?\s*([\d.]+)/gi,
    /correlation\s*[:=]?\s*([-\d.]+)/gi,
    /F-?statistic\s*[:=]?\s*([\d.]+)/gi,
    /t-?value\s*[:=]?\s*([-\d.]+)/gi,
    /chi-?square\s*[:=]?\s*([\d.]+)/gi,
    /anova|regression|cluster|factor|pca/gi,
  ];
  
  for (const pattern of patterns) {
    const matches = text.match(pattern);
    if (matches) {
      keywords.push(...matches.slice(0, 3));
    }
  }
  
  return [...new Set(keywords)].slice(0, 15);
}

export async function interpretSasResult(
  request: SasInterpretationRequest
): Promise<SasInterpretationResult> {
  const { html, modelName, parameters, executedAt, duration, userQuery } = request;
  
  const textContent = extractTextFromHtml(html);
  const tables = extractTablesFromHtml(html);
  const statistics = extractStatisticsKeywords(textContent);
  
  const prompt = `당신은 통계 분석 전문가입니다. 아래 SAS 분석 결과를 한국어로 해석해 주세요.

## 분석 모델
- 모델명: ${modelName}
${parameters ? `- 파라미터: ${JSON.stringify(parameters)}` : ''}
${executedAt ? `- 실행 시간: ${executedAt.toLocaleString('ko-KR')}` : ''}
${duration ? `- 소요 시간: ${duration}ms` : ''}
${userQuery ? `- 사용자 질문: ${userQuery}` : ''}

## 추출된 통계 지표
${statistics.length > 0 ? statistics.join(', ') : '없음'}

## 분석 결과 (텍스트)
${textContent.substring(0, 4000)}

${tables.length > 0 ? `## 테이블 데이터\n${tables.slice(0, 2).join('\n\n')}` : ''}

---

다음 형식으로 응답해 주세요:

### 분석 결과 해석
[분석 결과의 핵심 내용을 3-5문장으로 요약]

### 주요 인사이트
- [인사이트 1]
- [인사이트 2]
- [인사이트 3]

### 분석 방법론
[사용된 통계 분석 방법에 대한 간략한 설명]

### 한계점
[분석 결과 해석 시 주의할 점]

### 추천 후속 분석
- [추천 1]
- [추천 2]`;

  try {
    const messages: ChatMessage[] = [
      { role: 'system', content: '당신은 SAS 통계 분석 결과를 해석하는 전문가입니다. 한국어로 명확하고 이해하기 쉽게 설명합니다.' },
      { role: 'user', content: prompt },
    ];
    
    const response = await generateChat({
      model: 'gpt-4o-mini',
      messages,
      temperature: 0.3,
      max_tokens: 2000,
    });
    
    const interpretation = response || '분석 결과를 해석하는 중 오류가 발생했습니다.';
    
    const insights = extractInsights(interpretation);
    const methodology = extractSection(interpretation, '분석 방법론');
    const limitations = extractSection(interpretation, '한계점');
    const recommendations = extractRecommendations(interpretation);
    
    return {
      success: true,
      interpretation,
      insights,
      methodology,
      limitations,
      recommendations,
    };
  } catch (error) {
    console.error('[SAS Interpreter] LLM 해석 실패:', error);
    return {
      success: false,
      interpretation: `SAS 분석 결과가 생성되었습니다. (모델: ${modelName})`,
      insights: ['자동 해석에 실패했습니다. 결과 HTML을 직접 확인해 주세요.'],
    };
  }
}

function toDate(value: Date | string | undefined | null): Date | undefined {
  if (!value) return undefined;
  if (value instanceof Date) return value;
  try {
    return new Date(value);
  } catch {
    return undefined;
  }
}

function formatDateKR(date: Date | string | undefined | null): string {
  const d = toDate(date);
  if (!d || isNaN(d.getTime())) return '';
  return d.toLocaleString('ko-KR');
}

export async function explainSasLog(
  request: SasLogExplanationRequest
): Promise<SasLogExplanationResult> {
  const { jobId, jobName, modelName, parameters, status, result, executedAt, createdAt, duration } = request;
  
  const timeline: TimelineStep[] = [];
  let stepNum = 1;
  
  const createdAtDate = toDate(createdAt);
  const executedAtDate = toDate(executedAt);
  
  if (createdAtDate) {
    timeline.push({
      step: stepNum++,
      action: '작업 생성',
      description: `${jobName} 작업이 생성되었습니다.`,
      timestamp: formatDateKR(createdAtDate),
    });
  }
  
  if (parameters && Object.keys(parameters).length > 0) {
    timeline.push({
      step: stepNum++,
      action: '파라미터 설정',
      description: `분석 파라미터가 설정되었습니다: ${Object.keys(parameters).join(', ')}`,
    });
  }
  
  timeline.push({
    step: stepNum++,
    action: 'SAS 모델 호출',
    description: `${modelName} 모델을 호출하여 분석을 시작했습니다.`,
  });
  
  if (executedAtDate) {
    timeline.push({
      step: stepNum++,
      action: '분석 실행',
      description: `SAS Stored Process가 실행되었습니다.${duration ? ` (${duration}ms 소요)` : ''}`,
      timestamp: formatDateKR(executedAtDate),
    });
  }
  
  timeline.push({
    step: stepNum++,
    action: '결과 반환',
    description: `분석이 ${status === 'completed' ? '성공적으로 완료' : status === 'failed' ? '실패' : '처리 중'}되었습니다.`,
  });
  
  const parameterSummary = parameters 
    ? Object.entries(parameters)
        .map(([key, value]) => `- ${key}: ${typeof value === 'object' ? JSON.stringify(value) : value}`)
        .join('\n')
    : '파라미터가 지정되지 않았습니다.';
  
  let resultSummary: string | undefined;
  if (result) {
    if (typeof result === 'string') {
      resultSummary = result.substring(0, 500);
    } else if (result.html) {
      resultSummary = `HTML 결과가 생성되었습니다. (${result.html.length}자)`;
    } else if (result.success !== undefined) {
      resultSummary = result.success ? '분석이 성공적으로 완료되었습니다.' : `분석 실패: ${result.error || '알 수 없는 오류'}`;
    }
  }
  
  const explanation = `## SAS 작업 실행 설명

### 작업 정보
- **작업 ID**: ${jobId}
- **작업명**: ${jobName}
- **사용 모델**: ${modelName}
- **상태**: ${status === 'completed' ? '완료' : status === 'failed' ? '실패' : status === 'running' ? '실행 중' : status}
${duration ? `- **소요 시간**: ${duration}ms` : ''}

### 실행 파라미터
${parameterSummary}

### 실행 타임라인
${timeline.map(t => `${t.step}. **${t.action}**${t.timestamp ? ` (${t.timestamp})` : ''}\n   ${t.description}`).join('\n\n')}

${resultSummary ? `### 결과 요약\n${resultSummary}` : ''}`;

  return {
    success: true,
    explanation,
    timeline,
    parameterSummary,
    resultSummary,
  };
}

function extractInsights(text: string): string[] {
  const insights: string[] = [];
  
  const insightSection = text.match(/주요 인사이트[\s\S]*?(?=###|$)/i);
  if (insightSection) {
    const bulletPoints = insightSection[0].match(/[-•]\s*(.+)/g);
    if (bulletPoints) {
      insights.push(...bulletPoints.map(p => p.replace(/^[-•]\s*/, '').trim()));
    }
  }
  
  if (insights.length === 0) {
    const sentences = text.split(/[.。]/).filter(s => s.trim().length > 20);
    insights.push(...sentences.slice(0, 3).map(s => s.trim()));
  }
  
  return insights.slice(0, 5);
}

function extractSection(text: string, sectionName: string): string | undefined {
  const regex = new RegExp(`###\\s*${sectionName}[\\s\\S]*?(?=###|$)`, 'i');
  const match = text.match(regex);
  if (match) {
    return match[0].replace(new RegExp(`###\\s*${sectionName}`, 'i'), '').trim();
  }
  return undefined;
}

function extractRecommendations(text: string): string[] {
  const recommendations: string[] = [];
  
  const recSection = text.match(/추천 후속 분석[\s\S]*?(?=###|$)/i);
  if (recSection) {
    const bulletPoints = recSection[0].match(/[-•]\s*(.+)/g);
    if (bulletPoints) {
      recommendations.push(...bulletPoints.map(p => p.replace(/^[-•]\s*/, '').trim()));
    }
  }
  
  return recommendations.slice(0, 3);
}

export function formatInterpretationForChat(
  interpretation: SasInterpretationResult,
  originalHtml?: string
): string {
  if (!interpretation.success) {
    return interpretation.interpretation;
  }
  
  let formatted = interpretation.interpretation;
  
  if (originalHtml) {
    formatted += `\n\n---\n\n<details>\n<summary>📊 원본 SAS 결과 보기</summary>\n\n${originalHtml}\n\n</details>`;
  }
  
  return formatted;
}

export function formatLogExplanationForChat(
  explanation: SasLogExplanationResult
): string {
  return explanation.explanation;
}
