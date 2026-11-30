"""
카이제곱 검정 + Cramér's V 분석 모듈
고객 구매 패턴의 연관성 분석
"""

import pandas as pd
import numpy as np
from typing import Dict, Any, List, Optional
from dataclasses import dataclass
from scipy.stats import chi2_contingency
from scipy.stats import chi2


@dataclass
class ChiSquareResult:
    """카이제곱 검정 결과"""
    chi2_stat: float
    p_value: float
    dof: int
    cramers_v: float
    is_significant: bool
    expected_freq: np.ndarray
    observed_freq: np.ndarray


class CustomerPatternChiSquareAnalyzer:
    """
    고객 구매 패턴 카이제곱 분석기
    
    연령대, 권역, 요일, 거리, 노선 등의 변수 간 연관성 분석
    """
    
    def __init__(self, df: pd.DataFrame):
        self.df = df
        self.results = {}
    
    def analyze_all_patterns(
        self,
        age_col: str = 'age_group',
        target_cols: List[str] = None
    ) -> Dict[str, Any]:
        """
        연령대와 다양한 변수 간의 연관성 분석
        
        Args:
            age_col: 연령대 컬럼
            target_cols: 분석 대상 컬럼 목록
        
        Returns:
            모든 패턴 분석 결과
        """
        if target_cols is None:
            target_cols = ['region', 'weekday_type', 'season', 'distance_category', 'route']
        
        results = {}
        summary = []
        
        for target in target_cols:
            if target in self.df.columns and age_col in self.df.columns:
                result = self.chi_square_test(age_col, target)
                if "error" not in result:
                    results[target] = result
                    summary.append({
                        "target": target,
                        "chi2_stat": result["chi2_stat"],
                        "p_value": result["p_value"],
                        "cramers_v": result["cramers_v"],
                        "is_significant": result["is_significant"],
                        "association_strength": result["association_strength"]
                    })
        
        # Cramér's V 기준 정렬 (연관성 강도)
        summary.sort(key=lambda x: x["cramers_v"], reverse=True)
        
        return {
            "detailed_results": results,
            "summary": summary,
            "strongest_association": summary[0] if summary else None,
            "interpretation": self._generate_interpretation(summary)
        }
    
    def chi_square_test(
        self,
        var1: str,
        var2: str,
        min_expected_freq: float = 5.0
    ) -> Dict[str, Any]:
        """
        두 변수 간 카이제곱 검정 수행
        
        Args:
            var1: 첫 번째 변수 (행)
            var2: 두 번째 변수 (열)
            min_expected_freq: 최소 기대빈도
        
        Returns:
            검정 결과
        """
        if var1 not in self.df.columns or var2 not in self.df.columns:
            return {"error": f"컬럼 누락: {var1} 또는 {var2}"}
        
        # 교차표 생성
        contingency_table = pd.crosstab(self.df[var1], self.df[var2])
        
        if contingency_table.size == 0:
            return {"error": "교차표 생성 실패"}
        
        try:
            # 카이제곱 검정
            chi2_stat, p_value, dof, expected = chi2_contingency(contingency_table)
            
            # Cramér's V 계산
            n = contingency_table.sum().sum()
            min_dim = min(contingency_table.shape) - 1
            cramers_v = np.sqrt(chi2_stat / (n * min_dim)) if min_dim > 0 else 0
            
            # 기대빈도 검사
            low_expected = (expected < min_expected_freq).sum()
            low_expected_pct = low_expected / expected.size * 100
            
            # 연관성 강도 해석
            association = self._interpret_cramers_v(cramers_v)
            
            # 표준화 잔차 계산 (히트맵 시각화용)
            std_residuals = (contingency_table.values - expected) / np.sqrt(expected)
            std_residuals_df = pd.DataFrame(
                std_residuals,
                index=contingency_table.index,
                columns=contingency_table.columns
            )
            
            # 히트맵 데이터 생성
            heatmap_data = self._generate_heatmap_data(
                contingency_table, std_residuals_df, var1, var2
            )
            
            return {
                "chi2_stat": float(chi2_stat),
                "p_value": float(p_value),
                "dof": int(dof),
                "cramers_v": float(cramers_v),
                "is_significant": p_value < 0.05,
                "association_strength": association,
                "sample_size": int(n),
                "contingency_table": contingency_table.to_dict(),
                "standardized_residuals": std_residuals_df.to_dict(),
                "heatmap_data": heatmap_data,
                "warning": f"기대빈도 5 미만 셀: {low_expected_pct:.1f}%" if low_expected_pct > 20 else None,
                "interpretation": self._generate_single_interpretation(
                    var1, var2, chi2_stat, p_value, cramers_v
                )
            }
            
        except Exception as e:
            return {"error": f"검정 실패: {str(e)}"}
    
    def _interpret_cramers_v(self, v: float) -> str:
        """Cramér's V 해석"""
        if v >= 0.5:
            return "매우 강한 연관성"
        elif v >= 0.3:
            return "강한 연관성"
        elif v >= 0.2:
            return "중간 연관성"
        elif v >= 0.1:
            return "약한 연관성"
        else:
            return "매우 약한 연관성"
    
    def _generate_heatmap_data(
        self,
        contingency_table: pd.DataFrame,
        std_residuals: pd.DataFrame,
        var1: str,
        var2: str
    ) -> Dict[str, Any]:
        """
        프론트엔드 히트맵 시각화용 데이터 생성
        
        Args:
            contingency_table: 교차표
            std_residuals: 표준화 잔차
            var1: 행 변수명
            var2: 열 변수명
        
        Returns:
            히트맵 시각화 데이터
        """
        var_names = {
            'age_group': '연령대',
            'region': '권역',
            'weekday_type': '주중/주말',
            'season': '계절',
            'distance_category': '거리구간',
            'route': '노선',
            'train_class': '열차등급'
        }
        
        # 히트맵 셀 데이터 생성
        cells = []
        for i, row_label in enumerate(contingency_table.index):
            for j, col_label in enumerate(contingency_table.columns):
                observed = int(contingency_table.iloc[i, j])
                residual = float(std_residuals.iloc[i, j])
                
                # 색상 강도 계산 (-4 ~ +4 범위로 정규화)
                color_intensity = max(-4, min(4, residual))
                
                # 해석 생성
                if abs(residual) > 2:
                    if residual > 0:
                        interpretation = f"기대치보다 높음 (잔차: {residual:.2f})"
                        highlight = "high"
                    else:
                        interpretation = f"기대치보다 낮음 (잔차: {residual:.2f})"
                        highlight = "low"
                else:
                    interpretation = "기대치 수준"
                    highlight = "normal"
                
                cells.append({
                    "row": str(row_label),
                    "col": str(col_label),
                    "value": observed,
                    "residual": round(residual, 2),
                    "colorIntensity": round(color_intensity, 2),
                    "interpretation": interpretation,
                    "highlight": highlight
                })
        
        return {
            "type": "chi_square_heatmap",
            "title": f"{var_names.get(var1, var1)} vs {var_names.get(var2, var2)} 연관성 분석",
            "xAxisLabel": var_names.get(var2, var2),
            "yAxisLabel": var_names.get(var1, var1),
            "xCategories": [str(c) for c in contingency_table.columns.tolist()],
            "yCategories": [str(r) for r in contingency_table.index.tolist()],
            "cells": cells,
            "legend": {
                "title": "표준화 잔차",
                "description": "빨간색: 기대치보다 높음 | 파란색: 기대치보다 낮음",
                "scale": [-4, -2, 0, 2, 4],
                "colors": ["#2563eb", "#93c5fd", "#ffffff", "#fca5a5", "#dc2626"]
            }
        }
    
    def _generate_single_interpretation(
        self,
        var1: str,
        var2: str,
        chi2: float,
        p_value: float,
        cramers_v: float
    ) -> str:
        """개별 검정 결과 해석"""
        var_names = {
            'age_group': '연령대',
            'region': '권역',
            'weekday_type': '주중/주말',
            'season': '계절',
            'distance_category': '거리구간',
            'route': '노선',
            'train_class': '열차등급'
        }
        
        v1_name = var_names.get(var1, var1)
        v2_name = var_names.get(var2, var2)
        
        if p_value >= 0.05:
            return f"{v1_name}에 따른 {v2_name} 이용패턴에 유의한 차이가 없음"
        
        strength = self._interpret_cramers_v(cramers_v)
        return f"{v1_name}에 따라 {v2_name} 이용패턴에 유의한 차이 존재 ({strength}, V={cramers_v:.3f})"
    
    def _generate_interpretation(self, summary: List[Dict]) -> str:
        """전체 분석 결과 해석"""
        if not summary:
            return "분석 결과 없음"
        
        significant = [s for s in summary if s["is_significant"]]
        
        if not significant:
            return "연령대와 모든 이용패턴 변수 간에 유의한 연관성이 없음"
        
        # 가장 강한 연관성
        strongest = significant[0]
        
        var_names = {
            'region': '권역별 이용패턴',
            'weekday_type': '주중/주말 이용패턴',
            'season': '계절별 이용패턴',
            'distance_category': '거리별 이용패턴',
            'route': '노선별 이용패턴'
        }
        
        strongest_name = var_names.get(strongest["target"], strongest["target"])
        
        parts = [
            f"연령대와 가장 관련이 깊은 변수는 '{strongest_name}' (V={strongest['cramers_v']:.3f})",
            f"총 {len(significant)}개 변수에서 유의미한 연관성 확인"
        ]
        
        # 연관성 강도별 분류
        strong = [s for s in significant if s["cramers_v"] >= 0.1]
        weak = [s for s in significant if s["cramers_v"] < 0.1]
        
        if weak:
            weak_names = [var_names.get(s["target"], s["target"]) for s in weak]
            parts.append(f"단, {', '.join(weak_names)}의 연관성 강도는 상대적으로 약함")
        
        return ". ".join(parts)
    
    def analyze_by_category(
        self,
        category_col: str,
        target_col: str
    ) -> Dict[str, Any]:
        """
        특정 카테고리별 세부 분석
        
        Args:
            category_col: 카테고리 컬럼 (예: 연령대)
            target_col: 대상 컬럼 (예: 권역)
        
        Returns:
            카테고리별 비율 분석
        """
        if category_col not in self.df.columns or target_col not in self.df.columns:
            return {"error": "컬럼 누락"}
        
        # 교차표
        cross = pd.crosstab(
            self.df[category_col], 
            self.df[target_col], 
            normalize='index'
        ) * 100
        
        # 추세 분석
        trend_analysis = {}
        for target_val in cross.columns:
            values = cross[target_val].values
            if len(values) >= 2:
                trend = values[-1] - values[0]
                trend_analysis[str(target_val)] = {
                    "start_pct": float(values[0]),
                    "end_pct": float(values[-1]),
                    "change": float(trend),
                    "trend": "증가" if trend > 0 else "감소" if trend < 0 else "유지"
                }
        
        return {
            "distribution": cross.to_dict(),
            "trend_analysis": trend_analysis,
            "category_order": list(cross.index)
        }
    
    def bonferroni_correction(
        self,
        results: List[Dict],
        alpha: float = 0.05
    ) -> Dict[str, Any]:
        """
        본페로니 교정 적용
        
        Args:
            results: 개별 검정 결과 목록
            alpha: 유의수준 (기본: 0.05)
        
        Returns:
            교정된 결과
        """
        n_tests = len(results)
        corrected_alpha = alpha / n_tests
        
        corrected_results = []
        for r in results:
            if "error" not in r:
                is_significant_bonferroni = r["p_value"] < corrected_alpha
                corrected_results.append({
                    **r,
                    "bonferroni_alpha": corrected_alpha,
                    "bonferroni_significant": is_significant_bonferroni
                })
        
        significant_count = sum(1 for r in corrected_results if r.get("bonferroni_significant", False))
        
        return {
            "original_alpha": alpha,
            "corrected_alpha": corrected_alpha,
            "n_tests": n_tests,
            "significant_count": significant_count,
            "results": corrected_results
        }
