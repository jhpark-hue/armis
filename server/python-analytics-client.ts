import { spawn } from 'child_process';
import path from 'path';

export interface DifferencingOptions {
  type: 'differencing';
  data: any[];
  date_column: string;
  value_columns: string[];
  order?: number; // 1차 차분, 2차 차분 등
}

export interface ClusteringOptions {
  type: 'clustering';
  data: any[];
  feature_columns: string[];
  method?: 'kmeans' | 'dbscan';
  n_clusters?: number; // kmeans만 해당
}

export interface TimeseriesOptions {
  type: 'timeseries';
  data: any[];
  date_column: string;
  value_column: string;
  window?: number; // 이동평균 윈도우
}

export interface GapFillingOptions {
  type: 'gap_filling';
  data: any[];
  date_column: string;
  value_column: string;
  method?: 'linear' | 'ffill' | 'bfill' | 'nearest';
  freq?: string; // 'D', 'H', 'W', 'ME' 등
}

export type AnalyticsOptions = DifferencingOptions | ClusteringOptions | TimeseriesOptions | GapFillingOptions;

export interface AnalyticsResult {
  type: string;
  error?: string;
  [key: string]: any;
}

/**
 * Python 분석 스크립트 실행 (성능 최적화 버전)
 */
export async function runPythonAnalytics(options: AnalyticsOptions): Promise<AnalyticsResult> {
  return new Promise((resolve, reject) => {
    // 성능 최적화 버전 사용 (벡터화, 병렬 처리, 메모리 최적화)
    const scriptPath = path.join(process.cwd(), 'server', 'python-analytics-optimized.py');
    
    // Python 패키지 경로 설정
    const pythonPackages = path.join(process.cwd(), '.pythonlibs', 'lib', 'python3.12', 'site-packages');
    const envWithPythonPath = {
      ...process.env,
      PYTHONPATH: pythonPackages
    };
    
    // Python 프로세스 실행
    const pythonProcess = spawn('python3', [scriptPath], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: envWithPythonPath
    });

    let stdout = '';
    let stderr = '';

    // 입력 데이터를 stdin으로 전달
    pythonProcess.stdin.write(JSON.stringify(options));
    pythonProcess.stdin.end();

    // stdout 수집
    pythonProcess.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    // stderr 수집
    pythonProcess.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    // 프로세스 종료
    pythonProcess.on('close', (code) => {
      // Always log stderr for debugging
      if (stderr) {
        console.log('[Python Analytics] stderr:', stderr);
      }
      
      if (code !== 0) {
        console.error('[Python Analytics] Error (exit code', code, '):', stderr);
        reject(new Error(`Python process exited with code ${code}: ${stderr}`));
        return;
      }

      try {
        const result = JSON.parse(stdout);
        if (result.error) {
          reject(new Error(result.error));
        } else {
          resolve(result);
        }
      } catch (error) {
        console.error('[Python Analytics] Parse error:', error);
        console.error('[Python Analytics] stdout:', stdout);
        reject(new Error(`Failed to parse Python output: ${error}`));
      }
    });

    pythonProcess.on('error', (error) => {
      console.error('[Python Analytics] Spawn error:', error);
      reject(error);
    });
  });
}

/**
 * 차분법 분석
 */
export async function analyzeDifferencing(
  data: any[],
  dateColumn: string,
  valueColumns: string[],
  order: number = 1
): Promise<AnalyticsResult> {
  return runPythonAnalytics({
    type: 'differencing',
    data,
    date_column: dateColumn,
    value_columns: valueColumns,
    order,
  });
}

/**
 * 군집분석
 */
export async function analyzeClustering(
  data: any[],
  featureColumns: string[],
  method: 'kmeans' | 'dbscan' = 'kmeans',
  nClusters: number = 3
): Promise<AnalyticsResult> {
  return runPythonAnalytics({
    type: 'clustering',
    data,
    feature_columns: featureColumns,
    method,
    n_clusters: nClusters,
  });
}

/**
 * 시계열 분석
 */
export async function analyzeTimeseries(
  data: any[],
  dateColumn: string,
  valueColumn: string,
  window: number = 7
): Promise<AnalyticsResult> {
  return runPythonAnalytics({
    type: 'timeseries',
    data,
    date_column: dateColumn,
    value_column: valueColumn,
    window,
  });
}

/**
 * 시계열 갭 채우기 (선형 보간법)
 */
export async function analyzeGapFilling(
  data: any[],
  dateColumn: string,
  valueColumn: string,
  method: 'linear' | 'ffill' | 'bfill' | 'nearest' = 'linear',
  freq?: string
): Promise<AnalyticsResult> {
  return runPythonAnalytics({
    type: 'gap_filling',
    data,
    date_column: dateColumn,
    value_column: valueColumn,
    method,
    freq,
  });
}
