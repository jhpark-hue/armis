/**
 * PII (Personally Identifiable Information) 탐지 및 가명화 유틸리티
 * 
 * 지원하는 PII 유형:
 * - 한국 이름 (2-4자 한글)
 * - 한국 전화번호 (010-xxxx-xxxx, 02-xxx-xxxx 등)
 * - 한국 주민등록번호 (xxxxxx-xxxxxxx)
 * - 이메일 주소
 * - 나이 (숫자 + "세" 또는 "살")
 */

export interface PIIDetectionResult {
  hasPII: boolean;
  detectedTypes: string[];
  columnIndices: number[];
}

export interface PIIMaskingOptions {
  maskNames?: boolean;
  maskPhoneNumbers?: boolean;
  maskSSN?: boolean;
  maskEmails?: boolean;
  maskAge?: boolean;
  maskBirthDate?: boolean;
}

// PII 탐지 정규식 패턴
const PII_PATTERNS = {
  // 한국 이름: 2-4자 한글 (성 + 이름)
  koreanName: /^[가-힣]{2,4}$/,
  
  // 한국 전화번호: 010-xxxx-xxxx, 02-xxx-xxxx, 031-xxx-xxxx 등
  phoneNumber: /^0\d{1,2}-?\d{3,4}-?\d{4}$/,
  
  // 한국 주민등록번호: xxxxxx-xxxxxxx
  ssn: /^\d{6}-?\d{7}$/,
  
  // 이메일 주소
  email: /^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/,
  
  // 나이: 숫자 + "세" 또는 "살"
  age: /^\d{1,3}(세|살)$/,
  
  // 생년월일: YYYY-MM-DD, YYYYMMDD, YYYY/MM/DD, YYYY.MM.DD 등
  birthDate: /^(19|20)\d{2}[-./]?(0[1-9]|1[0-2])[-./]?(0[1-9]|[12]\d|3[01])$/,
};

/**
 * 문자열이 특정 PII 유형인지 확인
 */
function detectPIIType(value: string, columnName?: string): string | null {
  if (!value || typeof value !== 'string') return null;
  
  const trimmed = value.trim();
  
  if (PII_PATTERNS.ssn.test(trimmed)) return 'ssn';
  if (PII_PATTERNS.phoneNumber.test(trimmed)) return 'phone';
  if (PII_PATTERNS.email.test(trimmed)) return 'email';
  if (PII_PATTERNS.age.test(trimmed)) return 'age';
  if (PII_PATTERNS.birthDate.test(trimmed)) return 'birthDate';
  if (PII_PATTERNS.koreanName.test(trimmed)) return 'name';
  
  // 컬럼명 기반 추론: 데이터 패턴 감지에 실패한 경우
  if (columnName) {
    const columnPIIType = inferPIIFromColumnName(columnName);
    if (columnPIIType) {
      return columnPIIType;
    }
  }
  
  return null;
}

/**
 * 컬럼명이 PII가 아닌 엔티티 컬럼인지 확인
 */
function isNonPIIEntityColumn(columnName: string): boolean {
  const lower = columnName.toLowerCase();
  const nonPIIKeywords = [
    '역명', '역', 'station',
    '제품명', '상품명', 'product',
    '카테고리', 'category',
    '지점명', '매장명', 'store',
    '부서명', 'department',
    '팀명', 'team',
    '회사명', 'company',
  ];
  
  return nonPIIKeywords.some(keyword => lower.includes(keyword));
}

/**
 * 컬럼 데이터 배열에서 PII 탐지
 * 컬럼명 기반 탐지를 우선하고, 데이터 패턴 기반 탐지를 보조로 사용
 */
export function detectPII(columns: string[], data: any[][]): PIIDetectionResult {
  const detectedTypes = new Set<string>();
  const columnIndices: number[] = [];
  const columnPIITypes = new Map<number, string>(); // 컬럼 인덱스 -> PII 유형
  
  // 각 컬럼별로 샘플 데이터 검사 (최대 100개 행)
  const sampleSize = Math.min(100, data.length);
  
  columns.forEach((column, colIdx) => {
    // 엔티티 컬럼은 PII 검사에서 제외
    if (isNonPIIEntityColumn(column)) {
      return;
    }
    
    // 🔑 1. 컬럼명 기반 PII 탐지 (우선순위 높음)
    // 컬럼명이 "생년월일", "성명" 등이면 데이터 패턴과 관계없이 PII로 간주
    const columnBasedPIIType = inferPIIFromColumnName(column);
    if (columnBasedPIIType) {
      detectedTypes.add(columnBasedPIIType);
      columnIndices.push(colIdx);
      columnPIITypes.set(colIdx, columnBasedPIIType);
      console.log(`[PII Detection] Column "${column}" detected as ${columnBasedPIIType} (by column name)`);
      return; // 이미 컬럼명으로 탐지됨, 데이터 패턴 검사 불필요
    }
    
    // 2. 데이터 패턴 기반 PII 탐지
    let piiCount = 0;
    let totalNonEmpty = 0;
    const typeVotes = new Map<string, number>();
    
    for (let rowIdx = 0; rowIdx < sampleSize; rowIdx++) {
      const value = data[rowIdx]?.[colIdx];
      if (!value) continue;
      
      totalNonEmpty++;
      let piiType = detectPIIType(String(value));
      
      // 이름의 경우 컬럼명으로 추가 검증 (데이터만으로는 이름인지 확인 불가)
      if (piiType === 'name') {
        // 한글 2-4자 패턴은 이름 외에도 많으므로, 컬럼명 확인 필요
        piiType = null; // 컬럼명 기반 탐지에서 이미 처리되었어야 함
      }
      
      if (piiType) {
        piiCount++;
        typeVotes.set(piiType, (typeVotes.get(piiType) || 0) + 1);
      }
    }
    
    // 컬럼의 50% 이상이 동일한 PII 유형이면 해당 컬럼을 PII로 분류
    if (totalNonEmpty > 0 && piiCount / totalNonEmpty >= 0.5) {
      const dominantType = Array.from(typeVotes.entries())
        .sort((a, b) => b[1] - a[1])[0];
      
      if (dominantType) {
        detectedTypes.add(dominantType[0]);
        columnIndices.push(colIdx);
        columnPIITypes.set(colIdx, dominantType[0]);
      }
    }
  });
  
  return {
    hasPII: detectedTypes.size > 0,
    detectedTypes: Array.from(detectedTypes),
    columnIndices,
  };
}

/**
 * 값을 가명화 처리
 */
function maskValue(value: string, piiType: string): string {
  if (!value || typeof value !== 'string') return value;
  
  const trimmed = value.trim();
  
  switch (piiType) {
    case 'name':
      // 이름: 첫 글자만 남기고 나머지는 * (예: 홍길동 → 홍**)
      if (trimmed.length <= 1) return trimmed;
      return trimmed[0] + '*'.repeat(trimmed.length - 1);
    
    case 'phone':
      // 전화번호: 중간 4자리 마스킹 (예: 010-1234-5678 → 010-****-5678)
      const phoneMatch = trimmed.match(/^(0\d{1,2})-?(\d{3,4})-?(\d{4})$/);
      if (phoneMatch) {
        return `${phoneMatch[1]}-${'*'.repeat(phoneMatch[2].length)}-${phoneMatch[3]}`;
      }
      return trimmed.substring(0, 4) + '****' + trimmed.substring(trimmed.length - 4);
    
    case 'ssn':
      // 주민등록번호: 뒷자리 전체 마스킹 (예: 123456-1234567 → 123456-*******)
      const ssnMatch = trimmed.match(/^(\d{6})-?(\d{7})$/);
      if (ssnMatch) {
        return `${ssnMatch[1]}-*******`;
      }
      return trimmed.substring(0, 7) + '*******';
    
    case 'email':
      // 이메일: @ 앞 일부만 노출 (예: user@example.com → us**@example.com)
      const emailMatch = trimmed.match(/^([a-zA-Z0-9._-]+)@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})$/);
      if (emailMatch) {
        const localPart = emailMatch[1];
        const domain = emailMatch[2];
        const visibleChars = Math.min(2, Math.floor(localPart.length / 2));
        return localPart.substring(0, visibleChars) + '**@' + domain;
      }
      return trimmed;
    
    case 'age':
      // 나이: 10단위로 반올림 (예: 27세 → 30세, 34살 → 30살)
      const ageMatch = trimmed.match(/^(\d{1,3})(세|살)$/);
      if (ageMatch) {
        const age = parseInt(ageMatch[1], 10);
        const unit = ageMatch[2];
        const roundedAge = Math.round(age / 10) * 10;
        return `${roundedAge}${unit}`;
      }
      return trimmed;
    
    case 'birthDate':
      // 생년월일: 연도만 남기고 월/일은 마스킹 (예: 1990-05-15 → 1990-**-**)
      // YYYYMMDD 형식
      const yyyymmddMatch = trimmed.match(/^(19|20)(\d{2})(\d{2})(\d{2})$/);
      if (yyyymmddMatch) {
        return `${yyyymmddMatch[1]}${yyyymmddMatch[2]}****`;
      }
      // YYYY-MM-DD, YYYY/MM/DD, YYYY.MM.DD 형식
      const dateMatch = trimmed.match(/^((19|20)\d{2})([-./])(0[1-9]|1[0-2])([-./])(0[1-9]|[12]\d|3[01])$/);
      if (dateMatch) {
        const separator = dateMatch[3];
        return `${dateMatch[1]}${separator}**${separator}**`;
      }
      // 기타 형식: 앞 4자리만 남김
      return trimmed.substring(0, 4) + '****';
    
    default:
      return trimmed;
  }
}

/**
 * 데이터셋 전체를 가명화 처리
 */
export function maskDataset(
  columns: string[],
  data: any[][],
  options: PIIMaskingOptions = {}
): { columns: string[]; data: any[][] } {
  const {
    maskNames = true,
    maskPhoneNumbers = true,
    maskSSN = true,
    maskEmails = true,
    maskAge = true,
    maskBirthDate = true,
  } = options;
  
  // PII 탐지
  const detection = detectPII(columns, data);
  
  if (!detection.hasPII) {
    return { columns, data };
  }
  
  // 컬럼별 PII 유형 매핑 (컬럼명 기반)
  const columnPIITypeMap = new Map<number, string>();
  columns.forEach((column, colIdx) => {
    if (detection.columnIndices.includes(colIdx)) {
      // 먼저 컬럼명 기반으로 PII 유형 결정
      const columnBasedType = inferPIIFromColumnName(column);
      if (columnBasedType) {
        columnPIITypeMap.set(colIdx, columnBasedType);
      }
    }
  });
  
  // 각 행의 PII 컬럼 마스킹
  const maskedData = data.map(row => {
    return row.map((value, colIdx) => {
      if (!detection.columnIndices.includes(colIdx)) {
        return value;
      }
      
      // 1. 컬럼명 기반 PII 유형 우선 사용
      let piiType: string | null | undefined = columnPIITypeMap.get(colIdx);
      
      // 2. 컬럼명으로 결정되지 않았으면 데이터 패턴으로 결정
      if (!piiType) {
        piiType = detectPIIType(String(value), columns[colIdx]);
      }
      
      if (!piiType) return value;
      
      // 옵션에 따라 마스킹 적용
      const shouldMask = 
        (piiType === 'name' && maskNames) ||
        (piiType === 'phone' && maskPhoneNumbers) ||
        (piiType === 'ssn' && maskSSN) ||
        (piiType === 'email' && maskEmails) ||
        (piiType === 'age' && maskAge) ||
        (piiType === 'birthDate' && maskBirthDate);
      
      return shouldMask ? maskValue(String(value), piiType) : value;
    });
  });
  
  return { columns, data: maskedData };
}

/**
 * 컬럼명에서 PII 유형 추론
 */
export function inferPIIFromColumnName(columnName: string): string | null {
  const lower = columnName.toLowerCase();
  
  if (lower.includes('이름') || lower.includes('성명') || lower === 'name') return 'name';
  if (lower.includes('전화') || lower.includes('휴대폰') || lower === 'phone' || lower === 'mobile') return 'phone';
  if (lower.includes('주민') || lower === 'ssn' || lower === 'jumin') return 'ssn';
  if (lower.includes('이메일') || lower === 'email') return 'email';
  if (lower.includes('나이') || lower === 'age') return 'age';
  if (lower.includes('생년월일') || lower.includes('생일') || lower.includes('출생일') || lower === 'birthday' || lower === 'birthdate' || lower === 'dob') return 'birthDate';
  
  return null;
}
