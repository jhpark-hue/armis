export interface DifferencingResult {
  type: 'differencing';
  order: number;
  columns: Record<string, {
    mean_diff: number;
    std_diff: number;
    min_diff: number;
    max_diff: number;
  }>;
  data: any[];
}

export interface ClusteringResult {
  type: 'clustering';
  method: 'kmeans' | 'dbscan';
  n_clusters: number;
  features: string[];
  cluster_centers?: Array<Record<string, number>>;
  cluster_statistics: Array<{
    cluster_id: number;
    count: number;
    [key: string]: number;
  }>;
  sample_data: any[];
  n_noise?: number;
}

export interface TimeseriesResult {
  type: 'timeseries';
  date_column: string;
  value_column: string;
  window: number;
  statistics: {
    mean: number;
    std: number;
    min: number;
    max: number;
    trend_slope: number;
    trend_r_squared: number;
  };
  data: any[];
}

export interface GapFillingResult {
  type: 'gap_filling';
  method: string;
  frequency: string;
  original_count: number;
  filled_count: number;
  gaps_detected: number;
  gaps_filled: number;
  date_column: string;
  value_column: string;
  data: Array<{
    [key: string]: any;
    is_interpolated: boolean;
  }>;
  summary: {
    original_rows: number;
    total_rows_after_fill: number;
    interpolated_rows: number;
    fill_percentage: number;
  };
}

export type AnalyticsResult = DifferencingResult | ClusteringResult | TimeseriesResult | GapFillingResult;

export function formatNumber(num: number, decimals = 2): string {
  return num.toLocaleString('ko-KR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  });
}

export function formatPercent(num: number): string {
  return `${(num * 100).toFixed(1)}%`;
}
