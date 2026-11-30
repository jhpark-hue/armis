/**
 * KoSGD 스타일 한글 정규화 모듈
 * 자연어 표현을 정규화된 값으로 변환
 * 
 * 주요 기능:
 * - 날짜 정규화: "다음 주 월요일", "이번 달 7일" → "2025-01-13"
 * - 시간 정규화: "오후 12시", "오전 11시 30분" → "12:00", "11:30"
 * - 수량 추출: "5성급", "2명", "5일 동안" → 5, 2, 5
 * - 지역명 정규화: "애리조나 피닉스" → "피닉스"
 */

export interface NormalizedValue {
  original: string;
  normalized: string;
  type: 'date' | 'time' | 'number' | 'location' | 'duration' | 'rating' | 'unknown';
  confidence: number;
}

export interface NormalizationResult {
  text: string;
  normalizations: NormalizedValue[];
  normalizedText: string;
}

const KOREAN_UNIT_NUMBERS: Record<string, number> = {
  '영': 0, '공': 0, '빵': 0,
  '일': 1, '이': 2, '삼': 3, '사': 4, '오': 5,
  '육': 6, '칠': 7, '팔': 8, '구': 9
};

const KOREAN_NATIVE_NUMBERS: Record<string, number> = {
  '하나': 1, '한': 1, '둘': 2, '두': 2,
  '셋': 3, '세': 3, '넷': 4, '네': 4,
  '다섯': 5, '여섯': 6, '일곱': 7, '여덟': 8, '아홉': 9,
  '열': 10, '스물': 20, '스무': 20, '서른': 30, '마흔': 40, '쉰': 50,
  '예순': 60, '일흔': 70, '여든': 80, '아흔': 90
};

const KOREAN_COMPOUND_NUMBERS: Record<string, number> = {
  '열하나': 11, '열한': 11, '열둘': 12, '열두': 12,
  '열셋': 13, '열세': 13, '열넷': 14, '열네': 14, '열다섯': 15,
  '열여섯': 16, '열일곱': 17, '열여덟': 18, '열아홉': 19,
  '스물하나': 21, '스물한': 21, '스물둘': 22, '스물두': 22,
  '스물셋': 23, '스물세': 23, '스물넷': 24, '스물네': 24, '스물다섯': 25,
  '스물여섯': 26, '스물일곱': 27, '스물여덟': 28, '스물아홉': 29,
  '서른하나': 31, '서른한': 31, '마흔하나': 41, '마흔한': 41,
  '쉰하나': 51, '쉰한': 51
};

const KOREAN_MULTIPLIERS: Record<string, number> = {
  '십': 10, '백': 100, '천': 1000, '만': 10000
};

const WEEKDAYS: Record<string, number> = {
  '월요일': 1, '월': 1,
  '화요일': 2, '화': 2,
  '수요일': 3, '수': 3,
  '목요일': 4, '목': 4,
  '금요일': 5, '금': 5,
  '토요일': 6, '토': 6,
  '일요일': 0, '일': 0
};

/**
 * 한국어 숫자를 아라비아 숫자로 변환 (개선된 버전)
 * 다중 음절 숫자 지원: "열다섯" → 15, "스물세" → 23
 */
export function parseKoreanNumber(text: string): number | null {
  if (!text) return null;
  
  const arabicMatch = text.match(/\d+/);
  if (arabicMatch) {
    return parseInt(arabicMatch[0], 10);
  }
  
  const trimmed = text.trim();
  
  if (KOREAN_COMPOUND_NUMBERS[trimmed] !== undefined) {
    return KOREAN_COMPOUND_NUMBERS[trimmed];
  }
  
  if (KOREAN_NATIVE_NUMBERS[trimmed] !== undefined) {
    return KOREAN_NATIVE_NUMBERS[trimmed];
  }
  
  if (KOREAN_UNIT_NUMBERS[trimmed] !== undefined) {
    return KOREAN_UNIT_NUMBERS[trimmed];
  }
  
  for (const [compound, value] of Object.entries(KOREAN_COMPOUND_NUMBERS)) {
    if (trimmed.includes(compound)) {
      return value;
    }
  }
  
  let result = 0;
  let current = 0;
  let tempStr = trimmed;
  
  const sortedNative = Object.entries(KOREAN_NATIVE_NUMBERS)
    .sort((a, b) => b[0].length - a[0].length);
  
  for (const [word, value] of sortedNative) {
    if (tempStr.startsWith(word)) {
      if (value >= 10) {
        result += value;
      } else {
        current = value;
      }
      tempStr = tempStr.slice(word.length);
      break;
    }
  }
  
  if (tempStr.length > 0) {
    for (const [word, value] of sortedNative) {
      if (tempStr.includes(word) && value < 10) {
        result += value;
        break;
      }
    }
  }
  
  result += current;
  
  if (result > 0) return result;
  
  result = 0;
  current = 0;
  
  for (const char of trimmed) {
    const unitNum = KOREAN_UNIT_NUMBERS[char];
    const multiplier = KOREAN_MULTIPLIERS[char];
    
    if (unitNum !== undefined) {
      current = current * 10 + unitNum;
    } else if (multiplier !== undefined) {
      if (current === 0) current = 1;
      if (multiplier === 10000) {
        result = (result + current) * 10000;
        current = 0;
      } else {
        result += current * multiplier;
        current = 0;
      }
    }
  }
  
  result += current;
  return result > 0 ? result : null;
}

/**
 * 시간 정규화: "오후 12시", "오전 11시 30분" → "12:00", "11:30"
 */
export function normalizeTime(text: string): NormalizedValue | null {
  const patterns = [
    /(?:오전|AM|am)\s*(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분)?/,
    /(?:오후|PM|pm)\s*(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분)?/,
    /(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분)?(?:\s*(?:오전|AM|am))?/,
    /(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분)?(?:\s*(?:오후|PM|pm))?/,
    /(?:정오|낮\s*12시)/,
    /(?:자정|밤\s*12시)/
  ];
  
  if (/정오|낮\s*12시/.test(text)) {
    return {
      original: text.match(/정오|낮\s*12시/)?.[0] || text,
      normalized: '12:00',
      type: 'time',
      confidence: 0.95
    };
  }
  
  if (/자정|밤\s*12시/.test(text)) {
    return {
      original: text.match(/자정|밤\s*12시/)?.[0] || text,
      normalized: '00:00',
      type: 'time',
      confidence: 0.95
    };
  }
  
  const pmPattern = /(?:오후|PM|pm)\s*(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분)?/;
  const pmMatch = text.match(pmPattern);
  if (pmMatch) {
    let hour = parseInt(pmMatch[1], 10);
    const minute = pmMatch[2] ? parseInt(pmMatch[2], 10) : 0;
    if (hour < 12) hour += 12;
    return {
      original: pmMatch[0],
      normalized: `${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}`,
      type: 'time',
      confidence: 0.95
    };
  }
  
  const amPattern = /(?:오전|AM|am)\s*(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분)?/;
  const amMatch = text.match(amPattern);
  if (amMatch) {
    let hour = parseInt(amMatch[1], 10);
    const minute = amMatch[2] ? parseInt(amMatch[2], 10) : 0;
    if (hour === 12) hour = 0;
    return {
      original: amMatch[0],
      normalized: `${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}`,
      type: 'time',
      confidence: 0.95
    };
  }
  
  const basicPattern = /(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분)?/;
  const basicMatch = text.match(basicPattern);
  if (basicMatch) {
    const hour = parseInt(basicMatch[1], 10);
    const minute = basicMatch[2] ? parseInt(basicMatch[2], 10) : 0;
    return {
      original: basicMatch[0],
      normalized: `${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}`,
      type: 'time',
      confidence: 0.8
    };
  }
  
  return null;
}

/**
 * 날짜 정규화: "다음 주 월요일", "이번 달 7일", "3월 8일" → "2025-01-13"
 */
export function normalizeDate(text: string, baseDate: Date = new Date()): NormalizedValue | null {
  const year = baseDate.getFullYear();
  const month = baseDate.getMonth();
  const day = baseDate.getDate();
  const dayOfWeek = baseDate.getDay();
  
  const absolutePattern = /(\d{1,2})월\s*(\d{1,2})일/;
  const absoluteMatch = text.match(absolutePattern);
  if (absoluteMatch) {
    const m = parseInt(absoluteMatch[1], 10);
    const d = parseInt(absoluteMatch[2], 10);
    const dateStr = `${year}-${m.toString().padStart(2, '0')}-${d.toString().padStart(2, '0')}`;
    return {
      original: absoluteMatch[0],
      normalized: dateStr,
      type: 'date',
      confidence: 0.95
    };
  }
  
  const monthDayPattern = /이번\s*달\s*(\d{1,2})일/;
  const monthDayMatch = text.match(monthDayPattern);
  if (monthDayMatch) {
    const d = parseInt(monthDayMatch[1], 10);
    const dateStr = `${year}-${(month + 1).toString().padStart(2, '0')}-${d.toString().padStart(2, '0')}`;
    return {
      original: monthDayMatch[0],
      normalized: dateStr,
      type: 'date',
      confidence: 0.9
    };
  }
  
  const nextMonthPattern = /다음\s*달\s*(\d{1,2})일/;
  const nextMonthMatch = text.match(nextMonthPattern);
  if (nextMonthMatch) {
    const d = parseInt(nextMonthMatch[1], 10);
    const nextMonth = month + 2;
    const adjustedYear = nextMonth > 12 ? year + 1 : year;
    const adjustedMonth = nextMonth > 12 ? nextMonth - 12 : nextMonth;
    const dateStr = `${adjustedYear}-${adjustedMonth.toString().padStart(2, '0')}-${d.toString().padStart(2, '0')}`;
    return {
      original: nextMonthMatch[0],
      normalized: dateStr,
      type: 'date',
      confidence: 0.9
    };
  }
  
  const simpleDayPattern = /(\d{1,2})일(?!\s*(?:동안|간))/;
  const simpleDayMatch = text.match(simpleDayPattern);
  if (simpleDayMatch && !text.includes('동안') && !text.includes('간')) {
    const d = parseInt(simpleDayMatch[1], 10);
    const dateStr = `${year}-${(month + 1).toString().padStart(2, '0')}-${d.toString().padStart(2, '0')}`;
    return {
      original: simpleDayMatch[0],
      normalized: dateStr,
      type: 'date',
      confidence: 0.7
    };
  }
  
  if (/오늘/.test(text)) {
    const dateStr = `${year}-${(month + 1).toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
    return {
      original: '오늘',
      normalized: dateStr,
      type: 'date',
      confidence: 0.95
    };
  }
  
  if (/내일/.test(text)) {
    const tomorrow = new Date(baseDate);
    tomorrow.setDate(day + 1);
    const dateStr = `${tomorrow.getFullYear()}-${(tomorrow.getMonth() + 1).toString().padStart(2, '0')}-${tomorrow.getDate().toString().padStart(2, '0')}`;
    return {
      original: '내일',
      normalized: dateStr,
      type: 'date',
      confidence: 0.95
    };
  }
  
  if (/모레/.test(text)) {
    const dayAfter = new Date(baseDate);
    dayAfter.setDate(day + 2);
    const dateStr = `${dayAfter.getFullYear()}-${(dayAfter.getMonth() + 1).toString().padStart(2, '0')}-${dayAfter.getDate().toString().padStart(2, '0')}`;
    return {
      original: '모레',
      normalized: dateStr,
      type: 'date',
      confidence: 0.95
    };
  }
  
  const nextWeekPattern = /다음\s*주\s*(월요일|화요일|수요일|목요일|금요일|토요일|일요일|월|화|수|목|금|토|일)/;
  const nextWeekMatch = text.match(nextWeekPattern);
  if (nextWeekMatch) {
    const targetDay = WEEKDAYS[nextWeekMatch[1]];
    if (targetDay !== undefined) {
      let daysUntil = (targetDay - dayOfWeek + 7) % 7;
      daysUntil += 7;
      const targetDate = new Date(baseDate);
      targetDate.setDate(day + daysUntil);
      const dateStr = `${targetDate.getFullYear()}-${(targetDate.getMonth() + 1).toString().padStart(2, '0')}-${targetDate.getDate().toString().padStart(2, '0')}`;
      return {
        original: nextWeekMatch[0],
        normalized: dateStr,
        type: 'date',
        confidence: 0.9
      };
    }
  }
  
  const thisWeekPattern = /이번\s*주\s*(월요일|화요일|수요일|목요일|금요일|토요일|일요일|월|화|수|목|금|토|일)/;
  const thisWeekMatch = text.match(thisWeekPattern);
  if (thisWeekMatch) {
    const targetDay = WEEKDAYS[thisWeekMatch[1]];
    if (targetDay !== undefined) {
      let daysUntil = (targetDay - dayOfWeek + 7) % 7;
      if (daysUntil === 0 && targetDay !== dayOfWeek) daysUntil = 7;
      const targetDate = new Date(baseDate);
      targetDate.setDate(day + daysUntil);
      const dateStr = `${targetDate.getFullYear()}-${(targetDate.getMonth() + 1).toString().padStart(2, '0')}-${targetDate.getDate().toString().padStart(2, '0')}`;
      return {
        original: thisWeekMatch[0],
        normalized: dateStr,
        type: 'date',
        confidence: 0.9
      };
    }
  }
  
  return null;
}

/**
 * 수량/단위 추출: "5성급", "2명", "5일 동안", "5박" → 숫자
 * 날짜 패턴 ("3월 8일", "이번 달 7일")과 충돌 방지
 */
export function extractQuantity(text: string, excludeDatePatterns: boolean = true): NormalizedValue | null {
  let workingText = text;
  
  if (excludeDatePatterns) {
    workingText = workingText.replace(/\d{1,2}월\s*\d{1,2}일/g, '___DATE___');
    workingText = workingText.replace(/이번\s*달\s*\d{1,2}일/g, '___DATE___');
    workingText = workingText.replace(/다음\s*달\s*\d{1,2}일/g, '___DATE___');
    workingText = workingText.replace(/(?:오늘|내일|모레)/g, '___DATE___');
  }
  
  const patterns: Array<{ regex: RegExp; type: 'rating' | 'number' | 'duration' }> = [
    { regex: /(\d+)\s*성급/, type: 'rating' },
    { regex: /(\d+)\s*점/, type: 'rating' },
    { regex: /(\d+)\s*(?:명|분|인)(?!\s*[일월])/, type: 'number' },
    { regex: /(\d+)\s*(?:개|실|객실)/, type: 'number' },
    { regex: /(\d+)\s*박(?:\s*(?:동안|간|예약|숙박))?/, type: 'duration' },
    { regex: /(\d+)\s*일\s*(?:동안|간|숙박)/, type: 'duration' },
    { regex: /(\d+)\s*시간/, type: 'duration' },
    { regex: /(\d+)\s*(?:달러|원|만원)/, type: 'number' },
  ];
  
  for (const { regex, type } of patterns) {
    const match = workingText.match(regex);
    if (match) {
      return {
        original: match[0],
        normalized: match[1],
        type,
        confidence: 0.95
      };
    }
  }
  
  const koreanCompoundPatterns: Array<{ regex: RegExp; type: 'number' }> = [
    { regex: /(스물셋|스물세|스물둘|스물두|스물한|스물하나|스물다섯|스물넷|스물네|스물여섯|스물일곱|스물여덟|스물아홉|열다섯|열넷|열네|열셋|열세|열둘|열두|열한|열하나|열여섯|열일곱|열여덟|열아홉|서른둘|서른두|서른한|스물|서른|마흔|쉰|열)\s*(?:명|분|인|개)/, type: 'number' },
    { regex: /(한|두|세|네|다섯|여섯|일곱|여덟|아홉)\s*(?:명|분|인|개)/, type: 'number' },
  ];
  
  for (const { regex, type } of koreanCompoundPatterns) {
    const match = workingText.match(regex);
    if (match) {
      const num = parseKoreanNumber(match[1]);
      if (num !== null) {
        return {
          original: match[0],
          normalized: num.toString(),
          type,
          confidence: 0.9
        };
      }
    }
  }
  
  return null;
}

/**
 * 지역명 정규화: "애리조나 피닉스" → "피닉스"
 */
export function normalizeLocation(text: string): NormalizedValue | null {
  const prefixPatterns = [
    /(?:한국|대한민국)\s+(.+)/,
    /(?:미국|영국|프랑스|일본|중국)\s+(.+)/,
    /(?:서울|부산|인천|대구|광주|대전|울산|세종)\s*(?:시|특별시|광역시)?\s*(.+)/,
    /(.+?)\s+(?:지역|시내|시|구|동|읍|면|리)$/,
  ];
  
  for (const pattern of prefixPatterns) {
    const match = text.match(pattern);
    if (match && match[1]) {
      return {
        original: text,
        normalized: match[1].trim(),
        type: 'location',
        confidence: 0.8
      };
    }
  }
  
  const suffixPattern = /(.+?)\s*(?:에서|에|으로|로|까지)$/;
  const suffixMatch = text.match(suffixPattern);
  if (suffixMatch) {
    return {
      original: text,
      normalized: suffixMatch[1].trim(),
      type: 'location',
      confidence: 0.85
    };
  }
  
  return null;
}

/**
 * 텍스트 전체 정규화
 */
export function normalizeText(text: string, baseDate: Date = new Date()): NormalizationResult {
  const normalizations: NormalizedValue[] = [];
  let normalizedText = text;
  
  const timeResult = normalizeTime(text);
  if (timeResult) {
    normalizations.push(timeResult);
    normalizedText = normalizedText.replace(timeResult.original, timeResult.normalized);
  }
  
  const dateResult = normalizeDate(text, baseDate);
  if (dateResult) {
    normalizations.push(dateResult);
    normalizedText = normalizedText.replace(dateResult.original, dateResult.normalized);
  }
  
  const quantityResult = extractQuantity(text);
  if (quantityResult) {
    normalizations.push(quantityResult);
  }
  
  return {
    text,
    normalizations,
    normalizedText
  };
}

/**
 * SQL 쿼리용 값 정규화
 * 사용자 입력에서 SQL에 사용할 수 있는 정규화된 값 추출
 */
export function normalizeForSQL(text: string, columnType: 'date' | 'time' | 'number' | 'text'): string | null {
  switch (columnType) {
    case 'date': {
      const result = normalizeDate(text);
      return result?.normalized || null;
    }
    case 'time': {
      const result = normalizeTime(text);
      return result?.normalized || null;
    }
    case 'number': {
      const result = extractQuantity(text);
      if (result) return result.normalized;
      const num = parseKoreanNumber(text);
      return num !== null ? num.toString() : null;
    }
    case 'text':
    default:
      return text;
  }
}

/**
 * 슬롯 값 정규화 (KoSGD 스타일)
 * action의 values를 canonical_values로 변환
 */
export function normalizeSlotValue(slotName: string, value: string, baseDate: Date = new Date()): string {
  const dateSlots = ['예약일', '체크인_날짜', '출발일', '도착일', '날짜', '일자'];
  const timeSlots = ['예약시간', '출발시간', '도착시간', '시간', '알람_시간'];
  const countSlots = ['좌석_수', '객실_수', '인원', '수량', '티켓_수'];
  const ratingSlots = ['등급', '평점', '별점'];
  const durationSlots = ['숙박기간', '기간', '체류일수'];
  
  if (dateSlots.some(s => slotName.includes(s))) {
    const result = normalizeDate(value, baseDate);
    return result?.normalized || value;
  }
  
  if (timeSlots.some(s => slotName.includes(s))) {
    const result = normalizeTime(value);
    return result?.normalized || value;
  }
  
  if (countSlots.some(s => slotName.includes(s)) || ratingSlots.some(s => slotName.includes(s)) || durationSlots.some(s => slotName.includes(s))) {
    const result = extractQuantity(value);
    return result?.normalized || value;
  }
  
  return value;
}

/**
 * 쿼리 전처리: 자연어 표현을 SQL 친화적으로 변환
 * 날짜와 수량 추출 시 충돌 방지
 */
export function preprocessQueryForSQL(query: string, baseDate: Date = new Date()): {
  processedQuery: string;
  extractedValues: Record<string, NormalizedValue>;
} {
  const extractedValues: Record<string, NormalizedValue> = {};
  let processedQuery = query;
  let workingQuery = query;
  
  const timeResult = normalizeTime(query);
  if (timeResult) {
    extractedValues['time'] = timeResult;
    processedQuery = processedQuery.replace(timeResult.original, `'${timeResult.normalized}'`);
    workingQuery = workingQuery.replace(timeResult.original, '');
  }
  
  const dateResult = normalizeDate(query, baseDate);
  if (dateResult) {
    extractedValues['date'] = dateResult;
    processedQuery = processedQuery.replace(dateResult.original, `'${dateResult.normalized}'`);
    workingQuery = workingQuery.replace(dateResult.original, '');
  }
  
  const quantityPatterns = [
    { regex: /(\d+)\s*성급/, key: 'rating' },
    { regex: /(\d+)\s*(?:명|분|인)(?!\s*[일월])/, key: 'count' },
    { regex: /(\d+)\s*박(?:\s*(?:동안|간|예약|숙박))?/, key: 'duration' },
    { regex: /(\d+)\s*일\s*(?:동안|간|숙박)/, key: 'duration' },
  ];
  
  for (const { regex, key } of quantityPatterns) {
    const match = workingQuery.match(regex);
    if (match && !extractedValues[key]) {
      extractedValues[key] = {
        original: match[0],
        normalized: match[1],
        type: 'number',
        confidence: 0.95
      };
    }
  }
  
  const koreanCountPattern = /(스물셋|스물세|스물둘|스물두|스물한|스물하나|스물다섯|스물넷|스물네|스물여섯|스물일곱|스물여덟|스물아홉|열다섯|열넷|열네|열셋|열세|열둘|열두|열한|열하나|열여섯|열일곱|열여덟|열아홉|서른둘|서른두|서른한|스물|서른|마흔|열|한|두|세|네|다섯|여섯|일곱|여덟|아홉)\s*(?:명|분|인|개)/;
  const koreanMatch = workingQuery.match(koreanCountPattern);
  if (koreanMatch && !extractedValues['count']) {
    const num = parseKoreanNumber(koreanMatch[1]);
    if (num !== null) {
      extractedValues['count'] = {
        original: koreanMatch[0],
        normalized: num.toString(),
        type: 'number',
        confidence: 0.9
      };
    }
  }
  
  return { processedQuery, extractedValues };
}

export default {
  normalizeTime,
  normalizeDate,
  extractQuantity,
  normalizeLocation,
  normalizeText,
  normalizeForSQL,
  normalizeSlotValue,
  preprocessQueryForSQL,
  parseKoreanNumber
};
