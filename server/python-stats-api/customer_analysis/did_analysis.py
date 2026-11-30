"""
이중차분법 (Difference-in-Differences) 분석 모듈
마케팅 효과(할인 정책) 분석을 위한 통계적 기법
"""

import pandas as pd
import numpy as np
from typing import Dict, Any, List, Optional
from dataclasses import dataclass
from scipy import stats
import statsmodels.api as sm


@dataclass
class DIDResult:
    """이중차분법 분석 결과"""
    treatment_effect: float
    std_error: float
    t_value: float
    p_value: float
    ci_lower: float
    ci_upper: float
    is_significant: bool
    
    # 기술통계
    treatment_pre_mean: float
    treatment_post_mean: float
    control_pre_mean: float
    control_post_mean: float
    
    # 변화량
    treatment_change: float
    control_change: float


class DifferenceInDifferencesAnalyzer:
    """
    이중차분법 분석기
    
    마케팅 효과(할인 정책)를 측정하기 위한 통계적 기법
    - 처치집단(할인 받은 그룹)과 대조집단(할인 받지 않은 그룹) 간 비교
    - 할인 전후의 운송수익 변화 측정
    """
    
    def __init__(self, df: pd.DataFrame):
        self.df = df
        self.results = {}
    
    def analyze(
        self,
        outcome_col: str,
        treatment_col: str,
        period_col: str,
        group_col: Optional[str] = None,
        control_vars: Optional[List[str]] = None
    ) -> Dict[str, Any]:
        """
        이중차분법 분석 수행
        
        Args:
            outcome_col: 종속변수 (예: 운송수익)
            treatment_col: 처치 여부 (0: 미할인, 1: 할인)
            period_col: 기간 (0: 할인 전, 1: 할인 중/후)
            group_col: 그룹 변수 (예: 노선)
            control_vars: 통제변수 목록
        
        Returns:
            분석 결과 딕셔너리
        """
        required_cols = [outcome_col, treatment_col, period_col]
        missing = [c for c in required_cols if c not in self.df.columns]
        if missing:
            return {"error": f"필수 컬럼 누락: {missing}"}
        
        # 전체 분석
        overall_result = self._run_did_regression(
            outcome_col, treatment_col, period_col, control_vars
        )
        
        # overall_result가 None인 경우 에러 반환
        if overall_result is None:
            return {"error": "DID 분석 실패: 데이터가 부족하거나 (최소 50행 필요) 분석 조건이 충족되지 않습니다"}
        
        result = {
            "overall": self._format_did_result(overall_result),
            "descriptive_stats": self._get_descriptive_stats(
                outcome_col, treatment_col, period_col
            )
        }
        
        # 그룹별 분석 (예: 노선별)
        if group_col and group_col in self.df.columns:
            group_results = {}
            for group in self.df[group_col].unique():
                group_df = self.df[self.df[group_col] == group]
                if len(group_df) > 100:  # 최소 표본 크기 확인
                    group_result = self._run_did_regression_on_df(
                        group_df, outcome_col, treatment_col, period_col, control_vars
                    )
                    if group_result:
                        group_results[str(group)] = self._format_did_result(group_result)
            
            result["by_group"] = group_results
        
        return result
    
    def _run_did_regression(
        self,
        outcome_col: str,
        treatment_col: str,
        period_col: str,
        control_vars: Optional[List[str]] = None
    ) -> Optional[DIDResult]:
        """전체 데이터에 대해 DID 회귀분석 수행"""
        return self._run_did_regression_on_df(
            self.df, outcome_col, treatment_col, period_col, control_vars
        )
    
    def _run_did_regression_on_df(
        self,
        df: pd.DataFrame,
        outcome_col: str,
        treatment_col: str,
        period_col: str,
        control_vars: Optional[List[str]] = None
    ) -> Optional[DIDResult]:
        """특정 데이터프레임에 대해 DID 회귀분석 수행"""
        try:
            # 데이터 준비
            df = df.dropna(subset=[outcome_col, treatment_col, period_col])
            
            if len(df) < 50:
                return None
            
            Y = df[outcome_col].values
            treatment = df[treatment_col].values
            post = df[period_col].values
            interaction = treatment * post
            
            # 설계행렬 구성
            X = np.column_stack([np.ones(len(df)), treatment, post, interaction])
            
            # 통제변수 추가
            if control_vars:
                for var in control_vars:
                    if var in df.columns:
                        X = np.column_stack([X, df[var].values])
            
            # OLS 회귀분석
            model = sm.OLS(Y, X)
            results = model.fit()
            
            # DID 효과 추출 (상호작용항 계수)
            did_coef = results.params[3]  # interaction term
            did_se = results.bse[3]
            did_t = results.tvalues[3]
            did_p = results.pvalues[3]
            ci = results.conf_int()[3]
            
            # 기술통계
            treatment_pre = df[(df[treatment_col] == 1) & (df[period_col] == 0)][outcome_col]
            treatment_post = df[(df[treatment_col] == 1) & (df[period_col] == 1)][outcome_col]
            control_pre = df[(df[treatment_col] == 0) & (df[period_col] == 0)][outcome_col]
            control_post = df[(df[treatment_col] == 0) & (df[period_col] == 1)][outcome_col]
            
            return DIDResult(
                treatment_effect=float(did_coef),
                std_error=float(did_se),
                t_value=float(did_t),
                p_value=float(did_p),
                ci_lower=float(ci[0]),
                ci_upper=float(ci[1]),
                is_significant=did_p < 0.05,
                treatment_pre_mean=float(treatment_pre.mean()) if len(treatment_pre) > 0 else 0,
                treatment_post_mean=float(treatment_post.mean()) if len(treatment_post) > 0 else 0,
                control_pre_mean=float(control_pre.mean()) if len(control_pre) > 0 else 0,
                control_post_mean=float(control_post.mean()) if len(control_post) > 0 else 0,
                treatment_change=float(treatment_post.mean() - treatment_pre.mean()) if len(treatment_pre) > 0 and len(treatment_post) > 0 else 0,
                control_change=float(control_post.mean() - control_pre.mean()) if len(control_pre) > 0 and len(control_post) > 0 else 0
            )
            
        except Exception as e:
            print(f"DID 분석 오류: {str(e)}")
            return None
    
    def _format_did_result(self, result: DIDResult) -> Dict[str, Any]:
        """DID 결과를 딕셔너리로 변환"""
        if result is None:
            return {"error": "분석 실패"}
        
        return {
            "treatment_effect": result.treatment_effect,
            "std_error": result.std_error,
            "t_value": result.t_value,
            "p_value": result.p_value,
            "confidence_interval": {
                "lower": result.ci_lower,
                "upper": result.ci_upper
            },
            "is_significant": result.is_significant,
            "descriptive": {
                "treatment_pre_mean": result.treatment_pre_mean,
                "treatment_post_mean": result.treatment_post_mean,
                "control_pre_mean": result.control_pre_mean,
                "control_post_mean": result.control_post_mean,
                "treatment_change": result.treatment_change,
                "control_change": result.control_change
            },
            "interpretation": self._interpret_result(result)
        }
    
    def _interpret_result(self, result: DIDResult) -> str:
        """결과 해석 문자열 생성"""
        if not result.is_significant:
            return "할인 정책의 효과가 통계적으로 유의하지 않음"
        
        effect_direction = "증가" if result.treatment_effect > 0 else "감소"
        effect_size = abs(result.treatment_effect)
        
        # 효과 크기 해석
        pct_change = 0
        if result.treatment_pre_mean > 0:
            pct_change = (result.treatment_effect / result.treatment_pre_mean) * 100
        
        return f"할인 정책으로 인해 운송수익이 약 {effect_size:.0f}원 {effect_direction} (약 {abs(pct_change):.1f}% 변화, p<0.05)"
    
    def _get_descriptive_stats(
        self,
        outcome_col: str,
        treatment_col: str,
        period_col: str
    ) -> Dict[str, Any]:
        """기술통계 요약"""
        stats = {}
        
        for treatment_val, treatment_name in [(0, "control"), (1, "treatment")]:
            for period_val, period_name in [(0, "pre"), (1, "post")]:
                subset = self.df[
                    (self.df[treatment_col] == treatment_val) & 
                    (self.df[period_col] == period_val)
                ][outcome_col]
                
                key = f"{treatment_name}_{period_name}"
                stats[key] = {
                    "mean": float(subset.mean()) if len(subset) > 0 else 0,
                    "std": float(subset.std()) if len(subset) > 0 else 0,
                    "count": int(len(subset)),
                    "min": float(subset.min()) if len(subset) > 0 else 0,
                    "max": float(subset.max()) if len(subset) > 0 else 0
                }
        
        return stats
    
    def test_parallel_trends(
        self,
        outcome_col: str,
        treatment_col: str,
        time_col: str,
        pre_periods: List[Any]
    ) -> Dict[str, Any]:
        """
        평행추세 가정 검정
        
        DID의 핵심 가정인 평행추세(Parallel Trends)를 검정
        할인 정책 시행 전 기간에 처치군과 대조군의 추세가 유사해야 함
        """
        pre_data = self.df[self.df[time_col].isin(pre_periods)]
        
        # 각 기간별 평균 계산
        trends = pre_data.groupby([time_col, treatment_col])[outcome_col].mean().unstack()
        
        if trends.empty or trends.shape[1] < 2:
            return {"error": "평행추세 검정을 위한 데이터 부족"}
        
        # 추세 차이 계산
        treatment_trend = trends[1].values if 1 in trends.columns else []
        control_trend = trends[0].values if 0 in trends.columns else []
        
        if len(treatment_trend) < 2 or len(control_trend) < 2:
            return {"error": "평행추세 검정을 위한 기간 데이터 부족"}
        
        # 추세 기울기 비교
        x = np.arange(len(treatment_trend))
        treatment_slope = np.polyfit(x, treatment_trend, 1)[0]
        control_slope = np.polyfit(x, control_trend, 1)[0]
        
        slope_diff = abs(treatment_slope - control_slope)
        
        return {
            "treatment_slope": float(treatment_slope),
            "control_slope": float(control_slope),
            "slope_difference": float(slope_diff),
            "parallel_assumption_holds": slope_diff < abs(treatment_slope) * 0.2,
            "interpretation": "평행추세 가정 충족" if slope_diff < abs(treatment_slope) * 0.2 else "평행추세 가정 위배 가능성"
        }
