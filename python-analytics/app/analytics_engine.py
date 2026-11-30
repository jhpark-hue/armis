#!/usr/bin/env python3
"""
Analytics Engine - 벡터화 조건부 로직 및 고급 분석
Pandas Vectorization 기법 적용

참조: Vectorizing Conditional Logic in Pandas (2025)
- assign() + loc[] 마스킹 방식으로 np.where() 체인 대체
- 대용량 DataFrame 성능 최적화
"""

import pandas as pd
import numpy as np
from typing import Dict, List, Any, Optional, Tuple, Union
from dataclasses import dataclass
from enum import Enum
import warnings

warnings.filterwarnings('ignore')


class AnalysisType(Enum):
    """분석 유형"""
    DESCRIPTIVE = "descriptive"
    CORRELATION = "correlation"
    REGRESSION = "regression"
    CLASSIFICATION = "classification"
    CLUSTERING = "clustering"
    TIME_SERIES = "time_series"
    ANOVA = "anova"
    CHI_SQUARE = "chi_square"


@dataclass
class AnalysisResult:
    """분석 결과"""
    success: bool
    analysis_type: str
    result: Dict[str, Any]
    metadata: Dict[str, Any]
    error: Optional[str] = None


class VectorizedAnalytics:
    """벡터화된 조건부 로직을 사용한 분석 엔진"""
    
    def __init__(self):
        self.df: Optional[pd.DataFrame] = None
    
    def load_data(self, data: Union[List[Dict], pd.DataFrame]) -> 'VectorizedAnalytics':
        """데이터 로드"""
        if isinstance(data, pd.DataFrame):
            self.df = data.copy()
        else:
            self.df = pd.DataFrame(data)
        return self
    
    # ========== 벡터화된 조건부 로직 (np.where 대체) ==========
    
    def categorize_numeric_vectorized(
        self, 
        column: str, 
        bins: List[float], 
        labels: List[str],
        new_column: Optional[str] = None
    ) -> pd.DataFrame:
        """
        숫자 컬럼을 벡터화된 방식으로 범주화
        np.where() 체인 대신 assign() + loc[] 사용
        
        기존 방식 (느림):
        df["category"] = np.where(df["score"] > 90, "A",
                         np.where(df["score"] > 80, "B", "C"))
        
        벡터화 방식 (빠름):
        df = df.assign(category="C")
        df.loc[df["score"] > 80, "category"] = "B"
        df.loc[df["score"] > 90, "category"] = "A"
        """
        if self.df is None:
            raise ValueError("데이터가 로드되지 않았습니다")
        
        target_col = new_column or f"{column}_category"
        result_df = self.df.copy()
        
        # 기본값으로 초기화 (가장 낮은 범주)
        result_df = result_df.assign(**{target_col: labels[-1] if labels else "unknown"})
        
        # 역순으로 조건 적용 (가장 낮은 임계값부터)
        sorted_conditions = sorted(zip(bins, labels), key=lambda x: x[0])
        for threshold, label in sorted_conditions:
            result_df.loc[result_df[column] >= threshold, target_col] = label
        
        self.df = result_df
        return result_df
    
    def apply_conditional_transform_vectorized(
        self,
        column: str,
        conditions: List[Tuple[str, Any, Any]],  # [(operator, value, result), ...]
        default: Any = None,
        new_column: Optional[str] = None
    ) -> pd.DataFrame:
        """
        복잡한 조건부 변환을 벡터화된 방식으로 적용
        
        conditions: [('>', 100, 'high'), ('>', 50, 'medium'), ('>=', 0, 'low')]
        """
        if self.df is None:
            raise ValueError("데이터가 로드되지 않았습니다")
        
        target_col = new_column or f"{column}_transformed"
        result_df = self.df.copy()
        result_df = result_df.assign(**{target_col: default})
        
        # 조건을 역순으로 적용 (마지막 조건이 최우선)
        for operator, value, result in reversed(conditions):
            if operator == '>':
                mask = result_df[column] > value
            elif operator == '>=':
                mask = result_df[column] >= value
            elif operator == '<':
                mask = result_df[column] < value
            elif operator == '<=':
                mask = result_df[column] <= value
            elif operator == '==':
                mask = result_df[column] == value
            elif operator == '!=':
                mask = result_df[column] != value
            elif operator == 'in':
                mask = result_df[column].isin(value if isinstance(value, list) else [value])
            elif operator == 'contains':
                mask = result_df[column].astype(str).str.contains(str(value), na=False)
            else:
                continue
            
            result_df.loc[mask, target_col] = result
        
        self.df = result_df
        return result_df
    
    def multi_column_conditional_vectorized(
        self,
        conditions: List[Dict[str, Any]],
        new_column: str,
        default: Any = None
    ) -> pd.DataFrame:
        """
        다중 컬럼 조건을 벡터화된 방식으로 처리
        
        conditions: [
            {'columns': {'age': ('>', 30), 'income': ('>', 50000)}, 'result': 'high_value'},
            {'columns': {'age': ('<=', 30), 'income': ('>', 30000)}, 'result': 'potential'},
        ]
        """
        if self.df is None:
            raise ValueError("데이터가 로드되지 않았습니다")
        
        result_df = self.df.copy()
        result_df = result_df.assign(**{new_column: default})
        
        for condition in reversed(conditions):
            combined_mask = pd.Series([True] * len(result_df), index=result_df.index)
            
            for col, (op, val) in condition.get('columns', {}).items():
                if col not in result_df.columns:
                    continue
                
                if op == '>':
                    combined_mask &= result_df[col] > val
                elif op == '>=':
                    combined_mask &= result_df[col] >= val
                elif op == '<':
                    combined_mask &= result_df[col] < val
                elif op == '<=':
                    combined_mask &= result_df[col] <= val
                elif op == '==':
                    combined_mask &= result_df[col] == val
                elif op == '!=':
                    combined_mask &= result_df[col] != val
            
            result_df.loc[combined_mask, new_column] = condition.get('result')
        
        self.df = result_df
        return result_df
    
    # ========== 기술 통계 ==========
    
    def descriptive_stats(self, columns: Optional[List[str]] = None) -> AnalysisResult:
        """기술 통계 분석"""
        if self.df is None:
            return AnalysisResult(False, "descriptive", {}, {}, "데이터가 없습니다")
        
        target_cols = columns or self.df.select_dtypes(include=[np.number]).columns.tolist()
        
        stats = {}
        for col in target_cols:
            if col in self.df.columns:
                col_data = self.df[col].dropna()
                stats[col] = {
                    'count': int(len(col_data)),
                    'mean': float(col_data.mean()) if len(col_data) > 0 else None,
                    'std': float(col_data.std()) if len(col_data) > 1 else None,
                    'min': float(col_data.min()) if len(col_data) > 0 else None,
                    'max': float(col_data.max()) if len(col_data) > 0 else None,
                    'median': float(col_data.median()) if len(col_data) > 0 else None,
                    'q1': float(col_data.quantile(0.25)) if len(col_data) > 0 else None,
                    'q3': float(col_data.quantile(0.75)) if len(col_data) > 0 else None,
                    'skewness': float(col_data.skew()) if len(col_data) > 2 else None,
                    'kurtosis': float(col_data.kurtosis()) if len(col_data) > 3 else None,
                }
        
        return AnalysisResult(
            success=True,
            analysis_type="descriptive",
            result=stats,
            metadata={'columns_analyzed': target_cols, 'row_count': len(self.df)}
        )
    
    # ========== 상관관계 분석 ==========
    
    def correlation_analysis(
        self, 
        columns: Optional[List[str]] = None,
        method: str = 'pearson'
    ) -> AnalysisResult:
        """상관관계 분석"""
        if self.df is None:
            return AnalysisResult(False, "correlation", {}, {}, "데이터가 없습니다")
        
        target_cols = columns or self.df.select_dtypes(include=[np.number]).columns.tolist()
        
        if len(target_cols) < 2:
            return AnalysisResult(False, "correlation", {}, {}, "2개 이상의 숫자 컬럼이 필요합니다")
        
        corr_matrix = self.df[target_cols].corr(method=method)
        
        # 상관계수 해석
        interpretations = []
        for i, col1 in enumerate(target_cols):
            for col2 in target_cols[i+1:]:
                corr = corr_matrix.loc[col1, col2]
                if abs(corr) >= 0.7:
                    strength = "강한"
                elif abs(corr) >= 0.4:
                    strength = "중간"
                else:
                    strength = "약한"
                direction = "양의" if corr > 0 else "음의"
                interpretations.append({
                    'columns': [col1, col2],
                    'correlation': float(corr),
                    'interpretation': f"{strength} {direction} 상관관계"
                })
        
        return AnalysisResult(
            success=True,
            analysis_type="correlation",
            result={
                'matrix': corr_matrix.to_dict(),
                'interpretations': sorted(interpretations, key=lambda x: abs(x['correlation']), reverse=True)
            },
            metadata={'method': method, 'columns': target_cols}
        )
    
    # ========== 회귀 분석 ==========
    
    def simple_linear_regression(
        self,
        x_column: str,
        y_column: str
    ) -> AnalysisResult:
        """단순 선형 회귀 분석"""
        if self.df is None:
            return AnalysisResult(False, "regression", {}, {}, "데이터가 없습니다")
        
        try:
            from scipy import stats
            
            x = self.df[x_column].dropna()
            y = self.df[y_column].dropna()
            
            # 공통 인덱스
            common_idx = x.index.intersection(y.index)
            x = x.loc[common_idx]
            y = y.loc[common_idx]
            
            if len(x) < 3:
                return AnalysisResult(False, "regression", {}, {}, "최소 3개 이상의 데이터가 필요합니다")
            
            slope, intercept, r_value, p_value, std_err = stats.linregress(x, y)
            
            return AnalysisResult(
                success=True,
                analysis_type="regression",
                result={
                    'slope': float(slope),
                    'intercept': float(intercept),
                    'r_squared': float(r_value ** 2),
                    'r_value': float(r_value),
                    'p_value': float(p_value),
                    'std_error': float(std_err),
                    'equation': f"y = {slope:.4f}x + {intercept:.4f}"
                },
                metadata={'x_column': x_column, 'y_column': y_column, 'n_samples': len(x)}
            )
        except ImportError:
            return AnalysisResult(False, "regression", {}, {}, "scipy가 설치되지 않았습니다")
        except Exception as e:
            return AnalysisResult(False, "regression", {}, {}, str(e))
    
    # ========== 그룹별 분석 ==========
    
    def group_analysis(
        self,
        group_column: str,
        value_columns: List[str],
        agg_functions: List[str] = ['mean', 'sum', 'count']
    ) -> AnalysisResult:
        """그룹별 집계 분석"""
        if self.df is None:
            return AnalysisResult(False, "group_analysis", {}, {}, "데이터가 없습니다")
        
        try:
            grouped = self.df.groupby(group_column)[value_columns].agg(agg_functions)
            
            # 결과를 딕셔너리로 변환
            result = {}
            for group in grouped.index:
                result[str(group)] = {}
                for col in value_columns:
                    result[str(group)][col] = {}
                    for func in agg_functions:
                        value = grouped.loc[group, (col, func)]
                        result[str(group)][col][func] = float(value) if pd.notna(value) else None
            
            return AnalysisResult(
                success=True,
                analysis_type="group_analysis",
                result=result,
                metadata={
                    'group_column': group_column,
                    'value_columns': value_columns,
                    'agg_functions': agg_functions,
                    'n_groups': len(grouped)
                }
            )
        except Exception as e:
            return AnalysisResult(False, "group_analysis", {}, {}, str(e))
    
    # ========== 이상치 탐지 ==========
    
    def detect_outliers_vectorized(
        self,
        column: str,
        method: str = 'iqr',
        threshold: float = 1.5
    ) -> AnalysisResult:
        """벡터화된 이상치 탐지"""
        if self.df is None:
            return AnalysisResult(False, "outlier_detection", {}, {}, "데이터가 없습니다")
        
        col_data = self.df[column].dropna()
        
        if method == 'iqr':
            q1 = col_data.quantile(0.25)
            q3 = col_data.quantile(0.75)
            iqr = q3 - q1
            lower_bound = q1 - threshold * iqr
            upper_bound = q3 + threshold * iqr
            
            # 벡터화된 마스킹
            outlier_mask = (col_data < lower_bound) | (col_data > upper_bound)
            
        elif method == 'zscore':
            mean = col_data.mean()
            std = col_data.std()
            z_scores = (col_data - mean) / std
            outlier_mask = np.abs(z_scores) > threshold
            lower_bound = mean - threshold * std
            upper_bound = mean + threshold * std
        else:
            return AnalysisResult(False, "outlier_detection", {}, {}, f"지원하지 않는 방법: {method}")
        
        outliers = col_data[outlier_mask]
        
        return AnalysisResult(
            success=True,
            analysis_type="outlier_detection",
            result={
                'n_outliers': int(len(outliers)),
                'outlier_percentage': float(len(outliers) / len(col_data) * 100),
                'outlier_indices': outliers.index.tolist()[:100],  # 최대 100개
                'outlier_values': outliers.tolist()[:100],
                'bounds': {
                    'lower': float(lower_bound),
                    'upper': float(upper_bound)
                }
            },
            metadata={'column': column, 'method': method, 'threshold': threshold}
        )
    
    # ========== 시계열 분석 ==========
    
    def time_series_decomposition(
        self,
        value_column: str,
        date_column: str,
        period: Optional[int] = None
    ) -> AnalysisResult:
        """시계열 분해"""
        if self.df is None:
            return AnalysisResult(False, "time_series", {}, {}, "데이터가 없습니다")
        
        try:
            from statsmodels.tsa.seasonal import seasonal_decompose
            
            df_sorted = self.df.sort_values(date_column)
            ts = df_sorted.set_index(date_column)[value_column]
            
            # 주기 자동 감지
            if period is None:
                period = min(12, len(ts) // 3)
            
            if len(ts) < period * 2:
                return AnalysisResult(False, "time_series", {}, {}, "데이터가 부족합니다")
            
            decomposition = seasonal_decompose(ts, model='additive', period=period)
            
            return AnalysisResult(
                success=True,
                analysis_type="time_series",
                result={
                    'trend': decomposition.trend.dropna().tolist()[-50:],
                    'seasonal': decomposition.seasonal.dropna().tolist()[-50:],
                    'residual': decomposition.resid.dropna().tolist()[-50:]
                },
                metadata={'period': period, 'n_observations': len(ts)}
            )
        except ImportError:
            return AnalysisResult(False, "time_series", {}, {}, "statsmodels가 설치되지 않았습니다")
        except Exception as e:
            return AnalysisResult(False, "time_series", {}, {}, str(e))


# 전역 인스턴스
analytics_engine = VectorizedAnalytics()


MAX_ROWS = 50000  # 최대 행 수 제한
MAX_RESULT_ROWS = 1000  # 결과 반환 최대 행 수

def run_analysis(
    analysis_type: str,
    data: List[Dict[str, Any]],
    params: Dict[str, Any]
) -> Dict[str, Any]:
    """통합 분석 실행 함수"""
    # 데이터 크기 제한
    if len(data) > MAX_ROWS:
        return {
            'success': False,
            'analysis_type': analysis_type,
            'result': {},
            'metadata': {},
            'error': f"데이터가 너무 많습니다. 최대 {MAX_ROWS}행까지 허용됩니다."
        }
    
    engine = VectorizedAnalytics()
    engine.load_data(data)
    
    if analysis_type == 'descriptive':
        result = engine.descriptive_stats(params.get('columns'))
    elif analysis_type == 'correlation':
        result = engine.correlation_analysis(
            params.get('columns'),
            params.get('method', 'pearson')
        )
    elif analysis_type == 'regression':
        result = engine.simple_linear_regression(
            params.get('x_column'),
            params.get('y_column')
        )
    elif analysis_type == 'group_analysis':
        result = engine.group_analysis(
            params.get('group_column'),
            params.get('value_columns', []),
            params.get('agg_functions', ['mean', 'sum', 'count'])
        )
    elif analysis_type == 'outlier_detection':
        result = engine.detect_outliers_vectorized(
            params.get('column'),
            params.get('method', 'iqr'),
            params.get('threshold', 1.5)
        )
    elif analysis_type == 'categorize':
        engine.categorize_numeric_vectorized(
            params.get('column'),
            params.get('bins', []),
            params.get('labels', []),
            params.get('new_column')
        )
        result = AnalysisResult(
            success=True,
            analysis_type='categorize',
            result={'data': engine.df.to_dict('records')[:MAX_RESULT_ROWS]},
            metadata={'column': params.get('column'), 'total_rows': len(engine.df), 'returned_rows': min(len(engine.df), MAX_RESULT_ROWS)}
        )
    elif analysis_type == 'time_series':
        result = engine.time_series_decomposition(
            params.get('value_column'),
            params.get('date_column'),
            params.get('period')
        )
    else:
        result = AnalysisResult(
            success=False,
            analysis_type=analysis_type,
            result={},
            metadata={},
            error=f"지원하지 않는 분석 유형: {analysis_type}"
        )
    
    return {
        'success': result.success,
        'analysis_type': result.analysis_type,
        'result': result.result,
        'metadata': result.metadata,
        'error': result.error
    }
