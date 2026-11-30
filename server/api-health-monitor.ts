/**
 * API 서비스 헬스 체크 모니터링
 * Ollama, Python Stats API 상태 확인
 */

import { isOllamaAvailable } from './ollama-client';
import { checkPythonStatsHealth } from './python-stats-api-client';

export interface ServiceStatus {
  name: string;
  url: string;
  available: boolean;
  version?: string;
  error?: string;
  responseTime?: number;
}

export interface SystemHealth {
  timestamp: string;
  services: ServiceStatus[];
  overallStatus: 'healthy' | 'degraded' | 'offline';
}

/**
 * Ollama 서비스 상태 확인
 */
async function checkOllamaStatus(): Promise<ServiceStatus> {
  const startTime = Date.now();
  const ollamaUrl = process.env.OLLAMA_HOST || 'http://localhost:11434';

  try {
    const available = await isOllamaAvailable();
    const responseTime = Date.now() - startTime;

    return {
      name: 'Ollama AI',
      url: ollamaUrl,
      available,
      responseTime,
      error: available ? undefined : '연결 불가',
    };
  } catch (error: any) {
    return {
      name: 'Ollama AI',
      url: ollamaUrl,
      available: false,
      responseTime: Date.now() - startTime,
      error: error.message || 'Unknown error',
    };
  }
}

/**
 * Python Stats API 상태 확인
 */
async function checkPythonStatsStatus(): Promise<ServiceStatus> {
  const startTime = Date.now();
  const pythonStatsUrl = process.env.PYTHON_STATS_URL || 'http://localhost:8000';

  try {
    const result = await checkPythonStatsHealth();
    const responseTime = Date.now() - startTime;

    return {
      name: 'Python Stats API',
      url: pythonStatsUrl,
      available: result.available,
      version: result.version,
      responseTime,
      error: result.error,
    };
  } catch (error: any) {
    return {
      name: 'Python Stats API',
      url: pythonStatsUrl,
      available: false,
      responseTime: Date.now() - startTime,
      error: error.message || 'Unknown error',
    };
  }
}

/**
 * 전체 시스템 헬스 체크
 */
export async function checkSystemHealth(): Promise<SystemHealth> {
  const [ollamaStatus, pythonStatsStatus] = await Promise.all([
    checkOllamaStatus(),
    checkPythonStatsStatus(),
  ]);

  const services = [ollamaStatus, pythonStatsStatus];
  
  const availableCount = services.filter(s => s.available).length;
  const totalCount = services.length;

  let overallStatus: 'healthy' | 'degraded' | 'offline';
  if (availableCount === totalCount) {
    overallStatus = 'healthy';
  } else if (availableCount > 0) {
    overallStatus = 'degraded';
  } else {
    overallStatus = 'offline';
  }

  return {
    timestamp: new Date().toISOString(),
    services,
    overallStatus,
  };
}
