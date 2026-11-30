/**
 * R 모듈 레지스트리 서비스
 * 
 * 사용자 정의 R 코드 등록, 검증, 스키마 매핑, 자동 리팩토링 기능 제공
 */

import type { InsertRModule, RModule, InsertRModuleExecution, RModuleExecution, AnalysisDataset } from '@shared/schema';

// ============================================
// 타입 정의
// ============================================

export interface ColumnMapping {
  originalName: string;    // 사용자 코드에서 사용하는 컬럼명
  systemName: string;      // 시스템 표준 컬럼명
  dataType: string;        // 예상 데이터 타입
  isRequired: boolean;
  aliases?: string[];      // 대체 가능한 컬럼명들
}

export interface ValidationResult {
  isValid: boolean;
  errors: ValidationError[];
  warnings: ValidationWarning[];
  securityIssues: SecurityIssue[];
}

export interface ValidationError {
  type: 'syntax' | 'dependency' | 'parameter' | 'security';
  message: string;
  line?: number;
  suggestion?: string;
}

export interface ValidationWarning {
  type: 'performance' | 'style' | 'compatibility';
  message: string;
  line?: number;
}

export interface SecurityIssue {
  severity: 'critical' | 'high' | 'medium' | 'low';
  type: 'system_call' | 'file_access' | 'network' | 'eval';
  message: string;
  line?: number;
  code: string;
}

export interface RefactoringResult {
  success: boolean;
  refactoredCode: string;
  changes: RefactoringChange[];
  columnMappingsApplied: Record<string, string>;
}

export interface RefactoringChange {
  type: 'rename' | 'wrap' | 'add_validation' | 'add_logging';
  original: string;
  replacement: string;
  reason: string;
  line?: number;
}

export interface SchemaMappingResult {
  success: boolean;
  mappings: ColumnMapping[];
  unmappedColumns: string[];
  suggestedMappings: Array<{
    original: string;
    suggestions: Array<{ name: string; confidence: number }>;
  }>;
}

// ============================================
// 보안 스캔
// ============================================

const DANGEROUS_PATTERNS = [
  { pattern: /\bsystem\s*\(/gi, type: 'system_call' as const, severity: 'critical' as const, message: 'system() 호출 감지 - 시스템 명령 실행 위험' },
  { pattern: /\bshell\s*\(/gi, type: 'system_call' as const, severity: 'critical' as const, message: 'shell() 호출 감지 - 쉘 명령 실행 위험' },
  { pattern: /\bsystem2\s*\(/gi, type: 'system_call' as const, severity: 'critical' as const, message: 'system2() 호출 감지 - 시스템 명령 실행 위험' },
  { pattern: /\beval\s*\(/gi, type: 'eval' as const, severity: 'high' as const, message: 'eval() 호출 감지 - 동적 코드 실행 위험' },
  { pattern: /\bparse\s*\(/gi, type: 'eval' as const, severity: 'medium' as const, message: 'parse() 호출 감지 - 동적 코드 파싱' },
  { pattern: /\bsource\s*\(/gi, type: 'file_access' as const, severity: 'high' as const, message: 'source() 호출 감지 - 외부 파일 로드' },
  { pattern: /\bdownload\.file\s*\(/gi, type: 'network' as const, severity: 'high' as const, message: 'download.file() 호출 감지 - 네트워크 다운로드' },
  { pattern: /\burl\s*\(/gi, type: 'network' as const, severity: 'medium' as const, message: 'url() 호출 감지 - URL 연결' },
  { pattern: /\bfile\s*\(/gi, type: 'file_access' as const, severity: 'medium' as const, message: 'file() 호출 감지 - 파일 시스템 접근' },
  { pattern: /\bwriteLines\s*\(/gi, type: 'file_access' as const, severity: 'medium' as const, message: 'writeLines() 호출 감지 - 파일 쓰기' },
  { pattern: /\bwrite\.csv\s*\(/gi, type: 'file_access' as const, severity: 'low' as const, message: 'write.csv() 호출 감지 - CSV 파일 쓰기' },
  { pattern: /\bsaveRDS\s*\(/gi, type: 'file_access' as const, severity: 'low' as const, message: 'saveRDS() 호출 감지 - RDS 파일 저장' },
];

export function scanSecurityIssues(code: string): SecurityIssue[] {
  const issues: SecurityIssue[] = [];
  const lines = code.split('\n');
  
  for (const pattern of DANGEROUS_PATTERNS) {
    let match;
    while ((match = pattern.pattern.exec(code)) !== null) {
      const lineNumber = code.substring(0, match.index).split('\n').length;
      const lineContent = lines[lineNumber - 1]?.trim() || '';
      
      // 주석 내에 있는지 확인
      if (lineContent.startsWith('#')) continue;
      
      issues.push({
        severity: pattern.severity,
        type: pattern.type,
        message: pattern.message,
        line: lineNumber,
        code: lineContent,
      });
    }
    pattern.pattern.lastIndex = 0; // Reset regex
  }
  
  return issues.sort((a, b) => {
    const severityOrder = { critical: 0, high: 1, medium: 2, low: 3 };
    return severityOrder[a.severity] - severityOrder[b.severity];
  });
}

// ============================================
// R 코드 검증
// ============================================

export function validateRCode(code: string, options?: {
  requiredPackages?: string[];
  entryFunction?: string;
}): ValidationResult {
  const errors: ValidationError[] = [];
  const warnings: ValidationWarning[] = [];
  
  // 1. 기본 구문 검사
  if (!code || code.trim().length === 0) {
    errors.push({
      type: 'syntax',
      message: 'R 코드가 비어 있습니다.',
    });
  }
  
  // 2. 함수 정의 확인
  if (options?.entryFunction) {
    const funcPattern = new RegExp(`\\b${options.entryFunction}\\s*(<-|=)\\s*function\\s*\\(`, 'g');
    if (!funcPattern.test(code)) {
      errors.push({
        type: 'syntax',
        message: `진입 함수 '${options.entryFunction}'를 찾을 수 없습니다.`,
        suggestion: `${options.entryFunction} <- function(data, ...) { ... } 형식으로 함수를 정의하세요.`,
      });
    }
  }
  
  // 3. 패키지 의존성 확인
  const libraryPattern = /\blibrary\s*\(\s*["']?(\w+)["']?\s*\)/gi;
  const requirePattern = /\brequire\s*\(\s*["']?(\w+)["']?\s*\)/gi;
  const usedPackages = new Set<string>();
  
  let match;
  while ((match = libraryPattern.exec(code)) !== null) {
    usedPackages.add(match[1]);
  }
  while ((match = requirePattern.exec(code)) !== null) {
    usedPackages.add(match[1]);
  }
  
  // 4. 괄호 균형 검사
  let parenCount = 0;
  let braceCount = 0;
  let bracketCount = 0;
  
  for (const char of code) {
    if (char === '(') parenCount++;
    if (char === ')') parenCount--;
    if (char === '{') braceCount++;
    if (char === '}') braceCount--;
    if (char === '[') bracketCount++;
    if (char === ']') bracketCount--;
  }
  
  if (parenCount !== 0) {
    errors.push({ type: 'syntax', message: '괄호 ()가 균형을 이루지 않습니다.' });
  }
  if (braceCount !== 0) {
    errors.push({ type: 'syntax', message: '중괄호 {}가 균형을 이루지 않습니다.' });
  }
  if (bracketCount !== 0) {
    errors.push({ type: 'syntax', message: '대괄호 []가 균형을 이루지 않습니다.' });
  }
  
  // 5. 스타일 경고
  if (code.includes('<-') === false && code.includes('=')) {
    warnings.push({
      type: 'style',
      message: 'R에서는 할당 연산자로 <- 사용을 권장합니다.',
    });
  }
  
  // 6. 보안 스캔
  const securityIssues = scanSecurityIssues(code);
  
  return {
    isValid: errors.length === 0 && !securityIssues.some(i => i.severity === 'critical'),
    errors,
    warnings,
    securityIssues,
  };
}

// ============================================
// 스키마 매핑
// ============================================

// 한국어-영어 컬럼명 별칭 맵
const COLUMN_ALIASES: Record<string, string[]> = {
  date_column: ['date', 'datetime', 'timestamp', '날짜', '일자', '기간', 'period', 'time'],
  value_column: ['value', 'amount', 'count', '값', '금액', '수량', 'quantity', 'price'],
  target: ['target', 'label', 'class', '목표', '대상', 'y', 'outcome', 'result'],
  id_column: ['id', 'key', '아이디', '키', 'index', 'idx', 'no', 'number'],
  category: ['category', 'type', 'group', '분류', '유형', '그룹', 'class', 'segment'],
  name: ['name', 'title', '이름', '명칭', '제목', 'label'],
  description: ['description', 'desc', '설명', '내용', 'content', 'text'],
  status: ['status', 'state', '상태', '현황', 'condition'],
  region: ['region', 'area', 'location', '지역', '지역명', '위치', 'city', 'province'],
  age: ['age', '연령', '나이', 'age_group'],
  gender: ['gender', 'sex', '성별', '성'],
  score: ['score', 'rating', 'grade', '점수', '등급', '평점'],
};

export function findColumnMappings(
  codeColumnNames: string[],
  datasetColumns: string[],
  datasetColumnTypes?: Record<string, { type: string }>
): SchemaMappingResult {
  const mappings: ColumnMapping[] = [];
  const unmappedColumns: string[] = [];
  const suggestedMappings: SchemaMappingResult['suggestedMappings'] = [];
  
  for (const codeCol of codeColumnNames) {
    const normalizedCodeCol = codeCol.toLowerCase().replace(/[_\s-]/g, '');
    
    // 1. 정확한 매칭
    const exactMatch = datasetColumns.find(
      dc => dc.toLowerCase().replace(/[_\s-]/g, '') === normalizedCodeCol
    );
    
    if (exactMatch) {
      mappings.push({
        originalName: codeCol,
        systemName: exactMatch,
        dataType: datasetColumnTypes?.[exactMatch]?.type || 'unknown',
        isRequired: true,
      });
      continue;
    }
    
    // 2. 별칭 매핑
    let aliasMatch: string | null = null;
    for (const [standard, aliases] of Object.entries(COLUMN_ALIASES)) {
      if (aliases.some(a => a.toLowerCase() === normalizedCodeCol)) {
        // 데이터셋에서 해당 표준명이나 별칭 찾기
        for (const dsCol of datasetColumns) {
          const normalizedDsCol = dsCol.toLowerCase().replace(/[_\s-]/g, '');
          if (normalizedDsCol === standard || aliases.some(a => a.toLowerCase() === normalizedDsCol)) {
            aliasMatch = dsCol;
            break;
          }
        }
        if (aliasMatch) break;
      }
    }
    
    if (aliasMatch) {
      mappings.push({
        originalName: codeCol,
        systemName: aliasMatch,
        dataType: datasetColumnTypes?.[aliasMatch]?.type || 'unknown',
        isRequired: true,
        aliases: COLUMN_ALIASES[normalizedCodeCol] || [],
      });
      continue;
    }
    
    // 3. 유사도 기반 추천
    const suggestions: Array<{ name: string; confidence: number }> = [];
    for (const dsCol of datasetColumns) {
      const similarity = calculateSimilarity(normalizedCodeCol, dsCol.toLowerCase().replace(/[_\s-]/g, ''));
      if (similarity > 0.5) {
        suggestions.push({ name: dsCol, confidence: similarity });
      }
    }
    
    if (suggestions.length > 0) {
      suggestions.sort((a, b) => b.confidence - a.confidence);
      suggestedMappings.push({
        original: codeCol,
        suggestions: suggestions.slice(0, 3),
      });
    } else {
      unmappedColumns.push(codeCol);
    }
  }
  
  return {
    success: unmappedColumns.length === 0,
    mappings,
    unmappedColumns,
    suggestedMappings,
  };
}

// Levenshtein 거리 기반 유사도 계산
function calculateSimilarity(str1: string, str2: string): number {
  const len1 = str1.length;
  const len2 = str2.length;
  
  if (len1 === 0) return len2 === 0 ? 1 : 0;
  if (len2 === 0) return 0;
  
  const matrix: number[][] = [];
  
  for (let i = 0; i <= len1; i++) {
    matrix[i] = [i];
  }
  for (let j = 0; j <= len2; j++) {
    matrix[0][j] = j;
  }
  
  for (let i = 1; i <= len1; i++) {
    for (let j = 1; j <= len2; j++) {
      const cost = str1[i - 1] === str2[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }
  
  const distance = matrix[len1][len2];
  const maxLen = Math.max(len1, len2);
  return 1 - distance / maxLen;
}

// ============================================
// 자동 리팩토링
// ============================================

export function refactorRCode(
  originalCode: string,
  columnMappings: Record<string, string>,
  options?: {
    addValidation?: boolean;
    addLogging?: boolean;
    wrapInTryCatch?: boolean;
    entryFunction?: string;
  }
): RefactoringResult {
  const changes: RefactoringChange[] = [];
  let refactoredCode = originalCode;
  
  // 1. 컬럼명 매핑 적용
  for (const [original, system] of Object.entries(columnMappings)) {
    if (original === system) continue;
    
    // data$컬럼명 패턴
    const dollarPattern = new RegExp(`\\$${escapeRegex(original)}\\b`, 'g');
    if (dollarPattern.test(refactoredCode)) {
      refactoredCode = refactoredCode.replace(dollarPattern, `$${system}`);
      changes.push({
        type: 'rename',
        original: `$${original}`,
        replacement: `$${system}`,
        reason: '시스템 컬럼명으로 매핑',
      });
    }
    
    // data[["컬럼명"]] 패턴
    const bracketPattern = new RegExp(`\\[\\[["']${escapeRegex(original)}["']\\]\\]`, 'g');
    if (bracketPattern.test(refactoredCode)) {
      refactoredCode = refactoredCode.replace(bracketPattern, `[["${system}"]]`);
      changes.push({
        type: 'rename',
        original: `[["${original}"]]`,
        replacement: `[["${system}"]]`,
        reason: '시스템 컬럼명으로 매핑',
      });
    }
    
    // "컬럼명" 문자열 패턴 (select, mutate 등에서 사용)
    const stringPattern = new RegExp(`["']${escapeRegex(original)}["']`, 'g');
    if (stringPattern.test(refactoredCode)) {
      refactoredCode = refactoredCode.replace(stringPattern, `"${system}"`);
      changes.push({
        type: 'rename',
        original: `"${original}"`,
        replacement: `"${system}"`,
        reason: '시스템 컬럼명으로 매핑',
      });
    }
  }
  
  // 2. 입력 검증 래퍼 추가
  if (options?.addValidation && options.entryFunction) {
    const validationCode = `
# 입력 데이터 검증
validate_input <- function(data) {
  if (!is.data.frame(data)) {
    stop("입력 데이터는 data.frame이어야 합니다.")
  }
  if (nrow(data) == 0) {
    stop("입력 데이터가 비어 있습니다.")
  }
  return(TRUE)
}

`;
    refactoredCode = validationCode + refactoredCode;
    changes.push({
      type: 'add_validation',
      original: '',
      replacement: 'validate_input 함수 추가',
      reason: '입력 데이터 검증',
    });
  }
  
  // 3. 로깅 추가
  if (options?.addLogging && options.entryFunction) {
    const loggingCode = `
# 실행 로깅
log_execution <- function(step, message) {
  cat(paste0("[", Sys.time(), "] [", step, "] ", message, "\\n"))
}

`;
    refactoredCode = loggingCode + refactoredCode;
    changes.push({
      type: 'add_logging',
      original: '',
      replacement: 'log_execution 함수 추가',
      reason: '실행 추적 로깅',
    });
  }
  
  // 4. try-catch 래핑
  if (options?.wrapInTryCatch && options.entryFunction) {
    const funcPattern = new RegExp(
      `(${options.entryFunction}\\s*<-\\s*function\\s*\\([^)]*\\)\\s*\\{)`,
      'g'
    );
    
    refactoredCode = refactoredCode.replace(funcPattern, (match) => {
      return match + `
  tryCatch({
`;
    });
    
    // 함수 끝 찾아서 에러 핸들링 추가
    const closingPattern = new RegExp(`(\\n\\s*\\})(\\s*$|\\s*\\n)`, 'g');
    let lastMatch = null;
    let m;
    while ((m = closingPattern.exec(refactoredCode)) !== null) {
      lastMatch = m;
    }
    
    if (lastMatch) {
      const insertPos = lastMatch.index;
      refactoredCode = refactoredCode.substring(0, insertPos) + `
  }, error = function(e) {
    return(list(success = FALSE, error = e$message))
  })
}` + refactoredCode.substring(insertPos + lastMatch[0].length);
      
      changes.push({
        type: 'wrap',
        original: options.entryFunction,
        replacement: `${options.entryFunction} with tryCatch`,
        reason: '에러 핸들링 래핑',
      });
    }
  }
  
  return {
    success: true,
    refactoredCode,
    changes,
    columnMappingsApplied: columnMappings,
  };
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ============================================
// R 코드에서 사용하는 컬럼명 추출
// ============================================

export function extractColumnReferences(code: string): string[] {
  const columns = new Set<string>();
  
  // data$컬럼명 패턴
  const dollarPattern = /\$(\w+)/g;
  let match;
  while ((match = dollarPattern.exec(code)) !== null) {
    columns.add(match[1]);
  }
  
  // data[["컬럼명"]] 패턴
  const bracketPattern = /\[\[["'](\w+)["']\]\]/g;
  while ((match = bracketPattern.exec(code)) !== null) {
    columns.add(match[1]);
  }
  
  // select, mutate 등에서 사용하는 컬럼명
  const tidyversePattern = /(?:select|mutate|filter|group_by|summarise|summarize|arrange)\s*\([^)]*["'](\w+)["']/g;
  while ((match = tidyversePattern.exec(code)) !== null) {
    columns.add(match[1]);
  }
  
  return Array.from(columns);
}

// ============================================
// Plumber 호환 래퍼 생성
// ============================================

export function generatePlumberWrapper(
  moduleName: string,
  entryFunction: string,
  parameterSchema: Record<string, { type: string; required: boolean; default?: any }>
): string {
  const params = Object.entries(parameterSchema)
    .map(([name, schema]) => {
      if (schema.default !== undefined) {
        return `${name} = ${JSON.stringify(schema.default)}`;
      }
      return name;
    })
    .join(', ');
  
  return `
#* @post /custom/${moduleName}
#* @serializer json
function(req, res) {
  tryCatch({
    body <- jsonlite::fromJSON(req$postBody)
    
    # 파라미터 추출
    data <- body$data
    ${Object.keys(parameterSchema).filter(k => k !== 'data').map(k => `${k} <- body$${k}`).join('\n    ')}
    
    # 사용자 정의 함수 실행
    result <- ${entryFunction}(${params})
    
    list(
      success = TRUE,
      module = "${moduleName}",
      result = result
    )
  }, error = function(e) {
    res$status <- 400
    list(
      success = FALSE,
      module = "${moduleName}",
      error = e$message
    )
  })
}
`;
}

// ============================================
// 모듈 등록 파이프라인
// ============================================

export interface ModuleRegistrationRequest {
  name: string;
  description?: string;
  category: string;
  originalCode: string;
  entryFunction: string;
  requiredPackages?: string[];
  targetDatasetId?: string; // 매핑할 데이터셋 ID
}

export interface ModuleRegistrationResult {
  success: boolean;
  moduleId?: string;
  validation: ValidationResult;
  mappingResult?: SchemaMappingResult;
  refactoringResult?: RefactoringResult;
  plumberEndpoint?: string;
  errors?: string[];
}

export async function processModuleRegistration(
  request: ModuleRegistrationRequest,
  datasetColumns?: string[],
  datasetColumnTypes?: Record<string, { type: string }>
): Promise<ModuleRegistrationResult> {
  const errors: string[] = [];
  
  // 1. 코드 검증
  const validation = validateRCode(request.originalCode, {
    entryFunction: request.entryFunction,
    requiredPackages: request.requiredPackages,
  });
  
  if (!validation.isValid) {
    return {
      success: false,
      validation,
      errors: validation.errors.map(e => e.message),
    };
  }
  
  // 2. 컬럼 참조 추출 및 매핑
  let mappingResult: SchemaMappingResult | undefined;
  let columnMappings: Record<string, string> = {};
  
  if (datasetColumns && datasetColumns.length > 0) {
    const codeColumns = extractColumnReferences(request.originalCode);
    mappingResult = findColumnMappings(codeColumns, datasetColumns, datasetColumnTypes);
    
    if (mappingResult.unmappedColumns.length > 0 && mappingResult.suggestedMappings.length === 0) {
      errors.push(`매핑되지 않은 컬럼: ${mappingResult.unmappedColumns.join(', ')}`);
    }
    
    // 자동 매핑 적용
    for (const mapping of mappingResult.mappings) {
      columnMappings[mapping.originalName] = mapping.systemName;
    }
  }
  
  // 3. 코드 리팩토링
  const refactoringResult = refactorRCode(request.originalCode, columnMappings, {
    addValidation: true,
    addLogging: true,
    wrapInTryCatch: true,
    entryFunction: request.entryFunction,
  });
  
  // 4. Plumber 엔드포인트 생성
  const plumberEndpoint = generatePlumberWrapper(
    request.name.toLowerCase().replace(/\s+/g, '_'),
    request.entryFunction,
    { data: { type: 'dataframe', required: true } }
  );
  
  return {
    success: validation.isValid && errors.length === 0,
    validation,
    mappingResult,
    refactoringResult,
    plumberEndpoint,
    errors: errors.length > 0 ? errors : undefined,
  };
}

export default {
  validateRCode,
  scanSecurityIssues,
  findColumnMappings,
  refactorRCode,
  extractColumnReferences,
  generatePlumberWrapper,
  processModuleRegistration,
};
