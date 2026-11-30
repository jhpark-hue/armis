/**
 * SQL 검증기 (MCP Toolbox 원칙 적용)
 * 
 * Google MCP Toolbox for Databases의 보안 원칙을 참고하여 구현:
 * 1. 읽기 전용 쿼리만 허용 (SELECT)
 * 2. 위험한 DDL/DML 차단 (DROP, DELETE, UPDATE, INSERT, ALTER, TRUNCATE 등)
 * 3. 다중 문장 차단 (SQL Injection 방지)
 * 4. 리소스 제한 (LIMIT 강제, 서브쿼리 깊이 제한)
 * 5. 위험 함수 차단 (시스템 명령 실행 등)
 */

export interface SQLValidationResult {
  valid: boolean;
  error?: string;
  sanitizedSql?: string;
  warnings: string[];
  metrics: {
    hasLimit: boolean;
    estimatedComplexity: 'low' | 'medium' | 'high';
    subqueryDepth: number;
    joinCount: number;
  };
}

const DEFAULT_LIMIT = 1000;
const MAX_SUBQUERY_DEPTH = 3;
const MAX_JOIN_COUNT = 5;

/**
 * 위험한 SQL 키워드 목록 (DDL/DML)
 */
const DANGEROUS_KEYWORDS = [
  'DROP', 'DELETE', 'UPDATE', 'INSERT', 'ALTER', 'TRUNCATE',
  'CREATE', 'REPLACE', 'RENAME', 'GRANT', 'REVOKE',
  'EXEC', 'EXECUTE', 'CALL', 'PRAGMA',
  'ATTACH', 'DETACH', 'VACUUM', 'ANALYZE',
  'LOAD', 'INSTALL', 'COPY', 'EXPORT',
];

/**
 * 위험한 함수 목록 (시스템 접근, 파일 I/O 등)
 */
const DANGEROUS_FUNCTIONS = [
  'read_csv', 'read_parquet', 'read_json',
  'write_csv', 'write_parquet', 'write_json',
  'httpfs', 'http_get', 'http_post',
  'pg_read', 'postgres_scan',
  'glob', 'list_files',
];

/**
 * SQL 쿼리가 문자열 리터럴 내부에 있는지 확인
 */
function isInStringLiteral(sql: string, position: number): boolean {
  let inSingleQuote = false;
  let inDoubleQuote = false;
  
  for (let i = 0; i < position && i < sql.length; i++) {
    const char = sql[i];
    const prevChar = i > 0 ? sql[i - 1] : '';
    
    if (char === "'" && prevChar !== '\\' && !inDoubleQuote) {
      inSingleQuote = !inSingleQuote;
    } else if (char === '"' && prevChar !== '\\' && !inSingleQuote) {
      inDoubleQuote = !inDoubleQuote;
    }
  }
  
  return inSingleQuote || inDoubleQuote;
}

/**
 * SQL에서 다중 문장 감지 (세미콜론 기준)
 * 문자열 리터럴 내부의 세미콜론은 무시
 */
function detectMultipleStatements(sql: string): boolean {
  const trimmed = sql.trim();
  
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === ';' && !isInStringLiteral(trimmed, i)) {
      const afterSemicolon = trimmed.substring(i + 1).trim();
      if (afterSemicolon.length > 0 && !afterSemicolon.startsWith('--')) {
        return true;
      }
    }
  }
  
  return false;
}

/**
 * 서브쿼리 깊이 계산
 */
function calculateSubqueryDepth(sql: string): number {
  const upperSql = sql.toUpperCase();
  let maxDepth = 0;
  let currentDepth = 0;
  let inString = false;
  let stringChar = '';
  
  for (let i = 0; i < sql.length; i++) {
    const char = sql[i];
    
    if (!inString && (char === "'" || char === '"')) {
      inString = true;
      stringChar = char;
    } else if (inString && char === stringChar) {
      inString = false;
    } else if (!inString && char === '(') {
      const ahead = upperSql.substring(i + 1, i + 20).trim();
      if (ahead.startsWith('SELECT')) {
        currentDepth++;
        maxDepth = Math.max(maxDepth, currentDepth);
      }
    } else if (!inString && char === ')') {
      if (currentDepth > 0) {
        currentDepth--;
      }
    }
  }
  
  return maxDepth;
}

/**
 * JOIN 개수 계산
 */
function countJoins(sql: string): number {
  const upperSql = sql.toUpperCase();
  const joinPatterns = [
    /\bINNER\s+JOIN\b/g,
    /\bLEFT\s+(OUTER\s+)?JOIN\b/g,
    /\bRIGHT\s+(OUTER\s+)?JOIN\b/g,
    /\bFULL\s+(OUTER\s+)?JOIN\b/g,
    /\bCROSS\s+JOIN\b/g,
    /\bNATURAL\s+JOIN\b/g,
    /(?<!\w)JOIN\b/g,
  ];
  
  let count = 0;
  for (const pattern of joinPatterns) {
    const matches = upperSql.match(pattern);
    if (matches) {
      count += matches.length;
    }
  }
  
  return count;
}

/**
 * LIMIT 절 확인 및 추가
 */
function ensureLimit(sql: string): { sql: string; hadLimit: boolean } {
  const upperSql = sql.toUpperCase().trim();
  
  const limitPattern = /\bLIMIT\s+\d+/i;
  if (limitPattern.test(sql)) {
    return { sql, hadLimit: true };
  }
  
  const endPattern = /;\s*$/;
  const cleanSql = sql.replace(endPattern, '').trim();
  
  return {
    sql: `${cleanSql} LIMIT ${DEFAULT_LIMIT}`,
    hadLimit: false,
  };
}

/**
 * 위험한 키워드 감지
 */
function detectDangerousKeywords(sql: string): string[] {
  const upperSql = sql.toUpperCase();
  const found: string[] = [];
  
  for (const keyword of DANGEROUS_KEYWORDS) {
    const pattern = new RegExp(`\\b${keyword}\\b`, 'i');
    const match = upperSql.match(pattern);
    
    if (match && match.index !== undefined && !isInStringLiteral(sql, match.index)) {
      found.push(keyword);
    }
  }
  
  return found;
}

/**
 * 위험한 함수 감지
 */
function detectDangerousFunctions(sql: string): string[] {
  const lowerSql = sql.toLowerCase();
  const found: string[] = [];
  
  for (const func of DANGEROUS_FUNCTIONS) {
    const pattern = new RegExp(`\\b${func}\\s*\\(`, 'i');
    const match = lowerSql.match(pattern);
    
    if (match && match.index !== undefined && !isInStringLiteral(sql, match.index)) {
      found.push(func);
    }
  }
  
  return found;
}

/**
 * 쿼리 복잡도 추정
 */
function estimateComplexity(sql: string): 'low' | 'medium' | 'high' {
  const upperSql = sql.toUpperCase();
  
  const joinCount = countJoins(sql);
  const subqueryDepth = calculateSubqueryDepth(sql);
  const hasWindowFunction = /\bOVER\s*\(/i.test(upperSql);
  const hasGroupBy = /\bGROUP\s+BY\b/i.test(upperSql);
  const hasCTE = /\bWITH\s+\w+\s+AS\s*\(/i.test(upperSql);
  
  let score = 0;
  score += joinCount * 2;
  score += subqueryDepth * 3;
  if (hasWindowFunction) score += 2;
  if (hasGroupBy) score += 1;
  if (hasCTE) score += 2;
  
  if (score >= 8) return 'high';
  if (score >= 4) return 'medium';
  return 'low';
}

/**
 * SQL 쿼리 검증 (메인 함수)
 * 
 * MCP Toolbox 보안 원칙 적용:
 * - 읽기 전용 (SELECT만 허용)
 * - 다중 문장 차단
 * - 위험 키워드/함수 차단
 * - 리소스 제한 (LIMIT, 서브쿼리, JOIN)
 */
export function validateSQL(sql: string): SQLValidationResult {
  const warnings: string[] = [];
  const trimmedSql = sql.trim();
  
  if (!trimmedSql) {
    return {
      valid: false,
      error: 'SQL 쿼리가 비어있습니다.',
      warnings,
      metrics: {
        hasLimit: false,
        estimatedComplexity: 'low',
        subqueryDepth: 0,
        joinCount: 0,
      },
    };
  }
  
  if (detectMultipleStatements(trimmedSql)) {
    return {
      valid: false,
      error: '보안: 다중 SQL 문장은 허용되지 않습니다. 단일 SELECT 쿼리만 실행 가능합니다.',
      warnings,
      metrics: {
        hasLimit: false,
        estimatedComplexity: 'high',
        subqueryDepth: 0,
        joinCount: 0,
      },
    };
  }
  
  const upperSql = trimmedSql.toUpperCase().trim();
  if (!upperSql.startsWith('SELECT') && !upperSql.startsWith('WITH')) {
    return {
      valid: false,
      error: '보안: SELECT 또는 WITH (CTE) 쿼리만 허용됩니다. 데이터 수정 쿼리는 실행할 수 없습니다.',
      warnings,
      metrics: {
        hasLimit: false,
        estimatedComplexity: 'low',
        subqueryDepth: 0,
        joinCount: 0,
      },
    };
  }
  
  const dangerousKeywords = detectDangerousKeywords(trimmedSql);
  if (dangerousKeywords.length > 0) {
    return {
      valid: false,
      error: `보안: 금지된 SQL 키워드가 포함되어 있습니다: ${dangerousKeywords.join(', ')}`,
      warnings,
      metrics: {
        hasLimit: false,
        estimatedComplexity: 'high',
        subqueryDepth: 0,
        joinCount: 0,
      },
    };
  }
  
  const dangerousFunctions = detectDangerousFunctions(trimmedSql);
  if (dangerousFunctions.length > 0) {
    return {
      valid: false,
      error: `보안: 금지된 SQL 함수가 포함되어 있습니다: ${dangerousFunctions.join(', ')}`,
      warnings,
      metrics: {
        hasLimit: false,
        estimatedComplexity: 'high',
        subqueryDepth: 0,
        joinCount: 0,
      },
    };
  }
  
  const subqueryDepth = calculateSubqueryDepth(trimmedSql);
  if (subqueryDepth > MAX_SUBQUERY_DEPTH) {
    return {
      valid: false,
      error: `성능: 서브쿼리 깊이가 너무 깊습니다 (${subqueryDepth} > ${MAX_SUBQUERY_DEPTH}). 쿼리를 단순화해주세요.`,
      warnings,
      metrics: {
        hasLimit: false,
        estimatedComplexity: 'high',
        subqueryDepth,
        joinCount: countJoins(trimmedSql),
      },
    };
  }
  
  const joinCount = countJoins(trimmedSql);
  if (joinCount > MAX_JOIN_COUNT) {
    warnings.push(`성능 경고: JOIN이 많습니다 (${joinCount}개). 쿼리 성능이 저하될 수 있습니다.`);
  }
  
  const { sql: limitedSql, hadLimit } = ensureLimit(trimmedSql);
  if (!hadLimit) {
    warnings.push(`안전: LIMIT ${DEFAULT_LIMIT}이 자동으로 추가되었습니다.`);
  }
  
  const complexity = estimateComplexity(limitedSql);
  if (complexity === 'high') {
    warnings.push('성능 경고: 복잡한 쿼리입니다. 실행 시간이 길어질 수 있습니다.');
  }
  
  return {
    valid: true,
    sanitizedSql: limitedSql,
    warnings,
    metrics: {
      hasLimit: true,
      estimatedComplexity: complexity,
      subqueryDepth,
      joinCount,
    },
  };
}

/**
 * 쿼리 검증 로그 생성 (관측성)
 */
export interface QueryValidationLog {
  timestamp: string;
  originalSql: string;
  valid: boolean;
  error?: string;
  warnings: string[];
  metrics: SQLValidationResult['metrics'];
  executionTime?: number;
}

const validationLogs: QueryValidationLog[] = [];
const MAX_LOG_SIZE = 1000;

/**
 * 검증 결과 로깅 (인메모리 + DB 영속화)
 */
export function logValidation(
  originalSql: string,
  result: SQLValidationResult,
  executionTime?: number,
  context?: { conversationId?: string; userQuestion?: string; datasetId?: string }
): void {
  const log: QueryValidationLog = {
    timestamp: new Date().toISOString(),
    originalSql: originalSql.substring(0, 500),
    valid: result.valid,
    error: result.error,
    warnings: result.warnings,
    metrics: result.metrics,
    executionTime,
  };
  
  validationLogs.push(log);
  
  if (validationLogs.length > MAX_LOG_SIZE) {
    validationLogs.shift();
  }
  
  if (!result.valid) {
    console.warn(`[SQL Validator] ❌ 쿼리 차단: ${result.error}`);
  } else if (result.warnings.length > 0) {
    console.log(`[SQL Validator] ⚠️ 경고: ${result.warnings.join(', ')}`);
  }

  logValidationToDB(originalSql, result, executionTime, context).catch(() => {});
}

async function logValidationToDB(
  originalSql: string,
  result: SQLValidationResult,
  executionTime?: number,
  context?: { conversationId?: string; userQuestion?: string; datasetId?: string }
): Promise<void> {
  try {
    const { storage } = await import('./storage');
    await storage.createSqlAuditLog({
      conversationId: context?.conversationId || null,
      userQuestion: context?.userQuestion || null,
      datasetId: context?.datasetId || null,
      originalSql: originalSql.substring(0, 2000),
      sanitizedSql: result.sanitizedSql || null,
      valid: result.valid,
      error: result.error || null,
      warnings: result.warnings,
      metrics: result.metrics,
      executionTimeMs: executionTime || null,
    });
  } catch (err) {
    console.debug(`[SQL Validator] DB 감사 로그 저장 실패 (무시):`, (err as Error).message);
  }
}

/**
 * 검증 통계 조회 (관측성)
 */
export function getValidationStats(): {
  total: number;
  valid: number;
  blocked: number;
  avgComplexity: string;
  commonErrors: { error: string; count: number }[];
} {
  const total = validationLogs.length;
  const valid = validationLogs.filter(l => l.valid).length;
  const blocked = total - valid;
  
  const complexityCounts = { low: 0, medium: 0, high: 0 };
  for (const log of validationLogs) {
    complexityCounts[log.metrics.estimatedComplexity]++;
  }
  
  const avgComplexity = complexityCounts.high > complexityCounts.low ? 'high' :
                        complexityCounts.medium > complexityCounts.low ? 'medium' : 'low';
  
  const errorCounts: Record<string, number> = {};
  for (const log of validationLogs) {
    if (log.error) {
      const key = log.error.substring(0, 50);
      errorCounts[key] = (errorCounts[key] || 0) + 1;
    }
  }
  
  const commonErrors = Object.entries(errorCounts)
    .map(([error, count]) => ({ error, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);
  
  return { total, valid, blocked, avgComplexity, commonErrors };
}

/**
 * 최근 검증 로그 조회
 */
export function getRecentValidationLogs(limit: number = 50): QueryValidationLog[] {
  return validationLogs.slice(-limit);
}
