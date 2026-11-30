#!/usr/bin/env python3
"""
고급 통계 분석 엔진
- 차분법 (Differencing)
- 군집분석 (K-means, DBSCAN)
- 시계열 분석 (이동평균, 추세 분해)
- Python 시각화 (matplotlib, seaborn)
"""

import sys
import json
import pandas as pd
import numpy as np
from sklearn.cluster import KMeans, DBSCAN
from sklearn.preprocessing import StandardScaler
from scipy import stats
from scipy.stats import chi2_contingency, shapiro, mannwhitneyu
from statsmodels.formula.api import ols
from statsmodels.stats.anova import anova_lm
from statsmodels.stats.multicomp import pairwise_tukeyhsd
from statsmodels.tsa.seasonal import seasonal_decompose
from statsmodels.tsa.stattools import adfuller
import matplotlib
matplotlib.use('Agg')  # Non-GUI backend
import matplotlib.pyplot as plt
import seaborn as sns
import io
import base64
import warnings
warnings.filterwarnings('ignore')

# 한글 폰트 설정
import matplotlib.font_manager as fm
import os

def setup_korean_font():
    """한글 폰트 설정 - TTF 폰트 파일 사용"""
    import subprocess
    
    font_path = None
    
    # fc-list로 한글 TTF 폰트 파일 경로 찾기 (TTF 형식만)
    try:
        result = subprocess.run(
            ['fc-list', ':lang=ko', '-f', '%{file}\n'],
            capture_output=True, text=True, timeout=5
        )
        font_files = [f.strip() for f in result.stdout.strip().split('\n') if f.strip()]
        
        # 나눔고딕 폰트 우선 (TTF 형식)
        for font_file in font_files:
            if font_file.endswith('.ttf') and 'NanumGothic' in font_file and 'Bold' not in font_file:
                font_path = font_file
                break
        
        # 나눔바른고딕도 확인
        if not font_path:
            for font_file in font_files:
                if font_file.endswith('.ttf') and 'NanumBarunGothic' in font_file and 'Light' not in font_file and 'Bold' not in font_file:
                    font_path = font_file
                    break
        
        # 아무 나눔 폰트나 사용
        if not font_path:
            for font_file in font_files:
                if font_file.endswith('.ttf') and 'Nanum' in font_file:
                    font_path = font_file
                    break
    except Exception as e:
        import sys
        print(f"[Korean Font] fc-list error: {e}", file=sys.stderr)
    
    if font_path:
        try:
            # 폰트 매니저에 등록
            fm.fontManager.addfont(font_path)
            # FontProperties로 폰트 이름 가져오기
            fp = fm.FontProperties(fname=font_path)
            font_name = fp.get_name()
            # rcParams 설정
            plt.rcParams['font.family'] = font_name
            plt.rcParams['axes.unicode_minus'] = False
            # stderr로 출력 (stdout은 JSON 결과용)
            import sys
            print(f"[Korean Font] Loaded: {font_name} from {font_path}", file=sys.stderr)
            return font_path
        except Exception as e:
            import sys
            print(f"[Korean Font] Load error: {e}", file=sys.stderr)
    
    # 폴백: DejaVu Sans
    plt.rcParams['font.family'] = 'DejaVu Sans'
    plt.rcParams['axes.unicode_minus'] = False
    return None

# 한글 폰트 초기화
_korean_font_path = setup_korean_font()

def get_korean_font_prop():
    """한글 폰트 FontProperties 반환"""
    if _korean_font_path:
        return fm.FontProperties(fname=_korean_font_path)
    return fm.FontProperties()

def apply_korean_labels(title=None, xlabel=None, ylabel=None, ax=None):
    """한글 레이블 적용 - fontproperties 직접 지정"""
    font_prop = get_korean_font_prop()
    if ax is None:
        ax = plt.gca()
    if title:
        ax.set_title(title, fontproperties=font_prop)
    if xlabel:
        ax.set_xlabel(xlabel, fontproperties=font_prop)
    if ylabel:
        ax.set_ylabel(ylabel, fontproperties=font_prop)
    # x축 레이블에도 한글 폰트 적용
    for label in ax.get_xticklabels():
        label.set_fontproperties(font_prop)
    for label in ax.get_yticklabels():
        label.set_fontproperties(font_prop)


def convert_to_numeric(df, columns=None):
    """
    문자열을 숫자로 변환하고 수치형 컬럼만 반환
    """
    result_df = df.copy()
    numeric_cols = []
    
    cols_to_check = columns if columns else df.columns.tolist()
    
    for col in cols_to_check:
        if col not in result_df.columns:
            continue
        # 숫자로 변환 시도
        converted = pd.to_numeric(result_df[col], errors='coerce')
        # 50% 이상이 숫자면 수치형 컬럼으로 간주
        if converted.notna().sum() / len(converted) >= 0.5:
            result_df[col] = converted
            numeric_cols.append(col)
    
    return result_df[numeric_cols] if numeric_cols else pd.DataFrame()


def analyze_differencing(data, date_column, value_columns, order=1):
    """
    차분법 분석 - 시계열 데이터의 변화량 계산
    
    Args:
        data: 데이터 (dict list)
        date_column: 날짜 컬럼명
        value_columns: 분석할 값 컬럼 리스트
        order: 차분 차수 (1=1차 차분, 2=2차 차분)
    """
    df = pd.DataFrame(data)
    
    # 날짜 컬럼으로 정렬
    if date_column in df.columns:
        df = df.sort_values(date_column)
    
    results = {
        'type': 'differencing',
        'order': order,
        'columns': {},
    }
    
    for col in value_columns:
        if col not in df.columns:
            continue
            
        # 숫자형으로 변환
        df[col] = pd.to_numeric(df[col], errors='coerce')
        
        # 차분 계산
        diff_col = f'{col}_diff_{order}'
        df[diff_col] = df[col].diff(order)
        
        # 통계
        results['columns'][col] = {
            'mean_diff': float(df[diff_col].mean()) if not df[diff_col].isna().all() else 0,
            'std_diff': float(df[diff_col].std()) if not df[diff_col].isna().all() else 0,
            'min_diff': float(df[diff_col].min()) if not df[diff_col].isna().all() else 0,
            'max_diff': float(df[diff_col].max()) if not df[diff_col].isna().all() else 0,
        }
    
    # 결과 데이터 (상위 20개만)
    results['data'] = df.fillna(0).head(20).to_dict(orient='records')
    
    return results


def analyze_clustering(data, feature_columns, method='kmeans', n_clusters=3):
    """
    군집분석
    
    Args:
        data: 데이터 (dict list)
        feature_columns: 군집화에 사용할 특성 컬럼 리스트
        method: 'kmeans' 또는 'dbscan'
        n_clusters: 군집 개수 (kmeans만 해당)
    """
    df = pd.DataFrame(data)
    
    # 특성 추출
    features = []
    for col in feature_columns:
        if col in df.columns:
            df[col] = pd.to_numeric(df[col], errors='coerce')
            features.append(col)
    
    if len(features) == 0:
        return {'error': 'No valid feature columns found'}
    
    X = df[features].fillna(0).values
    
    # 표준화
    scaler = StandardScaler()
    X_scaled = scaler.fit_transform(X)
    
    # 군집화
    if method == 'kmeans':
        model = KMeans(n_clusters=n_clusters, random_state=42, n_init=10)
        labels = model.fit_predict(X_scaled)
        centers = scaler.inverse_transform(model.cluster_centers_)
        
        results = {
            'type': 'clustering',
            'method': 'kmeans',
            'n_clusters': n_clusters,
            'features': features,
            'cluster_centers': [
                {features[i]: float(centers[j][i]) for i in range(len(features))}
                for j in range(n_clusters)
            ],
        }
    else:  # dbscan
        model = DBSCAN(eps=0.5, min_samples=5)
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
    
    # 각 클러스터별 통계
    cluster_stats = []
    for cluster_id in sorted(set(labels)):
        if cluster_id == -1:  # 노이즈 (DBSCAN)
            continue
        cluster_data = df[df['cluster'] == str(cluster_id)]
        stats_dict = {'cluster_id': int(cluster_id), 'count': len(cluster_data)}
        for col in features:
            stats_dict[f'{col}_mean'] = float(cluster_data[col].mean())
        cluster_stats.append(stats_dict)
    
    results['cluster_statistics'] = cluster_stats
    
    # 샘플 데이터 (각 클러스터에서 최대 5개씩)
    sample_data = []
    for cluster_id in sorted(set(labels)):
        cluster_samples = df[df['cluster'] == str(cluster_id)].head(5)
        sample_data.extend(cluster_samples.to_dict(orient='records'))
    
    results['sample_data'] = sample_data[:20]  # 최대 20개
    
    return results


def analyze_timeseries(data, date_column, value_column, window=7):
    """
    시계열 분석 - 이동평균, 추세 분석
    
    Args:
        data: 데이터 (dict list)
        date_column: 날짜 컬럼명
        value_column: 분석할 값 컬럼
        window: 이동평균 윈도우 크기
    """
    df = pd.DataFrame(data)
    
    if date_column not in df.columns or value_column not in df.columns:
        return {'error': f'Required columns not found: {date_column}, {value_column}'}
    
    # 정렬 및 숫자 변환
    df = df.sort_values(date_column)
    df[value_column] = pd.to_numeric(df[value_column], errors='coerce')
    df = df.dropna(subset=[value_column])
    
    if len(df) < window:
        return {'error': f'Not enough data points. Need at least {window} rows.'}
    
    # 이동평균
    df['moving_average'] = df[value_column].rolling(window=window).mean()
    
    # 추세 (선형 회귀)
    x = np.arange(len(df))
    y = df[value_column].values
    slope, intercept, r_value, p_value, std_err = stats.linregress(x, y)
    df['trend'] = slope * x + intercept
    
    # 잔차
    df['residual'] = df[value_column] - df['trend']
    
    results = {
        'type': 'timeseries',
        'date_column': date_column,
        'value_column': value_column,
        'window': window,
        'statistics': {
            'mean': float(df[value_column].mean()),
            'std': float(df[value_column].std()),
            'min': float(df[value_column].min()),
            'max': float(df[value_column].max()),
            'trend_slope': float(slope),
            'trend_r_squared': float(r_value ** 2),
        },
        'data': df.fillna(0).to_dict(orient='records'),
    }
    
    return results


def analyze_chi_square(data, categorical_col1, categorical_col2):
    """
    카이제곱 검정 - 두 범주형 변수의 독립성 검정
    
    Args:
        data: 데이터 (dict list)
        categorical_col1: 첫 번째 범주형 컬럼명
        categorical_col2: 두 번째 범주형 컬럼명
    """
    df = pd.DataFrame(data)
    
    if categorical_col1 not in df.columns or categorical_col2 not in df.columns:
        return {'error': f'Required columns not found: {categorical_col1}, {categorical_col2}'}
    
    # 교차표 생성
    contingency_table = pd.crosstab(df[categorical_col1], df[categorical_col2])
    
    # 카이제곱 검정
    chi2, p_value, dof, expected = stats.chi2_contingency(contingency_table)
    
    # 결과
    results = {
        'type': 'chi_square',
        'categorical_col1': categorical_col1,
        'categorical_col2': categorical_col2,
        'statistics': {
            'chi2_statistic': float(chi2),
            'p_value': float(p_value),
            'degrees_of_freedom': int(dof),
            'is_significant': p_value < 0.05,
            'interpretation': '두 변수는 독립적이지 않습니다 (관련있음)' if p_value < 0.05 else '두 변수는 독립적입니다 (관련없음)'
        },
        'contingency_table': contingency_table.to_dict(),
        'expected_frequencies': pd.DataFrame(expected, 
                                             index=contingency_table.index, 
                                             columns=contingency_table.columns).to_dict()
    }
    
    return results


def analyze_anova(data, categorical_col, numeric_col):
    """
    ANOVA (분산분석) - 범주형 변수에 따른 수치형 변수의 평균 차이 검정
    
    Args:
        data: 데이터 (dict list)
        categorical_col: 그룹을 나타내는 범주형 컬럼명
        numeric_col: 분석할 수치형 컬럼명
    """
    df = pd.DataFrame(data)
    
    if categorical_col not in df.columns or numeric_col not in df.columns:
        return {'error': f'Required columns not found: {categorical_col}, {numeric_col}'}
    
    # 숫자형으로 변환
    df[numeric_col] = pd.to_numeric(df[numeric_col], errors='coerce')
    df = df.dropna(subset=[numeric_col])
    
    # 그룹별로 데이터 분리
    groups = []
    group_names = []
    for name, group in df.groupby(categorical_col):
        groups.append(group[numeric_col].values)
        group_names.append(str(name))
    
    if len(groups) < 2:
        return {'error': 'Need at least 2 groups for ANOVA'}
    
    # One-way ANOVA 실행
    f_statistic, p_value = stats.f_oneway(*groups)
    
    # 그룹별 통계
    group_stats = []
    for name, group in df.groupby(categorical_col):
        group_data = group[numeric_col]
        group_stats.append({
            'group': str(name),
            'count': int(len(group_data)),
            'mean': float(group_data.mean()),
            'std': float(group_data.std()),
            'min': float(group_data.min()),
            'max': float(group_data.max())
        })
    
    results = {
        'type': 'anova',
        'categorical_col': categorical_col,
        'numeric_col': numeric_col,
        'statistics': {
            'f_statistic': float(f_statistic),
            'p_value': float(p_value),
            'is_significant': p_value < 0.05,
            'interpretation': f'{categorical_col} 그룹 간 {numeric_col}의 평균에 유의미한 차이가 있습니다' if p_value < 0.05 else f'{categorical_col} 그룹 간 {numeric_col}의 평균에 유의미한 차이가 없습니다'
        },
        'group_statistics': group_stats
    }
    
    return results


def analyze_did(data, time_col, treatment_col, outcome_col, pre_period, post_period):
    """
    이중차분법 (Difference-in-Differences) - 정책/처치 효과 분석
    
    Args:
        data: 데이터 (dict list)
        time_col: 시간 컬럼명
        treatment_col: 처치 그룹 구분 컬럼명 (0=대조군, 1=처치군)
        outcome_col: 결과 변수 컬럼명
        pre_period: 처치 이전 기간 값
        post_period: 처치 이후 기간 값
    """
    df = pd.DataFrame(data)
    
    if time_col not in df.columns or treatment_col not in df.columns or outcome_col not in df.columns:
        return {'error': f'Required columns not found'}
    
    # 숫자형으로 변환
    df[outcome_col] = pd.to_numeric(df[outcome_col], errors='coerce')
    df[treatment_col] = pd.to_numeric(df[treatment_col], errors='coerce')
    df = df.dropna(subset=[outcome_col, treatment_col])
    
    # 처치군과 대조군으로 분리
    control = df[df[treatment_col] == 0]
    treatment = df[df[treatment_col] == 1]
    
    # 처치 전후로 분리
    control_pre = control[control[time_col] == pre_period][outcome_col].mean()
    control_post = control[control[time_col] == post_period][outcome_col].mean()
    treatment_pre = treatment[treatment[time_col] == pre_period][outcome_col].mean()
    treatment_post = treatment[treatment[time_col] == post_period][outcome_col].mean()
    
    # DID 추정치 계산
    diff_treatment = treatment_post - treatment_pre
    diff_control = control_post - control_pre
    did_estimate = diff_treatment - diff_control
    
    results = {
        'type': 'difference_in_differences',
        'time_col': time_col,
        'treatment_col': treatment_col,
        'outcome_col': outcome_col,
        'statistics': {
            'control_pre': float(control_pre) if not pd.isna(control_pre) else 0,
            'control_post': float(control_post) if not pd.isna(control_post) else 0,
            'treatment_pre': float(treatment_pre) if not pd.isna(treatment_pre) else 0,
            'treatment_post': float(treatment_post) if not pd.isna(treatment_post) else 0,
            'diff_control': float(diff_control) if not pd.isna(diff_control) else 0,
            'diff_treatment': float(diff_treatment) if not pd.isna(diff_treatment) else 0,
            'did_estimate': float(did_estimate) if not pd.isna(did_estimate) else 0,
            'interpretation': f'처치 효과: {float(did_estimate):.2f} ({"긍정적" if did_estimate > 0 else "부정적" if did_estimate < 0 else "없음"})'
        }
    }
    
    return results


def analyze_rfm(data, customer_col, date_col, amount_col, reference_date=None):
    """
    RFM 분석 - 고객 구매 패턴 분석
    R (Recency): 최근 구매일
    F (Frequency): 구매 빈도
    M (Monetary): 구매 금액
    
    Args:
        data: 데이터 (dict list)
        customer_col: 고객 ID 컬럼명
        date_col: 구매 날짜 컬럼명
        amount_col: 구매 금액 컬럼명
        reference_date: 기준 날짜 (None이면 최근 날짜 사용)
    """
    df = pd.DataFrame(data)
    
    if customer_col not in df.columns or date_col not in df.columns or amount_col not in df.columns:
        return {'error': f'Required columns not found'}
    
    # 날짜 변환
    df[date_col] = pd.to_datetime(df[date_col], errors='coerce')
    df[amount_col] = pd.to_numeric(df[amount_col], errors='coerce')
    df = df.dropna(subset=[date_col, amount_col])
    
    # 기준 날짜 설정
    if reference_date is None:
        reference_date = df[date_col].max()
    else:
        reference_date = pd.to_datetime(reference_date)
    
    # RFM 계산
    rfm = df.groupby(customer_col).agg({
        date_col: lambda x: (reference_date - x.max()).days,  # Recency
        customer_col: 'count',  # Frequency (거래 횟수)
        amount_col: 'sum'  # Monetary
    })
    
    rfm.columns = ['Recency', 'Frequency', 'Monetary']
    
    # RFM 점수 계산 (1-5점)
    rfm['R_Score'] = pd.qcut(rfm['Recency'], 5, labels=[5, 4, 3, 2, 1], duplicates='drop')
    rfm['F_Score'] = pd.qcut(rfm['Frequency'].rank(method='first'), 5, labels=[1, 2, 3, 4, 5], duplicates='drop')
    rfm['M_Score'] = pd.qcut(rfm['Monetary'], 5, labels=[1, 2, 3, 4, 5], duplicates='drop')
    
    # RFM 세그먼트
    rfm['RFM_Score'] = rfm['R_Score'].astype(str) + rfm['F_Score'].astype(str) + rfm['M_Score'].astype(str)
    
    # 고객 세그먼트 분류
    def segment_customer(row):
        r, f, m = int(row['R_Score']), int(row['F_Score']), int(row['M_Score'])
        if r >= 4 and f >= 4:
            return '우수고객'
        elif r >= 4 and f < 4:
            return '신규고객'
        elif r < 4 and f >= 4:
            return '이탈위험고객'
        else:
            return '일반고객'
    
    rfm['Segment'] = rfm.apply(segment_customer, axis=1)
    
    # 세그먼트별 통계
    segment_stats = rfm.groupby('Segment').agg({
        'Recency': 'mean',
        'Frequency': 'mean',
        'Monetary': 'mean',
        'Segment': 'count'
    }).rename(columns={'Segment': 'count'})
    
    results = {
        'type': 'rfm_analysis',
        'customer_col': customer_col,
        'date_col': date_col,
        'amount_col': amount_col,
        'statistics': {
            'total_customers': int(len(rfm)),
            'avg_recency': float(rfm['Recency'].mean()),
            'avg_frequency': float(rfm['Frequency'].mean()),
            'avg_monetary': float(rfm['Monetary'].mean())
        },
        'segment_statistics': segment_stats.reset_index().to_dict(orient='records'),
        'top_customers': rfm.nlargest(10, 'Monetary').reset_index().to_dict(orient='records')
    }
    
    return results


def flatten_nested_values(data):
    """
    중첩된 딕셔너리/리스트 값을 JSON 문자열로 변환
    Parquet 파일의 중첩 구조 처리
    """
    if not data:
        return data
    
    flattened = []
    for row in data:
        if not isinstance(row, dict):
            flattened.append(row)
            continue
        new_row = {}
        for key, value in row.items():
            if isinstance(value, (dict, list)):
                new_row[key] = json.dumps(value, ensure_ascii=False, default=str)
            else:
                new_row[key] = value
        flattened.append(new_row)
    return flattened


def analyze_dataset_metadata(data):
    """
    데이터셋 자동 분석 - 컬럼 타입 감지 및 추천 모델 제안
    
    Args:
        data: 데이터 (dict list)
    
    Returns:
        {
            'column_types': {컬럼명: {type, unique_count, sample_values}},
            'recommended_models': [추천 모델 목록]
        }
    """
    flattened_data = flatten_nested_values(data)
    df = pd.DataFrame(flattened_data)
    
    column_types = {}
    numeric_cols = []
    categorical_cols = []
    datetime_cols = []
    text_cols = []
    
    for col in df.columns:
        col_data = df[col]
        
        try:
            unique_count = col_data.nunique()
        except TypeError:
            unique_count = len(set(str(v) for v in col_data.dropna()))
        
        try:
            sample_values = col_data.dropna().head(5).tolist()
        except Exception:
            sample_values = [str(v) for v in col_data.dropna().head(5)]
        
        # 날짜형 감지
        try:
            pd.to_datetime(col_data, errors='raise')
            col_type = 'datetime'
            datetime_cols.append(col)
        except:
            # 숫자형 감지
            try:
                numeric_data = pd.to_numeric(col_data, errors='raise')
                col_type = 'numeric'
                numeric_cols.append(col)
            except:
                # 범주형 vs 텍스트
                col_type = 'categorical' if unique_count < len(df) * 0.5 else 'text'
                if col_type == 'categorical':
                    categorical_cols.append(col)
                else:
                    text_cols.append(col)
        
        column_types[col] = {
            'type': col_type,
            'unique_count': int(unique_count),
            'null_count': int(col_data.isna().sum()),
            'sample_values': [str(v) for v in sample_values]
        }
    
    # 추천 모델 결정
    recommended_models = []
    
    # 카이제곱 검정: 범주형 변수 2개 이상
    if len(categorical_cols) >= 2:
        recommended_models.append('chi_square')
    
    # ANOVA: 범주형 1개 + 수치형 1개 이상
    if len(categorical_cols) >= 1 and len(numeric_cols) >= 1:
        recommended_models.append('anova')
    
    # 군집분석: 수치형 변수 2개 이상
    if len(numeric_cols) >= 2:
        recommended_models.append('clustering')
    
    # 시계열 분석: 날짜형 1개 + 수치형 1개 이상
    if len(datetime_cols) >= 1 and len(numeric_cols) >= 1:
        recommended_models.append('timeseries')
        recommended_models.append('differencing')
    
    # 이중차분법: 날짜형 + 범주형(처치) + 수치형(결과)
    if len(datetime_cols) >= 1 and len(categorical_cols) >= 1 and len(numeric_cols) >= 1:
        recommended_models.append('difference_in_differences')
    
    # RFM 분석: 고객ID(범주형) + 날짜형 + 금액(수치형)
    # 고객, 날짜, 금액 컬럼명 패턴 감지
    has_customer_col = any('고객' in col or 'customer' in col.lower() or 'id' in col.lower() for col in categorical_cols)
    has_amount_col = any('금액' in col or 'amount' in col.lower() or 'price' in col.lower() or '매출' in col for col in numeric_cols)
    if has_customer_col and len(datetime_cols) >= 1 and has_amount_col:
        recommended_models.append('rfm')
    
    # 텍스트 분석: 텍스트 컬럼 1개 이상
    if len(text_cols) >= 1:
        recommended_models.append('text_statistics')
    
    return {
        'column_types': column_types,
        'recommended_models': recommended_models,
        'summary': {
            'numeric_columns': numeric_cols,
            'categorical_columns': categorical_cols,
            'datetime_columns': datetime_cols,
            'text_columns': text_cols,
            'total_rows': len(df),
            'total_columns': len(df.columns)
        }
    }


def analyze_text_statistics(texts):
    """
    텍스트 통계 분석 - 기본 텍스트 메트릭 계산
    
    Args:
        texts: 텍스트 목록 (list of strings or dict with 'text' field)
    
    Returns:
        {
            'type': 'text_statistics',
            'total_texts': int,
            'total_characters': int,
            'total_words': int,
            'total_sentences': int,
            'avg_text_length': float,
            'avg_words_per_text': float,
            'avg_sentences_per_text': float,
            'word_length_distribution': {...}
        }
    """
    import re
    
    # texts가 dict 리스트인 경우 text 필드 추출
    if isinstance(texts, list) and len(texts) > 0:
        if isinstance(texts[0], dict):
            text_list = [str(item.get('text', item.get('content', ''))) for item in texts]
        else:
            text_list = [str(item) for item in texts]
    else:
        text_list = [str(texts)] if isinstance(texts, str) else []
    
    if not text_list:
        return {'error': 'No text data provided'}
    
    total_chars = 0
    total_words = 0
    total_sentences = 0
    word_lengths = []
    
    for text in text_list:
        total_chars += len(text)
        
        # 단어 수 (공백 기준)
        words = text.split()
        total_words += len(words)
        word_lengths.extend([len(w) for w in words])
        
        # 문장 수 (., !, ? 기준)
        sentences = re.split(r'[.!?]+', text)
        total_sentences += len([s for s in sentences if s.strip()])
    
    n_texts = len(text_list)
    
    # 단어 길이 분포
    if word_lengths:
        word_length_stats = {
            'mean': float(np.mean(word_lengths)),
            'std': float(np.std(word_lengths)),
            'min': int(np.min(word_lengths)),
            'max': int(np.max(word_lengths)),
        }
    else:
        word_length_stats = {'mean': 0, 'std': 0, 'min': 0, 'max': 0}
    
    return {
        'type': 'text_statistics',
        'total_texts': n_texts,
        'total_characters': total_chars,
        'total_words': total_words,
        'total_sentences': total_sentences,
        'avg_text_length': float(total_chars / n_texts) if n_texts > 0 else 0,
        'avg_words_per_text': float(total_words / n_texts) if n_texts > 0 else 0,
        'avg_sentences_per_text': float(total_sentences / n_texts) if n_texts > 0 else 0,
        'word_length_distribution': word_length_stats,
    }


def analyze_text_frequency(texts, top_n=20):
    """
    단어 빈도 분석
    
    Args:
        texts: 텍스트 목록
        top_n: 상위 N개 단어 반환
    
    Returns:
        {
            'type': 'text_frequency',
            'top_words': [{word, count, frequency}],
            'vocabulary_size': int
        }
    """
    import re
    from collections import Counter
    
    # 텍스트 추출
    if isinstance(texts, list) and len(texts) > 0:
        if isinstance(texts[0], dict):
            text_list = [str(item.get('text', item.get('content', ''))) for item in texts]
        else:
            text_list = [str(item) for item in texts]
    else:
        text_list = [str(texts)] if isinstance(texts, str) else []
    
    if not text_list:
        return {'error': 'No text data provided'}
    
    # 모든 단어 추출 (알파벳, 한글, 숫자만)
    all_words = []
    for text in text_list:
        # 한글, 영문, 숫자만 추출
        words = re.findall(r'[가-힣a-zA-Z0-9]+', text.lower())
        all_words.extend(words)
    
    if not all_words:
        return {'error': 'No words found in text'}
    
    # 빈도 계산
    word_counts = Counter(all_words)
    total_words = sum(word_counts.values())
    
    # 상위 N개
    top_words = [
        {
            'word': word,
            'count': int(count),
            'frequency': float(count / total_words)
        }
        for word, count in word_counts.most_common(top_n)
    ]
    
    return {
        'type': 'text_frequency',
        'top_words': top_words,
        'vocabulary_size': len(word_counts),
        'total_words': total_words,
    }


def analyze_keywords_tfidf(texts, top_n=10):
    """
    TF-IDF 기반 키워드 추출
    
    Args:
        texts: 텍스트 목록 (dict 리스트 또는 문자열 리스트)
        top_n: 추출할 키워드 개수
    
    Returns:
        {
            'type': 'keywords_tfidf',
            'keywords': [{keyword, score}],
            'n_documents': int
        }
    """
    from sklearn.feature_extraction.text import TfidfVectorizer
    import re
    
    # 텍스트 추출
    if isinstance(texts, list) and len(texts) > 0:
        if isinstance(texts[0], dict):
            text_list = [str(item.get('text', item.get('content', ''))) for item in texts]
        else:
            text_list = [str(item) for item in texts]
    else:
        text_list = [str(texts)] if isinstance(texts, str) else []
    
    if not text_list:
        return {'error': 'No text data provided'}
    
    if len(text_list) < 2:
        return {'error': 'Need at least 2 documents for TF-IDF analysis'}
    
    # 한글 토크나이저 (간단한 정규식 기반)
    def korean_tokenizer(text):
        return re.findall(r'[가-힣a-zA-Z0-9]+', text.lower())
    
    try:
        # TF-IDF 벡터화
        vectorizer = TfidfVectorizer(
            tokenizer=korean_tokenizer,
            max_features=500,
            min_df=1,
            max_df=0.8
        )
        tfidf_matrix = vectorizer.fit_transform(text_list)
        
        # 전체 문서에 대한 평균 TF-IDF 점수 계산
        feature_names = vectorizer.get_feature_names_out()
        avg_tfidf_scores = tfidf_matrix.mean(axis=0).A1
        
        # 점수 순 정렬
        top_indices = avg_tfidf_scores.argsort()[-top_n:][::-1]
        
        keywords = [
            {
                'keyword': feature_names[idx],
                'score': float(avg_tfidf_scores[idx])
            }
            for idx in top_indices if avg_tfidf_scores[idx] > 0
        ]
        
        return {
            'type': 'keywords_tfidf',
            'keywords': keywords,
            'n_documents': len(text_list),
            'vocabulary_size': len(feature_names)
        }
    except Exception as e:
        return {'error': f'TF-IDF analysis failed: {str(e)}'}


def analyze_sentiment(texts, method='auto'):
    """
    감정 분석 - 한국어/영어 자동 감지 및 분석
    
    Args:
        texts: 텍스트 목록 (dict 리스트 또는 문자열 리스트)
        method: 'auto', 'vader', 'textblob', 'korean' (기본값: auto - 언어 자동 감지)
    
    Returns:
        {
            'type': 'sentiment_analysis',
            'method': str,
            'results': [{
                'text': str,
                'sentiment': 'positive'/'negative'/'neutral',
                'scores': {...}
            }],
            'summary': {
                'positive_count': int,
                'negative_count': int,
                'neutral_count': int,
                'avg_score': float
            }
        }
    """
    # 텍스트 추출
    if isinstance(texts, list) and len(texts) > 0:
        if isinstance(texts[0], dict):
            text_list = [str(item.get('text', item.get('content', ''))) for item in texts]
        else:
            text_list = [str(item) for item in texts]
    else:
        text_list = [str(texts)] if isinstance(texts, str) else []
    
    if not text_list:
        return {'error': 'No text data provided'}
    
    # 한국어 감정 사전 (간단한 버전)
    KOREAN_POSITIVE_WORDS = {
        '좋', '훌륭', '멋', '완벽', '최고', '감동', '행복', '사랑', '즐거', '기쁨',
        '만족', '뛰어', '우수', '탁월', '놀라', '감사', '환상', '신나', '재미',
        '유쾌', '흥미', '아름', '예쁘', '화려', '멋지', '근사', '대단', '굉장',
        '추천', '성공', '화이팅', '응원', '긍정', '밝', '희망', '평화', '따뜻'
    }
    
    KOREAN_NEGATIVE_WORDS = {
        '나쁘', '싫', '최악', '실망', '후회', '슬', '우울', '화나', '짜증', '불만',
        '끔찍', '지루', '무서', '두려', '걱정', '불안', '피곤', '힘들', '어렵',
        '복잡', '귀찮', '미움', '분노', '좌절', '실패', '문제', '오류', '에러',
        '거짓', '속', '불쾌', '불편', '부족', '아쉽', '안타깝', '위험', '고통'
    }
    
    def detect_language(text):
        """한국어 vs 영어 감지 (간단한 휴리스틱)"""
        korean_chars = len([c for c in text if '가' <= c <= '힣'])
        total_chars = len([c for c in text if c.isalpha()])
        if total_chars == 0:
            return 'unknown'
        korean_ratio = korean_chars / total_chars
        return 'korean' if korean_ratio > 0.3 else 'english'
    
    def analyze_korean_sentiment(text):
        """한국어 감정 분석 (사전 기반)"""
        text_lower = text.lower()
        positive_score = sum(1 for word in KOREAN_POSITIVE_WORDS if word in text_lower)
        negative_score = sum(1 for word in KOREAN_NEGATIVE_WORDS if word in text_lower)
        
        total = positive_score + negative_score
        if total == 0:
            return 'neutral', 0.0, positive_score, negative_score
        
        # 정규화된 점수 (-1 ~ 1)
        compound = (positive_score - negative_score) / max(total, 1)
        
        if compound >= 0.2:
            return 'positive', compound, positive_score, negative_score
        elif compound <= -0.2:
            return 'negative', compound, positive_score, negative_score
        else:
            return 'neutral', compound, positive_score, negative_score
    
    # 분석기 초기화 (method가 vader 또는 textblob일 경우)
    vader_analyzer = None
    if method == 'vader' or method == 'auto':
        from vaderSentiment.vaderSentiment import SentimentIntensityAnalyzer
        vader_analyzer = SentimentIntensityAnalyzer()
    
    results = []
    positive_count = 0
    negative_count = 0
    neutral_count = 0
    total_score = 0
    
    # 각 텍스트마다 개별적으로 처리
    for text in text_list:
        if not text.strip():
            continue
        
        # auto 모드: 각 텍스트마다 언어 감지
        current_method = method
        if method == 'auto':
            detected_lang = detect_language(text)
            current_method = 'korean' if detected_lang == 'korean' else 'vader'
        
        # 선택된 방법으로 분석
        if current_method == 'korean':
            sentiment, compound, pos_count, neg_count = analyze_korean_sentiment(text)
            
            if sentiment == 'positive':
                positive_count += 1
            elif sentiment == 'negative':
                negative_count += 1
            else:
                neutral_count += 1
            
            total_score += compound
            
            results.append({
                'text': text[:100] + '...' if len(text) > 100 else text,
                'sentiment': sentiment,
                'method_used': 'korean',
                'scores': {
                    'compound': float(compound),
                    'positive_words': int(pos_count),
                    'negative_words': int(neg_count)
                }
            })
        
        elif current_method == 'vader':
            if vader_analyzer is None:
                from vaderSentiment.vaderSentiment import SentimentIntensityAnalyzer
                vader_analyzer = SentimentIntensityAnalyzer()
                
            scores = vader_analyzer.polarity_scores(text)
            compound = scores['compound']
            
            # 감정 분류 (-1 ~ 1 사이의 compound score 기준)
            if compound >= 0.05:
                sentiment = 'positive'
                positive_count += 1
            elif compound <= -0.05:
                sentiment = 'negative'
                negative_count += 1
            else:
                sentiment = 'neutral'
                neutral_count += 1
            
            total_score += compound
            
            results.append({
                'text': text[:100] + '...' if len(text) > 100 else text,
                'sentiment': sentiment,
                'method_used': 'vader',
                'scores': {
                    'compound': float(compound),
                    'positive': float(scores['pos']),
                    'negative': float(scores['neg']),
                    'neutral': float(scores['neu'])
                }
            })
        
        elif current_method == 'textblob':
            from textblob import TextBlob
            
            blob = TextBlob(text)
            polarity = blob.sentiment.polarity  # -1 ~ 1
            subjectivity = blob.sentiment.subjectivity  # 0 ~ 1
            
            # 감정 분류
            if polarity > 0.1:
                sentiment = 'positive'
                positive_count += 1
            elif polarity < -0.1:
                sentiment = 'negative'
                negative_count += 1
            else:
                sentiment = 'neutral'
                neutral_count += 1
            
            total_score += polarity
            
            results.append({
                'text': text[:100] + '...' if len(text) > 100 else text,
                'sentiment': sentiment,
                'method_used': 'textblob',
                'scores': {
                    'polarity': float(polarity),
                    'subjectivity': float(subjectivity)
                }
            })
        else:
            return {'error': f'Unknown sentiment analysis method: {current_method}'}
    
    n_texts = len(results)
    
    return {
        'type': 'sentiment_analysis',
        'method': method,
        'results': results,
        'summary': {
            'total_texts': n_texts,
            'positive_count': positive_count,
            'negative_count': negative_count,
            'neutral_count': neutral_count,
            'positive_ratio': float(positive_count / n_texts) if n_texts > 0 else 0,
            'negative_ratio': float(negative_count / n_texts) if n_texts > 0 else 0,
            'neutral_ratio': float(neutral_count / n_texts) if n_texts > 0 else 0,
            'avg_score': float(total_score / n_texts) if n_texts > 0 else 0
        }
    }


def main():
    """메인 함수 - stdin에서 JSON 입력 받아 분석 실행"""
    try:
        # stdin에서 JSON 입력 받기
        input_data = json.loads(sys.stdin.read())
        
        analysis_type = input_data.get('type')
        data = input_data.get('data', [])
        
        if not data:
            print(json.dumps({'error': 'No data provided'}))
            return
        
        if analysis_type == 'differencing':
            result = analyze_differencing(
                data,
                input_data.get('date_column'),
                input_data.get('value_columns', []),
                input_data.get('order', 1)
            )
        elif analysis_type == 'clustering':
            result = analyze_clustering(
                data,
                input_data.get('feature_columns', []),
                input_data.get('method', 'kmeans'),
                input_data.get('n_clusters', 3)
            )
        elif analysis_type == 'timeseries':
            result = analyze_timeseries(
                data,
                input_data.get('date_column'),
                input_data.get('value_column'),
                input_data.get('window', 7)
            )
        elif analysis_type == 'chi_square':
            result = analyze_chi_square(
                data,
                input_data.get('categorical_col1'),
                input_data.get('categorical_col2')
            )
        elif analysis_type == 'anova':
            result = analyze_anova(
                data,
                input_data.get('categorical_col'),
                input_data.get('numeric_col')
            )
        elif analysis_type == 'difference_in_differences':
            result = analyze_did(
                data,
                input_data.get('time_col'),
                input_data.get('treatment_col'),
                input_data.get('outcome_col'),
                input_data.get('pre_period'),
                input_data.get('post_period')
            )
        elif analysis_type == 'rfm':
            result = analyze_rfm(
                data,
                input_data.get('customer_col'),
                input_data.get('date_col'),
                input_data.get('amount_col'),
                input_data.get('reference_date')
            )
        elif analysis_type == 'dataset_metadata':
            result = analyze_dataset_metadata(data)
        elif analysis_type == 'text_statistics':
            result = analyze_text_statistics(data)
        elif analysis_type == 'text_frequency':
            result = analyze_text_frequency(
                data,
                input_data.get('top_n', 20)
            )
        elif analysis_type == 'keywords_tfidf':
            result = analyze_keywords_tfidf(
                data,
                input_data.get('top_n', 10)
            )
        elif analysis_type == 'sentiment':
            result = analyze_sentiment(
                data,
                input_data.get('method', 'auto')
            )
        elif analysis_type == 'visualize_distribution':
            result = visualize_distribution(
                data,
                input_data.get('column'),
                input_data.get('chart_type', 'histogram')
            )
        elif analysis_type == 'visualize_correlation':
            result = visualize_correlation(
                data,
                input_data.get('columns', [])
            )
        elif analysis_type == 'visualize_timeseries':
            result = visualize_timeseries(
                data,
                input_data.get('date_column'),
                input_data.get('value_columns', [])
            )
        elif analysis_type == 'visualize_categorical':
            result = visualize_categorical(
                data,
                input_data.get('category_column'),
                input_data.get('value_column')
            )
        elif analysis_type == 'visualize_pairplot':
            result = visualize_pairplot(
                data,
                input_data.get('columns', []),
                input_data.get('hue_column')
            )
        elif analysis_type == 'visualize_boxplot':
            result = visualize_boxplot(
                data,
                input_data.get('category_column'),
                input_data.get('value_column')
            )
        else:
            result = {'error': f'Unknown analysis type: {analysis_type}'}
        
        print(json.dumps(result, ensure_ascii=False))
        
    except Exception as e:
        print(json.dumps({'error': str(e)}), file=sys.stderr)
        sys.exit(1)


def visualize_distribution(data, column, chart_type='histogram'):
    """
    분포 시각화 (히스토그램, KDE, 박스플롯)
    """
    df = pd.DataFrame(data)
    
    if column not in df.columns:
        return {'error': f'Column {column} not found'}
    
    # 숫자형으로 변환
    df[column] = pd.to_numeric(df[column], errors='coerce')
    df = df.dropna(subset=[column])
    
    if df.empty:
        return {'error': 'No valid data after conversion'}
    
    fig, ax = plt.subplots(figsize=(10, 6))
    
    if chart_type == 'histogram':
        ax.hist(df[column], bins=30, edgecolor='black', alpha=0.7)
        apply_korean_labels(title=f'{column} 분포 (히스토그램)', 
                           xlabel=column, ylabel='빈도', ax=ax)
    elif chart_type == 'kde':
        df[column].plot(kind='kde', linewidth=2, ax=ax)
        apply_korean_labels(title=f'{column} 분포 (KDE)', 
                           xlabel=column, ylabel='밀도', ax=ax)
    elif chart_type == 'boxplot':
        ax.boxplot(df[column], vert=True)
        apply_korean_labels(title=f'{column} 분포 (박스플롯)', 
                           ylabel=column, ax=ax)
    
    plt.tight_layout()
    
    # Base64로 인코딩
    buffer = io.BytesIO()
    plt.savefig(buffer, format='png', dpi=100)
    buffer.seek(0)
    image_base64 = base64.b64encode(buffer.read()).decode('utf-8')
    plt.close()
    
    return {
        'type': 'visualization',
        'chart_type': chart_type,
        'column': column,
        'image': f'data:image/png;base64,{image_base64}',
        'statistics': {
            'mean': float(df[column].mean()),
            'median': float(df[column].median()),
            'std': float(df[column].std()),
            'min': float(df[column].min()),
            'max': float(df[column].max()),
        }
    }


def visualize_correlation(data, columns=None):
    """
    상관관계 히트맵
    """
    df = pd.DataFrame(data)
    
    # 숫자형 컬럼만 선택 (문자열도 숫자로 변환 시도)
    numeric_df = convert_to_numeric(df, columns)
    
    if numeric_df.empty:
        return {'error': 'No numeric columns found'}
    
    # 상관관계 계산
    corr = numeric_df.corr()
    
    fig, ax = plt.subplots(figsize=(10, 8))
    sns.heatmap(corr, annot=True, fmt='.2f', cmap='coolwarm', center=0, ax=ax)
    apply_korean_labels(title='상관관계 히트맵', ax=ax)
    plt.tight_layout()
    
    # Base64로 인코딩
    buffer = io.BytesIO()
    plt.savefig(buffer, format='png', dpi=100)
    buffer.seek(0)
    image_base64 = base64.b64encode(buffer.read()).decode('utf-8')
    plt.close()
    
    return {
        'type': 'visualization',
        'chart_type': 'correlation_heatmap',
        'image': f'data:image/png;base64,{image_base64}',
        'correlation_matrix': corr.to_dict()
    }


def visualize_timeseries(data, date_column, value_columns):
    """
    시계열 시각화
    """
    df = pd.DataFrame(data)
    
    if date_column not in df.columns:
        return {'error': f'Date column {date_column} not found'}
    
    # 날짜 변환
    df[date_column] = pd.to_datetime(df[date_column], errors='coerce')
    df = df.dropna(subset=[date_column])
    df = df.sort_values(date_column)
    
    fig, ax = plt.subplots(figsize=(12, 6))
    
    for col in value_columns:
        if col in df.columns:
            df[col] = pd.to_numeric(df[col], errors='coerce')
            ax.plot(df[date_column], df[col], marker='o', label=col, linewidth=2)
    
    apply_korean_labels(title='시계열 추이', xlabel='날짜', ylabel='값', ax=ax)
    ax.legend(prop=get_korean_font_prop())
    plt.xticks(rotation=45)
    plt.tight_layout()
    
    # Base64로 인코딩
    buffer = io.BytesIO()
    plt.savefig(buffer, format='png', dpi=100)
    buffer.seek(0)
    image_base64 = base64.b64encode(buffer.read()).decode('utf-8')
    plt.close()
    
    return {
        'type': 'visualization',
        'chart_type': 'timeseries',
        'image': f'data:image/png;base64,{image_base64}',
        'date_column': date_column,
        'value_columns': value_columns
    }


def visualize_categorical(data, category_column, value_column):
    """
    카테고리별 집계 시각화
    """
    df = pd.DataFrame(data)
    
    if category_column not in df.columns or value_column not in df.columns:
        return {'error': 'Required columns not found'}
    
    df[value_column] = pd.to_numeric(df[value_column], errors='coerce')
    grouped = df.groupby(category_column)[value_column].sum().sort_values(ascending=False)
    
    fig, ax = plt.subplots(figsize=(10, 6))
    grouped.plot(kind='bar', color='steelblue', edgecolor='black', ax=ax)
    apply_korean_labels(title=f'{category_column}별 {value_column} 합계', 
                       xlabel=category_column, ylabel=value_column, ax=ax)
    plt.xticks(rotation=45)
    plt.tight_layout()
    
    # Base64로 인코딩
    buffer = io.BytesIO()
    plt.savefig(buffer, format='png', dpi=100)
    buffer.seek(0)
    image_base64 = base64.b64encode(buffer.read()).decode('utf-8')
    plt.close()
    
    return {
        'type': 'visualization',
        'chart_type': 'categorical_bar',
        'image': f'data:image/png;base64,{image_base64}',
        'data': grouped.to_dict()
    }


def visualize_pairplot(data, columns=None, hue_column=None):
    """
    Pairplot (다변량 분석)
    """
    df = pd.DataFrame(data)
    
    # 숫자형 컬럼만 선택 (문자열도 숫자로 변환 시도)
    if columns:
        plot_df = convert_to_numeric(df, columns)
        if hue_column and hue_column in df.columns:
            plot_df[hue_column] = df[hue_column]
    else:
        plot_df = convert_to_numeric(df)
    
    if plot_df.empty:
        return {'error': 'No valid columns for pairplot'}
    
    # Seaborn pairplot
    sns.set_style('whitegrid')
    pairplot = sns.pairplot(plot_df, hue=hue_column if hue_column else None, diag_kind='kde')
    pairplot.fig.suptitle('Pairplot (다변량 분석)', y=1.02, fontproperties=get_korean_font_prop())
    
    # Base64로 인코딩
    buffer = io.BytesIO()
    pairplot.savefig(buffer, format='png', dpi=100)
    buffer.seek(0)
    image_base64 = base64.b64encode(buffer.read()).decode('utf-8')
    plt.close()
    
    return {
        'type': 'visualization',
        'chart_type': 'pairplot',
        'image': f'data:image/png;base64,{image_base64}',
        'columns': columns
    }


def visualize_boxplot(data, category_column, value_column):
    """
    카테고리별 박스플롯
    """
    df = pd.DataFrame(data)
    
    if category_column not in df.columns or value_column not in df.columns:
        return {'error': 'Required columns not found'}
    
    df[value_column] = pd.to_numeric(df[value_column], errors='coerce')
    df = df.dropna(subset=[value_column])
    
    fig, ax = plt.subplots(figsize=(10, 6))
    sns.boxplot(data=df, x=category_column, y=value_column, ax=ax)
    apply_korean_labels(title=f'{category_column}별 {value_column} 분포',
                       xlabel=category_column, ylabel=value_column, ax=ax)
    plt.xticks(rotation=45)
    plt.tight_layout()
    
    # Base64로 인코딩
    buffer = io.BytesIO()
    plt.savefig(buffer, format='png', dpi=100)
    buffer.seek(0)
    image_base64 = base64.b64encode(buffer.read()).decode('utf-8')
    plt.close()
    
    return {
        'type': 'visualization',
        'chart_type': 'boxplot',
        'image': f'data:image/png;base64,{image_base64}',
        'category_column': category_column,
        'value_column': value_column
    }


if __name__ == '__main__':
    main()
