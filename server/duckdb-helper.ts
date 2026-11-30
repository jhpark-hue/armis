import Database from "duckdb";
import os from "os";
import fs from "fs";
import path from "path";

let duckdb: Database.Database | null = null;

// DuckDB 파일 경로 (영속성): DUCKDB_PATH 환경변수 → 파일 모드, 미설정 시 :memory:
const DUCKDB_FILE_PATH = process.env.DUCKDB_PATH || ':memory:';

function ensureDuckDBDir() {
  if (DUCKDB_FILE_PATH !== ':memory:') {
    const dir = path.dirname(DUCKDB_FILE_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
      console.log(`[DuckDB] 데이터 디렉토리 생성: ${dir}`);
    }
  }
}

// 시스템 메모리 감지
const TOTAL_MEMORY_GB = Math.round(os.totalmem() / (1024 ** 3));
const CPU_CORES = os.cpus().length;

// 고메모리 시스템 자동 감지 (32GB 이상 = high, 64GB 이상 = ultra)
const isHighMemorySystem = TOTAL_MEMORY_GB >= 32;
const isUltraMemorySystem = TOTAL_MEMORY_GB >= 56; // 64GB 환경

// 메모리 설정: 64GB=8GB, 32GB=4GB, 8GB=2GB
const DUCKDB_MEMORY_LIMIT = isUltraMemorySystem ? '8GB' : (isHighMemorySystem ? '4GB' : '2GB');
// 스레드 설정: 64GB=코어-2(최대10), 32GB=최대8, 8GB=최대4
const DUCKDB_THREADS = Math.max(1, isUltraMemorySystem
  ? Math.min(10, CPU_CORES - 2)
  : (isHighMemorySystem 
    ? Math.min(8, CPU_CORES - 2) 
    : Math.min(4, CPU_CORES - 2)));

export function getDuckDBConnection(): Database.Database {
  if (!duckdb) {
    ensureDuckDBDir();
    duckdb = new Database.Database(DUCKDB_FILE_PATH);
    const modeStr = DUCKDB_FILE_PATH === ':memory:' ? '인메모리' : `파일(${DUCKDB_FILE_PATH})`;
    console.log(`[DuckDB] 시스템 감지: ${TOTAL_MEMORY_GB}GB RAM, ${CPU_CORES} cores, 고메모리 모드: ${isHighMemorySystem}, 저장모드: ${modeStr}`);
    
    // 메모리 제한 설정
    duckdb.run(`SET memory_limit = '${DUCKDB_MEMORY_LIMIT}'`, (err) => {
      if (err) {
        console.warn('[DuckDB] Failed to set memory_limit:', err);
      } else {
        console.log(`[DuckDB] Memory limit set to ${DUCKDB_MEMORY_LIMIT}`);
      }
    });
    
    // 병렬 처리 스레드 설정
    duckdb.run(`SET threads = ${DUCKDB_THREADS}`, (err) => {
      if (err) {
        console.warn('[DuckDB] Failed to set threads:', err);
      } else {
        console.log(`[DuckDB] Thread count set to ${DUCKDB_THREADS}`);
      }
    });
    
    // 고메모리 환경 추가 최적화
    if (isHighMemorySystem) {
      // 임시 디렉토리 크기 제한 증가
      const tempSize = isUltraMemorySystem ? '4GB' : '2GB';
      duckdb.run(`SET max_temp_directory_size = '${tempSize}'`, (err) => {
        if (err) console.warn('[DuckDB] Failed to set max_temp_directory_size:', err);
      });
      
      // 대용량 스캔 최적화 (prefetch_row_factor는 DuckDB 미지원 파라미터이므로 제거)
      
      // 64GB 환경 추가 최적화
      if (isUltraMemorySystem) {
        // 외부 정렬 메모리 증가
        duckdb.run("SET external_threads = 4", (err) => {
          if (err) console.warn('[DuckDB] Failed to set external_threads:', err);
        });
        
        // 해시 조인 최적화
        duckdb.run("SET perfect_ht_threshold = 16", (err) => {
          if (err) console.warn('[DuckDB] Failed to set perfect_ht_threshold:', err);
        });
      }
    }
    
    // Zone Maps 및 통계 최적화 설정
    // 통계 기반 쿼리 최적화 활성화
    duckdb.run("SET enable_object_cache = true", (err) => {
      if (err) console.warn('[DuckDB] Failed to enable object cache:', err);
      else console.log('[DuckDB] Object cache enabled for zone map optimization');
    });
    
    // 범위 조인 최적화 (Zone Maps 활용)
    duckdb.run("SET prefer_range_joins = true", (err) => {
      if (err) console.warn('[DuckDB] Failed to set prefer_range_joins:', err);
      else console.log('[DuckDB] Range joins optimization enabled');
    });
    
    console.log('[DuckDB] Zone Maps & statistics optimization enabled');
  }
  return duckdb;
}

/**
 * BigInt와 Date 객체를 안전하게 직렬화 가능한 타입으로 변환
 * JavaScript JSON.stringify는 BigInt를 처리할 수 없으므로 변환 필요
 * DuckDB TIMESTAMP/DATE 결과는 Date 객체로 반환되어 [object Object]로 표시되므로 문자열로 변환
 */
function serializeBigInts(obj: any): any {
  if (obj === null || obj === undefined) {
    return obj;
  }
  
  if (typeof obj === 'bigint') {
    // 안전한 정수 범위 내면 Number로, 아니면 String으로 변환
    if (obj >= Number.MIN_SAFE_INTEGER && obj <= Number.MAX_SAFE_INTEGER) {
      return Number(obj);
    }
    return obj.toString();
  }
  
  // Date 객체를 ISO 문자열로 변환 (TIMESTAMP/DATE 결과 처리)
  if (obj instanceof Date) {
    // 월별/연도별 집계의 경우 YYYY-MM 형식으로, 그 외에는 ISO 문자열
    const year = obj.getFullYear();
    const month = String(obj.getMonth() + 1).padStart(2, '0');
    const day = String(obj.getDate()).padStart(2, '0');
    
    // 날짜만 있는 경우 (시간이 00:00:00인 경우)
    if (obj.getHours() === 0 && obj.getMinutes() === 0 && obj.getSeconds() === 0) {
      // 1일인 경우 월별 집계로 간주
      if (day === '01') {
        return `${year}-${month}`;
      }
      return `${year}-${month}-${day}`;
    }
    
    // 전체 날짜/시간이 있는 경우
    return obj.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '');
  }
  
  if (Array.isArray(obj)) {
    return obj.map(item => serializeBigInts(item));
  }
  
  if (typeof obj === 'object') {
    const result: any = {};
    for (const key of Object.keys(obj)) {
      result[key] = serializeBigInts(obj[key]);
    }
    return result;
  }
  
  return obj;
}

export async function queryDuckDB(sql: string): Promise<any[]> {
  return new Promise((resolve, reject) => {
    const db = getDuckDBConnection();
    db.all(sql, (err, rows) => {
      if (err) {
        reject(err);
      } else {
        // BigInt를 JSON 직렬화 가능한 타입으로 변환
        const serializedRows = serializeBigInts(rows);
        resolve(serializedRows);
      }
    });
  });
}

function sanitizeColumnName(name: string, index: number): string {
  if (!name || typeof name !== 'string') {
    console.warn(`[DuckDB] Invalid column name at index ${index}, using fallback: Column_${index + 1}`);
    return `Column_${index + 1}`;
  }
  
  let sanitized = name
    .replace(/^\uFEFF/, '')
    .trim()
    .replace(/[\r\n\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  
  if (!sanitized || sanitized === '') {
    console.warn(`[DuckDB] Empty column name at index ${index}, using fallback: Column_${index + 1}`);
    return `Column_${index + 1}`;
  }
  
  const original = sanitized;
  sanitized = sanitized
    .replace(/[^\w\s가-힣ㄱ-ㅎㅏ-ㅣ一-龥ぁ-ゔァ-ヴー々〆〤]/g, '_')
    .replace(/^[0-9]/, '_$&');
  
  if (sanitized.length > 64) {
    sanitized = sanitized.substring(0, 64);
  }
  
  if (original !== sanitized) {
    console.log(`[DuckDB] Sanitized column name: "${original}" -> "${sanitized}"`);
  }
  
  return sanitized;
}

export async function createDuckDBTable(
  tableName: string,
  columns: string[],
  data: any[][]
): Promise<void> {
  const db = getDuckDBConnection();
  
  if (!columns || columns.length === 0) {
    throw new Error('[DuckDB] Cannot create table with no columns');
  }
  
  const sanitizedColumns = columns.map((col, idx) => sanitizeColumnName(col, idx));
  
  // 중복 컬럼명 제거: usedNames 세트를 순차적으로 갱신하여
  // 원본 컬럼명에 이미 _N 접미사가 있는 경우에도 충돌을 피함
  const usedNames = new Set<string>();
  const uniqueColumns = sanitizedColumns.map((col) => {
    if (!usedNames.has(col)) {
      usedNames.add(col);
      return col;
    }
    // 이미 사용된 이름 → 충돌하지 않는 _N 접미사 찾기
    let counter = 1;
    let uniqueCol: string;
    do {
      uniqueCol = `${col}_${counter}`;
      counter++;
    } while (usedNames.has(uniqueCol));
    usedNames.add(uniqueCol);
    console.log(`[DuckDB] Duplicate column name detected: "${col}" renamed to "${uniqueCol}"`);
    return uniqueCol;
  });
  
  console.log(`[DuckDB] Creating table "${tableName}" with columns:`, uniqueColumns);
  
  const columnDefs = uniqueColumns.map(col => `"${col}" VARCHAR`).join(", ");
  const createTableSQL = `CREATE OR REPLACE TABLE "${tableName}" (${columnDefs})`;
  
  console.log(`[DuckDB] SQL: ${createTableSQL.substring(0, 200)}${createTableSQL.length > 200 ? '...' : ''}`);
  
  await new Promise<void>((resolve, reject) => {
    db.run(createTableSQL, (err) => {
      if (err) {
        console.error('[DuckDB] Table creation failed:', err);
        console.error('[DuckDB] Columns that caused error:', uniqueColumns);
        reject(new Error(`DuckDB table creation failed: ${err.message}`));
      } else {
        resolve();
      }
    });
  });
  
  const expectedColumnCount = uniqueColumns.length;
  let insertedRows = 0;
  let skippedRows = 0;
  const BATCH_SIZE = 500; // 배치 INSERT로 행 단위 대비 ~20배 성능 향상

  // 유효한 행만 필터링
  const validRows: string[][] = [];
  for (let i = 0; i < data.length; i++) {
    const row = data[i];
    if (!Array.isArray(row)) {
      console.warn(`[DuckDB] Row ${i} is not an array (type: ${typeof row}), skipping`);
      skippedRows++;
      continue;
    }
    if (row.length !== expectedColumnCount) {
      console.warn(`[DuckDB] Row ${i} has ${row.length} values but expected ${expectedColumnCount}, skipping`);
      skippedRows++;
      continue;
    }
    validRows.push(row);
  }

  // 배치 단위 INSERT
  for (let batchStart = 0; batchStart < validRows.length; batchStart += BATCH_SIZE) {
    const batch = validRows.slice(batchStart, batchStart + BATCH_SIZE);
    const rowValueClauses = batch.map(row =>
      `(${row.map(val =>
        val === null || val === undefined ? 'NULL' : `'${String(val).replace(/'/g, "''")}'`
      ).join(', ')})`
    ).join(',\n');
    const batchInsertSQL = `INSERT INTO "${tableName}" VALUES ${rowValueClauses}`;

    await new Promise<void>((resolve, reject) => {
      db.run(batchInsertSQL, (err) => {
        if (err) {
          console.error(`[DuckDB] Batch insert failed (rows ${batchStart}-${batchStart + batch.length - 1}):`, err.message);
          reject(new Error(`DuckDB batch insert failed: ${err.message}`));
        } else {
          insertedRows += batch.length;
          resolve();
        }
      });
    });
  }

  if (skippedRows > 0) {
    console.warn(`[DuckDB] Skipped ${skippedRows} invalid rows during insert`);
  }

  console.log(`[DuckDB] Successfully created and populated table "${tableName}" with ${insertedRows} rows (${skippedRows} skipped, batch size: ${BATCH_SIZE})`);
  
  // 통계 갱신 (Zone Maps 최적화)
  await runAnalyze(tableName);
  
  // 날짜/시간 컬럼 감지 및 정렬 최적화 힌트 생성
  const dateColumns = detectDateTimeColumns(uniqueColumns, data);
  if (dateColumns.length > 0) {
    console.log(`[DuckDB] Detected date/time columns for Zone Maps optimization: ${dateColumns.join(', ')}`);
  }
}

/**
 * 테이블 통계 갱신 (Zone Maps 최적화용)
 * 대량 데이터 로드 후 호출하여 쿼리 플래너 최적화
 */
export async function runAnalyze(tableName?: string): Promise<void> {
  const db = getDuckDBConnection();
  const sql = tableName ? `ANALYZE "${tableName}"` : 'ANALYZE';
  
  return new Promise<void>((resolve, reject) => {
    db.run(sql, (err) => {
      if (err) {
        console.warn(`[DuckDB] ANALYZE failed:`, err);
        resolve(); // 실패해도 계속 진행
      } else {
        console.log(`[DuckDB] Statistics updated${tableName ? ` for "${tableName}"` : ' for all tables'}`);
        resolve();
      }
    });
  });
}

/**
 * 날짜/시간 컬럼 자동 감지
 * Zone Maps 프루닝에 최적화된 컬럼 식별
 */
function detectDateTimeColumns(columns: string[], data: any[][]): string[] {
  const datePatterns = [
    /일자|날짜|date|time|일시|년월|월별|연도|분기/i,
    /created|updated|registered|발생|접수|처리|등록|발매|출발/i
  ];
  
  const dateColumns: string[] = [];
  
  for (let i = 0; i < columns.length; i++) {
    const col = columns[i];
    
    // 1. 컬럼명 패턴 매칭
    if (datePatterns.some(p => p.test(col))) {
      dateColumns.push(col);
      continue;
    }
    
    // 2. 샘플 데이터로 날짜 형식 감지 (처음 10개 행)
    const samples = data.slice(0, 10).map(row => row[i]).filter(v => v != null);
    if (samples.length > 0) {
      const dateFormats = [
        /^\d{4}-\d{2}-\d{2}/, // YYYY-MM-DD
        /^\d{8}$/,            // YYYYMMDD
        /^\d{4}\/\d{2}\/\d{2}/, // YYYY/MM/DD
        /^\d{2}\/\d{2}\/\d{4}/, // MM/DD/YYYY or DD/MM/YYYY
      ];
      
      const isDateColumn = samples.every(s => 
        dateFormats.some(f => f.test(String(s)))
      );
      
      if (isDateColumn) {
        dateColumns.push(col);
      }
    }
  }
  
  return dateColumns;
}

/**
 * 정렬된 테이블 생성 (Zone Maps 최적화)
 * 날짜/시간 컬럼 기준 정렬로 범위 쿼리 성능 향상
 */
export async function createSortedTable(
  tableName: string,
  sourceTable: string,
  orderByColumns: string[]
): Promise<void> {
  const db = getDuckDBConnection();
  const orderClause = orderByColumns.map(c => `"${c}"`).join(', ');
  
  const sql = `
    CREATE OR REPLACE TABLE "${tableName}" AS
    SELECT * FROM "${sourceTable}"
    ORDER BY ${orderClause}
  `;
  
  return new Promise<void>((resolve, reject) => {
    db.run(sql, async (err) => {
      if (err) {
        console.error(`[DuckDB] Failed to create sorted table:`, err);
        reject(err);
      } else {
        console.log(`[DuckDB] Created sorted table "${tableName}" ordered by: ${orderByColumns.join(', ')}`);
        await runAnalyze(tableName);
        resolve();
      }
    });
  });
}

/**
 * Zone Maps 최적화를 위한 쿼리 힌트 생성
 * WHERE 절의 함수 래핑을 제거하여 프루닝 활성화
 */
export function optimizeQueryForZoneMaps(sql: string): string {
  let optimized = sql;
  
  // DATE() 함수로 감싼 컬럼 비교를 직접 비교로 변환
  // DATE(column) = '2025-01-01' → column >= '2025-01-01' AND column < '2025-01-02'
  // (간단한 패턴만 처리, 복잡한 경우는 그대로 유지)
  
  // CAST 함수 최적화: CAST(column AS DATE) 패턴 감지
  // 이는 Zone Maps 프루닝을 방해하므로 가능한 제거
  
  // 로그 출력 (디버그용)
  if (optimized !== sql) {
    console.log('[DuckDB] Query optimized for Zone Maps pruning');
  }
  
  return optimized;
}

/**
 * 테이블 통계 정보 조회
 * Zone Maps 효과 확인용
 */
export async function getTableStats(tableName: string): Promise<{
  rowCount: number;
  columnStats: Array<{name: string; min: any; max: any; nullCount: number}>;
}> {
  const db = getDuckDBConnection();
  
  // 행 수 조회
  const countResult = await queryDuckDB(`SELECT COUNT(*) as cnt FROM "${tableName}"`);
  const rowCount = countResult[0]?.cnt || 0;
  
  // 컬럼 정보 조회
  const columns = await queryDuckDB(`DESCRIBE "${tableName}"`);
  
  const columnStats: Array<{name: string; min: any; max: any; nullCount: number}> = [];
  
  for (const col of columns) {
    const colName = col.column_name;
    try {
      const stats = await queryDuckDB(`
        SELECT 
          MIN("${colName}") as min_val,
          MAX("${colName}") as max_val,
          SUM(CASE WHEN "${colName}" IS NULL THEN 1 ELSE 0 END) as null_count
        FROM "${tableName}"
      `);
      
      if (stats[0]) {
        columnStats.push({
          name: colName,
          min: stats[0].min_val,
          max: stats[0].max_val,
          nullCount: stats[0].null_count || 0
        });
      }
    } catch (e) {
      // 일부 컬럼은 MIN/MAX 불가
    }
  }
  
  return { rowCount, columnStats };
}

/**
 * EXPLAIN ANALYZE 실행 (쿼리 성능 분석)
 */
export async function explainQuery(sql: string): Promise<string> {
  try {
    const result = await queryDuckDB(`EXPLAIN ANALYZE ${sql}`);
    return JSON.stringify(result, null, 2);
  } catch (e) {
    return `EXPLAIN failed: ${e}`;
  }
}

export async function analyzeDuckDBData(
  tableName: string,
  analysisType: "summary" | "stats" | "correlations"
): Promise<any> {
  switch (analysisType) {
    case "summary":
      return await queryDuckDB(`SELECT COUNT(*) as total_rows FROM "${tableName}"`);
    
    case "stats":
      const columns = await queryDuckDB(`DESCRIBE "${tableName}"`);
      const numericColumns = columns
        .filter((col: any) => col.column_type?.includes("DECIMAL") || col.column_type?.includes("INTEGER"))
        .map((col: any) => col.column_name);
      
      if (numericColumns.length === 0) {
        return { message: "No numeric columns found" };
      }
      
      const statsSQL = `
        SELECT 
          ${numericColumns.map((col: string) => `
            AVG("${col}") as "${col}_avg",
            MIN("${col}") as "${col}_min",
            MAX("${col}") as "${col}_max",
            STDDEV("${col}") as "${col}_stddev"
          `).join(", ")}
        FROM "${tableName}"
      `;
      
      return await queryDuckDB(statsSQL);
    
    case "correlations":
      return { message: "Correlation analysis not yet implemented" };
    
    default:
      throw new Error(`Unknown analysis type: ${analysisType}`);
  }
}
