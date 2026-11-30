import type { KUREIntentType } from '@shared/intent-types';

export interface ConversationContext {
  lastQuestion?: string;
  lastSql?: string;
  lastResult?: any;
  lastTopic?: string;
  lastDataset?: string;
  resolvedQuestion?: string;
}

const REFERENCE_WORDS = [
  '그것', '그거', '그중', '그중에서', '이것', '이거',
  '거기', '거기서', '여기', '여기서',
  '위', '아래', '다음', '이전',
  '비교해', '비교해줘', '차이는', '어떤',
  '그래서', '결론은', '요약하면', '정리하면',
  '더', '또', '추가로', '그리고',
  '남은', '나머지', '제외', '빼고',
];

const FOLLOW_UP_PATTERNS = [
  /^(그렇다면|그러면|그럼)\s/,
  /^(다시|한번더|재차)\s/,
  /^(왜|어째서|무슨이유로)\s/,
  /\?(에서|중에서|가운데서)\s/,
  /(만|에서만|중에서만)\s*(보여|알려|찾아)/,
];

export function detectReferenceWords(question: string): boolean {
  const normalized = question.toLowerCase().replace(/\s+/g, ' ').trim();
  
  for (const word of REFERENCE_WORDS) {
    if (normalized.includes(word)) {
      return true;
    }
  }
  
  for (const pattern of FOLLOW_UP_PATTERNS) {
    if (pattern.test(normalized)) {
      return true;
    }
  }
  
  return false;
}

export function resolveReferences(
  currentQuestion: string,
  context: ConversationContext
): string {
  if (!context.lastQuestion && !context.lastTopic) {
    return currentQuestion;
  }
  
  let resolved = currentQuestion;
  
  const replacements: Record<string, string> = {
    '그것': context.lastTopic || '',
    '그거': context.lastTopic || '',
    '그중에서': context.lastTopic ? `${context.lastTopic} 중에서` : '',
    '그중': context.lastTopic ? `${context.lastTopic} 중` : '',
    '이것': context.lastTopic || '',
    '이거': context.lastTopic || '',
  };
  
  for (const [ref, replacement] of Object.entries(replacements)) {
    if (replacement && resolved.includes(ref)) {
      resolved = resolved.replace(ref, replacement);
    }
  }
  
  if (resolved === currentQuestion && context.lastQuestion) {
    const lastTopicMatch = extractMainTopic(context.lastQuestion);
    if (lastTopicMatch) {
      const questionHasCondition = /(에서|중에서|가운데서|만|제외)/.test(currentQuestion);
      if (questionHasCondition) {
        resolved = `${lastTopicMatch}에서 ${currentQuestion}`;
      }
    }
  }
  
  return resolved.trim();
}

function extractMainTopic(question: string): string | null {
  const patterns = [
    /(.+?)(의|에서|중에서|가운데서)\s*(평균|합계|개수|수|비율|분포)/,
    /(.+?)(은|는|이|가)\s*(몇|얼마|어떻게)/,
    /(.+?)(별|그룹별|종류별|유형별)\s*(통계|분석|집계)/,
  ];
  
  for (const pattern of patterns) {
    const match = question.match(pattern);
    if (match && match[1]) {
      return match[1].trim();
    }
  }
  
  const nouns = question.match(/[\uAC00-\uD7A3]+(?:자|원|건|명|개|량|액)/g);
  if (nouns && nouns.length > 0) {
    return nouns[0];
  }
  
  return null;
}

export function extractTopicFromQuestion(question: string): string | null {
  return extractMainTopic(question);
}

export interface DataSourceRouting {
  targetDataset: 'customer_purchase' | 'health_checkup' | 'auto' | null;
  confidence: number;
  matchedKeywords: string[];
}

const CUSTOMER_PURCHASE_KEYWORDS = [
  '구매', '고객', '매출', '상품', '결제', '금액', '주문',
  '구매패턴', '구매금액', '구매일', '고객등급', '고객구분',
  '구매자', '판매', '거래', '영수', '결제금액', '구매횟수'
];

const HEALTH_CHECKUP_KEYWORDS = [
  '건강', '검진', '혈압', '당뇨', 'BMI', '흡연', '체중', '키',
  '수축기', '이완기', '혈당', '콜레스테롤', '간기능', '신장기능',
  '건강검진', '검사', '진단', '질환', '질병', '위험군', '정상',
  '비만', '과체중', '저체중', '고혈압', '저혈압'
];

export function routeDataSource(question: string): DataSourceRouting {
  const normalized = question.toLowerCase().replace(/\s+/g, ' ');
  
  const customerMatches: string[] = [];
  const healthMatches: string[] = [];
  
  for (const keyword of CUSTOMER_PURCHASE_KEYWORDS) {
    if (normalized.includes(keyword.toLowerCase())) {
      customerMatches.push(keyword);
    }
  }
  
  for (const keyword of HEALTH_CHECKUP_KEYWORDS) {
    if (normalized.includes(keyword.toLowerCase())) {
      healthMatches.push(keyword);
    }
  }
  
  const customerScore = customerMatches.length;
  const healthScore = healthMatches.length;
  
  if (customerScore === 0 && healthScore === 0) {
    return {
      targetDataset: 'auto',
      confidence: 0.3,
      matchedKeywords: []
    };
  }
  
  if (customerScore > healthScore) {
    return {
      targetDataset: 'customer_purchase',
      confidence: Math.min(0.95, 0.5 + customerScore * 0.1),
      matchedKeywords: customerMatches
    };
  } else if (healthScore > customerScore) {
    return {
      targetDataset: 'health_checkup',
      confidence: Math.min(0.95, 0.5 + healthScore * 0.1),
      matchedKeywords: healthMatches
    };
  } else {
    return {
      targetDataset: 'auto',
      confidence: 0.5,
      matchedKeywords: [...customerMatches, ...healthMatches]
    };
  }
}

export function buildSQLContextPrompt(
  question: string,
  context: ConversationContext,
  kureIntent?: KUREIntentType,
  sqlHint?: string
): string {
  let contextPrompt = '';
  
  if (context.lastQuestion || context.lastTopic) {
    contextPrompt += `\n[대화 컨텍스트]\n`;
    if (context.lastQuestion) {
      contextPrompt += `- 이전 질문: "${context.lastQuestion}"\n`;
    }
    if (context.lastTopic) {
      contextPrompt += `- 주제: ${context.lastTopic}\n`;
    }
    if (context.resolvedQuestion && context.resolvedQuestion !== question) {
      contextPrompt += `- 해결된 질문: "${context.resolvedQuestion}"\n`;
    }
  }
  
  if (kureIntent) {
    contextPrompt += `\n[의도 분석]\n`;
    contextPrompt += `- 쿼리 유형: ${getKUREIntentDescription(kureIntent)}\n`;
    if (sqlHint) {
      contextPrompt += `- SQL 힌트: ${sqlHint}\n`;
    }
  }
  
  return contextPrompt;
}

function getKUREIntentDescription(intent: KUREIntentType): string {
  const descriptions: Record<KUREIntentType, string> = {
    'count_query': '수량/개수 집계 (COUNT, SUM)',
    'distribution_query': '분포/그룹별 분석 (GROUP BY, 비율 계산)',
    'search_query': '데이터 검색/조회 (SELECT, WHERE)',
    'comparison_query': '비교/순위 분석 (ORDER BY, 최대/최소)',
    'specific_topic': '도메인 특화 분석',
    'temporal_query': '시간 기반 분석 (날짜별, 월별 집계)',
  };
  return descriptions[intent] || intent;
}
