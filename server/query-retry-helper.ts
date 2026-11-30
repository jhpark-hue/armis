/**
 * DuckDB 쿼리 재시도 헬퍼
 * 날짜 변환 에러 발생 시 자동으로 다른 변환 함수를 시도
 * 컬럼명 오류 시 Candidate bindings를 활용해 자동 수정
 */

interface QueryRetryResult {
  success: boolean;
  data?: any[];
  error?: string;
  retriedSql?: string;
}

type ColumnTypeMetadata = string | { type?: string };

/**
 * SQL 문자열 리터럴과 주석을 그대로 두고 실행 가능한 코드 구간만 변환한다.
 * 작은따옴표는 SQL 표준의 doubled quote('') 이스케이프를 처리하며,
 * 블록 주석은 중첩된 경우에도 바깥 주석이 끝날 때까지 보존한다.
 */
function transformSqlCode(sql: string, transform: (code: string) => string): string {
  const parts: string[] = [];
  let codeStart = 0;
  let i = 0;

  const appendCode = (end: number) => {
    if (end > codeStart) parts.push(transform(sql.slice(codeStart, end)));
  };

  while (i < sql.length) {
    if (sql[i] === '$') {
      const delimiterMatch = /^\$(?:[a-zA-Z_][a-zA-Z0-9_]*)?\$/.exec(sql.slice(i));
      if (delimiterMatch) {
        appendCode(i);
        const literalStart = i;
        const delimiter = delimiterMatch[0];
        const literalEnd = sql.indexOf(delimiter, i + delimiter.length);
        i = literalEnd === -1 ? sql.length : literalEnd + delimiter.length;
        parts.push(sql.slice(literalStart, i));
        codeStart = i;
        continue;
      }
    }

    if (sql[i] === "'") {
      appendCode(i);
      const literalStart = i++;
      const prefixIndex = literalStart - 1;
      const escapeString = prefixIndex >= 0
        && /[eE]/.test(sql[prefixIndex])
        && (prefixIndex === 0 || !/[a-zA-Z0-9_]/.test(sql[prefixIndex - 1]));
      while (i < sql.length) {
        if (escapeString && sql[i] === '\\' && i + 1 < sql.length) {
          i += 2;
          continue;
        }
        if (sql[i] !== "'") {
          i++;
          continue;
        }
        if (sql[i + 1] === "'") {
          i += 2;
          continue;
        }
        i++;
        break;
      }
      parts.push(sql.slice(literalStart, i));
      codeStart = i;
      continue;
    }

    if (sql[i] === '"') {
      i++;
      while (i < sql.length) {
        if (sql[i] !== '"') {
          i++;
          continue;
        }
        if (sql[i + 1] === '"') {
          i += 2;
          continue;
        }
        i++;
        break;
      }
      continue;
    }

    if (sql[i] === '-' && sql[i + 1] === '-') {
      appendCode(i);
      const commentStart = i;
      const newline = sql.indexOf('\n', i + 2);
      i = newline === -1 ? sql.length : newline;
      parts.push(sql.slice(commentStart, i));
      codeStart = i;
      continue;
    }

    if (sql[i] === '/' && sql[i + 1] === '*') {
      appendCode(i);
      const commentStart = i;
      let depth = 1;
      i += 2;
      while (i < sql.length && depth > 0) {
        if (sql[i] === '/' && sql[i + 1] === '*') {
          depth++;
          i += 2;
        } else if (sql[i] === '*' && sql[i + 1] === '/') {
          depth--;
          i += 2;
        } else {
          i++;
        }
      }
      parts.push(sql.slice(commentStart, i));
      codeStart = i;
      continue;
    }

    i++;
  }

  appendCode(sql.length);
  return parts.join('');
}
/**
 * 숫자 의미로 분류된 문자열 컬럼의 bare MIN/MAX를 실행 전에 숫자 집계로 바꾼다.
 * DuckDB는 VARCHAR MIN/MAX를 허용해 사전식 결과를 반환하므로 오류 기반 재시도로는
 * 이 문제를 감지할 수 없다. 날짜와 일반 문자열 컬럼은 메타데이터상 numeric이
 * 아니므로 원래 MIN/MAX 의미를 유지한다.
 */
export function normalizeNumericMinMax(
  sql: string,
  columnTypes?: Record<string, ColumnTypeMetadata> | null,
): string {
  if (!columnTypes) return sql;

  const numericColumns = new Set(
    Object.entries(columnTypes)
      .filter(([, metadata]) => {
        const type = typeof metadata === 'string' ? metadata : metadata?.type;
        return type?.toLowerCase() === 'numeric';
      })
      .map(([column]) => column),
  );

  if (numericColumns.size === 0) return sql;

  const bareMinMaxPattern = /\b(MIN|MAX)\s*\(\s*("[^"]+"|[a-zA-Z가-힣_][a-zA-Z가-힣0-9_]*)\s*\)/gi;
  return transformSqlCode(sql, (code) => {
    return code.replace(bareMinMaxPattern, (match, aggregate: string, identifier: string) => {
      const column = identifier.startsWith('"')
        ? identifier.slice(1, -1).replace(/""/g, '"')
        : identifier;
      if (!numericColumns.has(column)) return match;

      const replacement = `${aggregate}(TRY_CAST(${identifier} AS DOUBLE))`;
      console.log(`[Query Retry] 숫자 MIN/MAX 사전 보정: ${match} → ${replacement}`);
      return replacement;
    });
  });
}

/**
 * 요일 순서 맵 (월~일 순)
 */
const WEEKDAY_ORDER: Record<string, number> = {
  '월요일': 1, '화요일': 2, '수요일': 3, '목요일': 4, 
  '금요일': 5, '토요일': 6, '일요일': 7
};

/**
 * 결과 데이터에서 첫 번째 컬럼이 NULL인 행 필터링
 * 요일별 집계 등에서 날짜 변환 실패로 인한 NULL 행 제거
 * 요일 컬럼이 있으면 월~일 순으로 정렬
 */
function filterNullRows(data: any[]): any[] {
  if (!data || data.length === 0) return data;
  
  // 첫 번째 행의 키들을 가져옴
  const keys = Object.keys(data[0]);
  if (keys.length === 0) return data;
  
  // 첫 번째 컬럼(보통 그룹핑 컬럼)이 NULL인 행 제거
  const firstKey = keys[0];
  let filtered = data.filter(row => {
    const value = row[firstKey];
    // NULL, undefined, 빈 문자열, "-" 제거
    return value !== null && value !== undefined && value !== '' && value !== '-';
  });
  
  if (filtered.length < data.length) {
    console.log(`[Query Retry] NULL 행 필터링: ${data.length} → ${filtered.length} (${data.length - filtered.length}개 제거)`);
  }
  
  // 요일 컬럼인 경우 월~일 순으로 정렬
  const firstValue = filtered[0]?.[firstKey];
  if (firstValue && WEEKDAY_ORDER[firstValue] !== undefined) {
    console.log(`[Query Retry] 요일 순서 정렬 적용 (월~일)`);
    filtered = filtered.sort((a, b) => {
      const orderA = WEEKDAY_ORDER[a[firstKey]] ?? 99;
      const orderB = WEEKDAY_ORDER[b[firstKey]] ?? 99;
      return orderA - orderB;
    });
  }
  
  return filtered;
}

/**
 * 컬럼 미발견 에러인지 확인
 * 예: Binder Error: Referenced column "고객ID" not found in FROM clause!
 */
function isColumnNotFoundError(error: any): boolean {
  if (!error || !error.message) return false;
  
  const patterns = [
    /referenced column.*not found/i,
    /column.*does not exist/i,
    /binder error.*not found/i,
  ];
  
  return patterns.some(pattern => pattern.test(error.message));
}

/**
 * 오류 메시지에서 잘못된 컬럼명과 후보 컬럼명들을 추출
 */
function extractColumnInfo(errorMessage: string): {
  wrongColumn: string | null;
  candidates: string[];
} {
  // 잘못된 컬럼명 추출: "고객ID" not found
  const wrongColumnMatch = errorMessage.match(/column\s*"([^"]+)"\s*not found/i) ||
                           errorMessage.match(/Referenced column\s*"?([^\s"]+)"?\s*not found/i);
  const wrongColumn = wrongColumnMatch ? wrongColumnMatch[1] : null;
  
  // Candidate bindings 추출
  const candidateMatch = errorMessage.match(/Candidate bindings:\s*([^\n]+)/i);
  const candidates: string[] = [];
  
  if (candidateMatch) {
    // "휴면고객여부", "고객관리번호" 등 추출
    const candidateStr = candidateMatch[1];
    const matches = candidateStr.matchAll(/"([^"]+)"/g);
    for (const match of matches) {
      candidates.push(match[1]);
    }
  }
  
  return { wrongColumn, candidates };
}

/**
 * 두 문자열 간의 유사도 계산 (Jaccard 유사도 + 부분 일치 보너스)
 */
function calculateSimilarity(str1: string, str2: string): number {
  const s1 = str1.toLowerCase();
  const s2 = str2.toLowerCase();
  
  // 정확히 일치
  if (s1 === s2) return 1.0;
  
  // 부분 문자열 포함 (높은 우선순위)
  if (s2.includes(s1) || s1.includes(s2)) {
    return 0.9;
  }
  
  // 공통 단어/형태소 기반 유사도
  // 한글 문자 단위로 분리
  const chars1 = new Set(s1.split(''));
  const chars2 = new Set(s2.split(''));
  
  let intersection = 0;
  for (const char of chars1) {
    if (chars2.has(char)) {
      intersection++;
    }
  }
  
  const union = chars1.size + chars2.size - intersection;
  return union > 0 ? intersection / union : 0;
}

/**
 * 가장 유사한 후보 컬럼 찾기
 * @param wrongColumn 잘못된 컬럼명
 * @param candidates 후보 컬럼들
 * @param minScore 최소 유사도 점수 (기본값: 0.15)
 * @returns 가장 유사한 컬럼명 또는 null (유사도가 기준 미달 시)
 */
function findBestCandidate(wrongColumn: string, candidates: string[], minScore: number = 0.15): string | null {
  if (candidates.length === 0) return null;
  
  let bestCandidate: string | null = null;
  let bestScore = 0;
  
  // 동의어 매핑 (사용자 용어 → 실제 컬럼 키워드)
  // 영어-한국어 컬럼명 매핑 강화
  const synonymKeywords: Record<string, string[]> = {
    // 고객 관련
    '고객': ['고객관리번호', '고객번호', '고객코드', '고객', '회원', 'customer', '고객ID'],
    '고객id': ['고객관리번호', '고객번호', '고객코드', '고객ID'],
    'customer_id': ['고객관리번호', '고객번호', '고객코드', '고객통합관리번호', '고객ID'],
    'customerid': ['고객관리번호', '고객번호', '고객ID'],
    'id': ['관리번호', '번호', '코드', 'id', 'ID'],
    
    // 금액 관련
    '금액': ['영수총액', '총액', '금액', '합계', 'amount', 'total', 'price'],
    '구매금액': ['영수총액', '총액', '결제금액', '판매금액', '구입합계금액'],
    '총구매금액': ['영수총액', '총액', '합계'],
    'total_amount': ['영수총액', '총액', '금액', '합계', '결제금액'],
    'totalamount': ['영수총액', '총액', '금액'],
    'amount': ['영수총액', '총액', '금액', '합계'],
    'fare': ['영수총액', '운임', '요금', '금액', '결제금액'],
    'sales_amount': ['영수총액', '판매금액', '매출금액'],
    'price': ['영수총액', '금액', '가격', '요금'],
    
    // 주문/거래 관련
    'order_id': ['PNR번호', '주문번호', '발매일련번호', '거래번호'],
    'orderid': ['PNR번호', '주문번호', '발매일련번호'],
    
    // 연령 관련
    'age_group': ['연령대', '나이', '연령', '연령구분'],
    'agegroup': ['연령대', '나이', '연령'],
    'age': ['연령대', '나이', '연령'],
    '연령': ['연령대', '나이'],
    
    // 성별 관련
    'gender': ['성별', '성'],
    'sex': ['성별', '성'],
    
    // 역/교통 관련
    'departure_station': ['출발역', '출발역명', '출발지'],
    'departurestation': ['출발역', '출발역명'],
    'arrival_station': ['도착역', '도착역명', '도착지'],
    'arrivalstation': ['도착역', '도착역명'],
    'station': ['역', '역명', '출발역', '도착역'],
    '역': ['역명', '출발역', '도착역'],
    'boarding': ['승차', '승차인원', '총승차', '탑승'],
    'alighting': ['하차', '하차인원', '총하차', '하승'],
    'passenger': ['승객', '인원', '승차인원', '이용객'],
    'passenger_count': ['승차인원', '하차인원', '이용인원', '인원'],
    'passengercount': ['승차인원', '하차인원', '이용인원'],
    '승차': ['승차인원', '총승차', '탑승인원'],
    '하차': ['하차인원', '총하차', '하승인원'],
    
    // 노선/거리 관련
    'route': ['노선', '노선명', '경로'],
    'distance': ['거리', '이동거리', '운행거리'],
    'segment': ['구간', '노선구간', '운행구간'],
    'segments': ['구간', '노선구간'],
    
    // 좌석/등급 관련
    'seat_class': ['좌석등급', '좌석', '등급', '객실등급'],
    'seatclass': ['좌석등급', '좌석'],
    'train_class': ['좌석등급', '열차등급'],
    '등급': ['등급코드', '등급', '객실등급', 'grade', 'level', '좌석등급'],
    
    // 날짜 관련
    '날짜': ['일자', '일시', 'date', '등록일', '발매일', '운행일자'],
    'date': ['발매일시', '출발일시', '등록일시', '일자', '일시', '구매일자', '출발일자'],
    'purchase_date': ['구매일자', '구매일', '주문일자', '결제일'],
    'purchasedate': ['구매일자', '구매일'],
    'departure_date': ['출발일자', '출발일', '운행일자'],
    'departuredate': ['출발일자', '출발일'],
    
    // 리드타임 관련
    'lead_time': ['리드타임', '선구매일수', '예약기간'],
    'leadtime': ['리드타임', '선구매일수'],
    
    // 요일 관련
    'weekday': ['요일', '주중', '요일명'],
    'day': ['요일', '일'],
    
    // 기타
    '구분': ['구분코드', '분류코드', 'type', '유형'],
    'group_id': ['그룹', '그룹번호', '그룹코드', '고객구분코드', '고객등급코드'],
    'type': ['유형', '구분', '분류'],
    'category': ['카테고리', '분류', '유형'],
    
    // 고객 등급/충성도 관련
    'loyalty': ['충성도', '고객등급', '회원등급'],
    'loyalty_tier': ['충성도등급', '고객등급', '회원등급', '고객등급코드'],
    'loyaltytier': ['충성도등급', '고객등급', '회원등급'],
    'tier': ['등급', '고객등급', '회원등급'],
    'membership': ['회원', '회원구분', '멤버십'],
    'status': ['상태', '처리상태', '진행상태'],
    
    // 정기권/할인 관련
    'subscription': ['정기권', '정기이용권', '구독'],
    'pass': ['정기권', '이용권', '패스'],
    'discount': ['할인', '할인금액', '할인율'],
    'free_ride': ['무임', '무임승차', '무료'],
    'freeride': ['무임', '무임승차'],
  };
  
  const wrongLower = wrongColumn.toLowerCase();
  
  for (const candidate of candidates) {
    let score = calculateSimilarity(wrongColumn, candidate);
    
    // 동의어 매칭 보너스
    for (const [key, keywords] of Object.entries(synonymKeywords)) {
      if (wrongLower.includes(key) || wrongLower === key) {
        for (const keyword of keywords) {
          if (candidate.toLowerCase().includes(keyword.toLowerCase())) {
            score += 0.4;  // 동의어 매칭 보너스 증가
            break;
          }
        }
      }
    }
    
    if (score > bestScore) {
      bestScore = score;
      bestCandidate = candidate;
    }
  }
  
  // 최소 유사도 기준 검사
  if (bestScore < minScore) {
    console.log(`[Query Retry] 컬럼 매칭 실패: "${wrongColumn}" - 유사한 컬럼 없음 (best score: ${bestScore.toFixed(2)} < min: ${minScore})`);
    return null;
  }
  
  console.log(`[Query Retry] 컬럼 매칭: "${wrongColumn}" → "${bestCandidate}" (score: ${bestScore.toFixed(2)})`);
  return bestCandidate;
}

/**
 * SQL에서 잘못된 컬럼명을 올바른 컬럼명으로 대체
 * 유니코드(한글) 안전한 방식으로 처리
 */
function replaceColumnInSql(sql: string, wrongColumn: string, correctColumn: string): string {
  // 특수문자 이스케이프
  const escapeRegex = (str: string) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedWrong = escapeRegex(wrongColumn);
  
  // 1. 따옴표로 감싼 경우 먼저 처리
  let result = sql.replace(new RegExp(`"${escapedWrong}"`, 'g'), `"${correctColumn}"`);
  
  // 2. 따옴표 없는 경우 - 한글 지원을 위해 구분자 기반 처리
  // SQL 토큰 구분자: 공백, 쉼표, 괄호, 연산자, 세미콜론, 점 등
  // 전역 매칭을 위해 split/join 방식 사용
  const parts = result.split(new RegExp(`(${escapedWrong})`, 'g'));
  
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] === wrongColumn) {
      // 앞뒤 문맥 확인
      const before = i > 0 ? parts[i - 1] : '';
      const after = i < parts.length - 1 ? parts[i + 1] : '';
      
      // 이미 따옴표로 감싸진 경우 건너뛰기
      if (before.endsWith('"') || after.startsWith('"')) {
        continue;
      }
      
      // 앞 구분자 확인 (문자열 끝이 구분자이거나 비어있으면 OK)
      // 세미콜론, 점, 콜론 추가
      const beforeOk = before.length === 0 || /[\s,()=<>!+\-*/;.:]$/.test(before);
      // 뒤 구분자 확인 (문자열 시작이 구분자이거나 비어있으면 OK)  
      const afterOk = after.length === 0 || /^[\s,()=<>!+\-*/;.:]/.test(after);
      
      if (beforeOk && afterOk) {
        parts[i] = `"${correctColumn}"`;
      }
    }
  }
  
  result = parts.join('');
  
  console.log(`[Query Retry] 컬럼 대체 완료: "${wrongColumn}" → "${correctColumn}"`);
  console.log(`[Query Retry] 대체 전: ${sql.substring(0, 150)}`);
  console.log(`[Query Retry] 대체 후: ${result.substring(0, 150)}`);
  
  return result;
}

/**
 * 에러 메시지가 날짜 변환 관련인지 확인
 * 더 정확한 패턴 매칭으로 오탐 방지
 */
function isDateConversionError(error: any): boolean {
  if (!error || !error.message) return false;
  
  const errorMessage = error.message.toLowerCase();
  
  // 정확한 날짜 변환 에러 패턴 (필수 키워드 조합)
  const dateConversionPatterns = [
    // DuckDB 날짜 변환 에러
    /conversion error.*date/i,
    /conversion error.*timestamp/i,
    /could not convert.*to date/i,
    /could not convert.*to timestamp/i,
    /invalid.*date/i,
    /invalid.*timestamp/i,
    /cast.*as date.*failed/i,
    /cast.*as timestamp.*failed/i,
    /strptime.*error/i,
    /date format/i,
    /date parsing/i,
    /timestamp format/i,
  ];
  
  // 날짜 관련 에러만 매칭 (단순 "cast" 또는 "date" 키워드는 무시)
  const isDateError = dateConversionPatterns.some(pattern => pattern.test(error.message));
  
  if (isDateError) {
    console.log(`[Query Retry] 날짜 변환 에러 패턴 매칭됨: ${error.message.substring(0, 100)}`);
  }
  
  return isDateError;
}

/**
 * 에러 메시지가 타입 불일치 관련인지 확인 (VARCHAR에 집계함수 적용 시)
 * 예: "No function matches the given name and argument types 'sum(VARCHAR)'"
 */
function isTypeMismatchError(error: any): boolean {
  if (!error || !error.message) return false;
  
  const typeMismatchPatterns = [
    /no function matches.*varchar/i,
    /no function matches.*string/i,
    /argument type.*varchar/i,
    /sum\(varchar\)/i,
    /avg\(varchar\)/i,
    /min\(varchar\)/i,
    /max\(varchar\)/i,
    /stddev\(varchar\)/i,
    /variance\(varchar\)/i,
    /median\(varchar\)/i,
    /cannot be applied to.*varchar/i,
    /date_trunc.*varchar/i,
    /could not parse string.*according to format/i,  // STRPTIME 형식 오류
    /invalid input error.*could not parse/i,  // STRPTIME 파싱 오류
  ];
  
  const isTypeError = typeMismatchPatterns.some(pattern => pattern.test(error.message));
  
  if (isTypeError) {
    console.log(`[Query Retry] 타입 불일치 에러 감지: ${error.message.substring(0, 100)}`);
  }
  
  return isTypeError;
}

/**
 * 에러 메시지가 변환 에러인지 확인 (빈 문자열이나 유효하지 않은 값 변환 시)
 * 예: "Conversion Error: Could not convert string "" to DECIMAL"
 */
function isConversionError(error: any): boolean {
  if (!error || !error.message) return false;
  
  const conversionPatterns = [
    /conversion error.*could not convert/i,
    /could not convert string.*to.*decimal/i,
    /could not convert string.*to.*integer/i,
    /could not convert string.*to.*double/i,
    /could not convert string.*to.*numeric/i,
    /invalid input syntax for.*integer/i,
    /invalid input syntax for.*numeric/i,
  ];
  
  const isConvError = conversionPatterns.some(pattern => pattern.test(error.message));
  
  if (isConvError) {
    console.log(`[Query Retry] 변환 에러 감지: ${error.message.substring(0, 120)}`);
  }
  
  return isConvError;
}

/**
 * Preserve explicit integer and decimal precision during conversion retries.
 */
function replaceCastWithTryCast(sql: string): string {
  const castPattern = /\bCAST(\s*\(\s*(?:"(?:[^"]|"")*"|[^\s,()]+)\s+AS\s+(?:DECIMAL|NUMERIC|HUGEINT|BIGINT|INTEGER|INT|DOUBLE)(?:\s*\([^)]*\))?\s*\))/gi;
  return transformSqlCode(sql, (code) => code.replace(castPattern, "TRY_CAST$1"));
}

function castIdentifiersInSafeArithmeticExpression(
  expression: string,
  requireBinaryOperator = false,
): string | null {
  const identifier = `(?:"(?:[^"]|"")*"|[a-zA-Z가-힣_][a-zA-Z가-힣0-9_]*)`;
  const qualifiedIdentifier = `${identifier}(?:\\s*\\.\\s*${identifier})*`;
  const tokenPattern = new RegExp(
    `\\s+|${qualifiedIdentifier}|(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?|[()+\\-*/%]`,
    'gy',
  );
  const identifierPattern = new RegExp(`^${qualifiedIdentifier}$`, 'i');
  const tokens: Array<{ value: string; identifier: boolean }> = [];
  let index = 0;

  while (index < expression.length) {
    tokenPattern.lastIndex = index;
    const match = tokenPattern.exec(expression);
    if (!match || match.index !== index) return null;
    tokens.push({ value: match[0], identifier: identifierPattern.test(match[0].trim()) });
    index = tokenPattern.lastIndex;
  }

  const significantTokens = tokens.filter((token) => !/^\s+$/.test(token.value));
  let tokenIndex = 0;
  let binaryOperatorCount = 0;
  const parsePrimary = (): boolean => {
    const token = significantTokens[tokenIndex];
    if (!token) return false;
    if (token.identifier || /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(token.value)) {
      tokenIndex++;
      return true;
    }
    if (token.value === '(') {
      tokenIndex++;
      if (!parseExpression() || significantTokens[tokenIndex]?.value !== ')') return false;
      tokenIndex++;
      return true;
    }
    return false;
  };
  const parseUnary = (): boolean => {
    if (/^[+-]$/.test(significantTokens[tokenIndex]?.value ?? '')) tokenIndex++;
    return parsePrimary();
  };
  const parseExpression = (): boolean => {
    if (!parseUnary()) return false;
    while (/^[+\-*/%]$/.test(significantTokens[tokenIndex]?.value ?? '')) {
      binaryOperatorCount++;
      tokenIndex++;
      if (!parseUnary()) return false;
    }
    return true;
  };

  if (!parseExpression() || tokenIndex !== significantTokens.length) return null;
  if (!tokens.some((token) => token.identifier)) return null;
  if (requireBinaryOperator && binaryOperatorCount === 0) return null;
  return tokens
    .map((token) => token.identifier ? `TRY_CAST(${token.value.trim()} AS DOUBLE)` : token.value)
    .join('');
}

function findAggregateCalls(sql: string, aggregate: string): Array<{
  startIndex: number;
  endIndex: number;
  functionName: string;
  expression: string;
}> {
  const calls: Array<{
    startIndex: number;
    endIndex: number;
    functionName: string;
    expression: string;
  }> = [];
  const pattern = new RegExp(`\\b${aggregate}\\s*\\(`, 'gi');
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(sql)) !== null) {
    const openParenIndex = sql.indexOf('(', match.index);
    const closeParenIndex = findMatchingParen(sql, openParenIndex + 1);
    if (closeParenIndex === -1) break;
    calls.push({
      startIndex: match.index,
      endIndex: closeParenIndex + 1,
      functionName: sql.slice(match.index, openParenIndex).trim(),
      expression: sql.slice(openParenIndex + 1, closeParenIndex),
    });
    pattern.lastIndex = closeParenIndex + 1;
  }

  return calls;
}

/**
 * 집계 함수에 TRY_CAST 래핑 추가
 * SUM(column) → SUM(TRY_CAST(column AS DOUBLE))
 * MIN(column) → MIN(TRY_CAST(column AS DOUBLE))
 */
function wrapAggregatesWithCast(sql: string, errorMessage: string): string {
  // 이미 CAST가 포함된 집계함수는 건드리지 않음
  const aggregateFunctions = ['SUM', 'AVG', 'MIN', 'MAX', 'STDDEV', 'STDDEV_POP', 'STDDEV_SAMP', 'VARIANCE', 'VAR_POP', 'VAR_SAMP', 'MEDIAN'];
  const identifier = `(?:"(?:[^"]|"")*"|[a-zA-Z가-힣_][a-zA-Z가-힣0-9_]*)`;
  const qualifiedColumn = `${identifier}(?:\\s*\\.\\s*${identifier})*`;
  // 한 집계의 타입 오류 때문에 같은 SQL의 정상적인 텍스트/날짜 집계까지
  // 숫자로 바꾸지 않도록 오류 메시지에 명시된 함수만 보정한다.
  const namedFailedAggregateFunctions = aggregateFunctions.filter((func) =>
    new RegExp(`${func}\\s*\\(\\s*(?:VARCHAR|STRING)\\s*\\)`, 'i').test(errorMessage)
  );
  const failedAggregateFunctions = namedFailedAggregateFunctions.length > 0
    ? namedFailedAggregateFunctions
    : aggregateFunctions;
  
  let result = sql;
  
  for (const func of failedAggregateFunctions) {
    result = transformSqlCode(result, (code) => {
      const calls = findAggregateCalls(code, func);
      let transformed = code;
      for (let i = calls.length - 1; i >= 0; i--) {
        const call = calls[i];
        const castExpression = castIdentifiersInSafeArithmeticExpression(
          call.expression,
          namedFailedAggregateFunctions.length === 0,
        );
        if (!castExpression) continue;
        const match = transformed.slice(call.startIndex, call.endIndex);
        const replacement = `${call.functionName}(${castExpression})`;
        console.log(`[Query Retry] 집계함수 CAST 래핑: ${match} → ${replacement}`);
        transformed = transformed.slice(0, call.startIndex) + replacement + transformed.slice(call.endIndex);
      }
      return transformed;
    });
  }
  
  // DATE_TRUNC 함수의 VARCHAR → TIMESTAMP 변환 처리
  // DATE_TRUNC('month', alias."column") → DATE_TRUNC('month', TRY_CAST(alias."column" AS TIMESTAMP))
  const dateTruncPattern = new RegExp(
    `DATE_TRUNC\\s*\\(\\s*('[^']+')\\s*,\\s*(?!(?:TRY_)?CAST\\b)(${qualifiedColumn})\\s*\\)`,
    'gi'
  );
  result = result.replace(dateTruncPattern, (match, interval, column) => {
    console.log(`[Query Retry] DATE_TRUNC CAST 래핑: ${match} → DATE_TRUNC(${interval}, TRY_CAST(${column} AS TIMESTAMP))`);
    return `DATE_TRUNC(${interval}, TRY_CAST(${column} AS TIMESTAMP))`;
  });
  
  // EXTRACT 함수의 VARCHAR → TIMESTAMP 변환 처리
  // EXTRACT(DOW FROM alias."column") → 한글 요일 CASE WHEN 변환
  const extractPattern = new RegExp(
    `EXTRACT\\s*\\(\\s*([A-Z_]+)\\s+FROM\\s+(?!(?:TRY_)?CAST\\b)(${qualifiedColumn})\\s*\\)`,
    'gi'
  );
  result = result.replace(extractPattern, (match, part, column) => {
    const upperPart = part.toUpperCase();
    
    // DOW (Day of Week) 추출 시 한글 요일로 변환
    // 정렬 순서: 월,화,수,목,금,토,일 (월요일=1, 일요일=7)
    if (upperPart === 'DOW' || upperPart === 'DAYOFWEEK') {
      console.log(`[Query Retry] EXTRACT DOW → 한글 요일 CASE WHEN 변환: ${match}`);
      // DuckDB DOW: 0=일요일, 1=월요일, ..., 6=토요일
      // 정렬용 숫자도 함께 반환하여 ORDER BY에서 활용
      return `CASE EXTRACT(DOW FROM TRY_CAST(${column} AS TIMESTAMP))
        WHEN 1 THEN '월요일'
        WHEN 2 THEN '화요일'
        WHEN 3 THEN '수요일'
        WHEN 4 THEN '목요일'
        WHEN 5 THEN '금요일'
        WHEN 6 THEN '토요일'
        WHEN 0 THEN '일요일'
        ELSE NULL END`;
    }
    
    console.log(`[Query Retry] EXTRACT CAST 래핑: ${match} → EXTRACT(${part} FROM TRY_CAST(${column} AS TIMESTAMP))`);
    return `EXTRACT(${part} FROM TRY_CAST(${column} AS TIMESTAMP))`;
  });
  
  // STRPTIME 함수를 TRY_CAST로 대체 (날짜 형식 오류 방지)
  // EXTRACT(DOW FROM STRPTIME(alias."column", 'format')) → EXTRACT(DOW FROM TRY_CAST(alias."column" AS TIMESTAMP))
  // STRPTIME(alias."column", 'format') → TRY_CAST(alias."column" AS TIMESTAMP)
  const strptimePattern = new RegExp(
    `STRPTIME\\s*\\(\\s*(${qualifiedColumn})\\s*,\\s*'[^']*'\\s*\\)`,
    'gi'
  );
  result = result.replace(strptimePattern, (match, column) => {
    console.log(`[Query Retry] STRPTIME → TRY_CAST 변환: ${match} → TRY_CAST(${column} AS TIMESTAMP)`);
    return `TRY_CAST(${column} AS TIMESTAMP)`;
  });
  
  // 모든 CAST를 TRY_CAST로 변환 (빈 문자열 등 변환 오류 방지)
  // CAST("column" AS DECIMAL) → TRY_CAST("column" AS DECIMAL)
  // 단, CASE WHEN 안에 있는 EXTRACT(DOW FROM ...)는 이미 처리되었으므로 제외
  result = result.replace(/\bCAST\s*\(/gi, 'TRY_CAST(');
  
  // 참고: 첫 번째 extractPattern에서 이미 DOW/DAYOFWEEK에 대해 
  // TRY_CAST를 포함한 CASE WHEN 한글 요일 변환을 완료했으므로
  // 추가적인 extractWithCastPattern 처리는 불필요 (중복 방지)
  
  return result;
}

interface CastMatch {
  fullMatch: string;
  columnExpression: string;
  targetType: string;
  startIndex: number;
  endIndex: number;
}

/**
 * 괄호 균형을 맞추며 CAST 표현식 끝을 찾기
 * 중첩된 괄호와 문자열 리터럴 처리
 * 예: CAST(SUBSTR(col,1,8) AS DATE), CAST(REPLACE(col, ')', '') AS DATE)
 */
function findMatchingParen(sql: string, startIndex: number): number {
  let depth = 1;
  let i = startIndex;
  let inSingleQuote = false;
  let inDoubleQuote = false;
  
  while (i < sql.length && depth > 0) {
    const char = sql[i];
    
    // 작은따옴표 처리 (SQL 문자열 리터럴)
    if (char === "'" && !inDoubleQuote) {
      // 다음 문자가 또 작은따옴표면 이스케이프된 것
      if (i + 1 < sql.length && sql[i + 1] === "'") {
        i++; // 이스케이프된 따옴표 건너뛰기
      } else {
        inSingleQuote = !inSingleQuote;
      }
    }
    // 큰따옴표 처리 (식별자)
    else if (char === '"' && !inSingleQuote) {
      // 백슬래시로 이스케이프된 경우 (일부 SQL 방언)
      if (i > 0 && sql[i - 1] === '\\') {
        // 이미 이스케이프됨, 무시
      } else if (i + 1 < sql.length && sql[i + 1] === '"') {
        i++; // 이스케이프된 따옴표 건너뛰기
      } else {
        inDoubleQuote = !inDoubleQuote;
      }
    }
    // 괄호는 문자열 밖에서만 카운트
    else if (!inSingleQuote && !inDoubleQuote) {
      if (char === '(') {
        depth++;
      } else if (char === ')') {
        depth--;
      }
    }
    
    i++;
  }
  
  return depth === 0 ? i - 1 : -1;
}

/**
 * SQL에서 모든 CAST 패턴 찾기
 * 중첩 괄호, 따옴표로 감싼 컬럼명, 테이블명.컬럼명, 표현식 등 모두 지원
 * 문자열 리터럴 안의 CAST는 무시
 */
function findAllCastPatterns(sql: string): CastMatch[] {
  const matches: CastMatch[] = [];
  const upperSql = sql.toUpperCase();
  let searchStart = 0;
  
  while (searchStart < sql.length) {
    // CAST( 찾기
    const castIndex = upperSql.indexOf('CAST', searchStart);
    if (castIndex === -1) break;
    
    // 단어 경계 확인: FORECAST 같은 단어 안의 CAST가 아닌지 체크
    const beforeChar = castIndex > 0 ? sql[castIndex - 1] : ' ';
    const afterChar = castIndex + 4 < sql.length ? sql[castIndex + 4] : ' ';
    const isWordBoundary = !/[a-zA-Z0-9_]/.test(beforeChar) && !/[a-zA-Z0-9_]/.test(afterChar);
    
    if (!isWordBoundary) {
      searchStart = castIndex + 1; // 다음 문자부터 재검색
      continue;
    }
    
    // CAST가 문자열 리터럴 안에 있는지 확인
    let inSingleQuote = false;
    let inDoubleQuote = false;
    for (let j = 0; j < castIndex; j++) {
      const char = sql[j];
      if (char === "'" && !inDoubleQuote) {
        if (j + 1 < sql.length && sql[j + 1] === "'") {
          j++; // 이스케이프된 따옴표
        } else {
          inSingleQuote = !inSingleQuote;
        }
      } else if (char === '"' && !inSingleQuote) {
        if (j > 0 && sql[j - 1] === '\\') {
          // 이스케이프됨
        } else if (j + 1 < sql.length && sql[j + 1] === '"') {
          j++; // 이스케이프된 따옴표
        } else {
          inDoubleQuote = !inDoubleQuote;
        }
      }
    }
    
    // 문자열 안에 있으면 건너뛰기
    if (inSingleQuote || inDoubleQuote) {
      searchStart = castIndex + 4;
      continue;
    }
    
    // CAST 다음 공백 건너뛰기
    let i = castIndex + 4;
    while (i < sql.length && /\s/.test(sql[i])) {
      i++;
    }
    
    // 여는 괄호 확인
    if (i >= sql.length || sql[i] !== '(') {
      searchStart = i;
      continue;
    }
    
    // 괄호 균형 맞추며 닫는 괄호 찾기
    const openParenIndex = i;
    const closeParenIndex = findMatchingParen(sql, openParenIndex + 1);
    
    if (closeParenIndex === -1) {
      searchStart = i + 1;
      continue;
    }
    
    // CAST(...) 내부 추출
    const castContent = sql.substring(openParenIndex + 1, closeParenIndex);
    
    // AS DATE 또는 AS TIMESTAMP 찾기
    const asMatch = /\s+AS\s+(DATE|TIMESTAMP)\s*$/i.exec(castContent);
    if (!asMatch) {
      searchStart = closeParenIndex + 1;
      continue;
    }
    
    // 컬럼 표현식 추출 (AS DATE/TIMESTAMP 앞부분)
    const columnExpression = castContent.substring(0, asMatch.index).trim();
    const targetType = asMatch[1].toUpperCase();
    
    matches.push({
      fullMatch: sql.substring(castIndex, closeParenIndex + 1),
      columnExpression,
      targetType,
      startIndex: castIndex,
      endIndex: closeParenIndex + 1,
    });
    
    searchStart = closeParenIndex + 1;
  }
  
  return matches;
}

/**
 * 모든 CAST를 STRPTIME으로 대체
 * 파서 기반으로 중첩 괄호 처리
 */
function replaceAllCastsWithStrptime(sql: string, format: 'YYYYMMDD' | 'YYYY-MM-DD' = 'YYYYMMDD'): string {
  const strptimeFormat = format === 'YYYYMMDD' ? '%Y%m%d' : '%Y-%m-%d';
  const matches = findAllCastPatterns(sql);
  
  if (matches.length === 0) return sql;
  
  // 역순으로 대체 (인덱스 변경 방지)
  let result = sql;
  for (let i = matches.length - 1; i >= 0; i--) {
    const match = matches[i];
    const replacement = `STRPTIME(${match.columnExpression}, '${strptimeFormat}')`;
    result = result.substring(0, match.startIndex) + replacement + result.substring(match.endIndex);
  }
  
  return result;
}

/**
 * 모든 CAST를 TRY_CAST로 대체
 * 파서 기반으로 중첩 괄호 처리
 */
function replaceAllCastsWithTryCast(sql: string): string {
  const matches = findAllCastPatterns(sql);
  
  if (matches.length === 0) return sql;
  
  // 역순으로 대체 (인덱스 변경 방지)
  let result = sql;
  for (let i = matches.length - 1; i >= 0; i--) {
    const match = matches[i];
    const replacement = `TRY_CAST(${match.columnExpression} AS ${match.targetType})`;
    result = result.substring(0, match.startIndex) + replacement + result.substring(match.endIndex);
  }
  
  return result;
}

async function retryScalarStringSum(
  sql: string,
  query: (statement: string) => Promise<any[]>,
): Promise<QueryRetryResult | undefined> {
  const identifier = '(?:"(?:[^"]|"")*"|[a-zA-Z_][a-zA-Z0-9_]*)';
  const qualified = `${identifier}(?:\\s*\\.\\s*${identifier}){0,2}`;
  const scalar = new RegExp(
    `^\\s*SELECT\\s+SUM\\s*\\(\\s*(${qualified})\\s*\\)(?:\\s+AS\\s+(${identifier}))?\\s+FROM\\s+(${qualified}(?:\\s+AS\\s+${identifier})?)(\\s+LIMIT\\s+\\d+)?\\s*;?\\s*$`,
    "i",
  ).exec(sql);
  if (!scalar) return undefined;
  const [, column, alias = '"sum"', from, limit = ""] = scalar;
  const value = `TRIM(CAST(${column} AS VARCHAR))`;
  const valid = `regexp_full_match(${value}, '[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)')`;
  const integral = `ltrim(ltrim(split_part(${value}, '.', 1), '+-'), '0')`;
  const fractional = `rtrim(split_part(${value}, '.', 2), '0')`;
  const [profile] = await query(
    `SELECT COALESCE(MAX(length(${integral})) FILTER (WHERE ${valid}), 0) AS digits,
      COALESCE(MAX(length(${fractional})) FILTER (WHERE ${valid}), 0) AS scale,
      COUNT(*) FILTER (WHERE NOT ${valid} AND isfinite(TRY_CAST(${value} AS DOUBLE))) AS unsupported
      FROM ${from}`,
  );
  if (Number(profile.unsupported) > 0) {
    throw new Error("정확한 합계를 계산하려면 지수 표기의 숫자를 일반 십진 표기로 저장해 주세요.");
  }

  const scale = Number(profile.scale);
  if (scale > 0 && Number(profile.digits) + scale > 38) {
    throw new Error("숫자의 정밀도가 DuckDB 고정소수점 표현 범위를 초과합니다.");
  }
  const type = scale === 0 ? "BIGNUM" : `DECIMAL(38,${scale})`;
  // Remove a zero-only fractional suffix before BIGNUM conversion.
  const input = scale === 0 ? `CASE WHEN regexp_full_match(${value}, '[+-]?[.]0+') THEN '0' ELSE regexp_replace(${value}, '[.]0*$', '') END` : value;
  const fixedSql = `SELECT CAST(SUM(CASE WHEN ${valid} THEN CAST(${input} AS ${type}) END) AS VARCHAR) AS ${alias} FROM ${from}${limit}`;
  const rows = await query(fixedSql);
  const data = rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, result]) => {
    const numeric = Number(result);
    return [key, scale === 0 && result !== null && Number.isSafeInteger(numeric) ? numeric : result];
  })));
  return { success: true, data: filterNullRows(data), retriedSql: fixedSql };
}

/**
 * DuckDB 쿼리 실행 및 자동 재시도
 */
export async function executeQueryWithRetry(
  sql: string,
  queryDuckDB: (sql: string) => Promise<any[]>,
  columnTypes?: Record<string, ColumnTypeMetadata> | null,
): Promise<QueryRetryResult> {
  const executableSql = normalizeNumericMinMax(sql, columnTypes);
  const preprocessed = executableSql !== sql;
  sql = executableSql;

  // 1차 시도: 원본 SQL
  let firstError: any = null;
  try {
    const result = await queryDuckDB(sql);
    return {
      success: true,
      data: filterNullRows(result),
      retriedSql: preprocessed ? sql : undefined,
    };
  } catch (error: any) {
    console.log(`[Query Retry] 1차 시도 실패:`, error.message);
    firstError = error;
    
    // 타입 불일치 에러인 경우 (SUM(VARCHAR) 등)
    if (isTypeMismatchError(error)) {
      console.log(`[Query Retry] 타입 불일치 에러 감지, CAST 래핑 재시도...`);
      try {
        const exactSum = await retryScalarStringSum(sql, queryDuckDB);
        if (exactSum) return exactSum;
        const fixedSql = wrapAggregatesWithCast(sql, error.message);
        console.log(`[Query Retry] CAST 래핑 SQL: ${fixedSql.substring(0, 150)}...`);
        const result = await queryDuckDB(fixedSql);
        console.log(`[Query Retry] ✅ CAST 래핑 재시도 성공!`);
        return {
          success: true,
          data: filterNullRows(result),
          retriedSql: fixedSql,
        };
      } catch (retryError: any) {
        console.log(`[Query Retry] CAST 래핑 재시도 실패:`, retryError.message);
        return {
          success: false,
          error: retryError.message,
        };
      }
    }
    
    // 변환 에러인 경우 (빈 문자열 → DECIMAL 변환 실패 등)
    if (isConversionError(error)) {
      console.log(`[Query Retry] 변환 에러 감지, CAST→TRY_CAST 변환 재시도...`);
      try {
        const fixedSql = replaceCastWithTryCast(sql);
        console.log(`[Query Retry] TRY_CAST SQL: ${fixedSql.substring(0, 150)}...`);
        const result = await queryDuckDB(fixedSql);
        console.log(`[Query Retry] ✅ TRY_CAST 재시도 성공!`);
        return {
          success: true,
          data: filterNullRows(result),
          retriedSql: fixedSql,
        };
      } catch (retryError: any) {
        console.log(`[Query Retry] TRY_CAST 재시도 실패:`, retryError.message);
        return {
          success: false,
          error: retryError.message,
        };
      }
    }
    
    // 컬럼 미발견 에러인 경우 (Candidate bindings 활용)
    if (isColumnNotFoundError(error)) {
      console.log(`[Query Retry] 컬럼 미발견 에러 감지, Candidate bindings 활용 재시도...`);
      
      const { wrongColumn, candidates } = extractColumnInfo(error.message);
      
      if (wrongColumn && candidates.length > 0) {
        const bestCandidate = findBestCandidate(wrongColumn, candidates);
        
        if (bestCandidate) {
          try {
            const fixedSql = replaceColumnInSql(sql, wrongColumn, bestCandidate);
            console.log(`[Query Retry] 컬럼 대체 SQL: ${fixedSql.substring(0, 200)}...`);
            const result = await queryDuckDB(fixedSql);
            console.log(`[Query Retry] ✅ 컬럼 대체 재시도 성공!`);
            return {
              success: true,
              data: filterNullRows(result),
              retriedSql: fixedSql,
            };
          } catch (retryError: any) {
            // 다른 컬럼도 잘못된 경우 반복 시도
            if (isColumnNotFoundError(retryError)) {
              console.log(`[Query Retry] 추가 컬럼 오류 감지, 2차 재시도...`);
              const { wrongColumn: wrong2, candidates: cand2 } = extractColumnInfo(retryError.message);
              
              if (wrong2 && cand2.length > 0) {
                const best2 = findBestCandidate(wrong2, cand2);
                if (best2) {
                  const fixedSql2 = replaceColumnInSql(
                    replaceColumnInSql(sql, wrongColumn, bestCandidate),
                    wrong2, 
                    best2
                  );
                  try {
                    console.log(`[Query Retry] 2차 컬럼 대체 SQL: ${fixedSql2.substring(0, 200)}...`);
                    const result = await queryDuckDB(fixedSql2);
                    console.log(`[Query Retry] ✅ 2차 컬럼 대체 성공!`);
                    return {
                      success: true,
                      data: filterNullRows(result),
                      retriedSql: fixedSql2,
                    };
                  } catch (err3: any) {
                    console.log(`[Query Retry] 2차 컬럼 대체 실패:`, err3.message);
                  }
                }
              }
            }
            console.log(`[Query Retry] 컬럼 대체 재시도 실패:`, retryError.message);
            return {
              success: false,
              error: retryError.message,
            };
          }
        }
      }
      
      console.log(`[Query Retry] 컬럼 정보 추출 실패, 재시도 불가`);
      return {
        success: false,
        error: error.message,
      };
    }
    
    // 날짜 변환 에러가 아니면 바로 실패 반환
    if (!isDateConversionError(error)) {
      return {
        success: false,
        error: error.message,
      };
    }
    
    console.log(`[Query Retry] 날짜 변환 에러 감지, 재시도 시작...`);
  }
  
  // CAST 패턴 찾기
  const castPatterns = findAllCastPatterns(sql);
  if (castPatterns.length === 0) {
    console.log(`[Query Retry] CAST 패턴을 찾을 수 없음, 재시도 불가`);
    return {
      success: false,
      error: 'No CAST pattern found for retry',
    };
  }
  
  console.log(`[Query Retry] ${castPatterns.length}개의 CAST 패턴 발견`);
  castPatterns.forEach((match, idx) => {
    console.log(`  [${idx + 1}] ${match.fullMatch}`);
  });
  
  // 2차 시도: 모든 CAST → STRPTIME (YYYYMMDD)
  try {
    const retriedSql = replaceAllCastsWithStrptime(sql, 'YYYYMMDD');
    console.log(`[Query Retry] 2차 시도 (STRPTIME YYYYMMDD): ${retriedSql.substring(0, 100)}...`);
    
    const result = await queryDuckDB(retriedSql);
    console.log(`[Query Retry] 2차 시도 성공!`);
    
    return {
      success: true,
      data: filterNullRows(result),
      retriedSql,
    };
  } catch (error: any) {
    console.log(`[Query Retry] 2차 시도 실패:`, error.message);
  }
  
  // 3차 시도: 모든 CAST → STRPTIME (YYYY-MM-DD)
  try {
    const retriedSql = replaceAllCastsWithStrptime(sql, 'YYYY-MM-DD');
    console.log(`[Query Retry] 3차 시도 (STRPTIME YYYY-MM-DD): ${retriedSql.substring(0, 100)}...`);
    
    const result = await queryDuckDB(retriedSql);
    console.log(`[Query Retry] 3차 시도 성공!`);
    
    return {
      success: true,
      data: filterNullRows(result),
      retriedSql,
    };
  } catch (error: any) {
    console.log(`[Query Retry] 3차 시도 실패:`, error.message);
  }
  
  // 4차 시도: 모든 CAST → TRY_CAST
  try {
    const retriedSql = replaceAllCastsWithTryCast(sql);
    console.log(`[Query Retry] 4차 시도 (TRY_CAST): ${retriedSql.substring(0, 100)}...`);
    
    const result = await queryDuckDB(retriedSql);
    console.log(`[Query Retry] 4차 시도 성공!`);
    
    return {
      success: true,
      data: filterNullRows(result),
      retriedSql,
    };
  } catch (error: any) {
    console.log(`[Query Retry] 4차 시도 실패:`, error.message);
    
    return {
      success: false,
      error: `All retry attempts failed: ${error.message}`,
    };
  }
}
