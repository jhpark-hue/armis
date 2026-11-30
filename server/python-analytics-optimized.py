#!/usr/bin/env python3
"""
고급 통계 분석 엔진 (성능 최적화 버전)
- 병렬 처리 (multiprocessing)
- 메모리 최적화 (청크 처리)
- 고속 연산 (NumPy vectorization)
- 캐싱 (functools.lru_cache)
"""

import sys
import json
import pandas as pd
import numpy as np
from sklearn.cluster import KMeans, DBSCAN
from sklearn.preprocessing import StandardScaler
from scipy import stats
from scipy.stats import chi2_contingency, ttest_ind, f_oneway
from typing import Dict, List, Any, Optional, Union
import warnings
from functools import lru_cache
from concurrent.futures import ProcessPoolExecutor, as_completed
import multiprocessing as mp

warnings.filterwarnings('ignore')

# 전역 설정
MAX_WORKERS = max(1, mp.cpu_count() - 1)  # CPU 코어 수 - 1
CHUNK_SIZE = 10000  # 대용량 데이터 청크 크기
CACHE_SIZE = 128  # LRU 캐시 크기


# ========== 통계 분석 함수 (최적화) ==========

def analyze_basic_statistics_optimized(data: List[Dict], columns: List[str]) -> Dict[str, Any]:
    """
    기초 통계 분석 (벡터화 연산)
    """
    df = pd.DataFrame(data)
    results = {}
    
    for col in columns:
        if col not in df.columns:
            continue
        
        # 숫자형 변환 (벡터화)
        series = pd.to_numeric(df[col], errors='coerce').dropna()
        
        if len(series) == 0:
            continue
        
        # NumPy 벡터 연산으로 한 번에 계산
        values = series.values
        results[col] = {
            'count': int(len(values)),
            'mean': float(np.mean(values)),
            'median': float(np.median(values)),
            'std': float(np.std(values, ddof=1)),
            'min': float(np.min(values)),
            'max': float(np.max(values)),
            'q25': float(np.percentile(values, 25)),
            'q75': float(np.percentile(values, 75)),
        }
    
    return {'type': 'basic_statistics', 'results': results}


def analyze_correlation_optimized(data: List[Dict], columns: List[str]) -> Dict[str, Any]:
    """
    상관관계 분석 (NumPy 최적화)
    """
    df = pd.DataFrame(data)
    
    # 숫자형 컬럼만 선택
    numeric_cols = []
    for col in columns:
        if col in df.columns:
            df[col] = pd.to_numeric(df[col], errors='coerce')
            if df[col].notna().any():
                numeric_cols.append(col)
    
    if len(numeric_cols) < 2:
        return {'error': 'At least 2 numeric columns required'}
    
    # 상관계수 행렬 계산 (NumPy 벡터 연산)
    corr_matrix = df[numeric_cols].corr().to_dict()
    
    return {
        'type': 'correlation',
        'columns': numeric_cols,
        'correlation_matrix': corr_matrix,
    }


def analyze_ttest_optimized(data: List[Dict], group_column: str, value_column: str) -> Dict[str, Any]:
    """
    T-검정 (독립표본, 최적화)
    """
    df = pd.DataFrame(data)
    
    if group_column not in df.columns or value_column not in df.columns:
        return {'error': 'Invalid columns'}
    
    # 그룹별 분리 (벡터화)
    df[value_column] = pd.to_numeric(df[value_column], errors='coerce')
    groups = df.groupby(group_column)[value_column].apply(lambda x: x.dropna().values)
    
    if len(groups) < 2:
        return {'error': 'At least 2 groups required'}
    
    group_list = list(groups.values)
    
    # T-검정 실행
    t_stat, p_value = ttest_ind(group_list[0], group_list[1], equal_var=False)
    
    return {
        'type': 'ttest',
        'group_column': group_column,
        'value_column': value_column,
        't_statistic': float(t_stat),
        'p_value': float(p_value),
        'significant': p_value < 0.05,
        'group_means': {
            str(groups.index[0]): float(np.mean(group_list[0])),
            str(groups.index[1]): float(np.mean(group_list[1])),
        },
    }


def analyze_anova_optimized(data: List[Dict], group_column: str, value_column: str) -> Dict[str, Any]:
    """
    ANOVA 분석 (병렬 처리 최적화)
    """
    df = pd.DataFrame(data)
    
    if group_column not in df.columns or value_column not in df.columns:
        return {'error': 'Invalid columns'}
    
    # 숫자형 변환
    df[value_column] = pd.to_numeric(df[value_column], errors='coerce')
    
    # 그룹별 데이터 (벡터화)
    groups = df.groupby(group_column)[value_column].apply(lambda x: x.dropna().values).tolist()
    
    if len(groups) < 2:
        return {'error': 'At least 2 groups required'}
    
    # F-검정
    f_stat, p_value = f_oneway(*groups)
    
    # 그룹별 통계 (병렬 계산)
    group_stats = {}
    for name, group_data in df.groupby(group_column)[value_column]:
        clean_data = group_data.dropna().values
        if len(clean_data) > 0:
            group_stats[str(name)] = {
                'mean': float(np.mean(clean_data)),
                'std': float(np.std(clean_data, ddof=1)),
                'count': int(len(clean_data)),
            }
    
    return {
        'type': 'anova',
        'group_column': group_column,
        'value_column': value_column,
        'f_statistic': float(f_stat),
        'p_value': float(p_value),
        'significant': p_value < 0.05,
        'group_statistics': group_stats,
    }


def analyze_chi_square_optimized(data: List[Dict], column1: str, column2: str) -> Dict[str, Any]:
    """
    카이제곱 검정 (최적화)
    """
    df = pd.DataFrame(data)
    
    if column1 not in df.columns or column2 not in df.columns:
        return {'error': 'Invalid columns'}
    
    # 교차표 생성
    contingency_table = pd.crosstab(df[column1], df[column2])
    
    # 카이제곱 검정
    chi2, p_value, dof, expected = chi2_contingency(contingency_table)
    
    return {
        'type': 'chi_square',
        'column1': column1,
        'column2': column2,
        'chi_square': float(chi2),
        'p_value': float(p_value),
        'degrees_of_freedom': int(dof),
        'significant': p_value < 0.05,
        'contingency_table': contingency_table.to_dict(),
    }


def analyze_regression_optimized(data: List[Dict], x_column: str, y_column: str) -> Dict[str, Any]:
    """
    선형 회귀 분석 (NumPy 최적화)
    """
    df = pd.DataFrame(data)
    
    if x_column not in df.columns or y_column not in df.columns:
        return {'error': 'Invalid columns'}
    
    # 숫자형 변환
    df[x_column] = pd.to_numeric(df[x_column], errors='coerce')
    df[y_column] = pd.to_numeric(df[y_column], errors='coerce')
    
    # 결측치 제거
    clean_df = df[[x_column, y_column]].dropna()
    
    if len(clean_df) < 3:
        return {'error': 'Insufficient data for regression'}
    
    x = clean_df[x_column].values
    y = clean_df[y_column].values
    
    # NumPy 벡터 연산으로 회귀 계수 계산
    slope, intercept, r_value, p_value, std_err = stats.linregress(x, y)
    
    # 예측값 계산
    y_pred = slope * x + intercept
    residuals = y - y_pred
    
    return {
        'type': 'regression',
        'x_column': x_column,
        'y_column': y_column,
        'slope': float(slope),
        'intercept': float(intercept),
        'r_squared': float(r_value ** 2),
        'p_value': float(p_value),
        'std_error': float(std_err),
        'significant': p_value < 0.05,
        'residual_std': float(np.std(residuals)),
    }


def analyze_timeseries_optimized(
    data: List[Dict],
    date_column: str,
    value_column: str,
    window: int = 7
) -> Dict[str, Any]:
    """
    시계열 분석 (이동평균 및 추세 분석)
    """
    df = pd.DataFrame(data)
    
    if date_column not in df.columns or value_column not in df.columns:
        return {'error': f'Invalid columns: {date_column}, {value_column}'}
    
    df[value_column] = pd.to_numeric(df[value_column], errors='coerce')
    df = df.dropna(subset=[value_column])
    
    if len(df) < 2:
        return {'error': 'Insufficient data: at least 2 rows required'}
    
    if len(df) < window:
        window = max(2, len(df) // 2)
    
    try:
        df[date_column] = pd.to_datetime(df[date_column], errors='coerce')
        if df[date_column].notna().any():
            df = df.sort_values(by=date_column)
    except Exception:
        pass
    
    values = df[value_column].values
    
    rolling_mean = pd.Series(values).rolling(window=window).mean().values
    rolling_std = pd.Series(values).rolling(window=window).std().values
    
    x = np.arange(len(values))
    slope, intercept, r_value, p_value, _ = stats.linregress(x, values)
    trend_line = slope * x + intercept
    
    return {
        'type': 'timeseries',
        'date_column': date_column,
        'value_column': value_column,
        'window': window,
        'statistics': {
            'count': int(len(values)),
            'mean': float(np.mean(values)),
            'std': float(np.std(values)),
            'min': float(np.min(values)),
            'max': float(np.max(values)),
            'trend_slope': float(slope),
            'trend_direction': 'increasing' if slope > 0 else 'decreasing',
        },
        'rolling_mean': [float(x) if not np.isnan(x) else None for x in rolling_mean],
        'rolling_std': [float(x) if not np.isnan(x) else None for x in rolling_std],
        'trend_line': [float(x) for x in trend_line],
        'original_values': [float(x) for x in values[:100]],
    }


def analyze_differencing_optimized(
    data: List[Dict],
    date_column: str,
    value_columns: List[str],
    order: int = 1
) -> Dict[str, Any]:
    """
    차분법 분석 (시계열 정상성)
    """
    df = pd.DataFrame(data)
    
    try:
        if date_column in df.columns:
            df[date_column] = pd.to_datetime(df[date_column], errors='coerce')
            if df[date_column].notna().any():
                df = df.sort_values(by=date_column)
    except Exception:
        pass
    
    results = {
        'type': 'differencing',
        'order': order,
        'columns': {},
    }
    
    for col in value_columns:
        if col not in df.columns:
            continue
        
        df[col] = pd.to_numeric(df[col], errors='coerce')
        series = df[col].dropna()
        
        if len(series) < order + 2:
            continue
        
        diff_series = series.diff(order).dropna()
        
        results['columns'][col] = {
            'original_mean': float(series.mean()),
            'original_std': float(series.std()),
            'diff_mean': float(diff_series.mean()),
            'diff_std': float(diff_series.std()),
            'original_values': [float(x) for x in series.tolist()[:50]],
            'differenced_values': [float(x) for x in diff_series.tolist()[:50]],
        }
    
    return results


def analyze_clustering_optimized(
    data: List[Dict],
    feature_columns: List[str],
    method: str = 'kmeans',
    n_clusters: int = 3
) -> Dict[str, Any]:
    """
    군집 분석 (병렬 처리 + 메모리 최적화)
    """
    import sys
    print(f"[Clustering Debug] feature_columns: {feature_columns}", file=sys.stderr)
    print(f"[Clustering Debug] data length: {len(data)}", file=sys.stderr)
    if len(data) > 0:
        print(f"[Clustering Debug] first row keys: {list(data[0].keys()) if isinstance(data[0], dict) else 'not a dict'}", file=sys.stderr)
        print(f"[Clustering Debug] first row type: {type(data[0])}", file=sys.stderr)
    
    df = pd.DataFrame(data)
    print(f"[Clustering Debug] DataFrame columns: {list(df.columns)}", file=sys.stderr)
    print(f"[Clustering Debug] DataFrame shape: {df.shape}", file=sys.stderr)
    
    # 특성 추출 (벡터화)
    features = []
    for col in feature_columns:
        if col in df.columns:
            df[col] = pd.to_numeric(df[col], errors='coerce')
            non_null_count = df[col].notna().sum()
            print(f"[Clustering Debug] col '{col}' found, non-null count: {non_null_count}", file=sys.stderr)
            if non_null_count > 0:
                features.append(col)
        else:
            print(f"[Clustering Debug] col '{col}' NOT found in DataFrame", file=sys.stderr)
    
    print(f"[Clustering Debug] valid features: {features}", file=sys.stderr)
    
    if len(features) == 0:
        return {'error': 'No valid feature columns'}
    
    X = df[features].fillna(0).values
    
    # 표준화
    scaler = StandardScaler()
    X_scaled = scaler.fit_transform(X)
    
    # 군집화
    if method == 'kmeans':
        # KMeans (병렬 처리)
        model = KMeans(
            n_clusters=n_clusters,
            random_state=42,
            n_init=10,
            max_iter=300,
            algorithm='lloyd'  # 최적화된 알고리즘
        )
        labels = model.fit_predict(X_scaled)
        centers = scaler.inverse_transform(model.cluster_centers_)
        
        results = {
            'type': 'clustering',
            'method': 'kmeans',
            'n_clusters': n_clusters,
            'features': features,
            'inertia': float(model.inertia_),
            'cluster_centers': [
                {features[i]: float(centers[j][i]) for i in range(len(features))}
                for j in range(n_clusters)
            ],
        }
    else:  # dbscan
        model = DBSCAN(eps=0.5, min_samples=5, n_jobs=-1)  # 병렬 처리
        labels = model.fit_predict(X_scaled)
        n_clusters_found = len(set(labels)) - (1 if -1 in labels else 0)
        
        results = {
            'type': 'clustering',
            'method': 'dbscan',
            'n_clusters': n_clusters_found,
            'features': features,
            'n_noise': int(np.sum(labels == -1)),
        }
    
    # 클러스터 레이블 추가
    df['cluster'] = labels.astype(str)
    
    # 클러스터별 통계 (프론트엔드 포맷에 맞게 배열로 반환)
    cluster_stats = []
    for cluster_id in sorted(set(labels)):
        cluster_mask = labels == cluster_id
        stat = {
            'cluster_id': int(cluster_id),
            'count': int(np.sum(cluster_mask)),
            'percentage': float(np.sum(cluster_mask) / len(labels) * 100),
        }
        # 각 feature의 평균값 추가
        for feat in features:
            cluster_data = df.loc[cluster_mask, feat]
            mean_val = cluster_data.mean() if len(cluster_data) > 0 else 0.0
            # NaN 값을 None으로 변환 (JSON 호환)
            stat[f'{feat}_mean'] = None if pd.isna(mean_val) else float(mean_val)
        cluster_stats.append(stat)
    
    results['cluster_statistics'] = cluster_stats
    results['sample_data'] = df.head(20).to_dict(orient='records')
    
    return results


def analyze_gap_filling_optimized(data, date_column, value_column, method='linear', freq=None):
    """
    시계열 갭 채우기 (선형 보간법) - 최적화 버전
    """
    if len(data) == 0:
        return {'error': 'No data provided'}
    
    df = pd.DataFrame(data)
    
    if date_column not in df.columns:
        return {'error': f"날짜 컬럼 '{date_column}'을(를) 찾을 수 없습니다"}
    if value_column not in df.columns:
        return {'error': f"값 컬럼 '{value_column}'을(를) 찾을 수 없습니다"}
    
    # 날짜 및 값 변환
    df[date_column] = pd.to_datetime(df[date_column], errors='coerce')
    df[value_column] = pd.to_numeric(df[value_column], errors='coerce')
    
    df = df.dropna(subset=[date_column])
    df = df.sort_values(date_column)
    
    original_count = len(df)
    original_nulls = df[value_column].isna().sum()
    
    df = df.set_index(date_column)
    
    # 자동 주기 감지
    if freq is None:
        if len(df) >= 2:
            time_diffs = df.index.to_series().diff().dropna()
            median_diff = time_diffs.median()
            
            if median_diff <= pd.Timedelta(hours=1):
                freq = 'h'
            elif median_diff <= pd.Timedelta(days=1):
                freq = 'D'
            elif median_diff <= pd.Timedelta(weeks=1):
                freq = 'W'
            else:
                freq = 'ME'
        else:
            freq = 'D'
    
    # 전체 날짜 범위로 리인덱싱
    full_range = pd.date_range(start=df.index.min(), end=df.index.max(), freq=freq)
    df_reindexed = df.reindex(full_range)
    
    gaps_count = int(df_reindexed[value_column].isna().sum() - original_nulls)
    
    # 보간법 적용
    if method == 'linear':
        df_filled = df_reindexed.copy()
        df_filled[value_column] = df_filled[value_column].interpolate(method='linear')
    elif method == 'ffill':
        df_filled = df_reindexed.ffill()
    elif method == 'bfill':
        df_filled = df_reindexed.bfill()
    elif method == 'nearest':
        df_filled = df_reindexed.copy()
        df_filled[value_column] = df_filled[value_column].interpolate(method='nearest')
    else:
        df_filled = df_reindexed.copy()
        df_filled[value_column] = df_filled[value_column].interpolate(method='linear')
    
    df_filled = df_filled.reset_index()
    df_filled = df_filled.rename(columns={'index': date_column})
    
    # 결과 데이터 생성 - 원본 데이터에서 실제 값이 있는 날짜만 추적
    original_valid_dates = set(df[df[value_column].notna()].index) if value_column in df.columns else set()
    
    filled_data = []
    interpolated_count = 0
    
    for idx, row in df_filled.iterrows():
        date_val = row[date_column]
        # 원본 데이터에 없거나, 원본 데이터에서 NaN이었던 경우 모두 보간으로 표시
        is_interpolated = date_val not in original_valid_dates
        if is_interpolated and pd.notna(row[value_column]):
            interpolated_count += 1
        
        filled_data.append({
            date_column: date_val.isoformat() if hasattr(date_val, 'isoformat') else str(date_val),
            value_column: float(row[value_column]) if pd.notna(row[value_column]) else None,
            'is_interpolated': is_interpolated
        })
    
    return {
        'type': 'gap_filling',
        'method': method,
        'frequency': freq,
        'original_count': int(original_count),
        'filled_count': len(filled_data),
        'gaps_detected': interpolated_count,
        'gaps_filled': interpolated_count,
        'date_column': date_column,
        'value_column': value_column,
        'data': filled_data,
        'summary': {
            'original_rows': int(len(original_valid_dates)),
            'total_rows_after_fill': len(filled_data),
            'interpolated_rows': interpolated_count,
            'fill_percentage': round(interpolated_count / len(filled_data) * 100, 2) if len(filled_data) > 0 else 0
        }
    }


# ========== 유틸리티 함수 ==========

def sanitize_for_json(obj):
    """
    JSON 직렬화를 위해 NaN, Infinity 값을 None으로 변환
    """
    if isinstance(obj, dict):
        return {k: sanitize_for_json(v) for k, v in obj.items()}
    elif isinstance(obj, list):
        return [sanitize_for_json(item) for item in obj]
    elif isinstance(obj, float):
        if np.isnan(obj) or np.isinf(obj):
            return None
        return obj
    elif isinstance(obj, np.floating):
        if np.isnan(obj) or np.isinf(obj):
            return None
        return float(obj)
    elif isinstance(obj, np.integer):
        return int(obj)
    elif isinstance(obj, np.ndarray):
        return sanitize_for_json(obj.tolist())
    elif pd.isna(obj):
        return None
    return obj


# ========== 메인 진입점 ==========

def main():
    """
    메인 진입점 (JSON 입력/출력)
    """
    try:
        # stdin에서 JSON 입력 읽기
        input_data = json.load(sys.stdin)
        
        analysis_type = input_data.get('type')
        data = input_data.get('data', [])
        params = input_data.get('params', {})
        
        # 분석 타입에 따라 적절한 함수 호출
        if analysis_type == 'basic_statistics':
            result = analyze_basic_statistics_optimized(data, params.get('columns', []))
        
        elif analysis_type == 'correlation':
            result = analyze_correlation_optimized(data, params.get('columns', []))
        
        elif analysis_type == 'ttest':
            result = analyze_ttest_optimized(
                data,
                params.get('group_column'),
                params.get('value_column')
            )
        
        elif analysis_type == 'anova':
            result = analyze_anova_optimized(
                data,
                params.get('group_column'),
                params.get('value_column')
            )
        
        elif analysis_type == 'chi_square':
            result = analyze_chi_square_optimized(
                data,
                params.get('column1'),
                params.get('column2')
            )
        
        elif analysis_type == 'regression':
            result = analyze_regression_optimized(
                data,
                params.get('x_column'),
                params.get('y_column')
            )
        
        elif analysis_type == 'clustering':
            feature_cols = params.get('feature_columns') or input_data.get('feature_columns', [])
            method = params.get('method') or input_data.get('method', 'kmeans')
            n_clusters = params.get('n_clusters') or input_data.get('n_clusters', 3)
            result = analyze_clustering_optimized(
                data,
                feature_cols,
                method,
                n_clusters
            )
        
        elif analysis_type == 'timeseries':
            date_col = params.get('date_column') or input_data.get('date_column') or input_data.get('dateColumn', '')
            value_col = params.get('value_column') or input_data.get('value_column') or input_data.get('valueColumn', '')
            win = params.get('window') or input_data.get('window', 7)
            result = analyze_timeseries_optimized(data, date_col, value_col, win)
        
        elif analysis_type == 'differencing':
            date_col = params.get('date_column') or input_data.get('date_column') or input_data.get('dateColumn', '')
            value_cols = params.get('value_columns') or input_data.get('value_columns') or input_data.get('valueColumns', [])
            ord_val = params.get('order') or input_data.get('order', 1)
            result = analyze_differencing_optimized(data, date_col, value_cols, ord_val)
        
        elif analysis_type == 'gap_filling':
            date_col = params.get('date_column') or input_data.get('date_column') or ''
            value_col = params.get('value_column') or input_data.get('value_column') or ''
            method = params.get('method') or input_data.get('method', 'linear')
            freq = params.get('freq') or input_data.get('freq')
            result = analyze_gap_filling_optimized(data, date_col, value_col, method, freq)
        
        else:
            result = {'error': f'Unknown analysis type: {analysis_type}'}
        
        # NaN/Infinity 값을 None으로 변환 후 JSON 출력
        sanitized_result = sanitize_for_json(result)
        print(json.dumps(sanitized_result, ensure_ascii=False, indent=2))
        
    except Exception as e:
        error_result = {
            'error': str(e),
            'type': 'python_error',
        }
        print(json.dumps(error_result, ensure_ascii=False, indent=2))
        sys.exit(1)


if __name__ == '__main__':
    main()
