/**
 * Column Translator (컬럼 번역기)
 * 
 * 🎯 설계 의도: Dual-Model Pipeline (이중 모델 파이프라인)
 * 
 * 이 모듈은 의도적으로 경량 모델(gpt-4o-mini / phi4:14b)을 사용합니다.
 * SQL 쿼리 생성과 다른 모델을 사용하는 이유:
 * 
 * 1. **작업 복잡도 차이**
 *    - 컬럼 매핑: 단순 한글→영문 번역 (경량 모델로 충분)
 *    - SQL 생성: 복잡한 추론 필요 (고성능 모델 필요)
 * 
 * 2. **비용 효율성**
 *    - 데이터셋 등록 시 한 번만 실행되는 매핑 생성에
 *      고성능 모델을 사용하는 것은 불필요한 비용
 * 
 * 3. **일관성 보장 방식**
 *    - 매핑 결과는 DB에 저장 (columnMappings 필드)
 *    - SQL 생성 시 저장된 매핑을 참조하여 일관성 확보
 *    - 모델이 달라도 동일한 컬럼명 사용 보장
 * 
 * @see server/model-selector.ts - SQL 생성용 모델 선택 로직
 * @see server/llm-query-generator.ts - SQL 생성 시 columnMappings 활용
 */

import { generateChat, getCurrentProvider } from './ai-client';

interface ColumnMapping {
  [koreanName: string]: string;
}

const KOREAN_CHAR_PATTERN = /[\u3131-\u3163\uac00-\ud7a3]/;

function hasKorean(text: string): boolean {
  return KOREAN_CHAR_PATTERN.test(text);
}

function toSnakeCase(str: string): string {
  return str
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

// 대문자 유지하면서 특수문자만 제거하는 함수
function sanitizeUpperCase(str: string): string {
  return str
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^A-Za-z0-9_]/g, '')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .toUpperCase();
}

function generateDeterministicEnglishName(koreanName: string, index: number): string {
  // 복합 키워드 매핑 (순서 중요: 긴 키워드 먼저)
  const compoundMappings: Record<string, string> = {
    '고객관리번호': 'CUSTOMER_ID',
    '고객번호': 'CUSTOMER_NO',
    '주문번호': 'ORDER_NO',
    '거래번호': 'TRANSACTION_NO',
    '회원번호': 'MEMBER_NO',
    '사원번호': 'EMPLOYEE_NO',
    '상품코드': 'PRODUCT_CODE',
    '상품명': 'PRODUCT_NAME',
    '거래일자': 'TRANSACTION_DATE',
    '거래일시': 'TRANSACTION_DATETIME',
    '주문일자': 'ORDER_DATE',
    '등록일자': 'REG_DATE',
    '발매일련번호': 'ISSUE_SEQ_NO',
    '발매일시': 'ISSUE_DATETIME',
    '영수총액': 'RECEIPT_TOTAL_AMT',
    '운송수익': 'TRANSPORT_REVENUE',
    '판매금액': 'SALES_AMOUNT',
    '결제금액': 'PAYMENT_AMOUNT',
    '승차인원': 'BOARDING_COUNT',
    '하차인원': 'ALIGHTING_COUNT',
    'PNR번호': 'PNR_NO',
  };

  const simpleMappings: Record<string, string> = {
    '날짜': 'DATE',
    '일자': 'DATE',
    '년도': 'YEAR',
    '월': 'MONTH',
    '일': 'DAY',
    '시간': 'TIME',
    '이름': 'NAME',
    '성명': 'NAME',
    '번호': 'NO',
    '코드': 'CODE',
    '유형': 'TYPE',
    '종류': 'CATEGORY',
    '분류': 'CATEGORY',
    '금액': 'AMOUNT',
    '가격': 'PRICE',
    '비용': 'COST',
    '수량': 'QUANTITY',
    '개수': 'COUNT',
    '합계': 'TOTAL',
    '평균': 'AVERAGE',
    '비율': 'RATIO',
    '퍼센트': 'PERCENT',
    '설명': 'DESCRIPTION',
    '내용': 'CONTENT',
    '메모': 'MEMO',
    '주소': 'ADDRESS',
    '전화': 'PHONE',
    '이메일': 'EMAIL',
    '상태': 'STATUS',
    '결과': 'RESULT',
    '점수': 'SCORE',
    '등급': 'GRADE',
    '순위': 'RANK',
    '지역': 'REGION',
    '도시': 'CITY',
    '국가': 'COUNTRY',
    '부서': 'DEPARTMENT',
    '팀': 'TEAM',
    '직급': 'POSITION',
    '직책': 'TITLE',
    '사원': 'EMPLOYEE',
    '고객': 'CUSTOMER',
    '회원': 'MEMBER',
    '제품': 'PRODUCT',
    '상품': 'ITEM',
    '서비스': 'SERVICE',
    '주문': 'ORDER',
    '배송': 'DELIVERY',
    '결제': 'PAYMENT',
    '매출': 'SALES',
    '수익': 'REVENUE',
    '이익': 'PROFIT',
    '손실': 'LOSS',
    '승차': 'BOARDING',
    '하차': 'ALIGHTING',
    '승객': 'PASSENGER',
    '인원': 'COUNT',
    '역': 'STATION',
    '노선': 'LINE',
    '운행': 'OPERATION',
  };

  const trimmedName = koreanName.trim();
  
  // 먼저 복합 키워드 체크
  for (const [korean, english] of Object.entries(compoundMappings)) {
    if (trimmedName === korean || trimmedName.includes(korean)) {
      return english;
    }
  }
  
  // 단순 키워드 조합으로 영문명 생성
  const parts: string[] = [];
  let remaining = trimmedName;
  
  for (const [korean, english] of Object.entries(simpleMappings)) {
    if (remaining.includes(korean)) {
      parts.push(english);
      remaining = remaining.replace(korean, '');
    }
  }
  
  if (parts.length > 0) {
    return parts.join('_');
  }
  
  return `COLUMN_${index + 1}`;
}

function ensureUniqueNames(mappings: ColumnMapping): ColumnMapping {
  const result: ColumnMapping = {};
  const usedNames = new Set<string>();
  
  for (const [korean, english] of Object.entries(mappings)) {
    let uniqueName = english;
    let counter = 1;
    
    while (usedNames.has(uniqueName)) {
      uniqueName = `${english}_${counter}`;
      counter++;
    }
    
    usedNames.add(uniqueName);
    result[korean] = uniqueName;
  }
  
  return result;
}

async function translateColumnsWithLLM(columns: string[]): Promise<ColumnMapping | null> {
  const koreanColumns = columns.filter(hasKorean);
  
  if (koreanColumns.length === 0) {
    return null;
  }
  
  const systemPrompt = `You are a data column name translator. Convert Korean column names to UPPERCASE English identifiers for SQL databases.

Rules:
1. Use UPPERCASE_SNAKE_CASE (e.g., "고객관리번호" → "CUSTOMER_ID", "영수총액" → "RECEIPT_TOTAL_AMT")
2. Keep names short but meaningful (max 30 characters)
3. Use standard database naming conventions (ID, NO, AMT, QTY, CNT, DT, CD, NM)
4. Each name must be unique
5. Common abbreviations: 번호→NO/ID, 금액→AMT, 수량→QTY, 일자→DT, 코드→CD, 이름→NM

Output format: JSON object only, no explanation.`;

  const userPrompt = `Translate these Korean column names to UPPERCASE English:
${koreanColumns.map((col, i) => `${i + 1}. ${col}`).join('\n')}

Output format:
{"고객관리번호": "CUSTOMER_ID", "영수총액": "RECEIPT_TOTAL_AMT"}`;

  try {
    const provider = getCurrentProvider();
    const model = provider === 'openai' ? 'gpt-4o-mini' : 'phi4:14b';

    // 컬럼 번역은 부가 기능이므로 15초 타임아웃 적용 (Ollama 기본 180초 대기 방지)
    const COLUMN_TRANSLATE_TIMEOUT_MS = 15000;
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Column translation timeout (15s)')), COLUMN_TRANSLATE_TIMEOUT_MS)
    );

    const response = await Promise.race([
      generateChat({
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        temperature: 0.1,
        max_tokens: 1000
      }),
      timeoutPromise
    ]);
    
    const jsonMatch = response.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      console.log('[ColumnTranslator] LLM response did not contain valid JSON');
      return null;
    }
    
    const parsed = JSON.parse(jsonMatch[0]) as ColumnMapping;
    
    for (const col of koreanColumns) {
      if (!(col in parsed) || typeof parsed[col] !== 'string') {
        console.log(`[ColumnTranslator] Missing or invalid mapping for: ${col}`);
        return null;
      }
    }
    
    return parsed;
  } catch (error) {
    console.log(`[ColumnTranslator] LLM translation failed: ${error}`);
    return null;
  }
}

export async function generateColumnMappings(columns: string[]): Promise<ColumnMapping> {
  const mappings: ColumnMapping = {};
  
  for (let i = 0; i < columns.length; i++) {
    const col = columns[i];
    
    if (hasKorean(col)) {
      mappings[col] = generateDeterministicEnglishName(col, i);
    } else {
      const snakeCased = toSnakeCase(col);
      mappings[col] = snakeCased || `column_${i + 1}`;
    }
  }
  
  try {
    const llmMappings = await translateColumnsWithLLM(columns);
    
    if (llmMappings) {
      console.log('[ColumnTranslator] Using LLM-generated mappings');
      for (const [korean, english] of Object.entries(llmMappings)) {
        // 대문자 유지하면서 특수문자만 제거
        const sanitized = sanitizeUpperCase(english);
        if (sanitized && sanitized.length <= 30) {
          mappings[korean] = sanitized;
        }
      }
    }
  } catch (error) {
    console.log('[ColumnTranslator] LLM fallback to deterministic mappings');
  }
  
  return ensureUniqueNames(mappings);
}

export function getEnglishColumnName(koreanName: string, mappings: ColumnMapping | null): string {
  if (!mappings) return koreanName;
  return mappings[koreanName] || koreanName;
}

export function getKoreanColumnName(englishName: string, mappings: ColumnMapping | null): string {
  if (!mappings) return englishName;
  
  for (const [korean, english] of Object.entries(mappings)) {
    if (english === englishName) {
      return korean;
    }
  }
  
  return englishName;
}

export function createReverseMapping(mappings: ColumnMapping | null): Record<string, string> {
  if (!mappings) return {};
  
  const reverse: Record<string, string> = {};
  for (const [korean, english] of Object.entries(mappings)) {
    reverse[english] = korean;
  }
  return reverse;
}

export function buildColumnContext(columns: string[], mappings: ColumnMapping | null): string {
  if (!mappings) {
    return columns.map(col => `"${col}"`).join(', ');
  }
  
  return columns
    .map(col => {
      const eng = mappings[col];
      if (eng && eng !== col) {
        return `"${eng}" (한글명: ${col})`;
      }
      return `"${col}"`;
    })
    .join(', ');
}
