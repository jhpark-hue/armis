import pandas as pd
import numpy as np
import matplotlib.pyplot as plt
import seaborn as sns
from scipy.stats import chi2_contingency
from typing import List, Dict, Any, Tuple, Optional
import warnings
import logging
from dataclasses import dataclass

warnings.filterwarnings('ignore')


def setup_logger(name: str = __name__, level: int = logging.INFO) -> logging.Logger:
    """로거 설정"""
    logger = logging.getLogger(name)
    
    # 이미 핸들러가 있으면 중복 생성 방지
    if logger.handlers:
        return logger
    
    logger.setLevel(level)
    
    # 콘솔 핸들러 생성
    console_handler = logging.StreamHandler()
    console_handler.setLevel(level)
    
    # 포매터 설정
    formatter = logging.Formatter(
        '%(asctime)s - %(name)s - %(levelname)s - %(message)s',
        datefmt='%Y-%m-%d %H:%M:%S'
    )
    console_handler.setFormatter(formatter)
    
    logger.addHandler(console_handler)
    return logger


@dataclass
class HealthItemConfig:
    """건강검진 항목 설정"""
    general_health_items = [
        '간장질환_범주', '고혈압_범주', '당뇨_범주', '비만_범주',
        '이상지질혈증_범주', '신장질환_범주', '기타흉부질환_범주',
        '난청_범주', '빈혈_범주', '기타_일반_범주'
    ]
    
    special_health_items = [
        '심혈관계_특수_범주', '신경계_특수_범주', '위장관계_특수_범주',
        '내분비계_특수_범주', '호흡기계_특수_범주'
    ]


@dataclass
class ChiSquareResult:
    """카이제곱 검정 결과 저장 클래스"""
    item: str
    chi2_stat: float
    p_value: float
    dof: int
    cramers_v: float
    contingency_table: pd.DataFrame
    expected: np.ndarray
    min_expected: float
    std_residuals: pd.DataFrame
    high_risk_groups: List[Dict[str, Any]]


class ChiSquareAnalyzer:
    """카이제곱 검정 분석기"""
    
    def __init__(self, config: Optional[HealthItemConfig] = None, logger: Optional[logging.Logger] = None):
        self.config = config or HealthItemConfig()
        self.logger = logger or setup_logger(f"{__name__}.{self.__class__.__name__}")
    
    @staticmethod
    def cramers_v(confusion_matrix: np.ndarray) -> float:
        """크래머 V 계수 계산"""
        chi2_stat = chi2_contingency(confusion_matrix)[0]
        n = confusion_matrix.sum()
        phi2 = chi2_stat / n
        r, k = confusion_matrix.shape
        phi2corr = max(0, phi2 - ((k-1)*(r-1))/(n-1))
        rcorr = r - ((r-1)**2)/(n-1)
        kcorr = k - ((k-1)**2)/(n-1)
        
        if min((kcorr-1), (rcorr-1)) == 0:
            return 0
        return np.sqrt(phi2corr / min((kcorr-1), (rcorr-1)))
    
    @staticmethod
    def standardized_residuals(observed: np.ndarray, expected: np.ndarray) -> np.ndarray:
        """표준화 잔차 계산"""
        return (observed - expected) / np.sqrt(expected)
    
    def _identify_high_risk_groups(self, contingency_table: pd.DataFrame, 
                                   std_residuals: np.ndarray) -> List[Dict[str, Any]]:
        """위험 그룹 식별"""
        high_risk_info = []
        high_risk_cells = np.where(np.abs(std_residuals) > 2)
        
        if len(high_risk_cells[0]) > 0:
            for i, j in zip(high_risk_cells[0], high_risk_cells[1]):
                group = contingency_table.index[i]
                status = contingency_table.columns[j]
                residual = std_residuals[i, j]
                
                if residual > 2:
                    risk_type = "고위험"
                    risk_desc = f"높은 발생률 (기대치보다 {residual:.1f}배 높음)"
                else:
                    risk_type = "저위험"
                    risk_desc = f"낮은 발생률 (기대치보다 {abs(residual):.1f}배 낮음)"
                
                high_risk_info.append({
                    'group': group,
                    'status': status,
                    'residual': residual,
                    'risk_type': risk_type,
                    'description': risk_desc
                })
        
        return high_risk_info
    
    def perform_chi_square_test(self, df: pd.DataFrame, independent_var: str, 
                               dependent_vars: List[str], test_name: str) -> List[ChiSquareResult]:
        """카이제곱 검정 수행"""
        results = []
        
        self.logger.info("="*60)
        self.logger.info(f"{test_name} 카이제곱 검정 결과")
        self.logger.info("="*60)
        
        for item in dependent_vars:
            # 결측치 제거
            df_clean = df[[independent_var, item]].dropna()
            
            if df_clean.empty or df_clean[item].nunique() < 2:
                self.logger.info(f"{item}: 분석 불가 (데이터 없음 또는 범주 부족)")
                continue
            
            # 교차표 생성
            contingency_table = pd.crosstab(df_clean[independent_var], df_clean[item])
            
            try:
                # 카이제곱 검정 수행
                chi2_stat, p_value, dof, expected = chi2_contingency(contingency_table)
                min_expected = expected.min()
                
                # 크래머 V 계수 계산
                cramers_v_coef = self.cramers_v(contingency_table.values)
                
                # 표준화 잔차 계산
                std_residuals = self.standardized_residuals(contingency_table.values, expected)
                std_residuals_df = pd.DataFrame(
                    std_residuals, 
                    index=contingency_table.index, 
                    columns=contingency_table.columns
                )
                
                # 위험 그룹 식별
                high_risk_groups = self._identify_high_risk_groups(contingency_table, std_residuals)
                
                # 결과 저장
                result = ChiSquareResult(
                    item=item,
                    chi2_stat=chi2_stat,
                    p_value=p_value,
                    dof=dof,
                    cramers_v=cramers_v_coef,
                    contingency_table=contingency_table,
                    expected=expected,
                    min_expected=min_expected,
                    std_residuals=std_residuals_df,
                    high_risk_groups=high_risk_groups
                )
                
                results.append(result)
                
                # 결과 출력 (원본 방식 유지)
                self._print_result(result, min_expected)
                
            except Exception as e:
                self.logger.info(f"{item}: 검정 실패 - {str(e)}")
                continue
        
        return results
    
    def _print_result(self, result: ChiSquareResult, min_expected: float):
        """결과 출력 (원본 출력 방식 유지)"""
        # 최소 기댓빈도 경고
        if min_expected < 5:
            self.logger.info("⚠️  주의: 일부 셀의 기댓빈도가 5 미만입니다.")
        
        # 크래머 V 해석
        v_interpretation = self._interpret_cramers_v(result.cramers_v)
        significance = "유의함 (p < 0.05)" if result.p_value < 0.05 else "유의하지 않음 (p >= 0.05)"
        
        # 비율 정보 추가
        self.logger.info("\n행별 비율 (%):")
        row_percentages = result.contingency_table.div(
            result.contingency_table.sum(axis=1), axis=0
        ) * 100
        self.logger.info(f"\n{row_percentages.round(1)}")
        
        # 표준화 잔차 계산 및 출력 (유의한 경우만)
        if result.p_value < 0.05:
            self.logger.info("\n표준화 잔차 (절댓값 > 2인 경우 주목):")
            self.logger.info(f"\n{result.std_residuals.round(3)}")
            
            # 위험 그룹 식별
            if result.high_risk_groups:
                self.logger.info("\n주목할 그룹 (표준화 잔차 절댓값 > 2):")
                for risk_info in result.high_risk_groups:
                    self.logger.info(f"  - {risk_info['group']} 그룹의 '{risk_info['status']}' 상태: "
                                   f"{risk_info['residual']:.3f} ({risk_info['description']})")
    
    @staticmethod
    def _interpret_cramers_v(cramers_v: float) -> str:
        """크래머 V 해석"""
        if cramers_v < 0.1:
            return "매우 약한 연관성"
        elif cramers_v < 0.3:
            return "약한 연관성"
        elif cramers_v < 0.5:
            return "중간 연관성"
        else:
            return "강한 연관성"


class StatisticalCorrection:
    """통계적 보정 클래스"""
    
    def __init__(self, logger: Optional[logging.Logger] = None):
        self.logger = logger or setup_logger(f"{__name__}.{self.__class__.__name__}")
    
    def apply_bonferroni_correction(self, results: List[ChiSquareResult], 
                                   alpha: float = 0.05) -> List[ChiSquareResult]:
        """본페로니 교정 적용"""
        n_tests = len(results)
        corrected_alpha = alpha / n_tests
        
        self.logger.info(f"\n{'='*60}")
        self.logger.info(f"본페로니 교정 결과 (α = {corrected_alpha:.6f})")
        self.logger.info(f"{'='*60}")
        
        significant_results = []
        for result in results:
            is_significant = result.p_value < corrected_alpha
            item_name = result.item.replace('_범주', '')
            
            if is_significant:
                significant_results.append(result)
                self.logger.info(f"{item_name}: p = {result.p_value:.6f} < {corrected_alpha:.6f} (유의함)")
            else:
                self.logger.info(f"{item_name}: p = {result.p_value:.6f} >= {corrected_alpha:.6f} (유의하지 않음)")
        
        return significant_results


class ResultVisualizer:
    """결과 시각화 클래스"""
    
    def __init__(self, figsize: Tuple[int, int] = (12, 8), logger: Optional[logging.Logger] = None):
        self.figsize = figsize
        self.logger = logger or setup_logger(f"{__name__}.{self.__class__.__name__}")
    
    def create_results_summary_table(self, results: List[ChiSquareResult], 
                                   test_name: str) -> Optional[pd.DataFrame]:
        """카이제곱 검정 결과를 표 형태로 정리"""
        if not results:
            self.logger.info("결과가 없습니다.")
            return None
        
        # 결과 데이터 정리
        summary_data = []
        for i, result in enumerate(results, 1):
            item_name = result.item.replace('_범주', '').replace('_특수', '')
            
            # p-value 표시 (0인 경우 매우 작은 값으로 표시)
            p_val = result.p_value
            if p_val == 0:
                p_display = "< 0.0001"
            else:
                p_display = f"{p_val:.4f}"
            
            # 유의성 판단
            if p_val < 0.05:
                significance = "유의함"
            else:
                significance = "유의하지 않음"
            
            # Cramer's V 값 (유의하지 않으면 0으로 표시)
            cramers_v = result.cramers_v if p_val < 0.05 else 0
            
            # 해석 추가
            interpretation = self._get_simple_interpretation(result, item_name)
            
            summary_data.append({
                '#': i,
                '검진 항목': item_name,
                "카이제곱 값(χ²)": f"{result.chi2_stat:.4f}",
                'p-value': p_display,
                "Cramér's V": f"{cramers_v:.4f}",
                '유의성': significance,
                '해석': interpretation
            })
        
        # DataFrame 생성
        df_summary = pd.DataFrame(summary_data)
        
        self.logger.info(f"\n{'='*80}")
        self.logger.info(f"{test_name} - 카이제곱 검정 결과 요약표")
        self.logger.info(f"{'='*80}")
        
        # 표 출력 (pandas 스타일)
        pd.set_option('display.max_columns', None)
        pd.set_option('display.width', None)
        pd.set_option('display.max_colwidth', 50)
        
        self.logger.info(f"\n{df_summary.to_string(index=False)}")
        
        # 요약 통계
        total_items = len(results)
        significant_items = len([r for r in results if r.p_value < 0.05])
        
        self.logger.info(f"\n📊 검정 결과 요약:")
        self.logger.info(f"• 전체 검진 항목: {total_items}개")
        self.logger.info(f"• 통계적으로 유의한 항목: {significant_items}개")
        self.logger.info(f"• 유의성 비율: {significant_items/total_items*100:.1f}%")
        
        return df_summary
    
    def _get_simple_interpretation(self, result: ChiSquareResult, item_name: str) -> str:
        """일반인도 이해하기 쉬운 한 줄 해석"""
        p_val = result.p_value
        cramers_v = result.cramers_v
        
        if p_val >= 0.05:
            return f"{item_name}은 연령대/부서와 관련성이 없음"
        
        # 유의한 경우 연관성 강도에 따른 해석
        if cramers_v >= 0.3:
            strength = "강한"
            action = "우선 관리 필요"
        elif cramers_v >= 0.1:
            strength = "약한"
            action = "모니터링 필요"
        else:
            strength = "매우 약한"
            action = "참고 수준"
        
        # 고위험 그룹 정보 추가
        high_risk_info = ""
        if result.high_risk_groups:
            high_risk_groups = result.high_risk_groups
            risk_groups = [info['group'] for info in high_risk_groups if info['risk_type'] == '고위험']
            if risk_groups:
                high_risk_info = f" ({', '.join(map(str, risk_groups))} 그룹 주의)"
        
        return f"{item_name}은 {strength} 연관성 있음 - {action}{high_risk_info}"
    
    def plot_cramers_v(self, results: List[ChiSquareResult], test_name: str):
        """크래머 V 계수 막대그래프 - 일반인 친화적 버전"""
        if not results:
            self.logger.info("시각화할 결과가 없습니다.")
            return
        
        items = [r.item.replace('_범주', '').replace('_특수', '') for r in results]
        cramers_v_values = [r.cramers_v for r in results]
        p_values = [r.p_value for r in results]
        
        # 연관성 강도별 색상 및 라벨 설정
        colors = []
        association_labels = []
        
        for v, p in zip(cramers_v_values, p_values):
            if p >= 0.05:  # 유의하지 않은 경우
                colors.append('lightgray')
                association_labels.append('연관성 없음')
            elif v >= 0.5:
                colors.append('darkred')
                association_labels.append('매우 강한 연관성')
            elif v >= 0.3:
                colors.append('red')
                association_labels.append('강한 연관성')
            elif v >= 0.1:
                colors.append('orange')
                association_labels.append('약한 연관성')
            else:
                colors.append('lightblue')
                association_labels.append('매우 약한 연관성')
        
        plt.figure(figsize=self.figsize)
        
        # 상단: 크래머 V 계수 막대그래프
        plt.subplot(2, 1, 1)
        bars = plt.bar(range(len(items)), cramers_v_values, color=colors)
        
        plt.xlabel('건강 검진 항목', fontsize=12)
        plt.ylabel('연관성 강도 지수', fontsize=12)
        plt.title(f"{test_name} - 연관성 강도 분석", fontsize=14, fontweight='bold')
        plt.xticks(range(len(items)), items, rotation=45, ha='right')
        
        # 기준선 추가 (더 직관적인 설명과 함께)
        plt.axhline(y=0.1, color='lightblue', linestyle='--', alpha=0.8, linewidth=2, label='약한 연관성 시작 (0.1)')
        plt.axhline(y=0.3, color='orange', linestyle='--', alpha=0.8, linewidth=2, label='강한 연관성 시작 (0.3)')
        plt.axhline(y=0.5, color='red', linestyle='--', alpha=0.8, linewidth=2, label='매우 강한 연관성 시작 (0.5)')
        
        # 값을 막대 위에 표시
        for i, (bar, v_val, p_val) in enumerate(zip(bars, cramers_v_values, p_values)):
            height = bar.get_height()
            if p_val < 0.05:  # 유의한 경우만 값 표시
                plt.text(bar.get_x() + bar.get_width()/2., height + max(cramers_v_values)*0.02,
                        f'{v_val:.3f}', ha='center', va='bottom', fontsize=9, fontweight='bold')
            else:
                plt.text(bar.get_x() + bar.get_width()/2., height + max(cramers_v_values)*0.02,
                        'N.S.', ha='center', va='bottom', fontsize=9, style='italic')
        
        plt.legend(loc='upper right')
        plt.grid(True, alpha=0.3, axis='y')
        plt.ylim(0, max(max(cramers_v_values) * 1.2, 0.6))  # 최소 0.6까지 표시
        
        # 하단: 연관성 강도별 항목 분포
        plt.subplot(2, 1, 2)
        
        # 연관성 강도 분류
        strength_categories = []
        strength_colors = []
        strength_counts = []
        
        categories_info = [
            ('연관성 없음\n(통계적 무의미)', 'lightgray', sum(1 for p in p_values if p >= 0.05)),
            ('매우 약한 연관성\n(< 0.1)', 'lightblue', sum(1 for v, p in zip(cramers_v_values, p_values) if p < 0.05 and v < 0.1)),
            ('약한 연관성\n(0.1 ~ 0.3)', 'orange', sum(1 for v, p in zip(cramers_v_values, p_values) if p < 0.05 and 0.1 <= v < 0.3)),
            ('강한 연관성\n(0.3 ~ 0.5)', 'red', sum(1 for v, p in zip(cramers_v_values, p_values) if p < 0.05 and 0.3 <= v < 0.5)),
            ('매우 강한 연관성\n(≥ 0.5)', 'darkred', sum(1 for v, p in zip(cramers_v_values, p_values) if p < 0.05 and v >= 0.5))
        ]
        
        for category, color, count in categories_info:
            strength_categories.append(category)
            strength_colors.append(color)
            strength_counts.append(count)
        
        bars2 = plt.bar(strength_categories, strength_counts, color=strength_colors)
        plt.ylabel('항목 수', fontsize=12)
        plt.title('연관성 강도별 항목 분포', fontsize=12, fontweight='bold')
        
        # 막대 위에 개수 표시
        for bar, count in zip(bars2, strength_counts):
            if count > 0:
                plt.text(bar.get_x() + bar.get_width()/2., bar.get_height() + 0.1,
                        f'{count}개', ha='center', va='bottom', fontsize=10, fontweight='bold')
        
        plt.grid(True, alpha=0.3, axis='y')
        plt.ylim(0, max(strength_counts) * 1.3 if max(strength_counts) > 0 else 1)
        
        plt.tight_layout()
        plt.show()
        
        # 해석 도움말 출력
        self._print_interpretation_guide(results)
    
    def _print_interpretation_guide(self, results: List[ChiSquareResult]):
        """해석 가이드 출력"""
        self.logger.info("\n📊 연관성 강도 해석 가이드:")
        self.logger.info("• 연관성 없음: 통계적으로 의미 있는 관련성이 발견되지 않음")
        self.logger.info("• 매우 약한 연관성 (< 0.1): 관련성이 있지만 매우 미미함")
        self.logger.info("• 약한 연관성 (0.1~0.3): 어느 정도 관련성이 있음 (주의 깊게 관찰 필요)")
        self.logger.info("• 강한 연관성 (0.3~0.5): 명확한 관련성이 있음 (관리 대상으로 고려)")
        self.logger.info("• 매우 강한 연관성 (≥ 0.5): 매우 밀접한 관련성 (우선 관리 필요)")
        
        # 실용적 해석 추가
        self.logger.info("\n💡 실무 활용 가이드:")
        self.logger.info("• 0.3 이상: 건강 관리 프로그램에서 우선적으로 고려해야 할 항목")
        self.logger.info("• 0.1~0.3: 예방 차원에서 모니터링이 필요한 항목") 
        self.logger.info("• 0.1 미만: 현재로서는 특별한 조치가 불필요한 항목")
        
        # 주목할 만한 항목들 요약
        strong_items = [(r.item.replace('_범주', '').replace('_특수', ''), r.cramers_v, r.p_value) 
                       for r in results 
                       if r.p_value < 0.05 and r.cramers_v >= 0.3]
        
        moderate_items = [(r.item.replace('_범주', '').replace('_특수', ''), r.cramers_v, r.p_value) 
                         for r in results 
                         if r.p_value < 0.05 and 0.1 <= r.cramers_v < 0.3]
        
        if strong_items:
            self.logger.info(f"\n🔴 우선 관리 대상 ({len(strong_items)}개):")
            for item, v_val, p_val in sorted(strong_items, key=lambda x: x[1], reverse=True):
                strength = "매우 강함" if v_val >= 0.5 else "강함"
                self.logger.info(f"  • {item}: 연관성 {strength} (지수 {v_val:.3f})")
        
        if moderate_items:
            self.logger.info(f"\n🟡 모니터링 대상 ({len(moderate_items)}개):")
            for item, v_val, p_val in sorted(moderate_items, key=lambda x: x[1], reverse=True):
                self.logger.info(f"  • {item}: 연관성 약함 (지수 {v_val:.3f})")
        
        if not strong_items and not moderate_items:
            significant_any = any(r.p_value < 0.05 for r in results)
            if significant_any:
                self.logger.info("\n✅ 모든 유의한 항목들이 매우 약한 연관성을 보입니다.")
            else:
                self.logger.info("\n❌ 통계적으로 의미 있는 연관성을 보이는 항목이 없습니다.")
    
    def plot_p_values(self, results: List[ChiSquareResult], test_name: str):
        """p-value 시각화 (직관적인 방식)"""
        if not results:
            self.logger.info("시각화할 결과가 없습니다.")
            return
        
        items = [r.item.replace('_범주', '').replace('_특수', '') for r in results]
        p_values = [r.p_value for r in results]
        
        # 유의수준별 색상 및 라벨 설정
        colors = []
        significance_labels = []
        
        for p in p_values:
            if p < 0.001:
                colors.append('darkred')
                significance_labels.append('매우 유의함\n(p < 0.001)')
            elif p < 0.01:
                colors.append('red')
                significance_labels.append('유의함\n(p < 0.01)')
            elif p < 0.05:
                colors.append('orange')
                significance_labels.append('유의함\n(p < 0.05)')
            else:
                colors.append('lightgray')
                significance_labels.append('유의하지 않음\n(p ≥ 0.05)')
        
        plt.figure(figsize=self.figsize)
        
        # 상단: p-value 막대그래프 (원본값)
        plt.subplot(2, 1, 1)
        bars = plt.bar(range(len(items)), p_values, color=colors)
        plt.xlabel('Health Items', fontsize=12)
        plt.ylabel('p-value', fontsize=12)
        plt.title(f"{test_name} - 통계적 유의성 (p-value)", fontsize=14, fontweight='bold')
        plt.xticks(range(len(items)), items, rotation=45, ha='right')
        
        # 유의수준 기준선 추가
        plt.axhline(y=0.05, color='red', linestyle='--', alpha=0.7, label='α = 0.05')
        plt.axhline(y=0.01, color='orange', linestyle='--', alpha=0.7, label='α = 0.01')
        plt.axhline(y=0.001, color='darkred', linestyle='--', alpha=0.7, label='α = 0.001')
        
        # p-value 값을 막대 위에 표시
        for i, (bar, p_val) in enumerate(zip(bars, p_values)):
            height = bar.get_height()
            if p_val < 0.001:
                plt.text(bar.get_x() + bar.get_width()/2., height + max(p_values)*0.01,
                        f'< 0.001', ha='center', va='bottom', fontsize=9, fontweight='bold')
            else:
                plt.text(bar.get_x() + bar.get_width()/2., height + max(p_values)*0.01,
                        f'{p_val:.3f}', ha='center', va='bottom', fontsize=9)
        
        plt.legend(loc='upper right')
        plt.grid(True, alpha=0.3, axis='y')
        plt.ylim(0, max(p_values) * 1.2)
        
        # 하단: 유의성 수준 분류
        plt.subplot(2, 1, 2)
        significance_categories = ['매우 유의함\n(p < 0.001)', '유의함\n(p < 0.01)', 
                                  '유의함\n(p < 0.05)', '유의하지 않음\n(p ≥ 0.05)']
        category_colors = ['darkred', 'red', 'orange', 'lightgray']
        category_counts = [sum(1 for p in p_values if p < 0.001),
                          sum(1 for p in p_values if 0.001 <= p < 0.01),
                          sum(1 for p in p_values if 0.01 <= p < 0.05),
                          sum(1 for p in p_values if p >= 0.05)]
        
        bars2 = plt.bar(significance_categories, category_counts, color=category_colors)
        plt.ylabel('항목 수', fontsize=12)
        plt.title('유의성 수준별 항목 분포', fontsize=12, fontweight='bold')
        
        # 막대 위에 개수 표시
        for bar, count in zip(bars2, category_counts):
            if count > 0:
                plt.text(bar.get_x() + bar.get_width()/2., bar.get_height() + 0.1,
                        f'{count}개', ha='center', va='bottom', fontsize=10, fontweight='bold')
        
        plt.grid(True, alpha=0.3, axis='y')
        plt.ylim(0, max(category_counts) * 1.3 if max(category_counts) > 0 else 1)
        
        plt.tight_layout()
        plt.show()
        
        # 해석 도움말 출력
        self.logger.info("\n📊 p-value 해석 가이드:")
        self.logger.info("• p < 0.001: 매우 강한 통계적 증거 (우연히 발생할 확률 0.1% 미만)")
        self.logger.info("• p < 0.01:  강한 통계적 증거 (우연히 발생할 확률 1% 미만)")
        self.logger.info("• p < 0.05:  통계적 증거 있음 (우연히 발생할 확률 5% 미만)")
        self.logger.info("• p ≥ 0.05:  통계적 증거 부족 (우연히 발생할 가능성 높음)")
        
        # 유의한 항목들 요약
        significant_items = [(r.item.replace('_범주', '').replace('_특수', ''), r.p_value) 
                            for r in results if r.p_value < 0.05]
        if significant_items:
            self.logger.info(f"\n✅ 통계적으로 유의한 항목 ({len(significant_items)}개):")
            for item, p_val in sorted(significant_items, key=lambda x: x[1]):
                if p_val < 0.001:
                    level = "매우 유의함"
                elif p_val < 0.01:
                    level = "유의함 (강함)"
                else:
                    level = "유의함"
                self.logger.info(f"  • {item}: p = {p_val:.4f} ({level})")
        else:
            self.logger.info("\n❌ 통계적으로 유의한 항목이 없습니다.")
    
    def plot_standardized_residuals_heatmap(self, results: List[ChiSquareResult], test_name: str):
        """표준화 잔차 히트맵 시각화 - 일반인 친화적 버전"""
        significant_items = [r for r in results if r.p_value < 0.05]
        
        if not significant_items:
            self.logger.info("통계적으로 유의한 결과가 없어 위험도 분석을 수행할 수 없습니다.")
            return
        
        self.logger.info(f"\n📊 위험도 분석: 유의한 항목 {len(significant_items)}개를 분석합니다.")
        self.logger.info("• 빨간색: 해당 그룹에서 이 상태가 평균보다 많이 발생 (주의 필요)")
        self.logger.info("• 파란색: 해당 그룹에서 이 상태가 평균보다 적게 발생 (상대적 양호)")
        self.logger.info("• 흰색: 평균 수준")
        self.logger.info("• 🔴 빨간 테두리: 특히 주목해야 할 그룹 (통계적으로 매우 유의함)")
        
        for result in significant_items:
            item_name = result.item.replace('_범주', '').replace('_특수', '')
            
            # 더 큰 사이즈로 설정
            fig, ax = plt.subplots(figsize=(12, 8))
            
            # 표준화 잔차 히트맵 (색상 범위 조정)
            sns.heatmap(result.std_residuals, 
                       annot=True, 
                       fmt='.1f',  # 소수점 1자리까지만 표시
                       cmap='RdBu_r', 
                       center=0, 
                       vmin=-4, vmax=4,  # 색상 범위 고정
                       cbar_kws={'label': '위험도 지수\n(+: 평균보다 높음, -: 평균보다 낮음)'},
                       linewidths=0.5,
                       square=True,
                       ax=ax)
            
            # 제목을 더 이해하기 쉽게 수정
            significance_level = ""
            if result.p_value < 0.001:
                significance_level = " (매우 강한 연관성)"
            elif result.p_value < 0.01:
                significance_level = " (강한 연관성)"
            else:
                significance_level = " (연관성 있음)"
                
            ax.set_title(f"{item_name} 위험도 분석{significance_level}\n"
                        f"연관성 강도: {result.cramers_v:.3f} | 통계적 유의성: p = {result.p_value:.4f}", 
                        fontsize=16, fontweight='bold', pad=20)
            
            # 특별히 주목할 셀에 빨간색 테두리 추가
            high_risk_explanations = []
            for i in range(result.std_residuals.shape[0]):
                for j in range(result.std_residuals.shape[1]):
                    residual = result.std_residuals.iloc[i, j]
                    group_name = result.std_residuals.index[i]
                    status_name = result.std_residuals.columns[j]
                    
                    if abs(residual) > 2:
                        # 빨간색 테두리 추가
                        rect = plt.Rectangle((j, i), 1, 1, 
                                           fill=False, 
                                           edgecolor='red', 
                                           linewidth=4,
                                           linestyle='-')
                        ax.add_patch(rect)
                        
                        # 해석 설명 준비
                        if residual > 2:
                            risk_desc = f"⚠️ {group_name} 그룹: '{status_name}' 상태가 평균보다 {residual:.1f}배 많이 발생"
                        else:
                            risk_desc = f"✅ {group_name} 그룹: '{status_name}' 상태가 평균보다 {abs(residual):.1f}배 적게 발생"
                        
                        high_risk_explanations.append(risk_desc)
            
            plt.tight_layout()
            plt.show()
            
            # 주요 발견사항을 텍스트로 요약
            if high_risk_explanations:
                self.logger.info(f"\n🔍 '{item_name}' 주요 발견사항:")
                for i, explanation in enumerate(high_risk_explanations, 1):
                    self.logger.info(f"   {i}. {explanation}")
                
                # 실무적 제안
                high_risk_groups = [info for info in result.high_risk_groups if info['risk_type'] == '고위험']
                if high_risk_groups:
                    group_names = [info['group'] for info in high_risk_groups]
                    self.logger.info(f"\n💡 실무 제안: {', '.join(map(str, group_names))} 그룹을 대상으로 '{item_name}' 집중 관리 프로그램 고려")
            else:
                self.logger.info(f"\n✅ '{item_name}': 모든 그룹에서 비슷한 수준으로 발생하고 있습니다.")
            
            self.logger.info("-" * 80)
    
    def visualize_results(self, results: List[ChiSquareResult], test_name: str, independent_var: str):
        """결과 시각화 - 개별 그래프로 분리"""
        if not results:
            self.logger.info("시각화할 결과가 없습니다.")
            return
        
        self.logger.info(f"\n{'='*60}")
        self.logger.info(f"{test_name} 시각화")
        self.logger.info(f"{'='*60}")
        
        # 1. 크래머 V 계수 시각화
        self.logger.info("\n1. 크래머 V 계수 (연관성 강도)")
        self.plot_cramers_v(results, test_name)
        
        # 2. p-value 시각화
        self.logger.info("\n2. 통계적 유의성 (p-value)")
        self.plot_p_values(results, test_name)
        
        # 3. 표준화 잔차 히트맵
        self.logger.info("\n3. 유의한 항목들의 표준화 잔차 히트맵")
        self.plot_standardized_residuals_heatmap(results, test_name)


def get_high_risk_summary(results: List[ChiSquareResult]) -> pd.DataFrame:
    """모든 결과에서 고위험 그룹 정보 추출"""
    all_high_risk = []

    for result in results:
        if result.p_value < 0.05 and result.high_risk_groups:
            item_name = result.item.replace('_범주', '').replace('_특수', '')
            for risk_info in result.high_risk_groups:
                risk_summary = {
                    'health_item': item_name,
                    'group': risk_info['group'],
                    'status': risk_info['status'],
                    'residual': risk_info['residual'],
                    'risk_type': risk_info['risk_type'],
                    'p_value': result.p_value,
                    'cramers_v': result.cramers_v
                }
                all_high_risk.append(risk_summary)

    return pd.DataFrame(all_high_risk)


def create_high_risk_summary_table(high_risk_df: pd.DataFrame, analysis_type: str, 
                                  logger: Optional[logging.Logger] = None):
    """고위험 그룹을 표 형태로 정리하고 해석 추가"""
    if logger is None:
        logger = setup_logger(__name__)
        
    if high_risk_df.empty:
        logger.info(f"\n{analysis_type}에서 발견된 고위험 그룹이 없습니다.")
        return None
    
    # 위험 수준별로 분류
    actual_high_risk = high_risk_df[high_risk_df['risk_type'] == '고위험'].copy()
    low_risk = high_risk_df[high_risk_df['risk_type'] == '저위험'].copy()
    
    if actual_high_risk.empty and low_risk.empty:
        logger.info(f"\n{analysis_type}에서 주목할 만한 위험 그룹이 없습니다.")
        return None
    
    logger.info(f"\n{'='*80}")
    logger.info(f"{analysis_type} - 위험 그룹 분석표")
    logger.info(f"{'='*80}")
    
    # 고위험 그룹 표 생성
    if not actual_high_risk.empty:
        logger.info("\n🔴 주의 필요 그룹 (평균보다 높은 발생률)")
        logger.info("=" * 80)
        
        high_risk_summary = []
        for _, row in actual_high_risk.iterrows():
            # 위험도 수준 분류
            residual = abs(row['residual'])
            if residual >= 4.0:
                risk_level = "매우 높음"
                urgency = "즉시 조치"
            elif residual >= 3.0:
                risk_level = "높음"
                urgency = "우선 관리"
            else:
                risk_level = "주의"
                urgency = "모니터링"
            
            # 상태별 설명
            if row['status'] in ['질환의심', '이상', '질환']:
                status_desc = "문제 상태"
            else:
                status_desc = "정상 상태"
            
            high_risk_summary.append({
                '건강항목': row['health_item'],
                '대상그룹': row['group'],
                '건강상태': row['status'],
                '위험도': f"{residual:.1f}배",
                '위험수준': risk_level,
                '권장조치': urgency,
                '상태설명': status_desc
            })
        
        high_risk_df_display = pd.DataFrame(high_risk_summary)
        logger.info(f"\n{high_risk_df_display.to_string(index=False)}")
        
        # 부서별/연령별 요약
        group_summary = actual_high_risk.groupby('group').agg({
            'health_item': 'count',
            'residual': lambda x: f"{x.abs().mean():.1f}"
        }).rename(columns={'health_item': '위험항목수', 'residual': '평균위험도'})
        
        logger.info(f"\n📊 그룹별 위험도 요약:")
        for group, data in group_summary.iterrows():
            logger.info(f"• {group}: {data['위험항목수']}개 항목에서 평균 {data['평균위험도']}배 위험")
    
    # 상대적 안전 그룹 표 생성  
    if not low_risk.empty:
        logger.info(f"\n✅ 상대적 안전 그룹 (평균보다 낮은 발생률)")
        logger.info("=" * 80)
        
        low_risk_summary = []
        for _, row in low_risk.iterrows():
            residual = abs(row['residual'])
            if residual >= 3.0:
                safety_level = "매우 안전"
            else:
                safety_level = "상대적 안전"
            
            low_risk_summary.append({
                '건강항목': row['health_item'],
                '대상그룹': row['group'],
                '건강상태': row['status'],
                '안전도': f"{residual:.1f}배 낮음",
                '안전수준': safety_level
            })
        
        low_risk_df_display = pd.DataFrame(low_risk_summary)
        logger.info(f"\n{low_risk_df_display.to_string(index=False)}")
    
    # 실무 제안사항
    logger.info(f"\n💡 실무 제안사항")
    logger.info("=" * 80)
    
    if not actual_high_risk.empty:
        # 즉시 조치 필요 그룹
        urgent_groups = actual_high_risk[actual_high_risk['residual'].abs() >= 4.0]
        if not urgent_groups.empty:
            logger.info("🚨 즉시 조치 필요:")
            for _, row in urgent_groups.iterrows():
                logger.info(f"   • {row['group']} 그룹의 {row['health_item']} 집중 관리 프로그램 즉시 시행")
        
        # 우선 관리 그룹
        priority_groups = actual_high_risk[(actual_high_risk['residual'].abs() >= 3.0) & 
                                         (actual_high_risk['residual'].abs() < 4.0)]
        if not priority_groups.empty:
            logger.info("⚠️ 우선 관리 대상:")
            for _, row in priority_groups.iterrows():
                logger.info(f"   • {row['group']} 그룹 대상 {row['health_item']} 예방/관리 프로그램 강화")
        
        # 모니터링 그룹
        monitor_groups = actual_high_risk[actual_high_risk['residual'].abs() < 3.0]
        if not monitor_groups.empty:
            logger.info("👀 지속 모니터링:")
            for _, row in monitor_groups.iterrows():
                logger.info(f"   • {row['group']} 그룹의 {row['health_item']} 정기 검진 및 상담 강화")
    
    # 전체 건강관리 전략
    if not actual_high_risk.empty:
        all_high_risk_groups = actual_high_risk['group'].unique()
        all_health_items = actual_high_risk['health_item'].unique()
        
        logger.info(f"\n🎯 전체 전략:")
        logger.info(f"   • 고위험 그룹 ({len(all_high_risk_groups)}개): {', '.join(all_high_risk_groups)}")
        logger.info(f"   • 중점 관리 항목 ({len(all_health_items)}개): {', '.join(all_health_items)}")
        logger.info(f"   • 권장사항: 그룹별 맞춤형 건강관리 프로그램 개발 및 정기적 모니터링 체계 구축")
    
    return {
        'high_risk_table': high_risk_df_display if not actual_high_risk.empty else None,
        'low_risk_table': low_risk_df_display if not low_risk.empty else None,
        'summary_stats': {
            'total_high_risk_items': len(actual_high_risk),
            'total_low_risk_items': len(low_risk),
            'high_risk_groups': actual_high_risk['group'].unique().tolist() if not actual_high_risk.empty else [],
            'critical_items': actual_high_risk[actual_high_risk['residual'].abs() >= 4.0]['health_item'].unique().tolist() if not actual_high_risk.empty else []
        }
    }


class HealthAnalysisManager:
    """건강 분석 관리자 클래스"""
    
    def __init__(self, data_path: Optional[str] = None, log_level: int = logging.INFO):
        self.logger = setup_logger(f"{__name__}.{self.__class__.__name__}", log_level)
        self.config = HealthItemConfig()
        self.analyzer = ChiSquareAnalyzer(self.config, self.logger)
        self.corrector = StatisticalCorrection(self.logger)
        self.visualizer = ResultVisualizer(logger=self.logger)
        self.data = None
        
        if data_path:
            self.load_data(data_path)
    
    def load_data(self, path: str):
        """데이터 로드"""
        try:
            self.logger.info(f"데이터 로드 시작: {path}")
            
            if path.endswith('.parquet'):
                self.data = pd.read_parquet(path)
            elif path.endswith('.csv'):
                self.data = pd.read_csv(path)
            else:
                raise ValueError("지원되는 형식: .parquet, .csv")
                
            self.logger.info(f"데이터 로드 완료: {self.data.shape} (행: {self.data.shape[0]}, 열: {self.data.shape[1]})")
            
        except Exception as e:
            self.logger.error(f"데이터 로드 실패: {e}")
            self.data = None
            raise
    
    def run_department_analysis(self) -> Tuple[List[ChiSquareResult], List[ChiSquareResult]]:
        """부서별 분석 실행"""
        if self.data is None:
            self.logger.error("데이터가 로드되지 않았습니다.")
            return [], []
        
        self.logger.info("부서별 건강검진 분석 시작")
        
        # 일반검진 분석
        df_dept_general = self.data[self.data['일반검진_시행'] == 1]
        self.logger.info(f"부서별 일반검진 대상자: {len(df_dept_general)}명")
        
        general_results = self.analyzer.perform_chi_square_test(
            df_dept_general, '부서_표준', 
            self.config.general_health_items, "부서별 일반검진"
        )
        
        # 특수검진 분석
        df_dept_special = self.data[self.data['특수검진_시행'] == 1]
        self.logger.info(f"부서별 특수검진 대상자: {len(df_dept_special)}명")
        
        special_results = self.analyzer.perform_chi_square_test(
            df_dept_special, '부서_표준', 
            self.config.special_health_items, "부서별 특수검진"
        )
        
        self.logger.info("부서별 건강검진 분석 완료")
        return general_results, special_results
    
    def run_age_analysis(self) -> Tuple[List[ChiSquareResult], List[ChiSquareResult]]:
        """연령별 분석 실행"""
        if self.data is None:
            self.logger.error("데이터가 로드되지 않았습니다.")
            return [], []
        
        self.logger.info("연령별 건강검진 분석 시작")
        
        # 일반검진 분석
        df_age_general = self.data[self.data['일반검진_시행'] == 1]
        self.logger.info(f"연령별 일반검진 대상자: {len(df_age_general)}명")
        
        general_results = self.analyzer.perform_chi_square_test(
            df_age_general, '연령대_표준', 
            self.config.general_health_items, "연령대별 일반검진"
        )
        
        # 특수검진 분석
        df_age_special = self.data[self.data['특수검진_시행'] == 1]
        self.logger.info(f"연령별 특수검진 대상자: {len(df_age_special)}명")
        
        special_results = self.analyzer.perform_chi_square_test(
            df_age_special, '연령대_표준', 
            self.config.special_health_items, "연령대별 특수검진"
        )
        
        self.logger.info("연령별 건강검진 분석 완료")
        return general_results, special_results
    
    def run_complete_analysis(self, dept_data_path: str, age_data_path: str):
        """전체 분석 실행 (원본 로직 복원)"""
        self.logger.info("="*60)
        self.logger.info("건강검진 카이제곱 분석 시작")
        self.logger.info("="*60)
        
        try:
            # 부서별 분석
            self.logger.info("1. 부서별 분석 수행")
            self.load_data(dept_data_path)
            dept_general, dept_special = self.run_department_analysis()
            
            if dept_general or dept_special:
                all_dept_results = dept_general + dept_special
                self.logger.info(f"부서별 분석 결과: {len(all_dept_results)}개 항목")
                
                significant_dept = self.corrector.apply_bonferroni_correction(all_dept_results)
                dept_summary = self.visualizer.create_results_summary_table(
                    all_dept_results, "가설 2: 부서별 건강상태 차이"
                )
                
                # 결과 시각화
                self.visualizer.visualize_results(all_dept_results, "부서별 건강상태 차이", "부서")
                
                self.logger.info(f"- 전체 검정 항목 수: {len(all_dept_results)}")
                if all_dept_results:
                    sig_count = len([r for r in all_dept_results if r.p_value < 0.05])
                    self.logger.info(f"- 유의한 항목 수 (p < 0.05): {sig_count}")
                    self.logger.info(f"- 본페로니 교정 후 유의한 항목 수: {len(significant_dept)}")
                    
                    if significant_dept:
                        self.logger.info("\n본페로니 교정 후 유의한 항목들:")
                        for result in significant_dept:
                            item_name = result.item.replace('_범주', '')
                            self.logger.info(f"  - {item_name}: p = {result.p_value:.6f}, Cramer's V = {result.cramers_v:.4f}")
                
                # 고위험 그룹 분석
                if all_dept_results:
                    dept_high_risk_df = get_high_risk_summary(all_dept_results)
                    if not dept_high_risk_df.empty:
                        dept_risk_analysis = create_high_risk_summary_table(dept_high_risk_df, "부서별 분석", self.logger)
            
            # 연령별 분석
            self.logger.info("\n2. 연령별 분석 수행")
            self.load_data(age_data_path)
            age_general, age_special = self.run_age_analysis()
            
            if age_general or age_special:
                all_age_results = age_general + age_special
                self.logger.info(f"연령별 분석 결과: {len(all_age_results)}개 항목")
                
                significant_age = self.corrector.apply_bonferroni_correction(all_age_results)
                age_summary = self.visualizer.create_results_summary_table(
                    all_age_results, "가설 1: 연령대별 건강상태 차이"
                )
                
                # 결과 시각화
                self.visualizer.visualize_results(all_age_results, "연령대별 건강상태 차이", "연령대")
                
                self.logger.info(f"- 전체 검정 항목 수: {len(all_age_results)}")
                if all_age_results:
                    sig_count = len([r for r in all_age_results if r.p_value < 0.05])
                    self.logger.info(f"- 유의한 항목 수 (p < 0.05): {sig_count}")
                    self.logger.info(f"- 본페로니 교정 후 유의한 항목 수: {len(significant_age)}")
                    
                    if significant_age:
                        self.logger.info("\n본페로니 교정 후 유의한 항목들:")
                        for result in significant_age:
                            item_name = result.item.replace('_범주', '')
                            self.logger.info(f"  - {item_name}: p = {result.p_value:.6f}, Cramer's V = {result.cramers_v:.4f}")
                
                # 고위험 그룹 분석
                if all_age_results:
                    age_high_risk_df = get_high_risk_summary(all_age_results)
                    if not age_high_risk_df.empty:
                        age_risk_analysis = create_high_risk_summary_table(age_high_risk_df, "연령대별 분석", self.logger)
            
            self.logger.info("="*60)
            self.logger.info("건강검진 카이제곱 분석 완료")
            self.logger.info("="*60)
            
        except Exception as e:
            self.logger.error(f"분석 중 오류 발생: {e}")
            raise


def perform_analysis_pipeline(data_path: str, grouping_var: str, analysis_name: str, 
                             hypothesis_title: str, config: HealthItemConfig,
                             analyzer: ChiSquareAnalyzer, visualizer: ResultVisualizer, 
                             corrector: StatisticalCorrection, logger: logging.Logger) -> Dict[str, Any]:
    """
    분석 파이프라인 실행 함수
    
    Args:
        data_path: 데이터 파일 경로
        grouping_var: 그룹화 변수명 ('부서_표준' 또는 '연령대_표준')
        analysis_name: 분석명 ('부서별' 또는 '연령대별')
        hypothesis_title: 가설 제목
        config: 건강검진 항목 설정
        analyzer: 카이제곱 분석기
        visualizer: 시각화 객체
        corrector: 통계적 보정 객체
        logger: 로거
    
    Returns:
        분석 결과 딕셔너리
    """
    logger.info(f"{analysis_name} 카이제곱 분석 시작")
    
    # 데이터 로드
    data = pd.read_parquet(data_path)
    
    # 일반검진 분석
    df_general = data[data['일반검진_시행'] == 1]
    general_results = analyzer.perform_chi_square_test(
        df_general, grouping_var, config.general_health_items, f"{analysis_name} 일반검진"
    )
    
    # 특수검진 분석
    df_special = data[data['특수검진_시행'] == 1]
    special_results = analyzer.perform_chi_square_test(
        df_special, grouping_var, config.special_health_items, f"{analysis_name} 특수검진"
    )
    
    # 결과 통합 및 분석
    all_results = general_results + special_results
    
    if all_results:
        # 본페로니 교정 적용
        significant_results = corrector.apply_bonferroni_correction(all_results)
        
        # 결과 요약표 생성
        summary_table = visualizer.create_results_summary_table(all_results, hypothesis_title)
        
        # 결과 시각화
        visualizer.visualize_results(all_results, f"{analysis_name} 건강상태 차이", grouping_var.replace('_표준', ''))
        
        # 분석 결과 로깅
        _log_analysis_summary(all_results, significant_results, logger)
        
        # 고위험 그룹 분석
        high_risk_df = get_high_risk_summary(all_results)
        risk_analysis = None
        if not high_risk_df.empty:
            risk_analysis = create_high_risk_summary_table(high_risk_df, f"{analysis_name} 분석", logger)
    else:
        significant_results = []
        summary_table = None
        risk_analysis = None
        logger.warning(f"{analysis_name} 분석에서 결과가 없습니다.")
    
    return {
        'all_results': all_results,
        'significant_results': significant_results,
        'summary_table': summary_table,
        'risk_analysis': risk_analysis,
        'general_results': general_results,
        'special_results': special_results
    }


def _log_analysis_summary(all_results: List[ChiSquareResult], 
                         significant_results: List[ChiSquareResult], 
                         logger: logging.Logger):
    """분석 결과 요약 로깅"""
    logger.info(f"- 전체 검정 항목 수: {len(all_results)}")
    
    if all_results:
        sig_count = len([r for r in all_results if r.p_value < 0.05])
        logger.info(f"- 유의한 항목 수 (p < 0.05): {sig_count}")
        logger.info(f"- 본페로니 교정 후 유의한 항목 수: {len(significant_results)}")
        
        if significant_results:
            logger.info("\n본페로니 교정 후 유의한 항목들:")
            for result in significant_results:
                item_name = result.item.replace('_범주', '')
                logger.info(f"  - {item_name}: p = {result.p_value:.6f}, Cramer's V = {result.cramers_v:.4f}")


def setup_analysis_components(logger: logging.Logger) -> Tuple[HealthItemConfig, ChiSquareAnalyzer, ResultVisualizer, StatisticalCorrection]:
    """분석 컴포넌트 초기화"""
    config = HealthItemConfig()
    analyzer = ChiSquareAnalyzer(config, logger)
    visualizer = ResultVisualizer(logger=logger)
    corrector = StatisticalCorrection(logger)
    
    return config, analyzer, visualizer, corrector


def main():
    # 로거 설정
    logger = setup_logger("health_analysis", logging.INFO)
    
    try:
        # 분석 컴포넌트 초기화
        config, analyzer, visualizer, corrector = setup_analysis_components(logger)
        
        # 분석 설정
        analyses = [
            {
                'data_path': './health/chi_square_dept.parquet',
                'grouping_var': '부서_표준',
                'analysis_name': '부서별',
                'hypothesis_title': '가설 2: 부서별 건강상태 차이'
            },
            {
                'data_path': './health/chi_square_age.parquet',
                'grouping_var': '연령대_표준',
                'analysis_name': '연령대별',
                'hypothesis_title': '가설 1: 연령대별 건강상태 차이'
            }
        ]
        
        # 분석 결과 저장
        analysis_results = {}
        
        # 각 분석 실행
        for analysis_config in analyses:
            analysis_name = analysis_config['analysis_name']
            logger.info(f"\n{'='*60}")
            logger.info(f"{analysis_name} 분석 시작")
            logger.info(f"{'='*60}")
            
            try:
                results = perform_analysis_pipeline(
                    data_path=analysis_config['data_path'],
                    grouping_var=analysis_config['grouping_var'],
                    analysis_name=analysis_name,
                    hypothesis_title=analysis_config['hypothesis_title'],
                    config=config,
                    analyzer=analyzer,
                    visualizer=visualizer,
                    corrector=corrector,
                    logger=logger
                )
                
                analysis_results[analysis_name] = results
                logger.info(f"{analysis_name} 분석 완료")
                
            except FileNotFoundError as e:
                logger.error(f"{analysis_name} 분석 실패 - 파일을 찾을 수 없습니다: {e}")
                continue
            except Exception as e:
                logger.error(f"{analysis_name} 분석 중 오류 발생: {e}")
                continue
        
        # 전체 분석 완료 로깅
        logger.info(f"\n{'='*60}")
        logger.info("전체 분석 완료")
        logger.info(f"{'='*60}")
        
        completed_analyses = len(analysis_results)
        total_analyses = len(analyses)
        logger.info(f"완료된 분석: {completed_analyses}/{total_analyses}")
        
        if analysis_results:
            logger.info("분석 결과 요약:")
            for analysis_name, results in analysis_results.items():
                all_results = results['all_results']
                significant_results = results['significant_results']
                logger.info(f"  - {analysis_name}: 전체 {len(all_results)}개 항목, "
                           f"본페로니 교정 후 유의 {len(significant_results)}개 항목")
        
        logger.info("모든 분석이 완료되었습니다.")
        return analysis_results
        
    except Exception as e:
        logger.error(f"분석 실행 중 예상치 못한 오류가 발생했습니다: {e}")
        raise

if __name__ == '__main__':
    main()