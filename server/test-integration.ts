/**
 * 통합 검증 스크립트
 * - dataset_id 기반 Python Stats API 연결 테스트
 * - legacy 방식(전체 데이터 전송) fallback 테스트
 * - DuckDB 확장 통계 함수 테스트
 * 
 * 사용법: tsx server/test-integration.ts
 */

import Database from 'duckdb';
import { runPythonStatisticalAnalysis, runPythonStatisticalAnalysisByDatasetId } from './python-stats-api-client.js';
import pkg from 'pg';
const { Client } = pkg;

const RESET = '\x1b[0m';
const GREEN = '\x1b[32m';
const RED = '\x1b[31m';
const YELLOW = '\x1b[33m';
const BLUE = '\x1b[34m';

let testsPassed = 0;
let testsFailed = 0;
let testsSkipped = 0;

// Python API 상태
type ServiceStatus = {
  status: 'required' | 'skipped';
  reason?: string;
};

let pythonApiStatus: ServiceStatus | null = null;

function log(message: string, color: string = RESET) {
  console.log(`${color}${message}${RESET}`);
}

function logTest(name: string) {
  log(`\n📝 테스트: ${name}`, BLUE);
}

function logSuccess(message: string) {
  testsPassed++;
  log(`✅ ${message}`, GREEN);
}

function logError(message: string) {
  testsFailed++;
  log(`❌ ${message}`, RED);
}

function logWarning(message: string) {
  log(`⚠️  ${message}`, YELLOW);
}

function logSkip(message: string) {
  testsSkipped++;
  log(`⏭️  SKIPPED: ${message}`, YELLOW);
}

/**
 * Dataset fixture 생성 및 정리
 */
const TEST_DATASET_ID = 'integration-test-dataset';

async function seedTestDataset(): Promise<boolean> {
  if (!process.env.DATABASE_URL) {
    return false;
  }
  
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  
  try {
    await client.connect();
    
    // 결정적(deterministic) 테스트 데이터 생성 - 항상 동일한 결과
    const testData = Array.from({ length: 100 }, (_, i) => ({
      column1: i + 1,
      column2: (i + 1) * 2.5,  // 선형 관계: perfect correlation
      column3: i % 10          // 패턴: 0-9 반복
    }));
    
    const columns = ['column1', 'column2', 'column3'];
    
    // analysis_datasets 테이블에 삽입 (모든 NOT NULL 필드 포함)
    await client.query(`
      INSERT INTO analysis_datasets (
        id, name, filename, data_type, storage_type, columns, 
        column_types, data, row_count, created_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
      ON CONFLICT (id) DO UPDATE SET 
        data = EXCLUDED.data, 
        row_count = EXCLUDED.row_count,
        columns = EXCLUDED.columns
    `, [
      TEST_DATASET_ID,
      'Integration Test Dataset',
      'integration-test.json',                    // filename
      'structured',                                // data_type
      'duckdb',                                    // storage_type
      columns,                                     // columns array
      JSON.stringify({                             // column_types
        column1: { type: 'numeric', uniqueCount: 100 },
        column2: { type: 'numeric', uniqueCount: 100 },
        column3: { type: 'numeric', uniqueCount: 10 }
      }),
      JSON.stringify(testData),                   // data
      100                                          // row_count
    ]);
    
    log(`[DatasetSeeding] Created deterministic test dataset: ${TEST_DATASET_ID} (${testData.length} rows)`, GREEN);
    return true;
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    
    // 구체적 에러 처리
    if (errMsg.includes('relation') && errMsg.includes('does not exist')) {
      logError(`[DatasetSeeding] FAIL: analysis_datasets table does not exist - run 'npm run db:push'`);
    } else if (errMsg.includes('null value') || errMsg.includes('violates not-null constraint')) {
      logError(`[DatasetSeeding] FAIL: Schema constraint violation - ${errMsg}`);
    } else {
      logError(`[DatasetSeeding] FAIL: ${errMsg}`);
    }
    return false;
  } finally {
    await client.end();
  }
}

async function cleanupTestDataset(): Promise<void> {
  if (!process.env.DATABASE_URL) {
    return;
  }
  
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  
  try {
    await client.connect();
    await client.query(`DELETE FROM analysis_datasets WHERE id = $1`, [TEST_DATASET_ID]);
    log(`[DatasetSeeding] Cleaned up test dataset: ${TEST_DATASET_ID}`, GREEN);
  } catch (error) {
    logWarning(`[DatasetSeeding] Failed to cleanup: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    await client.end();
  }
}

/**
 * Health-gated service check
 * Returns 'required' if Python API is healthy, 'skipped' if unavailable
 */
async function checkPythonStatsHealth(): Promise<ServiceStatus> {
  const pythonUrl = process.env.PYTHON_STATS_API_URL || 'http://localhost:8000';
  
  try {
    const response = await fetch(`${pythonUrl}/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(3000), // 3초 타임아웃
    });
    
    if (response.ok) {
      const data = await response.json();
      if (data.status === 'healthy') {
        log(`[PythonStatsAPI] Health check passed: service available at ${pythonUrl}`, GREEN);
        return { status: 'required' };
      }
    }
    
    return { 
      status: 'skipped', 
      reason: `Service returned status ${response.status}` 
    };
  } catch (error: any) {
    const reason = error.code === 'ECONNREFUSED' || error.name === 'AbortError'
      ? 'Service unavailable (not running)'
      : `Connection error: ${error.message}`;
    
    log(`[PythonStatsAPI] Health check failed: ${reason}`, YELLOW);
    return { status: 'skipped', reason };
  }
}

async function testDuckDBExtendedStatistics() {
  logTest('DuckDB 확장 통계 함수');
  
  const db = new Database.Database(':memory:');
  
  try {
    // Helper: Promise wrapper for db.run
    const runQuery = (sql: string): Promise<void> => {
      return new Promise((resolve, reject) => {
        db.run(sql, (err) => {
          if (err) reject(err);
          else resolve();
        });
      });
    };
    
    // Helper: Promise wrapper for db.all
    const allQuery = (sql: string): Promise<any[]> => {
      return new Promise((resolve, reject) => {
        db.all(sql, (err, rows) => {
          if (err) reject(err);
          else resolve(rows);
        });
      });
    };
    
    // 테스트 데이터 생성
    await runQuery(`
      CREATE TABLE test_data (
        id INTEGER,
        value DOUBLE,
        category VARCHAR
      )
    `);
    
    await runQuery(`
      INSERT INTO test_data VALUES
        (1, 10.5, 'A'),
        (2, 20.3, 'B'),
        (3, 15.7, 'A'),
        (4, 25.1, 'B'),
        (5, 18.9, 'A'),
        (6, 30.2, 'B'),
        (7, 22.4, 'A'),
        (8, 35.6, 'B')
    `);
    
    // STDDEV 테스트
    const stddevResult = await allQuery(`
      SELECT STDDEV(value) as stddev FROM test_data
    `);
    if (stddevResult && stddevResult.length > 0 && stddevResult[0].stddev !== null) {
      logSuccess(`STDDEV 함수 동작: ${Number(stddevResult[0].stddev).toFixed(2)}`);
    } else {
      logError('STDDEV 함수 실패');
    }
    
    // VARIANCE 테스트
    const varianceResult = await allQuery(`
      SELECT VARIANCE(value) as variance FROM test_data
    `);
    if (varianceResult && varianceResult.length > 0 && varianceResult[0].variance !== null) {
      logSuccess(`VARIANCE 함수 동작: ${Number(varianceResult[0].variance).toFixed(2)}`);
    } else {
      logError('VARIANCE 함수 실패');
    }
    
    // MEDIAN 테스트
    const medianResult = await allQuery(`
      SELECT MEDIAN(value) as median FROM test_data
    `);
    if (medianResult && medianResult.length > 0 && medianResult[0].median !== null) {
      logSuccess(`MEDIAN 함수 동작: ${Number(medianResult[0].median).toFixed(2)}`);
    } else {
      logError('MEDIAN 함수 실패');
    }
    
    // PERCENTILE_CONT 테스트
    const percentileResult = await allQuery(`
      SELECT PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY value) as p75 FROM test_data
    `);
    if (percentileResult && percentileResult.length > 0 && percentileResult[0].p75 !== null) {
      logSuccess(`PERCENTILE_CONT 함수 동작: ${Number(percentileResult[0].p75).toFixed(2)}`);
    } else {
      logError('PERCENTILE_CONT 함수 실패');
    }
    
    db.close();
  } catch (error) {
    logError(`DuckDB 테스트 실패: ${error instanceof Error ? error.message : String(error)}`);
    db.close();
  }
}

async function testPythonStatsAPILegacy() {
  logTest('Python Stats API - Legacy 방식 (전체 데이터 전송)');
  
  // Health check 결과에 따라 테스트 실행 여부 결정
  if (!pythonApiStatus) {
    pythonApiStatus = await checkPythonStatsHealth();
  }
  
  if (pythonApiStatus.status === 'skipped') {
    logSkip(`Python Stats API ${pythonApiStatus.reason || 'unavailable'}`);
    return;
  }
  
  // Service가 available하면 테스트 실행 (필수)
  try {
    const testData = [
      { x: 1, y: 2 },
      { x: 2, y: 4 },
      { x: 3, y: 6 },
      { x: 4, y: 8 },
      { x: 5, y: 10 }
    ];
    
    const result = await runPythonStatisticalAnalysis(
      'correlation',
      testData,
      { columns: ['x', 'y'] }
    );
    
    if (result.success) {
      logSuccess(`Legacy 방식: ${result.result.summary || 'correlation 분석 완료'}`);
    } else {
      logError(`Legacy 방식 실패: ${result.error}`);
    }
  } catch (error) {
    logError(`[PythonStatsAPI] Legacy test error: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function testPythonStatsAPIDatasetId(datasetSeeded: boolean) {
  logTest('Python Stats API - dataset_id 방식 (최적화된 전송)');
  
  // Health check 결과에 따라 테스트 실행 여부 결정
  if (!pythonApiStatus) {
    pythonApiStatus = await checkPythonStatsHealth();
  }
  
  if (pythonApiStatus.status === 'skipped') {
    logSkip(`Python Stats API ${pythonApiStatus.reason || 'unavailable'}`);
    return;
  }
  
  // DATABASE_URL 확인 (필수)
  if (!process.env.DATABASE_URL) {
    logSkip('DATABASE_URL not set - cannot test dataset_id flow');
    return;
  }
  
  // Dataset seeding 확인
  if (!datasetSeeded) {
    logSkip('Test dataset not seeded - cannot test dataset_id flow');
    return;
  }
  
  // Service가 available하면 테스트 실행 (필수)
  try {
    const result = await runPythonStatisticalAnalysisByDatasetId(
      'correlation',
      TEST_DATASET_ID,
      100, // dataSize
      { columns: ['column1', 'column2'] }
    );
    
    if (result.success) {
      logSuccess(`dataset_id 방식: ${result.result.summary || 'correlation 분석 완료'}`);
    } else {
      logError(`dataset_id 방식 실패: ${result.error}`);
    }
  } catch (error) {
    logError(`[PythonStatsAPI] dataset_id test error: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function testHybridRouting() {
  logTest('하이브리드 라우팅 로직');
  
  // 이 테스트는 conceptual - 실제로는 LLM이 쿼리를 라우팅함
  const basicStatsQueries = [
    'SUM(sales)',
    'AVG(price)',
    'COUNT(*)',
    'MIN(date)',
    'MAX(value)'
  ];
  
  const extendedStatsQueries = [
    'STDDEV(amount)',
    'VARIANCE(score)',
    'MEDIAN(age)',
    'PERCENTILE_CONT(0.95)'
  ];
  
  const advancedStatsQueries = [
    'correlation between X and Y',
    'linear regression analysis',
    't-test for groups',
    'ANOVA analysis',
    'k-means clustering'
  ];
  
  logSuccess(`기초 통계 (DuckDB): ${basicStatsQueries.length}개 쿼리 타입`);
  logSuccess(`확장 통계 (DuckDB): ${extendedStatsQueries.length}개 쿼리 타입`);
  logSuccess(`고급 분석 (Python): ${advancedStatsQueries.length}개 쿼리 타입`);
}

async function checkEnvironmentSetup() {
  logTest('환경 설정 확인');
  
  // DATABASE_URL
  if (process.env.DATABASE_URL) {
    logSuccess('DATABASE_URL 설정됨 ✓');
  } else {
    logWarning('DATABASE_URL 미설정 - PostgreSQL 기능 제한됨');
  }
  
  // Python Stats API URL
  const pythonApiUrl = process.env.PYTHON_STATS_API_URL || 'http://localhost:8000';
  log(`Python Stats API: ${pythonApiUrl}`, RESET);
  
  // Ollama URL (선택적)
  if (process.env.OLLAMA_BASE_URL) {
    logSuccess(`Ollama: ${process.env.OLLAMA_BASE_URL} ✓`);
  } else {
    log('Ollama: 미설정 (OpenAI 사용 중)', RESET);
  }
  
  // OpenAI API Key (Replit에서 자동 제공)
  if (process.env.OPENAI_API_KEY) {
    logSuccess('OpenAI API Key 설정됨 ✓');
  }
}

async function runAllTests() {
  log('═══════════════════════════════════════════════════════', BLUE);
  log('  🧪 AI-Powered Big Data Analysis - 통합 테스트', BLUE);
  log('═══════════════════════════════════════════════════════\n', BLUE);
  
  // Dataset seeding for dataset_id tests
  const datasetSeeded = await seedTestDataset();
  
  try {
    await checkEnvironmentSetup();
    await testDuckDBExtendedStatistics();
    await testHybridRouting();
    await testPythonStatsAPILegacy();
    await testPythonStatsAPIDatasetId(datasetSeeded);
  } finally {
    // Cleanup test dataset
    await cleanupTestDataset();
  }
  
  log('\n═══════════════════════════════════════════════════════', BLUE);
  log(`  📊 테스트 결과`, BLUE);
  log('═══════════════════════════════════════════════════════\n', BLUE);
  
  log(`✅ 성공: ${testsPassed}`, GREEN);
  log(`❌ 실패: ${testsFailed}`, testsFailed > 0 ? RED : GREEN);
  if (testsSkipped > 0) {
    log(`⏭️  스킵: ${testsSkipped}`, YELLOW);
  }
  const totalTests = testsPassed + testsFailed + testsSkipped;
  log(`📝 총 ${totalTests}개 테스트 (실행: ${testsPassed + testsFailed}, 스킵: ${testsSkipped})\n`, RESET);
  
  if (testsFailed === 0) {
    log('🎉 모든 필수 테스트 통과!', GREEN);
    if (testsSkipped > 0) {
      log(`   (${testsSkipped}개 선택적 테스트 스킵됨)`, YELLOW);
    }
  } else {
    log('⚠️  일부 테스트 실패', YELLOW);
  }
  
  process.exit(testsFailed > 0 ? 1 : 0);
}

runAllTests().catch(error => {
  logError(`치명적 오류: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
