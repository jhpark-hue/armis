/**
 * 텍스트 분석 유틸리티 (키워드 추출, 빈도수 분석)
 * Python NLP 없이 JavaScript/TypeScript로 구현
 */

// 한국어 불용어 목록
const KOREAN_STOPWORDS = new Set([
  '이', '그', '저', '것', '수', '등', '들', '및', '에', '의', '가', '을', '를',
  '은', '는', '로', '으로', '와', '과', '도', '만', '에서', '까지', '부터',
  '보다', '처럼', '같이', '대로', '만큼', '이다', '있다', '없다', '하다',
  '되다', '않다', '이런', '저런', '그런', '어떤', '무슨', '모든', '각',
  '더', '매우', '너무', '아주', '정말', '진짜', '좀', '약간', '다시',
  '또', '그리고', '그러나', '하지만', '그래서', '따라서', '그러므로',
  '때문에', '위해', '통해', '대해', '관해', '때', '후', '전', '중',
  '안', '밖', '위', '아래', '왼쪽', '오른쪽', '앞', '뒤', '사이',
  'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could',
  'should', 'may', 'might', 'must', 'can', 'shall', 'to', 'of', 'in',
  'for', 'on', 'with', 'at', 'by', 'from', 'as', 'or', 'and', 'but',
  'if', 'then', 'else', 'when', 'where', 'why', 'how', 'what', 'which',
  'who', 'whom', 'whose', 'this', 'that', 'these', 'those', 'it', 'its'
]);

// 한국어 조사/어미 패턴 (제거용) - 3글자 이상 단어에서만 적용
// 짧은 패턴은 정상적인 단어를 손상시킬 수 있으므로 긴 어미만 제거
const KOREAN_PARTICLE_PATTERNS = [
  /입니다$/,
  /습니다$/,
  /합니다$/,
  /됩니다$/,
  /았습니다$/,
  /었습니다$/,
  /에서$/,
  /에게$/,
  /에게서$/,
  /한테$/,
  /한테서$/,
  /으로서$/,
  /으로써$/,
  /이었다$/,
  /였다$/,
  /이라고$/,
  /라고$/,
];

export interface KeywordResult {
  keyword: string;
  count: number;
  frequency: number; // 전체 대비 비율
  rank: number;
}

export interface TextAnalysisResult {
  totalTokens: number;
  uniqueTokens: number;
  keywords: KeywordResult[];
  posDistribution?: Record<string, number>;
  topNgrams?: Array<{ ngram: string; count: number }>;
  charCount: number;
  sentenceCount: number;
}

/**
 * 한국어 조사/어미 제거 (안전한 버전)
 * 4글자 이상 단어에서만 적용하여 짧은 명사 손상 방지
 */
function removeKoreanParticles(word: string): string {
  // 4글자 미만 단어는 조사 제거 안함 (나라, 사람 등 손상 방지)
  if (word.length < 4) {
    return word;
  }
  
  let result = word;
  for (const pattern of KOREAN_PARTICLE_PATTERNS) {
    const newResult = result.replace(pattern, '');
    // 결과가 2글자 이상이어야 적용
    if (newResult.length >= 2) {
      result = newResult;
    }
  }
  return result;
}

/**
 * 텍스트를 토큰으로 분리 (한국어/영어 지원)
 */
function tokenize(text: string): string[] {
  // 특수문자 제거 (한글, 영문, 숫자만 유지)
  const cleaned = text
    .replace(/[^\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318Fa-zA-Z0-9\s]/g, ' ')
    .toLowerCase();
  
  // 공백으로 분리
  const tokens = cleaned
    .split(/\s+/)
    .filter(t => t.length > 1) // 1글자 제외
    .map(t => removeKoreanParticles(t))
    .filter(t => t.length > 1 && !KOREAN_STOPWORDS.has(t));
  
  return tokens;
}

/**
 * N-gram 생성 (연속 단어 조합)
 */
function generateNgrams(tokens: string[], n: number): string[] {
  const ngrams: string[] = [];
  for (let i = 0; i <= tokens.length - n; i++) {
    ngrams.push(tokens.slice(i, i + n).join(' '));
  }
  return ngrams;
}

/**
 * 빈도수 계산
 */
function countFrequency(items: string[]): Map<string, number> {
  const counter = new Map<string, number>();
  for (const item of items) {
    counter.set(item, (counter.get(item) || 0) + 1);
  }
  return counter;
}

/**
 * 텍스트 키워드 분석
 */
export function analyzeKeywords(
  text: string,
  topN: number = 20
): TextAnalysisResult {
  // 문장 수 계산
  const sentences = text.split(/[.!?。！？\n]+/).filter(s => s.trim().length > 0);
  const sentenceCount = sentences.length;
  
  // 토큰화
  const tokens = tokenize(text);
  const uniqueTokens = new Set(tokens);
  
  // 빈도수 계산
  const frequency = countFrequency(tokens);
  
  // 정렬 및 상위 N개 추출
  const sorted = Array.from(frequency.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, topN);
  
  const keywords: KeywordResult[] = sorted.map(([keyword, count], index) => ({
    keyword,
    count,
    frequency: tokens.length > 0 ? Math.round((count / tokens.length) * 10000) / 100 : 0,
    rank: index + 1
  }));
  
  // 2-gram 분석
  const bigrams = generateNgrams(tokens, 2);
  const bigramFreq = countFrequency(bigrams);
  const topBigrams = Array.from(bigramFreq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([ngram, count]) => ({ ngram, count }));
  
  return {
    totalTokens: tokens.length,
    uniqueTokens: uniqueTokens.size,
    keywords,
    topNgrams: topBigrams,
    charCount: text.length,
    sentenceCount
  };
}

/**
 * 데이터셋의 텍스트 컬럼 분석
 */
export function analyzeTextColumn(
  data: Record<string, any>[],
  columnName: string,
  topN: number = 30
): TextAnalysisResult & { columnName: string; rowCount: number } {
  // 해당 컬럼의 모든 텍스트 추출
  const texts = data
    .map(row => row[columnName])
    .filter(val => typeof val === 'string' && val.trim().length > 0)
    .join(' ');
  
  const result = analyzeKeywords(texts, topN);
  
  return {
    ...result,
    columnName,
    rowCount: data.length
  };
}

/**
 * 텍스트 컬럼 자동 감지
 */
export function detectTextColumns(data: Record<string, any>[]): string[] {
  if (!data || data.length === 0) return [];
  
  const firstRow = data[0];
  const textColumns: string[] = [];
  
  for (const [key, value] of Object.entries(firstRow)) {
    // 문자열 컬럼 중 평균 길이가 긴 것만 선택
    if (typeof value === 'string') {
      const avgLength = data.reduce((sum, row) => {
        const val = row[key];
        return sum + (typeof val === 'string' ? val.length : 0);
      }, 0) / data.length;
      
      // 평균 길이가 20자 이상인 컬럼만 텍스트 컬럼으로 간주
      if (avgLength > 20) {
        textColumns.push(key);
      }
    }
  }
  
  return textColumns;
}

/**
 * 키워드 분석 요청 감지
 */
export function isKeywordAnalysisRequest(message: string): boolean {
  const keywords = [
    '키워드', '빈도', '빈도수', '텍스트 분석', '워드', '단어',
    '자주 나오는', '많이 나오는', '주요 단어', '핵심 단어',
    '키워드 분석', '텍스트분석', '단어 분석', '워드 클라우드',
    'keyword', 'frequency', 'word', 'text analysis'
  ];
  
  const normalized = message.toLowerCase();
  return keywords.some(kw => normalized.includes(kw.toLowerCase()));
}

/**
 * 분석 결과를 차트 데이터로 변환
 */
export function toChartData(result: TextAnalysisResult): {
  barChart: Array<{ name: string; value: number }>;
  summary: string;
} {
  const barChart = result.keywords.slice(0, 15).map(k => ({
    name: k.keyword,
    value: k.count
  }));
  
  const topKeywords = result.keywords.slice(0, 5).map(k => k.keyword).join(', ');
  const summary = `총 ${result.totalTokens.toLocaleString()}개 단어 중 ${result.uniqueTokens.toLocaleString()}개 고유 단어가 발견되었습니다. 가장 많이 등장한 키워드는 "${topKeywords}" 입니다.`;
  
  return { barChart, summary };
}
