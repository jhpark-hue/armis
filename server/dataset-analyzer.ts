import { spawn } from 'child_process';
import * as path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getPythonScriptPath(): string {
  if (process.env.NODE_ENV === 'production') {
    return path.join(process.cwd(), 'server', 'python-analytics.py');
  }
  return path.join(__dirname, 'python-analytics.py');
}

interface ColumnTypeInfo {
  type: 'numeric' | 'categorical' | 'datetime' | 'text';
  unique_count: number;
  null_count: number;
  sample_values: string[];
}

interface DatasetMetadataResult {
  column_types: Record<string, ColumnTypeInfo>;
  recommended_models: string[];
  summary: {
    numeric_columns: string[];
    categorical_columns: string[];
    datetime_columns: string[];
    text_columns: string[];
    total_rows: number;
    total_columns: number;
  };
}

export async function analyzeDatasetMetadataAsync(data: any[]): Promise<DatasetMetadataResult> {
  return new Promise((resolve, reject) => {
    // 시스템 Python 사용 (numpy 충돌 방지)
    const pythonPath = process.env.PYTHON_PATH || 'python3';
    const scriptPath = getPythonScriptPath();

    const pythonProcess = spawn(pythonPath, [scriptPath], { 
      cwd: '/tmp' // 작업 디렉토리 분리
    });

    let stdoutData = '';
    let stderrData = '';

    pythonProcess.stdout.on('data', (data) => {
      stdoutData += data.toString();
    });

    pythonProcess.stderr.on('data', (data) => {
      stderrData += data.toString();
    });

    pythonProcess.on('close', (code) => {
      if (code !== 0) {
        console.error('[DatasetAnalyzer] Python process error:', stderrData);
        reject(new Error(`Python process exited with code ${code}: ${stderrData}`));
        return;
      }

      try {
        const result = JSON.parse(stdoutData);
        if (result.error) {
          reject(new Error(result.error));
        } else {
          resolve(result as DatasetMetadataResult);
        }
      } catch (error) {
        console.error('[DatasetAnalyzer] Failed to parse Python output:', stdoutData);
        reject(error);
      }
    });

    pythonProcess.on('error', (error) => {
      console.error('[DatasetAnalyzer] Failed to spawn Python process:', error);
      reject(error);
    });

    // 입력 데이터 전송
    const inputData = JSON.stringify({
      type: 'dataset_metadata',
      data: data
    });

    // stdin 에러 핸들링 추가
    pythonProcess.stdin.on('error', (error) => {
      console.error('[DatasetAnalyzer] Failed to write to Python stdin:', error);
      // EPIPE 에러는 무시 (프로세스가 이미 종료된 경우)
      if ((error as any).code !== 'EPIPE') {
        reject(error);
      }
    });

    try {
      pythonProcess.stdin.write(inputData, (err) => {
        if (err && (err as any).code !== 'EPIPE') {
          console.error('[DatasetAnalyzer] Write error:', err);
        }
      });
      pythonProcess.stdin.end();
    } catch (error) {
      console.error('[DatasetAnalyzer] Exception during write:', error);
      // stdin 쓰기 실패는 무시하고 프로세스 종료를 기다림
    }
  });
}

export interface AdvancedAnalysisParams {
  type: 'chi_square' | 'anova' | 'difference_in_differences' | 'rfm' | 'clustering' | 'timeseries' | 'differencing';
  data: any[];
  params: Record<string, any>;
}

export async function runAdvancedAnalysis(request: AdvancedAnalysisParams): Promise<any> {
  return new Promise((resolve, reject) => {
    // 시스템 Python 사용 (numpy 충돌 방지)
    const pythonPath = process.env.PYTHON_PATH || 'python3';
    const scriptPath = getPythonScriptPath();

    const pythonProcess = spawn(pythonPath, [scriptPath], {
      cwd: '/tmp' // 작업 디렉토리 분리
    });

    let stdoutData = '';
    let stderrData = '';

    pythonProcess.stdout.on('data', (data) => {
      stdoutData += data.toString();
    });

    pythonProcess.stderr.on('data', (data) => {
      stderrData += data.toString();
    });

    pythonProcess.on('close', (code) => {
      if (code !== 0) {
        console.error('[AdvancedAnalysis] Python process error:', stderrData);
        reject(new Error(`Python process exited with code ${code}: ${stderrData}`));
        return;
      }

      try {
        const result = JSON.parse(stdoutData);
        if (result.error) {
          reject(new Error(result.error));
        } else {
          resolve(result);
        }
      } catch (error) {
        console.error('[AdvancedAnalysis] Failed to parse Python output:', stdoutData);
        reject(error);
      }
    });

    pythonProcess.on('error', (error) => {
      console.error('[AdvancedAnalysis] Failed to spawn Python process:', error);
      reject(error);
    });

    // 입력 데이터 전송
    const inputData = JSON.stringify({
      type: request.type,
      data: request.data,
      ...request.params
    });

    // stdin 에러 핸들링 추가
    pythonProcess.stdin.on('error', (error) => {
      console.error('[AdvancedAnalysis] Failed to write to Python stdin:', error);
      // EPIPE 에러는 무시 (프로세스가 이미 종료된 경우)
      if ((error as any).code !== 'EPIPE') {
        reject(error);
      }
    });

    try {
      pythonProcess.stdin.write(inputData, (err) => {
        if (err && (err as any).code !== 'EPIPE') {
          console.error('[AdvancedAnalysis] Write error:', err);
        }
      });
      pythonProcess.stdin.end();
    } catch (error) {
      console.error('[AdvancedAnalysis] Exception during write:', error);
      // stdin 쓰기 실패는 무시하고 프로세스 종료를 기다림
    }
  });
}
