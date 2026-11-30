import { useCallback, useRef } from "react";
import { useAnalysisProgress } from "@/contexts/analysis-progress-context";
import { apiRequest } from "@/lib/queryClient";

type AnalysisType = 
  | "timeseries" 
  | "clustering" 
  | "differencing"
  | "arima"
  | "regression"
  | "anova"
  | "correlation"
  | "ttest"
  | "chi_square"
  | "forecast";

interface AnalysisConfig {
  title: string;
  estimatedDuration: number;
}

const ANALYSIS_CONFIGS: Record<AnalysisType, AnalysisConfig> = {
  timeseries: { title: "시계열 분석", estimatedDuration: 30000 },
  clustering: { title: "군집 분석", estimatedDuration: 20000 },
  differencing: { title: "차분법 분석", estimatedDuration: 15000 },
  arima: { title: "ARIMA 모형 분석", estimatedDuration: 45000 },
  regression: { title: "회귀 분석", estimatedDuration: 20000 },
  anova: { title: "ANOVA 분석", estimatedDuration: 15000 },
  correlation: { title: "상관관계 분석", estimatedDuration: 10000 },
  ttest: { title: "T-검정 분석", estimatedDuration: 10000 },
  chi_square: { title: "카이제곱 검정", estimatedDuration: 10000 },
  forecast: { title: "예측 분석", estimatedDuration: 40000 },
};

export function useAnalysisExecution() {
  const { addTask, updateTask, completeTask, failTask } = useAnalysisProgress();
  const progressIntervalsRef = useRef<Map<string, NodeJS.Timeout>>(new Map());

  const simulateProgress = useCallback((taskId: string, duration: number) => {
    const startTime = Date.now();
    const interval = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const progress = Math.min(Math.floor((elapsed / duration) * 95), 95);
      updateTask(taskId, { progress });
      
      if (progress >= 95) {
        clearInterval(interval);
        progressIntervalsRef.current.delete(taskId);
      }
    }, 500);
    
    progressIntervalsRef.current.set(taskId, interval);
  }, [updateTask]);

  const stopProgressSimulation = useCallback((taskId: string) => {
    const interval = progressIntervalsRef.current.get(taskId);
    if (interval) {
      clearInterval(interval);
      progressIntervalsRef.current.delete(taskId);
    }
  }, []);

  const executeAnalysis = useCallback(async <T = any>(
    analysisType: AnalysisType | string,
    endpoint: string,
    params: Record<string, any>
  ): Promise<{ success: boolean; data?: T; error?: string; taskId: string }> => {
    const config = ANALYSIS_CONFIGS[analysisType as AnalysisType] || {
      title: `${analysisType} 분석`,
      estimatedDuration: 20000
    };

    const taskId = addTask({
      type: analysisType,
      title: config.title,
    });

    simulateProgress(taskId, config.estimatedDuration);

    try {
      const response = await apiRequest(endpoint, {
        method: 'POST',
        body: JSON.stringify(params),
      });

      stopProgressSimulation(taskId);
      completeTask(taskId, response);

      return { success: true, data: response as T, taskId };
    } catch (error: any) {
      stopProgressSimulation(taskId);
      const errorMessage = error.message || "분석 중 오류가 발생했습니다.";
      failTask(taskId, errorMessage);

      return { success: false, error: errorMessage, taskId };
    }
  }, [addTask, simulateProgress, stopProgressSimulation, completeTask, failTask]);

  const executeAdvancedAnalytics = useCallback(async (
    datasetId: string,
    analysisType: AnalysisType | string,
    options: Record<string, any>
  ) => {
    return executeAnalysis(
      analysisType,
      '/api/advanced-analytics',
      { datasetId, analysisType, options }
    );
  }, [executeAnalysis]);

  const executeRModuleAnalysis = useCallback(async (
    moduleId: string,
    datasetId: string,
    adminApiKey: string
  ) => {
    const taskId = addTask({
      type: "r_module",
      title: "R 모듈 실행",
    });

    simulateProgress(taskId, 60000);

    try {
      const response = await fetch(`/api/admin/r-modules/${moduleId}/execute`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Api-Key': adminApiKey,
        },
        body: JSON.stringify({ datasetId }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || "R 모듈 실행 실패");
      }

      const data = await response.json();
      stopProgressSimulation(taskId);
      completeTask(taskId, data);

      return { success: true, data, taskId };
    } catch (error: any) {
      stopProgressSimulation(taskId);
      const errorMessage = error.message || "R 모듈 실행 중 오류가 발생했습니다.";
      failTask(taskId, errorMessage);

      return { success: false, error: errorMessage, taskId };
    }
  }, [addTask, simulateProgress, stopProgressSimulation, completeTask, failTask]);

  return {
    executeAnalysis,
    executeAdvancedAnalytics,
    executeRModuleAnalysis,
  };
}
