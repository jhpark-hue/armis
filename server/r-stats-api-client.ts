/**
 * R Statistics API Client for Node.js
 * Communicates with R Plumber API server for advanced statistical analysis
 * 
 * Supported Analysis Types:
 * - Time Series (ARIMA, Decomposition, Forecasting, Seasonal)
 * - Bayesian Statistics (Regression, Inference, Posterior)
 * - Visualization (ggplot2-based charts)
 * - Machine Learning (Random Forest, XGBoost, Feature Importance)
 */

const R_API_BASE_URL = process.env.R_STATS_API_URL || 'http://localhost:8787';
const R_API_TIMEOUT = 60000; // 60 seconds for complex analyses

interface RApiResponse<T = any> {
  success: boolean;
  analysis_type?: string;
  result?: T;
  error?: string;
  image_base64?: string;
}

interface TimeSeriesData {
  data: Record<string, any>[];
  date_column: string;
  value_column: string;
}

interface ArimaOptions extends TimeSeriesData {
  order?: [number, number, number];
  seasonal?: boolean;
  forecast_periods?: number;
}

interface DecompositionOptions extends TimeSeriesData {
  frequency?: number;
  type?: 'additive' | 'multiplicative';
}

interface ForecastOptions extends TimeSeriesData {
  method?: 'arima' | 'ets' | 'holt-winters' | 'theta' | 'naive' | 'snaive';
  periods?: number;
  confidence?: number;
}

interface BayesianRegressionOptions {
  data: Record<string, any>[];
  target: string;
  predictors?: string[];
  iterations?: number;
  chains?: number;
}

interface VisualizationOptions {
  data: Record<string, any>[];
  plot_type: 'scatter' | 'line' | 'bar' | 'box' | 'histogram' | 'density' | 'violin' | 'area';
  x: string;
  y?: string;
  color?: string;
  facet?: string;
  title?: string;
  theme?: 'minimal' | 'classic' | 'bw' | 'dark' | 'light';
}

interface RandomForestOptions {
  data: Record<string, any>[];
  target: string;
  predictors?: string[];
  n_trees?: number;
  mtry?: number;
  task?: 'classification' | 'regression';
  test_split?: number;
}

interface XGBoostOptions {
  data: Record<string, any>[];
  target: string;
  predictors?: string[];
  task?: 'classification' | 'regression';
  nrounds?: number;
  max_depth?: number;
  eta?: number;
  early_stopping?: number;
  test_split?: number;
}

class RStatsApiClient {
  private baseUrl: string;
  private timeout: number;
  private isAvailable: boolean | null = null;
  private lastHealthCheck: number = 0;
  private healthCheckInterval: number = 30000; // 30 seconds

  constructor(baseUrl: string = R_API_BASE_URL, timeout: number = R_API_TIMEOUT) {
    this.baseUrl = baseUrl;
    this.timeout = timeout;
  }

  /**
   * Check if R API server is available
   */
  async checkHealth(): Promise<boolean> {
    const now = Date.now();
    
    // Use cached result if recent
    if (this.isAvailable !== null && (now - this.lastHealthCheck) < this.healthCheckInterval) {
      return this.isAvailable;
    }

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);

      const response = await fetch(`${this.baseUrl}/health`, {
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      this.isAvailable = response.ok;
      this.lastHealthCheck = now;

      if (response.ok) {
        const data = await response.json();
        console.log(`[R API] Health check passed: ${data.service} v${data.version}`);
      }

      return this.isAvailable;
    } catch (error) {
      console.log(`[R API] Server not available: ${error instanceof Error ? error.message : 'Unknown error'}`);
      this.isAvailable = false;
      this.lastHealthCheck = now;
      return false;
    }
  }

  /**
   * Make API request to R server
   */
  private async request<T>(endpoint: string, body: any): Promise<RApiResponse<T>> {
    const available = await this.checkHealth();
    
    if (!available) {
      return {
        success: false,
        error: 'R API server is not available. Please ensure R server is running on port 8787.'
      };
    }

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), this.timeout);

      const response = await fetch(`${this.baseUrl}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body),
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorText = await response.text();
        return {
          success: false,
          error: `R API error (${response.status}): ${errorText}`
        };
      }

      const data = await response.json();
      return data;
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        return {
          success: false,
          error: 'R API request timed out'
        };
      }
      return {
        success: false,
        error: `R API request failed: ${error instanceof Error ? error.message : 'Unknown error'}`
      };
    }
  }

  // ==================== TIME SERIES ====================

  /**
   * ARIMA Time Series Analysis
   */
  async arimaAnalysis(options: ArimaOptions): Promise<RApiResponse> {
    return this.request('/api/r/timeseries/arima', {
      data: options.data,
      date_column: options.date_column,
      value_column: options.value_column,
      order: options.order,
      seasonal: options.seasonal ?? false,
      forecast_periods: options.forecast_periods ?? 12
    });
  }

  /**
   * Time Series Decomposition
   */
  async decomposition(options: DecompositionOptions): Promise<RApiResponse> {
    return this.request('/api/r/timeseries/decomposition', {
      data: options.data,
      date_column: options.date_column,
      value_column: options.value_column,
      frequency: options.frequency ?? 12,
      type: options.type ?? 'additive'
    });
  }

  /**
   * Time Series Forecast
   */
  async forecast(options: ForecastOptions): Promise<RApiResponse> {
    return this.request('/api/r/timeseries/forecast', {
      data: options.data,
      date_column: options.date_column,
      value_column: options.value_column,
      method: options.method ?? 'arima',
      periods: options.periods ?? 12,
      confidence: options.confidence ?? 0.95
    });
  }

  /**
   * Seasonal Pattern Analysis
   */
  async seasonalAnalysis(options: TimeSeriesData & { frequency?: number }): Promise<RApiResponse> {
    return this.request('/api/r/timeseries/seasonal', {
      data: options.data,
      date_column: options.date_column,
      value_column: options.value_column,
      frequency: options.frequency ?? 12
    });
  }

  // ==================== BAYESIAN STATISTICS ====================

  /**
   * Bayesian Linear Regression
   */
  async bayesianRegression(options: BayesianRegressionOptions): Promise<RApiResponse> {
    return this.request('/api/r/bayesian/regression', {
      data: options.data,
      target: options.target,
      predictors: options.predictors,
      iterations: options.iterations ?? 2000,
      chains: options.chains ?? 4
    });
  }

  /**
   * Bayesian Parameter Inference
   */
  async bayesianInference(options: {
    data: Record<string, any>[];
    parameter?: 'mean' | 'proportion' | 'variance';
    prior_type?: 'normal' | 'beta' | 'gamma';
    prior_params?: Record<string, number>;
  }): Promise<RApiResponse> {
    return this.request('/api/r/bayesian/inference', {
      data: options.data,
      parameter: options.parameter ?? 'mean',
      prior_type: options.prior_type ?? 'normal',
      prior_params: options.prior_params
    });
  }

  /**
   * Posterior Distribution Analysis
   */
  async posteriorAnalysis(options: {
    samples: number[];
    credible_interval?: number;
  }): Promise<RApiResponse> {
    return this.request('/api/r/bayesian/posterior', {
      samples: options.samples,
      credible_interval: options.credible_interval ?? 0.95
    });
  }

  // ==================== VISUALIZATION ====================

  /**
   * Create ggplot2 Visualization (returns base64 image)
   */
  async createPlot(options: VisualizationOptions): Promise<RApiResponse> {
    return this.request('/api/r/viz/plot-json', {
      data: options.data,
      plot_type: options.plot_type,
      x: options.x,
      y: options.y,
      color: options.color,
      facet: options.facet,
      title: options.title ?? '',
      theme: options.theme ?? 'minimal'
    });
  }

  /**
   * Create Heatmap
   */
  async createHeatmap(options: {
    data: Record<string, any>[];
    x: string;
    y: string;
    fill: string;
    title?: string;
  }): Promise<RApiResponse> {
    return this.request('/api/r/viz/heatmap', {
      data: options.data,
      x: options.x,
      y: options.y,
      fill: options.fill,
      title: options.title ?? 'Heatmap'
    });
  }

  /**
   * Create Distribution Plot
   */
  async createDistributionPlot(options: {
    data: Record<string, any>[];
    variable: string;
    bins?: number;
    show_density?: boolean;
    title?: string;
  }): Promise<RApiResponse> {
    return this.request('/api/r/viz/distribution', {
      data: options.data,
      variable: options.variable,
      bins: options.bins ?? 30,
      show_density: options.show_density ?? true,
      title: options.title ?? 'Distribution'
    });
  }

  /**
   * Create Correlation Matrix Plot
   */
  async createCorrelationPlot(options: {
    data: Record<string, any>[];
    method?: 'pearson' | 'spearman' | 'kendall';
    title?: string;
  }): Promise<RApiResponse> {
    return this.request('/api/r/viz/correlation', {
      data: options.data,
      method: options.method ?? 'pearson',
      title: options.title ?? 'Correlation Matrix'
    });
  }

  // ==================== MACHINE LEARNING ====================

  /**
   * Random Forest Analysis
   */
  async randomForest(options: RandomForestOptions): Promise<RApiResponse> {
    return this.request('/api/r/ml/random-forest', {
      data: options.data,
      target: options.target,
      predictors: options.predictors,
      n_trees: options.n_trees ?? 500,
      mtry: options.mtry,
      task: options.task ?? 'classification',
      test_split: options.test_split ?? 0.2
    });
  }

  /**
   * XGBoost Analysis
   */
  async xgboost(options: XGBoostOptions): Promise<RApiResponse> {
    return this.request('/api/r/ml/xgboost', {
      data: options.data,
      target: options.target,
      predictors: options.predictors,
      task: options.task ?? 'classification',
      nrounds: options.nrounds ?? 100,
      max_depth: options.max_depth ?? 6,
      eta: options.eta ?? 0.3,
      early_stopping: options.early_stopping ?? 10,
      test_split: options.test_split ?? 0.2
    });
  }

  /**
   * Feature Importance Analysis
   */
  async featureImportance(options: {
    data: Record<string, any>[];
    target: string;
    method?: 'random_forest' | 'xgboost' | 'permutation';
    n_trees?: number;
  }): Promise<RApiResponse> {
    return this.request('/api/r/ml/feature-importance', {
      data: options.data,
      target: options.target,
      method: options.method ?? 'random_forest',
      n_trees: options.n_trees ?? 100
    });
  }

  /**
   * Ensemble Analysis (multiple methods)
   */
  async ensembleAnalysis(options: {
    data: Record<string, any>[];
    target: string;
    analysis_types: ('random_forest' | 'xgboost' | 'bayesian')[];
  }): Promise<RApiResponse> {
    return this.request('/api/r/ensemble/analyze', {
      data: options.data,
      target: options.target,
      analysis_types: options.analysis_types
    });
  }

  // ==================== UTILITY ====================

  /**
   * Get list of available endpoints
   */
  async getEndpoints(): Promise<RApiResponse> {
    try {
      const response = await fetch(`${this.baseUrl}/endpoints`);
      if (response.ok) {
        return await response.json();
      }
      return { success: false, error: 'Failed to fetch endpoints' };
    } catch (error) {
      return { success: false, error: 'R API not available' };
    }
  }
  
  /**
   * Execute custom user-defined R code
   * Note: This requires the R server to support dynamic code execution
   * For security, the code is executed in a sandboxed environment
   */
  async customAnalysis(options: {
    code: string;
    data: Record<string, any>[];
    parameters?: Record<string, any>;
  }): Promise<RApiResponse> {
    return this.request('/api/r/custom/execute', {
      code: options.code,
      data: options.data,
      parameters: options.parameters || {}
    });
  }
}

// Export singleton instance
export const rStatsApi = new RStatsApiClient();

// Export class for custom instances
export { RStatsApiClient };

// Export types
export type {
  RApiResponse,
  TimeSeriesData,
  ArimaOptions,
  DecompositionOptions,
  ForecastOptions,
  BayesianRegressionOptions,
  VisualizationOptions,
  RandomForestOptions,
  XGBoostOptions
};

/**
 * Fallback to Python statistics API when R is unavailable
 * Returns null if Python should handle the analysis, or the R result if successful
 */
export async function analyzeWithFallback(
  analysisType: string,
  data: Record<string, any>[],
  options: Record<string, any> = {}
): Promise<RApiResponse | null> {
  const rAvailable = await rStatsApi.checkHealth();
  
  if (!rAvailable) {
    console.log('[R-Python Fallback] R API not available, delegating to Python');
    return null; // Signal caller to use Python
  }
  
  const lowerType = analysisType.toLowerCase();
  
  try {
    // Try R analysis based on type
    if (lowerType.includes('xgboost') || lowerType.includes('xgb')) {
      return await rStatsApi.xgboost({
        data,
        target: options.target,
        predictors: options.predictors,
        task: options.task || 'classification'
      });
    }
    
    if (lowerType.includes('random_forest') || lowerType.includes('랜덤') || lowerType.includes('포레스트')) {
      return await rStatsApi.randomForest({
        data,
        target: options.target,
        predictors: options.predictors,
        task: options.task || 'classification'
      });
    }
    
    if (lowerType.includes('arima') || lowerType.includes('시계열')) {
      return await rStatsApi.arimaAnalysis({
        data,
        date_column: options.date_column,
        value_column: options.value_column,
        forecast_periods: options.forecast_periods || 12
      });
    }
    
    if (lowerType.includes('bayesian') || lowerType.includes('베이지안')) {
      return await rStatsApi.bayesianRegression({
        data,
        target: options.target,
        predictors: options.predictors
      });
    }
    
    // Unknown type - let Python handle it
    return null;
  } catch (error) {
    console.error('[R-Python Fallback] R analysis failed:', error);
    return null; // Signal caller to use Python as fallback
  }
}

/**
 * Validate required fields for R analysis requests
 */
export function validateRAnalysisRequest(body: any, requiredFields: string[]): { valid: boolean; error?: string } {
  if (!body || typeof body !== 'object') {
    return { valid: false, error: 'Request body is required' };
  }
  
  const missing = requiredFields.filter(field => !(field in body) || body[field] === undefined || body[field] === null);
  
  if (missing.length > 0) {
    return { valid: false, error: `Missing required fields: ${missing.join(', ')}` };
  }
  
  // Validate data array
  if ('data' in body) {
    if (!Array.isArray(body.data)) {
      return { valid: false, error: 'data must be an array' };
    }
    if (body.data.length === 0) {
      return { valid: false, error: 'data array cannot be empty' };
    }
  }
  
  return { valid: true };
}

// Helper function to detect if query should use R analysis
export function shouldUseRAnalysis(query: string): { useR: boolean; analysisType: string | null } {
  const lowerQuery = query.toLowerCase();
  
  // Time Series patterns
  const timeSeriesPatterns = [
    '시계열', 'arima', '예측', 'forecast', '계절성', 'seasonal',
    '추세', 'trend', '분해', 'decomposition', 'ets', 'holt-winters'
  ];
  
  // Bayesian patterns
  const bayesianPatterns = [
    '베이지안', 'bayesian', '사후분포', 'posterior', '사전분포', 'prior',
    'mcmc', '깁스', 'gibbs', '신뢰구간', 'credible'
  ];
  
  // Random Forest patterns
  const rfPatterns = [
    '랜덤 포레스트', 'random forest', '랜덤포레스트', 'rf 분석',
    '앙상블', 'ensemble', '배깅', 'bagging'
  ];
  
  // XGBoost patterns
  const xgbPatterns = [
    'xgboost', 'xgb', '그래디언트 부스팅', 'gradient boosting',
    '부스팅', 'boosting'
  ];
  
  // ggplot2 patterns
  const vizPatterns = [
    'ggplot', '시각화', 'visualization', 'viz', '그래프', 'graph',
    '플롯', 'plot', '차트', 'chart', '히트맵', 'heatmap'
  ];
  
  if (timeSeriesPatterns.some(p => lowerQuery.includes(p))) {
    return { useR: true, analysisType: 'time_series' };
  }
  
  if (bayesianPatterns.some(p => lowerQuery.includes(p))) {
    return { useR: true, analysisType: 'bayesian' };
  }
  
  if (rfPatterns.some(p => lowerQuery.includes(p))) {
    return { useR: true, analysisType: 'random_forest' };
  }
  
  if (xgbPatterns.some(p => lowerQuery.includes(p))) {
    return { useR: true, analysisType: 'xgboost' };
  }
  
  if (vizPatterns.some(p => lowerQuery.includes(p))) {
    return { useR: true, analysisType: 'visualization' };
  }
  
  return { useR: false, analysisType: null };
}
