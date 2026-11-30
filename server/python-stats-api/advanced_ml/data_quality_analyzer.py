"""
데이터 품질 분석 모듈 (EDA 확장)

결측값 분석, 데이터 타입 검사, 이상값 탐지, 
자동 정제 전략 추천 기능 제공
"""
import pandas as pd
import numpy as np
from typing import Dict, Any, List, Optional
from scipy import stats
import warnings

warnings.filterwarnings('ignore')


class DataQualityAnalyzer:
    """데이터 품질 종합 분석기"""
    
    def __init__(self):
        self.df = None
        self.report = {}
        
    def analyze(self, data: pd.DataFrame) -> Dict[str, Any]:
        """
        데이터 품질 종합 분석 수행
        
        Args:
            data: 분석할 데이터프레임
            
        Returns:
            품질 분석 결과 딕셔너리
        """
        try:
            self.df = data.copy()
            n_rows, n_cols = self.df.shape
            
            missing_analysis = self._analyze_missing_values()
            
            dtype_analysis = self._analyze_data_types()
            
            outlier_analysis = self._analyze_outliers()
            
            quality_score = self._calculate_quality_score(
                missing_analysis, dtype_analysis, outlier_analysis
            )
            
            cleaning_recommendations = self._generate_cleaning_recommendations(
                missing_analysis, dtype_analysis, outlier_analysis
            )
            
            summary_stats = self._get_summary_statistics()
            
            return {
                "success": True,
                "analysis_type": "data_quality_report",
                "dataset_shape": {
                    "rows": n_rows,
                    "columns": n_cols,
                    "total_cells": n_rows * n_cols
                },
                "quality_score": quality_score,
                "missing_values": missing_analysis,
                "data_types": dtype_analysis,
                "outliers": outlier_analysis,
                "summary_statistics": summary_stats,
                "cleaning_recommendations": cleaning_recommendations
            }
            
        except Exception as e:
            return {
                "success": False,
                "error": str(e),
                "analysis_type": "data_quality_report"
            }
    
    def _analyze_missing_values(self) -> Dict[str, Any]:
        """결측값 분석"""
        total_cells = self.df.size
        total_missing = self.df.isnull().sum().sum()
        missing_ratio = (total_missing / total_cells * 100) if total_cells > 0 else 0
        
        column_missing = []
        for col in self.df.columns:
            missing_count = self.df[col].isnull().sum()
            col_total = len(self.df)
            missing_pct = (missing_count / col_total * 100) if col_total > 0 else 0
            
            if missing_count > 0:
                column_missing.append({
                    "column": col,
                    "missing_count": int(missing_count),
                    "missing_pct": round(missing_pct, 2),
                    "severity": self._get_missing_severity(missing_pct)
                })
        
        column_missing.sort(key=lambda x: x['missing_pct'], reverse=True)
        
        rows_with_any_missing = self.df.isnull().any(axis=1).sum()
        complete_rows = len(self.df) - rows_with_any_missing
        
        return {
            "total_missing": int(total_missing),
            "total_cells": int(total_cells),
            "missing_ratio_pct": round(missing_ratio, 2),
            "columns_with_missing": len(column_missing),
            "column_details": column_missing[:20],
            "complete_rows": int(complete_rows),
            "rows_with_missing": int(rows_with_any_missing),
            "complete_rows_pct": round(complete_rows / len(self.df) * 100, 2) if len(self.df) > 0 else 0
        }
    
    def _get_missing_severity(self, pct: float) -> str:
        """결측값 심각도 판정"""
        if pct == 0:
            return "none"
        elif pct < 5:
            return "low"
        elif pct < 20:
            return "medium"
        elif pct < 50:
            return "high"
        else:
            return "critical"
    
    def _analyze_data_types(self) -> Dict[str, Any]:
        """데이터 타입 분석"""
        type_summary = {
            "numeric": [],
            "categorical": [],
            "datetime": [],
            "text": [],
            "boolean": [],
            "mixed": []
        }
        
        column_types = []
        
        for col in self.df.columns:
            dtype = str(self.df[col].dtype)
            non_null = self.df[col].dropna()
            unique_count = non_null.nunique()
            unique_ratio = unique_count / len(non_null) if len(non_null) > 0 else 0
            
            inferred_type = self._infer_column_type(self.df[col], dtype, unique_ratio)
            
            col_info = {
                "column": col,
                "dtype": dtype,
                "inferred_type": inferred_type,
                "unique_count": int(unique_count),
                "unique_ratio_pct": round(unique_ratio * 100, 2)
            }
            
            column_types.append(col_info)
            type_summary[inferred_type].append(col)
        
        return {
            "column_details": column_types,
            "type_counts": {k: len(v) for k, v in type_summary.items()},
            "type_summary": type_summary
        }
    
    def _infer_column_type(self, series: pd.Series, dtype: str, unique_ratio: float) -> str:
        """컬럼 타입 추론"""
        if 'datetime' in dtype or 'date' in dtype:
            return "datetime"
        elif 'bool' in dtype:
            return "boolean"
        elif 'int' in dtype or 'float' in dtype:
            if unique_ratio < 0.05 and series.nunique() <= 10:
                return "categorical"
            return "numeric"
        elif 'object' in dtype or 'string' in dtype:
            non_null = series.dropna()
            if len(non_null) == 0:
                return "text"
            
            avg_len = non_null.astype(str).str.len().mean()
            if avg_len > 50:
                return "text"
            elif unique_ratio < 0.1 or series.nunique() <= 20:
                return "categorical"
            else:
                return "text"
        else:
            return "mixed"
    
    def _analyze_outliers(self) -> Dict[str, Any]:
        """이상값 분석 (IQR 방식)"""
        numeric_cols = self.df.select_dtypes(include=[np.number]).columns
        
        outlier_columns = []
        total_outliers = 0
        
        for col in numeric_cols:
            series = self.df[col].dropna()
            if len(series) < 10:
                continue
                
            Q1 = series.quantile(0.25)
            Q3 = series.quantile(0.75)
            IQR = Q3 - Q1
            
            lower_bound = Q1 - 1.5 * IQR
            upper_bound = Q3 + 1.5 * IQR
            
            outliers = series[(series < lower_bound) | (series > upper_bound)]
            outlier_count = len(outliers)
            outlier_pct = (outlier_count / len(series) * 100) if len(series) > 0 else 0
            
            if outlier_count > 0:
                total_outliers += outlier_count
                outlier_columns.append({
                    "column": col,
                    "outlier_count": int(outlier_count),
                    "outlier_pct": round(outlier_pct, 2),
                    "lower_bound": round(float(lower_bound), 4),
                    "upper_bound": round(float(upper_bound), 4),
                    "min_value": round(float(series.min()), 4),
                    "max_value": round(float(series.max()), 4),
                    "severity": "high" if outlier_pct > 10 else ("medium" if outlier_pct > 5 else "low")
                })
        
        outlier_columns.sort(key=lambda x: x['outlier_pct'], reverse=True)
        
        return {
            "total_outliers": int(total_outliers),
            "columns_with_outliers": len(outlier_columns),
            "numeric_columns_analyzed": len(numeric_cols),
            "column_details": outlier_columns[:15]
        }
    
    def _calculate_quality_score(self, missing: Dict, dtypes: Dict, outliers: Dict) -> Dict[str, Any]:
        """데이터 품질 점수 계산 (100점 만점)"""
        missing_score = max(0, 100 - missing['missing_ratio_pct'] * 2)
        
        completeness_score = missing['complete_rows_pct']
        
        total_cols = len(self.df.columns)
        problematic_cols = missing['columns_with_missing'] + outliers['columns_with_outliers']
        consistency_score = max(0, 100 - (problematic_cols / total_cols * 50)) if total_cols > 0 else 100
        
        overall_score = (missing_score * 0.4 + completeness_score * 0.3 + consistency_score * 0.3)
        
        if overall_score >= 90:
            grade = "A"
            grade_korean = "우수"
        elif overall_score >= 75:
            grade = "B"
            grade_korean = "양호"
        elif overall_score >= 60:
            grade = "C"
            grade_korean = "보통"
        elif overall_score >= 40:
            grade = "D"
            grade_korean = "주의"
        else:
            grade = "F"
            grade_korean = "심각"
        
        return {
            "overall_score": round(overall_score, 1),
            "grade": grade,
            "grade_korean": grade_korean,
            "component_scores": {
                "missing_data_score": round(missing_score, 1),
                "completeness_score": round(completeness_score, 1),
                "consistency_score": round(consistency_score, 1)
            }
        }
    
    def _generate_cleaning_recommendations(self, missing: Dict, dtypes: Dict, outliers: Dict) -> List[Dict[str, Any]]:
        """데이터 정제 전략 추천"""
        recommendations = []
        
        for col_info in missing['column_details'][:5]:
            col = col_info['column']
            pct = col_info['missing_pct']
            
            col_dtype = None
            for dt in dtypes['column_details']:
                if dt['column'] == col:
                    col_dtype = dt['inferred_type']
                    break
            
            if pct > 50:
                strategy = "drop_column"
                strategy_korean = "컬럼 삭제"
                reason = f"결측값이 50% 이상({pct}%)으로 분석에 부적합"
            elif pct > 20:
                if col_dtype == 'numeric':
                    strategy = "fill_median"
                    strategy_korean = "중앙값으로 대체"
                    reason = f"결측값 {pct}%, 수치형 데이터는 중앙값 대체 권장"
                else:
                    strategy = "fill_mode"
                    strategy_korean = "최빈값으로 대체"
                    reason = f"결측값 {pct}%, 범주형 데이터는 최빈값 대체 권장"
            elif pct > 5:
                if col_dtype == 'numeric':
                    strategy = "fill_mean"
                    strategy_korean = "평균값으로 대체"
                    reason = f"결측값 {pct}%, 분포가 정규에 가까우면 평균값 사용"
                else:
                    strategy = "fill_mode"
                    strategy_korean = "최빈값으로 대체"
                    reason = f"결측값 {pct}%, 최빈값 대체 권장"
            else:
                strategy = "drop_rows"
                strategy_korean = "해당 행 삭제"
                reason = f"결측값이 적음({pct}%), 행 삭제로 데이터 손실 최소화"
            
            recommendations.append({
                "column": col,
                "issue_type": "missing_values",
                "issue_type_korean": "결측값",
                "strategy": strategy,
                "strategy_korean": strategy_korean,
                "reason": reason,
                "priority": "high" if pct > 20 else ("medium" if pct > 5 else "low")
            })
        
        for outlier_info in outliers['column_details'][:3]:
            col = outlier_info['column']
            pct = outlier_info['outlier_pct']
            
            if pct > 10:
                strategy = "cap_outliers"
                strategy_korean = "이상값 상한/하한 적용"
                reason = f"이상값이 {pct}%로 많음, IQR 범위 내로 제한 권장"
            elif pct > 5:
                strategy = "log_transform"
                strategy_korean = "로그 변환 적용"
                reason = f"이상값 {pct}%, 로그 변환으로 분포 정규화 권장"
            else:
                strategy = "keep_or_remove"
                strategy_korean = "분석 목적에 따라 결정"
                reason = f"이상값 {pct}%로 적음, 도메인 지식 기반 판단 필요"
            
            recommendations.append({
                "column": col,
                "issue_type": "outliers",
                "issue_type_korean": "이상값",
                "strategy": strategy,
                "strategy_korean": strategy_korean,
                "reason": reason,
                "priority": "high" if pct > 10 else ("medium" if pct > 5 else "low")
            })
        
        recommendations.sort(key=lambda x: {"high": 0, "medium": 1, "low": 2}.get(x['priority'], 3))
        
        return recommendations
    
    def _get_summary_statistics(self) -> Dict[str, Any]:
        """기술 통계 요약"""
        numeric_cols = self.df.select_dtypes(include=[np.number]).columns
        
        stats_list = []
        for col in numeric_cols[:10]:
            series = self.df[col].dropna()
            if len(series) == 0:
                continue
                
            stats_list.append({
                "column": col,
                "count": int(len(series)),
                "mean": round(float(series.mean()), 4),
                "std": round(float(series.std()), 4),
                "min": round(float(series.min()), 4),
                "q25": round(float(series.quantile(0.25)), 4),
                "median": round(float(series.median()), 4),
                "q75": round(float(series.quantile(0.75)), 4),
                "max": round(float(series.max()), 4),
                "skewness": round(float(series.skew()), 4),
                "kurtosis": round(float(series.kurtosis()), 4)
            })
        
        return {
            "numeric_columns": len(numeric_cols),
            "column_stats": stats_list
        }


def analyze_data_quality(data: pd.DataFrame) -> Dict[str, Any]:
    """데이터 품질 분석 실행 헬퍼 함수"""
    analyzer = DataQualityAnalyzer()
    return analyzer.analyze(data)
